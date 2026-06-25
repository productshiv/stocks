#!/usr/bin/env node
/** Regenerate server/stocks.ts from https://api.xstocks.fi/api/v2/public/assets */
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../server/stocks.ts')

async function fetchPage(page: number) {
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

function esc(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

const items = await fetchAll()
const bsc = items
  .map(a => {
    const dep = a.deployments?.find((d: { network: string }) => d.network === 'BinanceSmartChain')
    if (!dep?.address?.startsWith('0x')) return null
    return {
      symbol: a.symbol,
      name: a.name,
      contract: dep.address.toLowerCase(),
    }
  })
  .filter(Boolean)
  .sort((a, b) => a!.symbol.localeCompare(b!.symbol))

const lines = [
  '/** Tradable assets on BSC — official Backed xStock deployments.',
  ' *  Source: https://api.xstocks.fi/api/v2/public/assets (BinanceSmartChain)',
  ' *  Products: https://xstocks.fi/products',
  ' *  Regenerate: npm run sync:stocks',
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
  '  // ── xStocks (BSC) ───────────────────────────────────────────────────────────',
  ...bsc.map(x => `  { symbol: '${esc(x!.symbol)}', name: '${esc(x!.name)}', contract: '${x!.contract}', chain: 'bsc-mainnet', sector: 'xStocks' },`),
  '  // ── Stables + gas on BSC ────────────────────────────────────────────────────',
  "  { symbol: 'BNB',   name: 'BNB',      contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'bsc-mainnet', sector: 'Crypto', isNative: true },",
  "  { symbol: 'USDT',  name: 'Tether',   contract: '0x55d398326f99059fF775485246999027B3197955', chain: 'bsc-mainnet', sector: 'Stablecoin' },",
  "  { symbol: 'USDC',  name: 'USD Coin', contract: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', chain: 'bsc-mainnet', sector: 'Stablecoin' },",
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
  '  return symbol.replace(/x$/i, \'\')',
  '}',
  '',
]

writeFileSync(OUT, `${lines.join('\n')}\n`)
console.log(`Wrote ${bsc.length} xStocks to ${OUT}`)
