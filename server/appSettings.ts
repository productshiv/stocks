import { pool, isDbReady } from './db.js'

/**
 * App-wide, admin-controlled settings persisted in Postgres and cached in-memory.
 * The primary setting is `active_chain` — the chain the whole app trades / withdraws /
 * bridges to. Changing it in Admin propagates to every user (server reads the cache
 * per-request; the frontend fetches it from /api/config on load).
 */

export const SUPPORTED_ACTIVE_CHAINS = ['ethereum-mainnet', 'solana-mainnet', 'bsc-mainnet'] as const
export type ActiveChain = typeof SUPPORTED_ACTIVE_CHAINS[number]

export const DEFAULT_ACTIVE_CHAIN: ActiveChain = 'ethereum-mainnet'

const ACTIVE_CHAIN_KEY = 'active_chain'
const PREVIOUS_ACTIVE_CHAIN_KEY = 'previous_active_chain'
const ACTIVE_CHAIN_CHANGED_AT_KEY = 'active_chain_changed_at'
const COMMISSION_RATE_KEY = 'commission_rate_pct'
const COMMISSION_WALLET_KEY = 'commission_wallet'

/** Default brokerage commission on buys, as a percentage of the USDC amount. */
export const DEFAULT_COMMISSION_PCT = 0.5
/** Guardrail: never charge more than this (protects against fat-finger admin input). */
export const MAX_COMMISSION_PCT = 10

interface SettingsCache {
  activeChain: ActiveChain
  previousActiveChain: ActiveChain | null
  activeChainChangedAt: string | null
  commissionRatePct: number
  commissionWallet: string
}

let cache: SettingsCache = {
  activeChain: DEFAULT_ACTIVE_CHAIN,
  previousActiveChain: null,
  activeChainChangedAt: null,
  commissionRatePct: DEFAULT_COMMISSION_PCT,
  commissionWallet: '',
}

function clampCommissionPct(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.min(value, MAX_COMMISSION_PCT)
}

const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/
function normalizeWallet(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim()
  return EVM_ADDRESS_RE.test(trimmed) ? trimmed : ''
}

export function isSupportedActiveChain(chain: string): chain is ActiveChain {
  return (SUPPORTED_ACTIVE_CHAINS as readonly string[]).includes(chain)
}

/** Create the settings table (called from initDb). */
export async function initAppSettingsTable(): Promise<void> {
  if (!pool) return
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
}

async function readSetting(key: string): Promise<string | null> {
  if (!pool) return null
  const { rows } = await pool.query<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = $1',
    [key],
  )
  return rows[0]?.value ?? null
}

async function writeSetting(key: string, value: string, updatedBy?: string | null): Promise<void> {
  if (!pool) return
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_by, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, value, updatedBy ?? null],
  )
}

/** Load persisted settings into the in-memory cache. Safe to call when DB is unavailable. */
export async function loadAppSettings(): Promise<void> {
  if (!isDbReady()) return
  try {
    const [active, previous, changedAt, commissionRate, commissionWallet] = await Promise.all([
      readSetting(ACTIVE_CHAIN_KEY),
      readSetting(PREVIOUS_ACTIVE_CHAIN_KEY),
      readSetting(ACTIVE_CHAIN_CHANGED_AT_KEY),
      readSetting(COMMISSION_RATE_KEY),
      readSetting(COMMISSION_WALLET_KEY),
    ])
    cache = {
      activeChain: active && isSupportedActiveChain(active) ? active : DEFAULT_ACTIVE_CHAIN,
      previousActiveChain: previous && isSupportedActiveChain(previous) ? previous : null,
      activeChainChangedAt: changedAt,
      commissionRatePct: commissionRate != null ? clampCommissionPct(Number(commissionRate)) : DEFAULT_COMMISSION_PCT,
      commissionWallet: normalizeWallet(commissionWallet),
    }
    console.log(`[settings] Active chain: ${cache.activeChain}${cache.previousActiveChain ? ` (was ${cache.previousActiveChain})` : ''}`)
    console.log(`[settings] Commission: ${cache.commissionRatePct}%${cache.commissionWallet ? ` → ${cache.commissionWallet}` : ' (no wallet — disabled)'}`)
  } catch (err) {
    console.warn('[settings] Failed to load app settings:', err instanceof Error ? err.message : err)
  }
}

/** Current app-wide active chain (synchronous — reads cache). */
export function getActiveChain(): ActiveChain {
  return cache.activeChain
}

/** The chain that was active immediately before the latest change (for auto-bridge). */
export function getPreviousActiveChain(): ActiveChain | null {
  return cache.previousActiveChain
}

export function getActiveChainChangedAt(): string | null {
  return cache.activeChainChangedAt
}

