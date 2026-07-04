import { STOCKS } from './stocks.js'
import { USDC_BY_CHAIN, USDT_BY_CHAIN, WETH_BY_CHAIN } from './chains.js'
import { ondoContractsForChain, venueForContract } from './venues.js'
import {
  erc20BalanceRaw,
  erc20Decimals,
  nativeBalanceWei,
  rawToHuman,
} from './evmRpc.js'

const NATIVE_PLACEHOLDER = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

/** Stables + WETH we always check on-chain. xStocks are discovered via Tatum + held contracts. */
function coreContractsForChain(chain: string): string[] {
  const stables: string[] = []
  const usdc = USDC_BY_CHAIN[chain]
  const usdt = USDT_BY_CHAIN[chain]
  const weth = WETH_BY_CHAIN[chain]
  if (usdc) stables.push(usdc.toLowerCase())
  if (usdt) stables.push(usdt.toLowerCase())
  if (weth) stables.push(weth.toLowerCase())
  return stables
}

const XSTOCK_CONTRACTS_BY_CHAIN = new Map<string, string[]>()
for (const s of STOCKS) {
  if (s.isNative || s.contract.toLowerCase() === NATIVE_PLACEHOLDER) continue
  const key = s.chain
  const list = XSTOCK_CONTRACTS_BY_CHAIN.get(key) ?? []
  list.push(s.contract.toLowerCase())
  XSTOCK_CONTRACTS_BY_CHAIN.set(key, list)
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return []
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++
      results[idx] = await fn(items[idx])
    }
  })
  await Promise.all(workers)
  return results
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

function balanceFromTatumItem(
  items: unknown[],
  tokenAddress: string,
): { human: number; raw: bigint; decimals: number } | null {
  for (const item of items) {
    const t = item as Record<string, unknown>
    if (t.type !== 'fungible' || !t.tokenAddress) continue
    if (String(t.tokenAddress).toLowerCase() !== tokenAddress.toLowerCase()) continue
    const human = parseFloat(String(t.balance ?? '0'))
    const decimals = typeof t.decimals === 'number' ? t.decimals : 18
    let raw = 0n
    try {
      raw = BigInt(String(t.denominatedBalance ?? '0'))
    } catch { /* fall through */ }
    if (human > 0 || raw > 0n) return { human, raw, decimals }
  }
  return null
}

/**
 * Discover token contracts via Tatum, then read balances from chain RPC.
 * Prefer Tatum's human balance when present (matches their portfolio API); RPC
 * supplies discovery and a fallback when Tatum omits a held token.
 */
export async function fetchPortfolioWithRpcBalances(opts: {
  chain: string
  addresses: string
  apiKey: string
  tatumItems: unknown[]
}): Promise<RpcPortfolioItem[]> {
  const wallet = opts.addresses.split(',')[0]?.trim()
  if (!wallet) return []

  const discovered = contractsFromTatumItems(opts.tatumItems)
  const xstockCatalog = XSTOCK_CONTRACTS_BY_CHAIN.get(opts.chain) ?? []
  // All Ondo tokenized stocks — treated equally to xStocks (scanned in full).
  const ondoCatalog = ondoContractsForChain(opts.chain)
  // Tatum-discovered + core stables first; then scan xStock + Ondo catalogs (rate-limited RPC).
  const contracts = [
    ...new Set([
      ...discovered,
      ...coreContractsForChain(opts.chain),
      ...xstockCatalog,
      ...ondoCatalog,
    ]),
  ]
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

  await mapWithConcurrency(contracts, 12, async (tokenAddress) => {
    try {
      // Tokenized-stock tokens (xStock / Ondo) have authoritative decimals in our catalog.
      // Prefer those over the on-chain decimals() call — Ondo beacon proxies can return
      // empty/0x0, which would otherwise leave balances un-scaled (raw wei).
      const knownDecimals = venueForContract(tokenAddress)?.decimals
      const [raw, decimals] = await Promise.all([
        erc20BalanceRaw(opts.chain, opts.apiKey, tokenAddress, wallet),
        knownDecimals != null
          ? Promise.resolve(knownDecimals)
          : erc20Decimals(opts.chain, opts.apiKey, tokenAddress),
      ])
      if (raw === 0n) return
      const tatumBal = balanceFromTatumItem(opts.tatumItems, tokenAddress)
      const human = tatumBal?.human ?? rawToHuman(raw, decimals)
      if (human <= 0) return
      items.push({
        chain: opts.chain,
        type: 'fungible',
        address: wallet,
        balance: String(human),
        denominatedBalance: (tatumBal?.raw ?? raw).toString(),
        decimals: tatumBal?.decimals ?? decimals,
        tokenAddress,
        tokenSymbol: tatumSymbols.get(tokenAddress) ?? null,
      })
    } catch (err) {
      console.warn(`[portfolio] ERC-20 RPC balance failed ${tokenAddress}:`, err instanceof Error ? err.message : err)
    }
  })

  return items
}
