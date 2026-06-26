import {
  reconstructPrivateKey,
} from '@tatumio/wallet-sdk'
import { decrypt, encrypt, type EncryptedPayload } from './crypto'
import { evmAddressFromPrivateKey } from './evmAddress'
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
  /** Gasless smart-wallet address shown in the app — funds live here, not on the owner EOA. */
  evmSmartWalletAddress: string | null
  /** Address MetaMask shows when you import evmPrivateKey. */
  evmOwnerAddress: string | null
  solanaPrivateKey: string | null
  solanaAddress: string | null
  retrofittedBackup: boolean
  /** Wallet IDs to pass to finalizeExportedWallet after moving funds. */
  walletIdsToFinalize: string[]
  exportFinalized: boolean
}

/** Tatum backup shares may be JSON or base64-encoded JSON — reconstruct expects a JSON string. */
function normalizeMpcShare(share: string): string {
  const trimmed = share.trim()
  if (trimmed.startsWith('{')) return trimmed
  try {
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(trimmed), c => c.charCodeAt(0)),
    )
    if (decoded.trim().startsWith('{')) return decoded
  } catch {
    // not base64
  }
  return trimmed
}

async function decryptStoredShare(
  enc: EncryptedPayload | undefined,
  password: string,
): Promise<string | null> {
  if (!enc) return null
  return decrypt(enc, password)
}

async function decryptBackupShare(
  enc: EncryptedPayload | undefined,
  password: string,
): Promise<string | null> {
  const raw = await decryptStoredShare(enc, password)
  return raw ? normalizeMpcShare(raw) : null
}

async function decryptPortalBackupShare(
  ciphertext: string | null,
  password: string,
): Promise<string | null> {
  if (!ciphertext) return null
  try {
    const parsed = JSON.parse(ciphertext) as EncryptedPayload
    if (parsed?.iv && parsed?.salt && parsed?.data) {
      return normalizeMpcShare(await decrypt(parsed, password))
    }
  } catch {
    // Portal may return plaintext share JSON
  }
  return normalizeMpcShare(ciphertext)
}

/** Legacy backup via our API — Tatum Portal blocks direct browser calls (CORS). */
async function retrofitBackupViaServer(opts: {
  clientId: string
  password: string
  secp256k1Share: string
  ed25519Share: string
}): Promise<{ secp256k1: string; ed25519: string }> {
  const retrofitRes = await fetch('/api/wallet/export/retrofit-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: opts.clientId,
      secp256k1Share: opts.secp256k1Share,
      ed25519Share: opts.ed25519Share,
    }),
  })
  const backup = await readJsonResponse<{
    secp256k1BackupShare: string
    ed25519BackupShare: string
    registered?: boolean
  }>(retrofitRes, '/api/wallet/export/retrofit-backup')

  if (backup.registered) {
    return {
      secp256k1: normalizeMpcShare(backup.secp256k1BackupShare),
      ed25519: normalizeMpcShare(backup.ed25519BackupShare),
    }
  }

  const [encSecp, encEd] = await Promise.all([
    encrypt(backup.secp256k1BackupShare, opts.password),
    encrypt(backup.ed25519BackupShare, opts.password),
  ])

  const registerRes = await fetch('/api/wallet/export/register-backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientId: opts.clientId,
      encryptedBackupShares: { secp256k1: encSecp, ed25519: encEd },
    }),
  })
  await readJsonResponse<{ ok: boolean }>(registerRes, '/api/wallet/export/register-backup')

  await new Promise(r => setTimeout(r, 1_500))

  return {
    secp256k1: normalizeMpcShare(backup.secp256k1BackupShare),
    ed25519: normalizeMpcShare(backup.ed25519BackupShare),
  }
}

