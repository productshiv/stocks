import express from 'express'
import cors from 'cors'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import './loadEnv.js'
import { TatumWalletsSdk, WalletChain } from '@tatumio/wallet-sdk'
import { z } from 'zod'
import { walletStore } from './walletStore.js'
import { extractAddresses } from './walletAddresses.js'
import {
  syncWalletClientsOnStartup,
  ensureWalletRecord,
  resolveClientSigningToken,
  rehydrateClientFromTatum,
} from './walletRehydrate.js'
import { notificationStore } from './notificationStore.js'
import { registerNotificationStream } from './notificationHub.js'
import { registerAgentRoutes } from './agent/routes.js'
import { loadAgentTokens } from './agent/tokens.js'
import { loadSubAgentProfiles } from './agent/profiles.js'
import { loadHederaWallets } from './integrations/hederaWallet.js'
import { ensureAgentSubname } from './integrations/ensSubnames.js'
import { createDepositSubscriptions, createAllDepositSubscriptions, parseWebhookNotification, extractChainFromPayload, normalizeWebhookPayload, type WebhookPayload } from './tatumNotifications.js'
import { createBridgeAction, listDepositActions, getDepositAction } from './depositActions.js'
import { reconcileDepositActions, checkLocalBridgeProgress } from './depositReconcile.js'
import { walletAaStatus } from './walletAa.js'
import { deleteAllWalletClients, completeAllDepositActions, listAllWalletClients, fetchActiveWalletByUser, markWalletActive, primaryEvmAddress, primarySolanaAddress } from './walletClients.js'
import { requireAdmin, adminEmailFromHeader } from './adminAuth.js'
import { grantAdmin, isAdminEmail, listAdmins, revokeAdmin, ensureBootstrapAdmin } from './admins.js'
import { withTimeout } from './timeout.js'
import {
  importDriveBackupToVault,
  listVaultEntries,
  parseDriveBackupMeta,
  snapshotDbClientsToVault,
  walletClientSummary,
} from './adminWalletVault.js'
import { fetchBridgeExecutableQuote, publicBridgeQuotePayload, isInAppBridgeable, resolveBridgeExecuteQuote } from './bridge.js'
import { runBridgeSignInBackground } from './bridgeExecute.js'
import { linkSolanaToEvm, evmForSolana, loadWalletLinks } from './walletLinks.js'
import { enableTatumWebhookHmac, verifyWebhookDigest } from './webhookHmac.js'
import {
  fetchContractRatesBatch,
  fetchSymbolRatesBatch,
  fetchPriceChangeBatch,
  fetchOhlcvCloses,
} from './tatumRates.js'
import { fetchYahooChange24h, fetchYahooStockChart } from './yahooStocks.js'
import { STOCKS, stockTicker } from './stocks.js'
import {
  getTradableCatalog,
  tradableStockBySymbol,
  underlyingTicker,
  isTokenizedStockSector,
} from './tradableCatalog.js'
import { initDb, isDbReady, getDbBackend } from './db.js'
import { listWatchlist, addWatchlistItem, removeWatchlistItem } from './watchlist.js'
import { EVM_DEPOSIT_CHAIN_IDS, PORTFOLIO_EVM_CHAINS, SOLANA_MAINNET } from './chains.js'
import {
  getActiveChain,
  getAppSettings,
  getAdminAppSettings,
  setActiveChain,
  setCommissionSettings,
  loadAppSettings,
  SUPPORTED_ACTIVE_CHAINS,
  MAX_COMMISSION_PCT,
} from './appSettings.js'
import { computeBuyCommission } from './commission.js'
import { recordActivity, fetchActivityByWallet, fetchAllActivity, fetchCommissionSummary, type ActivityEvent } from './activity.js'
import { fetchStockProfile } from './yahooProfile.js'
import { fetchBestVenueSwapQuoteWithDeadline, resolveSwapExecuteQuote, type SwapProviderId } from './swap.js'
import { alternateVenuesForContract, venueForContract } from './venues.js'
import { publicSwapQuotePayload, normalizeSwapTransaction, formatRawAmount } from './swapNormalize.js'
import { fetchSolanaSwapQuote, publicSolanaSwapQuotePayload } from './solanaSwap.js'
import { runSolanaSwapSignInBackground } from './solanaSign.js'
import { ensureGasSponsorship, chainUsesSponsorGas } from './gasSponsorship.js'
import {
  buildAllChainsPortfolioRows,
  buildPortfolioRows,
  fetchTatumWalletPortfolio,
} from './portfolioBalances.js'
import { resolvePortfolioSymbol } from './portfolioSymbols.js'
import { createSwapJob, getSwapJob, failSwapJob } from './swapJobs.js'
import { createQuoteJob, getQuoteJob, completeQuoteJob, failQuoteJob } from './quoteJobs.js'
import { runSwapSignInBackground } from './swapExecute.js'
import { planSellLegs, runMultiVenueSellInBackground, computeMaxSellable } from './multiVenueSell.js'
import { walletChainForId, evmChainId } from './walletChains.js'
import { runWithdrawInBackground } from './withdraw.js'
import { estimateEvmGasFee, erc20BalanceRaw } from './evmRpc.js'
import { completeWalletExport, runExportPrepareInBackground, mintExportSessionToken } from './walletExport.js'
import { createExportPrepareJob, getExportPrepareJob } from './exportJobs.js'
import { createWalletBackupShares, markSigningSharesStoredClient, registerPortalBackupShares, registerPortalBackupForClient, retrofitBackupFromSigningShares, retrofitAndRegisterBackupShares } from './walletBackup.js'
import {
  readChartCache,
  writeChartCache,
  type CachedChartPayload,
} from './marketCacheDb.js'
import { getMarketsSnapshot, startMarketRefreshLoop } from './marketRefresh.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

const TATUM_API_KEY = process.env.TATUM_API_KEY ?? ''
const TATUM_BASE = 'https://api.tatum.io'
const PORT = Number(process.env.PORT ?? 4000)
const WEBHOOK_PUBLIC_URL = (process.env.WEBHOOK_PUBLIC_URL ?? process.env.PUBLIC_URL ?? '').replace(/\/$/, '')
const WEBHOOK_HMAC_SECRET = process.env.WEBHOOK_HMAC_SECRET ?? ''

// Tatum Wallet SDK (MPC custodial wallets)
const tatumWallets = TATUM_API_KEY ? new TatumWalletsSdk({ apiKey: TATUM_API_KEY }) : null

if (!TATUM_API_KEY) {
  console.warn('[server] ⚠️  TATUM_API_KEY not set — copy .env.example to .env.local and add your key')
}

