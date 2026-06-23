// Logo URLs for assets and chains — no API keys required.

const COINGECKO = 'https://assets.coingecko.com/coins/images'
const CRYPTO_ICON = 'https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color'

/** Stock / xStock symbol → company domain for Clearbit logos */
const STOCK_DOMAINS: Record<string, string> = {
  NVDAx: 'nvidia.com',
  AAPLx: 'apple.com',
  TSLAx: 'tesla.com',
  MSFTx: 'microsoft.com',
  GOOGLx: 'google.com',
  SPYx: 'ssga.com',
  QQQx: 'invesco.com',
}

const CRYPTO_LOGOS: Record<string, string> = {
  ETH: `${COINGECKO}/279/small/ethereum.png`,
  WETH: `${COINGECKO}/279/small/ethereum.png`,
  WBTC: `${COINGECKO}/7598/small/wrapped_bitcoin_wbtc.png`,
  BTC: `${CRYPTO_ICON}/btc.png`,
  USDT: `${COINGECKO}/325/small/Tether.png`,
  USDC: `${COINGECKO}/6319/small/usdc.png`,
  LINK: `${COINGECKO}/877/small/chainlink-new-logo.png`,
  UNI: `${COINGECKO}/12504/small/uniswap-logo.png`,
  AAVE: `${COINGECKO}/12645/small/aave-token-round.png`,
}

export const CHAIN_LOGOS: Record<string, string> = {
  'ethereum-mainnet': `${COINGECKO}/279/small/ethereum.png`,
  'base-mainnet': `${COINGECKO}/27508/small/Base.png`,
  'polygon-mainnet': `${COINGECKO}/4713/small/polygon.png`,
  'arb-one-mainnet': `${COINGECKO}/16547/small/arb.jpg`,
}

export const DEPOSIT_ASSETS = [
  { symbol: 'USDC', name: 'USD Coin', logo: CRYPTO_LOGOS.USDC },
  { symbol: 'USDT', name: 'Tether', logo: CRYPTO_LOGOS.USDT },
  { symbol: 'ETH', name: 'Ethereum', logo: CRYPTO_LOGOS.ETH },
  { symbol: 'WETH', name: 'Wrapped ETH', logo: CRYPTO_LOGOS.WETH },
] as const

export function getAssetLogo(symbol: string): string | null {
  const domain = STOCK_DOMAINS[symbol]
  if (domain) return `https://logo.clearbit.com/${domain}`
  return CRYPTO_LOGOS[symbol] ?? CRYPTO_LOGOS[symbol.replace(/x$/, '')] ?? null
}

export function getAssetLabel(symbol: string): string {
  const labels: Record<string, string> = {
    NVDAx: 'NVIDIA', AAPLx: 'Apple', TSLAx: 'Tesla', MSFTx: 'Microsoft',
    GOOGLx: 'Alphabet', SPYx: 'S&P 500', QQQx: 'Nasdaq 100',
  }
  return labels[symbol] ?? symbol
}