async function resolveBackupShares(opts: {
  password: string
  walletBackup: WalletBackupRef
  prepare: ExportPrepareResponse
  preRetrofit?: { secp256k1: string; ed25519: string } | null
  legacySigning?: { secp256k1: string; ed25519: string } | null
  skipRetrofit?: boolean
}): Promise<{ secp256k1: string; ed25519: string; retrofitted: boolean }> {
  if (opts.preRetrofit) {
    return {
      secp256k1: normalizeMpcShare(opts.preRetrofit.secp256k1),
      ed25519: normalizeMpcShare(opts.preRetrofit.ed25519),
      retrofitted: true,
    }
  }

  let secp256k1 = await decryptBackupShare(opts.walletBackup.encryptedBackupShares?.secp256k1, opts.password)
  let ed25519 = await decryptBackupShare(opts.walletBackup.encryptedBackupShares?.ed25519, opts.password)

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

  if (opts.skipRetrofit) {
    throw new Error('Could not derive backup shares for this legacy wallet')
  }

  const retro = await retrofitBackupViaServer({
    clientId: opts.walletBackup.clientId,
    password: opts.password,
    secp256k1Share: secpSigning,
    ed25519Share: edSigning,
  })
  return {
    secp256k1: normalizeMpcShare(retro.secp256k1),
    ed25519: normalizeMpcShare(retro.ed25519),
    retrofitted: true,
  }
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
  const isLegacy = !opts.walletBackup.encryptedBackupShares?.secp256k1
    || !opts.walletBackup.encryptedBackupShares?.ed25519

  let preRetrofit: { secp256k1: string; ed25519: string } | null = null
  if (isLegacy) {
    opts.onProgress?.('Creating backup shares for legacy wallet (step 1 of 2)…')
    const secpSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.secp256k1, opts.password)
    const edSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.ed25519, opts.password)
    if (!secpSigning || !edSigning) {
      throw new Error('Could not decrypt your wallet shares — check your password')
    }
    try {
      preRetrofit = await retrofitBackupViaServer({
        clientId: opts.walletBackup.clientId,
        password: opts.password,
        secp256k1Share: secpSigning,
        ed25519Share: edSigning,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup failed'
      throw new Error(`${msg} Export cannot continue until backup shares are registered on Tatum.`)
    }
  }

  opts.onProgress?.('Enabling export on Tatum — this can take up to a minute…')
  const prepare = await prepareWalletExport(opts.walletBackup.clientId, opts.onProgress)

  opts.onProgress?.('Reconstructing private keys…')
  const backup = await resolveBackupShares({
    password: opts.password,
    walletBackup: opts.walletBackup,
    prepare,
    preRetrofit,
    skipRetrofit: isLegacy && !preRetrofit,
  })

  let evmPrivateKey: string | null = null
  let solanaPrivateKey: string | null = null
  let evmSmartWalletAddress: string | null = null
  let solanaAddress: string | null = null

  const wallets = [...prepare.wallets].sort((a, b) => {
    if (a.curve === 'SECP256K1') return -1
    if (b.curve === 'SECP256K1') return 1
    return 0
  })

  for (const wallet of wallets) {
    const clientShare = normalizeMpcShare(
      wallet.curve === 'SECP256K1' ? backup.secp256k1 : backup.ed25519,
    )
    try {
      const privateKey = await reconstructPrivateKey({
        curve: wallet.curve,
        clientShare,
        custodianShare: wallet.custodianBackupShare,
      })
      if (wallet.curve === 'SECP256K1') {
        evmPrivateKey = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`
        evmSmartWalletAddress = wallet.address
      } else {
        solanaPrivateKey = privateKey
        solanaAddress = wallet.address
      }
    } catch (err) {
      if (wallet.curve === 'SECP256K1') {
        throw err instanceof Error ? err : new Error('Could not reconstruct EVM private key')
      }
      console.warn(`[export] ${wallet.curve} key skipped:`, err)
    }
  }

  if (!evmPrivateKey) {
    throw new Error('Could not reconstruct EVM private key — check your password and try again')
  }

  const walletIdsToFinalize = prepare.wallets
    .filter(w => w.curve === 'SECP256K1' || solanaPrivateKey)
    .map(w => w.walletId)

  return {
    evmPrivateKey,
    solanaPrivateKey,
    evmSmartWalletAddress,
    evmOwnerAddress: evmAddressFromPrivateKey(evmPrivateKey),
    solanaAddress,
    retrofittedBackup: backup.retrofitted,
    walletIdsToFinalize,
    exportFinalized: false,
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
  onProgress?.('Waiting for Tatum to enable key export…')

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
      const hint = job.error?.includes('500')
        ? `${job.error} If this wallet was created before backup was enabled, hard-refresh and try again.`
        : (job.error ?? 'Export prepare failed')
      throw new Error(hint)
    }
  }

  throw new Error('Export prepare is still running — try again in a moment')
}

export async function finalizeExportedWallet(clientId: string, walletIds: string[]): Promise<void> {
  await completeWalletExport(clientId, walletIds)
}

export async function completeWalletExport(clientId: string, walletIds: string[]): Promise<void> {
  const res = await fetch('/api/wallet/export/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, walletIds }),
  })
  await readJsonResponse<{ ok: boolean }>(res, '/api/wallet/export/complete')
}
