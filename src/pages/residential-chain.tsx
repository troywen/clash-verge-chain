import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import HubOutlinedIcon from '@mui/icons-material/HubOutlined'
import NetworkCheckRoundedIcon from '@mui/icons-material/NetworkCheckRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  FormLabel,
  IconButton,
  InputLabel,
  ListSubheader,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { useCallback, useEffect, useState } from 'react'

import { BasePage } from '@/components/base'
import {
  type ChainCandidates,
  type ChainConfig,
  type ChainNode,
  type ChainProxyType,
  DEFAULT_GROUP_NAME,
  DIALER_AUTO,
  DIALER_DIRECT,
  defaultChainConfig,
  type ExitIpInfo,
  formatExitKind,
  formatExitLocation,
  type FrontGroupType,
  getFrontRuntimeName,
  getNodeRuntimeName,
  getResidentialChains,
  parseProxyLine,
  queryChainCandidates,
  queryChainExitIp,
  saveResidentialChains,
} from '@/services/residential-chain'

const CUSTOM_DIALER = '__custom__'

const createId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

const maskServer = (server: string) => {
  const parts = server.split('.')
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    return `${parts[0]}.${parts[1]}.*.${parts[3]}`
  }
  return server
}

interface CheckResultState {
  title: string
  targetLabel: string
  isDirect: boolean
  frontName: string | null
  frontInfo: ExitIpInfo | null
  exitInfo: ExitIpInfo
  node?: ChainNode
}

