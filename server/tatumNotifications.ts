import { notificationStore, type NotificationKind, type StoredNotification } from './notificationStore.js'
import { EVM_DEPOSIT_CHAIN_IDS, TARGET_TRADE_CHAIN } from './chains.js'

const DEPOSIT_TYPES = ['INCOMING_NATIVE_TX', 'INCOMING_FUNGIBLE_TX', 'ADDRESS_EVENT'] as const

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

function formatAmount(value: string | undefined, decimals: number): string {
  if (!value) return '0'
  try {
    const raw = BigInt(value)
    if (raw === 0n) return '0'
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

export function extractChainFromPayload(payload: WebhookPayload): string {
  return (
    payload.data?.chain
    ?? payload.chain
    ?? 'ethereum-mainnet'
  )
}

export function parseWebhookNotification(
  payload: WebhookPayload,
  watchedAddress: string,
  chain = 'ethereum-mainnet',
): Omit<StoredNotification, 'id' | 'read' | 'createdAt'> | null {
  const data = payload.data
  if (!data?.to) return null

  const isEvm = watchedAddress.startsWith('0x')
  const to = isEvm ? data.to.toLowerCase() : data.to
  const watched = isEvm ? watchedAddress.toLowerCase() : watchedAddress
  if (to !== watched) return null

  const subType = data.subscriptionType ?? payload.subscriptionType ?? ''
  const symbol = data.tokenMetadata?.symbol ?? data.currency ?? (chain === 'solana-mainnet' ? 'SOL' : 'ETH')
  const decimals = data.tokenMetadata?.decimals ?? (
    data.currency === 'ETH' || !data.contractAddress ? 18 : 6
  )
  const amount = formatAmount(data.value, decimals)

  let kind: NotificationKind = 'activity'
  let title = 'Activity tracked'
  let message = `Transaction of ${amount} ${symbol} detected`

  if (isDepositType(subType) || data.kind === 'transfer') {
    kind = 'deposit'
    title = 'Deposit tracked'
    const chainLabel = chain.replace('-mainnet', '').replace('arb-one', 'Arbitrum')
    message = chain === TARGET_TRADE_CHAIN
      ? `You received ${amount} ${symbol}`
      : `You received ${amount} ${symbol} on ${chainLabel}`
  } else if (subType.includes('OUTGOING')) {
    kind = 'withdrawal'
    title = 'Transfer sent'
    message = `${amount} ${symbol} sent from your account`
  }

  return {
    address: watchedAddress,
    kind,
    title,
    message,
    symbol,
    amount,
    amountRaw: data.value ?? null,
    txId: data.txId ?? null,
    chain,
    contractAddress: data.contractAddress ?? null,
  }
}

export function extractWatchedAddress(payload: WebhookPayload): string | null {
  const to = payload.data?.to
  return to ?? null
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
