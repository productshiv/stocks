// Per-user agent access tokens. A signed-in user mints one in the app and pastes
// it (with the server URL) into an external agent / MCP client. The token maps
// back to their Google identity and active wallet. In-memory first, with
// best-effort Mongo persistence so tokens survive a restart when a DB is set.
import { randomBytes } from 'node:crypto'
import { isMongo, isPostgres, mongoCollection, pool } from '../db.js'

export interface AgentTokenRecord {
  token: string
  userId: string
  email: string | null
  createdAt: number
}

const byToken = new Map<string, AgentTokenRecord>()
const byUser = new Map<string, AgentTokenRecord>()

function remember(rec: AgentTokenRecord): void {
  byToken.set(rec.token, rec)
  byUser.set(rec.userId, rec)
}

async function persist(rec: AgentTokenRecord): Promise<void> {
  if (isPostgres() && pool) {
    try {
      await pool.query(
        `INSERT INTO agent_tokens (user_id, token, email, created_at) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id) DO UPDATE SET token = EXCLUDED.token, email = EXCLUDED.email, created_at = EXCLUDED.created_at`,
        [rec.userId, rec.token, rec.email, rec.createdAt],
      )
    } catch { /* best-effort */ }
    return
  }
  if (!isMongo()) return
  try {
    await mongoCollection('agent_tokens')?.updateOne(
      { user_id: rec.userId },
      { $set: { token: rec.token, user_id: rec.userId, email: rec.email, created_at: rec.createdAt } },
      { upsert: true },
    )
  } catch { /* best-effort */ }
}

export async function loadAgentTokens(): Promise<void> {
  if (isPostgres() && pool) {
    try {
      const { rows } = await pool.query('SELECT user_id, token, email, created_at FROM agent_tokens')
      for (const d of rows) {
        const rec: AgentTokenRecord = {
          token: String(d.token),
          userId: String(d.user_id),
          email: d.email ? String(d.email) : null,
          createdAt: Number(d.created_at) || Date.now(),
        }
        if (rec.token && rec.userId) remember(rec)
      }
    } catch { /* best-effort */ }
    return
  }
  if (!isMongo()) return
  try {
    const docs = await mongoCollection('agent_tokens')?.find({}).toArray()
    for (const d of docs ?? []) {
      const rec: AgentTokenRecord = {
        token: String(d.token),
        userId: String(d.user_id),
        email: d.email ? String(d.email) : null,
        createdAt: Number(d.created_at) || Date.now(),
      }
      if (rec.token && rec.userId) remember(rec)
    }
  } catch { /* best-effort */ }
}

/** Mint (or rotate) the token for a user. Returns the new record. */
export async function mintAgentToken(userId: string, email: string | null): Promise<AgentTokenRecord> {
  const existing = byUser.get(userId)
  if (existing) byToken.delete(existing.token)
  const rec: AgentTokenRecord = {
    token: `stonks_agent_${randomBytes(24).toString('hex')}`,
    userId,
    email,
    createdAt: Date.now(),
  }
  remember(rec)
  await persist(rec)
  return rec
}

export function resolveAgentToken(token: string | undefined | null): AgentTokenRecord | null {
  if (!token) return null
  const trimmed = token.replace(/^Bearer\s+/i, '').trim()
  return byToken.get(trimmed) ?? null
}

export function getAgentTokenForUser(userId: string): AgentTokenRecord | null {
  return byUser.get(userId) ?? null
}
