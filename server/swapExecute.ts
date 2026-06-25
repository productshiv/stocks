import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import { fetchSwapQuote } from './swap.js'

export { formatMpcSignError as formatPortalError } from './mpcSign.js'

export async function runSwapSignInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  tx: NormalizedSwapTx
  walletAddress: string
  share: string
  apiKey: string
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  quoteRefresh?: {
    side: 'buy' | 'sell'
    chain: string
    tokenContract: string
    amount: string
    walletAddress: string
  }
  tatumGet?: (path: string) => Promise<unknown>
}): Promise<void> {
  let tx = opts.tx
  let approvalAddress = opts.approvalAddress
  let sellToken = opts.sellToken
  let sellAmountRaw = opts.sellAmountRaw

  async function pullFreshRoute(): Promise<NormalizedSwapTx> {
    if (!opts.quoteRefresh || !opts.tatumGet) return tx
    const quote = await fetchSwapQuote(opts.tatumGet, opts.quoteRefresh)
    if (!quote?.transactionRequest) {
      throw new Error('No swap route right now — tap Buy again to refresh the quote.')
    }
    tx = quote.transactionRequest
    approvalAddress = quote.approvalAddress
    sellToken = quote.sellToken
    sellAmountRaw = quote.sellAmountRaw
    return tx
  }

  if (opts.quoteRefresh && opts.tatumGet) {
    await pullFreshRoute()
  }

  await runMpcSignJob({
    jobId: opts.jobId,
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    chain: opts.chain,
    tx,
    walletAddress: opts.walletAddress,
    share: opts.share,
    apiKey: opts.apiKey,
    approvalAddress,
    sellToken,
    sellAmountRaw,
    logPrefix: 'swap',
    beforeMainTx: opts.quoteRefresh && opts.tatumGet ? pullFreshRoute : undefined,
  })
}
