import {
  CheckCircleRounded,
  ErrorRounded,
  NetworkCheckRounded,
  PublicRounded,
  SpeedRounded,
  VisibilityOffOutlined,
  VisibilityOutlined,
  WarningRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { useState } from 'react'
import { delayProxyByName } from 'tauri-plugin-mihomo-api'

import { getIpInfo } from '@/services/api'
import { BRIDGE_EXIT_GROUP_NAME, type ResidentialProxy } from '@/utils/bridge'

interface ExitIpCheckerProps {
  expectedResidential?: ResidentialProxy | null
}

interface ExitCheckResult {
  ip: string
  country: string
  countryCode: string
  city: string
  isp: string
  asn: number
  latencyMs: number | null
  checkedAt: string
}

function getCountryFlag(countryCode?: string) {
  if (!countryCode || countryCode.length !== 2) return ''
  return String.fromCodePoint(
    ...countryCode
      .toUpperCase()
      .split('')
      .map((c) => 127397 + c.charCodeAt(0)),
  )
}

export const ExitIpChecker = ({ expectedResidential }: ExitIpCheckerProps) => {
  const theme = useTheme()
  const [checking, setChecking] = useState(false)
  const [showIp, setShowIp] = useState(true)
  const [result, setResult] = useState<ExitCheckResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleCheck = async () => {
    setChecking(true)
    setError(null)
    try {
      const delayPromise = delayProxyByName(
        BRIDGE_EXIT_GROUP_NAME,
        'https://www.gstatic.com/generate_204',
        8000,
      )
        .then((res) => (res?.delay > 0 ? res.delay : null))
        .catch(() => null)

      const [ipInfo, latencyMs] = await Promise.all([
        getIpInfo(),
        delayPromise,
      ])

      setResult({
        ip: ipInfo.ip,
        country: ipInfo.country,
        countryCode: ipInfo.country_code,
        city: [ipInfo.city, ipInfo.region].filter(Boolean).join(', '),
        isp: ipInfo.organization || ipInfo.asn_organization || '未知 ISP',
        asn: ipInfo.asn,
        latencyMs,
        checkedAt: new Date().toLocaleTimeString(),
      })
    } catch (err) {
      setResult(null)
      setError(
        err instanceof Error
          ? err.message
          : '无法检测当前出口 IP，可能存在断链或住宅 IP 不可达。',
      )
    } finally {
      setChecking(false)
    }
  }

  const isIpMatch =
    result &&
    expectedResidential &&
    result.ip.trim() === expectedResidential.host.trim()
  const isExpectedDomain =
    expectedResidential && !/^[\d.:]+$/.test(expectedResidential.host.trim())

  return (
    <Paper
      variant="outlined"
      sx={{
        mb: 2,
        p: 2,
        borderRadius: 3,
        bgcolor:
          theme.palette.mode === 'dark'
            ? alpha(theme.palette.background.paper, 0.85)
            : '#ffffff',
      }}
    >
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{
          alignItems: { xs: 'stretch', md: 'center' },
          justifyContent: 'space-between',
        }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={{
              width: 42,
              height: 42,
              borderRadius: 2.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: alpha(
                error
                  ? theme.palette.error.main
                  : result
                    ? theme.palette.success.main
                    : theme.palette.info.main,
                0.14,
              ),
              color: error
                ? 'error.main'
                : result
                  ? 'success.main'
                  : 'info.main',
            }}
          >
            {error ? (
              <ErrorRounded />
            ) : result ? (
              <CheckCircleRounded />
            ) : (
              <PublicRounded />
            )}
          </Box>

          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                真实出口 IP 与连通性检测
              </Typography>
              {result?.latencyMs != null && (
                <Chip
                  size="small"
                  icon={<SpeedRounded sx={{ fontSize: 14 }} />}
                  label={`${result.latencyMs} ms`}
                  color={
                    result.latencyMs < 250
                      ? 'success'
                      : result.latencyMs < 700
                        ? 'warning'
                        : 'error'
                  }
                  sx={{ height: 22, fontSize: '0.72rem', fontWeight: 700 }}
                />
              )}
              {result && isIpMatch && (
                <Chip
                  size="small"
                  color="success"
                  label="✓ 已匹配目标住宅 IP"
                  sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700 }}
                />
              )}
              {result && expectedResidential && !isIpMatch && !isExpectedDomain && (
                <Chip
                  size="small"
                  color="warning"
                  icon={<WarningRounded sx={{ fontSize: 14 }} />}
                  label="出口与目标 IP 不一致"
                  sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700 }}
                />
              )}
            </Stack>

            {result ? (
              <Stack
                direction="row"
                spacing={1.25}
                sx={{ alignItems: 'center', flexWrap: 'wrap', mt: 0.4 }}
              >
                <Typography
                  variant="body2"
                  sx={{ fontFamily: 'monospace', fontWeight: 700 }}
                >
                  {showIp ? result.ip : '•••.•••.•••.•••'}
                </Typography>
                <IconButton
                  size="small"
                  sx={{ p: 0.25 }}
                  onClick={() => setShowIp((prev) => !prev)}
                >
                  {showIp ? (
                    <VisibilityOffOutlined sx={{ fontSize: 16 }} />
                  ) : (
                    <VisibilityOutlined sx={{ fontSize: 16 }} />
                  )}
                </IconButton>
                <Typography variant="caption" color="text.secondary">
                  {getCountryFlag(result.countryCode)} {result.country}
                  {result.city ? ` · ${result.city}` : ''}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  ISP：{result.isp}
                  {result.asn ? ` (AS${result.asn})` : ''}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  检测于 {result.checkedAt}
                </Typography>
              </Stack>
            ) : (
              <Typography variant="caption" color="text.secondary">
                {error
                  ? '检测失败，请查看下方排查建议。'
                  : '点击右侧按钮，通过当前运行中的代理链路实测最终出口 IP、国家、ISP 与延迟。'}
              </Typography>
            )}
          </Box>
        </Stack>

        <Button
          variant="outlined"
          color="primary"
          disabled={checking}
          onClick={handleCheck}
          startIcon={
            checking ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <NetworkCheckRounded />
            )
          }
          sx={{ flexShrink: 0, borderRadius: 2 }}
        >
          {checking ? '检测中…' : '检测真实出口 IP'}
        </Button>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mt: 1.5, borderRadius: 2 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            链路检测失败：{error}
          </Typography>
          <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>
            排查建议：① 确认右上角「生成并启用桥接配置」已执行；② 检查普通订阅前置中转节点是否在线；③ 确认住宅 IP 的账号、密码、端口及协议（SOCKS5/HTTP）填写正确。
          </Typography>
        </Alert>
      )}
    </Paper>
  )
}
