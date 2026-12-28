import {
  AutoAwesomeRounded,
  CloseRounded,
  ExpandMoreRounded,
  HomeRounded,
  HubRounded,
  PlaylistAddRounded,
  TipsAndUpdatesRounded,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Chip,
  Collapse,
  IconButton,
  Paper,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'

interface BridgeGuideBannerProps {
  expanded: boolean
  onToggle: () => void
  hasSourceProfile: boolean
  hasResidential: boolean
  hasChain: boolean
  onJumpToPool: () => void
  onQuickAutoBridge: () => void
}

const STEPS = [
  {
    step: 1,
    title: '选择普通订阅作为中转',
    desc: '用便宜高速的普通订阅扛跨境线路，负责稳定加速。',
    icon: <HubRounded fontSize="small" />,
  },
  {
    step: 2,
    title: '批量导入个人住宅 IP',
    desc: '在「住宅 IP 池」粘贴 host:port:user:pass 或 socks5:// 即可。',
    icon: <PlaylistAddRounded fontSize="small" />,
  },
  {
    step: 3,
    title: '一键桥接并启用',
    desc: '自动把普通订阅绑为前置跳板，最终出口变成你的住宅 IP。',
    icon: <HomeRounded fontSize="small" />,
  },
]

export const BridgeGuideBanner = ({
  expanded,
  onToggle,
  hasSourceProfile,
  hasResidential,
  hasChain,
  onJumpToPool,
  onQuickAutoBridge,
}: BridgeGuideBannerProps) => {
  const theme = useTheme()
  const completed = [hasSourceProfile, hasResidential, hasChain]

  return (
    <Paper
      variant="outlined"
      sx={{
        mb: 2,
        borderRadius: 3,
        overflow: 'hidden',
        borderColor: alpha(theme.palette.primary.main, 0.25),
        background:
          theme.palette.mode === 'dark'
            ? `linear-gradient(135deg, ${alpha(theme.palette.primary.main, 0.14)} 0%, ${alpha(theme.palette.info.main, 0.08)} 100%)`
            : `linear-gradient(135deg, ${alpha(theme.palette.primary.main, 0.06)} 0%, ${alpha(theme.palette.info.main, 0.04)} 100%)`,
      }}
    >
      <Box
        sx={{
          px: 2,
          py: 1.25,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
        }}
        onClick={onToggle}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TipsAndUpdatesRounded color="primary" fontSize="small" />
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            新手 3 步快速上手 · 什么是多重桥接？
          </Typography>
          <Chip
            size="small"
            variant="outlined"
            color="primary"
            label={`已完成 ${completed.filter(Boolean).length}/3`}
            sx={{ height: 22, fontSize: '0.72rem', fontWeight: 600 }}
          />
        </Box>
        <IconButton
          size="small"
          aria-label={expanded ? '收起指引' : '展开指引'}
          sx={{
            transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s ease',
          }}
        >
          {expanded ? (
            <CloseRounded fontSize="small" />
          ) : (
            <ExpandMoreRounded fontSize="small" />
          )}
        </IconButton>
      </Box>

      <Collapse in={expanded}>
        <Box sx={{ px: 2, pb: 2 }}>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mb: 1.5, lineHeight: 1.6 }}
          >
            流量走向为：
            <strong>你的电脑 → 普通订阅（高速中转） → 个人住宅 IP（最终出口） → 目标网站</strong>。
            网站只会看到你干净的住宅 IP，同时你还能享受普通订阅的稳定速度。
          </Typography>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
              gap: 1.5,
            }}
          >
            {STEPS.map((item, idx) => {
              const done = completed[idx]
              return (
                <Paper
                  key={item.step}
                  variant="outlined"
                  sx={{
                    p: 1.5,
                    borderRadius: 2.5,
                    bgcolor: alpha(theme.palette.background.paper, 0.8),
                    borderColor: done
                      ? alpha(theme.palette.success.main, 0.45)
                      : theme.palette.divider,
                  }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                    <Chip
                      size="small"
                      label={done ? '✓' : item.step}
                      color={done ? 'success' : 'primary'}
                      sx={{
                        width: 24,
                        height: 24,
                        fontWeight: 700,
                        '& .MuiChip-label': { px: 0 },
                      }}
                    />
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {item.title}
                    </Typography>
                  </Stack>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', lineHeight: 1.5 }}
                  >
                    {item.desc}
                  </Typography>
                </Paper>
              )
            })}
          </Box>

          <Stack
            direction="row"
            spacing={1}
            sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}
          >
            {!hasResidential && (
              <Button
                size="small"
                variant="contained"
                startIcon={<PlaylistAddRounded />}
                onClick={(e) => {
                  e.stopPropagation()
                  onJumpToPool()
                }}
              >
                去导入住宅 IP
              </Button>
            )}
            {hasResidential && !hasChain && (
              <Button
                size="small"
                variant="contained"
                color="secondary"
                startIcon={<AutoAwesomeRounded />}
                onClick={(e) => {
                  e.stopPropagation()
                  onQuickAutoBridge()
                }}
              >
                立即一键自动桥接
              </Button>
            )}
          </Stack>
        </Box>
      </Collapse>
    </Paper>
  )
}
