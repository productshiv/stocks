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

export const ETHEREUM_MAINNET = 'ethereum-mainnet'
export const BASE_MAINNET = 'base-mainnet'
export const TARGET_TRADE_CHAIN = BASE_MAINNET

export const EVM_DEPOSIT_CHAINS: ChainConfig[] = [
  { id: 'base-mainnet', label: 'Base', shortLabel: 'Base', lifiChainId: 8453, nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
  { id: 'ethereum-mainnet', label: 'Ethereum', shortLabel: 'ETH', lifiChainId: 1, nativeSymbol: 'ETH', evm: true, sharedEvmAddress: true },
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

export const PORTFOLIO_EVM_CHAINS = EVM_DEPOSIT_CHAIN_IDS

export function chainById(id: string): ChainConfig | undefined {
  return ALL_DEPOSIT_CHAINS.find(c => c.id === id)
}

export function lifiChainId(tatumChainId: string): number | null {
  return chainById(tatumChainId)?.lifiChainId ?? null
}

/** USDC contract per EVM chain (for bridge destination normalization). */
export const USDC_BY_CHAIN: Record<string, string> = {
  'ethereum-mainnet': '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  'base-mainnet': '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  'arb-one-mainnet': '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  'polygon-mainnet': '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
}

export const TARGET_LIFI_CHAIN_ID = 8453

export const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000'

export const BRIDGEABLE_SYMBOLS = new Set(['USDC', 'USDT', 'ETH', 'WETH', 'POL', 'MATIC', 'MON', 'SOL'])
