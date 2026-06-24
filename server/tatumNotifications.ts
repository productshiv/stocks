import { notificationStore, type NotificationKind, type StoredNotification } from './notificationStore.js'

const DEPOSIT_TYPES = ['INCOMING_NATIVE_TX', 'INCOMING_FUNGIBLE_TX', 'ADDRESS_EVENT'] as const

export interface EnrichedWebhookData {
  kind?: string
  subscriptionType?: string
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

export function parseWebhookNotification(
  payload: WebhookPayload,
  watchedAddress: string,
): Omit<StoredNotification, 'id' | 'read' | 'createdAt'> | null {
  const data = payload.data
  if (!data?.to) return null

  const to = data.to.toLowerCase()
  const watched = watchedAddress.toLowerCase()
  if (to !== watched) return null

  const subType = data.subscriptionType ?? ''
  const symbol = data.tokenMetadata?.symbol ?? data.currency ?? 'ETH'
  const decimals = data.tokenMetadata?.decimals ?? (data.currency === 'ETH' || !data.contractAddress ? 18 : 6)
  const amount = formatAmount(data.value, decimals)

  let kind: NotificationKind = 'activity'
  let title = 'Activity tracked'
  let message = `Transaction of ${amount} ${symbol} detected`

  if (isDepositType(subType) || data.kind === 'transfer') {
    kind = 'deposit'
    title = 'Deposit tracked'
    message = `You received ${amount} ${symbol}`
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
    txId: data.txId ?? null,
    chain: 'ethereum-mainnet',
  }
}

export function extractWatchedAddress(payload: WebhookPayload): string | null {
  const to = payload.data?.to
  return to ? to.toLowerCase() : null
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

      if (result?.id) created.push(`${type}:${result.id}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // Tatum rejects duplicate alerts — treat as already subscribed
      if (msg.includes('403') || msg.includes('already') || msg.includes('duplicate')) {
        skipped.push(type)
      } else {
        errors.push(`${type}: ${msg}`)
      }
    }
  }

  if (created.length > 0 || skipped.length > 0) {
    notificationStore.markSubscribed(address)
  }

  return { created, skipped, errors }
}
