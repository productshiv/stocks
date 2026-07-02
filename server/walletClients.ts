import { pool, isDbReady } from './db.js'

export interface WalletClientRecord {
  id: string
  clientApiKey: string | null
  userId: string | null
  evmAddress: string | null
  solanaAddress: string | null
  addresses: Record<string, string>
  sharesConfirmed: boolean
  createdAt: string
  updatedAt: string
  activatedAt: string | null
}

function rowToRecord(row: Record<string, unknown>): WalletClientRecord {
  const addresses = row.addresses
  return {
    id: String(row.client_id),
    clientApiKey: row.client_api_key != null ? String(row.client_api_key) : null,
    userId: row.user_id != null ? String(row.user_id) : null,
    evmAddress: row.evm_address != null ? String(row.evm_address) : null,
    solanaAddress: row.solana_address != null ? String(row.solana_address) : null,
    addresses: typeof addresses === 'object' && addresses !== null
      ? addresses as Record<string, string>
      : {},
    sharesConfirmed: Boolean(row.shares_confirmed),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
    activatedAt: row.activated_at != null ? new Date(String(row.activated_at)).toISOString() : null,
  }
}

export function primaryEvmAddress(addresses: Record<string, string>): string | null {
  const direct =
    addresses['base-mainnet']
    ?? addresses['ethereum-mainnet']
    ?? Object.entries(addresses).find(([k, v]) => k !== 'solana-mainnet' && v.startsWith('0x'))?.[1]
  return direct?.toLowerCase() ?? null
}

export function primarySolanaAddress(addresses: Record<string, string>): string | null {
  return addresses['solana-mainnet'] ?? null
}

export async function upsertWalletClient(record: {
  id: string
  clientApiKey?: string | null
  userId?: string | null
  addresses?: Record<string, string>
  sharesConfirmed?: boolean
}): Promise<void> {
  if (!pool || !isDbReady()) return

  const addresses = record.addresses ?? {}
  const evm = primaryEvmAddress(addresses)
  const sol = primarySolanaAddress(addresses)

  await pool.query(
    `INSERT INTO wallet_clients (
      client_id, client_api_key, user_id, evm_address, solana_address,
      addresses, shares_confirmed, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW(), NOW())
    ON CONFLICT (client_id) DO UPDATE SET
      client_api_key = COALESCE(EXCLUDED.client_api_key, wallet_clients.client_api_key),
      user_id = COALESCE(EXCLUDED.user_id, wallet_clients.user_id),
      evm_address = COALESCE(EXCLUDED.evm_address, wallet_clients.evm_address),
      solana_address = COALESCE(EXCLUDED.solana_address, wallet_clients.solana_address),
      addresses = CASE
        WHEN EXCLUDED.addresses = '{}'::jsonb THEN wallet_clients.addresses
        ELSE EXCLUDED.addresses
      END,
      shares_confirmed = wallet_clients.shares_confirmed OR EXCLUDED.shares_confirmed,
      updated_at = NOW()`,
    [
      record.id,
      record.clientApiKey ?? null,
      record.userId ?? null,
      evm,
      sol,
      JSON.stringify(addresses),
      record.sharesConfirmed ?? false,
    ],
  )
}

export async function fetchWalletClient(clientId: string): Promise<WalletClientRecord | null> {
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query(
    `SELECT * FROM wallet_clients WHERE client_id = $1 LIMIT 1`,
    [clientId],
  )
  if (rows.length === 0) return null
  return rowToRecord(rows[0] as Record<string, unknown>)
}

export async function fetchWalletClientByEvm(evmAddress: string): Promise<WalletClientRecord | null> {
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query(
    `SELECT * FROM wallet_clients WHERE LOWER(evm_address) = LOWER($1) LIMIT 1`,
    [evmAddress],
  )
  if (rows.length === 0) return null
  return rowToRecord(rows[0] as Record<string, unknown>)
}

/** Client IDs we intentionally track (logged-in user or provisioned with API key). */
export async function listTrackedWalletClientIds(): Promise<string[]> {
  if (!pool || !isDbReady()) return []
  const { rows } = await pool.query(
    `SELECT client_id FROM wallet_clients
     WHERE user_id IS NOT NULL OR client_api_key IS NOT NULL`,
  )
  return rows.map(r => String((r as { client_id: string }).client_id))
}

