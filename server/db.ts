import pg from 'pg'

const { Pool } = pg

const DATABASE_URL = process.env.DATABASE_URL ?? ''

export const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null

let ready = false

export function isDbReady(): boolean {
  return ready && pool !== null
}

export async function initDb(): Promise<boolean> {
  if (!pool) {
    console.warn('[db] DATABASE_URL not set — watchlist persistence disabled')
    return false
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS watchlist_items (
        user_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, symbol)
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS watchlist_items_user_id_idx ON watchlist_items (user_id)
    `)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS deposit_actions (
        id SERIAL PRIMARY KEY,
        evm_address TEXT NOT NULL,
        source_chain TEXT NOT NULL,
        dest_chain TEXT NOT NULL DEFAULT 'bsc-mainnet',
        symbol TEXT NOT NULL,
        amount TEXT NOT NULL,
        amount_raw TEXT,
        tx_id TEXT,
        action_type TEXT NOT NULL DEFAULT 'bridge',
        status TEXT NOT NULL DEFAULT 'pending',
        bridge_url TEXT,
        message TEXT,
        quote_json JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS deposit_actions_evm_address_idx ON deposit_actions (evm_address)
    `)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS wallet_links (
        solana_address TEXT PRIMARY KEY,
        evm_address TEXT NOT NULL
      )
    `)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS wallet_notifications (
        id TEXT PRIMARY KEY,
        address TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'deposit',
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        symbol TEXT NOT NULL,
        amount TEXT NOT NULL,
        amount_raw TEXT,
        tx_id TEXT,
        chain TEXT NOT NULL,
        contract_address TEXT,
        read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS wallet_notifications_address_idx
      ON wallet_notifications (LOWER(address), created_at DESC)
    `)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS wallet_clients (
        client_id TEXT PRIMARY KEY,
        client_api_key TEXT NOT NULL,
        user_id TEXT,
        evm_address TEXT,
        solana_address TEXT,
        addresses JSONB NOT NULL DEFAULT '{}'::jsonb,
        shares_confirmed BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS wallet_clients_user_id_idx ON wallet_clients (user_id)
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS wallet_clients_evm_address_idx
      ON wallet_clients (LOWER(evm_address))
    `)
    await pool.query(`
      ALTER TABLE wallet_clients ALTER COLUMN client_api_key DROP NOT NULL
    `).catch(() => { /* column may already be nullable */ })
    // Stable "active wallet" marker per user. Set only when a wallet is deliberately
    // created/upgraded (confirm), never on background rehydrate — so it doesn't
    // flip-flop between devices the way updated_at does.
    await pool.query(`
      ALTER TABLE wallet_clients ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ
    `).catch(() => { /* column may already exist */ })
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_admins (
        email TEXT PRIMARY KEY,
        is_admin BOOLEAN NOT NULL DEFAULT true,
        granted_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    const { seedBootstrapAdmin } = await import('./admins.js')
    await seedBootstrapAdmin()
    await pool.query(`
      CREATE TABLE IF NOT EXISTS admin_wallet_vault (
        id SERIAL PRIMARY KEY,
        client_id TEXT NOT NULL UNIQUE,
        label TEXT,
        source TEXT NOT NULL DEFAULT 'drive_import',
        evm_address TEXT,
        solana_address TEXT,
        addresses JSONB NOT NULL DEFAULT '{}'::jsonb,
        has_signing_shares BOOLEAN NOT NULL DEFAULT false,
        has_backup_shares BOOLEAN NOT NULL DEFAULT false,
        drive_snapshot JSONB,
        notes TEXT,
        imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS admin_wallet_vault_evm_idx
      ON admin_wallet_vault (LOWER(evm_address))
    `)
    await pool.query(`
      ALTER TABLE deposit_actions ADD COLUMN IF NOT EXISTS bridge_source_tx TEXT
    `).catch(() => { /* column may already exist */ })
    const { initMarketCacheTables } = await import('./marketCacheDb.js')
    await initMarketCacheTables()
    const { initAppSettingsTable, loadAppSettings } = await import('./appSettings.js')
    await initAppSettingsTable()
    const { initActivityTable } = await import('./activity.js')
    await initActivityTable()
    ready = true
    await loadAppSettings()
    const { ensureBootstrapAdmin } = await import('./admins.js')
    await ensureBootstrapAdmin()
    console.log('[db] Postgres connected — watchlist, deposits, notifications & wallet clients ready')
    return true
  } catch (err) {
    console.error('[db] Failed to initialize:', err instanceof Error ? err.message : err)
    return false
  }
}
