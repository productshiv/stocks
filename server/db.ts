import './loadEnv.js'
import pg from 'pg'
import { MongoClient, type Db, type Collection, type Document } from 'mongodb'

const { Pool } = pg

export type DbBackend = 'mongo' | 'postgres' | 'none'

function databaseUrl(): string {
  return process.env.DATABASE_URL ?? ''
}

function mongoUrl(): string {
  return process.env.MONGO_URL ?? process.env.MONGODB_URI ?? ''
}

function dbBackendOverride(): string {
  return (process.env.DB_BACKEND ?? '').trim().toLowerCase()
}

function resolveBackend(): DbBackend {
  const preferMongo = dbBackendOverride() === 'mongo'
  const preferPostgres = dbBackendOverride() === 'postgres'
  const mongo = mongoUrl()
  const pgUrl = databaseUrl()
  if (preferMongo && mongo) return 'mongo'
  if (preferPostgres && pgUrl) return 'postgres'
  if (mongo) return 'mongo'
  if (pgUrl) return 'postgres'
  return 'none'
}

/** Postgres pool — set during initDb when backend is postgres. */
export let pool: pg.Pool | null = null

let mongoClient: MongoClient | null = null
let mongoDb: Db | null = null
let ready = false
let activeBackend: DbBackend = 'none'

export function getDbBackend(): DbBackend {
  return activeBackend === 'none' && !ready ? resolveBackend() : activeBackend
}

export function isDbReady(): boolean {
  if (!ready) return false
  if (activeBackend === 'postgres') return pool !== null
  if (activeBackend === 'mongo') return mongoDb !== null
  return false
}

/** True when the active (or boot-selected) backend is Mongo and the client is connected. */
export function isMongo(): boolean {
  return getDbBackend() === 'mongo' && mongoDb !== null
}

/** True when the active backend is Postgres and the pool is connected. */
export function isPostgres(): boolean {
  return getDbBackend() === 'postgres' && pool !== null
}

export function getMongoDb(): Db | null {
  return mongoDb
}

/** Typed Mongo collection helper (null when not on Mongo). */
export function mongoCollection<T extends Document = Document>(name: string): Collection<T> | null {
  if (!mongoDb) return null
  return mongoDb.collection<T>(name)
}

/**
 * Atomic auto-increment for numeric ids (activity_events, deposit_actions, vault).
 * Only valid when Mongo is the active backend.
 */
export async function nextSeq(name: string): Promise<number> {
  if (!mongoDb) throw new Error('Mongo not connected')
  const result = await mongoDb.collection<{ _id: string; seq: number }>('counters').findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  )
  const seq = result?.seq
  if (typeof seq !== 'number' || seq < 1) {
    throw new Error(`Failed to allocate sequence for ${name}`)
  }
  return seq
}