/**
 * Remove bulk-imported test clients: no user, no API key, and no deposit/notification history.
 * Safe — real wallets are re-fetched on demand via Tatum getClient when users sign in.
 */
export async function pruneInactiveWalletClients(): Promise<number> {
  if (!pool || !isDbReady()) return 0
  const result = await pool.query(`
    DELETE FROM wallet_clients wc
    WHERE wc.user_id IS NULL
      AND wc.client_api_key IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM wallet_notifications n
        WHERE LOWER(n.address) IN (
          LOWER(COALESCE(wc.evm_address, '')),
          LOWER(COALESCE(wc.solana_address, ''))
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM deposit_actions d
        WHERE LOWER(d.evm_address) = LOWER(COALESCE(wc.evm_address, ''))
      )
  `)
  return result.rowCount ?? 0
}

export async function fetchWalletClientByUser(userId: string): Promise<WalletClientRecord | null> {
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query(
    `SELECT * FROM wallet_clients WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
    [userId],
  )
  if (rows.length === 0) return null
  return rowToRecord(rows[0] as Record<string, unknown>)
}

/**
 * Mark a wallet as the user's active wallet. Called only on deliberate create/upgrade
 * (confirm) — the stamped `activated_at` gives a stable "current wallet" pointer that
 * does not flip-flop when older devices rehydrate.
 */
export async function markWalletActive(clientId: string): Promise<void> {
  if (!pool || !isDbReady()) return
  await pool.query(
    `UPDATE wallet_clients SET activated_at = NOW(), updated_at = NOW() WHERE client_id = $1`,
    [clientId],
  )
}

/** The user's active (most-recently-activated) wallet, ignoring background rehydrate churn. */
export async function fetchActiveWalletByUser(userId: string): Promise<WalletClientRecord | null> {
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query(
    `SELECT * FROM wallet_clients
     WHERE user_id = $1 AND activated_at IS NOT NULL
     ORDER BY activated_at DESC LIMIT 1`,
    [userId],
  )
  if (rows.length === 0) return null
  return rowToRecord(rows[0] as Record<string, unknown>)
}

export async function deleteAllWalletClients(): Promise<number> {
  if (!pool || !isDbReady()) return 0
  const result = await pool.query(`DELETE FROM wallet_clients`)
  return result.rowCount ?? 0
}

export async function listAllWalletClients(): Promise<WalletClientRecord[]> {
  if (!pool || !isDbReady()) return []
  const { rows } = await pool.query(
    `SELECT * FROM wallet_clients ORDER BY updated_at DESC`,
  )
  return rows.map(r => rowToRecord(r as Record<string, unknown>))
}

export async function completeAllDepositActions(): Promise<number> {
  if (!pool || !isDbReady()) return 0
  const result = await pool.query(
    `UPDATE deposit_actions SET status = 'completed', updated_at = NOW() WHERE status != 'completed'`,
  )
  return result.rowCount ?? 0
}
export async function updateWalletClientMeta(
  clientId: string,
  updates: {
    userId?: string | null
    addresses?: Record<string, string>
    sharesConfirmed?: boolean
  },
): Promise<void> {
  if (!pool || !isDbReady()) return

  const addresses = updates.addresses
  const evm = addresses ? primaryEvmAddress(addresses) : null
  const sol = addresses ? primarySolanaAddress(addresses) : null

  await pool.query(
    `UPDATE wallet_clients SET
      user_id = COALESCE($2, user_id),
      evm_address = COALESCE($3, evm_address),
      solana_address = COALESCE($4, solana_address),
      addresses = COALESCE($5::jsonb, addresses),
      shares_confirmed = COALESCE($6, shares_confirmed),
      updated_at = NOW()
     WHERE client_id = $1`,
    [
      clientId,
      updates.userId ?? null,
      evm,
      sol,
      addresses ? JSON.stringify(addresses) : null,
      updates.sharesConfirmed ?? null,
    ],
  )
}
