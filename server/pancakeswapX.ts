import { type TatumWalletsSdk, type WalletChain } from '@tatumio/wallet-sdk'
import { lifiChainId, usdcDecimals, USDC_BY_CHAIN, TARGET_TRADE_CHAIN } from './chains.js'
import { type ClientRecord } from './walletStore.js'
import { resolveClientSigningToken } from './walletRehydrate.js'
import { erc20Allowance, erc20ApproveCalldata } from './evmRpc.js'
import { type NormalizedSwapTx, toRawAmount } from './swapNormalize.js'
import { withTimeout } from './timeout.js'
import { portalSignAndSend } from './mpcSign.js'
import { ensureGasSponsorship } from './gasSponsorship.js'

const PCS_X_PRICE_URL = 'https://x.pancakeswap.com/order-price/get-price'
const PCS_X_ORDER_URL = 'https://x.pancakeswap.com/order-handler/order'
const PERMIT2_ADDRESS = '0x31c2F6fcFf4F8759b3Bd5Bf0e1084A055615c768'
const MAX_UINT256 = (2n ** 256n - 1n)

export interface PcsXPermitData {
  domain: Record<string, unknown>
  types: Record<string, Array<{ name: string; type: string }>>
  values: Record<string, unknown>
  primaryType: string
}

export interface PcsXOrderPayload {
  requestId: string
  quoteId: string
  encodedOrder: string
  orderHash: string
  permitData: PcsXPermitData
  orderInfo?: unknown
}

export interface PcsXQuoteRequest {
  side: 'buy' | 'sell'
  chain: string
  tokenContract: string
  tokenDecimals?: number
  amount: string
  walletAddress: string
  slippageBps?: number
}

interface PcsXPriceResponse {
  messageType?: string
  message?: {
    error?: string
    bestOrder?: {
      type?: string
      order?: PcsXOrderPayload
    }
    allPossibleOrders?: Array<{
      type?: string
      order?: PcsXOrderPayload & {
        transaction?: { to?: string; data?: string; value?: string }
        output?: { amount?: string }
      }
    }>
  }
}

function tokenInAddress(chain: string, side: 'buy' | 'sell', tokenContract: string): string | null {
  const usdc = USDC_BY_CHAIN[chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  if (!usdc) return null
  return side === 'buy' ? usdc : tokenContract
}

function tokenOutAddress(chain: string, side: 'buy' | 'sell', tokenContract: string): string | null {
  const usdc = USDC_BY_CHAIN[chain] ?? USDC_BY_CHAIN[TARGET_TRADE_CHAIN]
  if (!usdc) return null
  return side === 'buy' ? tokenContract : usdc
}

function sellAmountRaw(req: PcsXQuoteRequest): string | null {
  const decimals = req.side === 'buy'
    ? usdcDecimals(req.chain)
    : (req.tokenDecimals ?? 18)
  return toRawAmount(req.amount, decimals)
}

export function patchPcsxPermitForWallet(
  permitData: PcsXPermitData,
  walletAddress: string,
): Record<string, unknown> {
  const values = structuredClone(permitData.values) as Record<string, unknown>
  const witness = values.witness as Record<string, unknown> | undefined
  if (witness) {
    const info = witness.info as Record<string, unknown> | undefined
    if (info) info.swapper = walletAddress
    const outputs = witness.outputs as Array<Record<string, unknown>> | undefined
    if (Array.isArray(outputs)) {
      for (const output of outputs) {
        output.recipient = walletAddress
      }
    }
  }
  return values
}

export function pcsxTypedData(
  permitData: PcsXPermitData,
  walletAddress: string,
): {
  domain: Record<string, unknown>
  types: Record<string, unknown>
  primaryType: string
  message: Record<string, unknown>
} {
  const { EIP712Domain, ...types } = permitData.types
  void EIP712Domain
  return {
    domain: permitData.domain,
    types: permitData.types,
    primaryType: permitData.primaryType,
    message: patchPcsxPermitForWallet(permitData, walletAddress),
  }
}

export async function fetchPcsXQuote(req: PcsXQuoteRequest): Promise<{
  toAmount: string
  sellToken: string
  sellAmountRaw: string
  tool: string
  order: PcsXOrderPayload
  orderType: string
} | null> {
  const chainId = lifiChainId(req.chain)
  const tokenIn = tokenInAddress(req.chain, req.side, req.tokenContract)
  const tokenOut = tokenOutAddress(req.chain, req.side, req.tokenContract)
  const amount = sellAmountRaw(req)
  if (!chainId || !tokenIn || !tokenOut || !amount) return null

  const slippagePct = ((req.slippageBps ?? 50) / 100).toFixed(2)
  const body = {
    amount,
    type: 'EXACT_INPUT',
    tokenInChainId: chainId,
    tokenOutChainId: chainId,
    slippageTolerance: slippagePct,
    tokenIn,
    tokenOut,
    configs: [{
      protocols: ['V2', 'V3', 'STABLE'],
      routingType: 'PCS_CLASSIC',
      maxHops: 3,
      maxSplits: 4,
    }],
  }

  let res: Response
  try {
    res = await fetch(PCS_X_PRICE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://pancakeswap.finance',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    })
  } catch {
    return null
  }

  const json = await res.json() as PcsXPriceResponse
  if (json.messageType === 'ERROR' || !json.message?.bestOrder) return null

  const best = json.message.bestOrder
  const order = best.order
  if (!order?.encodedOrder || !order.permitData || !order.quoteId) return null

  let toAmount: string | null = null
  let tool = 'PancakeSwap'

  if (best.type === 'PCS_CLASSIC' && 'output' in order) {
    const classic = order as PcsXOrderPayload & { output?: { amount?: string } }
    toAmount = classic.output?.amount ?? null
    tool = 'PancakeSwap'
  } else {
    const witness = order.permitData.values.witness as {
      outputs?: Array<{ startAmount?: string }>
    } | undefined
    toAmount = witness?.outputs?.[0]?.startAmount ?? null
    tool = 'PancakeSwap X'
  }

  if (!toAmount) return null

  return {
    toAmount,
    sellToken: tokenIn,
    sellAmountRaw: amount,
    tool,
    order,
    orderType: best.type ?? 'DUTCH_LIMIT',
  }
}

async function portalSignTypedData(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  walletAddress: string
  share: string
  typedData: ReturnType<typeof pcsxTypedData>
}): Promise<string> {
  const signingToken = await resolveClientSigningToken(opts.sdk, opts.record)
  const client = opts.sdk.initClient({ token: signingToken })
  const payload = JSON.stringify(opts.typedData)
  const result = await withTimeout(120_000, 'PancakeSwap order sign', () => client.sign({
    body: {
      method: 'eth_signTypedData_v4',
      params: [opts.walletAddress, payload],
      share: opts.share,
      chainId: opts.walletChain,
    },
  }))
  const sig = typeof result.data === 'string' ? result.data : String(result.data ?? '')
  return sig.replace(/^"(.*)"$/, '$1')
}


async function portalSendTx(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  walletAddress: string
  share: string
  chain: string
  apiKey: string
  tx: NormalizedSwapTx
  label: string
}): Promise<string> {
  return portalSignAndSend({
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    walletAddress: opts.walletAddress,
    share: opts.share,
    tx: opts.tx,
    apiKey: opts.apiKey,
    chain: opts.chain,
    label: opts.label,
    signKind: 'swap',
    waitForReceipt: false,
  })
}