async function initMongoIndexes(db: Db): Promise<void> {
  await db.collection('watchlist_items').createIndexes([
    { key: { user_id: 1, symbol: 1 }, unique: true, name: 'watchlist_user_symbol' },
    { key: { user_id: 1 }, name: 'watchlist_user_id' },
  ])
  await db.collection('deposit_actions').createIndexes([
    { key: { id: 1 }, unique: true, name: 'deposit_actions_id' },
    { key: { evm_address: 1 }, name: 'deposit_actions_evm' },
    { key: { tx_id: 1, source_chain: 1 }, name: 'deposit_actions_tx' },
  ])
  await db.collection('wallet_links').createIndexes([
    { key: { solana_address: 1 }, unique: true, name: 'wallet_links_solana' },
  ])
  await db.collection('wallet_notifications').createIndexes([
    { key: { id: 1 }, unique: true, name: 'wallet_notifications_id' },
    { key: { address: 1, created_at: -1 }, name: 'wallet_notifications_address' },
  ])
  await db.collection('wallet_clients').createIndexes([
    { key: { client_id: 1 }, unique: true, name: 'wallet_clients_id' },
    { key: { user_id: 1 }, name: 'wallet_clients_user' },
    { key: { evm_address: 1 }, name: 'wallet_clients_evm' },
  ])
  await db.collection('app_admins').createIndexes([
    { key: { email: 1 }, unique: true, name: 'app_admins_email' },
  ])
  await db.collection('admin_wallet_vault').createIndexes([
    { key: { id: 1 }, unique: true, name: 'admin_wallet_vault_id' },
    { key: { client_id: 1 }, unique: true, name: 'admin_wallet_vault_client' },
    { key: { evm_address: 1 }, name: 'admin_wallet_vault_evm' },
  ])
  await db.collection('app_settings').createIndexes([
    { key: { key: 1 }, unique: true, name: 'app_settings_key' },
  ])
  await db.collection('activity_events').createIndexes([
    { key: { id: 1 }, unique: true, name: 'activity_events_id' },
    { key: { wallet_address: 1, created_at: -1 }, name: 'activity_events_wallet' },
    { key: { type: 1, created_at: -1 }, name: 'activity_events_type' },
  ])
  await db.collection('market_cache').createIndexes([
    { key: { id: 1 }, unique: true, name: 'market_cache_id' },
  ])
  await db.collection('chart_cache').createIndexes([
    { key: { symbol: 1, candles: 1 }, unique: true, name: 'chart_cache_symbol_candles' },
  ])
  await db.collection('xstock_catalog').createIndexes([
    { key: { symbol: 1 }, unique: true, name: 'xstock_catalog_symbol' },
  ])
}

async function initPostgresSchema(): Promise<void> {
  if (!pool) return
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

  // Agent tokens, per-user Hedera wallets, and the shared HCS audit topic — so they
  // survive restarts/redeploys on Postgres (previously Mongo-only → memory on PG).
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_tokens (
      user_id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      email TEXT,
      created_at BIGINT NOT NULL
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS agent_tokens_token_idx ON agent_tokens (token)
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hedera_wallets (
      user_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      evm_address TEXT,
      private_key TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hedera_meta (
      key TEXT PRIMARY KEY,
      topic_id TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `)
}

async function finishInit(): Promise<void> {
  const { initMarketCacheTables } = await import('./marketCacheDb.js')
  await initMarketCacheTables()
  const { initAppSettingsTable, loadAppSettings } = await import('./appSettings.js')
  await initAppSettingsTable()
  const { initActivityTable } = await import('./activity.js')
  await initActivityTable()
  ready = true
  await loadAppSettings()
  const { seedBootstrapAdmin, ensureBootstrapAdmin } = await import('./admins.js')
  await seedBootstrapAdmin()
  await ensureBootstrapAdmin()
}

export async function initDb(): Promise<boolean> {
  const backend = resolveBackend()
  activeBackend = backend

  if (backend === 'none') {
    console.warn('[db] No DATABASE_URL or MONGO_URL/MONGODB_URI — persistence disabled')
    return false
  }

  try {
    if (backend === 'mongo') {
      const url = mongoUrl()
      mongoClient = new MongoClient(url)
      await mongoClient.connect()
      mongoDb = mongoClient.db()
      await initMongoIndexes(mongoDb)
      await finishInit()
      console.log('[db] MongoDB connected — watchlist, deposits, notifications & wallet clients ready')
      return true
    }

    const pgUrl = databaseUrl()
    if (!pgUrl) {
      console.warn('[db] DATABASE_URL not set — persistence disabled')
      activeBackend = 'none'
      return false
    }
    pool = new Pool({ connectionString: pgUrl })
    await initPostgresSchema()
    await finishInit()
    console.log('[db] Postgres connected — watchlist, deposits, notifications & wallet clients ready')
    return true
  } catch (err) {
    ready = false
    activeBackend = 'none'
    pool = null
    console.error('[db] Failed to initialize:', err instanceof Error ? err.message : err)
    return false
  }
}
