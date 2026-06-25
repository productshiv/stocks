// Logo URLs and symbol helpers

const COINGECKO = 'https://assets.coingecko.com/coins/images'
const CRYPTO_ICON = 'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color'

/** xStock symbol → underlying US ticker */
export const STOCK_TICKERS: Record<string, string> = {
  NVDAx: 'NVDA',
  AAPLx: 'AAPL',
  TSLAx: 'TSLA',
  MSFTx: 'MSFT',
  GOOGLx: 'GOOGL',
  SPYx: 'SPY',
  QQQx: 'QQQ',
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

export function getStockTicker(symbol: string): string | null {
  return STOCK_TICKERS[symbol] ?? null
}

export function isStockSymbol(symbol: string): boolean {
  return symbol in STOCK_TICKERS
}

/** Logo URL — stocks proxied through our API for reliability */
export function getAssetLogo(symbol: string): string | null {
  const ticker = getStockTicker(symbol)
  if (ticker) return `/api/logo/${ticker}`
  return CRYPTO_LOGOS[symbol] ?? null
}

export function getAssetLabel(symbol: string): string {
  const labels: Record<string, string> = {
    NVDAx: 'NVIDIA', AAPLx: 'Apple', TSLAx: 'Tesla', MSFTx: 'Microsoft',
    GOOGLx: 'Alphabet', SPYx: 'S&P 500', QQQx: 'Nasdaq 100',
  }
  return labels[symbol] ?? symbol
}

/** Tatum OHLCV symbol for a crypto asset */
export function getCryptoOhlcvSymbol(symbol: string): string | null {
  if (symbol === 'WETH') return 'ETH'
  if (CRYPTO_OHLCV_SYMBOLS.has(symbol)) return symbol
  return null
}
