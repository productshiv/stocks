import {
  readMarketsCache,
  writeMarketsCache,
  upsertXstockCatalog,
  type CachedMarketRow,
} from './marketCacheDb.js'
import { STOCKS } from './stocks.js'

const MARKETS_REFRESH_MS = Number(process.env.MARKETS_REFRESH_MS ?? 30_000)
const MARKETS_STALE_MS = Number(process.env.MARKETS_STALE_MS ?? 45_000)

let refreshInFlight = false
let lastRefreshAttempt = 0

export type MarketsFetcher = () => Promise<CachedMarketRow[]>

export function startMarketRefreshLoop(fetchFresh: MarketsFetcher): void {
  const run = async (force: boolean) => {
    await refreshMarkets(fetchFresh, force)
  }

  void upsertXstockCatalog(
    STOCKS.filter(s => s.sector === 'xStocks').map(s => ({
      symbol: s.symbol,
      name: s.name,
      contract: s.contract,
      chain: s.chain,
    })),
  ).catch(err => {
    console.warn('[markets] catalog sync failed:', err instanceof Error ? err.message : err)
  })

  void run(true)
  setInterval(() => { void run(true) }, MARKETS_REFRESH_MS)
  console.log(`[markets] Background refresh every ${MARKETS_REFRESH_MS / 1000}s`)
}

export async function refreshMarkets(fetchFresh: MarketsFetcher, force = false): Promise<void> {
  if (refreshInFlight) return
  if (!force) {
    const cached = await readMarketsCache()
    if (cached && Date.now() - cached.updatedAt.getTime() < MARKETS_STALE_MS) return
  }
  if (Date.now() - lastRefreshAttempt < 5_000) return

  refreshInFlight = true
  lastRefreshAttempt = Date.now()
  const t0 = Date.now()
  try {
    const rows = await fetchFresh()
    await writeMarketsCache(rows)
    console.log(`[markets] Refreshed ${rows.length} assets in ${Date.now() - t0}ms`)
  } catch (err) {
    console.warn('[markets] Refresh failed:', err instanceof Error ? err.message : err)
  } finally {
    refreshInFlight = false
  }
}

export async function getMarketsSnapshot(
  fetchFresh: MarketsFetcher,
  memoryFallback: CachedMarketRow[] | null,
): Promise<{ rows: CachedMarketRow[]; updatedAt: string | null; fromCache: boolean }> {
  const cached = await readMarketsCache()
  if (cached) {
    void refreshMarkets(fetchFresh, false)
    return {
      rows: cached.rows,
      updatedAt: cached.updatedAt.toISOString(),
      fromCache: true,
    }
  }

  if (memoryFallback?.length) {
    void refreshMarkets(fetchFresh, true)
    return { rows: memoryFallback, updatedAt: null, fromCache: true }
  }

  const rows = await fetchFresh()
  await writeMarketsCache(rows).catch(() => {})
  return { rows, updatedAt: new Date().toISOString(), fromCache: false }
}