/** Default bridge / withdraw destination — the active chain. */
export function getBridgeWithdrawDest(): ActiveChain {
  return cache.activeChain
}

/** Brokerage commission rate on buys, as a percentage of the USDC amount (e.g. 0.5). */
export function getCommissionRatePct(): number {
  return cache.commissionRatePct
}

/** Commission rate in basis points (0.5% → 50). */
export function getCommissionBps(): number {
  return Math.round(cache.commissionRatePct * 100)
}

/** Wallet that receives brokerage commissions. Empty string when unset (commission disabled). */
export function getCommissionWallet(): string {
  return cache.commissionWallet
}

export interface AppSettingsSnapshot {
  activeChain: ActiveChain
  previousActiveChain: ActiveChain | null
  activeChainChangedAt: string | null
  supportedChains: readonly string[]
  /** Commission rate on buys as a percentage (public — shown to users in the trade UI). */
  commissionRatePct: number
}

export function getAppSettings(): AppSettingsSnapshot {
  return {
    activeChain: cache.activeChain,
    previousActiveChain: cache.previousActiveChain,
    activeChainChangedAt: cache.activeChainChangedAt,
    supportedChains: SUPPORTED_ACTIVE_CHAINS,
    // Public rate reflects what's actually charged: 0 when no receiving wallet is set,
    // so the trade UI never advertises a fee that isn't being collected.
    commissionRatePct: cache.commissionWallet ? cache.commissionRatePct : 0,
  }
}

export interface AdminAppSettingsSnapshot extends AppSettingsSnapshot {
  /** Commission-receiving wallet — admin-only (never exposed on the public config). */
  commissionWallet: string
}

export function getAdminAppSettings(): AdminAppSettingsSnapshot {
  return {
    activeChain: cache.activeChain,
    previousActiveChain: cache.previousActiveChain,
    activeChainChangedAt: cache.activeChainChangedAt,
    supportedChains: SUPPORTED_ACTIVE_CHAINS,
    // Admin sees the raw configured rate (for editing), plus the receiving wallet.
    commissionRatePct: cache.commissionRatePct,
    commissionWallet: cache.commissionWallet,
  }
}

/**
 * Update the brokerage commission rate and receiving wallet. An empty/invalid wallet
 * disables commission collection. Rate is clamped to [0, MAX_COMMISSION_PCT].
 */
export async function setCommissionSettings(
  opts: { ratePct: number; wallet: string },
  updatedBy?: string | null,
): Promise<AdminAppSettingsSnapshot> {
  const ratePct = clampCommissionPct(opts.ratePct)
  const wallet = normalizeWallet(opts.wallet)
  await writeSetting(COMMISSION_RATE_KEY, String(ratePct), updatedBy)
  await writeSetting(COMMISSION_WALLET_KEY, wallet, updatedBy)
  cache = { ...cache, commissionRatePct: ratePct, commissionWallet: wallet }
  console.log(`[settings] Commission set to ${ratePct}%${wallet ? ` → ${wallet}` : ' (disabled)'} by ${updatedBy ?? 'unknown'}`)
  return getAdminAppSettings()
}

/**
 * Change the app-wide active chain. Records the outgoing chain as `previous_active_chain`
 * so clients can auto-bridge balances from it. No-op (returns current) if unchanged.
 */
export async function setActiveChain(chain: string, updatedBy?: string | null): Promise<AppSettingsSnapshot> {
  if (!isSupportedActiveChain(chain)) {
    throw new Error(`Unsupported active chain: ${chain}`)
  }
  if (chain === cache.activeChain) {
    return getAppSettings()
  }
  const previous = cache.activeChain
  const changedAt = new Date().toISOString()
  await writeSetting(ACTIVE_CHAIN_KEY, chain, updatedBy)
  await writeSetting(PREVIOUS_ACTIVE_CHAIN_KEY, previous, updatedBy)
  await writeSetting(ACTIVE_CHAIN_CHANGED_AT_KEY, changedAt, updatedBy)
  cache = { activeChain: chain, previousActiveChain: previous, activeChainChangedAt: changedAt }
  console.log(`[settings] Active chain changed ${previous} → ${chain} by ${updatedBy ?? 'unknown'}`)
  return getAppSettings()
}

/**
 * Resolve the bridge/withdraw destination for a given source, honoring the active chain.
 * Kept here (not in chains.ts) so chains.ts stays dependency-free.
 */
export function resolveActiveBridgeDest(sourceChain: string, requestedDest?: string | null): ActiveChain {
  const dest = requestedDest?.trim()
  if (dest && isSupportedActiveChain(dest)) return dest
  return cache.activeChain
}
