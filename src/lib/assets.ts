const TOKEN_COLORS: Record<string, string> = {
  // xStocks
  NVDAx: '#76b900', AAPLx: '#a2aaad', TSLAx: '#e82127', MSFTx: '#00a4ef',
  GOOGLx: '#4285f4', SPYx: '#ff9900', QQQx: '#5ac8fa',
  // Crypto
  WBTC: '#f7931a', ETH: '#627eea', LINK: '#2a5ada', UNI: '#ff007a',
  AAVE: '#b6509e', MKR: '#1aab9b', CRV: '#d90000', LDO: '#f08c00',
  USDT: '#26a17b', USDC: '#2775ca',
}

export function tokenColor(symbol: string): string {
  return TOKEN_COLORS[symbol] ?? '#22D3EE'
}

export function formatChange(change: number | null): string {
  if (change === null || isNaN(change)) return '—'
  const sign = change >= 0 ? '+' : ''
  return `${sign}${change.toFixed(2)}%`
}

export function sectorLabel(sector: string): string {
  return sector === 'xStocks' ? 'Stocks' : sector
}

export function chainLabel(chain: string): string {
  return chain
    .replace('-mainnet', '')
    .replace('arb-one', 'Arbitrum')
    .replace('bsc', 'BNB')
    .replace(/^\w/, c => c.toUpperCase())
}
