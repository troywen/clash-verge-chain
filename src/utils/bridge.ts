import { dump as yamlDump, load as yamlLoad } from 'js-yaml'
import { nanoid } from 'nanoid'

export type ResidentialProtocol = 'socks5' | 'http'

export interface ResidentialProxy {
  id: string
  name: string
  protocol: ResidentialProtocol
  host: string
  port: number
  username?: string
  password?: string
  note?: string
  udp?: boolean
  tls?: boolean
  skipCertVerify?: boolean
  createdAt: number
}

export type BridgeHopKind = 'group' | 'node' | 'residential'

export interface BridgeHop {
  id: string
  kind: BridgeHopKind
  /** Group name (e.g. TRANSIT_GROUP_NAME), subscription node name, or ResidentialProxy.id */
  refId: string
  label: string
}

export interface BridgeChain {
  id: string
  name: string
  hops: BridgeHop[]
  enabled: boolean
  createdAt: number
  updatedAt: number
}

export interface AntiLeakSettings {
  /** Force Mihomo enhanced-mode: fake-ip to prevent local DNS leaks */
  forceFakeIp: boolean
  /** Disable DIRECT fallback so traffic is blocked if the residential IP drops */
  killSwitch: boolean
  /** Enable TUN strict-route to reduce system bypasses */
  strictRoute: boolean
  /** Disable IPv6 to prevent dual-stack IP leaks */
  disableIpv6: boolean
  /** Custom DNS servers (DoH/DoT) used inside fake-ip mode */
  dnsServers: string[]
}

export type RoutingMode = 'all' | 'split'
export type UnmatchedFallback = 'transit' | 'direct'

export interface BridgeRoutingSettings {
  /** 'all': send all non-LAN traffic through residential bridge; 'split': only matched domains/apps */
  mode: RoutingMode
  /** Where unmatched traffic goes in 'split' mode */
  unmatchedFallback: UnmatchedFallback
  /** Bypass China mainland domains & IPs directly instead of routing through the residential IP */
  bypassChina: boolean
  /** Custom direct whitelist domains (never routed through residential IP) */
  directDomains: string[]
  /** Domain suffixes (e.g. openai.com -> DOMAIN-SUFFIX,openai.com,🌉 桥接出口) */
  domainSuffixes: string[]
  /** Domain keywords (e.g. claude -> DOMAIN-KEYWORD,claude,🌉 桥接出口) */
  domainKeywords: string[]
  /** Application process names (e.g. chrome.exe -> PROCESS-NAME,chrome.exe,🌉 桥接出口) */
  processNames: string[]
}

export interface BridgeRoutingPreset {
  id: string
  label: string
  description: string
  domainSuffixes: string[]
  domainKeywords?: string[]
}

export interface BridgeStoreState {
  residentialPool: ResidentialProxy[]
  chains: BridgeChain[]
  activeChainId: string | null
  antiLeak: AntiLeakSettings
  routing: BridgeRoutingSettings
  selectedSourceProfileUid: string | null
}

export interface ParseBatchResult {
  proxies: ResidentialProxy[]
  duplicates: number
  invalidLines: { line: number; raw: string; reason: string }[]
}

export interface ChainValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
}

export interface SubscriptionSummary {
  nodeNames: string[]
  groupNames: string[]
  rawProxyCount: number
}

export const BRIDGE_EXIT_GROUP_NAME = '🌉 桥接出口'
export const TRANSIT_GROUP_NAME = '🚀 前置中转组'
export const AUTO_TRANSIT_GROUP_NAME = '⚡ 自动测速中转'
export const BRIDGE_PROFILE_NAME = '多重桥接 · 住宅IP专线'
export const BRIDGE_GENERATED_PREFIX = '⛓️ '

export const DEFAULT_ANTI_LEAK: AntiLeakSettings = {
  forceFakeIp: true,
  killSwitch: true,
  strictRoute: false,
  disableIpv6: true,
  dnsServers: ['https://1.1.1.1/dns-query', 'https://dns.google/dns-query'],
}

