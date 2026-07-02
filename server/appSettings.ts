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

interface SettingsCache {
  activeChain: ActiveChain
  previousActiveChain: ActiveChain | null
  activeChainChangedAt: string | null
}

let cache: SettingsCache = {
  activeChain: DEFAULT_ACTIVE_CHAIN,
  previousActiveChain: null,
  activeChainChangedAt: null,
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
    const [active, previous, changedAt] = await Promise.all([
      readSetting(ACTIVE_CHAIN_KEY),
      readSetting(PREVIOUS_ACTIVE_CHAIN_KEY),
      readSetting(ACTIVE_CHAIN_CHANGED_AT_KEY),
    ])
    cache = {
      activeChain: active && isSupportedActiveChain(active) ? active : DEFAULT_ACTIVE_CHAIN,
      previousActiveChain: previous && isSupportedActiveChain(previous) ? previous : null,
      activeChainChangedAt: changedAt,
    }
    console.log(`[settings] Active chain: ${cache.activeChain}${cache.previousActiveChain ? ` (was ${cache.previousActiveChain})` : ''}`)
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

export interface AppSettingsSnapshot {
  activeChain: ActiveChain
  previousActiveChain: ActiveChain | null
  activeChainChangedAt: string | null
  supportedChains: readonly string[]
}

export function getAppSettings(): AppSettingsSnapshot {
  return {
    activeChain: cache.activeChain,
    previousActiveChain: cache.previousActiveChain,
    activeChainChangedAt: cache.activeChainChangedAt,
    supportedChains: SUPPORTED_ACTIVE_CHAINS,
  }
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