// ── Tatum fetch helper ─────────────────────────────────────────────────────
async function tatum(path: string): Promise<unknown> {
  const res = await fetch(`${TATUM_BASE}${path}`, {
    headers: { 'x-api-key': TATUM_API_KEY },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Tatum ${res.status} ${path}: ${body.slice(0, 200)}`)
  }
  return res.json()
}

async function tatumPost(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${TATUM_BASE}${path}`, {
    method: 'POST',
    headers: { 'x-api-key': TATUM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Tatum ${res.status} ${path}: ${text.slice(0, 300)}`)
  }
  return res.json()
}

async function tatumPut(path: string, body: unknown): Promise<void> {
  const res = await fetch(`${TATUM_BASE}${path}`, {
    method: 'PUT',
    headers: { 'x-api-key': TATUM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Tatum ${res.status} ${path}: ${text.slice(0, 300)}`)
  }
}

function webhookUrl(): string {
  if (WEBHOOK_PUBLIC_URL) return `${WEBHOOK_PUBLIC_URL}/api/webhooks/tatum`
  return `http://localhost:${PORT}/api/webhooks/tatum`
}

// ── Price cache (30s TTL so we don't hammer Tatum on every page render) ───
const priceCache = new Map<string, { value: number; ts: number }>()
const PRICE_TTL = 30_000

async function getContractPrice(chain: string, contractAddress: string): Promise<number> {
  const key = `${chain}:${contractAddress.toLowerCase()}`
  const cached = priceCache.get(key)
  if (cached && Date.now() - cached.ts < PRICE_TTL) return cached.value

  const data = await tatum(`/v4/data/rate/contract?chain=${chain}&contractAddress=${contractAddress}&basePair=USD`) as { value?: string }
  const value = parseFloat(data?.value ?? '0')
  priceCache.set(key, { value, ts: Date.now() })
  return value
}

async function getNativePrice(symbol: string): Promise<number> {
  const key = `native:${symbol}`
  const cached = priceCache.get(key)
  if (cached && Date.now() - cached.ts < PRICE_TTL) return cached.value

  const data = await tatum(`/v4/data/rate/symbol?symbol=${symbol}&basePair=USD`) as { value?: string }
  const value = parseFloat(data?.value ?? '0')
  priceCache.set(key, { value, ts: Date.now() })
  return value
}

function resolvePortfolioSymbolForItem(
  chain: string,
  t: Record<string, unknown>,
): string | null {
  const tokenAddress = t.tokenAddress ? String(t.tokenAddress) : null
  return resolvePortfolioSymbol(chain, tokenAddress, t)
}

const CRYPTO_SYMBOLS = new Set(['ETH', 'WBTC', 'LINK', 'UNI', 'AAVE', 'USDT', 'USDC', 'BNB'])

// ── Yahoo quote cache for xStocks (60s TTL) ───────────────────────────────────
const yahooCache = new Map<string, { change24h: number | null; ts: number }>()
const YAHOO_TTL = 60_000

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker() {
    for (;;) {
      const i = next++
      if (i >= items.length) break
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return results
}

async function getYahooChange(symbol: string): Promise<number | null> {
  const ticker = underlyingTicker(symbol) ?? stockTicker(symbol)
  if (!ticker) return null

  const cached = yahooCache.get(symbol)
  if (cached && Date.now() - cached.ts < YAHOO_TTL) return cached.change24h

  const quote = await fetchYahooChange24h(ticker)
  yahooCache.set(symbol, { change24h: quote, ts: Date.now() })
  return quote
}

// ── Markets cache (memory + Postgres) ───────────────────────────────────────
type MarketRow = {
  symbol: string
  name: string
  contract: string
  chain: string
  sector: string
  isNative?: boolean
  ticker?: string
  venueContracts?: string[]
  price: number | null
  change24h: number | null
  error: string | null
}
let marketsMemoryCache: { rows: MarketRow[]; ts: number } | null = null
const MARKETS_TTL = 30_000

async function refreshMarketsDataFresh(): Promise<MarketRow[]> {
  const catalogChain = 'ethereum-mainnet'
  const catalog = getTradableCatalog(catalogChain)
  const cryptoAndStables = STOCKS.filter(s => s.sector !== 'xStocks')
  const cryptoForChange = cryptoAndStables.filter(s =>
    CRYPTO_SYMBOLS.has(s.symbol) && s.symbol !== 'USDT' && s.symbol !== 'USDC',
  )

  let priceChanges = new Map<string, number>()
  try {
    priceChanges = await fetchPriceChangeBatch(tatumPost, cryptoForChange.map(s => ({
      symbol: s.symbol,
      batchId: s.symbol,
      interval: '1d',
    })))
  } catch (err) {
    console.warn('[markets] price-change batch failed:', err instanceof Error ? err.message : err)
  }

  const venueContractSet = [...new Set(catalog.flatMap(c => c.venueContracts))]
  const [contractPrices, nativePrices, yahooChanges] = await Promise.all([
    fetchContractRatesBatch(tatumPost, [
      ...cryptoAndStables.filter(s => !s.isNative).map(s => ({
        chain: s.chain,
        contractAddress: s.contract,
        batchId: s.symbol,
      })),
      ...venueContractSet.map(contract => ({
        chain: catalogChain,
        contractAddress: contract,
        batchId: contract.toLowerCase(),
      })),
    ]),
    fetchSymbolRatesBatch(tatumPost, cryptoAndStables.filter(s => s.isNative).map(s => ({
      symbol: s.symbol,
      batchId: s.symbol,
    }))),
    mapWithConcurrency(
      catalog,
      12,
      async c => {
        try {
          const change24h = await getYahooChange(c.symbol)
          return [c.symbol, change24h] as const
        } catch {
          return [c.symbol, null] as const
        }
      },
    ).then(entries => new Map(entries)),
  ])

  const catalogRows: MarketRow[] = catalog.map(c => {
    let price: number | null = null
    for (const contract of c.venueContracts) {
      const p = contractPrices.get(contract.toLowerCase())
      if (p != null && p > 0) {
        price = p
        break
      }
    }
    if (price != null) {
      priceCache.set(`${c.chain}:${c.contract.toLowerCase()}`, { value: price, ts: Date.now() })
    }
    const change24h = yahooChanges.get(c.symbol) ?? null
    return {
      ...c,
      price,
      change24h,
      error: price == null ? 'Price unavailable' : null,
    }
  })

  const otherRows: MarketRow[] = cryptoAndStables.map(s => {
    try {
      const price = s.isNative
        ? (nativePrices.get(s.symbol) ?? null)
        : (contractPrices.get(s.symbol) ?? null)

      if (price != null) {
        const key = s.isNative ? `native:${s.symbol}` : `${s.chain}:${s.contract.toLowerCase()}`
        priceCache.set(key, { value: price, ts: Date.now() })
      }

      let change24h: number | null = null
      if (CRYPTO_SYMBOLS.has(s.symbol)) {
        if (s.symbol === 'USDT' || s.symbol === 'USDC') {
          change24h = 0
        } else {
          change24h = priceChanges.get(s.symbol) ?? null
        }
      }

      return { ...s, price, change24h, error: price == null ? 'Price unavailable' : null }
    } catch (err) {
      return {
        ...s,
        price: null,
        change24h: null,
        error: err instanceof Error ? err.message : 'Price unavailable',
      }
    }
  })

  const rows = [...catalogRows, ...otherRows]
  marketsMemoryCache = { rows, ts: Date.now() }
  return rows
}

async function fetchMarketsData(): Promise<{ rows: MarketRow[]; updatedAt: string | null }> {
  if (marketsMemoryCache && Date.now() - marketsMemoryCache.ts < MARKETS_TTL) {
    return { rows: marketsMemoryCache.rows, updatedAt: new Date(marketsMemoryCache.ts).toISOString() }
  }

  const snapshot = await getMarketsSnapshot(
    refreshMarketsDataFresh,
    marketsMemoryCache?.rows ?? null,
  )
  marketsMemoryCache = { rows: snapshot.rows as MarketRow[], ts: Date.now() }
  return { rows: snapshot.rows as MarketRow[], updatedAt: snapshot.updatedAt }
}

// ── Chart cache (memory + Postgres) ───────────────────────────────────────────
const chartCache = new Map<string, { closes: number[]; sparkline: number[]; change24h: number | null; ts: number }>()
const CHART_TTL = 10 * 60_000
const chartRefreshInFlight = new Set<string>()

async function fetchChartDataFresh(
  symbol: string,
  sector: string,
  candles: number,
): Promise<CachedChartPayload> {
  let closes: number[] = []
  let sparkline: number[] = []
  let change24h: number | null = null

  if (isTokenizedStockSector(sector)) {
    const ticker = underlyingTicker(symbol) ?? stockTicker(symbol)
    if (ticker) {
      const q = await fetchYahooStockChart(ticker, candles)
      closes = q.closes
      sparkline = q.sparkline
      change24h = q.change24h
    }
  } else if (CRYPTO_SYMBOLS.has(symbol)) {
    const interval = candles <= 24 ? '1h' : '1d'
    closes = await fetchOhlcvCloses(tatum, symbol, candles, interval)
    sparkline = await fetchOhlcvCloses(tatum, symbol, 48, '1h')

    const changes = await fetchPriceChangeBatch(tatumPost, [{
      symbol,
      batchId: symbol,
      interval: '1d',
    }])
    change24h = changes.get(symbol) ?? null
  }

  return { closes, sparkline, change24h, sector }
}

async function refreshChartInBackground(symbol: string, sector: string, candles: number): Promise<void> {
  const key = `${symbol}:${candles}`
  if (chartRefreshInFlight.has(key)) return
  chartRefreshInFlight.add(key)
  try {
    const data = await fetchChartDataFresh(symbol, sector, candles)
    chartCache.set(key, { ...data, ts: Date.now() })
    await writeChartCache(symbol, candles, data)
  } catch (err) {
    console.warn(`[chart] refresh ${symbol}:`, err instanceof Error ? err.message : err)
  } finally {
    chartRefreshInFlight.delete(key)
  }
}

async function getChartCloses(symbol: string, sector: string, candles: number): Promise<{
  closes: number[]
  sparkline: number[]
  change24h: number | null
}> {
  const key = `${symbol}:${candles}`
  const mem = chartCache.get(key)
  if (mem && Date.now() - mem.ts < CHART_TTL) {
    return { closes: mem.closes, sparkline: mem.sparkline, change24h: mem.change24h }
  }

  const dbCached = await readChartCache(symbol, candles)
  if (dbCached) {
    const age = Date.now() - dbCached.updatedAt.getTime()
    chartCache.set(key, {
      closes: dbCached.data.closes,
      sparkline: dbCached.data.sparkline,
      change24h: dbCached.data.change24h,
      ts: dbCached.updatedAt.getTime(),
    })
    if (age > CHART_TTL / 2) {
      void refreshChartInBackground(symbol, sector, candles)
    }
    return {
      closes: dbCached.data.closes,
      sparkline: dbCached.data.sparkline,
      change24h: dbCached.data.change24h,
    }
  }

  const data = await fetchChartDataFresh(symbol, sector, candles)
  chartCache.set(key, { ...data, ts: Date.now() })
  await writeChartCache(symbol, candles, data).catch(() => {})
  return { closes: data.closes, sparkline: data.sparkline, change24h: data.change24h }
}

// ── Express app ─────────────────────────────────────────────────────────────
const app = express()
app.use(cors())
app.use(express.json({ limit: '5mb' }))

// Health
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    apiKeySet: Boolean(TATUM_API_KEY),
    webhookUrl: webhookUrl(),
    webhookConfigured: Boolean(WEBHOOK_PUBLIC_URL),
    webhookHmacEnabled: Boolean(WEBHOOK_HMAC_SECRET),
    watchlistDb: isDbReady(),
    dbBackend: getDbBackend(),
  })
})

// GET /api/wallet/gas-estimate?chain=bsc-mainnet&from=0x...&to=0x...
app.get('/api/wallet/gas-estimate', async (req, res) => {
  const { from, to, chain = getActiveChain(), data, value } = req.query as Record<string, string>
  if (!from || !to || !/^0x[a-fA-F0-9]{40}$/.test(from) || !/^0x[a-fA-F0-9]{40}$/.test(to)) {
    res.status(400).json({ error: 'from and to (0x addresses) are required' }); return
  }
  if (!TATUM_API_KEY) {
    res.status(503).json({ error: 'Gas estimation unavailable' }); return
  }
  try {
    const estimate = await estimateEvmGasFee(chain, TATUM_API_KEY, {
      from,
      to,
      data: data ?? undefined,
      value: value ?? undefined,
    })
    res.json({
      chain,
      gasLimit: estimate.gasLimit.toString(),
      gasPrice: estimate.gasPrice.toString(),
      feeWei: estimate.feeWei.toString(),
      feeNative: estimate.feeNative,
      sponsored: chainUsesSponsorGas(chain),
    })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gas estimation failed' })
  }
})

// POST /api/webhooks/tatum — Tatum notification webhook (deposits, transfers)
app.post('/api/webhooks/tatum', async (req, res) => {
  try {
    const payloadHash = req.headers['x-payload-hash'] as string | undefined

    if (WEBHOOK_HMAC_SECRET) {
      if (!verifyWebhookDigest(req.body, payloadHash, WEBHOOK_HMAC_SECRET)) {
        console.warn('[webhook] rejected — invalid or missing x-payload-hash')
        res.status(401).json({ error: 'Invalid webhook signature' })
        return
      }
    } else if (payloadHash) {
      console.warn('[webhook] received signed payload but WEBHOOK_HMAC_SECRET is not set')
    }

    const payload = normalizeWebhookPayload(req.body)
    const to = payload.data?.to
    if (!to) {
      console.log('[webhook] ignored — no recipient in payload')
      res.status(200).json({ ok: true, ignored: true })
      return
    }

    const chain = extractChainFromPayload(payload)
    const parsed = parseWebhookNotification(payload, to, chain)
    if (parsed) {
      const stored = notificationStore.add(parsed)
      console.log(`[webhook] ${stored.title} [${chain}]: ${stored.message} (${stored.txId ?? 'no tx'})`)

      if (stored.kind === 'deposit' && chain !== getActiveChain() && stored.amountRaw) {
        const evmAddr = to.startsWith('0x')
          ? to
          : await evmForSolana(to)
        if (evmAddr) {
          void createBridgeAction({
            evmAddress: evmAddr,
            sourceChain: chain,
            symbol: stored.symbol,
            amount: stored.amount,
            amountRaw: stored.amountRaw,
            txId: stored.txId,
            contractAddress: stored.contractAddress,
          }).catch(err => console.warn('[bridge] action failed:', err instanceof Error ? err.message : err))
        }
      }
    } else {
      console.log('[webhook] ignored — could not parse notification for', to)
    }

    res.status(200).json({ ok: true })
  } catch (err) {
    console.error('[webhook] error:', err)
    res.status(200).json({ ok: true })
  }
})