const INFO_NODE_PATTERN =
  /(剩余流量|距离下次重置|套餐到期|过期时间|官网[:：]|备用官网|客服邮箱|流量重置|重置剩余|联系客服|最新地址|群组|频道)/i

function isInfoPlaceholderNode(name: string): boolean {
  return INFO_NODE_PATTERN.test(name)
}

export const DEFAULT_ROUTING: BridgeRoutingSettings = {
  mode: 'all',
  unmatchedFallback: 'transit',
  bypassChina: true,
  directDomains: [],
  domainSuffixes: [],
  domainKeywords: [],
  processNames: [],
}

export const ROUTING_PRESETS: BridgeRoutingPreset[] = [
  {
    id: 'ai',
    label: 'AI 平台',
    description: 'OpenAI / ChatGPT / Claude / Gemini / Perplexity',
    domainSuffixes: [
      'openai.com',
      'chatgpt.com',
      'oaistatic.com',
      'oaiusercontent.com',
      'anthropic.com',
      'claude.ai',
      'gemini.google.com',
      'perplexity.ai',
    ],
  },
  {
    id: 'finance',
    label: '支付与风控',
    description: 'PayPal / Stripe / Wise',
    domainSuffixes: ['paypal.com', 'paypalobjects.com', 'stripe.com', 'wise.com'],
  },
  {
    id: 'social',
    label: '社媒与跨境',
    description: 'TikTok / X / Instagram / Reddit',
    domainSuffixes: [
      'tiktok.com',
      'tiktokv.com',
      'x.com',
      'twitter.com',
      'instagram.com',
      'reddit.com',
    ],
  },
  {
    id: 'ecommerce',
    label: '电商店铺',
    description: 'Amazon / eBay / Shopify / Etsy',
    domainSuffixes: [
      'amazon.com',
      'ebay.com',
      'shopify.com',
      'etsy.com',
      'sellercentral.amazon.com',
    ],
  },
]

export const DEFAULT_BRIDGE_STATE: BridgeStoreState = {
  residentialPool: [],
  chains: [],
  activeChainId: null,
  antiLeak: DEFAULT_ANTI_LEAK,
  routing: DEFAULT_ROUTING,
  selectedSourceProfileUid: null,
}

export function getResidentialFingerprint(
  p: Pick<ResidentialProxy, 'protocol' | 'host' | 'port' | 'username'>,
): string {
  return `${p.protocol}://${p.username ?? ''}@${p.host.toLowerCase()}:${p.port}`
}

function normalizePort(raw: string): number | null {
  const num = Number(raw.trim())
  if (!Number.isInteger(num) || num < 1 || num > 65535) return null
  return num
}

function parseHostPort(segment: string): { host: string; port: number } | null {
  const trimmed = segment.trim()
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']')
    if (closeIdx === -1) return null
    const host = trimmed.slice(1, closeIdx)
    const rest = trimmed.slice(closeIdx + 1)
    if (!rest.startsWith(':')) return null
    const port = normalizePort(rest.slice(1))
    if (!host || port === null) return null
    return { host, port }
  }
  const lastColon = trimmed.lastIndexOf(':')
  if (lastColon <= 0) return null
  const host = trimmed.slice(0, lastColon).trim()
  const port = normalizePort(trimmed.slice(lastColon + 1))
  if (!host || port === null) return null
  return { host, port }
}

function makeDefaultName(
  protocol: ResidentialProtocol,
  host: string,
  port: number,
  note?: string,
): string {
  if (note && note.trim()) return note.trim()
  return `住宅IP-${protocol.toUpperCase()}-${host}:${port}`
}

/**
 * Parse a single line into a ResidentialProxy.
 * Supports:
 * - socks5://user:pass@host:port#note
 * - socks5://host:port#note
 * - http://user:pass@host:port#note
 * - https://user:pass@host:port#note
 * - host:port:user:pass
 * - host:port:user:pass:note
 * - user:pass@host:port#note
 * - host:port#note
 */
