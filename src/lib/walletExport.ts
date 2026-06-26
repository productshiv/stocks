import {
  TatumWalletsSdk,
  reconstructPrivateKey,
  type ClientDetails,
} from '@tatumio/wallet-sdk'
import { decrypt, encrypt, type EncryptedPayload } from './crypto'
import { readJsonResponse } from './api'
import type { WalletBackupRef } from '../contexts/AuthContext'

const BACKUP_KEY = 'tatum_wallet_backup'

export interface ExportPrepareResponse {
  ejectableUntil: string | null
  sessionToken: string
  wallets: Array<{
    curve: 'SECP256K1' | 'ED25519'
    walletId: string
    custodianBackupShare: string
    encryptedClientBackupShare: string | null
    address: string | null
  }>
}

export interface ExportedKeys {
  evmPrivateKey: string | null
  solanaPrivateKey: string | null
  evmAddress: string | null
  solanaAddress: string | null
  retrofittedBackup: boolean
}

async function decryptStoredShare(
  enc: EncryptedPayload | undefined,
  password: string,
): Promise<string | null> {
  if (!enc) return null
  return decrypt(enc, password)
}

async function decryptPortalBackupShare(
  ciphertext: string | null,
  password: string,
): Promise<string | null> {
  if (!ciphertext) return null
  try {
    const parsed = JSON.parse(ciphertext) as EncryptedPayload
    if (parsed?.iv && parsed?.salt && parsed?.data) {
      return decrypt(parsed, password)
    }
  } catch {
    // Portal may return plaintext share JSON
  }
  return ciphertext
}

function signingSharesToGenerateResponse(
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

/** Derive backup shares from signing shares in-browser (avoids posting large MPC payloads to our API). */
async function retrofitBackupSharesClient(opts: {
  sessionToken: string
  secp256k1Share: string
  ed25519Share: string
}): Promise<{ secp256k1: string; ed25519: string }> {
  const sdk = new TatumWalletsSdk()
  const client = sdk.initClient({ token: opts.sessionToken })
  const details = await client.getClientDetails()
  const generateResponse = signingSharesToGenerateResponse(details, {
    secp256k1: opts.secp256k1Share,
    ed25519: opts.ed25519Share,
  })
  const backup = await client.backupWallet({ body: { generateResponse } })
  const secp256k1 = backup.SECP256K1?.share
  const ed25519 = backup.ED25519?.share
  if (!secp256k1 || !ed25519) {
    throw new Error('Could not create backup shares from your signing key — try again or contact support')
  }
  return { secp256k1, ed25519 }
}

async function resolveBackupShares(opts: {
  password: string
  walletBackup: WalletBackupRef
  prepare: ExportPrepareResponse
}): Promise<{ secp256k1: string; ed25519: string; retrofitted: boolean }> {
  let secp256k1 = await decryptStoredShare(opts.walletBackup.encryptedBackupShares?.secp256k1, opts.password)
  let ed25519 = await decryptStoredShare(opts.walletBackup.encryptedBackupShares?.ed25519, opts.password)

  if (!secp256k1 || !ed25519) {
    for (const wallet of opts.prepare.wallets) {
      const fromPortal = await decryptPortalBackupShare(wallet.encryptedClientBackupShare, opts.password)
      if (!fromPortal) continue
      if (wallet.curve === 'SECP256K1' && !secp256k1) secp256k1 = fromPortal
      if (wallet.curve === 'ED25519' && !ed25519) ed25519 = fromPortal
    }
  }

  if (secp256k1 && ed25519) {
    return { secp256k1, ed25519, retrofitted: false }
  }

  const secpSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.secp256k1, opts.password)
  const edSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.ed25519, opts.password)
  if (!secpSigning || !edSigning) {
    throw new Error('Could not decrypt your wallet shares — check your password')
  }

  const retro = await retrofitBackupSharesClient({
    sessionToken: opts.prepare.sessionToken,
    secp256k1Share: secpSigning,
    ed25519Share: edSigning,
  })
  return { ...retro, retrofitted: true }
}

