import type { Curve, TatumWalletsSdk, WalletsClient, ClientDetails } from '@tatumio/wallet-sdk'
import { mintClientSigningToken } from './walletRehydrate.js'

export interface EncryptedBackupPayload {
  iv: string
  salt: string
  data: string
}

function cipherForCurve(
  curve: Curve,
  encrypted: { secp256k1?: EncryptedBackupPayload; ed25519?: EncryptedBackupPayload },
): string | null {
  const payload = curve === 'SECP256K1' ? encrypted.secp256k1 : encrypted.ed25519
  if (!payload?.iv || !payload?.salt || !payload?.data) return null
  return JSON.stringify(payload)
}

/** Store password-encrypted backup shares on Portal for future key eject. */
export async function registerPortalBackupShares(
  client: WalletsClient,
  details: ClientDetails,
  encrypted: { secp256k1?: EncryptedBackupPayload; ed25519?: EncryptedBackupPayload },
): Promise<void> {
  const backupPairIds: string[] = []

  for (const wallet of details.wallets ?? []) {
    if (!wallet.curve || !wallet.id) continue
    const cipher = cipherForCurve(wallet.curve, encrypted)
    if (!cipher) continue

    const pair = (wallet.backupSharePairs ?? []).find(p => p.id)
    if (!pair?.id) {
      console.warn(`[wallet] No backup share pair for ${wallet.curve} wallet ${wallet.id}`)
      continue
    }

    await client.storeEncryptedBackupShare({
      path: { backupSharePairId: pair.id },
      body: { clientCipherText: cipher },
    })
    backupPairIds.push(pair.id)
  }

  if (backupPairIds.length > 0) {
    await client.updateBackupSharePairs({
      body: {
        backupSharePairIds: backupPairIds,
        status: 'STORED_CLIENT_BACKUP_SHARE',
      },
    })
  }
}

/** Store encrypted backup ciphertext on Portal and mark pairs stored (required before eject). */
export async function registerPortalBackupFromCurveShares(
  client: WalletsClient,
  backup: { SECP256K1: { share: string; id: string }; ED25519: { share: string; id: string } },
  encrypted: { secp256k1: EncryptedBackupPayload; ed25519: EncryptedBackupPayload },
): Promise<void> {
  const pairs: Array<{ curve: Curve; id: string; cipher: string }> = [
    { curve: 'SECP256K1', id: backup.SECP256K1.id, cipher: JSON.stringify(encrypted.secp256k1) },
    { curve: 'ED25519', id: backup.ED25519.id, cipher: JSON.stringify(encrypted.ed25519) },
  ]

  for (const pair of pairs) {
    if (!pair.id) throw new Error(`Backup share pair id missing for ${pair.curve}`)
    await client.storeEncryptedBackupShare({
      path: { backupSharePairId: pair.id },
      body: { clientCipherText: pair.cipher },
    })
  }

  await client.updateBackupSharePairs({
    body: {
      backupSharePairIds: pairs.map(p => p.id),
      status: 'STORED_CLIENT_BACKUP_SHARE',
    },
  })
}

export async function markSigningSharesStoredClient(
  client: WalletsClient,
  details: ClientDetails,
): Promise<void> {
  const pairIds = (details.wallets ?? []).flatMap(w =>
    (w.signingSharePairs ?? []).flatMap(p => (p.id ? [p.id] : [])),
  )
  if (pairIds.length === 0) return
  await client.updateSigningSharePairs({
    body: { signingSharePairIds: pairIds, status: 'STORED_CLIENT' },
  })
}

export async function createWalletBackupShares(
  client: WalletsClient,
  generateResponse: string,
): Promise<{ secp256k1: string; ed25519: string }> {
  const backup = await client.backupWallet({
    body: { generateResponse },
  })
  const secp256k1 = backup.SECP256K1?.share
  const ed25519 = backup.ED25519?.share
  if (!secp256k1 || !ed25519) {
    throw new Error('Wallet backup did not return both curve shares')
  }
  return { secp256k1, ed25519 }
}

/** Rebuild generate response from stored signing shares (legacy wallets). */
export function signingSharesToGenerateResponse(
  details: ClientDetails,
  signing: { secp256k1: string; ed25519: string },
): string {
  const secpWallet = details.wallets?.find(w => w.curve === 'SECP256K1')
  const edWallet = details.wallets?.find(w => w.curve === 'ED25519')
  return JSON.stringify({
    SECP256K1: {
      share: signing.secp256k1,
      id: secpWallet?.signingSharePairs?.[0]?.id ?? secpWallet?.id ?? '',
    },
    ED25519: {
      share: signing.ed25519,
      id: edWallet?.signingSharePairs?.[0]?.id ?? edWallet?.id ?? '',
    },
  })
}

/** Create backup shares from signing shares and register encrypted ciphertext on Portal. */
export async function retrofitAndRegisterBackupShares(
  sdk: TatumWalletsSdk,
  clientId: string,
  signing: { secp256k1: string; ed25519: string },
  encrypted: { secp256k1: EncryptedBackupPayload; ed25519: EncryptedBackupPayload },
): Promise<{ secp256k1: string; ed25519: string }> {
  const token = await mintClientSigningToken(sdk, clientId)
  const client = sdk.initClient({ token })
  const details = await client.getClientDetails()
  const generateResponse = signingSharesToGenerateResponse(details, signing)
  const backup = await client.backupWallet({ body: { generateResponse } })
  const secp256k1 = backup.SECP256K1?.share
  const ed25519 = backup.ED25519?.share
  const secpId = backup.SECP256K1?.id
  const edId = backup.ED25519?.id
  if (!secp256k1 || !ed25519 || !secpId || !edId) {
    throw new Error('Wallet backup did not return both curve shares and pair IDs')
  }

  await registerPortalBackupFromCurveShares(
    client,
    { SECP256K1: { share: secp256k1, id: secpId }, ED25519: { share: ed25519, id: edId } },
    encrypted,
  )

  return { secp256k1, ed25519 }
}

/** Register password-encrypted backup shares on Portal (after backupWallet). */
export async function registerPortalBackupForClient(
  sdk: TatumWalletsSdk,
  clientId: string,
  encrypted: { secp256k1?: EncryptedBackupPayload; ed25519?: EncryptedBackupPayload },
): Promise<void> {
  const token = await mintClientSigningToken(sdk, clientId)
  const client = sdk.initClient({ token })
  const details = await client.getClientDetails()
  await registerPortalBackupShares(client, details, encrypted)
}

/** Create backup shares from signing shares for wallets provisioned before backup was saved. */
export async function retrofitBackupFromSigningShares(
  sdk: TatumWalletsSdk,
  clientId: string,
  signing: { secp256k1: string; ed25519: string },
): Promise<{ secp256k1: string; ed25519: string }> {
  const token = await mintClientSigningToken(sdk, clientId)
  const client = sdk.initClient({ token })
  const details = await client.getClientDetails()
  const generateResponse = signingSharesToGenerateResponse(details, signing)
  return createWalletBackupShares(client, generateResponse)
}
