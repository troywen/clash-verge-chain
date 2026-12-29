import { load as yamlLoad } from 'js-yaml'
import { describe, expect, it } from 'vitest'

import {
  BRIDGE_EXIT_GROUP_NAME,
  DEFAULT_ANTI_LEAK,
  TRANSIT_GROUP_NAME,
  createAutoBridgeChain,
  generateBridgeYaml,
  parseResidentialProxies,
  parseSubscriptionSummary,
  validateBridgeChain,
} from './bridge'

describe('parseResidentialProxies', () => {
  it('parses socks5, http, host:port:user:pass and skips comments/duplicates', () => {
    const raw = `
      # comment line
      socks5://alice:secret@198.51.100.1:1080#US-Home-1
      http://bob:pw@203.0.113.5:8080#UK-ISP
      192.0.2.8:3128:charlie:pass123:DE-Static
      socks5://alice:secret@198.51.100.1:1080#duplicate
      not-a-valid-proxy
    `
    const result = parseResidentialProxies(raw)
    expect(result.proxies).toHaveLength(3)
    expect(result.duplicates).toBe(1)
    expect(result.invalidLines).toHaveLength(1)
    expect(result.proxies[0]).toMatchObject({
      protocol: 'socks5',
      host: '198.51.100.1',
      port: 1080,
      username: 'alice',
      password: 'secret',
      name: 'US-Home-1',
    })
    expect(result.proxies[1]).toMatchObject({
      protocol: 'http',
      host: '203.0.113.5',
      port: 8080,
      name: 'UK-ISP',
    })
    expect(result.proxies[2]).toMatchObject({
      host: '192.0.2.8',
      port: 3128,
      username: 'charlie',
      password: 'pass123',
      name: 'DE-Static',
    })
  })
})

