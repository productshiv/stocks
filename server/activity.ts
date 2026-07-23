import { pool, isDbReady, isMongo, mongoCollection, nextSeq } from './db.js'

/**
 * Persisted activity ledger — a durable record of every trade, commission, and transfer.
 * Swap jobs themselves are in-memory with a short TTL, so without this ledger a completed
 * trade's result vanishes after ~15 min (which surfaced as buys "returning nothing").
 * This table is the source of truth for the user Activity tab and the admin activity view.
 */

export type ActivityType = 'buy' | 'sell' | 'commission' | 'deposit' | 'withdraw'
export type ActivityStatus = 'pending' | 'confirmed' | 'failed'

export interface ActivityEvent {
  id: number
  walletAddress: string
  userId: string | null
  chain: string
  type: ActivityType
  status: ActivityStatus
  symbol: string | null
  tokenContract: string | null
  /** Human amount of the primary asset moved (shares for stocks, tokens for crypto). */
  amount: string | null
  /** USD value of the trade, when known. */
  usdValue: string | null
  txHash: string | null
  meta: Record<string, unknown> | null
  createdAt: string
}

export interface ActivityDraft {
  walletAddress: string
  userId?: string | null
  chain: string
  type: ActivityType
  status?: ActivityStatus
  symbol?: string | null
  tokenContract?: string | null
  amount?: string | null
  usdValue?: string | null
  txHash?: string | null
  meta?: Record<string, unknown> | null
}

