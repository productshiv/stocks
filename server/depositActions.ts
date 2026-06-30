import { pool, isDbReady } from './db.js'
import { fetchBridgeQuote, isBridgeableDeposit } from './bridge.js'
import { LEGACY_DEPOSIT_SOURCE_CHAINS, resolveBridgeDestChain, TARGET_TRADE_CHAIN } from './chains.js'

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
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function normalizeAction(row: Record<string, unknown>): DepositAction {
  const action = rowToAction(row)
  const destChain = resolveBridgeDestChain({
    sourceChain: action.sourceChain,
    destChain: action.destChain,
  })
  let message = action.message
  if (message?.includes('Solana') || message?.includes('Ethereum')) {
    message = 'Bridge in progress — USDC arriving on BNB Chain (usually 2–10 min)'
  }
  return { ...action, destChain, message }
}

let legacyDestMigrationDone = false

async function migrateLegacyDestChains(): Promise<void> {
  if (legacyDestMigrationDone || !pool || !isDbReady()) return
  legacyDestMigrationDone = true
  await pool.query(
    `UPDATE deposit_actions
     SET dest_chain = $1,
         message = REPLACE(COALESCE(message, ''), 'Solana', 'Ethereum'),
         updated_at = NOW()
     WHERE dest_chain IN ('solana-mainnet', 'base-mainnet')
       AND status != 'completed'`,
    [TARGET_TRADE_CHAIN],
  )
}

export async function listDepositActions(
  evmAddress: string,
  scope: 'trade' | 'all' = 'trade',
): Promise<DepositAction[]> {
  if (!pool || !isDbReady()) return []
  await migrateLegacyDestChains()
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
  if (!pool || !isDbReady()) return null
  if (!isBridgeableDeposit(opts.sourceChain, opts.symbol)) return null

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

  const status: DepositActionStatus = quote ? 'ready' : 'pending'
  const message = opts.sourceChain === TARGET_TRADE_CHAIN
    ? 'Deposit detected — USDC on BNB Chain is ready to trade'
    : `Received on ${opts.sourceChain.replace('-mainnet', '')} — bridge in-app to BNB Chain USDC`

  const { rows } = await pool.query(
    `INSERT INTO deposit_actions (
      evm_address, source_chain, dest_chain, symbol, amount, amount_raw, tx_id,
      action_type, status, bridge_url, message, quote_json
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'bridge', $8, $9, $10, $11)
    RETURNING *`,
    [
      opts.evmAddress.toLowerCase(),
      opts.sourceChain,
      TARGET_TRADE_CHAIN,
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
  if (!pool || !isDbReady()) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'completed', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionFailed(id: number): Promise<void> {
  if (!pool || !isDbReady()) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'failed', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionReady(id: number): Promise<void> {
  if (!pool || !isDbReady()) return
  await pool.query(
    `UPDATE deposit_actions SET status = 'ready', updated_at = NOW() WHERE id = $1`,
    [id],
  )
}

export async function markDepositActionBridging(id: number, sourceTxHash: string | null): Promise<void> {
  if (!pool || !isDbReady()) return
  await pool.query(
    `UPDATE deposit_actions
     SET status = 'bridging',
         bridge_source_tx = $2,
         message = 'Bridge in progress — USDC arriving on BNB Chain (usually 2–10 min)',
         updated_at = NOW()
     WHERE id = $1`,
    [id, sourceTxHash],
  )
}

export async function getDepositAction(id: number, evmAddress: string): Promise<DepositAction | null> {
  if (!pool || !isDbReady()) return null
  const { rows } = await pool.query(
    `SELECT * FROM deposit_actions WHERE id = $1 AND LOWER(evm_address) = LOWER($2) LIMIT 1`,
    [id, evmAddress],
  )
  if (!rows.length) return null
  return normalizeAction(rows[0] as Record<string, unknown>)
}
