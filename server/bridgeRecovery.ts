import { checkLocalBridgeProgress, onChainBalanceHuman } from './depositReconcile.js'

/** Detect bridge success when receipt polling fails (common with AA user ops). */
export async function tryBridgeRecovery(opts: {
  apiKey: string
  walletAddress: string
  sourceChain: string
  symbol: string
  amount: string
}): Promise<'dest' | 'source' | null> {
  const expected = parseFloat(opts.amount)
  if (!Number.isFinite(expected) || expected <= 0) return null

  try {
    const dest = await checkLocalBridgeProgress({
      evmAddress: opts.walletAddress,
      apiKey: opts.apiKey,
      amount: opts.amount,
    })
    if (dest.complete) return 'dest'
  } catch {
    // ignore
  }

  try {
    const sourceBal = await onChainBalanceHuman({
      chain: opts.sourceChain,
      symbol: opts.symbol,
      walletAddress: opts.walletAddress,
      apiKey: opts.apiKey,
    })
    const dust = Math.max(0.01, expected * 0.15)
    if (sourceBal <= dust) return 'source'
  } catch {
    // ignore
  }

  return null
}

export function bridgeRecoveryMessage(kind: 'dest' | 'source'): string {
  if (kind === 'dest') {
    return 'USDC arrived on BNB Chain — bridge completed despite a slow confirmation.'
  }
  return 'Funds left Base — cross-chain delivery is in progress. Check portfolio for updates.'
}