// POST /api/notifications/subscribe — create Tatum deposit alerts for a wallet
app.post('/api/notifications/subscribe', async (req, res) => {
  if (!TATUM_API_KEY) {
    res.status(503).json({ error: 'Tatum API not configured' }); return
  }

  const schema = z.object({
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    solanaAddress: z.string().min(32).max(64).optional(),
    chain: z.string().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid EVM address required' }); return
  }

  const { address, solanaAddress, chain } = parsed.data
  const url = webhookUrl()

  if (!WEBHOOK_PUBLIC_URL && process.env.NODE_ENV === 'production') {
    console.warn('[notifications] WEBHOOK_PUBLIC_URL not set — Tatum cannot reach localhost')
  }

  try {
    if (solanaAddress) {
      await linkSolanaToEvm(solanaAddress, address)
    }

    const result = chain
      ? await createDepositSubscriptions(tatumPost, url, address, chain)
      : await createAllDepositSubscriptions(tatumPost, url, address, solanaAddress)

    res.json({
      ok: true,
      webhookUrl: url,
      subscribed: notificationStore.isSubscribedAny(address, solanaAddress),
      chains: chain ? [chain] : [...EVM_DEPOSIT_CHAIN_IDS, ...(solanaAddress ? ['solana-mainnet'] : [])],
      ...result,
    })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Subscription failed' })
  }
})

// GET /api/notifications/stream — SSE push when webhooks arrive (no polling)
app.get('/api/notifications/stream', (req, res) => {
  const { address, solanaAddress } = req.query as Record<string, string>
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    res.status(400).json({ error: 'address query param is required' }); return
  }
  const watch = [address, ...(solanaAddress ? [solanaAddress] : [])]
  registerNotificationStream(req, res, watch)
})

// GET /api/notifications?address=0x...&solanaAddress=...&since=ISO — one-time hydrate only
app.get('/api/notifications', async (req, res) => {
  const { address, solanaAddress, since } = req.query as Record<string, string>
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    res.status(400).json({ error: 'address query param is required' }); return
  }

  try {
    const watch = [address, ...(solanaAddress ? [solanaAddress] : [])]
    const items = await notificationStore.listForAddresses(watch, since)
    res.json({
      notifications: items,
      unreadCount: await notificationStore.unreadCount(watch),
      subscribed: notificationStore.isSubscribedAny(address, solanaAddress),
    })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Notifications failed' })
  }
})

// POST /api/notifications/read — mark notifications as read
app.post('/api/notifications/read', async (req, res) => {
  const schema = z.object({
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    solanaAddress: z.string().optional(),
    ids: z.array(z.string()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'address required' }); return
  }
  const watch = [parsed.data.address, ...(parsed.data.solanaAddress ? [parsed.data.solanaAddress] : [])]
  await notificationStore.markRead(watch, parsed.data.ids)
  res.json({ ok: true, unreadCount: await notificationStore.unreadCount(watch) })
})

// GET /api/deposits/actions?address=0x...&scope=trade|all
app.get('/api/deposits/actions', async (req, res) => {
  const { address, scope } = req.query as Record<string, string>
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    res.status(400).json({ error: 'address query param is required' }); return
  }
  const listScope = scope === 'all' ? 'all' : 'trade'
  try {
    let actions = await listDepositActions(address, listScope)
    if (TATUM_API_KEY) {
      actions = await reconcileDepositActions({
        evmAddress: address,
        apiKey: TATUM_API_KEY,
        actions,
      })
    }
    res.json({ actions })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load deposit actions' })
  }
})

// GET /api/bridge/progress?address=0x...&amount=2&destChain=base-mainnet
app.get('/api/bridge/progress', async (req, res) => {
  const { address, amount, destChain, sourceChain } = req.query as Record<string, string>
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address) || !amount) {
    res.status(400).json({ error: 'address and amount are required' }); return
  }
  if (!TATUM_API_KEY) {
    res.json({ complete: false, destUsdcBalance: 0 }); return
  }
  try {
    const result = await checkLocalBridgeProgress({
      evmAddress: address,
      apiKey: TATUM_API_KEY,
      amount,
      destChain: destChain ?? null,
      sourceChain: sourceChain ?? null,
    })
    res.json(result)
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Bridge progress check failed' })
  }
})

// POST /api/bridge/quote — Li.Fi cross-chain route to BSC USDC (MPC-signable)
app.post('/api/bridge/quote', async (req, res) => {
  const schema = z.object({
    sourceChain: z.string(),
    symbol: z.string(),
    amount: z.string(),
    amountRaw: z.string().optional().nullable(),
    walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    actionId: z.number().int().optional(),
    destChain: z.string().optional().nullable(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid bridge quote request' }); return
  }

  if (!isInAppBridgeable(parsed.data.sourceChain, parsed.data.symbol)) {
    res.status(400).json({ error: 'In-app bridging is not available for this chain or asset' }); return
  }

  if (parsed.data.actionId != null) {
    const action = await getDepositAction(parsed.data.actionId, parsed.data.walletAddress)
    if (!action) {
      res.status(404).json({ error: 'Deposit action not found' }); return
    }
  }

  try {
    const quote = await fetchBridgeExecutableQuote(parsed.data)
    if (!quote?.transactionRequest) {
      res.status(404).json({ error: 'No bridge route found — try again or use Jumper manually' }); return
    }
    res.json(publicBridgeQuotePayload(quote))
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Bridge quote failed' })
  }
})

// POST /api/bridge/execute — sign bridge tx on source chain via MPC
app.post('/api/bridge/execute', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const txSchema = z.object({
    to: z.string(),
    data: z.string(),
    value: z.union([z.string(), z.number()]).transform(v => String(v)),
    gasLimit: z.union([z.string(), z.number()]).optional().transform(v => (v == null ? undefined : String(v))),
    chainId: z.union([z.string(), z.number()]).optional().transform(v => (v == null ? undefined : Number(v))),
  })
  const schema = z.object({
    clientId: z.string().min(1),
    share: z.string().min(1),
    sourceChain: z.string(),
    walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    transactionRequest: txSchema,
    approvalAddress: z.string().optional().nullable(),
    sellToken: z.string().optional().nullable(),
    sellAmountRaw: z.string().optional().nullable(),
    actionId: z.number().int().optional().nullable(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid bridge execute request' }); return
  }

  const record = tatumWallets
    ? await ensureWalletRecord(tatumWallets, parsed.data.clientId)
      ?? await walletStore.getByEvmAddress(parsed.data.walletAddress)
    : await walletStore.get(parsed.data.clientId)
      ?? await walletStore.getByEvmAddress(parsed.data.walletAddress)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }

  if (parsed.data.actionId != null) {
    const action = await getDepositAction(parsed.data.actionId, parsed.data.walletAddress)
    if (!action) {
      res.status(404).json({ error: 'Deposit action not found' }); return
    }
  }

  let tx = normalizeSwapTransaction(parsed.data.transactionRequest, evmChainId(parsed.data.sourceChain))
  let approvalAddress = parsed.data.approvalAddress
  let sellToken = parsed.data.sellToken
  let sellAmountRaw = parsed.data.sellAmountRaw

  if (parsed.data.actionId != null && TATUM_API_KEY) {
    const action = await getDepositAction(parsed.data.actionId, parsed.data.walletAddress)
    if (action) {
      try {
        const fresh = await resolveBridgeExecuteQuote({
          action,
          walletAddress: parsed.data.walletAddress,
          apiKey: TATUM_API_KEY,
        })
        tx = fresh.transactionRequest
        approvalAddress = fresh.approvalAddress
        sellToken = fresh.sellToken
        sellAmountRaw = fresh.sellAmountRaw
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Could not prepare bridge transaction',
        })
        return
      }
    }
  }

  if (!tx) {
    res.status(400).json({ error: 'Invalid transaction data' }); return
  }

  const walletChain = walletChainForId(parsed.data.sourceChain)

  const job = createSwapJob()
  res.status(202).json({ jobId: job.id, status: 'pending' })

  void runBridgeSignInBackground({
    jobId: job.id,
    sdk: tatumWallets,
    record,
    walletChain,
    sourceChain: parsed.data.sourceChain,
    tx,
    walletAddress: parsed.data.walletAddress,
    share: parsed.data.share,
    apiKey: TATUM_API_KEY,
    approvalAddress,
    sellToken,
    sellAmountRaw,
    actionId: parsed.data.actionId,
  })
})

// GET /api/stock/:symbol — profile, about, and news
app.get('/api/stock/:symbol', async (req, res) => {
  const symbol = String(req.params.symbol ?? '').toUpperCase()
  const stock = tradableStockBySymbol(symbol) ?? STOCKS.find(s => s.symbol.toUpperCase() === symbol)
  if (!stock) {
    res.status(404).json({ error: 'Unknown symbol' }); return
  }
  try {
    const ticker = underlyingTicker(stock.symbol) ?? stockTicker(stock.symbol) ?? stock.symbol.replace(/x$/i, '')
    const profile = await fetchStockProfile(stock.symbol, ticker, stock.name)
    res.json(profile)
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Stock profile failed' })
  }
})

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/
const GAS_SPONSORSHIP_CHAIN = 'ethereum-mainnet'

