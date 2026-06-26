import type { Curve, TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { mintClientSigningToken } from './walletRehydrate.js'

const EJECT_BACKUP_METHODS = ['PASSWORD', 'GDRIVE', 'ICLOUD', 'PASSKEY'] as const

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
  const details = await sdk.custodian.getClient({ path: { clientId } })
  const wallets = details.wallets ?? []
  if (wallets.length === 0) {
    throw new Error('No wallets found for this account')
  }

  const prepared: ExportWalletPrepared[] = []
  let ejectableUntil: string | null = null

  const sessionToken = await mintClientSigningToken(sdk, clientId)
  const sessionClient = sdk.initClient({ token: sessionToken })

  for (const wallet of wallets) {
    if (!wallet.id || !wallet.curve) continue

    await sdk.custodian.enableEject({
      path: { clientId },
      body: { walletId: wallet.id },
    })

    const shares = await sdk.custodian.getEjectableBackupShares({
      path: { clientId, walletId: wallet.id },
    })

    if (!shares.custodianBackupShare) {
      throw new Error(`Custodian backup share is not available for ${wallet.curve}`)
    }

    let encryptedClientBackupShare = shares.encryptedClientBackupShare ?? null
    if (!encryptedClientBackupShare) {
      for (const method of EJECT_BACKUP_METHODS) {
        try {
          const clientShares = await sessionClient.getEjectableBackupShares({
            path: { walletId: wallet.id },
            query: { backupMethod: method },
          })
          const enc = clientShares.data?.encryptedClientBackupShare
          if (enc) {
            encryptedClientBackupShare = enc
            break
          }
        } catch {
          // Try next backup method
        }
      }
    }

    if (wallet.ejectableUntil) ejectableUntil = wallet.ejectableUntil

    prepared.push({
      curve: wallet.curve,
      walletId: wallet.id,
      custodianBackupShare: shares.custodianBackupShare,
      encryptedClientBackupShare,
      address: addressForCurve(details.metadata?.namespaces, wallet.curve),
    })
  }

  if (prepared.length === 0) {
    throw new Error('No exportable wallets found')
  }

  return { ejectableUntil, sessionToken, wallets: prepared }
}

export async function completeWalletExport(
  sdk: TatumWalletsSdk,
  clientId: string,
  walletIds: string[],
): Promise<void> {
  const token = await mintClientSigningToken(sdk, clientId)
  const client = sdk.initClient({ token })
  for (const walletId of walletIds) {
    await client.completeEject({ path: { walletId } })
  }
}
