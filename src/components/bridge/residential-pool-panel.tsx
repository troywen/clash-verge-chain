import {
  AddRounded,
  AutoAwesomeRounded,
  ContentPasteRounded,
  DeleteOutlineRounded,
  EditOutlined,
  HomeRounded,
  VisibilityOffOutlined,
  VisibilityOutlined,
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
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { nanoid } from 'nanoid'
import { useMemo, useState } from 'react'

import {
  type ResidentialProtocol,
  type ResidentialProxy,
  parseResidentialProxies,
} from '@/utils/bridge'

interface ResidentialPoolPanelProps {
  pool: ResidentialProxy[]
  onAddBatch: (items: ResidentialProxy[]) => void
  onUpdate: (
    id: string,
    patch: Partial<Omit<ResidentialProxy, 'id' | 'createdAt'>>,
  ) => void
  onDelete: (id: string) => void
  onQuickBridge: (proxy: ResidentialProxy) => void
}

const SAMPLE_TEXT = `# 每行一条，支持以下任意格式：
socks5://username:password@198.51.100.10:1080#美国静态住宅1
http://username:password@203.0.113.20:8080#英国ISP
192.0.2.30:3128:username:password:日本住宅`

export const ResidentialPoolPanel = ({
  pool,
  onAddBatch,
  onUpdate,
  onDelete,
  onQuickBridge,
}: ResidentialPoolPanelProps) => {
  const theme = useTheme()
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [defaultProtocol, setDefaultProtocol] =
    useState<ResidentialProtocol>('socks5')
  const [showSecrets, setShowSecrets] = useState(false)

  const [editTarget, setEditTarget] = useState<ResidentialProxy | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formName, setFormName] = useState('')
  const [formProtocol, setFormProtocol] =
    useState<ResidentialProtocol>('socks5')
  const [formHost, setFormHost] = useState('')
  const [formPort, setFormPort] = useState('1080')
  const [formUser, setFormUser] = useState('')
  const [formPass, setFormPass] = useState('')
  const [formUdp, setFormUdp] = useState(true)
  const [formTls, setFormTls] = useState(false)

  const preview = useMemo(
    () => parseResidentialProxies(batchText, pool, defaultProtocol),
    [batchText, pool, defaultProtocol],
  )

  const handleConfirmBatch = () => {
    if (preview.proxies.length === 0) return
    onAddBatch(preview.proxies)
    setBatchText('')
    setBatchOpen(false)
  }

  const openAddSingle = () => {
    setEditTarget(null)
    setFormName('')
    setFormProtocol('socks5')
    setFormHost('')
    setFormPort('1080')
    setFormUser('')
    setFormPass('')
    setFormUdp(true)
    setFormTls(false)
    setFormOpen(true)
  }

  const openEditSingle = (item: ResidentialProxy) => {
    setEditTarget(item)
    setFormName(item.name)
    setFormProtocol(item.protocol)
    setFormHost(item.host)
    setFormPort(String(item.port))
    setFormUser(item.username ?? '')
    setFormPass(item.password ?? '')
    setFormUdp(item.udp ?? true)
    setFormTls(Boolean(item.tls))
    setFormOpen(true)
  }

  const handleSaveSingle = () => {
    const port = Number(formPort)
    if (!formHost.trim() || !Number.isInteger(port) || port < 1 || port > 65535) {
      return
    }
    const name =
      formName.trim() ||
      `住宅IP-${formProtocol.toUpperCase()}-${formHost.trim()}:${port}`
    const payload = {
      name,
      protocol: formProtocol,
      host: formHost.trim(),
      port,
      username: formUser.trim() || undefined,
      password: formPass.trim() || undefined,
      udp: formProtocol === 'socks5' ? formUdp : undefined,
      tls: formTls || undefined,
      skipCertVerify: formTls || undefined,
    }
    if (editTarget) {
      onUpdate(editTarget.id, payload)
    } else {
      onAddBatch([{ id: nanoid(10), createdAt: Date.now(), ...payload }])
    }
    setFormOpen(false)
  }

  return (
    <Stack spacing={2}>
      <Paper
        variant="outlined"
        sx={{
          p: 2,
          borderRadius: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.5,
        }}
      >
        <Box>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <HomeRounded color="warning" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              个人住宅 IP 池
            </Typography>
            <Chip
              size="small"
              color="warning"
              label={`${pool.length} 个 IP`}
              sx={{ fontWeight: 700 }}
            />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            单独保管你购买的静态住宅 IP，更新普通订阅不会覆盖或丢失这里的数据。
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Tooltip title={showSecrets ? '隐藏账号与完整地址' : '显示账号与地址'}>
            <IconButton
              size="small"
              onClick={() => setShowSecrets((prev) => !prev)}
            >
              {showSecrets ? (
                <VisibilityOffOutlined fontSize="small" />
              ) : (
                <VisibilityOutlined fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddRounded />}
            onClick={openAddSingle}
          >
            手动添加
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<ContentPasteRounded />}
            onClick={() => setBatchOpen(true)}
          >
            批量粘贴导入
          </Button>
        </Stack>
      </Paper>

      {pool.length === 0 ? (
        <Paper
          variant="outlined"
          sx={{
            p: 5,
            borderRadius: 3,
            textAlign: 'center',
            borderStyle: 'dashed',
          }}
        >
          <HomeRounded
            sx={{ fontSize: 44, color: 'warning.main', opacity: 0.7, mb: 1 }}
          />
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
            还没有导入个人住宅 IP
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mb: 2, maxWidth: 460, mx: 'auto' }}
          >
            支持一次性批量粘贴多条 <code>host:port:user:pass</code>、
            <code>socks5://...</code> 或 <code>http://...</code>，系统会自动识别并去重。
          </Typography>
          <Button
            variant="contained"
            startIcon={<ContentPasteRounded />}
            onClick={() => setBatchOpen(true)}
          >
            立即批量粘贴导入
          </Button>
        </Paper>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' },
            gap: 1.5,
          }}
        >
          {pool.map((item) => (
            <Paper
              key={item.id}
              variant="outlined"
              sx={{
                p: 2,
                borderRadius: 3,
                borderLeft: `4px solid ${theme.palette.warning.main}`,
                transition: 'box-shadow 0.2s ease, transform 0.15s ease',
                '&:hover': {
                  boxShadow: `0 6px 20px ${alpha(theme.palette.common.black, theme.palette.mode === 'dark' ? 0.25 : 0.06)}`,
                },
              }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                    <Typography
                      variant="subtitle2"
                      sx={{ fontWeight: 700 }}
                      noWrap
                    >
                      {item.name}
                    </Typography>
                    <Chip
                      size="small"
                      label={item.tls ? 'HTTPS' : item.protocol.toUpperCase()}
                      color={item.protocol === 'socks5' ? 'warning' : 'info'}
                      variant="outlined"
                      sx={{ height: 20, fontSize: '0.68rem', fontWeight: 700 }}
                    />
                    {item.udp && (
                      <Chip
                        size="small"
                        label="UDP"
                        sx={{ height: 20, fontSize: '0.66rem' }}
                      />
                    )}
                  </Stack>

                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ fontFamily: 'monospace', display: 'block' }}
                    noWrap
                  >
                    {showSecrets
                      ? `${item.host}:${item.port}`
                      : `${item.host.replace(/^(\d+\.\d+)\..*/, '$1.*.*')}:${item.port}`}
                  </Typography>
                  {item.username && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ fontFamily: 'monospace', display: 'block' }}
                      noWrap
                    >
                      账号：{showSecrets ? item.username : '••••••'}
                    </Typography>
                  )}
                </Box>

                <Stack direction="row" spacing={0.5}>
                  <Tooltip title="编辑">
                    <IconButton
                      size="small"
                      onClick={() => openEditSingle(item)}
                    >
                      <EditOutlined fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="删除">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => onDelete(item.id)}
                    >
                      <DeleteOutlineRounded fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </Stack>

              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <Button
                  size="small"
                  variant="contained"
                  color="warning"
                  startIcon={<AutoAwesomeRounded />}
                  onClick={() => onQuickBridge(item)}
                  sx={{ borderRadius: 2 }}
                >
                  一键自动桥接
                </Button>
              </Stack>
            </Paper>
          ))}
        </Box>
      )}

      {/* Batch Import Dialog */}
      <Dialog
        open={batchOpen}
        onClose={() => setBatchOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          批量粘贴导入住宅 IP
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Alert severity="info" sx={{ borderRadius: 2 }}>
              每行一条，自动支持 <code>host:port:user:pass</code>、
              <code>socks5://user:pass@host:port#备注</code>、
              <code>http://user:pass@host:port#备注</code>、<code>user:pass@host:port</code>。
              以 <code>#</code> 开头的行视为注释。
            </Alert>

            <FormControl size="small" sx={{ maxWidth: 260 }}>
              <InputLabel>无协议前缀时默认协议</InputLabel>
              <Select
                label="无协议前缀时默认协议"
                value={defaultProtocol}
                onChange={(e) =>
                  setDefaultProtocol(e.target.value as ResidentialProtocol)
                }
              >
                <MenuItem value="socks5">SOCKS5（推荐，支持 UDP）</MenuItem>
                <MenuItem value="http">HTTP / HTTPS</MenuItem>
              </Select>
            </FormControl>

            <TextField
              fullWidth
              multiline
              minRows={7}
              maxRows={12}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={SAMPLE_TEXT}
              slotProps={{
                input: {
                  sx: { fontFamily: 'monospace', fontSize: '0.84rem' },
                },
              }}
            />

            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Chip
                size="small"
                color="success"
                label={`可导入 ${preview.proxies.length} 条`}
              />
              {preview.duplicates > 0 && (
                <Chip
                  size="small"
                  color="warning"
                  label={`已自动跳过重复 ${preview.duplicates} 条`}
                />
              )}
              {preview.invalidLines.length > 0 && (
                <Chip
                  size="small"
                  color="error"
                  label={`格式异常 ${preview.invalidLines.length} 行`}
                />
              )}
            </Stack>

            {preview.invalidLines.length > 0 && (
              <Alert severity="warning" sx={{ borderRadius: 2 }}>
                {preview.invalidLines.slice(0, 4).map((err) => (
                  <Typography key={err.line} variant="caption" sx={{ display: 'block' }}>
                    第 {err.line} 行：{err.reason}（{err.raw}）
                  </Typography>
                ))}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBatchOpen(false)}>取消</Button>
          <Button
            variant="contained"
            disabled={preview.proxies.length === 0}
            onClick={handleConfirmBatch}
          >
            确认导入 {preview.proxies.length} 个住宅 IP
          </Button>
        </DialogActions>
      </Dialog>

      {/* Single Add/Edit Dialog */}
      <Dialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          {editTarget ? '编辑住宅 IP' : '添加单个住宅 IP'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.75} sx={{ mt: 0.5 }}>
            <TextField
              size="small"
              label="备注名称"
              placeholder="例如：美国洛杉矶家宽-01"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />
            <FormControl size="small">
              <InputLabel>协议类型</InputLabel>
              <Select
                label="协议类型"
                value={formProtocol}
                onChange={(e) =>
                  setFormProtocol(e.target.value as ResidentialProtocol)
                }
              >
                <MenuItem value="socks5">SOCKS5（推荐）</MenuItem>
                <MenuItem value="http">HTTP / HTTPS</MenuItem>
              </Select>
            </FormControl>
            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                label="主机 / IP"
                required
                sx={{ flex: 2 }}
                value={formHost}
                onChange={(e) => setFormHost(e.target.value)}
              />
              <TextField
                size="small"
                label="端口"
                required
                type="number"
                sx={{ flex: 1 }}
                value={formPort}
                onChange={(e) => setFormPort(e.target.value)}
              />
            </Stack>
            <TextField
              size="small"
              label="用户名（可选）"
              value={formUser}
              onChange={(e) => setFormUser(e.target.value)}
            />
            <TextField
              size="small"
              label="密码（可选）"
              type="password"
              value={formPass}
              onChange={(e) => setFormPass(e.target.value)}
            />
            {formProtocol === 'socks5' && (
              <FormControlLabel
                control={
                  <Switch
                    checked={formUdp}
                    onChange={(_, v) => setFormUdp(v)}
                  />
                }
                label="启用 UDP 转发"
              />
            )}
            <FormControlLabel
              control={
                <Switch
                  checked={formTls}
                  onChange={(_, v) => setFormTls(v)}
                />
              }
              label="启用 TLS 加密（跳过证书校验）"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFormOpen(false)}>取消</Button>
          <Button
            variant="contained"
            disabled={!formHost.trim()}
            onClick={handleSaveSingle}
          >
            保存
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}