export function parseResidentialLine(
  rawLine: string,
): { proxy: ResidentialProxy } | { error: string } {
  const trimmed = rawLine.trim()
  if (!trimmed) return { error: '空行' }

  let note: string | undefined
  let main = trimmed
  const hashIdx = trimmed.indexOf('#')
  if (hashIdx >= 0) {
    note = decodeSafe(trimmed.slice(hashIdx + 1).trim()) || undefined
    main = trimmed.slice(0, hashIdx).trim()
  }

  // Case 1: URL scheme (socks5://, socks://, http://, https://)
  const schemeMatch = main.match(/^(socks5h?|socks|https?):\/\/(.+)$/i)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase()
    const protocol: ResidentialProtocol = scheme.startsWith('http')
      ? 'http'
      : 'socks5'
    const tls = scheme === 'https'
    const rest = schemeMatch[2]
    try {
      const normalizedUrl = `${protocol}://${rest}`
      const parsed = new URL(normalizedUrl)
      const port = normalizePort(parsed.port)
      const host = parsed.hostname.replace(/^\[|\]$/g, '')
      if (!host || port === null) {
        return { error: '缺少有效的主机或端口（1-65535）' }
      }
      const username = parsed.username
        ? decodeSafe(parsed.username)
        : undefined
      const password = parsed.password
        ? decodeSafe(parsed.password)
        : undefined
      return {
        proxy: {
          id: nanoid(10),
          name: makeDefaultName(protocol, host, port, note),
          protocol,
          host,
          port,
          username,
          password,
          note,
          udp: protocol === 'socks5',
          tls: tls || undefined,
          skipCertVerify: tls || undefined,
          createdAt: Date.now(),
        },
      }
    } catch {
      return { error: 'URL 格式无法解析' }
    }
  }

  // Case 2: user:pass@host:port
  const atIdx = main.lastIndexOf('@')
  if (atIdx > 0) {
    const credPart = main.slice(0, atIdx)
    const hostPortPart = main.slice(atIdx + 1)
    const hp = parseHostPort(hostPortPart)
    if (!hp) return { error: '主机或端口无效（示例：user:pass@1.2.3.4:1080）' }
    const sep = credPart.indexOf(':')
    const username = sep >= 0 ? credPart.slice(0, sep) : credPart
    const password = sep >= 0 ? credPart.slice(sep + 1) : undefined
    return {
      proxy: {
        id: nanoid(10),
        name: makeDefaultName('socks5', hp.host, hp.port, note),
        protocol: 'socks5',
        host: hp.host,
        port: hp.port,
        username: username || undefined,
        password: password || undefined,
        note,
        udp: true,
        createdAt: Date.now(),
      },
    }
  }

  // Case 3: host:port:user:pass[:note] or host:port
  if (!main.startsWith('[')) {
    const parts = main.split(':')
    if (parts.length >= 4) {
      const host = parts[0].trim()
      const port = normalizePort(parts[1])
      if (!host || port === null) {
        return { error: '主机或端口无效（示例：1.2.3.4:1080:user:pass）' }
      }
      const username = parts[2].trim() || undefined
      const password = parts[3].trim() || undefined
      const inlineNote = parts.slice(4).join(':').trim() || note
      return {
        proxy: {
          id: nanoid(10),
          name: makeDefaultName('socks5', host, port, inlineNote),
          protocol: 'socks5',
          host,
          port,
          username,
          password,
          note: inlineNote,
          udp: true,
          createdAt: Date.now(),
        },
      }
    }
  }

  const hp = parseHostPort(main)
  if (hp) {
    return {
      proxy: {
        id: nanoid(10),
        name: makeDefaultName('socks5', hp.host, hp.port, note),
        protocol: 'socks5',
        host: hp.host,
        port: hp.port,
        note,
        udp: true,
        createdAt: Date.now(),
      },
    }
  }

  return {
    error:
      '未识别格式，请使用 host:port:user:pass、socks5://user:pass@host:port 或 http://...',
  }
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function parseResidentialProxies(
  text: string,
  existingPool: ResidentialProxy[] = [],
  defaultProtocol?: ResidentialProtocol,
): ParseBatchResult {
  const lines = text.split(/\r?\n/)
  const seen = new Set(existingPool.map(getResidentialFingerprint))
  const proxies: ResidentialProxy[] = []
  const invalidLines: { line: number; raw: string; reason: string }[] = []
  let duplicates = 0

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      return
    }
    const result = parseResidentialLine(trimmed)
    if ('error' in result) {
      invalidLines.push({ line: idx + 1, raw: trimmed, reason: result.error })
      return
    }
    const hasExplicitScheme = /^(socks5h?|socks|https?):\/\//i.test(trimmed)
    const proxy: ResidentialProxy =
      !hasExplicitScheme && defaultProtocol
        ? {
            ...result.proxy,
            protocol: defaultProtocol,
            udp: defaultProtocol === 'socks5',
            name: result.proxy.note
              ? result.proxy.note
              : makeDefaultName(
                  defaultProtocol,
                  result.proxy.host,
                  result.proxy.port,
                ),
          }
        : result.proxy

    const fp = getResidentialFingerprint(proxy)
    if (seen.has(fp)) {
      duplicates += 1
      return
    }
    seen.add(fp)
    proxies.push(proxy)
  })

  return { proxies, duplicates, invalidLines }
}

