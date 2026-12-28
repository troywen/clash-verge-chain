import { arrayMove } from '@dnd-kit/helpers'
import {
  DragDropProvider,
  KeyboardSensor,
  PointerSensor,
  type DragEndEvent,
} from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import {
  AddRounded,
  ArrowBackRounded,
  ArrowForwardRounded,
  ComputerRounded,
  DeleteOutlineRounded,
  DragIndicatorRounded,
  HomeRounded,
  HubRounded,
  PublicRounded,
  RocketLaunchRounded,
  WarningAmberRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
  alpha,
  keyframes,
  useTheme,
} from '@mui/material'
import { nanoid } from 'nanoid'
import { useRef, useState } from 'react'

import {
  AUTO_TRANSIT_GROUP_NAME,
  type BridgeChain,
  type BridgeHop,
  type BridgeHopKind,
  type ResidentialProxy,
  TRANSIT_GROUP_NAME,
  validateBridgeChain,
} from '@/utils/bridge'

interface BridgePipelineProps {
  chain: BridgeChain
  residentialPool: ResidentialProxy[]
  sourceNodeNames: string[]
  sourceGroupNames: string[]
  onUpdateChain: (updater: (chain: BridgeChain) => BridgeChain) => void
  onDeleteChain: () => void
  onApply: () => void
  applying: boolean
}

const hopPointerSensor = PointerSensor.configure({
  activationConstraints: () => undefined,
})

const HOP_SENSORS = [hopPointerSensor, KeyboardSensor]

const pulseFlow = keyframes`
  0%, 100% { opacity: 0.45; transform: translateX(0px); }
  50% { opacity: 1; transform: translateX(3px); }
`

interface HopMeta {
  color: string
  badge: string
  icon: React.ReactElement
}

interface SortableHopItemProps {
  hop: BridgeHop
  index: number
  isLast: boolean
  meta: HopMeta
  groupChoices: { value: string; label: string }[]
  sourceNodeNames: string[]
  residentialPool: ResidentialProxy[]
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
  onUpdate: (patch: Partial<BridgeHop>) => void
}

