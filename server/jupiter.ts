const JUPITER_BASE = process.env.JUPITER_API_URL ?? 'https://lite-api.jup.ag/swap/v1'
const JUPITER_API_KEY = process.env.JUPITER_API_KEY ?? ''

export interface JupiterQuote {
  inputMint: string
  inAmount: string
  outputMint: string
  outAmount: string
  otherAmountThreshold: string
  swapMode: string
  slippageBps: number
  priceImpactPct: string
  routePlan?: unknown[]
}

interface JupiterSwapResponse {
  swapTransaction: string
  lastValidBlockHeight?: number
  error?: string
}

function jupiterHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (JUPITER_API_KEY) headers['x-api-key'] = JUPITER_API_KEY
  return headers
}

export async function fetchJupiterQuote(opts: {
  inputMint: string
  outputMint: string
  amount: string
  slippageBps?: number
}): Promise<JupiterQuote> {
  const params = new URLSearchParams({
    inputMint: opts.inputMint,
    outputMint: opts.outputMint,
    amount: opts.amount,
    slippageBps: String(opts.slippageBps ?? 100),
    restrictIntermediateTokens: 'true',
  })
  const res = await fetch(`${JUPITER_BASE}/quote?${params}`, {
    headers: jupiterHeaders(),
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Jupiter quote ${res.status}: ${body.slice(0, 200)}`)
  }
  const quote = await res.json() as JupiterQuote & { error?: string }
  if (quote.error) throw new Error(`Jupiter: ${quote.error}`)
  if (!quote.outAmount) throw new Error('No Jupiter route for this trade right now')
  return quote
}

export async function fetchJupiterSwapTransaction(
  quote: JupiterQuote,
  userPublicKey: string,
): Promise<string> {
  const res = await fetch(`${JUPITER_BASE}/swap`, {
    method: 'POST',
    headers: { ...jupiterHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: 'auto',
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Jupiter swap ${res.status}: ${body.slice(0, 200)}`)
  }
  const data = await res.json() as JupiterSwapResponse
  if (data.error || !data.swapTransaction) {
    throw new Error(data.error ?? 'Jupiter could not build swap transaction')
  }
  return data.swapTransaction
}
