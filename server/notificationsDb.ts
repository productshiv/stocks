import { pool, isDbReady, isMongo, mongoCollection } from './db.js'
import type { StoredNotification } from './notificationStore.js'

function rowToNotification(row: Record<string, unknown>): StoredNotification {
  return {
    id: String(row.id),
    address: String(row.address),
    kind: row.kind as StoredNotification['kind'],
    title: String(row.title),
    message: String(row.message),
    symbol: String(row.symbol),
    amount: String(row.amount),
    amountRaw: row.amount_raw != null ? String(row.amount_raw) : null,
    txId: row.tx_id != null ? String(row.tx_id) : null,
    chain: String(row.chain),
    contractAddress: row.contract_address != null ? String(row.contract_address) : null,
    read: Boolean(row.read),
    createdAt: new Date(String(row.created_at)).toISOString(),
  }
}

function normalizeAddrs(addresses: string[]): string[] {
  return addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
}

export async function persistNotification(
  n: Omit<StoredNotification, 'id' | 'read' | 'createdAt'> & { id: string; read: boolean; createdAt: string },
): Promise<void> {
  if (!isDbReady()) return
  const addr = n.address.startsWith('0x') ? n.address.toLowerCase() : n.address
  if (isMongo()) {
    const col = mongoCollection('wallet_notifications')
    if (!col) return
    await col.updateOne(
      { id: n.id },
      {
        $setOnInsert: {
          id: n.id,
          address: addr,
          kind: n.kind,
          title: n.title,
          message: n.message,
          symbol: n.symbol,
          amount: n.amount,
          amount_raw: n.amountRaw,
          tx_id: n.txId,
          chain: n.chain,
          contract_address: n.contractAddress,
          read: n.read,
          created_at: new Date(n.createdAt),
        },
      },
      { upsert: true },
    )
    return
  }
  if (!pool) return
  await pool.query(
    `INSERT INTO wallet_notifications (
      id, address, kind, title, message, symbol, amount, amount_raw, tx_id, chain, contract_address, read, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    ON CONFLICT (id) DO NOTHING`,
    [
      n.id, addr, n.kind, n.title, n.message, n.symbol, n.amount,
      n.amountRaw, n.txId, n.chain, n.contractAddress, n.read, n.createdAt,
    ],
  )
}

export async function listNotifications(addresses: string[], since?: string): Promise<StoredNotification[]> {
  if (!isDbReady()) return []
  const normalized = normalizeAddrs(addresses)
  if (isMongo()) {
    const col = mongoCollection('wallet_notifications')
    if (!col) return []
    const filter: Record<string, unknown> = { address: { $in: normalized } }
    if (since) filter.created_at = { $gt: new Date(since) }
    const rows = await col.find(filter).sort({ created_at: -1 }).limit(50).toArray()
    return rows.map(r => rowToNotification(r as Record<string, unknown>))
  }
  if (!pool) return []
  const params: unknown[] = [normalized]
  let sinceClause = ''
  if (since) {
    sinceClause = ' AND created_at > $2'
    params.push(since)
  }
  const { rows } = await pool.query(
    `SELECT * FROM wallet_notifications
     WHERE LOWER(address) = ANY($1::text[])${sinceClause}
     ORDER BY created_at DESC
     LIMIT 50`,
    params,
  )
  return rows.map(r => rowToNotification(r as Record<string, unknown>))
}

export async function markNotificationsReadDb(addresses: string[], ids?: string[]): Promise<void> {
  if (!isDbReady()) return
  const normalized = normalizeAddrs(addresses)
  if (isMongo()) {
    const col = mongoCollection('wallet_notifications')
    if (!col) return
    const filter: Record<string, unknown> = { address: { $in: normalized } }
    if (ids?.length) filter.id = { $in: ids }
    await col.updateMany(filter, { $set: { read: true } })
    return
  }
  if (!pool) return
  if (ids?.length) {
    await pool.query(
      `UPDATE wallet_notifications SET read = true
       WHERE LOWER(address) = ANY($1::text[]) AND id = ANY($2::text[])`,
      [normalized, ids],
    )
  } else {
    await pool.query(
      `UPDATE wallet_notifications SET read = true WHERE LOWER(address) = ANY($1::text[])`,
      [normalized],
    )
  }
}

export async function unreadCountDb(addresses: string[]): Promise<number> {
  if (!isDbReady()) return 0
  const normalized = normalizeAddrs(addresses)
  if (isMongo()) {
    const col = mongoCollection('wallet_notifications')
    if (!col) return 0
    return col.countDocuments({ address: { $in: normalized }, read: false })
  }
  if (!pool) return 0
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c FROM wallet_notifications
     WHERE LOWER(address) = ANY($1::text[]) AND read = false`,
    [normalized],
  )
  return Number(rows[0]?.c ?? 0)
}
