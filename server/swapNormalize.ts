export interface NormalizedSwapTx {
  to: string
  data: string
  value: string
  gasLimit?: string
  chainId?: number
}

/** Fresh swap route fields returned when re-quoting before sign. */
export interface SwapRouteUpdate {
  tx: NormalizedSwapTx
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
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

function toHexQuantity(value: string | number | bigint): string {
  if (typeof value === 'string' && value.startsWith('0x')) return value
  const bi = typeof value === 'bigint' ? value : BigInt(value || '0')
  return `0x${bi.toString(16)}`
}

/** Portal eth_sendTransaction — minimal fields per Tatum docs (to, data, value only). */
export function toPortalEthSignParams(tx: NormalizedSwapTx) {
  const data = tx.data.startsWith('0x') ? tx.data : `0x${tx.data}`
  return {
    to: tx.to,
    data,
    value: toHexQuantity(tx.value),
  }
}

export function publicSwapQuotePayload(quote: {
  provider: 'tatum' | 'lifi' | 'uniswap' | 'pancakeswap' | 'kyber' | 'sushiswap' | 'openocean' | 'paraswap' | 'zerox'
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: NormalizedSwapTx | null
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  tokenContract?: string
  tokenDecimals?: number
  venue?: 'xstock' | 'ondo'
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
    approvalAddress: quote.approvalAddress ?? null,
    sellToken: quote.sellToken ?? null,
    sellAmountRaw: quote.sellAmountRaw ?? null,
    tokenContract: quote.tokenContract ?? null,
    tokenDecimals: quote.tokenDecimals ?? null,
    venue: quote.venue ?? null,
  }
}

export function toRawAmount(human: string, decimals: number): string {
  const cleaned = human.replace(/,/g, '').trim()
  const [whole, frac = ''] = cleaned.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')).toString()
}

/** Tatum webhooks sometimes send human units (e.g. "2" USDC) instead of base units. */
export function normalizeAmountRaw(value: string, decimals: number): string {
  const trimmed = value.trim()
  if (!trimmed) return '0'
  try {
    const raw = trimmed.startsWith('0x') || trimmed.startsWith('0X')
      ? BigInt(trimmed)
      : BigInt(trimmed)
    const smallUnitThreshold = 10n ** BigInt(Math.max(0, decimals - 3))
    if (raw < smallUnitThreshold) {
      return toRawAmount(raw.toString(), decimals)
    }
    return raw.toString()
  } catch {
    return toRawAmount(trimmed, decimals)
  }
}

export function extractLifiSourceTransaction(
  quote: {
    transactionRequest?: {
      to?: string
      data?: string
      value?: string | number | bigint
      gasLimit?: string | number
      chainId?: number
    }
    includedSteps?: Array<{
      transactionRequest?: {
        to?: string
        data?: string
        value?: string | number | bigint
        gasLimit?: string | number
        chainId?: number
      }
    }>
  },
  sourceChainId: number,
): NormalizedSwapTx | null {
  const match = (
    tx: {
      to?: string
      data?: string
      value?: string | number | bigint
      gasLimit?: string | number
      chainId?: number
    } | null | undefined,
  ): NormalizedSwapTx | null => {
    const normalized = normalizeSwapTransaction(tx, sourceChainId)
    if (!normalized) return null
    if (normalized.chainId != null && normalized.chainId !== sourceChainId) return null
    return normalized
  }

  const direct = match(quote.transactionRequest)
  if (direct) return direct

  for (const step of quote.includedSteps ?? []) {
    const tx = match(step?.transactionRequest)
    if (tx) return tx
  }
  return null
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
    provider: 'tatum' | 'lifi' | 'uniswap' | 'pancakeswap' | 'kyber' | 'sushiswap' | 'openocean' | 'paraswap' | 'zerox'
    fromAmount: string
    toAmount: string
    toAmountUsd: string | null
    tool: string | null
    expiresAt: number | null
    executionModel: string | null
    mevProtected: boolean
    transactionRequest: NormalizedSwapTx | null
  },
  opts: { amount: string; side: 'buy' | 'sell'; sector?: string | null },
  buyDecimals: number,
) {
  const fromUsd = parseFloat(opts.amount)
  let toAmountUsd = quote.toAmountUsd ? parseFloat(quote.toAmountUsd) : null

  // Stable / non-xStock buys: Li.Fi USD metadata is usually fine; clamp wild outliers only.
  if (opts.side === 'buy' && opts.sector !== 'xStocks' && !Number.isNaN(fromUsd)) {
    if (toAmountUsd == null || toAmountUsd > fromUsd * 1.02 || toAmountUsd < fromUsd * 0.5) {
      toAmountUsd = fromUsd
    }
  }

  if (opts.side === 'buy' && opts.sector === 'xStocks' && quote.executionModel === 'pcsx-dutch') {
    if (!Number.isNaN(fromUsd) && fromUsd > 0) {
      toAmountUsd = fromUsd
    }
  }

  if (opts.side === 'sell' && opts.sector === 'xStocks' && toAmountUsd == null) {
    toAmountUsd = parseFloat(formatRawAmount(quote.toAmount, buyDecimals))
    if (Number.isNaN(toAmountUsd)) toAmountUsd = null
  }

  const toAmountHuman = formatRawAmount(quote.toAmount, buyDecimals)

  return {
    ...quote,
    fromAmount: opts.amount,
    toAmountHuman,
    toAmountUsd: toAmountUsd != null && !Number.isNaN(toAmountUsd) ? String(toAmountUsd) : null,
  }
}
