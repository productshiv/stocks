// Per-user sub-agent profiles. A signed-in user registers a skill-scoped sub-agent
// under the platform's ENS namespace (e.g. alex.cropsfire.eth). The profile records
// their chosen label, skills and per-trade guardrail, and the ENS subname once issued.
// In-memory first, with best-effort Mongo persistence so profiles survive a restart.
import { isMongo, mongoCollection } from '../db.js'

export interface SubAgentProfile {
  userId: string
  email: string | null
  label: string // e.g. "alex"
  name: string | null // e.g. "alex.cropsfire.eth" (set once issued)
  parent: string | null
  network: 'sepolia' | 'mainnet'
  skills: string[]
  maxTradeUsd: number
  address: string | null
  records: Record<string, string>
  createdAt: number
}

const byUser = new Map<string, SubAgentProfile>()
const byName = new Map<string, SubAgentProfile>()

function remember(rec: SubAgentProfile): void {
  byUser.set(rec.userId, rec)
  if (rec.name) byName.set(rec.name.toLowerCase(), rec)
}

async function persist(rec: SubAgentProfile): Promise<void> {
  if (!isMongo()) return
  try {
    await mongoCollection('agent_profiles')?.updateOne(
      { user_id: rec.userId },
      {
        $set: {
          user_id: rec.userId,
          email: rec.email,
          label: rec.label,
          name: rec.name,
          parent: rec.parent,
          network: rec.network,
          skills: rec.skills,
          max_trade_usd: rec.maxTradeUsd,
          address: rec.address,
          records: rec.records,
          created_at: rec.createdAt,
        },
      },
      { upsert: true },
    )
  } catch { /* best-effort */ }
}

export async function loadSubAgentProfiles(): Promise<void> {
  if (!isMongo()) return
  try {
    const docs = await mongoCollection('agent_profiles')?.find({}).toArray()
    for (const d of docs ?? []) {
      const rec: SubAgentProfile = {
        userId: String(d.user_id),
        email: d.email ? String(d.email) : null,
        label: String(d.label ?? ''),
        name: d.name ? String(d.name) : null,
        parent: d.parent ? String(d.parent) : null,
        network: d.network === 'mainnet' ? 'mainnet' : 'sepolia',
        skills: Array.isArray(d.skills) ? d.skills.map(String) : [],
        maxTradeUsd: Number(d.max_trade_usd) || 0,
        address: d.address ? String(d.address) : null,
        records: (d.records && typeof d.records === 'object' ? d.records : {}) as Record<string, string>,
        createdAt: Number(d.created_at) || Date.now(),
      }
      if (rec.userId) remember(rec)
    }
  } catch { /* best-effort */ }
}

export async function saveSubAgentProfile(rec: SubAgentProfile): Promise<SubAgentProfile> {
  remember(rec)
  await persist(rec)
  return rec
}

export function getSubAgentProfile(userId: string): SubAgentProfile | null {
  return byUser.get(userId) ?? null
}

export function getSubAgentByName(name: string): SubAgentProfile | null {
  return byName.get(name.toLowerCase()) ?? null
}