const ResidentialChainPage = () => {
  const [config, setConfig] = useState<ChainConfig>(defaultChainConfig)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{
    severity: 'success' | 'error' | 'info'
    text: string
  } | null>(null)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editingNode, setEditingNode] = useState<ChainNode | null>(null)
  const [candidates, setCandidates] = useState<ChainCandidates>({
    groups: [],
    proxies: [],
  })
  const [pasteText, setPasteText] = useState('')
  const [pasteHint, setPasteHint] = useState(
    '支持：IP:端口:用户名:密码、用户名:密码@IP:端口、socks5://… / http://… 链接',
  )
  const [form, setForm] = useState<ChainNode>({
    id: '',
    name: '',
    enabled: true,
    type: 'socks5',
    server: '',
    port: 0,
    username: '',
    password: '',
    tls: false,
    skipCertVerify: false,
    udp: true,
    dialer: DIALER_AUTO,
  })
  const [dialerMode, setDialerMode] = useState<string>(DIALER_AUTO)
  const [customDialer, setCustomDialer] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const [checking, setChecking] = useState(false)
  const [checkResult, setCheckResult] = useState<CheckResultState | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const [cfg, cand] = await Promise.all([
        getResidentialChains(),
        queryChainCandidates().catch(() => ({ groups: [], proxies: [] })),
      ])
      setConfig(cfg)
      setCandidates(cand)
    } catch (err) {
      setNotice({ severity: 'error', text: `加载配置失败：${String(err)}` })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const persist = async (next: ChainConfig, message?: string) => {
    setConfig(next)
    setSaving(true)
    try {
      await saveResidentialChains(next)
      setNotice({
        severity: 'success',
        text: message ?? '已保存并热重载运行时配置',
      })
      const cand = await queryChainCandidates().catch(() => candidates)
      setCandidates(cand)
    } catch (err) {
      setNotice({ severity: 'error', text: `保存失败：${String(err)}` })
    } finally {
      setSaving(false)
    }
  }

  const openEditor = async (node?: ChainNode) => {
    const cand = await queryChainCandidates().catch(() => candidates)
    setCandidates(cand)

    const base: ChainNode = node
      ? { ...node }
      : {
          id: createId(),
          name: '',
          enabled: true,
          type: 'socks5',
          server: '',
          port: 0,
          username: '',
          password: '',
          tls: false,
          skipCertVerify: false,
          udp: true,
          dialer: DIALER_AUTO,
        }

    setEditingNode(node ?? null)
    setForm(base)
    setPasteText('')
    setPasteHint(
      '支持：IP:端口:用户名:密码、用户名:密码@IP:端口、socks5://… / http://… 链接',
    )
    setFormError(null)

    const isKnown =
      base.dialer === DIALER_AUTO ||
      base.dialer === DIALER_DIRECT ||
      cand.groups.includes(base.dialer) ||
      cand.proxies.includes(base.dialer)
    if (isKnown) {
      setDialerMode(base.dialer)
      setCustomDialer('')
    } else {
      setDialerMode(CUSTOM_DIALER)
      setCustomDialer(base.dialer)
    }
    setEditorOpen(true)
  }

  const handlePasteChange = (value: string) => {
    setPasteText(value)
    if (!value.trim()) {
      setPasteHint(
        '支持：IP:端口:用户名:密码、用户名:密码@IP:端口、socks5://… / http://… 链接',
      )
      return
    }
    const parsed = parseProxyLine(value)
    if (!parsed) {
      setPasteHint('❌ 无法识别，请检查格式')
      return
    }
    setForm((prev) => ({
      ...prev,
      server: parsed.server,
      port: parsed.port,
      username: parsed.username,
      password: parsed.password,
      type: parsed.type ?? prev.type,
      tls: parsed.tls ? true : prev.tls,
      name: prev.name.trim() ? prev.name : `住宅IP ${parsed.server}`,
    }))
    setPasteHint(
      `✅ 已识别：${parsed.server}:${parsed.port}` +
        (parsed.username ? '（含用户名密码）' : '') +
        (parsed.type === null
          ? '。商家没写协议时一般先试 SOCKS5，不通再换 HTTP'
          : ''),
    )
  }

  const handleSaveNode = async () => {
    const server = form.server.trim()
    const port = Number(form.port)
    if (!server) {
      setFormError('请填写服务器地址 / IP')
      return
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setFormError('端口应为 1 - 65535 的整数')
      return
    }
    const resolvedDialer =
      dialerMode === CUSTOM_DIALER ? customDialer.trim() : dialerMode
    if (dialerMode === CUSTOM_DIALER && !resolvedDialer) {
      setFormError('请输入自定义前置策略组或节点名称')
      return
    }

    const node: ChainNode = {
      ...form,
      name: form.name.trim() || `住宅IP ${server}`,
      server,
      port,
      username: form.username.trim(),
      dialer: resolvedDialer,
    }
    const nodes = editingNode
      ? config.nodes.map((n) => (n.id === editingNode.id ? node : n))
      : [...config.nodes, node]

    setEditorOpen(false)
    await persist(
      { ...config, nodes },
      editingNode ? '落地节点已更新并重载配置' : '落地节点已添加并重载配置',
    )
  }

  const handleDeleteNode = async (node: ChainNode) => {
    const ok = window.confirm(`确定删除落地节点「${getNodeRuntimeName(node)}」？`)
    if (!ok) return
    await persist(
      { ...config, nodes: config.nodes.filter((n) => n.id !== node.id) },
      '落地节点已删除',
    )
  }

  const dialerLabel = (dialer: string) => {
    if (!dialer || dialer === DIALER_AUTO) {
      return `🔗 自动前置组「${config.frontGroupName || '🔗 前置节点'}」`
    }
    if (dialer === DIALER_DIRECT) {
      return '直连（不经由机场）'
    }
    return dialer
  }

  const runCheckNode = async (node: ChainNode) => {
    if (!config.enabled || !node.enabled) {
      setNotice({
        severity: 'info',
        text: '请先开启「启用多重桥接」和该落地节点的开关，等待重载后再检测。',
      })
      return
    }
    setChecking(true)
    try {
      const runtimeName = getNodeRuntimeName(node)
      const exitInfo = await queryChainExitIp(runtimeName)
      const expectedFront = getFrontRuntimeName(config, node)
      const actualFrontName =
        exitInfo.dialerPath.split(' → ')[0]?.trim() || expectedFront || null
      let frontInfo: ExitIpInfo | null = null
      if (actualFrontName && node.dialer !== DIALER_DIRECT) {
        frontInfo = await queryChainExitIp(actualFrontName)
      }
      setCheckResult({
        title: exitInfo.ok ? '出口 IP 检测结果' : '出口 IP 检测失败',
        targetLabel: `${runtimeName} (${node.type.toUpperCase()})`,
        isDirect: node.dialer === DIALER_DIRECT,
        frontName: actualFrontName,
        frontInfo,
        exitInfo,
        node,
      })
    } catch (err) {
      setNotice({ severity: 'error', text: `检测出错：${String(err)}` })
    } finally {
      setChecking(false)
    }
  }

  const runCheckGroup = async () => {
    if (!config.enabled || !config.nodes.some((n) => n.enabled)) {
      setNotice({
        severity: 'info',
        text: '请先启用多重桥接并至少启用一个落地节点。',
      })
      return
    }
    const groupName =
      config.groupName.replaceAll('`', '').trim() || DEFAULT_GROUP_NAME
    setChecking(true)
    try {
      const exitInfo = await queryChainExitIp(groupName)
      const actualFrontName =
        exitInfo.dialerPath.split(' → ')[0]?.trim() || null
      let frontInfo: ExitIpInfo | null = null
      if (actualFrontName) {
        frontInfo = await queryChainExitIp(actualFrontName)
      }
      setCheckResult({
        title: exitInfo.ok ? '当前落地出口 IP' : '出口 IP 检测失败',
        targetLabel: groupName,
        isDirect: !actualFrontName,
        frontName: actualFrontName,
        frontInfo,
        exitInfo,
      })
    } catch (err) {
      setNotice({ severity: 'error', text: `检测出错：${String(err)}` })
    } finally {
      setChecking(false)
    }
  }

  const handleSwitchProtocolAndRetry = async () => {
    const target = checkResult?.node
    if (!target) return
    const nextType: ChainProxyType = target.type === 'http' ? 'socks5' : 'http'
    const updated: ChainNode = { ...target, type: nextType }
    const nextConfig: ChainConfig = {
      ...config,
      nodes: config.nodes.map((n) => (n.id === target.id ? updated : n)),
    }
    setCheckResult(null)
    await persist(nextConfig, `已切换为 ${nextType.toUpperCase()}，正在重测…`)
    await new Promise((r) => setTimeout(r, 900))
    await runCheckNode(updated)
  }

  const enabledCount = config.nodes.filter((n) => n.enabled).length

  return (
    <BasePage
      title="多重桥接 · 住宅IP落地"
      header={
        <Stack direction="row" spacing={1}>
          <Tooltip title="刷新配置与节点列表">
            <IconButton size="small" onClick={() => void reload()} disabled={loading}>
              <RefreshRoundedIcon />
            </IconButton>
          </Tooltip>
          <Button
            variant="contained"
            size="small"
            startIcon={<AddRoundedIcon />}
            onClick={() => void openEditor()}
          >
            添加住宅IP
          </Button>
        </Stack>
      }
    >
      <Stack spacing={2} sx={{ pb: 3 }}>
        {notice && (
          <Alert severity={notice.severity} onClose={() => setNotice(null)}>
            {notice.text}
          </Alert>
        )}

        <Alert
          severity={
            !config.enabled || enabledCount === 0 ? 'info' : 'success'
          }
          icon={<HubOutlinedIcon />}
        >
          {!config.enabled
            ? '多重桥接已关闭（当前使用原始订阅配置）。'
            : enabledCount === 0
              ? '还没有已启用的落地节点。点击右上角「添加住宅IP」，粘贴 IP:端口:用户名:密码 即可。'
              : `已启用 ${enabledCount} 个落地节点：本机 → 前置节点(机场) → 住宅IP → 目标网站。订阅更新不会丢失。`}
        </Alert>

        <Card variant="outlined">
          <CardContent>
            <Stack spacing={1}>
              <FormControlLabel
                control={
                  <Switch
                    checked={config.enabled}
                    disabled={saving}
                    onChange={(e) =>
                      void persist({ ...config, enabled: e.target.checked })
                    }
                  />
                }
                label={
                  <Box>
                    <Typography variant="body1" sx={{ fontWeight: 600 }}>
                      启用多重桥接
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      关闭后恢复为原始订阅配置（不删除已保存的落地节点）
                    </Typography>
                  </Box>
                }
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={config.expose}
                    disabled={saving}
                    onChange={(e) =>
                      void persist({ ...config, expose: e.target.checked })
                    }
                  />
                }
                label={
                  <Box>
                    <Typography variant="body1" sx={{ fontWeight: 600 }}>
                      加入订阅的策略组
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      自动把「{config.groupName}」加入订阅里所有手动选择的策略组，方便在「代理」页切换
                    </Typography>
                  </Box>
                }
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={config.pinToTop}
                    disabled={saving}
                    onChange={(e) =>
                      void persist({ ...config, pinToTop: e.target.checked })
                    }
                  />
                }
                label={
                  <Box>
                    <Typography variant="body1" sx={{ fontWeight: 600 }}>
                      置顶为默认出口
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      放在策略组第一位（直连 / 拦截类策略组不受影响）
                    </Typography>
                  </Box>
                }
              />

              <Divider sx={{ my: 1 }} />

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ alignItems: { sm: 'center' } }}
              >
                <FormControl size="small" sx={{ minWidth: 260 }}>
                  <InputLabel id="front-type-label">
                    「{config.frontGroupName}」工作方式
                  </InputLabel>
                  <Select
                    labelId="front-type-label"
                    value={config.frontGroupType}
                    label={`「${config.frontGroupName}」工作方式`}
                    disabled={saving}
                    onChange={(e) =>
                      void persist({
                        ...config,
                        frontGroupType: e.target.value as FrontGroupType,
                      })
                    }
                  >
                    <MenuItem value="select">手动选择（在「代理」页挑选机场节点）</MenuItem>
                    <MenuItem value="url-test">自动测速（选延迟最低的机场节点）</MenuItem>
                    <MenuItem value="fallback">故障转移（节点失效自动切换）</MenuItem>
                  </Select>
                </FormControl>

                <TextField
                  size="small"
                  label="本地探测端口"
                  type="number"
                  sx={{ width: 150 }}
                  value={config.probePort}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (Number.isInteger(v) && v >= 0 && v <= 65535) {
                      setConfig((prev) => ({ ...prev, probePort: v }))
                    }
                  }}
                  onBlur={() => void persist(config)}
                  helperText="仅监听 127.0.0.1"
                />
              </Stack>
            </Stack>
          </CardContent>
        </Card>

        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            落地节点（住宅IP）
          </Typography>
          {config.nodes.length > 0 && (
            <Button
              variant="outlined"
              size="small"
              startIcon={
                checking ? (
                  <CircularProgress size={14} />
                ) : (
                  <NetworkCheckRoundedIcon />
                )
              }
              disabled={checking}
              onClick={() => void runCheckGroup()}
            >
              检测「{config.groupName}」当前出口 IP
            </Button>
          )}
        </Stack>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress size={28} />
          </Box>
        ) : config.nodes.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}>
            <Typography color="text.secondary" gutterBottom>
              还没有添加住宅 IP 落地节点
            </Typography>
            <Button
              variant="contained"
              startIcon={<AddRoundedIcon />}
              onClick={() => void openEditor()}
            >
              添加第一个落地节点
            </Button>
          </Paper>
        ) : (
          <Stack spacing={1.5}>
            {config.nodes.map((node) => (
              <Card key={node.id} variant="outlined">
                <CardContent sx={{ pb: '12px !important' }}>
                  <Stack
                    direction="row"
                    sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                    spacing={1}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                        🏠 {getNodeRuntimeName(node)}
                      </Typography>
                      <Chip
                        size="small"
                        label={node.type.toUpperCase()}
                        variant="outlined"
                      />
                      {node.username && (
                        <Chip size="small" label="有认证" variant="outlined" />
                      )}
                      {node.tls && (
                        <Chip size="small" label="TLS" variant="outlined" />
                      )}
                    </Stack>
                    <Switch
                      checked={node.enabled}
                      disabled={saving}
                      onChange={(e) =>
                        void persist({
                          ...config,
                          nodes: config.nodes.map((n) =>
                            n.id === node.id
                              ? { ...n, enabled: e.target.checked }
                              : n,
                          ),
                        })
                      }
                    />
                  </Stack>

                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 0.5 }}
                  >
                    地址：{maskServer(node.server)}:{node.port}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    链路：本机 → {dialerLabel(node.dialer)} → 住宅IP → 目标网站
                  </Typography>

                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ justifyContent: 'flex-end', mt: 1 }}
                  >
                    <Button
                      size="small"
                      startIcon={
                        checking ? (
                          <CircularProgress size={14} />
                        ) : (
                          <NetworkCheckRoundedIcon />
                        )
                      }
                      disabled={checking}
                      onClick={() => void runCheckNode(node)}
                    >
                      检测出口
                    </Button>
                    <Button
                      size="small"
                      startIcon={<EditOutlinedIcon />}
                      onClick={() => void openEditor(node)}
                    >
                      编辑
                    </Button>
                    <Button
                      size="small"
                      color="error"
                      startIcon={<DeleteOutlineRoundedIcon />}
                      onClick={() => void handleDeleteNode(node)}
                    >
                      删除
                    </Button>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }} gutterBottom>
            工作原理与使用提示
          </Typography>
          <Typography variant="body2" color="text.secondary" component="div">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li>
                普通订阅（机场）负责翻墙与加速，住宅 IP 负责最终出口，网站看到的是你的住宅 IP。
              </li>
              <li>
                落地节点保存在独立的 <code>chains.json</code> 中，更新或切换订阅不会丢失，也不会修改原订阅文件。
              </li>
              <li>
                商家只给 <code>IP:端口:用户名:密码</code> 时，一般先选 SOCKS5，点「检测出口」验证；不通可直接一键切换为 HTTP 重试。
              </li>
              <li>
                如果订阅里删除了你手动指定的前置节点，系统会自动回退到「{config.frontGroupName}」避免配置报错。
              </li>
            </ul>
          </Typography>
        </Paper>
      </Stack>

      {/* Add / Edit Dialog */}
      <Dialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          {editingNode ? '编辑落地节点' : '添加落地节点'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <TextField
              label="快速粘贴（IP:端口:用户名:密码）"
              multiline
              minRows={2}
              value={pasteText}
              onChange={(e) => handlePasteChange(e.target.value)}
              helperText={pasteHint}
              fullWidth
            />

            <TextField
              label="名称"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              fullWidth
              size="small"
            />

            <FormControl>
              <FormLabel>协议类型</FormLabel>
              <RadioGroup
                row
                value={form.type}
                onChange={(e) =>
                  setForm({ ...form, type: e.target.value as ChainProxyType })
                }
              >
                <FormControlLabel
                  value="socks5"
                  control={<Radio />}
                  label="SOCKS5"
                />
                <FormControlLabel
                  value="http"
                  control={<Radio />}
                  label="HTTP"
                />
              </RadioGroup>
            </FormControl>

            <Stack direction="row" spacing={2}>
              <TextField
                label="服务器地址 / IP"
                value={form.server}
                onChange={(e) => setForm({ ...form, server: e.target.value })}
                fullWidth
                size="small"
              />
              <TextField
                label="端口"
                type="number"
                value={form.port || ''}
                onChange={(e) =>
                  setForm({ ...form, port: Number(e.target.value) || 0 })
                }
                sx={{ width: 140 }}
                size="small"
              />
            </Stack>

            <Stack direction="row" spacing={2}>
              <TextField
                label="用户名（可选）"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                fullWidth
                size="small"
              />
              <TextField
                label="密码（可选）"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                fullWidth
                size="small"
              />
            </Stack>

            <FormControl size="small" fullWidth>
              <InputLabel id="dialer-select-label">
                前置节点（经由哪个机场策略组/节点）
              </InputLabel>
              <Select
                labelId="dialer-select-label"
                label="前置节点（经由哪个机场策略组/节点）"
                value={dialerMode}
                onChange={(e) => setDialerMode(e.target.value)}
              >
                <MenuItem value={DIALER_AUTO}>
                  🔗 自动前置组「{config.frontGroupName}」（订阅全部节点，推荐）
                </MenuItem>
                <MenuItem value={DIALER_DIRECT}>
                  直连（不经过机场，直接连住宅IP）
                </MenuItem>
                {candidates.groups.length > 0 && (
                  <ListSubheader>订阅策略组</ListSubheader>
                )}
                {candidates.groups.map((g) => (
                  <MenuItem key={`g:${g}`} value={g}>
                    📂 {g}
                  </MenuItem>
                ))}
                {candidates.proxies.length > 0 && (
                  <ListSubheader>订阅单节点</ListSubheader>
                )}
                {candidates.proxies.map((p) => (
                  <MenuItem key={`p:${p}`} value={p}>
                    ✈️ {p}
                  </MenuItem>
                ))}
                <MenuItem value={CUSTOM_DIALER}>✏️ 手动输入名称…</MenuItem>
              </Select>
            </FormControl>

            {dialerMode === CUSTOM_DIALER && (
              <TextField
                label="自定义前置策略组或节点名称（需与订阅完全一致）"
                value={customDialer}
                onChange={(e) => setCustomDialer(e.target.value)}
                fullWidth
                size="small"
              />
            )}

            <Stack>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.tls}
                    onChange={(e) =>
                      setForm({ ...form, tls: e.target.checked })
                    }
                  />
                }
                label="启用 TLS（商家注明 HTTPS / SOCKS5-TLS 时才勾选）"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.skipCertVerify}
                    onChange={(e) =>
                      setForm({ ...form, skipCertVerify: e.target.checked })
                    }
                  />
                }
                label="跳过证书验证"
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={form.udp}
                    onChange={(e) =>
                      setForm({ ...form, udp: e.target.checked })
                    }
                  />
                }
                label="UDP 转发（仅 SOCKS5，需前置与住宅IP均支持）"
              />
            </Stack>

            {formError && <Alert severity="error">{formError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditorOpen(false)}>取消</Button>
          <Button variant="contained" onClick={() => void handleSaveNode()}>
            保存
          </Button>
        </DialogActions>
      </Dialog>

      {/* Exit IP Check Result Dialog */}
      <Dialog
        open={Boolean(checkResult)}
        onClose={() => setCheckResult(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>{checkResult?.title}</DialogTitle>
        <DialogContent dividers>
          {checkResult && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  检测对象：{checkResult.targetLabel}
                </Typography>
                {checkResult.exitInfo.resolvedPath && (
                  <Typography variant="body2" color="text.secondary">
                    实际链路：
                    {checkResult.exitInfo.dialerPath
                      ? `本机 → ${checkResult.exitInfo.dialerPath} → ${checkResult.exitInfo.resolvedPath} → 目标网站`
                      : checkResult.isDirect
                        ? `本机 → ${checkResult.exitInfo.resolvedPath}（直连） → 目标网站`
                        : `本机 → ${checkResult.exitInfo.resolvedPath} → 目标网站`}
                  </Typography>
                )}
              </Box>

              {!checkResult.isDirect && checkResult.frontInfo && (
                <Paper variant="outlined" sx={{ p: 1.5 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }} gutterBottom>
                    前置出口（{checkResult.frontName ?? '机场'}）
                  </Typography>
                  {checkResult.frontInfo.ok ? (
                    <Typography variant="body2">
                      IP：{checkResult.frontInfo.ip}
                      <br />
                      地区：{formatExitLocation(checkResult.frontInfo) || '-'}
                      <br />
                      运营商：
                      {[
                        checkResult.frontInfo.isp,
                        checkResult.frontInfo.asn,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '-'}
                      <br />
                      性质：{formatExitKind(checkResult.frontInfo)}
                      <br />
                      耗时：{checkResult.frontInfo.latencyMs} ms（
                      {checkResult.frontInfo.source}）
                    </Typography>
                  ) : (
                    <Typography variant="body2" color="error">
                      前置查询失败：{checkResult.frontInfo.error}
                    </Typography>
                  )}
                </Paper>
              )}

              <Paper variant="outlined" sx={{ p: 1.5 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }} gutterBottom>
                  最终出口（住宅IP）
                </Typography>
                {checkResult.exitInfo.ok ? (
                  <Typography variant="body2">
                    IP：{checkResult.exitInfo.ip}
                    <br />
                    地区：{formatExitLocation(checkResult.exitInfo) || '-'}
                    <br />
                    运营商：
                    {[checkResult.exitInfo.isp, checkResult.exitInfo.asn]
                      .filter(Boolean)
                      .join(' · ') || '-'}
                    <br />
                    性质：{formatExitKind(checkResult.exitInfo)}
                    <br />
                    耗时：{checkResult.exitInfo.latencyMs} ms（
                    {checkResult.exitInfo.source}）
                  </Typography>
                ) : (
                  <Box>
                    <Typography variant="body2" color="error" gutterBottom>
                      连接失败：{checkResult.exitInfo.error}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      排查建议：① 不确定协议时点下方按钮切换 SOCKS5 / HTTP 重试；②
                      检查前置节点能否正常上网；③ 确认住宅 IP
                      账号密码无多余空格且未限制白名单。
                    </Typography>
                  </Box>
                )}
              </Paper>

              {checkResult.exitInfo.ok && (
                <Alert
                  severity={
                    checkResult.frontInfo?.ok &&
                    checkResult.exitInfo.ip === checkResult.frontInfo.ip
                      ? 'warning'
                      : checkResult.exitInfo.hasFlags &&
                          checkResult.exitInfo.hosting
                        ? 'warning'
                        : 'success'
                  }
                >
                  {checkResult.frontInfo?.ok &&
                  checkResult.exitInfo.ip === checkResult.frontInfo.ip
                    ? '最终出口 IP 与前置 IP 相同，请确认落地节点地址是否与前置重合。'
                    : checkResult.frontInfo?.ok &&
                        checkResult.exitInfo.hasFlags &&
                        !checkResult.exitInfo.hosting
                      ? `桥接成功！出口已从前置（${checkResult.frontInfo.ip}）切换为住宅/家宽 IP（${checkResult.exitInfo.ip}）。`
                      : checkResult.frontInfo?.ok &&
                          checkResult.exitInfo.hasFlags &&
                          checkResult.exitInfo.hosting
                        ? `桥接已生效（${checkResult.frontInfo.ip} → ${checkResult.exitInfo.ip}），但该出口被识别为机房/数据中心 IP，请向商家核实。`
                        : checkResult.frontInfo?.ok
                          ? `桥接已生效！最终出口已从前置（${checkResult.frontInfo.ip}）切换为 ${checkResult.exitInfo.ip}。`
                          : `连接成功，当前最终出口 IP 为 ${checkResult.exitInfo.ip}。`}
                </Alert>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          {checkResult && !checkResult.exitInfo.ok && checkResult.node && (
            <Button
              color="warning"
              onClick={() => void handleSwitchProtocolAndRetry()}
            >
              切换为 {checkResult.node.type === 'http' ? 'SOCKS5' : 'HTTP'} 并重试
            </Button>
          )}
          <Button variant="contained" onClick={() => setCheckResult(null)}>
            关闭
          </Button>
        </DialogActions>
      </Dialog>
    </BasePage>
  )
}

export default ResidentialChainPage
