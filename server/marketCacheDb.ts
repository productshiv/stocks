import { pool, isMongo, mongoCollection } from './db.js'

export interface CachedMarketRow {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  isNative?: boolean
  price: number | null
  change24h: number | null
  error: string | null
}

export interface CachedChartPayload {
  closes: number[]
  sparkline: number[]
  change24h: number | null
  sector: string
}

const MARKETS_KEY = 'markets'

export async function initMarketCacheTables(): Promise<void> {
  if (isMongo()) return // indexes in db.ts
  if (!pool) return
  await pool.query(`
    CREATE TABLE IF NOT EXISTS market_cache (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chart_cache (
      symbol TEXT NOT NULL,
      candles INT NOT NULL,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (symbol, candles)
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS xstock_catalog (
      symbol TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      contract TEXT NOT NULL,
      chain TEXT NOT NULL DEFAULT 'bsc-mainnet',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
}

export async function readMarketsCache(): Promise<{ rows: CachedMarketRow[]; updatedAt: Date } | null> {
  if (isMongo()) {
    const col = mongoCollection('market_cache')
    if (!col) return null
    const row = await col.findOne({ id: MARKETS_KEY })
    if (!row || !Array.isArray(row.payload) || row.payload.length === 0) return null
    return { rows: row.payload as CachedMarketRow[], updatedAt: new Date(row.updated_at as Date) }
  }
  if (!pool) return null
  const { rows } = await pool.query(
    `SELECT payload, updated_at FROM market_cache WHERE id = $1 LIMIT 1`,
    [MARKETS_KEY],
  )
  if (!rows.length) return null
  const row = rows[0] as { payload: CachedMarketRow[]; updated_at: Date }
  if (!Array.isArray(row.payload) || row.payload.length === 0) return null
  return { rows: row.payload, updatedAt: new Date(row.updated_at) }
}

export async function writeMarketsCache(rows: CachedMarketRow[]): Promise<void> {
  if (isMongo()) {
    const col = mongoCollection('market_cache')
    if (!col) return
    await col.updateOne(
      { id: MARKETS_KEY },
      { $set: { id: MARKETS_KEY, payload: rows, updated_at: new Date() } },
      { upsert: true },
    )
    return
  }
  if (!pool) return
  await pool.query(
    `INSERT INTO market_cache (id, payload, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [MARKETS_KEY, JSON.stringify(rows)],
  )
}

export async function readChartCache(
  symbol: string,
  candles: number,
): Promise<{ data: CachedChartPayload; updatedAt: Date } | null> {
  if (isMongo()) {
    const col = mongoCollection('chart_cache')
    if (!col) return null
    const row = await col.findOne({ symbol, candles })
    if (!row) return null
    return { data: row.payload as CachedChartPayload, updatedAt: new Date(row.updated_at as Date) }
  }
  if (!pool) return null
  const { rows } = await pool.query(
    `SELECT payload, updated_at FROM chart_cache WHERE symbol = $1 AND candles = $2 LIMIT 1`,
    [symbol, candles],
  )
  if (!rows.length) return null
  const row = rows[0] as { payload: CachedChartPayload; updated_at: Date }
  return { data: row.payload, updatedAt: new Date(row.updated_at) }
}

export async function writeChartCache(
  symbol: string,
  candles: number,
  data: CachedChartPayload,
): Promise<void> {
  if (isMongo()) {
    const col = mongoCollection('chart_cache')
    if (!col) return
    await col.updateOne(
      { symbol, candles },
      { $set: { symbol, candles, payload: data, updated_at: new Date() } },
      { upsert: true },
    )
    return
  }
  if (!pool) return
  await pool.query(
    `INSERT INTO chart_cache (symbol, candles, payload, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (symbol, candles) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [symbol, candles, JSON.stringify(data)],
  )
}

export async function upsertXstockCatalog(
  items: Array<{ symbol: string; name: string; contract: string; chain: string }>,
): Promise<void> {
  if (items.length === 0) return
  if (isMongo()) {
    const col = mongoCollection('xstock_catalog')
    if (!col) return
    const now = new Date()
    for (const item of items) {
      await col.updateOne(
        { symbol: item.symbol },
        {
          $set: {
            symbol: item.symbol,
            name: item.name,
            contract: item.contract,
            chain: item.chain,
            updated_at: now,
          },
        },
        { upsert: true },
      )
    }
    return
  }
  if (!pool) return
  for (const item of items) {
    await pool.query(
      `INSERT INTO xstock_catalog (symbol, name, contract, chain, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (symbol) DO UPDATE SET
         name = EXCLUDED.name,
         contract = EXCLUDED.contract,
         chain = EXCLUDED.chain,
         updated_at = NOW()`,
      [item.symbol, item.name, item.contract, item.chain],
    )
  }
}
