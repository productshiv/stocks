import { pool, isDbReady } from './db.js'
import { STOCK_SYMBOLS } from './stocks.js'

export async function listWatchlist(userId: string): Promise<string[]> {
  if (!pool || !isDbReady()) return []
  const { rows } = await pool.query<{ symbol: string }>(
    'SELECT symbol FROM watchlist_items WHERE user_id = $1 ORDER BY created_at ASC',
    [userId],
  )
  return rows.map(r => r.symbol)
}

export async function addWatchlistItem(userId: string, symbol: string): Promise<void> {
  if (!pool || !isDbReady()) throw new Error('Database not available')
  if (!STOCK_SYMBOLS.has(symbol)) throw new Error('Unknown symbol')

  await pool.query(
    `INSERT INTO watchlist_items (user_id, symbol) VALUES ($1, $2)
     ON CONFLICT (user_id, symbol) DO NOTHING`,
    [userId, symbol],
  )
}

export async function removeWatchlistItem(userId: string, symbol: string): Promise<void> {
  if (!pool || !isDbReady()) throw new Error('Database not available')
  await pool.query(
    'DELETE FROM watchlist_items WHERE user_id = $1 AND symbol = $2',
    [userId, symbol],
  )
}
