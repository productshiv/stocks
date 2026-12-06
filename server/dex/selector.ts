import { EVM_DEPOSIT_CHAINS } from '../chains.js'
import { withTimeout } from '../timeout.js'
import { uniswapProvider } from './providers/uniswap.js'
import { pancakeSwapProvider } from './providers/pancakeswap.js'
import { kyberProvider } from './providers/kyber.js'
import { openOceanProvider } from './providers/openocean.js'
import { paraswapProvider } from './providers/paraswap.js'
import { sushiswapProvider } from './providers/sushiswap.js'
import { zeroxProvider } from './providers/zerox.js'
import type { DexProviderId, DexQuoteRequest, DexQuoteProvider, DexSwapQuote } from './types.js'

export const DEX_QUOTE_TIMEOUT_MS = 8_000

/** PancakeSwap X first, then AMM fallbacks. */
export const TOP_DEX_PROVIDERS: DexQuoteProvider[] = [
  uniswapProvider,
  pancakeSwapProvider,
  kyberProvider,
  sushiswapProvider,
  paraswapProvider,
  zeroxProvider,
  openOceanProvider,
]

const EVM_CHAIN_IDS = new Set(EVM_DEPOSIT_CHAINS.map(c => c.id))

function providerSupportsChain(provider: DexQuoteProvider, chain: string): boolean {
  if (provider.chains === 'all-evm') return EVM_CHAIN_IDS.has(chain)
  return provider.chains.includes(chain)
}

export async function fetchDexProviderQuote(
  provider: DexQuoteProvider,
  req: DexQuoteRequest,
): Promise<DexSwapQuote | null> {
  if (!providerSupportsChain(provider, req.chain)) return null
  return withTimeout(DEX_QUOTE_TIMEOUT_MS, provider.label, () => provider.fetchQuote(req))
}

export async function fetchAllDexQuotes(req: DexQuoteRequest): Promise<DexSwapQuote[]> {
  const settled = await Promise.allSettled(
    TOP_DEX_PROVIDERS.map(p => fetchDexProviderQuote(p, req)),
  )
  return settled
    .filter((r): r is PromiseFulfilledResult<DexSwapQuote | null> => r.status === 'fulfilled')
    .map(r => r.value)
    .filter((q): q is DexSwapQuote =>
      q != null && (q.transactionRequest != null || q.executionModel === 'pcsx-dutch'),
    )
}

/** Rank by on-chain output amount; tie-break direct DEX labels over meta-aggregators. */
export function rankDexQuotes(quotes: DexSwapQuote[]): DexSwapQuote[] {
  const directBonus: Partial<Record<DexProviderId, number>> = {
    uniswap: 4,
    pancakeswap: 3,
    sushiswap: 2,
    kyber: 1,
    openocean: 0,
    paraswap: 0,
    zerox: 0,
  }
  return [...quotes].sort((a, b) => {
    try {
      const diff = BigInt(b.toAmount) - BigInt(a.toAmount)
      if (diff > 0n) return 1
      if (diff < 0n) return -1
    } catch { /* fall through */ }
    return (directBonus[b.provider] ?? 0) - (directBonus[a.provider] ?? 0)
  })
}

export function selectBestDexQuote(quotes: DexSwapQuote[]): DexSwapQuote | null {
  const ranked = rankDexQuotes(quotes)
  return ranked[0] ?? null
}

export async function refreshDexQuoteByProvider(
  provider: DexProviderId,
  req: DexQuoteRequest,
): Promise<DexSwapQuote | null> {
  const match = TOP_DEX_PROVIDERS.find(p => p.id === provider)
  if (!match) return null
  return fetchDexProviderQuote(match, req)
}
