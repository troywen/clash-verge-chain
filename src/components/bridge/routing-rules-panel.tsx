import {
  AddRounded,
  AltRouteRounded,
  AppsRounded,
  AutoAwesomeRounded,
  CheckCircleOutlineRounded,
  LanguageRounded,
  PublicRounded,
  SearchRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { type ReactNode, useState } from 'react'

import {
  type BridgeRoutingSettings,
  ROUTING_PRESETS,
  type UnmatchedFallback,
} from '@/utils/bridge'

interface RoutingRulesPanelProps {
  routing: BridgeRoutingSettings
  onChange: (patch: Partial<BridgeRoutingSettings>) => void
}

function splitInputTokens(raw: string): string[] {
  return raw
    .split(/[\r\n,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function mergeUnique(current: string[], incoming: string[]): string[] {
  const seen = new Set(current.map((s) => s.toLowerCase()))
  const next = [...current]
  for (const item of incoming) {
    const key = item.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      next.push(item)
    }
  }
  return next
}

interface RuleSectionProps {
  icon: ReactNode
  title: string
  hint: string
  placeholder: string
  values: string[]
  chipColor: 'primary' | 'warning' | 'info' | 'success'
  onAdd: (items: string[]) => void
  onRemove: (value: string) => void
}

const RuleSection = ({
  icon,
  title,
  hint,
  placeholder,
  values,
  chipColor,
  onAdd,
  onRemove,
}: RuleSectionProps) => {
  const [draft, setDraft] = useState('')

  const handleSubmit = () => {
    const tokens = splitInputTokens(draft)
    if (tokens.length === 0) return
    onAdd(tokens)
    setDraft('')
  }

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
        {icon}
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          {title}
        </Typography>
        <Chip
          size="small"
          label={`${values.length} 条`}
          color={values.length > 0 ? chipColor : 'default'}
          sx={{ height: 20, fontSize: '0.68rem', fontWeight: 700 }}
        />
      </Stack>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: 'block', mb: 1.25 }}
      >
        {hint}
      </Typography>

      <Stack direction="row" spacing={1} sx={{ mb: 1.25 }}>
        <TextField
          fullWidth
          size="small"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleSubmit()
            }
          }}
          placeholder={placeholder}
          slotProps={{
            input: { sx: { fontFamily: 'monospace', fontSize: '0.82rem' } },
          }}
        />
        <Button
          size="small"
          variant="contained"
          color={chipColor}
          startIcon={<AddRounded />}
          onClick={handleSubmit}
          sx={{ flexShrink: 0 }}
        >
          添加
        </Button>
      </Stack>

      {values.length > 0 ? (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
          {values.map((item) => (
            <Chip
              key={item}
              size="small"
              label={item}
              color={chipColor}
              variant="outlined"
              onDelete={() => onRemove(item)}
              sx={{ fontFamily: 'monospace', fontWeight: 600 }}
            />
          ))}
        </Stack>
      ) : (
        <Typography variant="caption" color="text.secondary">
          暂无规则，可在上方输入（支持逗号、空格或换行一次添加多条）。
        </Typography>
      )}
    </Paper>
  )
}

