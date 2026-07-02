import { notificationStore, type NotificationKind, type StoredNotification } from './notificationStore.js'
import { EVM_DEPOSIT_CHAIN_IDS, USDC_BY_CHAIN } from './chains.js'
import { getActiveChain } from './appSettings.js'
import { normalizeAmountRaw } from './swapNormalize.js'

const DEPOSIT_TYPES = ['INCOMING_NATIVE_TX', 'INCOMING_FUNGIBLE_TX', 'ADDRESS_EVENT'] as const

const CHAIN_ALIASES: Record<string, string> = {
  'ethereum': 'ethereum-mainnet',
  'ethereum-mainnet': 'ethereum-mainnet',
  'eip155:1': 'ethereum-mainnet',
  'bsc': 'bsc-mainnet',
  'bsc-mainnet': 'bsc-mainnet',
  'eip155:56': 'bsc-mainnet',
  'base': 'base-mainnet',
  'base-mainnet': 'base-mainnet',
  'eip155:8453': 'base-mainnet',
  'arbitrum': 'arb-one-mainnet',
  'arb-one': 'arb-one-mainnet',
  'arb-one-mainnet': 'arb-one-mainnet',
  'eip155:42161': 'arb-one-mainnet',
  'polygon': 'polygon-mainnet',
  'polygon-mainnet': 'polygon-mainnet',
  'eip155:137': 'polygon-mainnet',
  'monad': 'monad-mainnet',
  'monad-mainnet': 'monad-mainnet',
  'eip155:143': 'monad-mainnet',
  'solana': 'solana-mainnet',
  'solana-mainnet': 'solana-mainnet',
}

const TOKEN_CONTRACT_CHAIN: Record<string, string> = Object.fromEntries(
  Object.entries(USDC_BY_CHAIN).map(([chain, addr]) => [addr.toLowerCase(), chain]),
)

export interface EnrichedWebhookData {
  kind?: string
  subscriptionType?: string
  chain?: string
  currency?: string
  from?: string
  to?: string
  value?: string
  txId?: string
  contractAddress?: string
  tokenMetadata?: {
    symbol?: string
    name?: string
    decimals?: number
    type?: string
  }
}

export interface WebhookPayload {
  data?: EnrichedWebhookData
  subscriptionType?: string
  chain?: string
}

/** Tatum v4 enriched webhooks may be flat (fields at root) or nested under `data`. */
export function normalizeWebhookPayload(body: unknown): WebhookPayload {
  const raw = body as Record<string, unknown>
  if (raw?.data && typeof raw.data === 'object') {
    return raw as WebhookPayload
  }
  const flat = raw as EnrichedWebhookData
  return {
    data: flat,
    subscriptionType: typeof raw.subscriptionType === 'string' ? raw.subscriptionType : flat.subscriptionType,
    chain: typeof raw.chain === 'string' ? raw.chain : flat.chain,
  }
}

function formatAmount(value: string | undefined, decimals: number): string {
  if (!value) return '0'
  try {
    const raw = BigInt(value)
    if (raw === 0n) return '0'
    // Enriched webhooks sometimes send display units (e.g. "2" USDC instead of 2000000)
    const smallUnitThreshold = 10n ** BigInt(Math.max(0, decimals - 3))
    if (raw < smallUnitThreshold) {
      const n = Number(value)
      if (!Number.isNaN(n)) {
        return n.toLocaleString('en-US', { maximumFractionDigits: Math.min(6, decimals) })
      }
    }
    const base = 10n ** BigInt(decimals)
    const whole = raw / base
    const frac = raw % base
    if (frac === 0n) return whole.toLocaleString('en-US')
    const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '').slice(0, 6)
    return `${whole.toLocaleString('en-US')}.${fracStr}`
  } catch {
    return value
  }
}

function isDepositType(type: string | undefined): boolean {
  if (!type) return false
  return DEPOSIT_TYPES.some(t => type.includes(t) || type === t)
}

function isIncomingDeposit(data: EnrichedWebhookData, subType: string): boolean {
  const kind = (data.kind ?? '').toLowerCase()
  if (subType.includes('OUTGOING') || kind.includes('outgoing')) return false
  if (kind === 'token_transfer' || kind === 'native_transfer' || kind === 'transfer') return true
  if (isDepositType(subType)) return true
  return Boolean(data.to && data.value)
}

