import {
  TatumWalletsSdk,
  reconstructPrivateKey,
  WalletsApiError,
  extractErrorDetail,
  type BackupWalletResponse,
  type ClientDetails,
} from '@tatumio/wallet-sdk'
import { decrypt, encrypt, type EncryptedPayload } from './crypto'
import { readJsonResponse } from './api'
import type { WalletBackupRef } from '../contexts/AuthContext'

const BACKUP_KEY = 'tatum_wallet_backup'

/** Browser fetch must be wrapped — bare `fetch` reference throws "Illegal invocation". */
const browserFetch: typeof fetch = (input, init) => fetch(input, init)

function createBrowserWalletsSdk(): TatumWalletsSdk {
  return new TatumWalletsSdk({ fetch: browserFetch })
}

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

function formatSdkError(err: unknown, context: string): string {
  if (err instanceof WalletsApiError) {
    const detail = extractErrorDetail(err.body)
    const base = detail && !err.message.includes(detail) ? `${err.message}: ${detail}` : err.message
    return `${context}: ${base}`
  }
  if (err instanceof Error) return `${context}: ${err.message}`
  return `${context}: Export failed`
}

async function mintExportSession(clientId: string): Promise<string> {
  const res = await fetch('/api/wallet/export/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId }),
  })
  const data = await readJsonResponse<{ sessionToken: string }>(res, '/api/wallet/export/session')
  return data.sessionToken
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

function backupPairsRegistered(details: ClientDetails): boolean {
  const wallets = details.wallets ?? []
  if (wallets.length === 0) return false
  return wallets.every(w =>
    (w.backupSharePairs ?? []).some(p => p.status === 'STORED_CLIENT_BACKUP_SHARE'),
  )
}

async function registerBackupOnPortal(
  client: ReturnType<TatumWalletsSdk['initClient']>,
  backup: BackupWalletResponse,
  password: string,
): Promise<void> {
  const secpId = backup.SECP256K1?.id
  const edId = backup.ED25519?.id
  const secpShare = backup.SECP256K1?.share
  const edShare = backup.ED25519?.share
  if (!secpId || !edId || !secpShare || !edShare) {
    throw new Error('Backup response is missing share pair IDs')
  }

  const [encSecp, encEd] = await Promise.all([
    encrypt(secpShare, password),
    encrypt(edShare, password),
  ])

  await client.storeEncryptedBackupShare({
    path: { backupSharePairId: secpId },
    body: { clientCipherText: JSON.stringify(encSecp) },
  })
  await client.storeEncryptedBackupShare({
    path: { backupSharePairId: edId },
    body: { clientCipherText: JSON.stringify(encEd) },
  })
  await client.updateBackupSharePairs({
    body: {
      backupSharePairIds: [secpId, edId],
      status: 'STORED_CLIENT_BACKUP_SHARE',
    },
  })
}

async function loadBackupSharesFromPortal(
  client: ReturnType<TatumWalletsSdk['initClient']>,
  password: string,
): Promise<{ secp256k1: string; ed25519: string } | null> {
  const details = await client.getClientDetails()
  let secp256k1: string | null = null
  let ed25519: string | null = null

  for (const wallet of details.wallets ?? []) {
    const pairId = wallet.backupSharePairs?.find(p => p.id)?.id
    if (!pairId || !wallet.curve) continue
    try {
      const { cipherText } = await client.getBackupShareCipherText({ path: { backupSharePairId: pairId } })
      if (!cipherText) continue
      const share = await decryptPortalBackupShare(cipherText, password)
      if (!share) continue
      if (wallet.curve === 'SECP256K1') secp256k1 = share
      if (wallet.curve === 'ED25519') ed25519 = share
    } catch {
      // Pair may exist but ciphertext not stored yet
    }
  }

  return secp256k1 && ed25519 ? { secp256k1, ed25519 } : null
}

/** Derive backup shares from signing shares and register them on Portal for eject. */
async function retrofitBackupSharesClient(opts: {
  sessionToken: string
  password: string
  secp256k1Share: string
  ed25519Share: string
}): Promise<{ secp256k1: string; ed25519: string }> {
  const sdk = createBrowserWalletsSdk()
  const client = sdk.initClient({ token: opts.sessionToken })
  const details = await client.getClientDetails()

  if (backupPairsRegistered(details)) {
    const fromPortal = await loadBackupSharesFromPortal(client, opts.password)
    if (fromPortal) return fromPortal
  }

  const generateResponse = signingSharesToGenerateResponse(details, {
    secp256k1: opts.secp256k1Share,
    ed25519: opts.ed25519Share,
  })
  try {
    const backup = await client.backupWallet({ body: { generateResponse } })
    const secp256k1 = backup.SECP256K1?.share
    const ed25519 = backup.ED25519?.share
    if (!secp256k1 || !ed25519) {
      throw new Error('Could not create backup shares from your signing key')
    }

    await registerBackupOnPortal(client, backup, opts.password)
    await new Promise(r => setTimeout(r, 1_500))

    return { secp256k1, ed25519 }
  } catch (err) {
    const fromPortal = await loadBackupSharesFromPortal(client, opts.password)
    if (fromPortal) return fromPortal
    throw new Error(formatSdkError(err, 'Backup wallet'))
  }
}

