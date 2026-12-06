import type { NormalizedSwapTx } from '../swapNormalize.js'

/** Top DEX integrations + legacy fallbacks. */
export type DexProviderId =
  | 'uniswap'
  | 'pancakeswap'
  | 'kyber'
  | 'sushiswap'
  | 'openocean'
  | 'paraswap'
  | 'zerox'
  | 'tatum'
  | 'lifi'

export interface DexQuoteRequest {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  tokenDecimals?: number
  amount: string
  walletAddress: string
  slippageBps?: number
}

export interface DexSwapQuote {
  provider: DexProviderId
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: NormalizedSwapTx | null
  approvalAddress: string | null
  sellToken: string | null
  sellAmountRaw: string | null
  quote: unknown
}

export interface DexQuoteProvider {
  id: DexProviderId
  label: string
  chains: string[] | 'all-evm'
  fetchQuote: (req: DexQuoteRequest) => Promise<DexSwapQuote | null>
}