// POST /api/swap/quote — EVM aggregators (Tatum DeFi, Li.Fi, OpenOcean on BSC)
app.post('/api/swap/quote', async (req, res) => {
  const schema = z.object({
    side: z.enum(['buy', 'sell']),
    chain: z.string(),
    tokenContract: z.string(),
    amount: z.string(),
    walletAddress: z.string().min(32).max(66),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid swap quote request' }); return
  }
  const { chain, walletAddress } = parsed.data
  if (chain === SOLANA_MAINNET) {
    if (!SOLANA_ADDRESS_RE.test(walletAddress)) {
      res.status(400).json({ error: 'Invalid Solana wallet address' }); return
    }
    try {
      // Inclusive commission (same as EVM): quote against the net so "you receive" reflects
      // what's actually swapped, but echo the gross fromAmount for client-side quote matching.
      const grossAmount = parsed.data.amount
      if (parsed.data.side === 'buy') {
        const commission = computeBuyCommission(chain, parsed.data.amount)
        if (commission) parsed.data.amount = commission.netAmount
      }
      const quote = await fetchSolanaSwapQuote({
        ...parsed.data,
        tokenMint: parsed.data.tokenContract,
      })
      if (!quote?.solanaTransaction) {
        res.status(404).json({ error: 'No market found for this trade right now' }); return
      }
      const payload = publicSolanaSwapQuotePayload(quote)
      payload.fromAmount = grossAmount
      res.json(payload)
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Quote failed' })
    }
    return
  }
  if (!EVM_ADDRESS_RE.test(walletAddress)) {
    res.status(400).json({ error: 'Invalid EVM wallet address' }); return
  }

  // Return immediately and finish quoting in the background so Coolify/Traefik
  // cannot HTML-502 the long aggregator round-trip (same pattern as /swap/execute).
  const job = createQuoteJob()
  res.status(202).json({ jobId: job.id, status: 'pending' })

  const quoteT0 = Date.now()
  const tokenShort = parsed.data.tokenContract?.slice(0, 10) ?? '?'
  console.log(`[swap] quote job ${job.id.slice(0, 8)} start ${parsed.data.side} ${tokenShort} amount=${parsed.data.amount}`)

  void (async () => {
    try {
      // Brokerage commission is inclusive: for buys, quote against the net (post-commission)
      // USDC so the "you receive" the user sees reflects what actually gets swapped. We still
      // echo the ORIGINAL (gross) amount back as fromAmount so the client — which knows only
      // the gross the user typed — matches the quote and renders the "you receive" line.
      const grossAmount = parsed.data.amount
      if (parsed.data.side === 'buy') {
        const commission = computeBuyCommission(chain, parsed.data.amount)
        if (commission) parsed.data.amount = commission.netAmount
      }

      // Multi-venue max sell: quote each venue leg and sum USDC out for display.
      if (parsed.data.side === 'sell') {
        try {
          const legs = await planSellLegs({
            chain,
            tokenContract: parsed.data.tokenContract,
            amount: parsed.data.amount,
            walletAddress,
            apiKey: TATUM_API_KEY,
            tatumGet: tatum,
          })
          if (legs.length > 1) {
            const settled = await Promise.allSettled(
              legs.map(leg => fetchBestVenueSwapQuoteWithDeadline(tatum, {
                side: 'sell',
                chain,
                tokenContract: leg.tokenContract,
                amount: leg.amount,
                walletAddress,
              }, [leg.tokenContract])),
            )
            const ok = settled
              .map(s => (s.status === 'fulfilled' ? s.value : null))
              .filter((q): q is NonNullable<typeof q> =>
                q != null && (Boolean(q.transactionRequest) || q.executionModel === 'pcsx-dutch'),
              )
            if (ok.length !== legs.length) {
              const firstReject = settled.find(s => s.status === 'rejected') as PromiseRejectedResult | undefined
              const detail = firstReject?.reason instanceof Error ? firstReject.reason.message : null
              failQuoteJob(
                job.id,
                detail
                  ?? 'No market for this size across both venues — tap Max to find what can sell.',
              )
              console.warn(`[swap] quote job ${job.id.slice(0, 8)} multi-venue incomplete ${Date.now() - quoteT0}ms`)
              return
            }
            let toRaw = 0n
            let toUsd = 0
            let expiresAt: number | null = null
            for (const q of ok) {
              try { toRaw += BigInt(q.toAmount) } catch { /* skip */ }
              const usd = q.toAmountUsd != null ? parseFloat(q.toAmountUsd) : NaN
              if (Number.isFinite(usd)) toUsd += usd
              if (q.expiresAt != null) {
                expiresAt = expiresAt == null ? q.expiresAt : Math.min(expiresAt, q.expiresAt)
              }
            }
            const primary = ok[0]
            const usdcDec = 6
            const payload = {
              ...publicSwapQuotePayload({
                ...primary,
                toAmount: toRaw.toString(),
                toAmountHuman: formatRawAmount(toRaw.toString(), usdcDec).replace(/\.?0+$/, '') || '0',
                toAmountUsd: toUsd > 0 ? toUsd.toFixed(4) : primary.toAmountUsd,
                expiresAt,
              }),
              fromAmount: grossAmount,
              multiVenue: true,
              legs: legs.length,
            }
            completeQuoteJob(job.id, payload as unknown as Record<string, unknown>)
            console.log(
              `[swap] quote job ${job.id.slice(0, 8)} ok ${Date.now() - quoteT0}ms multi-venue legs=${legs.length}`,
            )
            return
          }
          if (legs.length === 1) {
            parsed.data.tokenContract = legs[0].tokenContract
            parsed.data.amount = legs[0].amount
          }
        } catch (err) {
          console.warn('[swap] planSellLegs (quote) failed:', err instanceof Error ? err.message : err)
        }
      }

      // For sells across venues (xStock vs Ondo), only route through tokens the user actually holds.
      let heldContracts: string[] | undefined
      if (parsed.data.side === 'sell') {
        const venues = alternateVenuesForContract(parsed.data.tokenContract, chain)
        if (venues.length > 1) {
          const balances = await Promise.allSettled(
            venues.map(v => erc20BalanceRaw(chain, TATUM_API_KEY, v.contract, walletAddress)),
          )
          heldContracts = venues
            .filter((_, i) => balances[i].status === 'fulfilled' && (balances[i] as PromiseFulfilledResult<bigint>).value > 0n)
            .map(v => v.contract)
        }
      }
      const quote = await fetchBestVenueSwapQuoteWithDeadline(tatum, parsed.data, heldContracts)
      if (!quote?.transactionRequest && quote?.executionModel !== 'pcsx-dutch') {
        const venue = venueForContract(parsed.data.tokenContract)
        const stock = venue
          ? tradableStockBySymbol(venue.symbol)
          : STOCKS.find(s => s.contract.toLowerCase() === parsed.data.tokenContract.toLowerCase())
        const hint = stock
          ? `No market for ${stock.symbol} at this size right now — try a different amount.`
          : 'No market found for this trade right now'
        failQuoteJob(job.id, hint)
        console.warn(`[swap] quote job ${job.id.slice(0, 8)} failed ${Date.now() - quoteT0}ms:`, hint)
        return
      }
      const payload = publicSwapQuotePayload(quote)
      // Report the gross amount the user entered (fromAmount is only used client-side for
      // display + quote-match; the swap itself already used the net amount).
      payload.fromAmount = grossAmount
      completeQuoteJob(job.id, payload as unknown as Record<string, unknown>)
      console.log(`[swap] quote job ${job.id.slice(0, 8)} ok ${Date.now() - quoteT0}ms provider=${quote.provider}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Quote failed'
      console.warn(`[swap] quote job ${job.id.slice(0, 8)} failed ${Date.now() - quoteT0}ms:`, message)
      failQuoteJob(job.id, message)
    }
  })()
})

// POST /api/swap/max-sell — largest share amount that currently quotes across held venues
app.post('/api/swap/max-sell', async (req, res) => {
  const schema = z.object({
    chain: z.string(),
    tokenContract: z.string(),
    walletAddress: z.string().min(32).max(66),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid max-sell request' }); return
  }
  const { chain, tokenContract, walletAddress } = parsed.data
  if (chain === SOLANA_MAINNET) {
    res.status(400).json({ error: 'Max sell probe is EVM-only' }); return
  }
  if (!EVM_ADDRESS_RE.test(walletAddress)) {
    res.status(400).json({ error: 'Invalid EVM wallet address' }); return
  }
  try {
    const result = await computeMaxSellable({
      chain,
      tokenContract,
      walletAddress,
      apiKey: TATUM_API_KEY,
      tatumGet: tatum,
    })
    // Always 200 with a breakdown — client shows held vs swappable and skip reasons.
    res.json(result)
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Max sell failed' })
  }
})

// GET /api/swap/quote/jobs/:jobId — poll async quote result
app.get('/api/swap/quote/jobs/:jobId', (req, res) => {
  const job = getQuoteJob(req.params.jobId)
  if (!job) {
    res.status(404).json({ error: 'Quote job not found or expired' }); return
  }
  if (job.status === 'done' && job.quote) {
    res.json({ jobId: job.id, status: job.status, quote: job.quote })
    return
  }
  res.json({
    jobId: job.id,
    status: job.status,
    error: job.error,
  })
})

/** Resolve a display ticker for a token contract (for the activity ledger). */
function symbolForContract(contract: string): string | null {
  const venue = venueForContract(contract)
  if (venue?.symbol) return venue.symbol
  const stock = STOCKS.find(s => s.contract.toLowerCase() === contract.toLowerCase())
  return stock?.symbol ?? null
}

const NATIVE_SYMBOL: Record<string, string> = {
  'ethereum-mainnet': 'ETH',
  'bsc-mainnet': 'BNB',
  'polygon-mainnet': 'MATIC',
  'base-mainnet': 'ETH',
  'arbitrum-one-mainnet': 'ETH',
  'solana-mainnet': 'SOL',
}

interface TatumHistoryTx {
  hash?: string
  transactionType?: string
  transactionSubtype?: string
  amount?: string | number
  timestamp?: number
  tokenAddress?: string
  counterAddress?: string
}

/**
 * Backfill activity from on-chain history via Tatum so wallets show past transactions the
 * app never recorded. Returns display events shaped like ledger rows; the caller dedupes
 * against the persisted ledger by tx hash so app trades keep their richer semantic labels.
 */
async function fetchOnChainActivity(chain: string, address: string): Promise<ActivityEvent[]> {
  if (!TATUM_API_KEY) return []
  let raw: unknown
  try {
    raw = await tatum(
      `/v4/data/transaction/history?chain=${encodeURIComponent(chain)}`
      + `&addresses=${encodeURIComponent(address)}`
      + `&transactionTypes=fungible,native&sort=DESC&pageSize=50`,
    )
  } catch (err) {
    console.warn('[activity] on-chain history fetch failed:', err instanceof Error ? err.message : err)
    return []
  }
  const container = raw as { result?: unknown; transactions?: unknown }
  const list: TatumHistoryTx[] = Array.isArray(container?.result)
    ? container.result as TatumHistoryTx[]
    : Array.isArray(container?.transactions)
      ? container.transactions as TatumHistoryTx[]
      : Array.isArray(raw) ? raw as TatumHistoryTx[] : []

  const events: ActivityEvent[] = []
  for (const tx of list) {
    if (!tx?.hash) continue
    const subtype = String(tx.transactionSubtype ?? '').toLowerCase()
    if (subtype === 'zero-transfer') continue
    const incoming = subtype === 'incoming'
    const isNative = String(tx.transactionType ?? '').toLowerCase() === 'native'
    const tokenContract = tx.tokenAddress ?? null
    const symbol = isNative
      ? (NATIVE_SYMBOL[chain] ?? 'ETH')
      : (tokenContract ? symbolForContract(tokenContract) : null)
    const isStock = !isNative && tokenContract ? venueForContract(tokenContract) != null : false
    const type: ActivityEvent['type'] = isStock
      ? (incoming ? 'buy' : 'sell')
      : (incoming ? 'deposit' : 'withdraw')
    const amountAbs = tx.amount != null ? String(tx.amount).replace('-', '') : null
    const isStable = symbol === 'USDC' || symbol === 'USDT'

    events.push({
      id: 0,
      walletAddress: address,
      userId: null,
      chain,
      type,
      status: 'confirmed',
      symbol: symbol ?? (tokenContract ? `${tokenContract.slice(0, 6)}…` : null),
      tokenContract,
      amount: amountAbs,
      usdValue: isStable ? amountAbs : null,
      txHash: tx.hash,
      meta: { source: 'onchain', counterAddress: tx.counterAddress ?? null },
      createdAt: tx.timestamp ? new Date(tx.timestamp).toISOString() : new Date().toISOString(),
    })
  }
  return events
}

// POST /api/swap/execute — queue MPC sign (responds before Cloudflare/proxy timeout)
app.post('/api/swap/execute', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const txSchema = z.object({
    to: z.string(),
    data: z.string(),
    value: z.union([z.string(), z.number()]).transform(v => String(v)),
    gasLimit: z.union([z.string(), z.number()]).optional().transform(v => (v == null ? undefined : String(v))),
    chainId: z.union([z.string(), z.number()]).optional().transform(v => (v == null ? undefined : Number(v))),
  })
  const schema = z.object({
    clientId: z.string().min(1),
    share: z.string().min(1),
    chain: z.string(),
    walletAddress: z.string().min(32).max(66),
    transactionRequest: txSchema.optional(),
    solanaTransaction: z.string().optional(),
    approvalAddress: z.string().optional().nullable(),
    sellToken: z.string().optional().nullable(),
    sellAmountRaw: z.string().optional().nullable(),
    side: z.enum(['buy', 'sell']).optional(),
    tokenContract: z.string().optional(),
    amount: z.string().optional(),
    quoteProvider: z.enum(['tatum', 'lifi', 'uniswap', 'pancakeswap', 'kyber', 'sushiswap', 'openocean', 'paraswap', 'zerox', 'jupiter']).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid swap execute request' }); return
  }

  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
    ?? await walletStore.get(parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found — check clientId or contact support' }); return
  }

  // Brokerage commission (inclusive) — collected from buys on every chain (EVM + Solana).
  // Deduct it from the amount so the swap uses the net, then transfer the commission to the
  // house wallet after the trade settles. Computed up-front (before the Solana branch) so the
  // gross amount is preserved for the activity ledger and the net drives every swap path.
  const grossAmount = parsed.data.amount
  let commissionToCollect: { toAddress: string; usdcAmount: string; symbol?: string | null } | null = null
  if (parsed.data.side === 'buy' && parsed.data.amount) {
    const commission = computeBuyCommission(parsed.data.chain, parsed.data.amount)
    if (commission) {
      parsed.data.amount = commission.netAmount
      commissionToCollect = {
        toAddress: commission.wallet,
        usdcAmount: commission.commissionAmount,
        symbol: parsed.data.tokenContract ? symbolForContract(parsed.data.tokenContract) : null,
      }
    }
  }

  // Multi-venue max sell: when the user sells more than any single venue holds (xStock + Ondo),
  // split into sequential background txs before we record a single-leg activity.
  let sellLegs: Awaited<ReturnType<typeof planSellLegs>> | null = null
  if (
    parsed.data.side === 'sell'
    && parsed.data.tokenContract
    && parsed.data.amount
    && parsed.data.chain !== SOLANA_MAINNET
  ) {
    try {
      sellLegs = await planSellLegs({
        chain: parsed.data.chain,
        tokenContract: parsed.data.tokenContract,
        amount: parsed.data.amount,
        walletAddress: parsed.data.walletAddress,
        apiKey: TATUM_API_KEY,
        tatumGet: tatum,
      })
    } catch (err) {
      console.warn('[swap] planSellLegs failed:', err instanceof Error ? err.message : err)
      sellLegs = null
    }
  }
  const multiVenueSell = sellLegs != null && sellLegs.length > 1

  // Record a durable pending activity entry so the trade survives beyond the in-memory job
  // TTL. It's updated to confirmed/failed when the job finishes (see swapJobs.ts). Amounts
  // are captured pre-commission (gross USDC for buys, share count for sells).
  // Multi-venue sells record one activity row per leg inside the background runner.
  let activityId: number | null = null
  if (parsed.data.side && !multiVenueSell) {
    const isBuy = parsed.data.side === 'buy'
    const activitySymbol = parsed.data.tokenContract ? symbolForContract(parsed.data.tokenContract) : null
    activityId = await recordActivity({
      walletAddress: parsed.data.walletAddress,
      chain: parsed.data.chain,
      type: isBuy ? 'buy' : 'sell',
      status: 'pending',
      symbol: activitySymbol,
      tokenContract: parsed.data.tokenContract ?? null,
      amount: isBuy ? null : (grossAmount ?? null),
      usdValue: isBuy ? (grossAmount ?? null) : null,
    })
  }

  const job = createSwapJob(activityId)
  res.status(202).json({ jobId: job.id, status: 'pending' })

  if (multiVenueSell && sellLegs) {
    if (!EVM_ADDRESS_RE.test(parsed.data.walletAddress)) {
      failSwapJob(job.id, 'Invalid EVM wallet address')
      return
    }
    const activitySymbol = parsed.data.tokenContract ? symbolForContract(parsed.data.tokenContract) : null
    console.log(
      `[swap] multi-venue sell job ${job.id.slice(0, 8)} `
      + `${sellLegs.length} legs for ${activitySymbol ?? 'token'}`,
    )
    void runMultiVenueSellInBackground({
      jobId: job.id,
      sdk: tatumWallets,
      record,
      walletChain: walletChainForId(parsed.data.chain),
      chain: parsed.data.chain,
      walletAddress: parsed.data.walletAddress,
      share: parsed.data.share,
      apiKey: TATUM_API_KEY,
      legs: sellLegs,
      symbol: activitySymbol,
      tatumGet: tatum,
    })
    return
  }

  // Single-venue sell: pin the contract that actually holds the balance.
  if (sellLegs?.length === 1) {
    parsed.data.tokenContract = sellLegs[0].tokenContract
    parsed.data.amount = sellLegs[0].amount
  }

  if (parsed.data.chain === SOLANA_MAINNET) {
    if (!SOLANA_ADDRESS_RE.test(parsed.data.walletAddress)) {
      failSwapJob(job.id, 'Invalid Solana wallet address')
      return
    }
    let swapTx = parsed.data.solanaTransaction ?? ''
    const refreshQuote = (
      parsed.data.side
      && parsed.data.tokenContract
      && parsed.data.amount
    ) ? async () => {
      const fresh = await fetchSolanaSwapQuote({
        side: parsed.data.side!,
        chain: parsed.data.chain,
        tokenMint: parsed.data.tokenContract!,
        amount: parsed.data.amount!,
        walletAddress: parsed.data.walletAddress,
      })
      if (!fresh?.solanaTransaction) {
        throw new Error('No market for this trade right now — try again.')
      }
      swapTx = fresh.solanaTransaction
      return swapTx
    } : undefined

    // A commission deduction changes the net amount; the client's pre-built solanaTransaction
    // was for the gross amount, so require a refresh to rebuild the Jupiter tx for the net.
    if (commissionToCollect && !refreshQuote) {
      failSwapJob(job.id, 'Commission requires a fresh quote — try again.')
      return
    }

    void runSolanaSwapSignInBackground({
      jobId: job.id,
      sdk: tatumWallets,
      record,
      walletAddress: parsed.data.walletAddress,
      share: parsed.data.share,
      apiKey: TATUM_API_KEY,
      swapTransactionBase64: swapTx,
      refreshQuote,
      commission: commissionToCollect,
    })
    return
  }

  if (!EVM_ADDRESS_RE.test(parsed.data.walletAddress)) {
    failSwapJob(job.id, 'Invalid EVM wallet address')
    return
  }
  if (!parsed.data.transactionRequest && parsed.data.quoteProvider !== 'pancakeswap') {
    failSwapJob(job.id, 'Missing transaction data')
    return
  }

  const walletChain = walletChainForId(parsed.data.chain)
  let tx = parsed.data.transactionRequest
    ? normalizeSwapTransaction(parsed.data.transactionRequest, evmChainId(parsed.data.chain))
    : null
  let approvalAddress = parsed.data.approvalAddress
  let sellToken = parsed.data.sellToken
  let sellAmountRaw = parsed.data.sellAmountRaw
  let quoteProvider: SwapProviderId | undefined = parsed.data.quoteProvider as SwapProviderId | undefined

  if (
    parsed.data.side
    && parsed.data.tokenContract
    && parsed.data.amount
  ) {
    try {
      const fresh = await resolveSwapExecuteQuote(tatum, {
        side: parsed.data.side,
        chain: parsed.data.chain,
        tokenContract: parsed.data.tokenContract,
        amount: parsed.data.amount,
        walletAddress: parsed.data.walletAddress,
      })
      tx = fresh.transactionRequest ?? tx
      approvalAddress = fresh.approvalAddress
      sellToken = fresh.sellToken
      sellAmountRaw = fresh.sellAmountRaw
      quoteProvider = fresh.provider
    } catch (err) {
      failSwapJob(job.id, err instanceof Error ? err.message : 'Could not prepare swap transaction')
      return
    }
  }

  if (!tx && quoteProvider !== 'pancakeswap') {
    failSwapJob(job.id, 'Invalid transaction data')
    return
  }

  const quoteRefresh = (
    parsed.data.side
    && parsed.data.tokenContract
    && parsed.data.amount
  ) ? {
    side: parsed.data.side,
    chain: parsed.data.chain,
    tokenContract: parsed.data.tokenContract,
    amount: parsed.data.amount,
    walletAddress: parsed.data.walletAddress,
  } : undefined

  void runSwapSignInBackground({
    jobId: job.id,
    sdk: tatumWallets,
    record,
    walletChain,
    chain: parsed.data.chain,
    tx: tx ?? { to: '0x0000000000000000000000000000000000000000', data: '0x', value: '0' },
    walletAddress: parsed.data.walletAddress,
    share: parsed.data.share,
    apiKey: TATUM_API_KEY,
    approvalAddress,
    sellToken,
    sellAmountRaw,
    quoteProvider,
    quoteRefresh,
    commission: commissionToCollect,
    tatumGet: tatum,
  })
})

// GET /api/swap/jobs/:jobId — poll async swap result
app.get('/api/swap/jobs/:jobId', (req, res) => {
  const job = getSwapJob(req.params.jobId)
  if (!job) {
    res.status(404).json({ error: 'Swap job not found or expired' }); return
  }
  res.json({
    jobId: job.id,
    status: job.status,
    transactionHash: job.transactionHash,
    error: job.error,
  })
})

// GET /api/activity?address=0x…&chain=… — app ledger merged with on-chain history
app.get('/api/activity', async (req, res) => {
  const address = String(req.query.address ?? '').trim()
  const chain = String(req.query.chain ?? 'ethereum-mainnet').trim() || 'ethereum-mainnet'
  if (!address) {
    res.status(400).json({ error: 'address is required' }); return
  }
  try {
    const [ledger, onchain] = await Promise.all([
      fetchActivityByWallet(address, 50),
      fetchOnChainActivity(chain, address),
    ])
    // App trades keep their richer labels (buy AAPL, commission …); drop the raw on-chain
    // rows that share a hash with a ledger entry (same transaction, less context).
    const ledgerHashes = new Set(
      ledger.map(e => e.txHash?.toLowerCase()).filter((h): h is string => Boolean(h)),
    )
    const merged: ActivityEvent[] = [
      ...ledger,
      ...onchain.filter(e => !e.txHash || !ledgerHashes.has(e.txHash.toLowerCase())),
    ]
    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    res.json({ events: merged.slice(0, 60) })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load activity' })
  }
})

function userIdFromHeader(req: express.Request): string | null {
  const id = req.header('x-user-id')?.trim()
  return id || null
}

// GET /api/watchlist — symbols saved by the signed-in user
app.get('/api/watchlist', async (req, res) => {
  const userId = userIdFromHeader(req)
  if (!userId) { res.status(401).json({ error: 'x-user-id header required' }); return }
  if (!isDbReady()) { res.status(503).json({ error: 'Watchlist database not available' }); return }
  try {
    const symbols = await listWatchlist(userId)
    res.json({ symbols })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load watchlist' })
  }
})

// POST /api/watchlist — add a symbol
app.post('/api/watchlist', async (req, res) => {
  const userId = userIdFromHeader(req)
  if (!userId) { res.status(401).json({ error: 'x-user-id header required' }); return }
  if (!isDbReady()) { res.status(503).json({ error: 'Watchlist database not available' }); return }

  const schema = z.object({ symbol: z.string().min(1).max(16) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: 'symbol is required' }); return }

  try {
    await addWatchlistItem(userId, parsed.data.symbol)
    const symbols = await listWatchlist(userId)
    res.json({ ok: true, symbols })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add symbol'
    res.status(msg === 'Unknown symbol' ? 400 : 500).json({ error: msg })
  }
})

// DELETE /api/watchlist/:symbol — remove a symbol
app.delete('/api/watchlist/:symbol', async (req, res) => {
  const userId = userIdFromHeader(req)
  if (!userId) { res.status(401).json({ error: 'x-user-id header required' }); return }
  if (!isDbReady()) { res.status(503).json({ error: 'Watchlist database not available' }); return }

  const symbol = String(req.params.symbol ?? '').trim()
  if (!symbol) { res.status(400).json({ error: 'symbol is required' }); return }

  try {
    await removeWatchlistItem(userId, symbol)
    const symbols = await listWatchlist(userId)
    res.json({ ok: true, symbols })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to remove symbol' })
  }
})

// GET /api/stocks — curated list with live Tatum prices + 24h change
app.get('/api/stocks', async (_req, res) => {
  try {
    const { rows, updatedAt } = await fetchMarketsData()
    res.json({ stocks: rows, updatedAt })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch stocks' })
  }
})

// GET /api/logo/:ticker — proxy stock logos (avoids hotlink blocks)
app.get('/api/logo/:ticker', async (req, res) => {
  const ticker = String(req.params.ticker).toUpperCase().replace(/[^A-Z0-9.]/g, '')
  if (!ticker) { res.status(400).end(); return }

  const sources = [
    `https://assets.parqet.com/logos/symbol/${ticker}?format=png&padding=0`,
    `https://financialmodelingprep.com/image-stock/${ticker}.png`,
    `https://assets.parqet.com/logos/symbol/${ticker}?format=png`,
  ]

  for (const url of sources) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8_000) })
      if (!r.ok) continue
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length < 100) continue
      res.setHeader('Content-Type', r.headers.get('content-type') ?? 'image/png')
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.send(buf)
      return
    } catch { /* try next source */ }
  }
  res.status(404).end()
})

