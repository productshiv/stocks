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
    ready = true
    console.log('[db] Postgres connected — watchlist ready')
    return true
  } catch (err) {
    console.error('[db] Failed to initialize:', err instanceof Error ? err.message : err)
    return false
  }
}
