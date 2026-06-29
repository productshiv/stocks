import { buildDexQuote, dexJsonFetch, evmChainId, resolveTradeTokens, slippagePercent } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'

interface SushiSwapResponse {
  status?: string
  assumedAmountOut?: string
  amountIn?: string
  tx?: {
    to?: string
    data?: string
    value?: string
    gas?: string
  }
}

async function fetchSushiQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  const chainId = evmChainId(req.chain)
  const tokens = resolveTradeTokens(req)
  if (!chainId || !tokens) return null

  const params = new URLSearchParams({
    tokenIn: tokens.sellToken,
    tokenOut: tokens.buyToken,
    amount: tokens.sellAmountRaw,
    maxSlippage: String((req.slippageBps ?? 50) / 10_000),
    sender: req.walletAddress,
  })
  const body = await dexJsonFetch<SushiSwapResponse>(
    `https://api.sushi.com/swap/v7/${chainId}?${params}`,
  )
  if (!body?.tx?.to || !body.tx.data || !body.assumedAmountOut) return null
  if (body.status === 'NoWay') return null

  return buildDexQuote({
    provider: 'sushiswap',
    req,
    toAmount: body.assumedAmountOut,
    tool: 'SushiSwap',
    tx: {
      to: body.tx.to,
      data: body.tx.data,
      value: body.tx.value ?? '0',
      gasLimit: body.tx.gas,
      chainId,
    },
    approvalAddress: body.tx.to,
    sellAmountRaw: body.amountIn ?? tokens.sellAmountRaw,
    quote: body,
  })
}

export const sushiswapProvider: DexQuoteProvider = {
  id: 'sushiswap',
  label: 'SushiSwap',
  chains: 'all-evm',
  fetchQuote: fetchSushiQuote,
}
