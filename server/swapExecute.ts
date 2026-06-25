import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'
import { type NormalizedSwapTx } from './swapNormalize.js'
import { withTimeout } from './timeout.js'
import { completeSwapJob, failSwapJob } from './swapJobs.js'

export async function runSwapSignInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  tx: NormalizedSwapTx
  walletAddress: string
  share: string
}): Promise<void> {
  const { jobId, sdk, record, walletChain, tx, walletAddress, share } = opts
  try {
    const t0 = Date.now()
    const signingToken = await resolveClientSigningToken(sdk, record)
    const client = sdk.initClient({ token: signingToken })
    const result = await withTimeout(120_000, 'Swap signing', () => client.sign({
      body: {
        method: 'eth_sendTransaction',
        params: [{
          from: walletAddress,
          to: tx.to,
          data: tx.data,
          value: tx.value,
          ...(tx.gasLimit ? { gas: tx.gasLimit } : {}),
        }],
        share,
        chainId: walletChain,
        to: walletAddress,
        sponsorGas: true,
      },
    }))

    const hash = typeof result.data === 'string' ? result.data : String(result.data ?? '')
    const transactionHash = hash.replace(/^"(.*)"$/, '$1')
    completeSwapJob(jobId, transactionHash)
    console.log(`[swap] job ${jobId.slice(0, 8)} ok ${transactionHash.slice(0, 12)}… in ${Date.now() - t0}ms`)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Swap execution failed'
    failSwapJob(jobId, message)
    console.warn(`[swap] job ${jobId.slice(0, 8)} failed:`, message)
  }
}