export function extractChainFromPayload(payload: WebhookPayload): string {
  const candidates = [
    payload.data?.chain,
    payload.chain,
  ].filter((c): c is string => Boolean(c))

  for (const c of candidates) {
    const key = c.toLowerCase().trim()
    if (CHAIN_ALIASES[key]) return CHAIN_ALIASES[key]
    if (EVM_DEPOSIT_CHAIN_IDS.includes(c)) return c
    if (c === 'solana-mainnet') return c
  }

  const contract = payload.data?.contractAddress?.toLowerCase()
  if (contract && TOKEN_CONTRACT_CHAIN[contract]) {
    return TOKEN_CONTRACT_CHAIN[contract]
  }

  return getActiveChain()
}

export function parseWebhookNotification(
  payload: WebhookPayload,
  watchedAddress: string,
  chain = getActiveChain(),
): Omit<StoredNotification, 'id' | 'read' | 'createdAt'> | null {
  const data = payload.data
  if (!data?.to) return null

  const isEvm = watchedAddress.startsWith('0x')
  const to = isEvm ? data.to.toLowerCase() : data.to
  const watched = isEvm ? watchedAddress.toLowerCase() : watchedAddress
  if (to !== watched) return null

  const subType = (data.subscriptionType ?? payload.subscriptionType ?? '').toUpperCase()
  const symbol = data.tokenMetadata?.symbol ?? data.currency ?? (chain === 'solana-mainnet' ? 'SOL' : 'ETH')
  const decimals = data.tokenMetadata?.decimals ?? (
    data.currency === 'ETH' || !data.contractAddress ? 18 : 6
  )
  const amount = formatAmount(data.value, decimals)

  let kind: NotificationKind = 'deposit'
  let title = 'Deposit received'
  let message: string
  const chainLabel = chain.replace('-mainnet', '').replace('arb-one', 'Arbitrum')

  if (isIncomingDeposit(data, subType)) {
    message = chain === getActiveChain()
      ? `You received ${amount} ${symbol}`
      : `You received ${amount} ${symbol} on ${chainLabel}`
  } else if (subType.includes('OUTGOING')) {
    kind = 'withdrawal'
    title = 'Transfer sent'
    message = `${amount} ${symbol} sent from your account`
  } else {
    kind = 'activity'
    title = 'Activity tracked'
    message = `Transaction of ${amount} ${symbol} detected`
  }

  return {
    address: watchedAddress,
    kind,
    title,
    message,
    symbol,
    amount,
    amountRaw: data.value
      ? normalizeAmountRaw(data.value, decimals)
      : null,
    txId: data.txId ?? null,
    chain,
    contractAddress: data.contractAddress ?? null,
  }
}

export function extractWatchedAddress(payload: WebhookPayload): string | null {
  return payload.data?.to ?? null
}

export async function createDepositSubscriptions(
  tatumPost: (path: string, body: unknown) => Promise<unknown>,
  webhookUrl: string,
  address: string,
  chain = 'ethereum-mainnet',
): Promise<{ created: string[]; skipped: string[]; errors: string[] }> {
  const types = ['INCOMING_NATIVE_TX', 'INCOMING_FUNGIBLE_TX'] as const
  const created: string[] = []
  const skipped: string[] = []
  const errors: string[] = []

  for (const type of types) {
    try {
      const result = await tatumPost('/v4/subscription', {
        type,
        attr: { chain, address, url: webhookUrl },
        templateId: 'enriched',
        finality: 'confirmed',
      }) as { id?: string }

      if (result?.id) created.push(`${chain}:${type}:${result.id}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes('403') || msg.includes('already') || msg.includes('duplicate')) {
        skipped.push(`${chain}:${type}`)
      } else {
        errors.push(`${chain}:${type}: ${msg}`)
      }
    }
  }

  if (created.length > 0 || skipped.length > 0) {
    notificationStore.markSubscribed(address, chain)
  }

  return { created, skipped, errors }
}

export async function createAllDepositSubscriptions(
  tatumPost: (path: string, body: unknown) => Promise<unknown>,
  webhookUrl: string,
  evmAddress: string,
  solanaAddress?: string | null,
): Promise<{ created: string[]; skipped: string[]; errors: string[] }> {
  const merged = { created: [] as string[], skipped: [] as string[], errors: [] as string[] }

  for (const chain of EVM_DEPOSIT_CHAIN_IDS) {
    const result = await createDepositSubscriptions(tatumPost, webhookUrl, evmAddress, chain)
    merged.created.push(...result.created)
    merged.skipped.push(...result.skipped)
    merged.errors.push(...result.errors)
  }

  if (solanaAddress) {
    const result = await createDepositSubscriptions(tatumPost, webhookUrl, solanaAddress, 'solana-mainnet')
    merged.created.push(...result.created)
    merged.skipped.push(...result.skipped)
    merged.errors.push(...result.errors)
  }

  return merged
}
