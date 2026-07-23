import { pool, isDbReady, isMongo, mongoCollection } from './db.js'
import { STOCK_SYMBOLS } from './stocks.js'

export async function listWatchlist(userId: string): Promise<string[]> {
  if (!isDbReady()) return []
  if (isMongo()) {
    const col = mongoCollection<{ user_id: string; symbol: string; created_at: Date }>('watchlist_items')
    if (!col) return []
    const rows = await col.find({ user_id: userId }).sort({ created_at: 1 }).toArray()
    return rows.map(r => r.symbol)
  }
  if (!pool) return []
  const { rows } = await pool.query<{ symbol: string }>(
    'SELECT symbol FROM watchlist_items WHERE user_id = $1 ORDER BY created_at ASC',
    [userId],
  )
  return rows.map(r => r.symbol)
}

export async function addWatchlistItem(userId: string, symbol: string): Promise<void> {
  if (!isDbReady()) throw new Error('Database not available')
  if (!STOCK_SYMBOLS.has(symbol)) throw new Error('Unknown symbol')

  if (isMongo()) {
    const col = mongoCollection('watchlist_items')
    if (!col) throw new Error('Database not available')
    await col.updateOne(
      { user_id: userId, symbol },
      { $setOnInsert: { user_id: userId, symbol, created_at: new Date() } },
      { upsert: true },
    )
    return
  }
  if (!pool) throw new Error('Database not available')
  await pool.query(
    `INSERT INTO watchlist_items (user_id, symbol) VALUES ($1, $2)
     ON CONFLICT (user_id, symbol) DO NOTHING`,
    [userId, symbol],
  )
}

export async function removeWatchlistItem(userId: string, symbol: string): Promise<void> {
  if (!isDbReady()) throw new Error('Database not available')
  if (isMongo()) {
    const col = mongoCollection('watchlist_items')
    if (!col) throw new Error('Database not available')
    await col.deleteOne({ user_id: userId, symbol })
    return
  }
  if (!pool) throw new Error('Database not available')
  await pool.query(
    'DELETE FROM watchlist_items WHERE user_id = $1 AND symbol = $2',
    [userId, symbol],
  )
}
