let adminEmail: string | null = null

export function setAdminEmail(email: string | null) {
  adminEmail = email ? email.trim().toLowerCase() : null
}

export function getAdminEmail(): string | null {
  return adminEmail
}

/** Headers for admin-gated API routes (e.g. wallet export). */
export function adminAuthHeaders(extra?: HeadersInit): HeadersInit {
  if (!adminEmail) throw new Error('Sign in with Google first')
  return {
    'Content-Type': 'application/json',
    ...extra,
    'x-admin-email': adminEmail,
  }
}

function adminHeaders(): HeadersInit {
  if (!adminEmail) throw new Error('Sign in with Google first')
  return {
    'Content-Type': 'application/json',
    'x-admin-email': adminEmail,
  }
}

async function readApiJson<T>(res: Response): Promise<T & { error?: string }> {
  const text = await res.text()
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    const preview = text.trim().slice(0, 80)
    throw new Error(
      preview.startsWith('<!')
        ? `Server returned HTML instead of JSON (${res.status}) — try refreshing after deploy`
        : `Unexpected response (${res.status}): ${preview || 'empty body'}`,
    )
  }
  try {
    return JSON.parse(text) as T & { error?: string }
  } catch {
    throw new Error(`Invalid JSON from server (${res.status})`)
  }
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...adminHeaders(),
      ...(init?.headers ?? {}),
    },
  })
  const json = await readApiJson<T>(res)
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`)
  return json
}

export interface AdminUserRow {
  email: string
  isAdmin: boolean
  grantedBy: string | null
  createdAt: string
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

export async function fetchAdminMe(email: string) {
  const res = await fetch('/api/admin/me', {
    headers: { 'x-admin-email': email.trim().toLowerCase() },
  })
  const json = await readApiJson<{ email: string; admin: boolean; admins?: AdminUserRow[]; error?: string }>(res)
  if (!res.ok) throw new Error(json.error ?? 'Admin check failed')
  return json
}

export function fetchAdminUsers() {
  return adminFetch<{ admins: AdminUserRow[] }>('/api/admin/users')
}

export function grantAdminUser(email: string) {
  return adminFetch<{ ok: boolean; admin: AdminUserRow }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export function revokeAdminUser(email: string) {
  return adminFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(email)}`, {
    method: 'DELETE',
  })
}

export function fetchDbWallets() {
  return adminFetch<{ wallets: WalletDbRow[] }>('/api/admin/wallets/db')
}

export function fetchTatumWallets(take = 50) {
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

export interface AppSettingsResponse {
  activeChain: string
  previousActiveChain: string | null
  activeChainChangedAt: string | null
  supportedChains: string[]
  commissionRatePct: number
  /** Admin-only — present on /api/admin/settings, omitted from the public /api/config. */
  commissionWallet?: string
  /** Admin-only Solana commission-receiving wallet (base58). */
  commissionWalletSolana?: string
}

export function fetchAppSettings() {
  return adminFetch<AppSettingsResponse>('/api/admin/settings')
}

export function setAppActiveChain(chain: string) {
  return adminFetch<AppSettingsResponse>('/api/admin/settings/active-chain', {
    method: 'POST',
    body: JSON.stringify({ chain }),
  })
}

export function setAppCommission(ratePct: number, wallet: string, walletSolana = '') {
  return adminFetch<AppSettingsResponse>('/api/admin/settings/commission', {
    method: 'POST',
    body: JSON.stringify({ ratePct, wallet, walletSolana }),
  })
}

export interface AdminActivityEvent {
  id: number
  walletAddress: string
  userId: string | null
  chain: string
  type: 'buy' | 'sell' | 'commission' | 'deposit' | 'withdraw'
  status: 'pending' | 'confirmed' | 'failed'
  symbol: string | null
  tokenContract: string | null
  amount: string | null
  usdValue: string | null
  txHash: string | null
  meta: Record<string, unknown> | null
  createdAt: string
}

export interface CommissionSummaryRow {
  chain: string
  count: number
  totalUsd: string
}

export interface AdminActivityResponse {
  events: AdminActivityEvent[]
  commissionSummary: CommissionSummaryRow[]
}

export function fetchAdminActivity(type?: string) {
  const qs = type ? `?type=${encodeURIComponent(type)}` : ''
  return adminFetch<AdminActivityResponse>(`/api/admin/activity${qs}`)
}
