import { invoke } from '@tauri-apps/api/core'

export const DIALER_AUTO = '@auto'
export const DIALER_DIRECT = 'DIRECT'
export const DEFAULT_GROUP_NAME = '🏠 住宅IP落地'
export const DEFAULT_FRONT_GROUP_NAME = '🔗 前置节点'
export const DEFAULT_PROBE_PORT = 17899

export type ChainProxyType = 'socks5' | 'http'
export type FrontGroupType = 'select' | 'url-test' | 'fallback'

export interface ChainNode {
  id: string
  name: string
  enabled: boolean
  type: ChainProxyType
  server: string
  port: number
  username: string
  password: string
  tls: boolean
  skipCertVerify: boolean
  udp: boolean
  dialer: string
}

export interface ChainConfig {
  enabled: boolean
  expose: boolean
  pinToTop: boolean
  groupName: string
  frontGroupName: string
  frontGroupType: FrontGroupType
  probePort: number
  nodes: ChainNode[]
}

export interface ChainCandidates {
  groups: string[]
  proxies: string[]
}

export interface ExitIpInfo {
  ok: boolean
  ip: string
  country: string
  region: string
  city: string
  isp: string
  org: string
  asn: string
  hosting: boolean
  proxy: boolean
  mobile: boolean
  hasFlags: boolean
  source: string
  latencyMs: number
  resolvedPath: string
  dialerPath: string
  error: string
}

export interface ParsedProxy {
  type: ChainProxyType | null
  server: string
  port: number
  username: string
  password: string
  tls: boolean
}

export const defaultChainConfig: ChainConfig = {
  enabled: true,
  expose: true,
  pinToTop: true,
  groupName: DEFAULT_GROUP_NAME,
  frontGroupName: DEFAULT_FRONT_GROUP_NAME,
  frontGroupType: 'select',
  probePort: DEFAULT_PROBE_PORT,
  nodes: [],
}

export const getNodeRuntimeName = (node: ChainNode): string => {
  const cleaned = node.name.replaceAll('`', '').trim()
  return cleaned || `${node.server.trim()}:${node.port}`
}

export const getFrontRuntimeName = (
  cfg: ChainConfig,
  node: ChainNode,
): string | null => {
  const d = node.dialer.trim()
  if (d === DIALER_DIRECT) return null
  if (!d || d === DIALER_AUTO) {
    return (
      cfg.frontGroupName.replaceAll('`', '').trim() || DEFAULT_FRONT_GROUP_NAME
    )
  }
  return d
}

export const formatExitLocation = (info: ExitIpInfo): string => {
  return Array.from(
    new Set([info.country, info.region, info.city].filter(Boolean)),
  ).join(' ')
}

export const formatExitKind = (info: ExitIpInfo): string => {
  const base = !info.hasFlags
    ? '类型未知（该检测源不提供）'
    : info.hosting
      ? '⚠️ 机房 / 数据中心 IP'
      : info.mobile
        ? '📱 移动蜂窝网络 IP'
        : '✅ 住宅 / 家庭宽带 IP'
  return info.hasFlags && info.proxy ? `${base}（被标记为代理/VPN）` : base
}

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

const parseHostPort = (raw: string): [string, number] | null => {
  const str = raw.trim().replace(/\/+$/, '')
  if (str.startsWith('[')) {
    const end = str.indexOf(']')
    if (end < 0) return null
    const host = str.slice(1, end)
    const portStr = str.slice(end + 1).replace(/^:/, '')
    const port = Number(portStr)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null
    return [host, port]
  }
  const idx = str.lastIndexOf(':')
  if (idx <= 0) return null
  const host = str.slice(0, idx)
  if (host.includes(':')) return null
  const port = Number(str.slice(idx + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return [host, port]
}

/**
 * Supports:
 * - IP:端口:用户名:密码
 * - IP:端口
 * - 用户名:密码@IP:端口 / IP:端口@用户名:密码
 * - socks5://user:pass@ip:port, http(s)://user:pass@ip:port
 * - whitespace / tab / | separated
 */
export const parseProxyLine = (input: string): ParsedProxy | null => {
  const firstLine = input
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  if (!firstLine) return null

  let text = firstLine
  let type: ChainProxyType | null = null
  let tls = false

  const schemeIdx = text.indexOf('://')
  if (schemeIdx > 0) {
    const scheme = text.slice(0, schemeIdx).toLowerCase()
    if (
      scheme === 'socks5' ||
      scheme === 'socks5h' ||
      scheme === 'socks' ||
      scheme === 'socks4'
    ) {
      type = 'socks5'
    } else if (scheme === 'http') {
      type = 'http'
    } else if (scheme === 'https') {
      type = 'http'
      tls = true
    }
    text = text
      .slice(schemeIdx + 3)
      .split('#')[0]
      .split('?')[0]
      .replace(/\/+$/, '')
  }

  if (text.includes('@')) {
    const at = text.lastIndexOf('@')
    const left = text.slice(0, at)
    const right = text.slice(at + 1)

    const rightHp = parseHostPort(right)
    const leftHp = rightHp ? null : parseHostPort(left)
    const hp = rightHp ?? leftHp
    if (hp) {
      const cred = rightHp ? left : right
      const colonIdx = cred.indexOf(':')
      const user = colonIdx >= 0 ? cred.slice(0, colonIdx) : cred
      const pass = colonIdx >= 0 ? cred.slice(colonIdx + 1) : ''
      return {
        type,
        server: hp[0],
        port: hp[1],
        username: safeDecode(user),
        password: safeDecode(pass),
        tls,
      }
    }
  }

  const parts = /[\s|]/.test(text)
    ? text
        .split(/[\s|]+/)
        .filter(Boolean)
        .flatMap((token) => {
          const colons = token.split(':').length - 1
          return colons === 1 && parseHostPort(token)
            ? token.split(':')
            : [token]
        })
    : text.split(':')

  if (parts.length < 2) return null
  const port = Number(parts[1].trim())
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null

  return {
    type,
    server: parts[0].trim(),
    port,
    username: parts[2]?.trim() ?? '',
    password: parts.length >= 4 ? parts.slice(3).join(':').trim() : '',
    tls,
  }
}

export async function getResidentialChains(): Promise<ChainConfig> {
  return invoke<ChainConfig>('get_residential_chains')
}

export async function saveResidentialChains(
  config: ChainConfig,
): Promise<void> {
  return invoke<void>('save_residential_chains', { config })
}

export async function queryChainCandidates(): Promise<ChainCandidates> {
  return invoke<ChainCandidates>('query_chain_candidates')
}

export async function queryChainExitIp(name: string): Promise<ExitIpInfo> {
  return invoke<ExitIpInfo>('query_chain_exit_ip', { name })
}
