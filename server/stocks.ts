/** Curated tradable assets on Base — primary trading chain for low fees. */
export const STOCKS = [
  // ── xStocks (Base deployments — liquidity via Uniswap/Aerodrome on Base) ───
  { symbol: 'NVDAx', name: 'NVIDIA xStock',    contract: '0x936be57e1a39390244442f60cf03c8afce25fb07', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'AAPLx', name: 'Apple xStock',     contract: '0xfef3601bed078d38b1ee2848fe9e4be0dd190ff1', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'TSLAx', name: 'Tesla xStock',     contract: '0x1794c65314b7ed780effb1489f4cc34e19ee86a4', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'MSFTx', name: 'Microsoft xStock', contract: '0xa01f27438edb11b6732d0af06591d1bc11014e9e', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'GOOGLx',name: 'Alphabet xStock',  contract: '0x2a82bdc76e0c865f69a7d3fb8fd41824d613459c', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'SPYx',  name: 'S&P 500 xStock',   contract: '0x91127cc21433414d9b8bed82f8cf9644023b688f', chain: 'base-mainnet', sector: 'xStocks' },
  { symbol: 'QQQx',  name: 'Nasdaq xStock',    contract: '0xa5c98214380b8ccf3c7a4d9257434923e17fb23c', chain: 'base-mainnet', sector: 'xStocks' },
  // ── Crypto & stables on Base ──────────────────────────────────────────────
  { symbol: 'WBTC',  name: 'Coinbase BTC',     contract: '0x0555E30da8f98308EdB960aa94C0Dbfe5D7fB6e9', chain: 'base-mainnet', sector: 'Crypto' },
  { symbol: 'ETH',   name: 'Ethereum',         contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'base-mainnet', sector: 'Crypto', isNative: true },
  { symbol: 'LINK',  name: 'Chainlink',        contract: '0x88Fb150BDc6A8c1677f3cDdC1d44B5e7d94FC46', chain: 'base-mainnet', sector: 'Crypto' },
  { symbol: 'UNI',   name: 'Uniswap',          contract: '0x6fd9d7AD17242c41f7131d257212c54A0e816691', chain: 'base-mainnet', sector: 'Crypto' },
  { symbol: 'AAVE',  name: 'Aave',             contract: '0xA88594D4043fA85Aa4283C289dc531c628ce0E84', chain: 'base-mainnet', sector: 'Crypto' },
  { symbol: 'USDT',  name: 'Tether',           contract: '0xfde4C96c859ac6Dcc4778a067bD0B29D4Bd81149', chain: 'base-mainnet', sector: 'Stablecoin' },
  { symbol: 'USDC',  name: 'USD Coin',         contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', chain: 'base-mainnet', sector: 'Stablecoin' },
] as const

export const STOCK_SYMBOLS = new Set(STOCKS.map(s => s.symbol))
