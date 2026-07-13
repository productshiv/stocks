import { buildDexQuote, dexJsonFetch, evmChainId, resolveTradeTokens } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'

const ZEROX_API_KEY = process.env.ZEROX_API_KEY ?? ''

interface ZeroXQuoteResponse {
  buyAmount?: string
  sellAmount?: string
  minBuyAmount?: string
  transaction?: {
    to?: string
    data?: string
    value?: string
    gas?: string
  }
  issues?: { allowance?: { spender?: string } }
  route?: { fills?: Array<{ source?: string }> }
}

async function fetchZeroXQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  if (!ZEROX_API_KEY) return null
  const chainId = evmChainId(req.chain)
  const tokens = resolveTradeTokens(req)
  if (!chainId || !tokens) return null

  // Quote net sell amount only — brokerage commission is collected as a follow-on
  // USDC transfer after the swap (no 0x swapFee / protocol affiliate fee stacking).
  const params = new URLSearchParams({
    chainId: String(chainId),
    sellToken: tokens.sellToken,
    buyToken: tokens.buyToken,
    sellAmount: tokens.sellAmountRaw,
    taker: req.walletAddress,
    slippagePercentage: String((req.slippageBps ?? 50) / 10_000),
  })
  const quote = await dexJsonFetch<ZeroXQuoteResponse>(
    `https://api.0x.org/swap/permit2/quote?${params}`,
    {
      headers: {
        '0x-version': 'v2',
        '0x-api-key': ZEROX_API_KEY,
      },
    },
  )
  const tx = quote?.transaction
  if (!tx?.to || !tx.data || !quote.buyAmount) return null

  const sources = quote.route?.fills?.map(f => f.source).filter(Boolean) ?? []
  const tool = sources.length ? sources.join(' + ') : '0x'

  return buildDexQuote({
    provider: 'zerox',
    req,
    toAmount: quote.buyAmount,
    tool,
    tx: {
      to: tx.to,
      data: tx.data,
      value: tx.value ?? '0',
      gasLimit: tx.gas,
      chainId,
    },
    approvalAddress: quote.issues?.allowance?.spender ?? tx.to,
    sellAmountRaw: quote.sellAmount ?? tokens.sellAmountRaw,
    quote,
  })
}

export const zeroxProvider: DexQuoteProvider = {
  id: 'zerox',
  label: '0x',
  chains: 'all-evm',
  fetchQuote: fetchZeroXQuote,
}
