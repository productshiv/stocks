import { useEffect, useState } from 'react'
import { fetchPortfolio } from '../lib/api'
import { useAppConfig } from '../contexts/ConfigContext'
import type { DepositAction, PortfolioItem } from '../types'

/** Symbols worth auto-bridging when the app-wide active chain changes. */
const BRIDGEABLE = new Set(['USDC', 'USDT', 'ETH', 'WETH', 'BNB', 'POL', 'MATIC', 'MON', 'SOL'])
const MIN_USD = 1

function dismissKey(changedAt: string, sourceChain: string): string {
  return `auto-bridge-dismissed-${changedAt}-${sourceChain}`
}

function isDismissed(changedAt: string, sourceChain: string): boolean {
  return sessionStorage.getItem(dismissKey(changedAt, sourceChain)) === '1'
}

export function dismissAutoBridge(changedAt: string | null, sourceChain: string): void {
  if (!changedAt) return
  sessionStorage.setItem(dismissKey(changedAt, sourceChain), '1')
}

function bestBridgeable(items: PortfolioItem[], sourceChain: string): PortfolioItem | null {
  const candidates = items
    .filter(i => String(i.chain ?? '') === sourceChain)
    .filter(i => BRIDGEABLE.has(String(i.symbol ?? '').toUpperCase()))
    .filter(i => parseFloat(String(i.balance ?? 0)) > 0)
    .filter(i => (i.valueUsd ?? 0) >= MIN_USD)
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
  return candidates[0] ?? null
}

/**
 * When the admin changes the app-wide active chain, surface a pre-filled bridge from the
 * user's balance on the PREVIOUS active chain to the NEW active chain. Runs after unlock
 * (walletReady) because signing needs the user's decrypted MPC share (non-custodial).
 */
export function useAutoBridge(evmAddress: string | undefined, walletReady: boolean): {
  candidate: DepositAction | null
  changedAt: string | null
  clear: () => void
} {
  const { activeChain, previousActiveChain, activeChainChangedAt } = useAppConfig()
  const [candidate, setCandidate] = useState<DepositAction | null>(null)

  useEffect(() => {
    if (!walletReady || !evmAddress) return
    if (!previousActiveChain || !activeChainChangedAt) return
    if (previousActiveChain === activeChain) return
    if (isDismissed(activeChainChangedAt, previousActiveChain)) return

    let cancelled = false
    void fetchPortfolio(evmAddress, previousActiveChain)
      .then(data => {
        if (cancelled) return
        const best = bestBridgeable(data.portfolio, previousActiveChain)
        if (!best) return
        const now = new Date().toISOString()
        setCandidate({
          id: 0,
          evmAddress,
          sourceChain: previousActiveChain,
          destChain: activeChain,
          symbol: String(best.symbol ?? '').toUpperCase(),
          amount: String(best.balance ?? '0'),
          amountRaw: null,
          txId: null,
          actionType: 'bridge',
          status: 'ready',
          bridgeUrl: null,
          message: `Move your ${String(best.symbol ?? '').toUpperCase()} to the new default chain`,
          createdAt: now,
          updatedAt: now,
        })
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [walletReady, evmAddress, activeChain, previousActiveChain, activeChainChangedAt])

  return {
    candidate,
    changedAt: activeChainChangedAt,
    clear: () => setCandidate(null),
  }
}
