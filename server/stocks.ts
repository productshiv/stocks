/** Curated tradable assets — shared by pricing and watchlist validation. */
export const STOCKS = [
  { symbol: 'NVDAx', name: 'NVIDIA xStock',    contract: '0xc845b2894dBddd03858fd2D643B4eF725fE0849d', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'AAPLx', name: 'Apple xStock',     contract: '0x9d275685dc284c8eb1c79f6aba7a63dc75ec890a', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'TSLAx', name: 'Tesla xStock',     contract: '0x8aD3c73F833d3F9A523aB01476625F269aEB7Cf0', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'MSFTx', name: 'Microsoft xStock', contract: '0x5621737f42dae558b81269fcb9e9e70c19aa6b35', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'GOOGLx',name: 'Alphabet xStock',  contract: '0xe92f673ca36c5e2efd2de7628f815f84807e803f', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'SPYx',  name: 'S&P 500 xStock',   contract: '0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'QQQx',  name: 'Nasdaq xStock',    contract: '0xa753a7395cae905cd615da0b82a53e0560f250af', chain: 'ethereum-mainnet', sector: 'xStocks' },
  { symbol: 'WBTC',  name: 'Wrapped Bitcoin',  contract: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'ETH',   name: 'Ethereum',         contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'ethereum-mainnet', sector: 'Crypto', isNative: true },
  { symbol: 'LINK',  name: 'Chainlink',        contract: '0x514910771af9ca656af840dff83e8264ecf986ca', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'UNI',   name: 'Uniswap',          contract: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'AAVE',  name: 'Aave',             contract: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9', chain: 'ethereum-mainnet', sector: 'Crypto' },
  { symbol: 'USDT',  name: 'Tether',           contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', chain: 'ethereum-mainnet', sector: 'Stablecoin' },
  { symbol: 'USDC',  name: 'USD Coin',         contract: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', chain: 'ethereum-mainnet', sector: 'Stablecoin' },
] as const

export const STOCK_SYMBOLS = new Set(STOCKS.map(s => s.symbol))
