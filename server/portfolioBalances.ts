import { STOCKS } from './stocks.js'
import { USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN } from './chains.js'
import {
  erc20BalanceRaw,
  erc20Decimals,
  nativeBalanceWei,
  rawToHuman,
} from './evmRpc.js'

const NATIVE_PLACEHOLDER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

/** Contracts we always check on-chain (curated list + stables on every chain). */
function curatedContractsForChain(chain: string): string[] {
  const fromStocks = STOCKS
    .filter(s => s.chain === chain && !s.isNative && s.contract.toLowerCase() !== NATIVE_PLACEHOLDER)
    .map(s => s.contract.toLowerCase())
  const stables: string[] = []
  const usdc = USDC_BY_CHAIN[chain]
  const usdt = USDT_BY_CHAIN[chain]
  const weth = WETH_BY_CHAIN[chain]
  if (usdc) stables.push(usdc.toLowerCase())
  if (usdt) stables.push(usdt.toLowerCase())
  if (weth) stables.push(weth.toLowerCase())
  return [...new Set([...fromStocks, ...stables])]
}

function metadataFromTatumItems(items: unknown[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const item of items) {
    const t = item as Record<string, unknown>
    if (t.type !== 'fungible' || !t.tokenAddress) continue
    const addr = String(t.tokenAddress).toLowerCase()
    const meta = t.tokenMetadata as { symbol?: string } | undefined
    const symbol = meta?.symbol ?? (typeof t.symbol === 'string' ? t.symbol : null)
    if (symbol) out.set(addr, String(symbol).trim())
  }
  return out
}

/** Token contract addresses from Tatum portfolio — balance fields are ignored. */
function contractsFromTatumItems(items: unknown[]): string[] {
  const out = new Set<string>()
  for (const item of items) {
    const t = item as Record<string, unknown>
    if (t.type !== 'fungible' || !t.tokenAddress) continue
    out.add(String(t.tokenAddress).toLowerCase())
  }
  return [...out]
}

export interface RpcPortfolioItem {
  chain: string
  type: 'native' | 'fungible'
  address: string
  balance: string
  denominatedBalance: string
  decimals: number
  tokenAddress: string | null
  tokenSymbol?: string | null
}

/**
 * Discover token contracts via Tatum, then read all balances from chain RPC.
 * Tatum's human balance field is unreliable for some tokens (e.g. xStocks).
 */
export async function fetchPortfolioWithRpcBalances(opts: {
  chain: string
  addresses: string
  apiKey: string
  tatumItems: unknown[]
}): Promise<RpcPortfolioItem[]> {
  const wallet = opts.addresses.split(',')[0]?.trim()
  if (!wallet) return []

  const contracts = new Set([
    ...contractsFromTatumItems(opts.tatumItems),
    ...curatedContractsForChain(opts.chain),
  ])
  const tatumSymbols = metadataFromTatumItems(opts.tatumItems)

  const items: RpcPortfolioItem[] = []

  try {
    const nativeWei = await nativeBalanceWei(opts.chain, opts.apiKey, wallet)
    const nativeHuman = rawToHuman(nativeWei, 18)
    if (nativeHuman > 0) {
      items.push({
        chain: opts.chain,
        type: 'native',
        address: wallet,
        balance: String(nativeHuman),
        denominatedBalance: nativeWei.toString(),
        decimals: 18,
        tokenAddress: null,
      })
    }
  } catch (err) {
    console.warn(`[portfolio] native RPC balance failed on ${opts.chain}:`, err instanceof Error ? err.message : err)
  }

  await Promise.all([...contracts].map(async (tokenAddress) => {
    try {
      const [raw, decimals] = await Promise.all([
        erc20BalanceRaw(opts.chain, opts.apiKey, tokenAddress, wallet),
        erc20Decimals(opts.chain, opts.apiKey, tokenAddress),
      ])
      if (raw === 0n) return
      const human = rawToHuman(raw, decimals)
      if (human <= 0) return
      items.push({
        chain: opts.chain,
        type: 'fungible',
        address: wallet,
        balance: String(human),
        denominatedBalance: raw.toString(),
        decimals,
        tokenAddress,
        tokenSymbol: tatumSymbols.get(tokenAddress) ?? null,
      })
    } catch (err) {
      console.warn(`[portfolio] ERC-20 RPC balance failed ${tokenAddress}:`, err instanceof Error ? err.message : err)
    }
  }))

  return items
}
