import express from 'express'
import cors from 'cors'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TatumWalletsSdk, WalletChain, type ClientDetails } from '@tatumio/wallet-sdk'
import { z } from 'zod'
import { walletStore } from './walletStore.js'
import { notificationStore } from './notificationStore.js'
import { createDepositSubscriptions, parseWebhookNotification, type WebhookPayload } from './tatumNotifications.js'
import { enableTatumWebhookHmac, verifyWebhookDigest } from './webhookHmac.js'
import {
  fetchContractRatesBatch,
  fetchSymbolRatesBatch,
  fetchPriceChangeBatch,
  fetchOhlcvCloses,
} from './tatumRates.js'
import { fetchYahooChange24h, fetchYahooStockChart } from './yahooStocks.js'

const STOCK_TICKERS: Record<string, string> = {
  NVDAx: 'NVDA', AAPLx: 'AAPL', TSLAx: 'TSLA', MSFTx: 'MSFT',
  GOOGLx: 'GOOGL', SPYx: 'SPY', QQQx: 'QQQ',
}

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Env loader (no dotenv dep) ─────────────────────────────────────────────
function loadEnv() {
  try {
    const raw = readFileSync(resolve(__dirname, '../.env.local'), 'utf8')
    for (const line of raw.split('\n')) {
      const stripped = line.trim()
      if (!stripped || stripped.startsWith('#')) continue
      const eq = stripped.indexOf('=')
      if (eq < 0) continue
      const key = stripped.slice(0, eq).trim()
      const value = stripped.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      if (key && !(key in process.env)) process.env[key] = value
    }
  } catch {}
}
loadEnv()

const TATUM_API_KEY = process.env.TATUM_API_KEY ?? ''
const TATUM_BASE = 'https://api.tatum.io'
const PORT = Number(process.env.PORT ?? 4000)
const WEBHOOK_PUBLIC_URL = (process.env.WEBHOOK_PUBLIC_URL ?? process.env.PUBLIC_URL ?? '').replace(/\/$/, '')
const WEBHOOK_HMAC_SECRET = process.env.WEBHOOK_HMAC_SECRET ?? ''

// Tatum Wallet SDK (MPC custodial wallets)
const tatumWallets = TATUM_API_KEY ? new TatumWalletsSdk({ apiKey: TATUM_API_KEY }) : null

const EVM_CHAINS = ['ethereum-mainnet', 'base-mainnet', 'polygon-mainnet', 'arb-one-mainnet']

function extractAddresses(details: ClientDetails): Record<string, string> {
  const namespaces = details.metadata?.namespaces ?? {}
  const out: Record<string, string> = {}

  // Find any EVM-compatible address (SECP256K1 curve)
  let evmAddress: string | undefined
  for (const [, value] of Object.entries(namespaces)) {
    if (value?.address && (value?.curve === 'SECP256K1' || value?.curve === 'secp256k1' || !value?.curve)) {
      evmAddress = value.address
      break
    }
  }
  if (!evmAddress) {
    // Fall back to any address present
    for (const [, value] of Object.entries(namespaces)) {
      if (value?.address) { evmAddress = value.address; break }
    }
  }

  if (evmAddress) {
    for (const chain of EVM_CHAINS) out[chain] = evmAddress
  }

  // Solana
  const solNs = namespaces['Solana'] ?? namespaces['solana'] ?? namespaces['ED25519']
  if (solNs?.address) out['solana-mainnet'] = solNs.address

  return out
}

if (!TATUM_API_KEY) {
  console.warn('[server] ⚠️  TATUM_API_KEY not set — copy .env.example to .env.local and add your key')
}