export async function initActivityTable(): Promise<void> {
  if (isMongo()) return // indexes in db.ts
  if (!pool) return
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activity_events (
      id SERIAL PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      user_id TEXT,
      chain TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed',
      symbol TEXT,
      token_contract TEXT,
      amount TEXT,
      usd_value TEXT,
      tx_hash TEXT,
      meta JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS activity_events_wallet_idx
    ON activity_events (LOWER(wallet_address), created_at DESC)
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS activity_events_type_idx
    ON activity_events (type, created_at DESC)
  `)
}

interface ActivityRow {
  id: number
  wallet_address: string
  user_id: string | null
  chain: string
  type: string
  status: string
  symbol: string | null
  token_contract: string | null
  amount: string | null
  usd_value: string | null
  tx_hash: string | null
  meta: Record<string, unknown> | null
  created_at: Date
}

function rowToEvent(row: ActivityRow): ActivityEvent {
  return {
    id: row.id,
    walletAddress: row.wallet_address,
    userId: row.user_id,
    chain: row.chain,
    type: row.type as ActivityType,
    status: row.status as ActivityStatus,
    symbol: row.symbol,
    tokenContract: row.token_contract,
    amount: row.amount,
    usdValue: row.usd_value,
    txHash: row.tx_hash,
    meta: row.meta,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  }
}

/**
 * Insert an activity event. Best-effort — never throws (activity logging must not break a
 * trade). Returns the new row id, or null when the DB is unavailable or the insert fails.
 */
export async function recordActivity(draft: ActivityDraft): Promise<number | null> {
  if (!isDbReady()) return null
  try {
    if (isMongo()) {
      const col = mongoCollection('activity_events')
      if (!col) return null
      const id = await nextSeq('activity_events')
      await col.insertOne({
        id,
        wallet_address: draft.walletAddress.toLowerCase().startsWith('0x')
          ? draft.walletAddress.toLowerCase()
          : draft.walletAddress,
        user_id: draft.userId ?? null,
        chain: draft.chain,
        type: draft.type,
        status: draft.status ?? 'confirmed',
        symbol: draft.symbol ?? null,
        token_contract: draft.tokenContract ?? null,
        amount: draft.amount ?? null,
        usd_value: draft.usdValue ?? null,
        tx_hash: draft.txHash ?? null,
        meta: draft.meta ?? null,
        created_at: new Date(),
      })
      return id
    }
    if (!pool) return null
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO activity_events
        (wallet_address, user_id, chain, type, status, symbol, token_contract, amount, usd_value, tx_hash, meta)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        draft.walletAddress,
        draft.userId ?? null,
        draft.chain,
        draft.type,
        draft.status ?? 'confirmed',
        draft.symbol ?? null,
        draft.tokenContract ?? null,
        draft.amount ?? null,
        draft.usdValue ?? null,
        draft.txHash ?? null,
        draft.meta ? JSON.stringify(draft.meta) : null,
      ],
    )
    return rows[0]?.id ?? null
  } catch (err) {
    console.warn('[activity] record failed:', err instanceof Error ? err.message : err)
    return null
  }
}

/** Update an existing activity event's status / tx hash (e.g. pending → confirmed). */
export async function updateActivity(
  id: number,
  patch: { status?: ActivityStatus; txHash?: string | null; amount?: string | null; usdValue?: string | null },
): Promise<void> {
  if (!isDbReady()) return
  try {
    if (isMongo()) {
      const col = mongoCollection('activity_events')
      if (!col) return
      const $set: Record<string, unknown> = {}
      if (patch.status != null) $set.status = patch.status
      if (patch.txHash !== undefined) $set.tx_hash = patch.txHash
      if (patch.amount !== undefined) $set.amount = patch.amount
      if (patch.usdValue !== undefined) $set.usd_value = patch.usdValue
      if (Object.keys($set).length === 0) return
      await col.updateOne({ id }, { $set })
      return
    }
    if (!pool) return
    await pool.query(
      `UPDATE activity_events
       SET status = COALESCE($2, status),
           tx_hash = COALESCE($3, tx_hash),
           amount = COALESCE($4, amount),
           usd_value = COALESCE($5, usd_value)
       WHERE id = $1`,
      [id, patch.status ?? null, patch.txHash ?? null, patch.amount ?? null, patch.usdValue ?? null],
    )
  } catch (err) {
    console.warn('[activity] update failed:', err instanceof Error ? err.message : err)
  }
}

/** Recent activity for a single wallet (user Activity tab). */
export async function fetchActivityByWallet(walletAddress: string, limit = 50): Promise<ActivityEvent[]> {
  if (!isDbReady()) return []
  const addr = walletAddress.startsWith('0x') ? walletAddress.toLowerCase() : walletAddress
  if (isMongo()) {
    const col = mongoCollection('activity_events')
    if (!col) return []
    const rows = await col.find({ wallet_address: addr }).sort({ created_at: -1 }).limit(limit).toArray()
    return rows.map(r => rowToEvent(r as unknown as ActivityRow))
  }
  if (!pool) return []
  const { rows } = await pool.query<ActivityRow>(
    `SELECT * FROM activity_events
     WHERE LOWER(wallet_address) = LOWER($1)
     ORDER BY created_at DESC
     LIMIT $2`,
    [walletAddress, limit],
  )
  return rows.map(rowToEvent)
}

/** Recent activity across all users, optionally filtered by type (admin Activity tab). */
export async function fetchAllActivity(opts: { type?: ActivityType; limit?: number } = {}): Promise<ActivityEvent[]> {
  if (!isDbReady()) return []
  const limit = opts.limit ?? 100
  if (isMongo()) {
    const col = mongoCollection('activity_events')
    if (!col) return []
    const filter = opts.type ? { type: opts.type } : {}
    const rows = await col.find(filter).sort({ created_at: -1 }).limit(limit).toArray()
    return rows.map(r => rowToEvent(r as unknown as ActivityRow))
  }
  if (!pool) return []
  if (opts.type) {
    const { rows } = await pool.query<ActivityRow>(
      `SELECT * FROM activity_events WHERE type = $1 ORDER BY created_at DESC LIMIT $2`,
      [opts.type, limit],
    )
    return rows.map(rowToEvent)
  }
  const { rows } = await pool.query<ActivityRow>(
    `SELECT * FROM activity_events ORDER BY created_at DESC LIMIT $1`,
    [limit],
  )
  return rows.map(rowToEvent)
}

/** Aggregate commission totals per chain (admin summary). */
export async function fetchCommissionSummary(): Promise<{ chain: string; count: number; totalUsd: string }[]> {
  if (!isDbReady()) return []
  if (isMongo()) {
    const col = mongoCollection('activity_events')
    if (!col) return []
    const rows = await col.aggregate<{ _id: string; count: number; total_usd: number }>([
      { $match: { type: 'commission', status: 'confirmed' } },
      {
        $group: {
          _id: '$chain',
          count: { $sum: 1 },
          total_usd: {
            $sum: {
              $convert: {
                input: '$usd_value',
                to: 'double',
                onError: 0,
                onNull: 0,
              },
            },
          },
        },
      },
      { $sort: { total_usd: -1 } },
    ]).toArray()
    return rows.map(r => ({
      chain: r._id,
      count: r.count,
      totalUsd: String(r.total_usd ?? 0),
    }))
  }
  if (!pool) return []
  const { rows } = await pool.query<{ chain: string; count: string; total_usd: string | null }>(
    `SELECT chain, COUNT(*)::text AS count,
            COALESCE(SUM(NULLIF(usd_value, '')::numeric), 0)::text AS total_usd
     FROM activity_events
     WHERE type = 'commission' AND status = 'confirmed'
     GROUP BY chain
     ORDER BY total_usd DESC`,
  )
  return rows.map(r => ({ chain: r.chain, count: Number(r.count), totalUsd: r.total_usd ?? '0' }))
}
