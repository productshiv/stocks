import { resolveTradeTokens } from '../shared.js'
import type { DexQuoteProvider, DexQuoteRequest, DexSwapQuote } from '../types.js'
import { fetchPcsXQuote } from '../../pancakeswapX.js'
import { lifiChainId } from '../../chains.js'

/** PancakeSwap X (Ethereum/Base) — same routing as pancakeswap.finance stocks swap. */
async function fetchPancakeSwapQuote(req: DexQuoteRequest): Promise<DexSwapQuote | null> {
  const chainId = lifiChainId(req.chain)
  if (!chainId || (chainId !== 1 && chainId !== 8453)) return null

  const pcsx = await fetchPcsXQuote(req)
  const tokens = resolveTradeTokens(req)
  if (!pcsx || !tokens) return null

  return {
    provider: 'pancakeswap',
    fromAmount: req.amount,
    toAmount: pcsx.toAmount,
    toAmountHuman: '',
    toAmountUsd: req.side === 'buy' ? req.amount : null,
    tool: pcsx.tool,
    expiresAt: null,
    executionModel: 'pcsx-dutch',
    mevProtected: true,
    transactionRequest: null,
    approvalAddress: null,
    sellToken: pcsx.sellToken,
    sellAmountRaw: pcsx.sellAmountRaw,
    quote: pcsx,
  }
}

export const pancakeSwapProvider: DexQuoteProvider = {
  id: 'pancakeswap',
  label: 'PancakeSwap',
  chains: ['ethereum-mainnet', 'base-mainnet'],
  fetchQuote: fetchPancakeSwapQuote,
}
