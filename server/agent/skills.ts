// Skill catalogue for user sub-agents. A user picks a few skills; they configure
// how their agent behaves AND are published into the sub-agent's ENS text records
// (agent-context) so other agents/apps can read what this agent is for.
//
// Kept deliberately small and declarative. The frontend has a mirror of this list
// in src/lib/agentSkills.ts (same ids) for the picker UI.

export interface AgentSkill {
  id: string
  label: string
  description: string
}

export const AGENT_SKILLS: AgentSkill[] = [
  { id: 'momentum', label: 'Momentum', description: 'Favour strong upward movers; trim persistent laggards.' },
  { id: 'dca', label: 'Dollar-cost average', description: 'Average into chosen positions in fixed slices over time.' },
  { id: 'rebalance', label: 'Rebalance', description: 'Keep the portfolio near its target weights.' },
  { id: 'news', label: 'News-aware', description: 'Weigh recent price action and signals before proposing a trade.' },
  { id: 'guarded', label: 'Guarded', description: 'Never exceed the per-trade USD limit; propose, never auto-sign.' },
]

const SKILL_BY_ID = new Map(AGENT_SKILLS.map(s => [s.id, s]))

export const AGENT_SKILL_IDS = AGENT_SKILLS.map(s => s.id)

/** Keep only known skill ids, de-duplicated, in catalogue order. */
export function normalizeSkills(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const picked = new Set(input.filter((s): s is string => typeof s === 'string'))
  return AGENT_SKILL_IDS.filter(id => picked.has(id))
}

export function skillLabel(id: string): string {
  return SKILL_BY_ID.get(id)?.label ?? id
}