async function ensurePermit2Approval(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  walletAddress: string
  share: string
  chain: string
  apiKey: string
  token: string
  requiredAmount: string
}): Promise<void> {
  const required = BigInt(opts.requiredAmount)
  const allowance = await erc20Allowance(
    opts.chain, opts.apiKey, opts.token, opts.walletAddress, PERMIT2_ADDRESS,
  )
  if (allowance >= required) return

  await portalSendTx({
    ...opts,
    tx: {
      to: opts.token,
      data: erc20ApproveCalldata(PERMIT2_ADDRESS, MAX_UINT256),
      value: '0',
      gasLimit: '120000',
    },
    label: 'Permit2 approval',
  })
}

export async function executePcsXSwap(opts: {
  sdk: TatumWalletsSdk
  record: ClientRecord
  walletChain: WalletChain
  chain: string
  walletAddress: string
  share: string
  apiKey: string
  order: PcsXOrderPayload
  sellToken: string
  sellAmountRaw: string
}): Promise<string> {
  const chainId = lifiChainId(opts.chain)
  if (!chainId) throw new Error('PancakeSwap X is not supported on this chain.')

  await ensureGasSponsorship(opts.sdk, opts.chain)

  await ensurePermit2Approval({
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    walletAddress: opts.walletAddress,
    share: opts.share,
    chain: opts.chain,
    apiKey: opts.apiKey,
    token: opts.sellToken,
    requiredAmount: opts.sellAmountRaw,
  })

  const typedData = pcsxTypedData(opts.order.permitData, opts.walletAddress)
  const signature = await portalSignTypedData({
    sdk: opts.sdk,
    record: opts.record,
    walletChain: opts.walletChain,
    walletAddress: opts.walletAddress,
    share: opts.share,
    typedData,
  })

  const submitRes = await fetch(PCS_X_ORDER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      encodedOrder: opts.order.encodedOrder,
      chainId,
      quoteId: opts.order.quoteId,
      signature,
    }),
    signal: AbortSignal.timeout(30_000),
  })
  const submitJson = await submitRes.json() as {
    hash?: string
    success?: boolean
    error?: { detail?: string; errorCode?: string }
    detail?: string
  }
  if (!submitRes.ok) {
    const detail = submitJson.error?.detail ?? submitJson.detail ?? 'PancakeSwap order rejected'
    throw new Error(detail)
  }
  const hash = submitJson.hash
  if (!hash || hash.length < 10) {
    throw new Error('PancakeSwap did not return a transaction hash')
  }
  return hash
}

export function isPcsXSwapQuote(quote: { provider?: string; executionModel?: string | null }): boolean {
  return quote.provider === 'pancakeswap' && quote.executionModel === 'pcsx-dutch'
}

export function extractPcsXOrder(quote: unknown): PcsXOrderPayload | null {
  if (!quote || typeof quote !== 'object') return null
  const order = (quote as { order?: PcsXOrderPayload }).order
  if (!order?.encodedOrder || !order.permitData) return null
  return order
}
