import type { Curve, TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { WalletsApiError, extractErrorDetail } from '@tatumio/wallet-sdk'
import { mintClientSigningToken } from './walletRehydrate.js'
import { completeExportPrepareJob, failExportPrepareJob } from './exportJobs.js'

export function formatWalletSdkError(err: unknown, context: string): string {
  if (err instanceof WalletsApiError) {
    const detail = extractErrorDetail(err.body)
    const base = detail && !err.message.includes(detail) ? `${err.message}: ${detail}` : err.message
    return `${context}: ${base}`
  }
  if (err instanceof Error) return `${context}: ${err.message}`
  return `${context}: Export failed`
}

async function enableEjectSafe(
  sdk: TatumWalletsSdk,
  clientId: string,
  walletId: string,
): Promise<void> {
  try {
    await sdk.custodian.enableEject({
      path: { clientId },
      body: { walletId },
    })
  } catch (err) {
    console.warn(`[export] enableEject ${walletId.slice(0, 8)}…:`, formatWalletSdkError(err, 'enableEject'))
  }
}

async function fetchEjectableShares(
  sdk: TatumWalletsSdk,
  clientId: string,
  walletId: string,
  curve: Curve,
): Promise<{ custodianBackupShare: string; encryptedClientBackupShare: string | null }> {
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const shares = await sdk.custodian.getEjectableBackupShares({
        path: { clientId, walletId },
      })
      if (!shares.custodianBackupShare) {
        throw new Error(`Custodian backup share is not available for ${curve}`)
      }
      return {
        custodianBackupShare: shares.custodianBackupShare,
        encryptedClientBackupShare: shares.encryptedClientBackupShare ?? null,
      }
    } catch (err) {
      lastErr = err
      if (attempt === 0) await new Promise(r => setTimeout(r, 1_500))
    }
  }
  throw lastErr
}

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

  const prepared: ExportWalletPrepared[] = []
  let ejectableUntil: string | null = null

  for (const wallet of wallets) {
    const walletId = wallet.id!
    try {
      await enableEjectSafe(sdk, clientId, walletId)
      const shares = await fetchEjectableShares(sdk, clientId, walletId, wallet.curve!)
      if (wallet.ejectableUntil) ejectableUntil = wallet.ejectableUntil
      prepared.push({
        curve: wallet.curve!,
        walletId,
        custodianBackupShare: shares.custodianBackupShare,
        encryptedClientBackupShare: shares.encryptedClientBackupShare,
        address: addressForCurve(details.metadata?.namespaces, wallet.curve!),
      })
    } catch (err) {
      const message = formatWalletSdkError(err, `${wallet.curve} export`)
      if (wallet.curve === 'SECP256K1') throw err
      console.warn(`[export] skipping ${wallet.curve} wallet:`, message)
    }
  }

  if (prepared.length === 0) {
    throw new Error('No exportable wallets found — backup shares may be missing for this legacy wallet')
  }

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
      const message = formatWalletSdkError(err, 'Export prepare failed')
      failExportPrepareJob(opts.jobId, message)
      console.warn(`[export] prepare job ${opts.jobId.slice(0, 8)} failed:`, message)
    }
  })()
}

export async function mintExportSessionToken(
  sdk: TatumWalletsSdk,
  clientId: string,
): Promise<string> {
  return mintClientSigningToken(sdk, clientId)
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