/** Persist retrofit backup shares so a repeat export does not need another MPC round. */
export async function persistRetrofitBackupShares(opts: {
  walletBackup: WalletBackupRef
  password: string
  secp256k1BackupShare: string
  ed25519BackupShare: string
}): Promise<WalletBackupRef> {
  const [encSecp, encEd] = await Promise.all([
    encrypt(opts.secp256k1BackupShare, opts.password),
    encrypt(opts.ed25519BackupShare, opts.password),
  ])
  const updated: WalletBackupRef = {
    ...opts.walletBackup,
    encryptedBackupShares: {
      secp256k1: encSecp,
      ed25519: encEd,
    },
  }
  localStorage.setItem(BACKUP_KEY, JSON.stringify(updated))
  return updated
}

export async function exportWalletPrivateKeys(opts: {
  password: string
  walletBackup: WalletBackupRef
  onProgress?: (message: string) => void
}): Promise<ExportedKeys & { backupShares?: { secp256k1: string; ed25519: string } }> {
  const prepare = await prepareWalletExport(opts.walletBackup.clientId, opts.onProgress)
  opts.onProgress?.('Reconstructing private keys…')
  const backup = await resolveBackupShares({
    password: opts.password,
    walletBackup: opts.walletBackup,
    prepare,
  })

  let evmPrivateKey: string | null = null
  let solanaPrivateKey: string | null = null
  let evmAddress: string | null = null
  let solanaAddress: string | null = null

  for (const wallet of prepare.wallets) {
    const clientShare = wallet.curve === 'SECP256K1' ? backup.secp256k1 : backup.ed25519
    const privateKey = await reconstructPrivateKey({
      curve: wallet.curve,
      clientShare,
      custodianShare: wallet.custodianBackupShare,
    })
    if (wallet.curve === 'SECP256K1') {
      evmPrivateKey = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`
      evmAddress = wallet.address
    } else {
      solanaPrivateKey = privateKey
      solanaAddress = wallet.address
    }
  }

  await completeWalletExport(
    opts.walletBackup.clientId,
    prepare.wallets.map(w => w.walletId),
  )

  return {
    evmPrivateKey,
    solanaPrivateKey,
    evmAddress,
    solanaAddress,
    retrofittedBackup: backup.retrofitted,
    backupShares: backup.retrofitted
      ? { secp256k1: backup.secp256k1, ed25519: backup.ed25519 }
      : undefined,
  }
}

export async function prepareWalletExport(
  clientId: string,
  onProgress?: (message: string) => void,
): Promise<ExportPrepareResponse> {
  const res = await fetch('/api/wallet/export/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  })

  const started = await readJsonResponse<
    ExportPrepareResponse | { jobId: string; status: string }
  >(res, '/api/wallet/export/prepare')

  if ('sessionToken' in started && started.wallets) {
    return started
  }

  const { jobId } = started as { jobId: string }
  const deadline = Date.now() + 180_000
  onProgress?.('Enabling export on Tatum — this can take up to a minute…')

  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 2_000))
    const statusRes = await fetch(`/api/wallet/export/jobs/${encodeURIComponent(jobId)}`)
    const job = await readJsonResponse<{
      status: string
      result: ExportPrepareResponse | null
      error: string | null
    }>(statusRes, '/api/wallet/export/jobs')

    if (job.status === 'done' && job.result) return job.result
    if (job.status === 'failed') {
      throw new Error(job.error ?? 'Export prepare failed')
    }
  }

  throw new Error('Export prepare is still running — try again in a moment')
}

export async function completeWalletExport(clientId: string, walletIds: string[]): Promise<void> {
  const res = await fetch('/api/wallet/export/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, walletIds }),
  })
  await readJsonResponse<{ ok: boolean }>(res, '/api/wallet/export/complete')
}
