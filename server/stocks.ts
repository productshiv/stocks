/** Curated tradable assets on BSC — official Backed xStock deployments. */
export const STOCKS = [
  // ── xStocks (BSC — https://api.xstocks.fi/api/v2/public/assets) ─────────────
  { symbol: 'NVDAx', name: 'NVIDIA xStock',    contract: '0xc845b2894dbddd03858fd2d643b4ef725fe0849d', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'AAPLx', name: 'Apple xStock',     contract: '0x9d275685dc284c8eb1c79f6aba7a63dc75ec890a', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'TSLAx', name: 'Tesla xStock',     contract: '0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'MSFTx', name: 'Microsoft xStock', contract: '0x5621737f42dae558b81269fcb9e9e70c19aa6b35', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'GOOGLx',name: 'Alphabet xStock',  contract: '0xe92f673ca36c5e2efd2de7628f815f84807e803f', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'SPYx',  name: 'S&P 500 xStock',   contract: '0x90a2a4c76b5d8c0bc892a69ea28aa775a8f2dd48', chain: 'bsc-mainnet', sector: 'xStocks' },
  { symbol: 'QQQx',  name: 'Nasdaq xStock',    contract: '0xa753a7395cae905cd615da0b82a53e0560f250af', chain: 'bsc-mainnet', sector: 'xStocks' },
  // ── Stables + gas on BSC ────────────────────────────────────────────────────
  { symbol: 'BNB',   name: 'BNB',              contract: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', chain: 'bsc-mainnet', sector: 'Crypto', isNative: true },
  { symbol: 'USDT',  name: 'Tether',           contract: '0x55d398326f99059fF775485246999027B3197955', chain: 'bsc-mainnet', sector: 'Stablecoin' },
  { symbol: 'USDC',  name: 'USD Coin',         contract: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', chain: 'bsc-mainnet', sector: 'Stablecoin' },
] as const

export const STOCK_SYMBOLS = new Set(STOCKS.map(s => s.symbol))
