import { type TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { resolveClientSigningToken, ensureWalletRecord } from './walletRehydrate.js'
import { type ClientRecord } from './walletStore.js'

export async function walletAaStatus(opts: {
  sdk: TatumWalletsSdk
  clientId: string
}): Promise<{ isAccountAbstracted: boolean; needsRecreate: boolean }> {
  const record = await ensureWalletRecord(opts.sdk, opts.clientId)
  if (!record) {
    return { isAccountAbstracted: false, needsRecreate: true }
  }
  return walletAaStatusForRecord(opts.sdk, record)
}

export async function walletAaStatusForRecord(
  sdk: TatumWalletsSdk,
  record: ClientRecord,
): Promise<{ isAccountAbstracted: boolean; needsRecreate: boolean }> {
  try {
    const signingToken = await resolveClientSigningToken(sdk, record)
    const client = sdk.initClient({ token: signingToken })
    const details = await client.getClientDetails()
    const isAccountAbstracted = Boolean(details.isAccountAbstracted)
    return { isAccountAbstracted, needsRecreate: !isAccountAbstracted }
  } catch {
    return { isAccountAbstracted: false, needsRecreate: true }
  }
}
