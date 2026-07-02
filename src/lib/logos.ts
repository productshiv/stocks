// Logo URLs and symbol helpers

const COINGECKO = 'https://assets.coingecko.com/coins/images'
const CRYPTO_ICON = 'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color'

/** Crypto & stablecoin symbols that must never resolve to a stock ticker/logo. */
const NON_STOCK_SYMBOLS = new Set([
  'ETH', 'WETH', 'BTC', 'WBTC', 'BNB', 'SOL', 'POL', 'MATIC',
  'USDC', 'USDT', 'DAI', 'BUSD', 'USDC.E',
  'LINK', 'UNI', 'AAVE', 'MKR', 'CRV', 'LDO',
])

/** xStock / Ondo / plain ticker → underlying US ticker (NVDAx → NVDA, NVDAon → NVDA, NVDA → NVDA). */
export function getStockTicker(symbol: string): string | null {
  const s = symbol.trim()
  if (!s) return null
  if (NON_STOCK_SYMBOLS.has(s.toUpperCase())) return null
  if (/^TOKEN-/i.test(s)) return null
  if (/x$/i.test(s) && s.length > 1) return s.slice(0, -1).replace(/\./g, '-')
  if (/on$/i.test(s) && s.length > 2) return s.slice(0, -2)
  if (/^[A-Z][A-Z0-9.-]{0,9}$/i.test(s)) return s.toUpperCase().replace(/\./g, '-')
  return null
}

export function isStockSymbol(symbol: string): boolean {
  return getStockTicker(symbol) != null
}

export const CRYPTO_LOGOS: Record<string, string> = {
  ETH: `${COINGECKO}/279/small/ethereum.png`,
  WETH: `${COINGECKO}/279/small/ethereum.png`,
  WBTC: `${COINGECKO}/7598/small/wrapped_bitcoin_wbtc.png`,
  BTC: `${CRYPTO_ICON}/btc.png`,
  USDT: `${COINGECKO}/325/small/Tether.png`,
  USDC: `${COINGECKO}/6319/small/usdc.png`,
  LINK: `${COINGECKO}/877/small/chainlink-new-logo.png`,
  UNI: `${COINGECKO}/12504/small/uniswap-logo.png`,
  AAVE: `${COINGECKO}/12645/small/aave-token-round.png`,
  BNB: `${COINGECKO}/825/small/bnb-icon2_2x.png`,
  SOL: `${COINGECKO}/4128/small/solana.png`,
}

/** Crypto symbols supported by Tatum OHLCV */
export const CRYPTO_OHLCV_SYMBOLS = new Set(['ETH', 'WBTC', 'LINK', 'UNI', 'AAVE', 'USDT', 'USDC', 'BTC'])

export const CHAIN_LOGOS: Record<string, string> = {
  'bsc-mainnet': `${COINGECKO}/825/small/bnb-icon2_2x.png`,
  'ethereum-mainnet': `${COINGECKO}/279/small/ethereum.png`,
  'base-mainnet': `${COINGECKO}/27508/small/Base.png`,
  'polygon-mainnet': `${COINGECKO}/4713/small/polygon.png`,
  'arb-one-mainnet': `${COINGECKO}/16547/small/arb.jpg`,
  'monad-mainnet': `${COINGECKO}/38927/small/monad.jpg`,
  'solana-mainnet': `${COINGECKO}/4128/small/solana.png`,
}

export const DEPOSIT_ASSETS = [
  { symbol: 'USDC', name: 'USD Coin', logo: CRYPTO_LOGOS.USDC },
  { symbol: 'USDT', name: 'Tether', logo: CRYPTO_LOGOS.USDT },
  { symbol: 'ETH', name: 'Ethereum', logo: CRYPTO_LOGOS.ETH },
  { symbol: 'WETH', name: 'Wrapped ETH', logo: CRYPTO_LOGOS.WETH },
] as const

/** Logo URL — stocks proxied through our API for reliability */
export function getAssetLogo(symbol: string): string | null {
  const ticker = getStockTicker(symbol)
  if (ticker) return `/api/logo/${ticker}`
  return CRYPTO_LOGOS[symbol] ?? null
}

export function getAssetLabel(symbol: string): string {
  return getStockTicker(symbol) ?? symbol
}

/** Tatum OHLCV symbol for a crypto asset */
export function getCryptoOhlcvSymbol(symbol: string): string | null {
  if (symbol === 'WETH') return 'ETH'
  if (CRYPTO_OHLCV_SYMBOLS.has(symbol)) return symbol
  return null
}
