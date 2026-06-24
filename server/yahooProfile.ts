const UA = { 'User-Agent': 'Mozilla/5.0' }

export interface StockNewsItem {
  title: string
  publisher: string
  link: string
  publishedAt: string | null
}

export interface StockProfile {
  symbol: string
  ticker: string
  name: string
  sector: string | null
  industry: string | null
  website: string | null
  summary: string | null
  employees: number | null
  marketCap: number | null
  news: StockNewsItem[]
}

type QuoteSummaryResponse = {
  quoteSummary?: {
    result?: Array<{
      assetProfile?: {
        longName?: string
        sector?: string
        industry?: string
        website?: string
        longBusinessSummary?: string
        fullTimeEmployees?: number
      }
    }>
  }
}

type SearchNewsResponse = {
  news?: Array<{
    title?: string
    publisher?: string
    link?: string
    providerPublishTime?: number
  }>
}

const profileCache = new Map<string, { data: StockProfile; ts: number }>()
const PROFILE_TTL = 300_000

export async function fetchStockProfile(
  symbol: string,
  ticker: string,
  displayName: string,
): Promise<StockProfile> {
  const cached = profileCache.get(symbol)
  if (cached && Date.now() - cached.ts < PROFILE_TTL) return cached.data

  const [profileRes, newsRes] = await Promise.all([
    fetch(
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=assetProfile`,
      { headers: UA, signal: AbortSignal.timeout(12_000) },
    ).catch(() => null),
    fetch(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(ticker)}&quotesCount=0&newsCount=6`,
      { headers: UA, signal: AbortSignal.timeout(12_000) },
    ).catch(() => null),
  ])

  let sector: string | null = null
  let industry: string | null = null
  let website: string | null = null
  let summary: string | null = null
  let employees: number | null = null
  let name = displayName

  if (profileRes?.ok) {
    const json = await profileRes.json() as QuoteSummaryResponse
    const profile = json.quoteSummary?.result?.[0]?.assetProfile
    if (profile) {
      name = profile.longName ?? displayName
      sector = profile.sector ?? null
      industry = profile.industry ?? null
      website = profile.website ?? null
      summary = profile.longBusinessSummary ?? null
      employees = profile.fullTimeEmployees ?? null
    }
  }

  let news: StockNewsItem[] = []
  if (newsRes?.ok) {
    const json = await newsRes.json() as SearchNewsResponse
    news = (json.news ?? []).slice(0, 6).map(n => ({
      title: n.title ?? 'Untitled',
      publisher: n.publisher ?? 'News',
      link: n.link ?? '#',
      publishedAt: n.providerPublishTime
        ? new Date(n.providerPublishTime * 1000).toISOString()
        : null,
    }))
  }

  const data: StockProfile = {
    symbol,
    ticker,
    name,
    sector,
    industry,
    website,
    summary,
    employees,
    marketCap: null,
    news,
  }

  profileCache.set(symbol, { data, ts: Date.now() })
  return data
}
