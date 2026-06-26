export interface BridgeProgress {
  sourceChain: string
  destChain?: string
  symbol: string
  amount: string
  sourceTxHash: string | null
  startedAt: string
}

const KEY = 'tatum_bridge_progress'

export function saveBridgeProgress(progress: BridgeProgress): void {
  localStorage.setItem(KEY, JSON.stringify(progress))
}

export function loadBridgeProgress(): BridgeProgress | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    return JSON.parse(raw) as BridgeProgress
  } catch {
    return null
  }
}

export function clearBridgeProgress(): void {
  localStorage.removeItem(KEY)
}