// GET /api/chart?symbol=NVDAx&sector=xStocks&candles=30
app.get('/api/chart', async (req, res) => {
  const { symbol, sector = 'xStocks', candles: candlesRaw } = req.query as Record<string, string>
  if (!symbol) {
    res.status(400).json({ error: 'symbol is required' }); return
  }
  const candles = Math.min(Math.max(parseInt(candlesRaw ?? '30', 10) || 30, 5), 50)
  try {
    const { closes, sparkline, change24h } = await getChartCloses(symbol, sector, candles)
    res.json({ symbol, sector, closes, sparkline, change24h })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Chart fetch failed' })
  }
})

// GET /api/price?chain=base-mainnet&contractAddress=0x...
app.get('/api/price', async (req, res) => {
  const { chain, contractAddress } = req.query as Record<string, string>
  if (!chain || !contractAddress) {
    res.status(400).json({ error: 'chain and contractAddress are required' }); return
  }
  try {
    const price = await getContractPrice(chain, contractAddress)
    res.json({ price, chain, contractAddress })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Price fetch failed' })
  }
})

// GET /api/portfolio?addresses=0x...&chain=base-mainnet
app.get('/api/portfolio', async (req, res) => {
  const { addresses, chain = getActiveChain() } = req.query as Record<string, string>
  if (!addresses) {
    res.status(400).json({ error: 'addresses query param is required' }); return
  }
  try {
    const items = await fetchTatumWalletPortfolio(tatum, chain, addresses)
    const portfolio = await buildPortfolioRows({
      chain,
      items,
      tatumPost: tatumPost,
      resolveSymbol: resolvePortfolioSymbolForItem,
    })
    const totalUsd = portfolio.reduce((sum, t) => sum + (typeof t.valueUsd === 'number' ? t.valueUsd : 0), 0)
    res.json({ portfolio, totalUsd, chain, addresses })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Portfolio fetch failed' })
  }
})

