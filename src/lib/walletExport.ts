import { reconstructPrivateKey } from '@tatumio/wallet-sdk'
import { decrypt, encrypt, type EncryptedPayload } from './crypto'
import type { WalletBackupRef } from '../contexts/AuthContext'

const BACKUP_KEY = 'tatum_wallet_backup'

export interface ExportPrepareResponse {
  ejectableUntil: string | null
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

async function retrofitBackupShares(opts: {
  clientId: string
  secp256k1Share: string
  ed25519Share: string
}): Promise<{ secp256k1: string; ed25519: string }> {
  const res = await fetch('/api/wallet/export/retrofit-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: opts.clientId,
      secp256k1Share: opts.secp256k1Share,
      ed25519Share: opts.ed25519Share,
    }),
  })
  const data = await res.json() as {
    secp256k1BackupShare?: string
    ed25519BackupShare?: string
    error?: string
  }
  if (!res.ok) {
    throw new Error(data.error ?? 'Could not create backup shares for this legacy wallet')
  }
  if (!data.secp256k1BackupShare || !data.ed25519BackupShare) {
    throw new Error('Backup retrofit did not return both curve shares')
  }
  return {
    secp256k1: data.secp256k1BackupShare,
    ed25519: data.ed25519BackupShare,
  }
}

async function resolveBackupShares(opts: {
  password: string
  clientId: string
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

  const retro = await retrofitBackupShares({
    clientId: opts.clientId,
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
}): Promise<ExportedKeys & { backupShares?: { secp256k1: string; ed25519: string } }> {
  const prepare = await prepareWalletExport(opts.walletBackup.clientId)
  const backup = await resolveBackupShares({
    password: opts.password,
    clientId: opts.walletBackup.clientId,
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

export async function prepareWalletExport(clientId: string): Promise<ExportPrepareResponse> {
  const res = await fetch('/api/wallet/export/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  })
  const data = await res.json() as ExportPrepareResponse & { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Export prepare failed')
  return data
}

export async function completeWalletExport(clientId: string, walletIds: string[]): Promise<void> {
  const res = await fetch('/api/wallet/export/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, walletIds }),
  })
  const data = await res.json() as { ok?: boolean; error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Export complete failed')
}