/**
 * Inspect a subscription YAML string and summarize its usable proxy nodes and groups.
 */
export function parseSubscriptionSummary(yamlText: string): SubscriptionSummary {
  try {
    const doc = yamlLoad(yamlText)
    if (!doc || typeof doc !== 'object') {
      return { nodeNames: [], groupNames: [], rawProxyCount: 0 }
    }
    const obj = doc as Record<string, unknown>
    const rawProxies = Array.isArray(obj.proxies) ? obj.proxies : []
    const nodeNames = rawProxies
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).name === 'string',
      )
      .map((item) => String(item.name))
      .filter(
        (name) =>
          !name.startsWith(BRIDGE_GENERATED_PREFIX) &&
          !isInfoPlaceholderNode(name),
      )

    const rawGroups = Array.isArray(obj['proxy-groups'])
      ? obj['proxy-groups']
      : []
    const groupNames = rawGroups
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).name === 'string',
      )
      .map((item) => String(item.name))
      .filter(
        (name) =>
          name !== BRIDGE_EXIT_GROUP_NAME &&
          name !== TRANSIT_GROUP_NAME &&
          name !== AUTO_TRANSIT_GROUP_NAME,
      )

    return { nodeNames, groupNames, rawProxyCount: nodeNames.length }
  } catch {
    return { nodeNames: [], groupNames: [], rawProxyCount: 0 }
  }
}

export function createAutoBridgeChain(
  residential: ResidentialProxy,
  useAutoUrlTest = false,
): BridgeChain {
  const now = Date.now()
  const transitRef = useAutoUrlTest
    ? AUTO_TRANSIT_GROUP_NAME
    : TRANSIT_GROUP_NAME
  return {
    id: nanoid(10),
    name: `${residential.name}`,
    enabled: true,
    createdAt: now,
    updatedAt: now,
    hops: [
      {
        id: nanoid(8),
        kind: 'group',
        refId: transitRef,
        label: useAutoUrlTest
          ? '自动测速中转组（普通订阅）'
          : '前置中转组（普通订阅）',
      },
      {
        id: nanoid(8),
        kind: 'residential',
        refId: residential.id,
        label: residential.name,
      },
    ],
  }
}

