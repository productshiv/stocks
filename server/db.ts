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
        dest_chain TEXT NOT NULL DEFAULT 'base-mainnet',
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
    ready = true
    console.log('[db] Postgres connected — watchlist & deposit actions ready')
    return true
  } catch (err) {
    console.error('[db] Failed to initialize:', err instanceof Error ? err.message : err)
    return false
  }
}
