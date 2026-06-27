import { type TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken, ensureWalletRecord } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'

export async function walletAaStatus(opts: {
  sdk: TatumWalletsSdk
  clientId: string
}): Promise<{ isAccountAbstracted: boolean; needsRecreate: boolean }> {
  const record = await ensureWalletRecord(opts.sdk, opts.clientId)
  if (!record) {
    console.warn(`[wallet] AA check: no record for ${opts.clientId}`)
    return { isAccountAbstracted: true, needsRecreate: false }
  }
  return walletAaStatusForRecord(opts.sdk, record)
}

export async function walletAaStatusForRecord(
  sdk: TatumWalletsSdk,
  record: ClientRecord,
): Promise<{ isAccountAbstracted: boolean; needsRecreate: boolean; uncertain?: boolean }> {
  try {
    const signingToken = await resolveClientSigningToken(sdk, record)
    const client = sdk.initClient({ token: signingToken })
    const details = await client.getClientDetails()
    const isAccountAbstracted = Boolean(details.isAccountAbstracted)
    return { isAccountAbstracted, needsRecreate: !isAccountAbstracted }
  } catch (err) {
    console.warn(
      '[wallet] AA check failed — will not assume gasless:',
      err instanceof Error ? err.message : err,
    )
    return { isAccountAbstracted: false, needsRecreate: false, uncertain: true }
  }
}
