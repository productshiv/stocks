#!/usr/bin/env node
/** Regenerate server/ondoStocks.ts from Ondo's official tokenized-stock list.
 *  Source: https://github.com/ondoprotocol/ondo-global-markets-token-list
 *  Only Ethereum (chainId 1) tokens are emitted — matched to xStocks by ticker at runtime.
 *  Regenerate: npm run sync:ondo
 */
import { writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../server/ondoStocks.ts')
const LIST_URL = 'https://raw.githubusercontent.com/ondoprotocol/ondo-global-markets-token-list/refs/heads/main/tokenlist.json'
const ETHEREUM_CHAIN_ID = 1

/** Non-stock Ondo tokens (stablecoin, money-market) to exclude. */
const EXCLUDE_SYMBOLS = new Set(['USDon'])

function esc(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

/** AAPLon → AAPL (drop trailing "on"). */
function ondoTicker(symbol) {
  return symbol.replace(/on$/i, '')
}

const res = await fetch(LIST_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } })
if (!res.ok) throw new Error(`Ondo token list ${res.status}`)
const list = await res.json()

const seen = new Set()
const ondo = (list.tokens ?? [])
  .filter(t => t.chainId === ETHEREUM_CHAIN_ID)
  .filter(t => typeof t.symbol === 'string' && /on$/i.test(t.symbol))
  .filter(t => !EXCLUDE_SYMBOLS.has(t.symbol))
  .filter(t => typeof t.address === 'string' && t.address.startsWith('0x'))
  .map(t => ({
    symbol: t.symbol,
    ticker: ondoTicker(t.symbol),
    name: t.name,
    contract: t.address.toLowerCase(),
    decimals: typeof t.decimals === 'number' ? t.decimals : 18,
  }))
  .filter(t => {
    if (seen.has(t.contract)) return false
    seen.add(t.contract)
    return true
  })
  .sort((a, b) => a.symbol.localeCompare(b.symbol))

const lines = [
  '/** Ondo Global Markets tokenized stocks on Ethereum (secondary-market ERC-20s).',
  ` *  Source: ${LIST_URL}`,
  ' *  Generated — do not edit by hand. Regenerate: npm run sync:ondo',
  ' */',
  'export interface OndoStock {',
  '  symbol: string',
  '  ticker: string',
  '  name: string',
  '  contract: string',
  '  decimals: number',
  '}',
  '',
  'export const ONDO_STOCK_CHAIN = \'ethereum-mainnet\'',
  '',
  'export const ONDO_STOCKS: readonly OndoStock[] = [',
  ...ondo.map(o =>
    `  { symbol: '${esc(o.symbol)}', ticker: '${esc(o.ticker)}', name: '${esc(o.name)}', contract: '${o.contract}', decimals: ${o.decimals} },`,
  ),
  ']',
  '',
]

writeFileSync(OUT, lines.join('\n'))
console.log(`Wrote ${ondo.length} Ondo Ethereum stocks → ${OUT}`)
