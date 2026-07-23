import { pool, isDbReady, isMongo, mongoCollection, nextSeq } from './db.js'
import { fetchBridgeQuote, isBridgeableDeposit } from './bridge.js'
import { LEGACY_DEPOSIT_SOURCE_CHAINS, resolveBridgeDestChain, chainById } from './chains.js'
import { getActiveChain } from './appSettings.js'

function activeChainLabel(): string {
  return chainById(getActiveChain())?.label ?? 'the active chain'
}

export type DepositActionStatus = 'pending' | 'quoted' | 'ready' | 'bridging' | 'completed' | 'failed'

export interface DepositAction {
  id: number
  evmAddress: string
  sourceChain: string
  destChain: string
  symbol: string
  amount: string
  amountRaw: string | null
  txId: string | null
  bridgeSourceTx: string | null
  actionType: 'bridge' | 'swap'
  status: DepositActionStatus
  bridgeUrl: string | null
  message: string | null
  createdAt: string
  updatedAt: string
}

function rowToAction(row: Record<string, unknown>): DepositAction {
  return {
    id: Number(row.id),
    evmAddress: String(row.evm_address),
    sourceChain: String(row.source_chain),
    destChain: String(row.dest_chain),
    symbol: String(row.symbol),
    amount: String(row.amount),
    amountRaw: row.amount_raw != null ? String(row.amount_raw) : null,
    txId: row.tx_id != null ? String(row.tx_id) : null,
    bridgeSourceTx: row.bridge_source_tx != null ? String(row.bridge_source_tx) : null,
    actionType: row.action_type as 'bridge' | 'swap',
    status: row.status as DepositActionStatus,
    bridgeUrl: row.bridge_url != null ? String(row.bridge_url) : null,
    message: row.message != null ? String(row.message) : null,
    createdAt: String(row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at),
    updatedAt: String(row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at),
  }
}

function normalizeAction(row: Record<string, unknown>): DepositAction {
  const action = rowToAction(row)
  const destChain = resolveBridgeDestChain({
    sourceChain: action.sourceChain,
    destChain: action.destChain,
    activeChain: getActiveChain(),
  })
  return { ...action, destChain }
}

export async function listDepositActions(
  evmAddress: string,
  scope: 'trade' | 'all' = 'trade',
): Promise<DepositAction[]> {
  if (!isDbReady()) return []
  const addr = evmAddress.toLowerCase()
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return []
    const rows = await col.find({
      evm_address: addr,
      status: { $ne: 'completed' },
    }).sort({ created_at: -1 }).limit(20).toArray()
    const actions = rows.map(r => normalizeAction(r as Record<string, unknown>))
    if (scope === 'all') return actions
    return actions.filter(a => !LEGACY_DEPOSIT_SOURCE_CHAINS.has(a.sourceChain))
  }
  if (!pool) return []
  const { rows } = await pool.query(
    `SELECT * FROM deposit_actions
     WHERE LOWER(evm_address) = LOWER($1) AND status != 'completed'
     ORDER BY created_at DESC LIMIT 20`,
    [evmAddress],
  )
  const actions = rows.map(r => normalizeAction(r as Record<string, unknown>))
  if (scope === 'all') return actions
  return actions.filter(a => !LEGACY_DEPOSIT_SOURCE_CHAINS.has(a.sourceChain))
}