export function validateBridgeChain(
  chain: BridgeChain,
  residentialPool: ResidentialProxy[],
  sourceNodeNames: string[],
  sourceGroupNames: string[],
): ChainValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  const poolMap = new Map(residentialPool.map((item) => [item.id, item]))
  const nodeSet = new Set(sourceNodeNames)
  const groupSet = new Set([
    ...sourceGroupNames,
    TRANSIT_GROUP_NAME,
    AUTO_TRANSIT_GROUP_NAME,
  ])

  if (chain.hops.length === 0) {
    errors.push('链路为空，请至少添加一个前置中转跳和一个住宅 IP 出口跳。')
    return { valid: false, errors, warnings }
  }

  if (chain.hops.length === 1) {
    warnings.push('当前只有 1 跳，尚未形成桥接；建议至少配置 2 跳（中转 → 出口）。')
  }

  const seenRefs = new Set<string>()
  chain.hops.forEach((hop, idx) => {
    const hopNo = idx + 1
    if (hop.kind === 'residential' && !poolMap.has(hop.refId)) {
      errors.push(`第 ${hopNo} 跳引用的住宅 IP 已不存在，请重新选择或移除。`)
    }
    if (
      hop.kind === 'node' &&
      sourceNodeNames.length > 0 &&
      !nodeSet.has(hop.refId)
    ) {
      warnings.push(`第 ${hopNo} 跳节点「${hop.refId}」在当前源订阅中未找到。`)
    }
    if (hop.kind === 'group' && !groupSet.has(hop.refId)) {
      warnings.push(`第 ${hopNo} 跳策略组「${hop.refId}」在当前源订阅中未找到。`)
    }
    if (idx > 0 && hop.kind === 'group') {
      warnings.push(
        `第 ${hopNo} 跳是策略组，作为中间/出口跳可能无法按预期固定 IP，建议改为具体节点或住宅 IP。`,
      )
    }
    const key = `${hop.kind}:${hop.refId}`
    if (seenRefs.has(key)) {
      warnings.push(`第 ${hopNo} 跳与前面的跳点重复，可能导致无效回环。`)
    }
    seenRefs.add(key)
  })

  const lastHop = chain.hops[chain.hops.length - 1]
  if (lastHop && lastHop.kind !== 'residential') {
    warnings.push('最后一跳不是住宅 IP 池节点，最终出口可能不是你的个人住宅 IP。')
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

function buildResidentialProxyYaml(
  res: ResidentialProxy,
  overrideName?: string,
  dialerProxy?: string,
): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    name: overrideName ?? res.name,
    type: res.protocol,
    server: res.host,
    port: res.port,
  }
  if (res.username) entry.username = res.username
  if (res.password) entry.password = res.password
  if (res.protocol === 'socks5') {
    entry.udp = res.udp ?? true
  }
  if (res.tls) {
    entry.tls = true
    entry['skip-cert-verify'] = res.skipCertVerify ?? true
  }
  if (dialerProxy) {
    entry['dialer-proxy'] = dialerProxy
  }
  return entry
}

export interface GenerateBridgeYamlOptions {
  sourceYaml: string
  residentialPool: ResidentialProxy[]
  chains: BridgeChain[]
  activeChainId: string | null
  antiLeak: AntiLeakSettings
  routing?: BridgeRoutingSettings
}

export interface GenerateBridgeYamlResult {
  yamlText: string
  exitProxyNames: string[]
  activeExitName: string | null
  transitNodeCount: number
  chainCount: number
}

function sanitizeSegment(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim().slice(0, 28)
}

/**
 * Generates a complete, valid Mihomo YAML configuration that wires
 * multi-hop `dialer-proxy` chains from source subscription proxies and the residential IP pool.
 */