// GET /api/portfolio/all-chains?addresses=0x... — fetch across all supported chains
const SUPPORTED_CHAINS = PORTFOLIO_EVM_CHAINS

app.get('/api/portfolio/all-chains', async (req, res) => {
  const { addresses } = req.query as Record<string, string>
  if (!addresses) {
    res.status(400).json({ error: 'addresses query param is required' }); return
  }
  try {
    const byChain = await Promise.all(
      SUPPORTED_CHAINS.map(async (chain) => {
        try {
          const items = await fetchTatumWalletPortfolio(tatum, chain, addresses)
          return { chain, items }
        } catch {
          return { chain, items: [] as Record<string, unknown>[] }
        }
      }),
    )
    const portfolio = await buildAllChainsPortfolioRows({
      byChain,
      tatumPost: tatumPost,
      resolveSymbol: resolvePortfolioSymbolForItem,
    })
    const totalUsd = portfolio.reduce((sum, t) => sum + (typeof t.valueUsd === 'number' ? t.valueUsd : 0), 0)
    res.json({ portfolio, chains: SUPPORTED_CHAINS, totalUsd })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Multi-chain portfolio fetch failed' })
  }
})

// ── Tatum Wallet SDK routes ──────────────────────────────────────────────────

// POST /api/wallet/provision
// Creates a Tatum MPC client + generates wallet. Returns shares (to be encrypted
// and stored by the client) plus the derived wallet addresses.
app.post('/api/wallet/provision', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Tatum Wallet SDK not configured (missing API key)' }); return
  }
  const bodySchema = z.object({ userId: z.string().optional() })
  const body = bodySchema.safeParse(req.body ?? {})
  const userId = body.success ? body.data.userId : undefined

  try {
    // 1. Create custodial client
    const created = await tatumWallets.custodian.createClient({
      body: { isAccountAbstracted: true },
    })
    if (!created.id || !created.clientApiKey) {
      throw new Error('Tatum did not return client id / clientApiKey')
    }

    // 2. Fetch addresses from client details (before confirm)
    const client = tatumWallets.initClient({ token: created.clientApiKey })
    const shares = await client.generateWallet()
    const details = await client.getClientDetails()
    const addresses = extractAddresses(details)

    // Portal requires STORED_CLIENT before backupWallet (AA wallets default to STORED_DATABASE).
    await markSigningSharesStoredClient(client, details)

    const generateResponse = JSON.stringify(shares)
    const { secp256k1: secp256k1BackupShare, ed25519: ed25519BackupShare } =
      await createWalletBackupShares(client, generateResponse)

    // 3. Persist client metadata (never MPC shares)
    await walletStore.set({
      id: created.id,
      clientApiKey: created.clientApiKey,
      sharesConfirmed: false,
      createdAt: new Date().toISOString(),
      userId: userId ?? null,
      addresses,
    })

    try {
      await ensureGasSponsorship(tatumWallets, GAS_SPONSORSHIP_CHAIN)
    } catch (err) {
      console.warn('[wallet] Gas sponsorship setup on provision failed:', err instanceof Error ? err.message : err)
    }

    res.json({
      clientId: created.id,
      secp256k1Share: shares.SECP256K1?.share ?? null,
      ed25519Share: shares.ED25519?.share ?? null,
      secp256k1BackupShare,
      ed25519BackupShare,
      addresses,
      isAccountAbstracted: Boolean(details.isAccountAbstracted),
    })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Wallet provisioning failed' })
  }
})

