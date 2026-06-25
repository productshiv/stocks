export type TatumPost = (path: string, body: unknown) => Promise<unknown>
export type TatumGet = (path: string) => Promise<unknown>

interface RateItem {
  batchId?: string
  value?: string | null
  error?: { message?: string }
}

interface PriceChangeItem {
  batchId?: string
  percentageChange?: number
  symbol?: string
}

interface OhlcvCandle {
  close: string
}

const CONTRACT_BATCH_MAX = 25
const SYMBOL_BATCH_MAX = 25

function mergeRateItems(out: Map<string, number>, data: RateItem[]): void {
  for (const item of data) {
    if (item.batchId && item.value) {
      const v = parseFloat(item.value)
      if (!isNaN(v)) out.set(item.batchId, v)
    }
  }
}

export async function fetchContractRatesBatch(
  post: TatumPost,
  items: Array<{ chain: string; contractAddress: string; batchId: string }>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!items.length) return out

  for (let i = 0; i < items.length; i += CONTRACT_BATCH_MAX) {
    const chunk = items.slice(i, i + CONTRACT_BATCH_MAX)
    const data = await post('/v4/data/rate/contract/batch', chunk.map(item => ({
      chain: item.chain,
      contractAddress: item.contractAddress,
      basePair: 'USD',
      batchId: item.batchId,
    }))) as RateItem[]
    mergeRateItems(out, data)
  }
  return out
}

export async function fetchSymbolRatesBatch(
  post: TatumPost,
  items: Array<{ symbol: string; batchId: string }>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!items.length) return out

  for (let i = 0; i < items.length; i += SYMBOL_BATCH_MAX) {
    const chunk = items.slice(i, i + SYMBOL_BATCH_MAX)
    const data = await post('/v4/data/rate/symbol/batch', chunk.map(item => ({
      symbol: item.symbol,
      basePair: 'USD',
      batchId: item.batchId,
    }))) as RateItem[]
    mergeRateItems(out, data)
  }
  return out
}

export async function fetchPriceChangeBatch(
  post: TatumPost,
  items: Array<{ symbol: string; batchId: string; interval?: string }>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!items.length) return out

  // API max 10 per request — chunk if needed
  for (let i = 0; i < items.length; i += 10) {
    const chunk = items.slice(i, i + 10)
    const data = await post('/v4/data/rate/price-change/batch', chunk.map(c => ({
      symbol: c.symbol,
      basePair: 'USDT',
      batchId: c.batchId,
      interval: c.interval ?? '1d',
    }))) as PriceChangeItem[]

    for (const item of data) {
      if (item.batchId != null && typeof item.percentageChange === 'number') {
        out.set(item.batchId, parseFloat(item.percentageChange.toFixed(2)))
      }
    }
  }
  return out
}

export async function fetchOhlcvCloses(
  get: TatumGet,
  symbol: string,
  candles: number,
  interval: string,
): Promise<number[]> {
  const msPerCandle: Record<string, number> = {
    '1m': 60_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000,
    '1h': 3_600_000, '2h': 7_200_000, '4h': 14_400_000,
    '1d': 86_400_000, '1w': 604_800_000,
  }
  const span = (msPerCandle[interval] ?? 86_400_000) * candles
  const unixFrom = Date.now() - span

  const data = await get(
    `/v4/data/rate/symbol/OHLCV/batch?symbol=${encodeURIComponent(symbol)}&unixFrom=${unixFrom}&numberOfCandles=${Math.min(candles, 50)}&interval=${interval}`,
  ) as OhlcvCandle[]

  return data.map(c => parseFloat(c.close)).filter(n => !isNaN(n) && n > 0)
}

export function pctChangeFromCloses(closes: number[]): number | null {
  if (closes.length < 2) return null
  const last = closes[closes.length - 1]
  const prev = closes[closes.length - 2]
  if (!prev) return null
  return parseFloat((((last - prev) / prev) * 100).toFixed(2))
}