export const RoutingRulesPanel = ({
  routing,
  onChange,
}: RoutingRulesPanelProps) => {
  const theme = useTheme()
  const totalRules =
    routing.domainSuffixes.length +
    routing.domainKeywords.length +
    routing.processNames.length

  const applyPreset = (suffixes: string[]) => {
    onChange({
      mode: 'split',
      domainSuffixes: mergeUnique(routing.domainSuffixes, suffixes),
    })
  }

  return (
    <Stack spacing={2}>
      {/* Mode Selector Cards */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' },
          gap: 1.5,
        }}
      >
        <Paper
          variant="outlined"
          onClick={() => onChange({ mode: 'all' })}
          sx={{
            p: 2,
            borderRadius: 3,
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            borderColor:
              routing.mode === 'all'
                ? theme.palette.warning.main
                : theme.palette.divider,
            bgcolor:
              routing.mode === 'all'
                ? alpha(theme.palette.warning.main, theme.palette.mode === 'dark' ? 0.14 : 0.06)
                : theme.palette.background.paper,
            boxShadow:
              routing.mode === 'all'
                ? `0 6px 20px ${alpha(theme.palette.warning.main, 0.16)}`
                : 'none',
          }}
        >
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 0.75 }}>
            <PublicRounded color={routing.mode === 'all' ? 'warning' : 'action'} />
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              全部流量走住宅 IP（全局隐私）
            </Typography>
            {routing.mode === 'all' && (
              <Chip size="small" color="warning" label="当前模式" sx={{ height: 20, fontWeight: 700 }} />
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.55, display: 'block' }}>
            除局域网外的所有网页和应用都经过你的多跳桥接链路出口，最安全、防泄漏最强。
          </Typography>
        </Paper>

        <Paper
          variant="outlined"
          onClick={() => onChange({ mode: 'split' })}
          sx={{
            p: 2,
            borderRadius: 3,
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            borderColor:
              routing.mode === 'split'
                ? theme.palette.primary.main
                : theme.palette.divider,
            bgcolor:
              routing.mode === 'split'
                ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.14 : 0.06)
                : theme.palette.background.paper,
            boxShadow:
              routing.mode === 'split'
                ? `0 6px 20px ${alpha(theme.palette.primary.main, 0.16)}`
                : 'none',
          }}
        >
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 0.75 }}>
            <AltRouteRounded color={routing.mode === 'split' ? 'primary' : 'action'} />
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              分应用 / 分域名走住宅 IP（省流量）
            </Typography>
            {routing.mode === 'split' && (
              <Chip
                size="small"
                color="primary"
                label={`当前模式 · ${totalRules} 条`}
                sx={{ height: 20, fontWeight: 700 }}
              />
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.55, display: 'block' }}>
            仅命中的指定域名、关键词或软件（如浏览器）走珍贵的住宅 IP，其余流量走普通订阅或直连。
          </Typography>
        </Paper>
      </Box>

      {/* China Mainland Direct Bypass & Whitelist (Active in ALL modes) */}
      <Paper
        variant="outlined"
        sx={{
          p: 2,
          borderRadius: 3,
          borderColor: routing.bypassChina
            ? alpha(theme.palette.success.main, 0.5)
            : theme.palette.divider,
          bgcolor: routing.bypassChina
            ? alpha(
                theme.palette.success.main,
                theme.palette.mode === 'dark' ? 0.1 : 0.04,
              )
            : theme.palette.background.paper,
        }}
      >
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
            <CheckCircleOutlineRounded
              color={routing.bypassChina ? 'success' : 'action'}
              sx={{ mt: 0.25 }}
            />
            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.25 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  绕过中国大陆网站（自动直连，推荐开启）
                </Typography>
                <Chip
                  size="small"
                  color={routing.bypassChina ? 'success' : 'default'}
                  label={routing.bypassChina ? '已启用直连白名单' : '已关闭'}
                  sx={{ height: 20, fontSize: '0.68rem', fontWeight: 700 }}
                />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.5 }}>
                开启后，<code>.cn</code>、<code>GEOSITE,cn</code>、<code>GEOIP,CN</code> 与内网域名都会直接连接并使用国内 DoH 解析，不再绕道海外住宅 IP，避免国内网站变慢或浪费流量。
              </Typography>
            </Box>
          </Stack>
          <Switch
            color="success"
            checked={routing.bypassChina}
            onChange={(_, checked) => onChange({ bypassChina: checked })}
          />
        </Stack>
      </Paper>

      <RuleSection
        icon={<CheckCircleOutlineRounded color="success" fontSize="small" />}
        title="自定义直连白名单（DIRECT，最高优先级）"
        hint="无论当前是全局住宅 IP 还是分流模式，这里的域名都会强制直连，不走住宅 IP（适合国内常用站点或公司内网）。"
        placeholder="例如：bilibili.com, taobao.com, qq.com, mycompany.internal"
        values={routing.directDomains}
        chipColor="success"
        onAdd={(items) =>
          onChange({
            directDomains: mergeUnique(routing.directDomains, items),
          })
        }
        onRemove={(val) =>
          onChange({
            directDomains: routing.directDomains.filter((x) => x !== val),
          })
        }
      />

      <Alert severity="info" sx={{ borderRadius: 2.5 }}>
        <strong>TUN 模式安全提示：</strong>生成的配置已自动将回环与局域网（<code>127.0.0.0/8</code>、<code>10.0.0.0/8</code>、<code>172.16.0.0/12</code>、<code>192.168.0.0/16</code>）加入 <code>route-exclude-address</code>，并为 <code>dns.alidns.com</code> / <code>doh.pub</code> 配置直连与独立 <code>direct-nameserver</code>，降低在 Windows 开启 TUN 时的 DNS 死锁与断网风险。
      </Alert>

      {/* Split Rules Editor */}
      {routing.mode === 'split' && (
        <Stack spacing={1.75}>
          {/* Fallback & Presets */}
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                alignItems: { xs: 'stretch', sm: 'center' },
                justifyContent: 'space-between',
                mb: 1.5,
              }}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <AutoAwesomeRounded color="primary" fontSize="small" />
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  一键添加常用场景域名预设
                </Typography>
              </Stack>

              <FormControl size="small" sx={{ minWidth: 230 }}>
                <InputLabel>未命中流量的默认去向</InputLabel>
                <Select
                  label="未命中流量的默认去向"
                  value={routing.unmatchedFallback}
                  onChange={(e) =>
                    onChange({
                      unmatchedFallback: e.target.value as UnmatchedFallback,
                    })
                  }
                >
                  <MenuItem value="transit">走普通订阅（前置中转组）</MenuItem>
                  <MenuItem value="direct">直连（DIRECT）</MenuItem>
                </Select>
              </FormControl>
            </Stack>

            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
              {ROUTING_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  size="small"
                  variant="outlined"
                  startIcon={<AddRounded />}
                  onClick={() => applyPreset(preset.domainSuffixes)}
                  sx={{ borderRadius: 2 }}
                  title={preset.description}
                >
                  {preset.label}（{preset.domainSuffixes.length}）
                </Button>
              ))}
            </Stack>
          </Paper>

          {totalRules === 0 && (
            <Alert severity="info" sx={{ borderRadius: 2.5 }}>
              当前为分流模式，但尚未添加规则。所有流量将走上方选择的「未命中默认去向」。点击预设按钮或下方添加域名/应用名即可生效。
            </Alert>
          )}

          <RuleSection
            icon={<LanguageRounded color="primary" fontSize="small" />}
            title="域名后缀（DOMAIN-SUFFIX）"
            hint="输入根域名即可匹配其全部子域名，例如 openai.com 会同时匹配 chat.openai.com 和 api.openai.com。"
            placeholder="例如：openai.com, claude.ai, paypal.com"
            values={routing.domainSuffixes}
            chipColor="primary"
            onAdd={(items) =>
              onChange({
                domainSuffixes: mergeUnique(routing.domainSuffixes, items),
              })
            }
            onRemove={(val) =>
              onChange({
                domainSuffixes: routing.domainSuffixes.filter((x) => x !== val),
              })
            }
          />

          <RuleSection
            icon={<SearchRounded color="info" fontSize="small" />}
            title="域名关键词（DOMAIN-KEYWORD）"
            hint="只要网址域名包含该关键词就会走住宅 IP 出口，适合模糊匹配同一系列站点。"
            placeholder="例如：anthropic, stripe, shopify"
            values={routing.domainKeywords}
            chipColor="info"
            onAdd={(items) =>
              onChange({
                domainKeywords: mergeUnique(routing.domainKeywords, items),
              })
            }
            onRemove={(val) =>
              onChange({
                domainKeywords: routing.domainKeywords.filter((x) => x !== val),
              })
            }
          />

          <RuleSection
            icon={<AppsRounded color="warning" fontSize="small" />}
            title="应用进程名（PROCESS-NAME）"
            hint="让指定软件的所有联网流量走住宅 IP（建议同时开启 TUN 模式以便内核识别进程名）。"
            placeholder="例如：chrome.exe, msedge.exe, Telegram.exe"
            values={routing.processNames}
            chipColor="warning"
            onAdd={(items) =>
              onChange({
                processNames: mergeUnique(routing.processNames, items),
              })
            }
            onRemove={(val) =>
              onChange({
                processNames: routing.processNames.filter((x) => x !== val),
              })
            }
          />
        </Stack>
      )}
    </Stack>
  )
}