// POST /api/wallet/confirm
// Called after the client has safely stored (encrypted) their MPC share.
// Returns the wallet addresses (only available after share confirmation).
app.post('/api/wallet/confirm', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Tatum Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    userId: z.string().optional(),
    encryptedBackupShares: z.object({
      secp256k1: z.object({ iv: z.string(), salt: z.string(), data: z.string() }).optional(),
      ed25519: z.object({ iv: z.string(), salt: z.string(), data: z.string() }).optional(),
    }).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: 'clientId is required' }); return }

  const record = tatumWallets
    ? await ensureWalletRecord(tatumWallets, parsed.data.clientId, { userId: parsed.data.userId })
    : await walletStore.get(parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Client not found in Tatum custodian' }); return
  }
  try {
    const signingToken = await resolveClientSigningToken(tatumWallets, record)
    const client = tatumWallets.initClient({ token: signingToken })
    const details = await client.getClientDetails()

    const pairIds = (details.wallets ?? []).flatMap(w =>
      (w.signingSharePairs ?? []).flatMap(p => (p.id ? [p.id] : []))
    )
    if (pairIds.length > 0) {
      await markSigningSharesStoredClient(client, details)
    }

    if (parsed.data.encryptedBackupShares) {
      try {
        await registerPortalBackupShares(client, details, parsed.data.encryptedBackupShares)
      } catch (err) {
        console.warn(
          '[wallet] Portal backup share registration failed:',
          err instanceof Error ? err.message : err,
        )
      }
    }

    // Enable gas sponsorship so users can transact with USDC/USDT without holding ETH
    try {
      await ensureGasSponsorship(tatumWallets, GAS_SPONSORSHIP_CHAIN)
    } catch (err) {
      console.warn('[wallet] Gas sponsorship setup failed:', err instanceof Error ? err.message : err)
    }

    // Re-fetch details to get the confirmed addresses
    const confirmed = await client.getClientDetails()
    const addresses = extractAddresses(confirmed)

    await walletStore.confirm(parsed.data.clientId, {
      userId: parsed.data.userId ?? record.userId,
      addresses,
    })

    res.json({ ok: true, addresses, isAccountAbstracted: Boolean(confirmed.isAccountAbstracted) })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Confirm failed' })
  }
})

// GET /api/wallet/active?userId=… — the user's canonical (last created/upgraded) wallet.
// Devices compare this against their local clientId to detect they're on a stale wallet.
app.get('/api/wallet/active', async (req, res) => {
  const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : ''
  if (!userId) { res.status(400).json({ error: 'userId is required' }); return }
  try {
    const record = await fetchActiveWalletByUser(userId)
    if (!record) { res.json({ clientId: null }); return }
    res.json({
      clientId: record.id,
      evmAddress: record.evmAddress ?? primaryEvmAddress(record.addresses),
      solanaAddress: record.solanaAddress ?? primarySolanaAddress(record.addresses),
      addresses: record.addresses,
      activatedAt: record.activatedAt,
    })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'lookup failed' })
  }
})

// POST /api/wallet/activate — mark the wallet this device restored from Drive as the
// user's canonical/active wallet. Drive-current is the source of truth, so every device
// restoring it agrees on the same clientId (no flip-flop). Stale cached devices differ.
app.post('/api/wallet/activate', async (req, res) => {
  const schema = z.object({ clientId: z.string().min(1), userId: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: 'clientId and userId are required' }); return }
  try {
    await walletStore.syncMeta(parsed.data.clientId, { userId: parsed.data.userId })
    await markWalletActive(parsed.data.clientId)
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'activate failed' })
  }
})

// POST /api/wallet/export/session — mint client session token for in-browser backup step
app.post('/api/wallet/export/session', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({ clientId: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId is required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  try {
    const sessionToken = await mintExportSessionToken(tatumWallets, parsed.data.clientId)
    res.json({ sessionToken })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Export session failed' })
  }
})

// POST /api/wallet/export/retrofit-backup — derive backup shares from legacy signing shares (server-side; avoids browser CORS)
app.post('/api/wallet/export/retrofit-backup', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    secp256k1Share: z.string().min(1),
    ed25519Share: z.string().min(1),
    encryptedBackupShares: z.object({
      secp256k1: z.object({ iv: z.string(), salt: z.string(), data: z.string() }),
      ed25519: z.object({ iv: z.string(), salt: z.string(), data: z.string() }),
    }).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId and both signing shares are required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  try {
    const signing = {
      secp256k1: parsed.data.secp256k1Share,
      ed25519: parsed.data.ed25519Share,
    }
    const backup = parsed.data.encryptedBackupShares
      ? await retrofitAndRegisterBackupShares(
          tatumWallets,
          parsed.data.clientId,
          signing,
          parsed.data.encryptedBackupShares,
        )
      : await retrofitBackupFromSigningShares(tatumWallets, parsed.data.clientId, signing)
    res.json({
      secp256k1BackupShare: backup.secp256k1,
      ed25519BackupShare: backup.ed25519,
      registered: Boolean(parsed.data.encryptedBackupShares),
    })
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not create backup shares from signing shares',
    })
  }
})

// POST /api/wallet/export/register-backup — mark encrypted backup shares stored on Portal
app.post('/api/wallet/export/register-backup', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    encryptedBackupShares: z.object({
      secp256k1: z.object({ iv: z.string(), salt: z.string(), data: z.string() }),
      ed25519: z.object({ iv: z.string(), salt: z.string(), data: z.string() }),
    }),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId and encrypted backup shares are required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  try {
    await registerPortalBackupForClient(
      tatumWallets,
      parsed.data.clientId,
      parsed.data.encryptedBackupShares,
    )
    res.json({ ok: true })
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not register backup shares on Portal',
    })
  }
})

// POST /api/wallet/export/prepare — queue eject prep (responds before Tatum calls finish)
app.post('/api/wallet/export/prepare', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({ clientId: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId is required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  const job = createExportPrepareJob()
  res.status(202).json({ jobId: job.id, status: 'pending' })
  runExportPrepareInBackground({
    jobId: job.id,
    sdk: tatumWallets,
    clientId: parsed.data.clientId,
  })
})

// GET /api/wallet/export/jobs/:jobId — poll export prepare result
app.get('/api/wallet/export/jobs/:jobId', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const job = getExportPrepareJob(req.params.jobId)
  if (!job) {
    res.status(404).json({ error: 'Export job not found' }); return
  }
  res.json({
    jobId: job.id,
    status: job.status,
    result: job.result,
    error: job.error,
  })
})

// POST /api/wallet/export/complete — finalize eject after client reconstructed keys
app.post('/api/wallet/export/complete', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    walletIds: z.array(z.string().min(1)).min(1),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId and walletIds are required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  try {
    await completeWalletExport(tatumWallets, parsed.data.clientId, parsed.data.walletIds)
    res.json({ ok: true })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Export complete failed' })
  }
})

// POST /api/wallet/session — mint & cache signing token before a slow MPC sign
app.post('/api/wallet/session', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({ clientId: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId is required' }); return
  }
  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }
  try {
    await resolveClientSigningToken(tatumWallets, record)
    await ensureGasSponsorship(tatumWallets, GAS_SPONSORSHIP_CHAIN)
    res.json({ ok: true })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Session failed' })
  }
})

// POST /api/wallet/withdraw — queue send (responds before proxy timeout)
app.post('/api/wallet/withdraw', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    share: z.string().min(1),
    chain: z.string().min(1),
    token: z.string().min(1),
    amount: z.string().min(1),
    toAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid withdraw request' }); return
  }

  const record = tatumWallets
    ? await ensureWalletRecord(tatumWallets, parsed.data.clientId)
      ?? (parsed.data.walletAddress
        ? await walletStore.getByEvmAddress(parsed.data.walletAddress)
        : null)
    : await walletStore.get(parsed.data.clientId)
      ?? (parsed.data.walletAddress
        ? await walletStore.getByEvmAddress(parsed.data.walletAddress)
        : null)
  if (!record) {
    res.status(404).json({ error: 'Wallet not found' }); return
  }

  const wallet = parsed.data.walletAddress
    ?? record.addresses?.[parsed.data.chain === 'bsc-mainnet' ? 'bsc-mainnet' : 'ethereum-mainnet']
  const job = createSwapJob()
  res.status(202).json({ jobId: job.id, status: 'pending' })

  void runWithdrawInBackground({
    jobId: job.id,
    sdk: tatumWallets,
    record,
    walletChain: walletChainForId(parsed.data.chain),
    chain: parsed.data.chain,
    share: parsed.data.share,
    apiKey: TATUM_API_KEY,
    walletAddress: wallet,
    body: {
      chain: parsed.data.chain,
      token: parsed.data.token,
      amount: parsed.data.amount,
      toAddress: parsed.data.toAddress,
    },
    onSuccess: wallet && TATUM_API_KEY
      ? async () => {
          const pending = await listDepositActions(wallet)
          await reconcileDepositActions({
            evmAddress: wallet,
            apiKey: TATUM_API_KEY,
            actions: pending,
          })
        }
      : undefined,
  })
})

// GET /api/wallet/aa-check?clientId= — gasless / account-abstraction status
app.get('/api/wallet/aa-check', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const { clientId } = req.query as Record<string, string>
  if (!clientId) {
    res.status(400).json({ error: 'clientId is required' }); return
  }
  try {
    const status = await walletAaStatus({ sdk: tatumWallets, clientId })
    res.json(status)
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AA check failed' })
  }
})

// GET /api/config — public app configuration (active chain drives the whole app)
app.get('/api/config', (_req, res) => {
  res.json(getAppSettings())
})

// GET /api/admin/settings — current app settings (admin — includes commission wallet)
app.get('/api/admin/settings', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  res.json(getAdminAppSettings())
})