describe('generateBridgeYaml', () => {
  const sourceYaml = `
proxies:
  - name: "HK-Transit-1"
    type: ss
    server: hk.example.com
    port: 443
    cipher: aes-256-gcm
    password: pass
  - name: "JP-Transit-2"
    type: trojan
    server: jp.example.com
    port: 443
    password: pass2
proxy-groups:
  - name: "OriginalGroup"
    type: select
    proxies:
      - HK-Transit-1
`

  it('wires 3-hop dialer-proxy chain and enforces anti-leak fake-ip + kill-switch', () => {
    const { proxies } = parseResidentialProxies(
      'socks5://u:p@198.51.100.9:1080#MyResIP',
    )
    const res = proxies[0]
    const chain = {
      id: 'chain-1',
      name: '三跳专线',
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      hops: [
        { id: 'h1', kind: 'group' as const, refId: TRANSIT_GROUP_NAME, label: '前置中转' },
        { id: 'h2', kind: 'node' as const, refId: 'JP-Transit-2', label: '日本跳板' },
        { id: 'h3', kind: 'residential' as const, refId: res.id, label: res.name },
      ],
    }

    const generated = generateBridgeYaml({
      sourceYaml,
      residentialPool: [res],
      chains: [chain],
      activeChainId: chain.id,
      antiLeak: DEFAULT_ANTI_LEAK,
    })

    const doc = yamlLoad(generated.yamlText) as Record<string, any>
    expect(doc.ipv6).toBe(false)
    expect(doc.dns['enhanced-mode']).toBe('fake-ip')
    expect(doc.dns['respect-rules']).toBe(false)
    expect(doc.dns['proxy-server-nameserver']).toContain('223.5.5.5')
    expect(doc.tun.stack).toBe('system')
    expect(doc.tun['strict-route']).toBe(false)

    const hop2 = doc.proxies.find((p: any) =>
      String(p.name).includes('H2·JP-Transit-2'),
    )
    const hop3 = doc.proxies.find((p: any) =>
      String(p.name).includes('出口·MyResIP'),
    )
    expect(hop2['dialer-proxy']).toBe(TRANSIT_GROUP_NAME)
    expect(hop3['dialer-proxy']).toBe(hop2.name)

    const exitGroup = doc['proxy-groups'].find(
      (g: any) => g.name === BRIDGE_EXIT_GROUP_NAME,
    )
    expect(exitGroup.proxies[0]).toBe(hop3.name)
    expect(exitGroup.proxies).not.toContain('DIRECT')
    expect(exitGroup.proxies).toContain('REJECT')
    expect(doc.rules[doc.rules.length - 1]).toBe(
      `MATCH,${BRIDGE_EXIT_GROUP_NAME}`,
    )
  })

  it('generates split routing rules for domains, keywords, and processes', () => {
    const { proxies } = parseResidentialProxies('198.51.100.2:1080:u:p#Res')
    const autoChain = createAutoBridgeChain(proxies[0])
    const generated = generateBridgeYaml({
      sourceYaml,
      residentialPool: proxies,
      chains: [autoChain],
      activeChainId: autoChain.id,
      antiLeak: DEFAULT_ANTI_LEAK,
      routing: {
        mode: 'split',
        unmatchedFallback: 'transit',
        bypassChina: true,
        directDomains: ['bilibili.com'],
        domainSuffixes: ['openai.com', 'openai.com', 'claude.ai'],
        domainKeywords: ['anthropic'],
        processNames: ['chrome.exe'],
      },
    })
    const doc = yamlLoad(generated.yamlText) as Record<string, any>
    expect(doc.rules).toContain('DOMAIN-SUFFIX,bilibili.com,DIRECT')
    expect(doc.rules).toContain('DOMAIN-SUFFIX,cn,DIRECT')
    expect(doc.rules).toContain('GEOSITE,cn,DIRECT')
    expect(doc.rules).toContain('GEOIP,CN,DIRECT,no-resolve')
    expect(doc.rules).toContain(`PROCESS-NAME,chrome.exe,${BRIDGE_EXIT_GROUP_NAME}`)
    expect(doc.rules).toContain(`DOMAIN-KEYWORD,anthropic,${BRIDGE_EXIT_GROUP_NAME}`)
    expect(doc.rules).toContain(`DOMAIN-SUFFIX,openai.com,${BRIDGE_EXIT_GROUP_NAME}`)
    expect(doc.rules).toContain(`DOMAIN-SUFFIX,claude.ai,${BRIDGE_EXIT_GROUP_NAME}`)
    expect(
      doc.rules.filter((r: string) => r === `DOMAIN-SUFFIX,openai.com,${BRIDGE_EXIT_GROUP_NAME}`),
    ).toHaveLength(1)
    expect(doc.dns['nameserver-policy']['geosite:cn']).toContain('223.5.5.5')
    expect(doc.dns['direct-nameserver']).toContain('223.5.5.5')
    expect(doc.tun['route-exclude-address']).toContain('192.168.0.0/16')
    expect(doc.rules[doc.rules.length - 1]).toBe(`MATCH,${TRANSIT_GROUP_NAME}`)
  })

  it('deduplicates identical chain names and strips filtered info nodes from original groups', () => {
    const dirtySource = `
proxies:
  - name: "剩余流量：157.81 GB"
    type: ss
    server: info.example.com
    port: 443
    cipher: aes-256-gcm
    password: pass
  - name: "HK-Transit-1"
    type: ss
    server: hk.example.com
    port: 443
    cipher: aes-256-gcm
    password: pass
proxy-groups:
  - name: "故障转移"
    type: fallback
    proxies:
      - "剩余流量：157.81 GB"
      - "HK-Transit-1"
`
    const { proxies } = parseResidentialProxies('198.51.100.9:1080:u:p#ResIP')
    const c1 = createAutoBridgeChain(proxies[0])
    const c2 = createAutoBridgeChain(proxies[0])
    const generated = generateBridgeYaml({
      sourceYaml: dirtySource,
      residentialPool: proxies,
      chains: [c1, c2],
      activeChainId: c1.id,
      antiLeak: DEFAULT_ANTI_LEAK,
    })
    const doc = yamlLoad(generated.yamlText) as Record<string, any>
    const names = doc.proxies.map((p: any) => p.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).not.toContain('剩余流量：157.81 GB')
    const fallbackGroup = doc['proxy-groups'].find(
      (g: any) => g.name === '故障转移',
    )
    expect(fallbackGroup.proxies).toEqual(['HK-Transit-1'])
  })

  it('validates auto bridge chains and summarizes source subscriptions', () => {
    const summary = parseSubscriptionSummary(sourceYaml)
    expect(summary.nodeNames).toEqual(['HK-Transit-1', 'JP-Transit-2'])
    const { proxies } = parseResidentialProxies('198.51.100.2:1080:u:p#Res')
    const autoChain = createAutoBridgeChain(proxies[0])
    const validation = validateBridgeChain(
      autoChain,
      proxies,
      summary.nodeNames,
      summary.groupNames,
    )
    expect(validation.valid).toBe(true)
    expect(validation.errors).toHaveLength(0)
  })
})
