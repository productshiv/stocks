export interface NormalizedSwapTx {
  to: string
  data: string
  value: string
  gasLimit?: string
  chainId?: number
}

/** Normalize Li.Fi / Tatum tx fields for MPC signing and JSON round-trips. */
export function normalizeSwapTransaction(
  tx: {
    to?: string
    data?: string
    value?: string | number | bigint
    gasLimit?: string | number
    gas?: string | number
    chainId?: string | number
  } | null | undefined,
  fallbackChainId?: number,
): NormalizedSwapTx | null {
  if (!tx?.to || !tx.data) return null

  let value = '0'
  if (tx.value != null && tx.value !== '') {
    const raw = typeof tx.value === 'bigint' ? tx.value.toString() : String(tx.value)
    value = raw.startsWith('0x') ? BigInt(raw).toString() : raw
  }

  const gasRaw = tx.gasLimit ?? tx.gas
  let gasLimit: string | undefined
  if (gasRaw != null && gasRaw !== '') {
    const g = String(gasRaw)
    gasLimit = g.startsWith('0x') ? BigInt(g).toString() : g
  }

  let chainId: number | undefined
  if (tx.chainId != null && tx.chainId !== '') {
    chainId = Number(tx.chainId)
    if (Number.isNaN(chainId)) chainId = fallbackChainId
  } else {
    chainId = fallbackChainId
  }

  return {
    to: tx.to,
    data: tx.data,
    value,
    gasLimit,
    chainId,
  }
}

export function publicSwapQuotePayload(quote: {
  provider: 'tatum' | 'lifi'
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: NormalizedSwapTx | null
}) {
  return {
    provider: quote.provider,
    fromAmount: quote.fromAmount,
    toAmount: quote.toAmount,
    toAmountHuman: quote.toAmountHuman,
    toAmountUsd: quote.toAmountUsd,
    tool: quote.tool,
    expiresAt: quote.expiresAt,
    executionModel: quote.executionModel,
    mevProtected: quote.mevProtected,
    transactionRequest: quote.transactionRequest,
  }
}

export function formatRawAmount(raw: string, decimals: number): string {
  try {
    const bi = BigInt(raw || '0')
    const base = 10n ** BigInt(decimals)
    const whole = bi / base
    const frac = bi % base
    if (frac === 0n) return whole.toString()
    const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '')
    return `${whole}.${fracStr}`
  } catch {
    return '0'
  }
}

export function enrichQuoteDisplay(
  quote: {
    provider: 'tatum' | 'lifi'
    fromAmount: string
    toAmount: string
    toAmountUsd: string | null
    tool: string | null
    expiresAt: number | null
    executionModel: string | null
    mevProtected: boolean
    transactionRequest: NormalizedSwapTx | null
  },
  opts: { amount: string; side: 'buy' | 'sell' },
  buyDecimals: number,
) {
  const toAmountHuman = formatRawAmount(quote.toAmount, buyDecimals)
  const fromUsd = parseFloat(opts.amount)
  let toAmountUsd = quote.toAmountUsd ? parseFloat(quote.toAmountUsd) : null

  if (opts.side === 'buy' && !Number.isNaN(fromUsd)) {
    // USDC in ≈ USD out; cap bogus aggregator USD (common on xStocks)
    if (toAmountUsd == null || toAmountUsd > fromUsd * 1.02 || toAmountUsd < fromUsd * 0.5) {
      toAmountUsd = fromUsd
    }
  }

  return {
    ...quote,
    fromAmount: opts.amount,
    toAmountHuman,
    toAmountUsd: toAmountUsd != null && !Number.isNaN(toAmountUsd) ? String(toAmountUsd) : null,
  }
}
