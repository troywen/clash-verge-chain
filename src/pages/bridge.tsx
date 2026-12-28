import {
  AddRounded,
  AltRouteRounded,
  AutoAwesomeRounded,
  CodeRounded,
  ContentCopyRounded,
  HomeRounded,
  HubRounded,
  RocketLaunchRounded,
  ShieldRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { useEffect, useMemo, useState } from 'react'

import { BasePage } from '@/components/base'
import { AntiLeakPanel } from '@/components/bridge/anti-leak-panel'
import { BridgeGuideBanner } from '@/components/bridge/bridge-guide-banner'
import { BridgePipeline } from '@/components/bridge/bridge-pipeline'
import { ExitIpChecker } from '@/components/bridge/exit-ip-checker'
import { ResidentialPoolPanel } from '@/components/bridge/residential-pool-panel'
import { RoutingRulesPanel } from '@/components/bridge/routing-rules-panel'
import { useBridgeStore } from '@/hooks/use-bridge-store'
import { useProfiles } from '@/hooks/use-profiles'
import {
  createProfile,
  enhanceProfiles,
  patchProfilesConfig,
  readProfileFile,
  saveProfileFile,
} from '@/services/cmds'
import { showNotice } from '@/services/notice-service'
import {
  BRIDGE_PROFILE_NAME,
  type ResidentialProxy,
  generateBridgeYaml,
  parseSubscriptionSummary,
} from '@/utils/bridge'

type BridgeTab = 'chains' | 'pool' | 'routing' | 'security'

const BridgePage = () => {
  const theme = useTheme()
  const { profiles, mutateProfiles } = useProfiles()
  const {
    state,
    activeChain,
    setSelectedSourceProfileUid,
    addResidentialProxies,
    updateResidentialProxy,
    deleteResidentialProxy,
    createChain,
    createQuickAutoBridge,
    updateChain,
    deleteChain,
    setActiveChainId,
    updateAntiLeak,
    updateRouting,
  } = useBridgeStore()

  const [tab, setTab] = useState<BridgeTab>('chains')
  const [guideExpanded, setGuideExpanded] = useState(() => {
    try {
      return localStorage.getItem('cv_bridge_guide_dismissed') !== '1'
    } catch {
      return true
    }
  })
  const [sourceYaml, setSourceYaml] = useState('')
  const [loadingSource, setLoadingSource] = useState(false)
  const [applying, setApplying] = useState(false)
  const [yamlPreviewOpen, setYamlPreviewOpen] = useState(false)

  // Candidate source subscriptions (exclude our generated bridge profile)
  const sourceProfiles = useMemo(
    () =>
      (profiles?.items ?? []).filter(
        (item) =>
          (item.type === 'remote' || item.type === 'local') &&
          item.name !== BRIDGE_PROFILE_NAME,
      ),
    [profiles?.items],
  )

  const selectedSourceUid = useMemo(() => {
    if (
      state.selectedSourceProfileUid &&
      sourceProfiles.some((p) => p.uid === state.selectedSourceProfileUid)
    ) {
      return state.selectedSourceProfileUid
    }
    return sourceProfiles[0]?.uid ?? null
  }, [sourceProfiles, state.selectedSourceProfileUid])

  useEffect(() => {
    let cancelled = false
    if (!selectedSourceUid) {
      setSourceYaml('')
      return
    }
    setLoadingSource(true)
    readProfileFile(selectedSourceUid)
      .then((content) => {
        if (!cancelled) setSourceYaml(content ?? '')
      })
      .catch(() => {
        if (!cancelled) setSourceYaml('')
      })
      .finally(() => {
        if (!cancelled) setLoadingSource(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedSourceUid])

  const summary = useMemo(
    () => parseSubscriptionSummary(sourceYaml),
    [sourceYaml],
  )

  const generated = useMemo(
    () =>
      generateBridgeYaml({
        sourceYaml,
        residentialPool: state.residentialPool,
        chains: state.chains,
        activeChainId: activeChain?.id ?? null,
        antiLeak: state.antiLeak,
        routing: state.routing,
      }),
    [
      sourceYaml,
      state.residentialPool,
      state.chains,
      activeChain?.id,
      state.antiLeak,
      state.routing,
    ],
  )

  const expectedResidential = useMemo(() => {
    if (!activeChain) return null
    const lastHop = activeChain.hops[activeChain.hops.length - 1]
    if (!lastHop || lastHop.kind !== 'residential') return null
    return (
      state.residentialPool.find((item) => item.id === lastHop.refId) ?? null
    )
  }, [activeChain, state.residentialPool])

  const handleToggleGuide = () => {
    setGuideExpanded((prev) => {
      const next = !prev
      try {
        localStorage.setItem('cv_bridge_guide_dismissed', next ? '0' : '1')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  const handleApplyBridgeProfile = async () => {
    if (state.chains.length === 0) {
      showNotice.error('请先创建至少一条桥接链路，或导入住宅 IP 后点击「一键自动桥接」。')
      return
    }

    setApplying(true)
    try {
      const existing = (profiles?.items ?? []).find(
        (item) => item.type === 'local' && item.name === BRIDGE_PROFILE_NAME,
      )

      let targetUid: string
      if (existing && existing.uid) {
        const ok = await saveProfileFile(existing.uid, generated.yamlText)
        if (!ok) {
          throw new Error('保存桥接配置失败，请检查 YAML 内容。')
        }
        targetUid = existing.uid
      } else {
        await createProfile(
          {
            type: 'local',
            name: BRIDGE_PROFILE_NAME,
            desc: '由多重桥接工作台自动生成（普通订阅中转 → 个人住宅 IP 出口）',
            option: null,
          },
          generated.yamlText,
        )
        const refreshed = await mutateProfiles()
        void refreshed
        // Find the newly created profile by querying profiles directly
        const { getProfiles } = await import('@/services/cmds')
        const latest = await getProfiles()
        const created = latest.items?.find(
          (item) =>
            item.type === 'local' &&
            item.name === BRIDGE_PROFILE_NAME &&
            Boolean(item.uid),
        )
        if (!created?.uid) {
          throw new Error('未能定位新建的桥接配置，请前往「订阅」页面手动切换。')
        }
        targetUid = created.uid
      }

      await patchProfilesConfig({ current: targetUid })
      await enhanceProfiles()
      await mutateProfiles()
      showNotice.success(
        `已生成并启用「${BRIDGE_PROFILE_NAME}」（${generated.chainCount} 条链路 · ${generated.transitNodeCount} 个中转节点）`,
      )
    } catch (err) {
      showNotice.error(
        err instanceof Error ? err.message : '生成并启用桥接配置失败',
      )
    } finally {
      setApplying(false)
    }
  }

  const handleQuickAutoBridge = (proxy?: ResidentialProxy) => {
    const target = proxy ?? state.residentialPool[0]
    if (!target) {
      setTab('pool')
      showNotice.info('请先在「住宅 IP 池」导入至少 1 个个人住宅 IP。')
      return
    }
    createQuickAutoBridge(target, false)
    setTab('chains')
    showNotice.success(`已为「${target.name}」一键生成：普通订阅中转 → 住宅 IP 出口`)
  }

  const handleCopyYaml = async () => {
    try {
      await navigator.clipboard.writeText(generated.yamlText)
      showNotice.success('已复制生成的 YAML 配置到剪贴板')
    } catch {
      showNotice.error('复制失败，请手动全选复制')
    }
  }

  return (
    <BasePage
      title="桥 接"
      contentStyle={{ padding: 2 }}
      header={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Tooltip title="预览生成的 Mihomo YAML 配置">
            <IconButton
              size="small"
              color="inherit"
              onClick={() => setYamlPreviewOpen(true)}
            >
              <CodeRounded />
            </IconButton>
          </Tooltip>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AutoAwesomeRounded />}
            onClick={() => handleQuickAutoBridge()}
          >
            一键自动桥接
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<RocketLaunchRounded />}
            disabled={applying}
            onClick={handleApplyBridgeProfile}
          >
            {applying ? '正在启用…' : '生成并启用桥接配置'}
          </Button>
        </Stack>
      }
    >
      {/* Beginner Guide */}
      <BridgeGuideBanner
        expanded={guideExpanded}
        onToggle={handleToggleGuide}
        hasSourceProfile={Boolean(selectedSourceUid && summary.nodeNames.length > 0)}
        hasResidential={state.residentialPool.length > 0}
        hasChain={state.chains.length > 0}
        onJumpToPool={() => setTab('pool')}
        onQuickAutoBridge={() => handleQuickAutoBridge()}
      />

      {/* Live Exit IP Monitor */}
      <ExitIpChecker expectedResidential={expectedResidential} />

      {/* Source Subscription Selector + Tabs Bar */}
      <Paper
        variant="outlined"
        sx={{
          mb: 2,
          px: 2,
          py: 1.25,
          borderRadius: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.5,
        }}
      >
        <Tabs
          value={tab}
          onChange={(_, val: BridgeTab) => setTab(val)}
          sx={{
            minHeight: 40,
            '& .MuiTab-root': {
              minHeight: 40,
              fontWeight: 700,
              textTransform: 'none',
            },
          }}
        >
          <Tab
            value="chains"
            icon={<HubRounded fontSize="small" />}
            iconPosition="start"
            label={`多跳链路 (${state.chains.length})`}
          />
          <Tab
            value="pool"
            icon={<HomeRounded fontSize="small" />}
            iconPosition="start"
            label={`住宅 IP 池 (${state.residentialPool.length})`}
          />
          <Tab
            value="routing"
            icon={<AltRouteRounded fontSize="small" />}
            iconPosition="start"
            label={
              state.routing.mode === 'split'
                ? `分流规则 (${
                    state.routing.directDomains.length +
                    state.routing.domainSuffixes.length +
                    state.routing.domainKeywords.length +
                    state.routing.processNames.length
                  })`
                : state.routing.directDomains.length > 0
                  ? `分流规则 (白名单 ${state.routing.directDomains.length})`
                  : '分流规则'
            }
          />
          <Tab
            value="security"
            icon={<ShieldRounded fontSize="small" />}
            iconPosition="start"
            label="防泄漏保护"
          />
        </Tabs>

        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          <FormControl size="small" sx={{ minWidth: 230 }}>
            <InputLabel>前置中转源订阅</InputLabel>
            <Select
              label="前置中转源订阅"
              value={selectedSourceUid ?? ''}
              onChange={(e) =>
                setSelectedSourceProfileUid(e.target.value || null)
              }
            >
              {sourceProfiles.length === 0 && (
                <MenuItem value="" disabled>
                  暂无普通订阅，请先去「订阅」页导入
                </MenuItem>
              )}
              {sourceProfiles.map((item) =>
                item.uid ? (
                  <MenuItem key={item.uid} value={item.uid}>
                    {item.name || item.uid}
                  </MenuItem>
                ) : null,
              )}
            </Select>
          </FormControl>
          <Chip
            size="small"
            variant="outlined"
            color={summary.nodeNames.length > 0 ? 'success' : 'default'}
            label={
              loadingSource
                ? '读取节点中…'
                : `${summary.nodeNames.length} 个中转节点`
            }
          />
        </Stack>
      </Paper>

      {/* Tab 1: Visual Multi-Hop Chain Builder */}
      {tab === 'chains' && (
        <Stack spacing={2}>
          {/* Chain Presets Strip */}
          <Paper
            variant="outlined"
            sx={{
              p: 1.5,
              borderRadius: 3,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}
            >
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 700, mr: 0.5 }}
              >
                已保存链路：
              </Typography>
              {state.chains.map((chain) => {
                const selected = chain.id === activeChain?.id
                return (
                  <Chip
                    key={chain.id}
                    label={`${chain.name} · ${chain.hops.length}跳`}
                    color={selected ? 'primary' : 'default'}
                    variant={selected ? 'filled' : 'outlined'}
                    onClick={() => setActiveChainId(chain.id)}
                    sx={{ fontWeight: selected ? 700 : 500 }}
                  />
                )
              })}
              {state.chains.length === 0 && (
                <Typography variant="caption" color="text.secondary">
                  暂未创建链路
                </Typography>
              )}
            </Stack>

            <Button
              size="small"
              variant="outlined"
              startIcon={<AddRounded />}
              onClick={() => createChain()}
            >
              新建空白链路
            </Button>
          </Paper>

          {activeChain ? (
            <BridgePipeline
              chain={activeChain}
              residentialPool={state.residentialPool}
              sourceNodeNames={summary.nodeNames}
              sourceGroupNames={summary.groupNames}
              onUpdateChain={(updater) => updateChain(activeChain.id, updater)}
              onDeleteChain={() => deleteChain(activeChain.id)}
              onApply={handleApplyBridgeProfile}
              applying={applying}
            />
          ) : (
            <Paper
              variant="outlined"
              sx={{
                p: 5,
                borderRadius: 3,
                borderStyle: 'dashed',
                textAlign: 'center',
                bgcolor: alpha(theme.palette.primary.main, 0.02),
              }}
            >
              <HubRounded
                sx={{
                  fontSize: 48,
                  color: 'primary.main',
                  opacity: 0.75,
                  mb: 1,
                }}
              />
              <Typography variant="h6" sx={{ fontWeight: 700, mb: 0.5 }}>
                开始编排你的第一条多跳桥接链路
              </Typography>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ maxWidth: 520, mx: 'auto', mb: 2.5, lineHeight: 1.6 }}
              >
                只需两步：先在「住宅 IP 池」导入你单独购买的住宅 IP，再点击「一键自动桥接」，系统会自动将你的普通订阅作为第 1 跳中转，绑定到住宅 IP 作为最终出口。
              </Typography>
              <Stack
                direction="row"
                spacing={1.5}
                sx={{ justifyContent: 'center', flexWrap: 'wrap' }}
              >
                <Button
                  variant="contained"
                  startIcon={<HomeRounded />}
                  onClick={() => setTab('pool')}
                >
                  第 1 步：去导入住宅 IP
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<AddRounded />}
                  onClick={() => createChain()}
                >
                  手动创建多跳链路
                </Button>
              </Stack>
            </Paper>
          )}

          {sourceProfiles.length === 0 && (
            <Alert severity="info" sx={{ borderRadius: 2.5 }}>
              提示：当前未检测到普通订阅配置。你可以先前往左侧「订阅」页面导入你的普通机场/节点订阅，再回到这里选择它作为前置中转源。
            </Alert>
          )}
        </Stack>
      )}

      {/* Tab 2: Residential IP Pool */}
      {tab === 'pool' && (
        <ResidentialPoolPanel
          pool={state.residentialPool}
          onAddBatch={(items) => {
            addResidentialProxies(items)
            showNotice.success(`已导入 ${items.length} 个住宅 IP`)
          }}
          onUpdate={updateResidentialProxy}
          onDelete={deleteResidentialProxy}
          onQuickBridge={handleQuickAutoBridge}
        />
      )}

      {/* Tab 3: Split Routing Rules */}
      {tab === 'routing' && (
        <RoutingRulesPanel
          routing={state.routing}
          onChange={updateRouting}
        />
      )}

      {/* Tab 4: Anti-Leak Protection */}
      {tab === 'security' && (
        <AntiLeakPanel settings={state.antiLeak} onChange={updateAntiLeak} />
      )}

      {/* YAML Preview Dialog */}
      <Dialog
        open={yamlPreviewOpen}
        onClose={() => setYamlPreviewOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontWeight: 700,
          }}
        >
          生成的 Mihomo 桥接配置（YAML 预览）
          <Button
            size="small"
            startIcon={<ContentCopyRounded />}
            onClick={handleCopyYaml}
          >
            复制 YAML
          </Button>
        </DialogTitle>
        <DialogContent dividers>
          <Box
            component="pre"
            sx={{
              m: 0,
              p: 2,
              borderRadius: 2,
              overflow: 'auto',
              maxHeight: 460,
              fontSize: '0.78rem',
              fontFamily: 'monospace',
              bgcolor:
                theme.palette.mode === 'dark' ? '#0f172a' : '#f8fafc',
              border: `1px solid ${theme.palette.divider}`,
            }}
          >
            {generated.yamlText}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setYamlPreviewOpen(false)}>关闭</Button>
          <Button
            variant="contained"
            startIcon={<RocketLaunchRounded />}
            disabled={applying}
            onClick={() => {
              setYamlPreviewOpen(false)
              void handleApplyBridgeProfile()
            }}
          >
            立即生成并启用
          </Button>
        </DialogActions>
      </Dialog>
    </BasePage>
  )
}

export default BridgePage