// ── Curated token list ────────────────────────────────────────────────────────
// xStocks = tokenized equities by Kraken × Backed Finance (ethereum-mainnet, ERC-20, 1:1 backed)
// Crypto = native DeFi tokens
const STOCKS = [
  // ── xStocks (tokenized equities via Kraken × Backed Finance) ──────────────
  { symbol: 'NVDAx', name: 'NVIDIA xStock',    contract: '0xc845b2894dBddd03858fd2D643B4eF725fE0849d', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'AAPLx', name: 'Apple xStock',     contract: '0x9d275685dc284c8eb1c79f6aba7a63dc75ec890a', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'TSLAx', name: 'Tesla xStock',     contract: '0x8aD3c73F833d3F9A523aB01476625F269aEB7Cf0', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'MSFTx', name: 'Microsoft xStock', contract: '0x5621737f42dae558b81269fcb9e9e70c19aa6b35', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'GOOGLx',name: 'Alphabet xStock',  contract: '0xe92f673ca36c5e2efd2de7628f815f84807e803f', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'SPYx',  name: 'S&P 500 xStock',   contract: '0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'QQQx',  name: 'Nasdaq xStock',    contract: '0xa753a7395cae905cd615da0b82a53e0560f250af', chain: 'ethereum-mainnet', sector: 'xStocks' },
  // ── Crypto ────────────────────────────────────────────────────────────────
  { symbol: 'WBTC',  name: 'Wrapped Bitcoin',  contract: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'ETH',   name: 'Ethereum',         contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'ethereum-mainnet', sector: 'Crypto', isNative: true },
  { symbol: 'LINK',  name: 'Chainlink',        contract: '0x514910771af9ca656af840dff83e8264ecf986ca', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'UNI',   name: 'Uniswap',          contract: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'AAVE',  name: 'Aave',             contract: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'USDT',  name: 'Tether',           contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', chain: 'ethereum-mainnet', sector: 'Stablecoin' },
  { symbol: 'USDC',  name: 'USD Coin',         contract: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', chain: 'ethereum-mainnet', sector: 'Stablecoin' },
]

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

// Tatum requires separate calls per token type — "native,fungible" is invalid
async function fetchWalletPortfolio(chain: string, addresses: string): Promise<unknown[]> {
  const fetchType = async (tokenTypes: string) => {
    const data = await tatum(
      `/v4/data/wallet/portfolio?chain=${chain}&addresses=${addresses}&tokenTypes=${tokenTypes}`
    ) as { result?: unknown[] }
    return Array.isArray(data?.result) ? data.result : []
  }

  const [nativeItems, fungibleItems] = await Promise.all([
    fetchType('native'),
    fetchType('fungible'),
  ])
  return [...nativeItems, ...fungibleItems]
}

const CONTRACT_SYMBOLS = Object.fromEntries(
  STOCKS.map(s => [s.contract.toLowerCase(), s.symbol])
)

const CRYPTO_SYMBOLS = new Set(['ETH', 'WBTC', 'LINK', 'UNI', 'AAVE', 'USDT', 'USDC'])

// ── Yahoo quote cache for xStocks (60s TTL) ───────────────────────────────────
const yahooCache = new Map<string, { change24h: number | null; ts: number }>()
const YAHOO_TTL = 60_000

async function getYahooChange(symbol: string): Promise<number | null> {
  const ticker = STOCK_TICKERS[symbol]
  if (!ticker) return null

  const cached = yahooCache.get(symbol)
  if (cached && Date.now() - cached.ts < YAHOO_TTL) return cached.change24h

  const quote = await fetchYahooChange24h(ticker)
  yahooCache.set(symbol, { change24h: quote, ts: Date.now() })
  return quote
}

// ── Markets cache (30s TTL) ───────────────────────────────────────────────────
type MarketRow = typeof STOCKS[number] & { price: number | null; change24h: number | null; error: string | null }
let marketsCache: { rows: MarketRow[]; ts: number } | null = null
const MARKETS_TTL = 30_000

async function fetchMarketsData(): Promise<MarketRow[]> {
  if (marketsCache && Date.now() - marketsCache.ts < MARKETS_TTL) {
    return marketsCache.rows
  }

  const contracts = STOCKS.filter(s => !s.isNative)
  const natives = STOCKS.filter(s => s.isNative)
  const cryptoForChange = STOCKS.filter(s =>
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

  const [contractPrices, nativePrices, yahooChanges] = await Promise.all([
    fetchContractRatesBatch(tatumPost, contracts.map(s => ({
      chain: s.chain,
      contractAddress: s.contract,
      batchId: s.symbol,
    }))),
    fetchSymbolRatesBatch(tatumPost, natives.map(s => ({
      symbol: s.symbol,
      batchId: s.symbol,
    }))),
    Promise.all(
      STOCKS.filter(s => s.sector === 'xStocks').map(async s => {
        try {
          const change24h = await getYahooChange(s.symbol)
          return [s.symbol, change24h] as const
        } catch {
          return [s.symbol, null] as const
        }
      }),
    ).then(entries => new Map(entries)),
  ])

  const rows: MarketRow[] = STOCKS.map(s => {
    try {
      const price = s.isNative
        ? (nativePrices.get(s.symbol) ?? null)
        : (contractPrices.get(s.symbol) ?? null)

      if (price != null) {
        const key = s.isNative ? `native:${s.symbol}` : `${s.chain}:${s.contract.toLowerCase()}`
        priceCache.set(key, { value: price, ts: Date.now() })
      }

      let change24h: number | null = null
      if (s.sector === 'xStocks') {
        change24h = yahooChanges.get(s.symbol) ?? null
      } else if (CRYPTO_SYMBOLS.has(s.symbol)) {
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

  marketsCache = { rows, ts: Date.now() }
  return rows
}

// ── Chart cache (10 min TTL) ─────────────────────────────────────────────────
const chartCache = new Map<string, { closes: number[]; sparkline: number[]; change24h: number | null; ts: number }>()
const CHART_TTL = 10 * 60_000

async function getChartCloses(symbol: string, sector: string, candles: number): Promise<{
  closes: number[]
  sparkline: number[]
  change24h: number | null
}> {
  const key = `${symbol}:${candles}`
  const cached = chartCache.get(key)
  if (cached && Date.now() - cached.ts < CHART_TTL) {
    return { closes: cached.closes, sparkline: cached.sparkline, change24h: cached.change24h }
  }

  let closes: number[] = []
  let sparkline: number[] = []
  let change24h: number | null = null

  if (sector === 'xStocks') {
    const ticker = STOCK_TICKERS[symbol]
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

  chartCache.set(key, { closes, sparkline, change24h, ts: Date.now() })
  return { closes, sparkline, change24h }
}

// ── Express app ─────────────────────────────────────────────────────────────
const app = express()
app.use(cors())
app.use(express.json())

// Health
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    apiKeySet: Boolean(TATUM_API_KEY),
    webhookUrl: webhookUrl(),
    webhookConfigured: Boolean(WEBHOOK_PUBLIC_URL),
    webhookHmacEnabled: Boolean(WEBHOOK_HMAC_SECRET),
  })
})

// POST /api/webhooks/tatum — Tatum notification webhook (deposits, transfers)
app.post('/api/webhooks/tatum', (req, res) => {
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

    const payload = req.body as WebhookPayload
    const to = payload.data?.to
    if (!to) {
      res.status(200).json({ ok: true, ignored: true })
      return
    }

    const parsed = parseWebhookNotification(payload, to)
    if (parsed) {
      const stored = notificationStore.add(parsed)
      console.log(`[webhook] ${stored.title}: ${stored.message} (${stored.txId ?? 'no tx'})`)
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
    chain: z.string().default('ethereum-mainnet'),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid EVM address required' }); return
  }

  const { address, chain } = parsed.data
  const url = webhookUrl()

  if (!WEBHOOK_PUBLIC_URL && process.env.NODE_ENV === 'production') {
    console.warn('[notifications] WEBHOOK_PUBLIC_URL not set — Tatum cannot reach localhost')
  }

  try {
    const result = await createDepositSubscriptions(
      tatumPost,
      url,
      address,
      chain,
    )
    res.json({
      ok: true,
      webhookUrl: url,
      subscribed: notificationStore.isSubscribed(address),
      ...result,
    })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Subscription failed' })
  }
})

// GET /api/notifications?address=0x...&since=ISO
app.get('/api/notifications', (req, res) => {
  const { address, since } = req.query as Record<string, string>
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    res.status(400).json({ error: 'address query param is required' }); return
  }

  const items = notificationStore.listForAddress(address, since)
  res.json({
    notifications: items,
    unreadCount: notificationStore.unreadCount(address),
    subscribed: notificationStore.isSubscribed(address),
  })
})

// POST /api/notifications/read — mark notifications as read
app.post('/api/notifications/read', (req, res) => {
  const schema = z.object({
    address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    ids: z.array(z.string()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'address required' }); return
  }
  notificationStore.markRead(parsed.data.address, parsed.data.ids)
  res.json({ ok: true, unreadCount: notificationStore.unreadCount(parsed.data.address) })
})

// GET /api/stocks — curated list with live Tatum prices + 24h change
app.get('/api/stocks', async (_req, res) => {
  try {
    const stocks = await fetchMarketsData()
    res.json({ stocks })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch stocks' })
  }
})

// GET /api/logo/:ticker — proxy stock logos (avoids hotlink blocks)
app.get('/api/logo/:ticker', async (req, res) => {
  const ticker = String(req.params.ticker).toUpperCase().replace(/[^A-Z0-9.]/g, '')
  if (!ticker) { res.status(400).end(); return }

  const sources = [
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

// GET /api/price?chain=ethereum-mainnet&contractAddress=0x...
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

// GET /api/portfolio?addresses=0x...&chain=ethereum-mainnet
app.get('/api/portfolio', async (req, res) => {
  const { addresses, chain = 'ethereum-mainnet' } = req.query as Record<string, string>
  if (!addresses) {
    res.status(400).json({ error: 'addresses query param is required' }); return
  }
  try {
    const items = await fetchWalletPortfolio(chain, addresses)

    // Enrich each token with a USD price where we can
    const enriched = await Promise.all(
      items.map(async (item: unknown) => {
        const t = item as Record<string, unknown>
        const tokenAddress = t.tokenAddress ? String(t.tokenAddress) : null
        const symbol = tokenAddress
          ? (CONTRACT_SYMBOLS[tokenAddress.toLowerCase()] ?? t.symbol ?? null)
          : 'ETH'
        try {
          let price = 0
          if (!tokenAddress) {
            price = await getNativePrice('ETH')
          } else {
            price = await getContractPrice(chain, tokenAddress)
          }
          const balance = parseFloat(String(t.balance ?? '0'))
          return { ...t, symbol, priceUsd: price, valueUsd: balance * price }
        } catch {
          return { ...t, symbol, priceUsd: null, valueUsd: null }
        }
      })
    )

    const totalUsd = enriched.reduce((sum, t) => sum + (typeof t.valueUsd === 'number' ? t.valueUsd : 0), 0)
    res.json({ portfolio: enriched, totalUsd, chain, addresses })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Portfolio fetch failed' })
  }
})

// GET /api/portfolio/all-chains?addresses=0x... — fetch across all supported chains
const SUPPORTED_CHAINS = [
  'ethereum-mainnet',
  'base-mainnet',
  'polygon-mainnet',
  'arb-one-mainnet',
  'bsc-mainnet',
]

app.get('/api/portfolio/all-chains', async (req, res) => {
  const { addresses } = req.query as Record<string, string>
  if (!addresses) {
    res.status(400).json({ error: 'addresses query param is required' }); return
  }
  try {
    const byChain = await Promise.all(
      SUPPORTED_CHAINS.map(async (chain) => {
        try {
          const items = await fetchWalletPortfolio(chain, addresses)
          return { chain, items }
        } catch {
          return { chain, items: [] }
        }
      })
    )
    const allItems = byChain.flatMap(({ chain, items }) =>
      items.map((item) => ({ ...(item as Record<string, unknown>), chain }))
    )
    res.json({ portfolio: allItems, chains: SUPPORTED_CHAINS })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Multi-chain portfolio fetch failed' })
  }
})

// ── Tatum Wallet SDK routes ──────────────────────────────────────────────────

// POST /api/wallet/provision
// Creates a Tatum MPC client + generates wallet. Returns shares (to be encrypted
// and stored by the client) plus the derived wallet addresses.
app.post('/api/wallet/provision', async (_req, res) => {
  if (!tatumWallets) {
    res.status(503).json({ error: 'Tatum Wallet SDK not configured (missing API key)' }); return
  }
  try {
    // 1. Create custodial client
    const created = await tatumWallets.custodian.createClient({
      body: { isAccountAbstracted: true },
    })
    if (!created.id || !created.clientApiKey) {
      throw new Error('Tatum did not return client id / clientApiKey')
    }

    // 2. Persist to in-memory store
    walletStore.set({
      id: created.id,
      clientApiKey: created.clientApiKey,
      sharesConfirmed: false,
      createdAt: new Date().toISOString(),
    })

    // 3. Generate MPC wallet shares
    const client = tatumWallets.initClient({ token: created.clientApiKey })
    const shares = await client.generateWallet()

    // 4. Fetch addresses from client details
    const details = await client.getClientDetails()
    const addresses = extractAddresses(details)

    res.json({
      clientId: created.id,
      secp256k1Share: shares.SECP256K1?.share ?? null,
      ed25519Share: shares.ED25519?.share ?? null,
      addresses,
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
  const schema = z.object({ clientId: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json({ error: 'clientId is required' }); return }

  const record = walletStore.get(parsed.data.clientId)
  if (!record) {
    res.status(404).json({ error: 'Client not found — server may have restarted' }); return
  }
  try {
    const client = tatumWallets.initClient({ token: record.clientApiKey })
    const details = await client.getClientDetails()

    const pairIds = (details.wallets ?? []).flatMap(w =>
      (w.signingSharePairs ?? []).flatMap(p => (p.id ? [p.id] : []))
    )
    if (pairIds.length > 0) {
      await client.updateSigningSharePairs({
        body: { signingSharePairIds: pairIds, status: 'STORED_CLIENT' },
      })
    }
    walletStore.confirm(parsed.data.clientId)

    // Enable gas sponsorship so users can transact with USDC/USDT without holding ETH
    try {
      await tatumWallets.custodian.updateGasSponsorship({
        path: { chain: WalletChain.ETHEREUM_MAINNET },
        body: { value: '0.1' },
      })
    } catch {
      // Non-fatal — AA wallet still works without explicit sponsorship config
    }

    // Re-fetch details to get the confirmed addresses
    const confirmed = await client.getClientDetails()
    const addresses = extractAddresses(confirmed)

    res.json({ ok: true, addresses })
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Confirm failed' })
  }
})

// ── Static file serving for production builds ────────────────────────────────
const distPath = resolve(__dirname, '../dist')
if (existsSync(distPath)) {
  app.use(express.static(distPath))
  // SPA fallback — never intercept /api routes
  app.get('/{*path}', (req, res) => {
    if (req.path.startsWith('/api')) {
      res.status(404).json({ error: 'Not found' })
      return
    }
    res.sendFile(resolve(distPath, 'index.html'))
  })
  console.log(`[server] Serving static build from ${distPath}`)
}

app.listen(PORT, () => {
  console.log(`[server] Tatum Stocks API running on http://localhost:${PORT}`)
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
