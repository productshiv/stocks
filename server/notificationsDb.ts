import { pool, isDbReady } from './db.js'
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

export async function persistNotification(
  n: Omit<StoredNotification, 'id' | 'read' | 'createdAt'> & { id: string; read: boolean; createdAt: string },
): Promise<void> {
  if (!pool || !isDbReady()) return
  const addr = n.address.startsWith('0x') ? n.address.toLowerCase() : n.address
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
  if (!pool || !isDbReady()) return []
  const normalized = addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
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
  if (!pool || !isDbReady()) return
  const normalized = addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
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
  if (!pool || !isDbReady()) return 0
  const normalized = addresses.map(a => (a.startsWith('0x') ? a.toLowerCase() : a))
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c FROM wallet_notifications
     WHERE LOWER(address) = ANY($1::text[]) AND read = false`,
    [normalized],
  )
  return Number(rows[0]?.c ?? 0)
}
