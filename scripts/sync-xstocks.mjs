#!/usr/bin/env node
/** Regenerate server/stocks.ts from https://api.xstocks.fi/api/v2/public/assets */
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../server/stocks.ts')
const TRADE_NETWORK = process.env.XSTOCKS_NETWORK ?? 'Ethereum'

const CHAIN_BY_NETWORK = {
  Solana: 'solana-mainnet',
  BinanceSmartChain: 'bsc-mainnet',
  Ethereum: 'ethereum-mainnet',
}
const LABEL_BY_NETWORK = {
  Solana: 'Solana',
  BinanceSmartChain: 'BSC',
  Ethereum: 'Ethereum',
}

async function fetchPage(page) {
  const res = await fetch(`https://api.xstocks.fi/api/v2/public/assets?page=${page}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  })
  if (!res.ok) throw new Error(`xstocks API ${res.status} page ${page}`)
  return res.json()
}

async function fetchAll() {
  const items = []
  let page = 0
  for (;;) {
    const data = await fetchPage(page)
    items.push(...data.nodes)
    if (!data.page?.hasNextPage) break
    page += 1
  }
  return items
}

function esc(s) {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

const chain = CHAIN_BY_NETWORK[TRADE_NETWORK]
const chainLabel = LABEL_BY_NETWORK[TRADE_NETWORK]
if (!chain) {
  throw new Error(`Unknown XSTOCKS_NETWORK "${TRADE_NETWORK}" — use Solana, BinanceSmartChain, or Ethereum`)
}

const items = await fetchAll()
const xstocks = items
  .map(a => {
    const dep = a.deployments?.find(d => d.network === TRADE_NETWORK)
    if (!dep?.address) return null
    if (TRADE_NETWORK === 'Solana' && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(dep.address)) return null
    if ((TRADE_NETWORK === 'BinanceSmartChain' || TRADE_NETWORK === 'Ethereum') && !dep.address.startsWith('0x')) {
      return null
    }
    return {
      symbol: a.symbol,
      name: a.name,
      contract: TRADE_NETWORK === 'Solana' ? dep.address : dep.address.toLowerCase(),
    }
  })
  .filter(Boolean)
  .sort((a, b) => a.symbol.localeCompare(b.symbol))

const nativeRows = {
  'solana-mainnet': [
    "  { symbol: 'SOL',  name: 'Solana',   contract: 'So11111111111111111111111111111111111111112', chain: 'solana-mainnet', sector: 'Crypto', isNative: true },",
    "  { symbol: 'USDC', name: 'USD Coin', contract: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', chain: 'solana-mainnet', sector: 'Stablecoin' },",
  ],
  'bsc-mainnet': [
    "  { symbol: 'BNB',   name: 'BNB',      contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'bsc-mainnet', sector: 'Crypto', isNative: true },",
    "  { symbol: 'USDT',  name: 'Tether',   contract: '0x55d398326f99059fF775485246999027B3197955', chain: 'bsc-mainnet', sector: 'Stablecoin' },",
    "  { symbol: 'USDC',  name: 'USD Coin', contract: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', chain: 'bsc-mainnet', sector: 'Stablecoin' },",
  ],
  'ethereum-mainnet': [
    "  { symbol: 'ETH',   name: 'Ethereum', contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'ethereum-mainnet', sector: 'Crypto', isNative: true },",
    "  { symbol: 'USDC',  name: 'USD Coin', contract: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', chain: 'ethereum-mainnet', sector: 'Stablecoin' },",
    "  { symbol: 'USDT',  name: 'Tether',   contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', chain: 'ethereum-mainnet', sector: 'Stablecoin' },",
  ],
}

const lines = [
  `/** Tradable assets on ${chainLabel} — official Backed xStock deployments.`,
  ` *  Source: https://api.xstocks.fi/api/v2/public/assets (${TRADE_NETWORK})`,
  ' *  Products: https://xstocks.fi/products',
  ' *  Regenerate: XSTOCKS_NETWORK=Ethereum npm run sync:stocks',
  ' */',
  'export interface StockAsset {',
  '  symbol: string',
  '  name: string',
  '  contract: string',
  '  chain: string',
  '  sector: string',
  '  isNative?: boolean',
  '}',
  '',
  'export const STOCKS: readonly StockAsset[] = [',
  `  // ── xStocks (${chainLabel}) ─────────────────────────────────────────────────`,
  ...xstocks.map(x => `  { symbol: '${esc(x.symbol)}', name: '${esc(x.name)}', contract: '${x.contract}', chain: '${chain}', sector: 'xStocks' },`),
  `  // ── Stables + gas on ${chainLabel} ─────────────────────────────────────────`,
  ...nativeRows[chain],
  ']',
  '',
  'export const STOCK_SYMBOLS = new Set(STOCKS.map(s => s.symbol))',
  '',
  'export const XSTOCK_SYMBOLS = new Set(',
  "  STOCKS.filter(s => s.sector === 'xStocks').map(s => s.symbol),",
  ')',
  '',
  '/** xStock symbol → underlying US ticker (NVDAx → NVDA). */',
  'export function stockTicker(symbol: string): string | null {',
  '  if (!XSTOCK_SYMBOLS.has(symbol)) return null',
  "  return symbol.replace(/x$/i, '').replace(/\\./g, '-')",
  '}',
  '',
]

writeFileSync(OUT, lines.join('\n'))
console.log(`Wrote ${xstocks.length} xStocks on ${chain} → ${OUT}`)