async function reconstructWithFallback(opts: {
  curve: 'SECP256K1' | 'ED25519'
  backupShare: string
  signingShare: string | null
  custodianShare: string
}): Promise<string> {
  try {
    return await reconstructPrivateKey({
      curve: opts.curve,
      clientShare: opts.backupShare,
      custodianShare: opts.custodianShare,
    })
  } catch (backupErr) {
    if (!opts.signingShare) throw backupErr
    try {
      return await reconstructPrivateKey({
        curve: opts.curve,
        clientShare: opts.signingShare,
        custodianShare: opts.custodianShare,
      })
    } catch {
      throw backupErr
    }
  }
}

async function resolveBackupShares(opts: {
  password: string
  walletBackup: WalletBackupRef
  prepare: ExportPrepareResponse
  sessionToken: string
  preRetrofit?: { secp256k1: string; ed25519: string } | null
  legacySigning?: { secp256k1: string; ed25519: string } | null
  skipRetrofit?: boolean
}): Promise<{ secp256k1: string; ed25519: string; retrofitted: boolean; signing: { secp256k1: string; ed25519: string } | null }> {
  if (opts.preRetrofit) {
    return { ...opts.preRetrofit, retrofitted: true, signing: opts.legacySigning ?? null }
  }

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

  const secpSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.secp256k1, opts.password)
  const edSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.ed25519, opts.password)
  if (!secpSigning || !edSigning) {
    throw new Error('Could not decrypt your wallet shares — check your password')
  }

  if (secp256k1 && ed25519) {
    return { secp256k1, ed25519, retrofitted: false, signing: { secp256k1: secpSigning, ed25519: edSigning } }
  }

  if (opts.skipRetrofit) {
    if (!opts.legacySigning) {
      throw new Error('Could not derive backup shares for this legacy wallet')
    }
    return {
      secp256k1: opts.legacySigning.secp256k1,
      ed25519: opts.legacySigning.ed25519,
      retrofitted: false,
      signing: opts.legacySigning,
    }
  }

  const retro = await retrofitBackupSharesClient({
    sessionToken: opts.sessionToken,
    password: opts.password,
    secp256k1Share: secpSigning,
    ed25519Share: edSigning,
  })
  return { ...retro, retrofitted: true, signing: { secp256k1: secpSigning, ed25519: edSigning } }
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

  opts.onProgress?.('Connecting to Tatum…')
  const sessionToken = await mintExportSession(opts.walletBackup.clientId)

  let preRetrofit: { secp256k1: string; ed25519: string } | null = null
  let legacySigning: { secp256k1: string; ed25519: string } | null = null
  if (isLegacy) {
    opts.onProgress?.('Creating backup shares for legacy wallet (step 1 of 2)…')
    const secpSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.secp256k1, opts.password)
    const edSigning = await decryptStoredShare(opts.walletBackup.encryptedShares.ed25519, opts.password)
    if (!secpSigning || !edSigning) {
      throw new Error('Could not decrypt your wallet shares — check your password')
    }
    legacySigning = { secp256k1: secpSigning, ed25519: edSigning }
    try {
      preRetrofit = await retrofitBackupSharesClient({
        sessionToken,
        password: opts.password,
        secp256k1Share: secpSigning,
        ed25519Share: edSigning,
      })
    } catch (err) {
      const msg = formatSdkError(err, 'Backup')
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
    sessionToken: prepare.sessionToken || sessionToken,
    preRetrofit,
    legacySigning,
    skipRetrofit: isLegacy && !preRetrofit,
  })

  let evmPrivateKey: string | null = null
  let solanaPrivateKey: string | null = null
  let evmAddress: string | null = null
  let solanaAddress: string | null = null

  for (const wallet of prepare.wallets) {
    const backupShare = wallet.curve === 'SECP256K1' ? backup.secp256k1 : backup.ed25519
    const signingShare = backup.signing
      ? (wallet.curve === 'SECP256K1' ? backup.signing.secp256k1 : backup.signing.ed25519)
      : legacySigning
        ? (wallet.curve === 'SECP256K1' ? legacySigning.secp256k1 : legacySigning.ed25519)
        : null
    const privateKey = await reconstructWithFallback({
      curve: wallet.curve,
      backupShare,
      signingShare,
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

export async function completeWalletExport(clientId: string, walletIds: string[]): Promise<void> {
  const res = await fetch('/api/wallet/export/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, walletIds }),
  })
  await readJsonResponse<{ ok: boolean }>(res, '/api/wallet/export/complete')
}
