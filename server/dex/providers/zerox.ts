import { buildDexQuote, dexJsonFetch, evmChainId, resolveTradeTokens } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'
import { toRawAmount } from '../../swapNormalize.js'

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

  // When commission is configured, quote the GROSS USDC amount and embed the fee in the
  // same swap tx via 0x swapFee params — atomic bundled commission (no follow-on transfer).
  const embedFee = tokens.isBuy && req.buyCommission && req.buyCommission.bps > 0
  const sellAmountHuman = embedFee ? req.buyCommission!.grossAmount : req.amount
  const sellAmountRaw = toRawAmount(sellAmountHuman, tokens.sellDecimals)

  const params = new URLSearchParams({
    chainId: String(chainId),
    sellToken: tokens.sellToken,
    buyToken: tokens.buyToken,
    sellAmount: sellAmountRaw,
    taker: req.walletAddress,
    slippagePercentage: String((req.slippageBps ?? 50) / 10_000),
  })
  if (embedFee) {
    params.set('swapFeeRecipient', req.buyCommission!.wallet)
    params.set('swapFeeBps', String(req.buyCommission!.bps))
    params.set('swapFeeToken', tokens.usdc)
  }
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
    sellAmountRaw: quote.sellAmount ?? sellAmountRaw,
    quote,
    commissionEmbedded: embedFee || undefined,
  })
}

export const zeroxProvider: DexQuoteProvider = {
  id: 'zerox',
  label: '0x',
  chains: 'all-evm',
  fetchQuote: fetchZeroXQuote,
}