const SortableHopItem = ({
  hop,
  index,
  isLast,
  meta,
  groupChoices,
  sourceNodeNames,
  residentialPool,
  onMove,
  onRemove,
  onUpdate,
}: SortableHopItemProps) => {
  const theme = useTheme()
  const [element, setElement] = useState<Element | null>(null)
  const handleRef = useRef<HTMLElement | null>(null)
  const { isDragging, isDropping } = useSortable({
    id: hop.id,
    index,
    element,
    handle: handleRef,
  })

  return (
    <Stack
      ref={setElement}
      direction="row"
      spacing={1.25}
      sx={{
        alignItems: 'stretch',
        opacity: isDragging ? 0.82 : 1,
        transition: 'opacity 0.15s ease',
        '&[data-dnd-dragging]': {
          zIndex: 10,
          '.bridge-flow-arrow': { display: 'none' },
        },
      }}
    >
      <Paper
        elevation={0}
        sx={{
          width: 262,
          borderRadius: 3,
          overflow: 'hidden',
          border: `1.5px solid ${
            isDropping ? theme.palette.primary.main : alpha(meta.color, 0.55)
          }`,
          bgcolor: theme.palette.background.paper,
          display: 'flex',
          flexDirection: 'column',
          transition:
            'transform 0.18s ease, box-shadow 0.2s ease, border-color 0.2s ease',
          boxShadow: isDragging
            ? `0 18px 36px ${alpha(meta.color, 0.28)}`
            : isDropping
              ? `0 0 0 3px ${alpha(theme.palette.primary.main, 0.25)}`
              : `0 6px 20px ${alpha(meta.color, 0.1)}`,
          '&:hover': {
            boxShadow: `0 10px 26px ${alpha(meta.color, 0.18)}`,
          },
        }}
      >
        {/* Top Accent Bar */}
        <Box
          sx={{
            height: 4,
            background: `linear-gradient(90deg, ${meta.color} 0%, ${alpha(meta.color, 0.45)} 100%)`,
          }}
        />

        <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.1 }}>
          <Stack
            direction="row"
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              <Tooltip title="按住拖拽排序跳点">
                <Box
                  ref={handleRef}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    color: 'text.secondary',
                    cursor: isDragging ? 'grabbing' : 'grab',
                    borderRadius: 1,
                    p: 0.2,
                    '&:hover': {
                      color: meta.color,
                      bgcolor: alpha(meta.color, 0.1),
                    },
                  }}
                >
                  <DragIndicatorRounded sx={{ fontSize: 18 }} />
                </Box>
              </Tooltip>
              <Chip
                size="small"
                icon={meta.icon}
                label={`第 ${index + 1} 跳 · ${meta.badge}`}
                sx={{
                  height: 22,
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  color: meta.color,
                  bgcolor: alpha(meta.color, 0.12),
                  '& .MuiChip-icon': { color: meta.color, ml: 0.5 },
                }}
              />
            </Stack>

            <Stack direction="row" spacing={0.15}>
              <Tooltip title="前移">
                <span>
                  <IconButton
                    size="small"
                    disabled={index === 0}
                    onClick={() => onMove(-1)}
                  >
                    <ArrowBackRounded sx={{ fontSize: 15 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="后移">
                <span>
                  <IconButton
                    size="small"
                    disabled={isLast}
                    onClick={() => onMove(1)}
                  >
                    <ArrowForwardRounded sx={{ fontSize: 15 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="移除此跳">
                <IconButton size="small" color="error" onClick={onRemove}>
                  <DeleteOutlineRounded sx={{ fontSize: 15 }} />
                </IconButton>
              </Tooltip>
            </Stack>
          </Stack>

          {/* Type Switcher */}
          <FormControl size="small" fullWidth>
            <InputLabel>跳点类型</InputLabel>
            <Select
              label="跳点类型"
              value={hop.kind}
              onChange={(e) => {
                const nextKind = e.target.value as BridgeHopKind
                if (nextKind === 'group') {
                  onUpdate({
                    kind: 'group',
                    refId: TRANSIT_GROUP_NAME,
                    label: '前置中转组（普通订阅）',
                  })
                } else if (nextKind === 'node') {
                  const first = sourceNodeNames[0] ?? ''
                  onUpdate({
                    kind: 'node',
                    refId: first,
                    label: first || '无可用节点',
                  })
                } else {
                  const firstRes = residentialPool[0]
                  onUpdate({
                    kind: 'residential',
                    refId: firstRes?.id ?? '',
                    label: firstRes?.name ?? '请先导入住宅 IP',
                  })
                }
              }}
            >
              <MenuItem value="group">订阅策略组（推荐第 1 跳）</MenuItem>
              <MenuItem value="node" disabled={sourceNodeNames.length === 0}>
                指定普通订阅节点
              </MenuItem>
              <MenuItem
                value="residential"
                disabled={residentialPool.length === 0}
              >
                个人住宅 IP（推荐出口跳）
              </MenuItem>
            </Select>
          </FormControl>

          {/* Target Selector */}
          {hop.kind === 'group' && (
            <FormControl size="small" fullWidth>
              <InputLabel>选择策略组</InputLabel>
              <Select
                label="选择策略组"
                value={
                  groupChoices.some((c) => c.value === hop.refId)
                    ? hop.refId
                    : TRANSIT_GROUP_NAME
                }
                onChange={(e) => {
                  const value = e.target.value
                  const found = groupChoices.find((c) => c.value === value)
                  onUpdate({ refId: value, label: found?.label ?? value })
                }}
              >
                {groupChoices.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {hop.kind === 'node' && (
            <FormControl size="small" fullWidth>
              <InputLabel>选择订阅节点</InputLabel>
              <Select
                label="选择订阅节点"
                value={sourceNodeNames.includes(hop.refId) ? hop.refId : ''}
                onChange={(e) =>
                  onUpdate({ refId: e.target.value, label: e.target.value })
                }
              >
                {sourceNodeNames.map((name) => (
                  <MenuItem key={name} value={name}>
                    {name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {hop.kind === 'residential' && (
            <FormControl size="small" fullWidth>
              <InputLabel>选择住宅 IP</InputLabel>
              <Select
                label="选择住宅 IP"
                value={
                  residentialPool.some((r) => r.id === hop.refId)
                    ? hop.refId
                    : ''
                }
                onChange={(e) => {
                  const res = residentialPool.find(
                    (r) => r.id === e.target.value,
                  )
                  onUpdate({
                    refId: e.target.value,
                    label: res?.name ?? e.target.value,
                  })
                }}
              >
                {residentialPool.map((res) => (
                  <MenuItem key={res.id} value={res.id}>
                    {res.name}（{res.host}:{res.port}）
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ fontSize: '0.7rem', lineHeight: 1.4 }}
          >
            {index === 0
              ? '直连本机加密流量，负责高速进入代理网络。'
              : `经第 ${index} 跳转发（dialer-proxy）后抵达本跳。`}
          </Typography>
        </Box>
      </Paper>

      <Box
        className="bridge-flow-arrow"
        sx={{ display: 'flex', alignItems: 'center', px: 0.25 }}
      >
        <ArrowForwardRounded
          sx={{
            color: isLast ? theme.palette.warning.main : meta.color,
            animation: `${pulseFlow} 1.6s ease-in-out infinite`,
          }}
        />
      </Box>
    </Stack>
  )
}

export const BridgePipeline = ({
  chain,
  residentialPool,
  sourceNodeNames,
  sourceGroupNames,
  onUpdateChain,
  onDeleteChain,
  onApply,
  applying,
}: BridgePipelineProps) => {
  const theme = useTheme()
  const validation = validateBridgeChain(
    chain,
    residentialPool,
    sourceNodeNames,
    sourceGroupNames,
  )

  const handleAddHop = (kind: BridgeHopKind) => {
    let refId = TRANSIT_GROUP_NAME
    let label = '前置中转组（普通订阅）'

    if (kind === 'residential') {
      const firstRes = residentialPool[0]
      if (!firstRes) return
      refId = firstRes.id
      label = firstRes.name
    } else if (kind === 'node') {
      const firstNode = sourceNodeNames[0]
      if (!firstNode) return
      refId = firstNode
      label = firstNode
    }

    const newHop: BridgeHop = { id: nanoid(8), kind, refId, label }
    onUpdateChain((prev) => ({ ...prev, hops: [...prev.hops, newHop] }))
  }

  const handleUpdateHop = (hopId: string, patch: Partial<BridgeHop>) => {
    onUpdateChain((prev) => ({
      ...prev,
      hops: prev.hops.map((h) => (h.id === hopId ? { ...h, ...patch } : h)),
    }))
  }

  const handleRemoveHop = (hopId: string) => {
    onUpdateChain((prev) => ({
      ...prev,
      hops: prev.hops.filter((h) => h.id !== hopId),
    }))
  }

  const handleMoveHop = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= chain.hops.length) return
    onUpdateChain((prev) => ({
      ...prev,
      hops: arrayMove(prev.hops, index, target),
    }))
  }

  const handleDragEnd = (event: DragEndEvent) => {
    if (event.canceled) return
    const { source } = event.operation
    if (!source || !isSortable(source)) return
    const { initialIndex, index } = source
    if (initialIndex === index) return
    onUpdateChain((prev) => ({
      ...prev,
      hops: arrayMove(prev.hops, initialIndex, index),
    }))
  }

  const groupChoices = [
    { value: TRANSIT_GROUP_NAME, label: '🚀 前置中转组（手动选普通节点）' },
    { value: AUTO_TRANSIT_GROUP_NAME, label: '⚡ 自动测速中转（自动选最快）' },
    ...sourceGroupNames.map((name) => ({
      value: name,
      label: `策略组 · ${name}`,
    })),
  ]

  const getHopStyle = (kind: BridgeHopKind, isLast: boolean): HopMeta => {
    if (kind === 'residential' || isLast) {
      return {
        color: theme.palette.warning.main,
        badge: isLast ? '最终出口' : '住宅跳板',
        icon: <HomeRounded fontSize="small" />,
      }
    }
    if (kind === 'group') {
      return {
        color: theme.palette.success.main,
        badge: '订阅中转',
        icon: <HubRounded fontSize="small" />,
      }
    }
    return {
      color: theme.palette.info.main,
      badge: '节点跳板',
      icon: <HubRounded fontSize="small" />,
    }
  }

  return (
    <Paper
      variant="outlined"
      sx={{
        p: 2.25,
        borderRadius: 3.5,
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        background:
          theme.palette.mode === 'dark'
            ? `linear-gradient(180deg, ${alpha(theme.palette.background.paper, 0.96)} 0%, ${alpha('#0f172a', 0.6)} 100%)`
            : `linear-gradient(180deg, #ffffff 0%, ${alpha('#f8fafc', 0.85)} 100%)`,
      }}
    >
      {/* Header Row */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{
          alignItems: { xs: 'stretch', sm: 'center' },
          justifyContent: 'space-between',
        }}
      >
        <Stack
          direction="row"
          spacing={1.25}
          sx={{ alignItems: 'center', flex: 1, flexWrap: 'wrap', gap: 1 }}
        >
          <TextField
            size="small"
            label="链路名称"
            value={chain.name}
            onChange={(e) =>
              onUpdateChain((prev) => ({ ...prev, name: e.target.value }))
            }
            sx={{ minWidth: 220, maxWidth: 320 }}
          />
          <Chip
            size="small"
            color={validation.valid ? 'success' : 'error'}
            label={`共 ${chain.hops.length} 跳`}
            sx={{ fontWeight: 700 }}
          />
          <Typography variant="caption" color="text.secondary">
            可按住卡片左上角把手拖拽调整顺序
          </Typography>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Button
            size="small"
            color="error"
            variant="outlined"
            startIcon={<DeleteOutlineRounded />}
            onClick={onDeleteChain}
          >
            删除链路
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<RocketLaunchRounded />}
            disabled={!validation.valid || applying}
            onClick={onApply}
          >
            {applying ? '正在应用…' : '应用此链路'}
          </Button>
        </Stack>
      </Stack>

      {/* Visual Multi-Hop Drag-and-Drop Flow Canvas */}
      <Box
        sx={{
          p: 2.25,
          borderRadius: 3,
          overflowX: 'auto',
          border: `1px dashed ${alpha(theme.palette.primary.main, 0.35)}`,
          backgroundImage:
            theme.palette.mode === 'dark'
              ? `radial-gradient(${alpha('#94a3b8', 0.14)} 1px, transparent 1px)`
              : `radial-gradient(${alpha('#64748b', 0.18)} 1px, transparent 1px)`,
          backgroundSize: '18px 18px',
          bgcolor:
            theme.palette.mode === 'dark'
              ? alpha('#0f172a', 0.52)
              : alpha('#f8fafc', 0.92),
        }}
      >
        <DragDropProvider sensors={HOP_SENSORS} onDragEnd={handleDragEnd}>
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ alignItems: 'stretch', minWidth: 'max-content', py: 0.5 }}
          >
            {/* Start Endpoint: Local Device */}
            <Paper
              variant="outlined"
              sx={{
                width: 112,
                p: 1.5,
                borderRadius: 3,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                bgcolor: alpha(theme.palette.primary.main, 0.1),
                borderColor: alpha(theme.palette.primary.main, 0.4),
              }}
            >
              <ComputerRounded color="primary" />
              <Typography variant="caption" sx={{ fontWeight: 700, mt: 0.5 }}>
                你的电脑
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontSize: '0.68rem' }}
              >
                本地流量入口
              </Typography>
            </Paper>

            <Box sx={{ display: 'flex', alignItems: 'center', px: 0.25 }}>
              <ArrowForwardRounded
                color="primary"
                sx={{ animation: `${pulseFlow} 1.6s ease-in-out infinite` }}
              />
            </Box>

            {/* Draggable Hops */}
            {chain.hops.map((hop, idx) => (
              <SortableHopItem
                key={hop.id}
                hop={hop}
                index={idx}
                isLast={idx === chain.hops.length - 1}
                meta={getHopStyle(hop.kind, idx === chain.hops.length - 1)}
                groupChoices={groupChoices}
                sourceNodeNames={sourceNodeNames}
                residentialPool={residentialPool}
                onMove={(delta) => handleMoveHop(idx, delta)}
                onRemove={() => handleRemoveHop(hop.id)}
                onUpdate={(patch) => handleUpdateHop(hop.id, patch)}
              />
            ))}

            {/* End Endpoint: Target Website */}
            <Paper
              variant="outlined"
              sx={{
                width: 118,
                p: 1.5,
                borderRadius: 3,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                bgcolor: alpha(theme.palette.warning.main, 0.1),
                borderColor: alpha(theme.palette.warning.main, 0.45),
              }}
            >
              <PublicRounded color="warning" />
              <Typography variant="caption" sx={{ fontWeight: 700, mt: 0.5 }}>
                目标网站
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontSize: '0.68rem' }}
              >
                仅见最后一跳 IP
              </Typography>
            </Paper>
          </Stack>
        </DragDropProvider>
      </Box>

      {/* Add Hop Actions */}
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ mr: 0.5 }}>
          追加跳点：
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="success"
          startIcon={<AddRounded />}
          onClick={() => handleAddHop('group')}
        >
          订阅中转组
        </Button>
        <Button
          size="small"
          variant="outlined"
          color="info"
          startIcon={<AddRounded />}
          disabled={sourceNodeNames.length === 0}
          onClick={() => handleAddHop('node')}
        >
          指定订阅节点
        </Button>
        <Button
          size="small"
          variant="outlined"
          color="warning"
          startIcon={<AddRounded />}
          disabled={residentialPool.length === 0}
          onClick={() => handleAddHop('residential')}
        >
          个人住宅 IP
        </Button>
      </Stack>

      {/* Validation Messages */}
      {validation.errors.map((err) => (
        <Alert key={err} severity="error" sx={{ borderRadius: 2 }}>
          {err}
        </Alert>
      ))}
      {validation.warnings.map((warn) => (
        <Alert
          key={warn}
          severity="warning"
          icon={<WarningAmberRounded fontSize="inherit" />}
          sx={{ borderRadius: 2 }}
        >
          {warn}
        </Alert>
      ))}
    </Paper>
  )
}
