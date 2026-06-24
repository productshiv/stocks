import { TARGET_TRADE_CHAIN, USDC_BY_CHAIN } from './chains.js'

/** Map internal chain ids to Tatum DeFi API slugs. */
const TATUM_CHAIN: Record<string, string> = {
  'base-mainnet': 'base-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'arb-one-mainnet': 'arbitrum-one-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
}

export interface SwapQuoteResult {
  fromAmount: string
  toAmount: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: {
    to: string
    data: string
    value: string
    gasLimit?: string
    chainId?: number
  } | null
  quote: unknown
}

interface TatumSwapRate {
  protocol: string
  kind: string
  executionModel: string
  sellAmount: string
  buyAmount: string
  limitAmount: string
  fee: string
  expiresAt: number
  mevProtected: boolean
  payload?: {
    protocolData?: Record<string, unknown>
  }
}

function toRawAmount(human: string, decimals: number): string {
  const [whole, frac = ''] = human.split('.')
  const padded = (frac + '0'.repeat(decimals)).slice(0, decimals)
  return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(padded || '0')).toString()
}

function extractTransaction(protocolData: Record<string, unknown> | undefined): SwapQuoteResult['transactionRequest'] {
  if (!protocolData) return null

  const to = protocolData.to ?? protocolData.target ?? protocolData.router
  const data = protocolData.data ?? protocolData.calldata ?? protocolData.callData
  if (!to || !data) return null

  return {
    to: String(to),
    data: String(data),
    value: String(protocolData.value ?? '0'),
    gasLimit: protocolData.gas != null ? String(protocolData.gas) : undefined,
  }
}

export async function fetchSwapQuote(
  tatumGet: (path: string) => Promise<unknown>,
  opts: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    tokenDecimals?: number
    amount: string
    walletAddress: string
  },
): Promise<SwapQuoteResult | null> {
  const chain = TATUM_CHAIN[opts.chain] ?? TATUM_CHAIN[TARGET_TRADE_CHAIN]
  const usdc = USDC_BY_CHAIN[opts.chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  const tokenDecimals = opts.tokenDecimals ?? 18

  const isBuy = opts.side === 'buy'
  const sellToken = isBuy ? usdc : opts.tokenContract
  const buyToken = isBuy ? opts.tokenContract : usdc
  const sellDecimals = isBuy ? 6 : tokenDecimals
  const amount = toRawAmount(opts.amount, sellDecimals)

  const params = new URLSearchParams({
    sellToken,
    buyToken,
    amount,
    fromAddress: opts.walletAddress,
    chain,
    kind: 'sell',
    slippageBps: '300',
  })

  try {
    const quotes = await tatumGet(`/v4/data/defi/swaps/quotes?${params}`) as TatumSwapRate[]
    if (!Array.isArray(quotes) || quotes.length === 0) return null

    const executable = quotes.find(
      q => q.executionModel === 'instant' && extractTransaction(q.payload?.protocolData),
    ) ?? quotes.find(q => extractTransaction(q.payload?.protocolData))

    const best = quotes[0]
    const tx = extractTransaction(executable?.payload?.protocolData ?? best.payload?.protocolData)

    return {
      fromAmount: opts.amount,
      toAmount: best.buyAmount,
      toAmountUsd: null,
      tool: best.protocol,
      expiresAt: best.expiresAt,
      executionModel: best.executionModel,
      mevProtected: best.mevProtected,
      transactionRequest: tx,
      quote: { best, quotes, executable },
    }
  } catch {
    return null
  }
}
