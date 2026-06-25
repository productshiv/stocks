import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx } from './swapNormalize.js'
import { runMpcSignJob } from './mpcSign.js'
import { markDepositActionBridging, markDepositActionCompleted, getDepositAction } from './depositActions.js'
import { tryBridgeRecovery } from './bridgeRecovery.js'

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
  let bridgeAmount: string | undefined
  let bridgeSymbol: string | undefined
  if (opts.actionId != null) {
    const action = await getDepositAction(opts.actionId, opts.walletAddress)
    bridgeAmount = action?.amount
    bridgeSymbol = action?.symbol
  }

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
    receiptTimeoutMs: 180_000,
    releaseJobOnSubmit: true,
    bridgeAmount,
    bridgeSymbol,
    onSuccess: async (transactionHash) => {
      if (opts.actionId == null) return
      if (transactionHash !== '0x') {
        await markDepositActionBridging(opts.actionId, transactionHash)
        return
      }
      const amount = bridgeAmount ?? '0'
      const symbol = bridgeSymbol ?? 'USDC'
      const recovered = await tryBridgeRecovery({
        apiKey: opts.apiKey,
        walletAddress: opts.walletAddress,
        sourceChain: opts.sourceChain,
        symbol,
        amount,
      }).catch(() => null)
      if (recovered === 'dest') {
        await markDepositActionCompleted(opts.actionId)
      } else if (recovered === 'source') {
        await markDepositActionBridging(opts.actionId, null)
      }
    },
  })
}
