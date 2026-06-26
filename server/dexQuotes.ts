import { TARGET_TRADE_CHAIN, USDC_BY_CHAIN, usdcDecimals } from './chains.js'
import { normalizeSwapTransaction, toRawAmount } from './swapNormalize.js'

const OPENOCEAN_BSC = 'https://open-api.openocean.finance/v4/bsc'
const BSC_CHAIN_ID = 56
/** ~3 gwei — used for calldata gas estimation only. */
const DEFAULT_GAS_PRICE = '3000000000'

export interface OpenOceanSwapQuote {
  provider: 'openocean'
  fromAmount: string
  toAmount: string
  toAmountHuman: string
  toAmountUsd: string | null
  tool: string | null
  expiresAt: number | null
  executionModel: string | null
  mevProtected: boolean
  transactionRequest: {
    to: string
    data: string
    value: string
    gasLimit?: string
    chainId?: number
  } | null
  approvalAddress: string | null
  sellToken: string | null
  sellAmountRaw: string | null
  quote: unknown
}

interface OpenOceanSwapData {
  inAmount?: string
  outAmount?: string
  estimatedGas?: number
  to?: string
  data?: string
  value?: string
}

interface OpenOceanPathDex {
  dex?: string
  percentage?: number
}

function dexToolFromPath(path: unknown): string | null {
  if (!path || typeof path !== 'object') return null
  const routes = (path as { routes?: Array<{ subRoutes?: Array<{ dexes?: OpenOceanPathDex[] }> }> }).routes
  const dexes = routes?.[0]?.subRoutes?.[0]?.dexes
  if (!Array.isArray(dexes) || dexes.length === 0) return null
  const names = dexes
    .map(d => d.dex)
    .filter((name): name is string => typeof name === 'string' && name.length > 0)
  return names.length > 0 ? names.join(' + ') : null
}

async function fetchOpenOceanDexTool(inToken: string, outToken: string, amount: string): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      inTokenAddress: inToken,
      outTokenAddress: outToken,
      amountDecimals: amount,
      gasPriceDecimals: DEFAULT_GAS_PRICE,
      slippage: '5',
    })
    const res = await fetch(`${OPENOCEAN_BSC}/quote?${params}`, {
      signal: AbortSignal.timeout(4_000),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    const body = await res.json() as { data?: { path?: unknown } }
    return dexToolFromPath(body.data?.path) ?? 'OpenOcean'
  } catch {
    return 'OpenOcean'
  }
}

/** OpenOcean aggregates PancakeSwap, Uniswap, Biswap, and other BSC DEX liquidity. */
export async function fetchOpenOceanSwapQuote(opts: {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  tokenDecimals?: number
  amount: string
  walletAddress: string
}): Promise<OpenOceanSwapQuote | null> {
  if (opts.chain !== TARGET_TRADE_CHAIN && opts.chain !== 'bsc-mainnet') return null

  const usdc = USDC_BY_CHAIN[opts.chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  const tokenDecimals = opts.tokenDecimals ?? 18
  const isBuy = opts.side === 'buy'
  const sellToken = isBuy ? usdc : opts.tokenContract
  const buyToken = isBuy ? opts.tokenContract : usdc
  const sellDecimals = isBuy ? usdcDecimals(opts.chain) : tokenDecimals
  const amount = toRawAmount(opts.amount, sellDecimals)

  const params = new URLSearchParams({
    inTokenAddress: sellToken,
    outTokenAddress: buyToken,
    amountDecimals: amount,
    gasPriceDecimals: DEFAULT_GAS_PRICE,
    slippage: '5',
    account: opts.walletAddress,
  })

  try {
    const res = await fetch(`${OPENOCEAN_BSC}/swap?${params}`, {
      signal: AbortSignal.timeout(12_000),
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null

    const body = await res.json() as { code?: number; data?: OpenOceanSwapData }
    if (body.code !== 200 || !body.data?.to || !body.data.data || !body.data.outAmount) return null

    const tx = normalizeSwapTransaction({
      to: body.data.to,
      data: body.data.data,
      value: body.data.value ?? '0',
      gasLimit: body.data.estimatedGas != null ? String(body.data.estimatedGas) : undefined,
      chainId: BSC_CHAIN_ID,
    })
    if (!tx) return null

    const tool = await fetchOpenOceanDexTool(sellToken, buyToken, amount)

    return {
      provider: 'openocean',
      fromAmount: opts.amount,
      toAmount: body.data.outAmount,
      toAmountHuman: '',
      toAmountUsd: null,
      tool,
      expiresAt: null,
      executionModel: 'instant',
      mevProtected: false,
      transactionRequest: tx,
      approvalAddress: body.data.to,
      sellToken,
      sellAmountRaw: body.data.inAmount ?? amount,
      quote: body.data,
    }
  } catch {
    return null
  }
}
