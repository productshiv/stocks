import type { NormalizedSwapTx } from '../swapNormalize.js'

/** Top DEX integrations + legacy fallbacks. */
export type DexProviderId =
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
  /** Net swap amount for most providers; 0x uses buyCommission.grossAmount when set. */
  amount: string
  walletAddress: string
  slippageBps?: number
  /** When set, 0x quotes with gross USDC + embedded swapFee (atomic commission in one tx). */
  buyCommission?: { wallet: string; bps: number; grossAmount: string } | null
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
  /** True when commission is collected inside this swap tx (0x swapFee params). */
  commissionEmbedded?: boolean
}

export interface DexQuoteProvider {
  id: DexProviderId
  label: string
  chains: string[] | 'all-evm'
  fetchQuote: (req: DexQuoteRequest) => Promise<DexSwapQuote | null>
}
