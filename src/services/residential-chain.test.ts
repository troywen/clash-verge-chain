import { describe, expect, it } from 'vitest'

import { parseProxyLine } from './residential-chain'

describe('parseProxyLine', () => {
  it('parses IP:port:user:pass', () => {
    expect(parseProxyLine('198.51.100.10:1080:myuser:mypass')).toEqual({
      type: null,
      server: '198.51.100.10',
      port: 1080,
      username: 'myuser',
      password: 'mypass',
      tls: false,
    })
  })

  it('parses IP:port:user:pass containing @ and : in password', () => {
    expect(parseProxyLine('198.51.100.10:1080:myuser:p@ss:word')).toEqual({
      type: null,
      server: '198.51.100.10',
      port: 1080,
      username: 'myuser',
      password: 'p@ss:word',
      tls: false,
    })
  })

  it('parses socks5:// URL with encoded credentials', () => {
    expect(
      parseProxyLine('socks5://u%3A1:p%402@203.0.113.5:10808'),
    ).toEqual({
      type: 'socks5',
      server: '203.0.113.5',
      port: 10808,
      username: 'u:1',
      password: 'p@2',
      tls: false,
    })
  })

  it('parses https:// URL with TLS flag', () => {
    expect(parseProxyLine('https://alice:bob@proxy.example.com:8443')).toEqual({
      type: 'http',
      server: 'proxy.example.com',
      port: 8443,
      username: 'alice',
      password: 'bob',
      tls: true,
    })
  })

  it('returns null on invalid input', () => {
    expect(parseProxyLine('not-a-proxy')).toBeNull()
    expect(parseProxyLine('1.2.3.4:99999')).toBeNull()
  })
})
