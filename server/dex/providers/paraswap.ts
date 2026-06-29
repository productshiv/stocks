import { buildDexQuote, dexJsonFetch, evmChainId, resolveTradeTokens } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'

interface ParaSwapPriceRoute {
  srcAmount: string
  destAmount: string
  destUSD?: string
  srcUSD?: string
  [key: string]: unknown
}

interface ParaSwapPricesResponse {
  priceRoute?: ParaSwapPriceRoute
}

interface ParaSwapTxResponse {
  from?: string
  to?: string
  data?: string
  value?: string
  gas?: string
  destAmount?: string
}

async function fetchParaSwapQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  const chainId = evmChainId(req.chain)
  const tokens = resolveTradeTokens(req)
  if (!chainId || !tokens) return null

  const priceParams = new URLSearchParams({
    srcToken: tokens.sellToken,
    destToken: tokens.buyToken,
    amount: tokens.sellAmountRaw,
    srcDecimals: String(tokens.sellDecimals),
    destDecimals: String(tokens.buyDecimals),
    side: 'SELL',
    network: String(chainId),
    userAddress: req.walletAddress,
  })
  const priced = await dexJsonFetch<ParaSwapPricesResponse>(
    `https://apiv5.paraswap.io/prices?${priceParams}`,
  )
  const priceRoute = priced?.priceRoute
  if (!priceRoute?.destAmount) return null

  const txBody = await dexJsonFetch<ParaSwapTxResponse>(
    `https://apiv5.paraswap.io/transactions/${chainId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        srcToken: tokens.sellToken,
        destToken: tokens.buyToken,
        srcAmount: tokens.sellAmountRaw,
        destAmount: priceRoute.destAmount,
        priceRoute,
        userAddress: req.walletAddress,
        slippage: req.slippageBps ?? 50,
        partner: 'stonks',
      }),
    },
  )
  if (!txBody?.to || !txBody.data) return null

  return buildDexQuote({
    provider: 'paraswap',
    req,
    toAmount: txBody.destAmount ?? priceRoute.destAmount,
    toAmountUsd: priceRoute.destUSD ?? null,
    tool: 'ParaSwap',
    tx: {
      to: txBody.to,
      data: txBody.data,
      value: txBody.value ?? '0',
      gasLimit: txBody.gas,
      chainId,
    },
    approvalAddress: txBody.to,
    quote: { priceRoute, txBody },
  })
}

export const paraswapProvider: DexQuoteProvider = {
  id: 'paraswap',
  label: 'ParaSwap',
  chains: 'all-evm',
  fetchQuote: fetchParaSwapQuote,
}
