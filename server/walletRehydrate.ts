import { type ClientDetails, type TatumWalletsSdk } from '@tatumio/wallet-sdk'
import { upsertWalletClient, listTrackedWalletClientIds, pruneInactiveWalletClients } from './walletClients.js'
import { extractAddresses, isSharesConfirmed } from './walletAddresses.js'
import { walletStore, type ClientRecord } from './walletStore.js'

/**
 * Mint a Portal client session for signing. AA must be true for sponsorGas on BSC/Ethereum.
 * @see https://docs.portalhq.io/resources/account-abstraction
 */
export async function mintClientSigningToken(
  sdk: TatumWalletsSdk,
  clientId: string,
  isAccountAbstracted = true,
): Promise<string> {
  const session = await sdk.custodian.createClientSession({
    path: { clientId },
    body: { isAccountAbstracted },
  })
  if (!session.clientSessionToken) {
    throw new Error('Tatum did not return a client session token')
  }
  return session.clientSessionToken
}

/** Non-AA session — required for BSC self-pay (EOA tx). AA wallets still use this on BNB Chain. */
export async function mintLegacySigningToken(
  sdk: TatumWalletsSdk,
  clientId: string,
): Promise<string> {
  return mintClientSigningToken(sdk, clientId, false)
}

/**
 * Fresh AA session for every sign/sendAssets call.
 * Do not reuse record.clientApiKey here — it is the provision key; sessions carry AA mode.
 */
export async function resolveClientSigningToken(
  sdk: TatumWalletsSdk,
  record: ClientRecord,
): Promise<string> {
  return mintClientSigningToken(sdk, record.id, true)
}

/** Pull client metadata from Tatum custodian API and persist to Postgres (no MPC shares). */
export async function rehydrateClientFromTatum(
  sdk: TatumWalletsSdk,
  clientId: string,
  meta?: {
    userId?: string | null
    addresses?: Record<string, string>
    details?: ClientDetails
  },
): Promise<ClientRecord | null> {
  try {
    const details = meta?.details ?? await sdk.custodian.getClient({ path: { clientId } })
    if (!details.id) return null

    const fromTatum = extractAddresses(details)
    const addresses = Object.keys(fromTatum).length > 0
      ? { ...fromTatum, ...meta?.addresses }
      : (meta?.addresses ?? {})
    const sharesConfirmed = isSharesConfirmed(details)

    const record: ClientRecord = {
      id: clientId,
      clientApiKey: null,
      sharesConfirmed,
      createdAt: details.createdAt ?? new Date().toISOString(),
      userId: meta?.userId ?? null,
      addresses,
    }

    await upsertWalletClient({
      id: clientId,
      clientApiKey: null,
      userId: meta?.userId,
      addresses,
      sharesConfirmed,
    })
    walletStore.cache(record)
    return record
  } catch (err) {
    console.warn(
      `[wallet] Rehydrate failed for ${clientId}:`,
      err instanceof Error ? err.message : err,
    )
    return null
  }
}

/** Load from DB, or re-fetch from Tatum custodian when missing (post-restart / pre-persistence wallets). */
export async function ensureWalletRecord(
  sdk: TatumWalletsSdk,
  clientId: string,
  meta?: {
    userId?: string | null
    addresses?: Record<string, string>
  },
): Promise<ClientRecord | undefined> {
  const existing = await walletStore.get(clientId)
  if (existing) return existing
  return (await rehydrateClientFromTatum(sdk, clientId, meta)) ?? undefined
}

/** One-time custodian backfill: list every Tatum client and upsert metadata to Postgres. */
export async function backfillAllClientsFromTatum(sdk: TatumWalletsSdk): Promise<number> {
  let cursor: string | undefined
  let count = 0

  do {
    const page = await sdk.custodian.listClients({
      query: { take: 100, ...(cursor ? { cursor } : {}) },
    })

    for (const client of page.results ?? []) {
      if (!client.id) continue
      const ok = await rehydrateClientFromTatum(sdk, client.id, { details: client })
      if (ok) count++
    }

    const next = page.metadata?.cursor
    cursor = next && next !== cursor ? next : undefined
  } while (cursor)

  return count
}

/** Refresh only wallets we already track — not the full custodian history. */
export async function refreshTrackedWalletClients(sdk: TatumWalletsSdk): Promise<number> {
  const ids = await listTrackedWalletClientIds()
  let count = 0
  for (const id of ids) {
    const ok = await rehydrateClientFromTatum(sdk, id)
    if (ok) count++
  }
  return count
}

/** Default startup: prune bulk-imported orphans, then refresh tracked wallets only. */
export async function syncWalletClientsOnStartup(sdk: TatumWalletsSdk): Promise<void> {
  if (process.env.WALLET_BACKFILL_ALL === '1') {
    const count = await backfillAllClientsFromTatum(sdk)
    console.log(`[wallet] Full custodian backfill imported ${count} client(s) (WALLET_BACKFILL_ALL=1)`)
    return
  }

  const pruned = await pruneInactiveWalletClients()
  if (pruned > 0) {
    console.log(`[wallet] Pruned ${pruned} inactive custodian client(s) (no user / deposits)`)
  }

  const refreshed = await refreshTrackedWalletClients(sdk)
  if (refreshed > 0) {
    console.log(`[wallet] Refreshed ${refreshed} tracked wallet client(s) from Tatum`)
  }
}
