import { nanoid } from 'nanoid'
import { useCallback, useEffect, useState } from 'react'

import {
  type AntiLeakSettings,
  type BridgeChain,
  type BridgeHop,
  type BridgeRoutingSettings,
  type BridgeStoreState,
  DEFAULT_ANTI_LEAK,
  DEFAULT_BRIDGE_STATE,
  DEFAULT_ROUTING,
  type ResidentialProxy,
  TRANSIT_GROUP_NAME,
  createAutoBridgeChain,
} from '@/utils/bridge'

const STORAGE_KEY = 'cv_bridge_studio_state_v1'

function loadState(): BridgeStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_BRIDGE_STATE
    const parsed = JSON.parse(raw) as Partial<BridgeStoreState>
    return {
      residentialPool: Array.isArray(parsed.residentialPool)
        ? parsed.residentialPool
        : [],
      chains: Array.isArray(parsed.chains) ? parsed.chains : [],
      activeChainId: parsed.activeChainId ?? null,
      antiLeak: {
        ...DEFAULT_ANTI_LEAK,
        ...(parsed.antiLeak ?? {}),
        dnsServers: Array.isArray(parsed.antiLeak?.dnsServers)
          ? parsed.antiLeak.dnsServers
          : DEFAULT_ANTI_LEAK.dnsServers,
      },
      routing: {
        ...DEFAULT_ROUTING,
        ...(parsed.routing ?? {}),
        bypassChina: parsed.routing?.bypassChina ?? true,
        directDomains: Array.isArray(parsed.routing?.directDomains)
          ? parsed.routing.directDomains
          : [],
        domainSuffixes: Array.isArray(parsed.routing?.domainSuffixes)
          ? parsed.routing.domainSuffixes
          : [],
        domainKeywords: Array.isArray(parsed.routing?.domainKeywords)
          ? parsed.routing.domainKeywords
          : [],
        processNames: Array.isArray(parsed.routing?.processNames)
          ? parsed.routing.processNames
          : [],
      },
      selectedSourceProfileUid: parsed.selectedSourceProfileUid ?? null,
    }
  } catch {
    return DEFAULT_BRIDGE_STATE
  }
}

export function useBridgeStore() {
  const [state, setState] = useState<BridgeStoreState>(loadState)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (error) {
      console.error('[BridgeStore] Failed to persist state:', error)
    }
  }, [state])

  const setSelectedSourceProfileUid = useCallback((uid: string | null) => {
    setState((prev) => ({ ...prev, selectedSourceProfileUid: uid }))
  }, [])

  const addResidentialProxies = useCallback((items: ResidentialProxy[]) => {
    if (items.length === 0) return
    setState((prev) => ({
      ...prev,
      residentialPool: [...items, ...prev.residentialPool],
    }))
  }, [])

  const updateResidentialProxy = useCallback(
    (id: string, patch: Partial<Omit<ResidentialProxy, 'id' | 'createdAt'>>) => {
      setState((prev) => ({
        ...prev,
        residentialPool: prev.residentialPool.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
        chains: prev.chains.map((chain) => ({
          ...chain,
          hops: chain.hops.map((hop) =>
            hop.kind === 'residential' && hop.refId === id && patch.name
              ? { ...hop, label: patch.name }
              : hop,
          ),
        })),
      }))
    },
    [],
  )

  const deleteResidentialProxy = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      residentialPool: prev.residentialPool.filter((item) => item.id !== id),
    }))
  }, [])

  const createChain = useCallback((name?: string, hops?: BridgeHop[]) => {
    const now = Date.now()
    const newChain: BridgeChain = {
      id: nanoid(10),
      name: name?.trim() || '新建桥接链路',
      enabled: true,
      createdAt: now,
      updatedAt: now,
      hops: hops ?? [
        {
          id: nanoid(8),
          kind: 'group',
          refId: TRANSIT_GROUP_NAME,
          label: '前置中转组（普通订阅）',
        },
      ],
    }
    setState((prev) => ({
      ...prev,
      chains: [newChain, ...prev.chains],
      activeChainId: newChain.id,
    }))
    return newChain
  }, [])

  const createQuickAutoBridge = useCallback(
    (residential: ResidentialProxy, useAutoUrlTest = false) => {
      const chain = createAutoBridgeChain(residential, useAutoUrlTest)
      setState((prev) => ({
        ...prev,
        chains: [chain, ...prev.chains],
        activeChainId: chain.id,
      }))
      return chain
    },
    [],
  )

  const updateChain = useCallback(
    (
      chainId: string,
      updater: (chain: BridgeChain) => BridgeChain,
    ) => {
      setState((prev) => ({
        ...prev,
        chains: prev.chains.map((chain) =>
          chain.id === chainId
            ? { ...updater(chain), updatedAt: Date.now() }
            : chain,
        ),
      }))
    },
    [],
  )

  const deleteChain = useCallback((chainId: string) => {
    setState((prev) => {
      const remaining = prev.chains.filter((c) => c.id !== chainId)
      const activeChainId =
        prev.activeChainId === chainId
          ? (remaining[0]?.id ?? null)
          : prev.activeChainId
      return {
        ...prev,
        chains: remaining,
        activeChainId,
      }
    })
  }, [])

  const setActiveChainId = useCallback((chainId: string | null) => {
    setState((prev) => ({ ...prev, activeChainId: chainId }))
  }, [])

  const updateAntiLeak = useCallback((patch: Partial<AntiLeakSettings>) => {
    setState((prev) => ({
      ...prev,
      antiLeak: { ...prev.antiLeak, ...patch },
    }))
  }, [])

  const updateRouting = useCallback((patch: Partial<BridgeRoutingSettings>) => {
    setState((prev) => ({
      ...prev,
      routing: { ...prev.routing, ...patch },
    }))
  }, [])

  const activeChain =
    state.chains.find((c) => c.id === state.activeChainId) ??
    state.chains[0] ??
    null

  return {
    state,
    activeChain,
    setSelectedSourceProfileUid,
    addResidentialProxies,
    updateResidentialProxy,
    deleteResidentialProxy,
    createChain,
    createQuickAutoBridge,
    updateChain,
    deleteChain,
    setActiveChainId,
    updateAntiLeak,
    updateRouting,
  }
}