export function generateBridgeYaml(
  options: GenerateBridgeYamlOptions,
): GenerateBridgeYamlResult {
  const {
    sourceYaml,
    residentialPool,
    chains,
    activeChainId,
    antiLeak,
    routing = DEFAULT_ROUTING,
  } = options

  let baseDoc: Record<string, unknown> = {}
  if (sourceYaml.trim()) {
    try {
      const loaded = yamlLoad(sourceYaml)
      if (loaded && typeof loaded === 'object') {
        baseDoc = loaded as Record<string, unknown>
      }
    } catch {
      baseDoc = {}
    }
  }

  const rawProxies = Array.isArray(baseDoc.proxies)
    ? (baseDoc.proxies as Record<string, unknown>[])
    : []

  // Strip any previously generated bridge entries and subscription info placeholder nodes
  const sourceProxies = rawProxies.filter(
    (p) =>
      p &&
      typeof p === 'object' &&
      typeof p.name === 'string' &&
      !String(p.name).startsWith(BRIDGE_GENERATED_PREFIX) &&
      !isInfoPlaceholderNode(String(p.name)),
  )
  const sourceProxyMap = new Map<string, Record<string, unknown>>()
  sourceProxies.forEach((p) => {
    sourceProxyMap.set(String(p.name), { ...p })
  })
  const sourceNodeNames = sourceProxies.map((p) => String(p.name))
  const poolMap = new Map(residentialPool.map((item) => [item.id, item]))

  const generatedProxies: Record<string, unknown>[] = []
  const usedProxyNames = new Set<string>(sourceNodeNames)
  const ensureUniqueProxyName = (baseName: string): string => {
    if (!usedProxyNames.has(baseName)) {
      usedProxyNames.add(baseName)
      return baseName
    }
    let counter = 2
    while (usedProxyNames.has(`${baseName} #${counter}`)) {
      counter += 1
    }
    const unique = `${baseName} #${counter}`
    usedProxyNames.add(unique)
    return unique
  }
  const exitProxyNames: string[] = []
  let activeExitName: string | null = null

  const enabledChains = chains.filter((c) => c.enabled && c.hops.length > 0)

  for (const chain of enabledChains) {
    let previousTargetName: string | undefined
    const shortChain = sanitizeSegment(chain.name)

    for (let i = 0; i < chain.hops.length; i += 1) {
      const hop = chain.hops[i]
      const isFirst = i === 0

      if (hop.kind === 'group') {
        // Groups are used as entry dialers directly by name
        previousTargetName = hop.refId
        continue
      }

      if (hop.kind === 'node') {
        const src = sourceProxyMap.get(hop.refId)
        if (!src) {
          previousTargetName = hop.refId
          continue
        }
        if (isFirst) {
          previousTargetName = String(src.name)
        } else {
          const hopName = ensureUniqueProxyName(
            `${BRIDGE_GENERATED_PREFIX}[${shortChain}] H${i + 1}·${sanitizeSegment(String(src.name))}`,
          )
          generatedProxies.push({
            ...src,
            name: hopName,
            'dialer-proxy': previousTargetName,
          })
          previousTargetName = hopName
        }
        continue
      }

      if (hop.kind === 'residential') {
        const res = poolMap.get(hop.refId)
        if (!res) continue
        const hopName = ensureUniqueProxyName(
          i === chain.hops.length - 1
            ? `${BRIDGE_GENERATED_PREFIX}[${shortChain}] 出口·${sanitizeSegment(res.name)}`
            : `${BRIDGE_GENERATED_PREFIX}[${shortChain}] H${i + 1}·${sanitizeSegment(res.name)}`,
        )
        generatedProxies.push(
          buildResidentialProxyYaml(res, hopName, previousTargetName),
        )
        previousTargetName = hopName
      }
    }

    if (previousTargetName && !exitProxyNames.includes(previousTargetName)) {
      exitProxyNames.push(previousTargetName)
      if (chain.id === activeChainId) {
        activeExitName = previousTargetName
      }
    }
  }

  // Place active chain's exit first so Mihomo defaults to it immediately
  if (activeExitName) {
    const idx = exitProxyNames.indexOf(activeExitName)
    if (idx > 0) {
      exitProxyNames.splice(idx, 1)
      exitProxyNames.unshift(activeExitName)
    }
  } else if (exitProxyNames.length > 0) {
    activeExitName = exitProxyNames[0]
  }

  // Build transit groups from source subscription nodes
  const transitCandidates =
    sourceNodeNames.length > 0 ? sourceNodeNames : ['DIRECT']

  const proxyGroups: Record<string, unknown>[] = [
    {
      name: BRIDGE_EXIT_GROUP_NAME,
      type: 'select',
      proxies:
        exitProxyNames.length > 0
          ? antiLeak.killSwitch
            ? [...exitProxyNames, 'REJECT']
            : [...exitProxyNames, TRANSIT_GROUP_NAME, 'DIRECT']
          : antiLeak.killSwitch
            ? ['REJECT']
            : [TRANSIT_GROUP_NAME, 'DIRECT'],
    },
    {
      name: TRANSIT_GROUP_NAME,
      type: 'select',
      proxies:
        sourceNodeNames.length > 0
          ? [AUTO_TRANSIT_GROUP_NAME, ...sourceNodeNames]
          : ['DIRECT'],
    },
    {
      name: AUTO_TRANSIT_GROUP_NAME,
      type: 'url-test',
      url: 'https://www.gstatic.com/generate_204',
      interval: 300,
      tolerance: 50,
      proxies: transitCandidates,
    },
  ]

  // Keep original source proxy-groups (avoid name collisions and strip filtered info placeholder nodes)
  const originalGroups = Array.isArray(baseDoc['proxy-groups'])
    ? (baseDoc['proxy-groups'] as Record<string, unknown>[])
    : []
  for (const g of originalGroups) {
    if (
      g &&
      typeof g === 'object' &&
      typeof g.name === 'string' &&
      g.name !== BRIDGE_EXIT_GROUP_NAME &&
      g.name !== TRANSIT_GROUP_NAME &&
      g.name !== AUTO_TRANSIT_GROUP_NAME
    ) {
      if (Array.isArray(g.proxies)) {
        const cleanedProxies = g.proxies.filter(
          (entry) =>
            typeof entry === 'string' && !isInfoPlaceholderNode(entry),
        )
        if (cleanedProxies.length > 0) {
          proxyGroups.push({ ...g, proxies: cleanedProxies })
        }
      } else {
        proxyGroups.push(g)
      }
    }
  }

  const cleanDnsServers = antiLeak.dnsServers
    .map((s) => s.trim())
    .filter(Boolean)
  const effectiveDns =
    cleanDnsServers.length > 0
      ? cleanDnsServers
      : DEFAULT_ANTI_LEAK.dnsServers

  const normalizeRuleTokens = (items: string[]): string[] => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of items) {
      const token = raw.trim().replace(/^[,;\s]+|[,;\s]+$/g, '')
      if (!token) continue
      const key = token.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(token)
    }
    return out
  }

  const domesticDns = ['223.5.5.5', '119.29.29.29']
  const cleanDirectDomains = normalizeRuleTokens(routing.directDomains ?? [])
  const bypassChina = routing.bypassChina ?? true

  const nameserverPolicy: Record<string, string[]> = {
    'geosite:private': domesticDns,
  }
  if (bypassChina) {
    nameserverPolicy['geosite:cn'] = domesticDns
  }
  for (const domain of cleanDirectDomains) {
    nameserverPolicy[`+.${domain}`] = domesticDns
  }

  const dnsConfig: Record<string, unknown> = antiLeak.forceFakeIp
    ? {
        enable: true,
        ipv6: !antiLeak.disableIpv6,
        'enhanced-mode': 'fake-ip',
        'fake-ip-range': '198.18.0.1/16',
        // Keep respect-rules false so TUN DNS bootstrap never deadlocks on proxy handshakes
        'respect-rules': false,
        'fake-ip-filter': [
          '*.lan',
          '*.local',
          'localhost.ptlogin2.qq.com',
          '+.msftconnecttest.com',
          '+.msftncsi.com',
          '+.stun.*.*',
          'time.*.com',
          'dns.alidns.com',
          'doh.pub',
          ...cleanDirectDomains.map((d) => `+.${d}`),
        ],
        'default-nameserver': domesticDns,
        'proxy-server-nameserver': domesticDns,
        'direct-nameserver': domesticDns,
        'nameserver-policy': nameserverPolicy,
        nameserver: effectiveDns,
      }
    : (baseDoc.dns as Record<string, unknown> | undefined) ?? {
        enable: true,
        ipv6: !antiLeak.disableIpv6,
        'enhanced-mode': 'redir-host',
      }

  const rules: string[] = [
    // 1. Loopback & LAN always go DIRECT even with kill-switch
    'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    'DOMAIN-SUFFIX,local,DIRECT',
    'GEOSITE,private,DIRECT',
    // Prevent DNS bootstrap deadlock when strict TUN + respect-rules is active
    'DOMAIN,dns.alidns.com,DIRECT',
    'DOMAIN,doh.pub,DIRECT',
  ]

  // 2. User custom direct whitelist (highest priority over bridge rules)
  for (const domain of cleanDirectDomains) {
    rules.push(`DOMAIN-SUFFIX,${domain},DIRECT`)
  }

  // 3. China mainland direct bypass (prevents CN websites from burning residential IP)
  if (bypassChina) {
    rules.push('DOMAIN-SUFFIX,cn,DIRECT')
    rules.push('GEOSITE,cn,DIRECT')
    rules.push('GEOIP,CN,DIRECT,no-resolve')
  }

  // 4. Bridge routing rules
  if (routing.mode === 'split') {
    for (const proc of normalizeRuleTokens(routing.processNames)) {
      rules.push(`PROCESS-NAME,${proc},${BRIDGE_EXIT_GROUP_NAME}`)
    }
    for (const kw of normalizeRuleTokens(routing.domainKeywords)) {
      rules.push(`DOMAIN-KEYWORD,${kw},${BRIDGE_EXIT_GROUP_NAME}`)
    }
    for (const suffix of normalizeRuleTokens(routing.domainSuffixes)) {
      rules.push(`DOMAIN-SUFFIX,${suffix},${BRIDGE_EXIT_GROUP_NAME}`)
    }
    rules.push(
      routing.unmatchedFallback === 'direct'
        ? 'MATCH,DIRECT'
        : `MATCH,${TRANSIT_GROUP_NAME}`,
    )
  } else {
    rules.push(`MATCH,${BRIDGE_EXIT_GROUP_NAME}`)
  }

  const finalDoc: Record<string, unknown> = {
    'mixed-port':
      typeof baseDoc['mixed-port'] === 'number' ? baseDoc['mixed-port'] : 7897,
    'allow-lan':
      typeof baseDoc['allow-lan'] === 'boolean' ? baseDoc['allow-lan'] : false,
    mode: 'rule',
    'log-level':
      typeof baseDoc['log-level'] === 'string' ? baseDoc['log-level'] : 'info',
    ipv6: !antiLeak.disableIpv6,
    'unified-delay': true,
    'tcp-concurrent': true,
    dns: dnsConfig,
    tun: {
      stack: 'system',
      'auto-route': true,
      'auto-detect-interface': true,
      'strict-route': antiLeak.strictRoute,
      'dns-hijack': ['any:53'],
      'route-exclude-address': [
        '127.0.0.0/8',
        '10.0.0.0/8',
        '172.16.0.0/12',
        '192.168.0.0/16',
      ],
    },
    proxies: [...sourceProxies, ...generatedProxies],
    'proxy-groups': proxyGroups,
    rules,
  }

  const yamlText = yamlDump(finalDoc, {
    lineWidth: -1,
    noRefs: true,
  })

  return {
    yamlText,
    exitProxyNames,
    activeExitName,
    transitNodeCount: sourceNodeNames.length,
    chainCount: enabledChains.length,
  }
}

export function getResidentialDisplayUri(proxy: ResidentialProxy): string {
  const auth = proxy.username
    ? `${encodeURIComponent(proxy.username)}${proxy.password ? `:${encodeURIComponent(proxy.password)}` : ''}@`
    : ''
  const host = proxy.host.includes(':') ? `[${proxy.host}]` : proxy.host
  const scheme = proxy.tls ? 'https' : proxy.protocol
  return `${scheme}://${auth}${host}:${proxy.port}`
}
