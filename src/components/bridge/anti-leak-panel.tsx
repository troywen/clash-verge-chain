import {
  DnsRounded,
  GppGoodRounded,
  LanRounded,
  PublicOffRounded,
  ShieldRounded,
} from '@mui/icons-material'
import {
  Box,
  Chip,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { type ReactNode, useState } from 'react'

import type { AntiLeakSettings } from '@/utils/bridge'

interface AntiLeakPanelProps {
  settings: AntiLeakSettings
  onChange: (patch: Partial<AntiLeakSettings>) => void
}

interface ToggleCardProps {
  icon: ReactNode
  title: string
  badge: string
  description: string
  tip: string
  checked: boolean
  onToggle: (checked: boolean) => void
  color: 'success' | 'warning' | 'info' | 'primary'
}

const ToggleCard = ({
  icon,
  title,
  badge,
  description,
  tip,
  checked,
  onToggle,
  color,
}: ToggleCardProps) => {
  const theme = useTheme()
  const palette = theme.palette[color]

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2,
        borderRadius: 3,
        transition: 'all 0.2s ease',
        borderColor: checked
          ? alpha(palette.main, 0.5)
          : theme.palette.divider,
        bgcolor: checked
          ? alpha(palette.main, theme.palette.mode === 'dark' ? 0.1 : 0.04)
          : theme.palette.background.paper,
      }}
    >
      <Stack
        direction="row"
        spacing={1.5}
        sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              bgcolor: alpha(palette.main, 0.14),
              color: palette.main,
            }}
          >
            {icon}
          </Box>
          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {title}
              </Typography>
              <Chip
                size="small"
                label={checked ? badge : '已关闭'}
                color={checked ? color : 'default'}
                sx={{ height: 20, fontSize: '0.68rem', fontWeight: 600 }}
              />
            </Stack>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ lineHeight: 1.55 }}
            >
              {description}
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 0.75, opacity: 0.85 }}
            >
              说明：{tip}
            </Typography>
          </Box>
        </Stack>
        <Switch
          checked={checked}
          color={color}
          onChange={(_, val) => onToggle(val)}
        />
      </Stack>
    </Paper>
  )
}

export const AntiLeakPanel = ({ settings, onChange }: AntiLeakPanelProps) => {
  const [dnsDraft, setDnsDraft] = useState(settings.dnsServers.join('\n'))
  const activeCount = [
    settings.forceFakeIp,
    settings.killSwitch,
    settings.strictRoute,
    settings.disableIpv6,
  ].filter(Boolean).length

  return (
    <Stack spacing={2}>
      <Paper
        variant="outlined"
        sx={{ p: 2, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <ShieldRounded color={activeCount >= 3 ? 'success' : 'warning'} />
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              防泄漏安全护盾
            </Typography>
            <Typography variant="caption" color="text.secondary">
              修改后请点击右上角「生成并启用桥接配置」，规则会立即写入并生效。
            </Typography>
          </Box>
        </Stack>
        <Chip
          label={`已开启 ${activeCount} / 4 项防护`}
          color={activeCount >= 3 ? 'success' : 'warning'}
          sx={{ fontWeight: 700 }}
        />
      </Paper>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' },
          gap: 1.5,
        }}
      >
        <ToggleCard
          icon={<DnsRounded fontSize="small" />}
          title="强制 fake-ip DNS 模式"
          badge="推荐开启"
          color="success"
          description="将域名解析交给代理链路内部完成，防止本地宽带 DNS 抢先解析并暴露真实地区。"
          tip="开启后会启用 respect-rules 与远程 DoH，适合对 IP 纯净度要求高的账号场景。"
          checked={settings.forceFakeIp}
          onToggle={(forceFakeIp) => onChange({ forceFakeIp })}
        />

        <ToggleCard
          icon={<GppGoodRounded fontSize="small" />}
          title="断链保护（Kill-Switch）"
          badge="宁断不漏"
          color="warning"
          description="当你的住宅 IP 掉线或超时，自动禁止回退到 DIRECT 直连，避免瞬间暴露真实 IP。"
          tip="关闭后桥接组内会保留「前置中转组」与 DIRECT 作为备用出口。"
          checked={settings.killSwitch}
          onToggle={(killSwitch) => onChange({ killSwitch })}
        />

        <ToggleCard
          icon={<LanRounded fontSize="small" />}
          title="TUN 严格路由（strict-route）"
          badge="强防护"
          color="info"
          description="在使用 TUN 虚拟网卡模式时写入严格路由与 DNS 劫持规则，减少应用绕过代理。"
          tip="仅在开启 TUN 模式时生效；如遇局域网特殊设备访问问题可临时关闭。"
          checked={settings.strictRoute}
          onToggle={(strictRoute) => onChange({ strictRoute })}
        />

        <ToggleCard
          icon={<PublicOffRounded fontSize="small" />}
          title="关闭 IPv6（防双栈泄漏）"
          badge="推荐开启"
          color="primary"
          description="大多数住宅 IP 为纯 IPv4，禁用 IPv6 可防止浏览器通过 IPv6 直连泄露本机地址。"
          tip="同时关闭内核顶层 ipv6 与 DNS ipv6 解析，确保流量统一走 IPv4 桥接链路。"
          checked={settings.disableIpv6}
          onToggle={(disableIpv6) => onChange({ disableIpv6 })}
        />
      </Box>

      {settings.forceFakeIp && (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
            远程加密 DNS（DoH / DoT，每行一个）
          </Typography>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', mb: 1.5 }}
          >
            建议保留 Cloudflare 与 Google 的 HTTPS DNS，留空时将自动使用默认配置。
          </Typography>
          <TextField
            fullWidth
            multiline
            minRows={2}
            maxRows={4}
            size="small"
            value={dnsDraft}
            onChange={(e) => {
              const value = e.target.value
              setDnsDraft(value)
              onChange({
                dnsServers: value
                  .split(/\r?\n/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }}
            placeholder={'https://1.1.1.1/dns-query\nhttps://dns.google/dns-query'}
            slotProps={{
              input: {
                sx: { fontFamily: 'monospace', fontSize: '0.82rem' },
              },
            }}
          />
        </Paper>
      )}
    </Stack>
  )
}