export async function createBridgeAction(opts: {
  evmAddress: string
  sourceChain: string
  symbol: string
  amount: string
  amountRaw: string
  txId: string | null
  contractAddress?: string | null
}): Promise<DepositAction | null> {
  if (!isDbReady()) return null
  if (!isBridgeableDeposit(opts.sourceChain, opts.symbol)) return null

  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return null
    if (opts.txId) {
      const existing = await col.findOne({ tx_id: opts.txId, source_chain: opts.sourceChain })
      if (existing) return null
    }
    const quote = await fetchBridgeQuote({
      sourceChain: opts.sourceChain,
      symbol: opts.symbol,
      amountRaw: opts.amountRaw,
      fromAddress: opts.evmAddress,
      contractAddress: opts.contractAddress,
    })
    const activeChain = getActiveChain()
    const status: DepositActionStatus = quote ? 'ready' : 'pending'
    const message = opts.sourceChain === activeChain
      ? `Deposit detected — USDC on ${activeChainLabel()} is ready to trade`
      : `Received on ${opts.sourceChain.replace('-mainnet', '')} — bridge in-app to ${activeChainLabel()} USDC`
    const now = new Date()
    const id = await nextSeq('deposit_actions')
    const doc = {
      id,
      evm_address: opts.evmAddress.toLowerCase(),
      source_chain: opts.sourceChain,
      dest_chain: activeChain,
      symbol: opts.symbol,
      amount: opts.amount,
      amount_raw: opts.amountRaw,
      tx_id: opts.txId,
      action_type: 'bridge',
      status,
      bridge_url: quote?.bridgeUrl ?? null,
      message,
      quote_json: quote?.quote ?? null,
      bridge_source_tx: null,
      created_at: now,
      updated_at: now,
    }
    await col.insertOne(doc)
    return rowToAction(doc as Record<string, unknown>)
  }

  if (!pool) return null
  const existing = await pool.query(
    `SELECT id FROM deposit_actions
     WHERE tx_id = $1 AND source_chain = $2 LIMIT 1`,
    [opts.txId, opts.sourceChain],
  )
  if (existing.rows.length > 0) return null

  const quote = await fetchBridgeQuote({
    sourceChain: opts.sourceChain,
    symbol: opts.symbol,
    amountRaw: opts.amountRaw,
    fromAddress: opts.evmAddress,
    contractAddress: opts.contractAddress,
  })

  const activeChain = getActiveChain()
  const status: DepositActionStatus = quote ? 'ready' : 'pending'
  const message = opts.sourceChain === activeChain
    ? `Deposit detected — USDC on ${activeChainLabel()} is ready to trade`
    : `Received on ${opts.sourceChain.replace('-mainnet', '')} — bridge in-app to ${activeChainLabel()} USDC`

  const { rows } = await pool.query(
    `INSERT INTO deposit_actions (
      evm_address, source_chain, dest_chain, symbol, amount, amount_raw, tx_id,
      action_type, status, bridge_url, message, quote_json
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'bridge', $8, $9, $10, $11)
    RETURNING *`,
    [
      opts.evmAddress.toLowerCase(),
      opts.sourceChain,
      activeChain,
      opts.symbol,
      opts.amount,
      opts.amountRaw,
      opts.txId,
      status,
      quote?.bridgeUrl ?? null,
      message,
      quote?.quote ? JSON.stringify(quote.quote) : null,
    ],
  )

  return rowToAction(rows[0] as Record<string, unknown>)
}

export async function markDepositActionCompleted(id: number): Promise<void> {
  if (!isDbReady()) return
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return
    await col.updateOne({ id }, { $set: { status: 'completed', updated_at: new Date() } })
    return
  }
  if (!pool) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'completed', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionFailed(id: number): Promise<void> {
  if (!isDbReady()) return
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return
    await col.updateOne({ id }, { $set: { status: 'failed', updated_at: new Date() } })
    return
  }
  if (!pool) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'failed', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionReady(id: number): Promise<void> {
  if (!isDbReady()) return
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return
    await col.updateOne({ id }, { $set: { status: 'ready', updated_at: new Date() } })
    return
  }
  if (!pool) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'ready', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionBridging(id: number, sourceTxHash: string | null): Promise<void> {
  if (!isDbReady()) return
  const message = `Bridge in progress — USDC arriving on ${activeChainLabel()} (usually 2–10 min)`
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return
    await col.updateOne({
      id,
    }, {
      $set: {
        status: 'bridging',
        bridge_source_tx: sourceTxHash,
        message,
        updated_at: new Date(),
      },
    })
    return
  }
  if (!pool) return
  await pool.query(
    `UPDATE deposit_actions
     SET status = 'bridging',
         bridge_source_tx = $2,
         message = $3,
         updated_at = NOW()
     WHERE id = $1`,
    [id, sourceTxHash, message],
  )
}

export async function getDepositAction(id: number, evmAddress: string): Promise<DepositAction | null> {
  if (!isDbReady()) return null
  const addr = evmAddress.toLowerCase()
  if (isMongo()) {
    const col = mongoCollection('deposit_actions')
    if (!col) return null
    const row = await col.findOne({ id, evm_address: addr })
    if (!row) return null
    return normalizeAction(row as Record<string, unknown>)
  }
  if (!pool) return null
  const { rows } = await pool.query(
    `SELECT * FROM deposit_actions WHERE id = $1 AND LOWER(evm_address) = LOWER($2) LIMIT 1`,
    [id, evmAddress],
  )
  if (!rows.length) return null
  return normalizeAction(rows[0] as Record<string, unknown>)
}
