import { chainById, USDC_BY_CHAIN, USDT_BY_CHAIN } from './chains.js'
import { STOCKS } from './stocks.js'

const CONTRACT_SYMBOLS = Object.fromEntries(
  STOCKS.map(s => [s.contract.toLowerCase(), s.symbol]),
)

const STABLECOIN_SYMBOL: Record<string, string> = {}
for (const [chain, addr] of Object.entries(USDC_BY_CHAIN)) {
  STABLECOIN_SYMBOL[`${chain}:${addr.toLowerCase()}`] = 'USDC'
}
for (const [chain, addr] of Object.entries(USDT_BY_CHAIN)) {
  STABLECOIN_SYMBOL[`${chain}:${addr.toLowerCase()}`] = 'USDT'
}

export function nativeSymbolForChain(chain: string): string {
  return chainById(chain)?.nativeSymbol ?? 'ETH'
}

/** Resolve display symbol for a portfolio row — includes legacy-chain stables and Tatum metadata. */
export function resolvePortfolioSymbol(
  chain: string,
  tokenAddress: string | null,
  item?: Record<string, unknown>,
): string | null {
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

  return null
}
