import {
  createContext, useContext, useEffect, useState, useCallback,
  type ReactNode,
} from 'react'
import { TARGET_TRADE_CHAIN, SUPPORTED_ACTIVE_CHAINS, type ActiveChain } from '../lib/chains'

export interface AppConfig {
  activeChain: ActiveChain
  previousActiveChain: ActiveChain | null
  activeChainChangedAt: string | null
  supportedChains: readonly string[]
  /** Brokerage commission on buys, as a percentage of the USDC amount (e.g. 0.5). */
  commissionRatePct: number
}

interface ConfigContextValue extends AppConfig {
  loading: boolean
  refresh: () => Promise<void>
}

const DEFAULT_CONFIG: AppConfig = {
  activeChain: TARGET_TRADE_CHAIN,
  previousActiveChain: null,
  activeChainChangedAt: null,
  supportedChains: SUPPORTED_ACTIVE_CHAINS,
  commissionRatePct: 0,
}

const ConfigContext = createContext<ConfigContextValue>({
  ...DEFAULT_CONFIG,
  loading: true,
  refresh: async () => {},
})

export const useAppConfig = () => useContext(ConfigContext)

function normalizeChain(value: unknown): ActiveChain {
  return typeof value === 'string' && (SUPPORTED_ACTIVE_CHAINS as readonly string[]).includes(value)
    ? value as ActiveChain
    : TARGET_TRADE_CHAIN
}

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/config')
      if (!res.ok) return
      const data = await res.json() as Partial<AppConfig>
      setConfig({
        activeChain: normalizeChain(data.activeChain),
        previousActiveChain: data.previousActiveChain ? normalizeChain(data.previousActiveChain) : null,
        activeChainChangedAt: data.activeChainChangedAt ?? null,
        supportedChains: data.supportedChains ?? SUPPORTED_ACTIVE_CHAINS,
        commissionRatePct: typeof data.commissionRatePct === 'number' ? data.commissionRatePct : 0,
      })
    } catch {
      // Keep defaults (Ethereum) on failure
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  return (
    <ConfigContext.Provider value={{ ...config, loading, refresh }}>
      {children}
    </ConfigContext.Provider>
  )
}
