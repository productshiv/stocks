/** Canonical deposit / portfolio chain config (Tatum + Li.Fi). */

export interface ChainConfig {
  id: string
  label: string
  shortLabel: string
  lifiChainId: number
  nativeSymbol: string
  evm: boolean
  /** Same 0x address across all EVM deposit chains */
  sharedEvmAddress: boolean
}

export const BSC_MAINNET = 'bsc-mainnet'
export const BASE_MAINNET = 'base-mainnet'
export const ETHEREUM_MAINNET = 'ethereum-mainnet'
export const SOLANA_MAINNET = 'solana-mainnet'
/**
 * Compile-time DEFAULT trade chain. The live app-wide value is admin-controlled —
 * server code should prefer getActiveChain() from appSettings.ts for runtime decisions.
 * This const is the fallback used for static maps / defaults.
 */
export const TARGET_TRADE_CHAIN = ETHEREUM_MAINNET
/** Default bridge / withdraw destination fallback (= default trade chain). */
export const BRIDGE_WITHDRAW_DEST = ETHEREUM_MAINNET

/** Pre-pivot deposit sources — admin recovery only, hidden from normal Portfolio. */
export const LEGACY_DEPOSIT_SOURCE_CHAINS = new Set<string>([
  BASE_MAINNET,
])

const LEGACY_BRIDGE_DEST_CHAINS = new Set<string>([
  BASE_MAINNET,
])

/**
 * Resolve where a deposit/withdraw should bridge to.
 * Pass `activeChain` (from appSettings.getActiveChain()) for the live app-wide target;
 * omitting it falls back to the compile-time default.
 */
export function resolveBridgeDestChain(opts: {
  sourceChain: string
  destChain?: string | null
  activeChain?: string
}): string {
  const active = opts.activeChain ?? TARGET_TRADE_CHAIN
  const dest = opts.destChain?.trim()
  if (dest === active) return active
  if (dest && !LEGACY_BRIDGE_DEST_CHAINS.has(dest)) return dest
  return active
}

export const EVM_DEPOSIT_CHAINS: ChainConfig[] = [
  { id: 'bsc-mainnet', label: 'BNB Chain', shortLabel: 'BSC', lifiChainId: 56, nativeSymbol: 'BNB', evm: true, sharedEvmAddress: true },
  { id: 'ethereum-mainnet', label: 'Ethereum', shortLabel: 'ETH', lifiChainId: 1, nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'base-mainnet', label: 'Base', shortLabel: 'Base', lifiChainId: 8453, nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'arb-one-mainnet', label: 'Arbitrum', shortLabel: 'Arb', lifiChainId: 42161, nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'polygon-mainnet', label: 'Polygon', shortLabel: 'POL', lifiChainId: 137, nativeSymbol: 'POL', evm: true, sharedEvmAddress: true },
  { id: 'monad-mainnet', label: 'Monad', shortLabel: 'Monad', lifiChainId: 143, nativeSymbol: 'MON', evm: true, sharedEvmAddress: true },
]

export const SOLANA_CHAIN: ChainConfig = {
  id: 'solana-mainnet',
  label: 'Solana',
  shortLabel: 'SOL',
  lifiChainId: 0,
  nativeSymbol: 'SOL',
  evm: false,
  sharedEvmAddress: false,
}

export const ALL_DEPOSIT_CHAINS: ChainConfig[] = [...EVM_DEPOSIT_CHAINS, SOLANA_CHAIN]

export const EVM_DEPOSIT_CHAIN_IDS = EVM_DEPOSIT_CHAINS.map(c => c.id)

/** Ethereum-first trading; all EVM deposit chains in portfolio. */
export const PORTFOLIO_EVM_CHAINS = EVM_DEPOSIT_CHAIN_IDS

/** Chains included in multi-chain portfolio (default trade chain first, then other EVM + Solana). */
export const PORTFOLIO_CHAINS = [TARGET_TRADE_CHAIN, ...EVM_DEPOSIT_CHAIN_IDS.filter(c => c !== TARGET_TRADE_CHAIN), SOLANA_MAINNET]

export function chainById(id: string): ChainConfig | undefined {
  return ALL_DEPOSIT_CHAINS.find(c => c.id === id)
}

export function lifiChainId(tatumChainId: string): number | null {
  return chainById(tatumChainId)?.lifiChainId ?? null
}

/** USDC mint/contract per chain (EVM address or Solana mint). */
export const USDC_BY_CHAIN: Record<string, string> = {
  'solana-mainnet': 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'bsc-mainnet': '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  'ethereum-mainnet': '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  'base-mainnet': '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  'arb-one-mainnet': '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  'polygon-mainnet': '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
}

/** On-chain USDC decimals (BSC pegged USDC uses 18, most other chains use 6). */
export const USDC_DECIMALS_BY_CHAIN: Record<string, number> = {
  'solana-mainnet': 6,
  'bsc-mainnet': 18,
  'ethereum-mainnet': 6,
  'base-mainnet': 6,
  'arb-one-mainnet': 6,
  'polygon-mainnet': 6,
}

export function usdcDecimals(chain: string): number {
  return USDC_DECIMALS_BY_CHAIN[chain] ?? 6
}

export const USDT_BY_CHAIN: Record<string, string> = {
  'bsc-mainnet': '0x55d398326f99059fF775485246999027B3197955',
  'ethereum-mainnet': '0xdac17f958d2ee523a2206206994597c13d831ec7',
  'base-mainnet': '0xfde4C96c859ac6Dcc4778a067bD0B29D4Bd81149',
  'arb-one-mainnet': '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
  'polygon-mainnet': '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
}

/** Wrapped native gas token per EVM chain (deposits / withdraw). */
export const WETH_BY_CHAIN: Record<string, string> = {
  'bsc-mainnet': '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
  'ethereum-mainnet': '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  'base-mainnet': '0x4200000000000000000000000000000000000006',
  'arb-one-mainnet': '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  'polygon-mainnet': '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619',
}

export const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000'

export const BRIDGEABLE_SYMBOLS = new Set(['USDC', 'USDT', 'ETH', 'WETH', 'BNB', 'POL', 'MATIC', 'MON', 'SOL'])

export function explorerName(chain: string): string {
  switch (chain) {
    case 'ethereum-mainnet': return 'Etherscan'
    case 'bsc-mainnet': return 'BscScan'
    case 'base-mainnet': return 'Basescan'
    case 'arb-one-mainnet': return 'Arbiscan'
    case 'polygon-mainnet': return 'Polygonscan'
    default: return 'the block explorer'
  }
}
