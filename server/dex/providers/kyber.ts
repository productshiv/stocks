import { buildDexQuote, dexJsonFetch, kyberChainSlug, resolveTradeTokens, slippagePercent } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'

interface KyberRouteResponse {
  data?: {
    routeSummary?: {
      tokenIn: string
      tokenOut: string
      amountIn: string
      amountOut: string
      amountInUsd?: string
      amountOutUsd?: string
      gas?: string
    }
  }
}

interface KyberBuildResponse {
  data?: {
    amountOut: string
    amountOutUsd?: string
    data: string
    routerAddress: string
    transactionValue?: string
  }
}

async function fetchKyberQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  const slug = kyberChainSlug(req.chain)
  const tokens = resolveTradeTokens(req)
  if (!slug || !tokens) return null

  const params = new URLSearchParams({
    tokenIn: tokens.sellToken,
    tokenOut: tokens.buyToken,
    amountIn: tokens.sellAmountRaw,
  })
  const route = await dexJsonFetch<KyberRouteResponse>(
    `https://aggregator-api.kyberswap.com/${slug}/api/v1/routes?${params}`,
  )
  const summary = route?.data?.routeSummary
  if (!summary?.amountOut) return null

  const built = await dexJsonFetch<KyberBuildResponse>(
    `https://aggregator-api.kyberswap.com/${slug}/api/v1/route/build`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routeSummary: summary,
        sender: req.walletAddress,
        recipient: req.walletAddress,
        slippageTolerance: Math.round(slippagePercent(req) * 100),
      }),
    },
  )
  const data = built?.data
  if (!data?.data || !data.routerAddress) return null

  return buildDexQuote({
    provider: 'kyber',
    req,
    toAmount: data.amountOut,
    toAmountUsd: data.amountOutUsd ?? summary.amountOutUsd ?? null,
    tool: 'KyberSwap',
    tx: {
      to: data.routerAddress,
      data: data.data,
      value: data.transactionValue ?? '0',
      chainId: undefined,
    },
    approvalAddress: data.routerAddress,
    quote: { route, built },
  })
}

export const kyberProvider: DexQuoteProvider = {
  id: 'kyber',
  label: 'KyberSwap',
  chains: 'all-evm',
  fetchQuote: fetchKyberQuote,
}
