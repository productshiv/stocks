// Per-user Hedera wallets. On first use, the platform operator account (the payer)
// creates a fresh ECDSA account with an EVM alias for the user and funds it with a
// little testnet HBAR. The user's DeFi agent then runs on THEIR account.
//
// Custody note: this is a TESTNET convenience wallet — the key is generated and
// held server-side so the agent can act without a signing round-trip. It is never
// exposed over the API. (Mainnet / true self-custody would generate the key on the
// device; out of scope for the testnet demo.)
import { isMongo, mongoCollection } from '../db.js'

export interface HederaWalletRecord {
  userId: string
  accountId: string // 0.0.x
  evmAddress: string // 0x…
  /** Raw ECDSA private key (hex). Server-only — never returned to clients. */
  privateKey: string
  createdAt: number
}

const byUser = new Map<string, HederaWalletRecord>()

export function hederaOperatorConfigured(): boolean {
  return Boolean(process.env.HEDERA_ACCOUNT_ID?.trim() && process.env.HEDERA_PRIVATE_KEY?.trim())
}

function initialFundHbar(): number {
  const v = Number(process.env.HEDERA_USER_FUND_HBAR ?? 10)
  return Number.isFinite(v) && v > 0 ? v : 10
}

function remember(rec: HederaWalletRecord): void {
  byUser.set(rec.userId, rec)
}

async function persist(rec: HederaWalletRecord): Promise<void> {
  if (!isMongo()) return
  try {
    await mongoCollection('hedera_wallets')?.updateOne(
      { user_id: rec.userId },
      { $set: { user_id: rec.userId, account_id: rec.accountId, evm_address: rec.evmAddress, private_key: rec.privateKey, created_at: rec.createdAt } },
      { upsert: true },
    )
  } catch { /* best-effort */ }
}

export async function loadHederaWallets(): Promise<void> {
  if (!isMongo()) return
  try {
    const docs = await mongoCollection('hedera_wallets')?.find({}).toArray()
    for (const d of docs ?? []) {
      const rec: HederaWalletRecord = {
        userId: String(d.user_id),
        accountId: String(d.account_id),
        evmAddress: String(d.evm_address),
        privateKey: String(d.private_key),
        createdAt: Number(d.created_at) || Date.now(),
      }
      if (rec.userId && rec.accountId) remember(rec)
    }
  } catch { /* best-effort */ }
}

export function getUserHederaWallet(userId: string): HederaWalletRecord | null {
  return byUser.get(userId) ?? null
}

/** Public-safe view of a wallet (no private key). */
export function publicWallet(rec: HederaWalletRecord): { accountId: string; evmAddress: string; hashscan: string } {
  return { accountId: rec.accountId, evmAddress: rec.evmAddress, hashscan: `https://hashscan.io/testnet/account/${rec.accountId}` }
}

/** Create (once) and return the user's Hedera testnet account, funded by the operator. */
export async function getOrCreateUserHederaWallet(userId: string): Promise<HederaWalletRecord> {
  const existing = byUser.get(userId)
  if (existing) return existing

  const operatorId = process.env.HEDERA_ACCOUNT_ID?.trim()
  const operatorPk = process.env.HEDERA_PRIVATE_KEY?.trim()
  if (!operatorId || !operatorPk) {
    throw new Error('Hedera operator not configured — set HEDERA_ACCOUNT_ID and HEDERA_PRIVATE_KEY (the funding account).')
  }

  const { Client, PrivateKey, AccountCreateTransaction, Hbar } = await import('@hashgraph/sdk')
  const client = Client.forTestnet().setOperator(operatorId, operatorPk)
  try {
    const newKey = PrivateKey.generateECDSA()
    const frozen = await new AccountCreateTransaction()
      .setECDSAKeyWithAlias(newKey) // ECDSA key + derived EVM alias (relay-compatible)
      .setInitialBalance(new Hbar(initialFundHbar()))
      .freezeWith(client)
    const signed = await frozen.sign(newKey) // alias claim must be signed by the new key
    const resp = await signed.execute(client)
    const receipt = await resp.getReceipt(client)
    const accountId = receipt.accountId?.toString()
    if (!accountId) throw new Error('Account creation returned no accountId')

    const evm = newKey.publicKey.toEvmAddress()
    const rec: HederaWalletRecord = {
      userId,
      accountId,
      evmAddress: evm.startsWith('0x') ? evm : `0x${evm}`,
      privateKey: newKey.toStringRaw(),
      createdAt: Date.now(),
    }
    remember(rec)
    await persist(rec)
    return rec
  } finally {
    client.close()
  }
}

// The platform's HCS audit topic. If HEDERA_HCS_TOPIC isn't set, create one once
// with the operator account and remember it (memory + Mongo) so operators don't
// have to mint a topic by hand.
let cachedTopicId: string | null = null

export async function getOrCreateHcsTopic(): Promise<string | null> {
  const envTopic = process.env.HEDERA_HCS_TOPIC?.trim()
  if (envTopic) return envTopic
  if (cachedTopicId) return cachedTopicId

  const operatorId = process.env.HEDERA_ACCOUNT_ID?.trim()
  const operatorPk = process.env.HEDERA_PRIVATE_KEY?.trim()
  if (!operatorId || !operatorPk) return null

  const coll = mongoCollection<{ _id: string; topic_id: string; created_at: number }>('hedera_meta')
  if (coll) {
    try {
      const doc = await coll.findOne({ _id: 'hcs_topic' })
      if (doc?.topic_id) { cachedTopicId = doc.topic_id; return cachedTopicId }
    } catch { /* best-effort */ }
  }

  const { Client, TopicCreateTransaction } = await import('@hashgraph/sdk')
  const client = Client.forTestnet().setOperator(operatorId, operatorPk)
  try {
    const resp = await new TopicCreateTransaction().setTopicMemo('Cropsfi agent audit log').execute(client)
    const receipt = await resp.getReceipt(client)
    const topicId = receipt.topicId?.toString()
    if (!topicId) return null
    cachedTopicId = topicId
    if (coll) {
      try { await coll.updateOne({ _id: 'hcs_topic' }, { $set: { topic_id: topicId, created_at: Date.now() } }, { upsert: true }) } catch { /* best-effort */ }
    }
    return topicId
  } finally {
    client.close()
  }
}

/** The user's HBAR balance as a human string (e.g. "10 ℏ"), or null if unavailable. */
export async function getUserHederaBalance(accountId: string): Promise<string | null> {
  const operatorId = process.env.HEDERA_ACCOUNT_ID?.trim()
  const operatorPk = process.env.HEDERA_PRIVATE_KEY?.trim()
  if (!operatorId || !operatorPk) return null
  const { Client, AccountBalanceQuery } = await import('@hashgraph/sdk')
  const client = Client.forTestnet().setOperator(operatorId, operatorPk)
  try {
    const bal = await new AccountBalanceQuery().setAccountId(accountId).execute(client)
    return bal.hbars.toString()
  } catch {
    return null
  } finally {
    client.close()
  }
}
