import { chainById, USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN } from './chains.js'
import { STOCKS } from './stocks.js'
import { ONDO_STOCKS } from './ondoStocks.js'
import { canonicalSymbolForContract } from './venues.js'

const CONTRACT_SYMBOLS: Record<string, string> = Object.fromEntries(
  STOCKS.map(s => [s.contract.toLowerCase(), s.symbol]),
)
// Ondo tokens resolve to the canonical (xStock) symbol so holdings merge into one ticker row.
for (const o of ONDO_STOCKS) {
  const key = o.contract.toLowerCase()
  CONTRACT_SYMBOLS[key] = canonicalSymbolForContract(key) ?? o.symbol
}

const STABLECOIN_SYMBOL: Record<string, string> = {}
for (const [chain, addr] of Object.entries(USDC_BY_CHAIN)) {
  STABLECOIN_SYMBOL[`${chain}:${addr.toLowerCase()}`] = 'USDC'
}
for (const [chain, addr] of Object.entries(USDT_BY_CHAIN)) {
  STABLECOIN_SYMBOL[`${chain}:${addr.toLowerCase()}`] = 'USDT'
}
for (const [chain, addr] of Object.entries(WETH_BY_CHAIN)) {
  STABLECOIN_SYMBOL[`${chain}:${addr.toLowerCase()}`] = 'WETH'
}

export function nativeSymbolForChain(chain: string): string {
  return chainById(chain)?.nativeSymbol ?? 'ETH'
}

/** Resolve display symbol for a portfolio row — includes legacy-chain stables and Tatum metadata. */
export function resolvePortfolioSymbol(
  chain: string,
  tokenAddress: string | null,
  item?: Record<string, unknown>,
): string {
  if (!tokenAddress) return nativeSymbolForChain(chain)

  const key = tokenAddress.toLowerCase()
  const curated = CONTRACT_SYMBOLS[key]
  if (curated) return curated

  const stable = STABLECOIN_SYMBOL[`${chain}:${key}`]
  if (stable) return stable

  const fromItem = item?.tokenSymbol
    ?? (item?.tokenMetadata as { symbol?: string } | undefined)?.symbol
    ?? (typeof item?.symbol === 'string' ? item.symbol : null)
  if (fromItem) {
    const clean = String(fromItem).trim()
    if (clean.length > 0 && clean.length <= 20 && !/\s/.test(clean)) return clean
  }

  // Never drop fungible balances from portfolio / withdraw — use a short contract label.
  return `TOKEN-${key.slice(2, 6).toUpperCase()}`
}
