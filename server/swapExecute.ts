import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'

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
}): Promise<void> {
  await runMpcSignJob({ ...opts, logPrefix: 'swap' })
}
