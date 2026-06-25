import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import { markDepositActionCompleted, markDepositActionFailed } from './depositActions.js'

export async function runBridgeSignInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  sourceChain: string
  tx: NormalizedSwapTx
  walletAddress: string
  share: string
  apiKey: string
  approvalAddress?: string | null
  sellToken?: string | null
  sellAmountRaw?: string | null
  actionId?: number | null
}): Promise<void> {
  await runMpcSignJob({
    jobId: opts.jobId,
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    chain: opts.sourceChain,
    tx: opts.tx,
    walletAddress: opts.walletAddress,
    share: opts.share,
    apiKey: opts.apiKey,
    approvalAddress: opts.approvalAddress,
    sellToken: opts.sellToken,
    sellAmountRaw: opts.sellAmountRaw,
    logPrefix: 'bridge',
    onSuccess: async () => {
      if (opts.actionId != null) {
        await markDepositActionCompleted(opts.actionId)
      }
    },
    onFailure: async () => {
      if (opts.actionId != null) {
        await markDepositActionFailed(opts.actionId)
      }
    },
  })
}
