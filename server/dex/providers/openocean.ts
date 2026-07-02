import { buildDexQuote, dexJsonFetch, openOceanChainSlug, resolveTradeTokens, slippagePercent } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'

interface OpenOceanSwapData {
  inAmount?: string
  outAmount?: string
  estimatedGas?: number
  to?: string
  data?: string
  value?: string
  dexes?: string[]
}

interface OpenOceanSwapResponse {
  code?: number
  data?: OpenOceanSwapData
}

async function fetchOpenOceanDexQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  const slug = openOceanChainSlug(req.chain)
  const tokens = resolveTradeTokens(req)
  if (!slug || !tokens) return null

  // OpenOcean v4 deprecated the human-unit `amount`/`gasPrice` params in favor of
  // `amountDecimals`/`gasPriceDecimals`, which take full-precision (raw) values.
  // Passing raw wei to the old `amount` param made it interpret the value as whole
  // tokens, producing wildly inflated quotes (esp. on sells). Use the *Decimals params.
  const params = new URLSearchParams({
    inTokenAddress: tokens.sellToken,
    outTokenAddress: tokens.buyToken,
    amountDecimals: tokens.sellAmountRaw,
    gasPriceDecimals: '5000000000',
    slippage: String(slippagePercent(req)),
    account: req.walletAddress,
  })
  const body = await dexJsonFetch<OpenOceanSwapResponse>(
    `https://open-api.openocean.finance/v4/${slug}/swap?${params}`,
    undefined,
    12_000,
  )
  if (body?.code !== 200 || !body.data?.to || !body.data.data || !body.data.outAmount) return null

  const tool = body.data.dexes?.length ? body.data.dexes.join(' + ') : 'OpenOcean'

  return buildDexQuote({
    provider: 'openocean',
    req,
    toAmount: body.data.outAmount,
    tool,
    tx: {
      to: body.data.to,
      data: body.data.data,
      value: body.data.value ?? '0',
      gasLimit: body.data.estimatedGas != null ? String(body.data.estimatedGas) : undefined,
    },
    approvalAddress: body.data.to,
    sellAmountRaw: body.data.inAmount ?? tokens.sellAmountRaw,
    quote: body.data,
  })
}

export const openOceanProvider: DexQuoteProvider = {
  id: 'openocean',
  label: 'OpenOcean',
  chains: 'all-evm',
  fetchQuote: fetchOpenOceanDexQuote,
}