// GET /api/admin/activity — recent activity across all users + commission summary (admin)
app.get('/api/admin/activity', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const type = typeof req.query.type === 'string' ? req.query.type : undefined
  const allowed = ['buy', 'sell', 'commission', 'deposit', 'withdraw']
  try {
    const [events, commissionSummary] = await Promise.all([
      fetchAllActivity({ type: allowed.includes(type ?? '') ? type as never : undefined, limit: 100 }),
      fetchCommissionSummary(),
    ])
    res.json({ events, commissionSummary })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load activity' })
  }
})

// POST /api/admin/settings/commission — set brokerage commission rate + receiving wallet (admin)
app.post('/api/admin/settings/commission', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const schema = z.object({
    ratePct: z.number().min(0).max(MAX_COMMISSION_PCT),
    // Empty string clears the wallet (disables commission on that family).
    wallet: z.string().regex(/^(0x[a-fA-F0-9]{40})?$/, 'wallet must be a valid 0x address or empty'),
    walletSolana: z.string().regex(/^([1-9A-HJ-NP-Za-km-z]{32,44})?$/, 'Solana wallet must be a valid base58 address or empty').optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid commission settings' })
    return
  }
  try {
    const email = adminEmailFromHeader(req)
    const settings = await setCommissionSettings(parsed.data, email)
    res.json(settings)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to set commission' })
  }
})

// POST /api/admin/settings/active-chain — change the app-wide active chain (admin)
app.post('/api/admin/settings/active-chain', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const schema = z.object({ chain: z.enum(SUPPORTED_ACTIVE_CHAINS) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: `chain must be one of: ${SUPPORTED_ACTIVE_CHAINS.join(', ')}` })
    return
  }
  try {
    const email = adminEmailFromHeader(req)
    const settings = await setActiveChain(parsed.data.chain, email)
    console.log(`[settings] active-chain set to ${settings.activeChain} by ${email}`)
    res.json(settings)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to set active chain' })
  }
})

// GET /api/admin/me — check if signed-in email is an admin
app.get('/api/admin/me', async (req, res) => {
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  const email = adminEmailFromHeader(req)
  if (!email) {
    res.status(401).json({ error: 'x-admin-email header required' }); return
  }
  try {
    const admin = await isAdminEmail(email)
    const admins = admin ? await listAdmins() : []
    res.json({ email, admin, admins })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Admin check failed' })
  }
})

// GET /api/admin/users — list admins
app.get('/api/admin/users', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  try {
    const admins = await listAdmins()
    res.json({ admins })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'List failed' })
  }
})

// POST /api/admin/users — grant admin
app.post('/api/admin/users', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const schema = z.object({ email: z.string().email() })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email is required' }); return
  }
  const actor = adminEmailFromHeader(req)!
  try {
    const admin = await grantAdmin(parsed.data.email, actor)
    res.json({ ok: true, admin })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Grant failed' })
  }
})

// DELETE /api/admin/users/:email — revoke admin
app.delete('/api/admin/users/:email', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  const email = decodeURIComponent(req.params.email ?? '')
  if (!email.includes('@')) {
    res.status(400).json({ error: 'Valid email is required' }); return
  }
  const actor = adminEmailFromHeader(req)!
  try {
    await revokeAdmin(email, actor)
    res.json({ ok: true })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Revoke failed' })
  }
})

// POST /api/admin/reset-wallets — wipe tracked wallets + close deposit actions
app.post('/api/admin/reset-wallets', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  try {
    const walletsRemoved = await deleteAllWalletClients()
    const depositsClosed = await completeAllDepositActions()
    res.json({ ok: true, walletsRemoved, depositsClosed })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Reset failed' })
  }
})

// GET /api/admin/wallets/db — all wallet_clients rows (metadata only)
app.get('/api/admin/wallets/db', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  try {
    const clients = await listAllWalletClients()
    res.json({ wallets: clients.map(walletClientSummary) })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'List failed' })
  }
})

// GET /api/admin/wallets/tatum — custodian client list (metadata only)
app.get('/api/admin/wallets/tatum', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const take = Math.min(Number(req.query.take) || 50, 100)
  try {
    const page = await withTimeout(20_000, 'Tatum listClients', () =>
      tatumWallets.custodian.listClients({ query: { take } }),
    )
    const wallets = (page.results ?? []).map(client => ({
      clientId: client.id,
      createdAt: client.createdAt ?? null,
      isAccountAbstracted: client.isAccountAbstracted ?? null,
      addresses: extractAddresses(client),
      walletCount: client.wallets?.length ?? 0,
    }))
    res.json({ wallets, cursor: page.metadata?.cursor ?? null })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Tatum list failed' })
  }
})

// GET /api/admin/vault — imported Drive backups + snapshots
app.get('/api/admin/vault', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  try {
    const entries = await listVaultEntries()
    res.json({ entries })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Vault list failed' })
  }
})

// POST /api/admin/vault/import-drive — store encrypted Drive backup JSON for future recovery
app.post('/api/admin/vault/import-drive', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  const schema = z.object({
    backup: z.union([z.string(), z.record(z.string(), z.unknown())]),
    label: z.string().optional(),
    notes: z.string().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'backup JSON is required' }); return
  }
  try {
    const meta = parseDriveBackupMeta(parsed.data.backup)
    const entry = await importDriveBackupToVault({
      raw: parsed.data.backup,
      label: parsed.data.label,
      notes: parsed.data.notes,
    })
    res.json({ ok: true, meta, entry })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' })
  }
})

// POST /api/admin/vault/snapshot-db — copy wallet_clients metadata into vault
app.post('/api/admin/vault/snapshot-db', async (req, res) => {
  if (!await requireAdmin(req, res)) return
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' }); return
  }
  try {
    const count = await snapshotDbClientsToVault()
    res.json({ ok: true, count })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Snapshot failed' })
  }
})

// POST /api/wallet/sync — link restored wallet to user + refresh addresses (no secrets)
app.post('/api/wallet/sync', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    userId: z.string().optional(),
    addresses: z.record(z.string()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId is required' }); return
  }

  const record = await ensureWalletRecord(tatumWallets, parsed.data.clientId, {
    userId: parsed.data.userId,
    addresses: parsed.data.addresses,
  })
  if (!record) {
    res.status(404).json({ error: 'Wallet not found in Tatum custodian' }); return
  }

  await walletStore.syncMeta(parsed.data.clientId, {
    userId: parsed.data.userId,
    addresses: parsed.data.addresses,
  })
  res.json({ ok: true, rehydrated: !record.clientApiKey })
})

// POST /api/wallet/rehydrate — explicit Tatum custodian backfill for a clientId
app.post('/api/wallet/rehydrate', async (req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Wallet SDK not configured' }); return
  }
  const schema = z.object({
    clientId: z.string().min(1),
    userId: z.string().optional(),
    addresses: z.record(z.string()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'clientId is required' }); return
  }

  const record = await rehydrateClientFromTatum(tatumWallets, parsed.data.clientId, {
    userId: parsed.data.userId,
    addresses: parsed.data.addresses,
  })
  if (!record) {
    res.status(404).json({ error: 'Wallet not found in Tatum custodian' }); return
  }

  if (parsed.data.userId || parsed.data.addresses) {
    await walletStore.syncMeta(parsed.data.clientId, {
      userId: parsed.data.userId,
      addresses: parsed.data.addresses,
    })
  }

  res.json({ ok: true, sharesConfirmed: record.sharesConfirmed })
})

// ── Static file serving for production builds ────────────────────────────────
// Agentic layer: MCP endpoint (external agents) + REST tools for the in-browser
// local LLM. Registered before the static/SPA fallback so /mcp and /api/agent/* win.
registerAgentRoutes(app)

const distPath = resolve(__dirname, '../dist')
if (existsSync(distPath)) {
  app.use(express.static(distPath))
  // JSON 404 for unknown API routes (never return SPA HTML for /api)
  app.all('/api/{*path}', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.path}` })
  })
  // SPA fallback for client-side routes only
  app.get('/{*path}', (req, res) => {
    res.sendFile(resolve(distPath, 'index.html'))
  })
  console.log(`[server] Serving static build from ${distPath}`)
}

const server = app.listen(PORT, () => {
  console.log(`[server] Tatum Stocks API running on http://localhost:${PORT}`)
  void initDb().then(ok => {
    startMarketRefreshLoop(refreshMarketsDataFresh)
    // Give the platform agent its own ENS identity gaslessly (no manual subname step).
    void ensureAgentSubname(WEBHOOK_PUBLIC_URL ? `${WEBHOOK_PUBLIC_URL}/mcp` : null)
      .catch(err => console.warn('[ens] agent subname init failed:', err instanceof Error ? err.message : err))
    if (ok) {
      void loadAppSettings()
      void loadWalletLinks()
      void loadAgentTokens()
      void loadSubAgentProfiles()
      void loadHederaWallets()
      if (tatumWallets) {
        void syncWalletClientsOnStartup(tatumWallets).catch(err => {
          console.warn('[wallet] Startup wallet sync failed:', err instanceof Error ? err.message : err)
        })
        void ensureGasSponsorship(tatumWallets, GAS_SPONSORSHIP_CHAIN)
          .then(status => {
            console.log(`[gas] ${GAS_SPONSORSHIP_CHAIN} sponsorship ready (${status?.gasUsage ?? 0}/${status?.allowanceLimit ?? 0} used)`)
          })
          .catch(err => {
            console.warn('[gas] Gas sponsorship not ready on Ethereum:', err instanceof Error ? err.message : err)
          })
      }
    }
  })
  if (!TATUM_API_KEY) {
    console.warn('[server] Set TATUM_API_KEY in .env.local to enable live data')
  }
  if (!WEBHOOK_PUBLIC_URL) {
    console.warn('[server] Set WEBHOOK_PUBLIC_URL (e.g. https://stocks.productshiv.com) for deposit webhooks')
  } else {
    console.log(`[server] Webhook URL: ${webhookUrl()}`)
  }
  if (!WEBHOOK_HMAC_SECRET) {
    console.warn('[server] Set WEBHOOK_HMAC_SECRET to verify Tatum webhook signatures')
  } else if (TATUM_API_KEY) {
    void enableTatumWebhookHmac(tatumPut, WEBHOOK_HMAC_SECRET)
      .then(() => console.log('[server] Tatum webhook HMAC digest enabled'))
      .catch(err => console.warn('[server] Failed to enable Tatum HMAC:', err instanceof Error ? err.message : err))
  }
})

server.timeout = 120_000
server.headersTimeout = 125_000
server.requestTimeout = 120_000
