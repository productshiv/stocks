const ADMIN_SESSION_KEY = 'tatum_admin_secret'

export function loadAdminSecret(): string | null {
  try {
    return sessionStorage.getItem(ADMIN_SESSION_KEY)
  } catch {
    return null
  }
}

export function saveAdminSecret(secret: string) {
  sessionStorage.setItem(ADMIN_SESSION_KEY, secret)
}

export function clearAdminSecret() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY)
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const secret = loadAdminSecret()
  if (!secret) throw new Error('Admin session not unlocked')

  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-admin-secret': secret,
      ...(init?.headers ?? {}),
    },
  })
  const json = await res.json() as T & { error?: string }
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
  return json
}

export interface WalletDbRow {
  clientId: string
  userId: string | null
  evmAddress: string | null
  solanaAddress: string | null
  addresses: Record<string, string>
  sharesConfirmed: boolean
  createdAt: string
  updatedAt: string
}

export interface VaultEntryRow {
  id: number
  clientId: string
  label: string | null
  source: string
  evmAddress: string | null
  solanaAddress: string | null
  addresses: Record<string, string>
  hasSigningShares: boolean
  hasBackupShares: boolean
  notes: string | null
  importedAt: string
  hasDriveSnapshot: boolean
}

export interface TatumClientRow {
  clientId: string | undefined
  createdAt: string | null
  isAccountAbstracted: boolean | null
  addresses: Record<string, string>
  walletCount: number
}

export function fetchDbWallets() {
  return adminFetch<{ wallets: WalletDbRow[] }>('/api/admin/wallets/db')
}

export function fetchTatumWallets(take = 100) {
  return adminFetch<{ wallets: TatumClientRow[]; cursor: string | null }>(
    `/api/admin/wallets/tatum?take=${take}`,
  )
}

export function fetchVaultEntries() {
  return adminFetch<{ entries: VaultEntryRow[] }>('/api/admin/vault')
}

export function importDriveBackup(opts: {
  backup: string | Record<string, unknown>
  label?: string
  notes?: string
}) {
  return adminFetch<{ ok: boolean; entry: VaultEntryRow }>('/api/admin/vault/import-drive', {
    method: 'POST',
    body: JSON.stringify(opts),
  })
}

export function snapshotDbToVault() {
  return adminFetch<{ ok: boolean; count: number }>('/api/admin/vault/snapshot-db', {
    method: 'POST',
    body: '{}',
  })
}
