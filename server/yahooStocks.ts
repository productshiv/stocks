type YahooResult = {
  meta?: { regularMarketPrice?: number; chartPreviousClose?: number }
  indicators?: { quote?: Array<{ close?: (number | null)[] }> }
}

type YahooResponse = { chart?: { result?: YahooResult[] } }

function extractCloses(json: YahooResponse): number[] {
  const quote = json.chart?.result?.[0]?.indicators?.quote?.[0]
  return (quote?.close ?? []).filter((c): c is number => typeof c === 'number' && c > 0)
}

async function yahooChart(ticker: string, range: string, interval: string): Promise<YahooResponse> {
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`,
    { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10_000) },
  )
  if (!res.ok) throw new Error(`Yahoo ${res.status} for ${ticker}`)
  return res.json() as Promise<YahooResponse>
}

/** 24h % change for an underlying US ticker */
export async function fetchYahooChange24h(ticker: string): Promise<number | null> {
  const json = await yahooChart(ticker, '2d', '1d')
  const meta = json.chart?.result?.[0]?.meta
  if (meta?.regularMarketPrice == null || !meta.chartPreviousClose) return null
  const prev = meta.chartPreviousClose
  if (prev <= 0) return null
  return parseFloat((((meta.regularMarketPrice - prev) / prev) * 100).toFixed(2))
}

/** Underlying stock 24h change + chart series from Yahoo Finance */
export async function fetchYahooStockChart(ticker: string, dailyCandles = 30): Promise<{
  change24h: number | null
  closes: number[]
  sparkline: number[]
}> {
  const [change24h, intradayJson, dailyJson] = await Promise.all([
    fetchYahooChange24h(ticker),
    yahooChart(ticker, '5d', '1h'),
    yahooChart(ticker, '1mo', '1d'),
  ])

  const sparkline = extractCloses(intradayJson)
  const closes = extractCloses(dailyJson).slice(-dailyCandles)

  return { change24h, closes, sparkline }
}
