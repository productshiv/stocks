import type { Curve, TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { mintClientSigningToken } from './walletRehydrate.js'
import { completeExportPrepareJob, failExportPrepareJob } from './exportJobs.js'

export interface ExportWalletPrepared {
  curve: Curve
  walletId: string
  custodianBackupShare: string
  encryptedClientBackupShare: string | null
  address: string | null
}

export interface PrepareWalletExportResult {
  ejectableUntil: string | null
  sessionToken: string
  wallets: ExportWalletPrepared[]
}

function addressForCurve(
  namespaces: Record<string, { address?: string; curve?: Curve }> | undefined,
  curve: Curve,
): string | null {
  if (!namespaces) return null
  for (const value of Object.values(namespaces)) {
    if (value?.address && value.curve === curve) return value.address
  }
  if (curve === 'SECP256K1') {
    for (const value of Object.values(namespaces)) {
      if (value?.address) return value.address
    }
  }
  if (curve === 'ED25519') {
    return namespaces.Solana?.address ?? namespaces.solana?.address ?? null
  }
  return null
}

/** Enable eject and fetch custodian backup shares (never returns a full private key). */
export async function prepareWalletExport(
  sdk: TatumWalletsSdk,
  clientId: string,
): Promise<PrepareWalletExportResult> {
  const [details, sessionToken] = await Promise.all([
    sdk.custodian.getClient({ path: { clientId } }),
    mintClientSigningToken(sdk, clientId),
  ])

  const wallets = (details.wallets ?? []).filter(w => w.id && w.curve)
  if (wallets.length === 0) {
    throw new Error('No wallets found for this account')
  }

  const prepared = await Promise.all(wallets.map(async (wallet) => {
    const walletId = wallet.id!
    await sdk.custodian.enableEject({
      path: { clientId },
      body: { walletId },
    })
    const shares = await sdk.custodian.getEjectableBackupShares({
      path: { clientId, walletId },
    })
    if (!shares.custodianBackupShare) {
      throw new Error(`Custodian backup share is not available for ${wallet.curve}`)
    }
    return {
      curve: wallet.curve!,
      walletId,
      custodianBackupShare: shares.custodianBackupShare,
      encryptedClientBackupShare: shares.encryptedClientBackupShare ?? null,
      address: addressForCurve(details.metadata?.namespaces, wallet.curve!),
    }
  }))

  const ejectableUntil = wallets.find(w => w.ejectableUntil)?.ejectableUntil ?? null
  return { ejectableUntil, sessionToken, wallets: prepared }
}

export function runExportPrepareInBackground(opts: {
  jobId: string
  sdk: TatumWalletsSdk
  clientId: string
}): void {
  void (async () => {
    try {
      const result = await prepareWalletExport(opts.sdk, opts.clientId)
      completeExportPrepareJob(opts.jobId, result)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Export prepare failed'
      failExportPrepareJob(opts.jobId, message)
      console.warn(`[export] prepare job ${opts.jobId.slice(0, 8)} failed:`, message)
    }
  })()
}

export async function completeWalletExport(
  sdk: TatumWalletsSdk,
  clientId: string,
  walletIds: string[],
): Promise<void> {
  const token = await mintClientSigningToken(sdk, clientId)
  const client = sdk.initClient({ token })
  await Promise.all(walletIds.map(walletId =>
    client.completeEject({ path: { walletId } }),
  ))
}
