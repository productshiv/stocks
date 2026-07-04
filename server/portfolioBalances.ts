import { fetchContractRatesBatch, fetchSymbolRatesBatch, type TatumPost } from './tatumRates.js'
import { nativeSymbolForChain } from './portfolioSymbols.js'
import { enrichPortfolioToken, mergeStockHoldingRows } from './xstockPortfolio.js'

export type TatumPortfolioItem = Record<string, unknown>

function hasPositiveBalance(item: TatumPortfolioItem): boolean {
  const balance = parseFloat(String(item.balance ?? '0'))
  return Number.isFinite(balance) && balance > 0
}

/** Balances from Tatum wallet portfolio (native + fungible). */
export async function fetchTatumWalletPortfolio(
  tatumGet: (path: string) => Promise<unknown>,
  chain: string,
  addresses: string,
): Promise<TatumPortfolioItem[]> {
  const fetchType = async (tokenTypes: string) => {
    const data = await tatumGet(
      `/v4/data/wallet/portfolio?chain=${encodeURIComponent(chain)}`
      + `&addresses=${encodeURIComponent(addresses)}&tokenTypes=${tokenTypes}`,
    ) as { result?: unknown[] }
    return Array.isArray(data?.result) ? data.result : []
  }

  const [nativeItems, fungibleItems] = await Promise.all([
    fetchType('native'),
    fetchType('fungible'),
  ])

  return [...nativeItems, ...fungibleItems]
    .map(item => ({ ...(item as object), chain }))
    .filter(hasPositiveBalance)
}

export function contractPriceBatchId(chain: string, contract: string): string {
  return `${chain}:${contract.toLowerCase()}`
}

export function nativePriceBatchId(chain: string): string {
  return `native:${chain}`
}

function nativeRateSymbol(chain: string): string {
  return chain === 'polygon-mainnet' ? 'POL' : nativeSymbolForChain(chain)
}

/** USD prices for portfolio rows via Tatum batch contract + symbol rate APIs. */
export async function fetchPortfolioPrices(
  tatumPost: TatumPost,
  rows: Array<{ chain: string; tokenAddress: string | null }>,
): Promise<{ contract: Map<string, number>; native: Map<string, number> }> {
  const contractBatch = new Map<string, { chain: string; contractAddress: string; batchId: string }>()
  const symbolBatch = new Map<string, { symbol: string; batchId: string }>()

  for (const row of rows) {
    if (row.tokenAddress) {
      const batchId = contractPriceBatchId(row.chain, row.tokenAddress)
      if (!contractBatch.has(batchId)) {
        contractBatch.set(batchId, {
          chain: row.chain,
          contractAddress: row.tokenAddress,
          batchId,
        })
      }
    } else if (!symbolBatch.has(nativePriceBatchId(row.chain))) {
      symbolBatch.set(nativePriceBatchId(row.chain), {
        symbol: nativeRateSymbol(row.chain),
        batchId: nativePriceBatchId(row.chain),
      })
    }
  }

  const [contract, native] = await Promise.all([
    fetchContractRatesBatch(tatumPost, [...contractBatch.values()]),
    fetchSymbolRatesBatch(tatumPost, [...symbolBatch.values()]),
  ])
  return { contract, native }
}

export async function buildPortfolioRows(opts: {
  chain: string
  items: TatumPortfolioItem[]
  tatumPost: TatumPost
  resolveSymbol: (chain: string, item: TatumPortfolioItem) => string | null
}): Promise<Record<string, unknown>[]> {
  const resolved = opts.items
    .map(item => {
      const symbol = opts.resolveSymbol(opts.chain, item)
      if (!symbol) return null
      const tokenAddress = item.tokenAddress ? String(item.tokenAddress) : null
      return { item, symbol, tokenAddress }
    })
    .filter((row): row is { item: TatumPortfolioItem; symbol: string; tokenAddress: string | null } => row != null)

  const prices = await fetchPortfolioPrices(
    opts.tatumPost,
    resolved.map(r => ({ chain: opts.chain, tokenAddress: r.tokenAddress })),
  )

  const enriched = resolved.map(({ item, symbol, tokenAddress }) => {
    const priceUsd = tokenAddress
      ? (prices.contract.get(contractPriceBatchId(opts.chain, tokenAddress)) ?? null)
      : (prices.native.get(nativePriceBatchId(opts.chain)) ?? null)
    return enrichPortfolioToken(item, {
      chain: opts.chain,
      symbol,
      tokenAddress,
      priceUsd,
    })
  })

  return mergeStockHoldingRows(enriched)
}

export async function buildAllChainsPortfolioRows(opts: {
  byChain: Array<{ chain: string; items: TatumPortfolioItem[] }>
  tatumPost: TatumPost
  resolveSymbol: (chain: string, item: TatumPortfolioItem) => string | null
}): Promise<Record<string, unknown>[]> {
  const resolved: Array<{
    chain: string
    item: TatumPortfolioItem
    symbol: string
    tokenAddress: string | null
  }> = []

  for (const { chain, items } of opts.byChain) {
    for (const item of items) {
      const symbol = opts.resolveSymbol(chain, item)
      if (!symbol) continue
      resolved.push({
        chain,
        item,
        symbol,
        tokenAddress: item.tokenAddress ? String(item.tokenAddress) : null,
      })
    }
  }

  const prices = await fetchPortfolioPrices(
    opts.tatumPost,
    resolved.map(r => ({ chain: r.chain, tokenAddress: r.tokenAddress })),
  )

  const enriched = resolved.map(({ chain, item, symbol, tokenAddress }) => {
    const priceUsd = tokenAddress
      ? (prices.contract.get(contractPriceBatchId(chain, tokenAddress)) ?? null)
      : (prices.native.get(nativePriceBatchId(chain)) ?? null)
    return enrichPortfolioToken(item, { chain, symbol, tokenAddress, priceUsd })
  })

  return mergeStockHoldingRows(enriched)
}
