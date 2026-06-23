import express from 'express'
import cors from 'cors'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TatumWalletsSdk, WalletChain, type ClientDetails } from '@tatumio/wallet-sdk'
import { z } from 'zod'
import { walletStore } from './walletStore.js'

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

// ── Stock ticker mapping (xStocks → underlying) ────────────────────────────
const STOCK_TICKERS: Record<string, string> = {
  NVDAx: 'NVDA', AAPLx: 'AAPL', TSLAx: 'TSLA', MSFTx: 'MSFT',
  GOOGLx: 'GOOGL', SPYx: 'SPY', QQQx: 'QQQ',
}

const CRYPTO_OHLCV: Record<string, string> = {
  ETH: 'ETH', WBTC: 'WBTC', LINK: 'LINK', UNI: 'UNI', AAVE: 'AAVE',
  USDT: 'USDT', USDC: 'USDC',
}

// ── Chart cache (10 min TTL) ────────────────────────────────────────────────
const chartCache = new Map<string, { closes: number[]; ts: number }>()
const CHART_TTL = 10 * 60_000

async function fetchYahooCloses(ticker: string, candles: number): Promise<number[]> {
  const range = candles <= 30 ? '1mo' : '3mo'
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TatumStocks/1.0)' },
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) throw new Error(`Yahoo chart ${res.status}`)
  const data = await res.json() as {
    chart?: { result?: Array<{ indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }
  }
  const raw = data?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? []
  const closes = raw.filter((c): c is number => c !== null && c > 0)
  return closes.slice(-candles)
}

async function fetchTatumCloses(symbol: string, candles: number): Promise<number[]> {
  const unixFrom = Date.now() - candles * 24 * 60 * 60 * 1000
  const data = await tatum(
    `/v4/data/rate/symbol/OHLCV/batch?symbol=${symbol}&unixFrom=${unixFrom}&numberOfCandles=${Math.min(candles, 50)}&interval=1d`
  ) as Array<{ close: string }>
  return data.map(c => parseFloat(c.close)).filter(n => !isNaN(n) && n > 0)
}

async function getChartCloses(symbol: string, sector: string, candles: number): Promise<number[]> {
  const key = `${symbol}:${candles}`
  const cached = chartCache.get(key)
  if (cached && Date.now() - cached.ts < CHART_TTL) return cached.closes

  let closes: number[] = []
  if (sector === 'xStocks') {
    const ticker = STOCK_TICKERS[symbol]
    if (ticker) closes = await fetchYahooCloses(ticker, candles)
  } else {
    const ohlcvSymbol = CRYPTO_OHLCV[symbol]
    if (ohlcvSymbol) closes = await fetchTatumCloses(ohlcvSymbol, candles)
  }

  chartCache.set(key, { closes, ts: Date.now() })
  return closes
}

// ── Express app ─────────────────────────────────────────────────────────────
const app = express()
app.use(cors())
app.use(express.json())

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, apiKeySet: Boolean(TATUM_API_KEY) })
})

// GET /api/stocks — curated list with live prices
app.get('/api/stocks', async (_req, res) => {
  try {
    const results = await Promise.all(
      STOCKS.map(async (s) => {
        try {
          const price = s.isNative
            ? await getNativePrice(s.symbol)
            : await getContractPrice(s.chain, s.contract)
          return { ...s, price, error: null }
        } catch (err) {
          return { ...s, price: null, error: err instanceof Error ? err.message : 'Price unavailable' }
        }
      })
    )
    res.json({ stocks: results })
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
    const closes = await getChartCloses(symbol, sector, candles)
    res.json({ symbol, sector, closes })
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
})
