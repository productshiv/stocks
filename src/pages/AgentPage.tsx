// Dedicated Agent page — the full-size home for the agentic layer. Hero + the
// shared AgentConsole (chat, connect, identity, fleet, hedera). The bottom-right
// AgentDock is the quick-access version of the same console.
import AgentConsole from '../components/AgentConsole'
import { BRAND_NAME } from '../lib/brand'

const CAPS = [
  { title: 'Local AI', body: 'A small LLM runs in your browser — prompts and keys never leave the device.' },
  { title: 'MCP', body: 'Connect any external agent over Model Context Protocol, scoped to your account.' },
  { title: 'ENS identity', body: 'A verifiable on-chain name + agent records, plus your own sub-agent fleet.' },
  { title: 'Hedera DeFi', body: 'A decide → act → audit agent with an on-chain HCS audit trail.' },
]

export default function AgentPage() {
  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 max-w-5xl mx-auto space-y-6">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl border border-hairline bg-surface-card p-6 sm:p-8">
        <span className="pointer-events-none absolute -top-16 -right-10 w-56 h-56 rounded-full bg-primary/15 blur-3xl" />
        <div className="relative space-y-3">
          <div className="inline-flex items-center gap-2 text-caption font-semibold text-primary bg-primary-muted rounded-full px-3 py-1">
            <Spark /> {BRAND_NAME} Agent
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-ink-primary">Your self-custodial trading agent</h1>
          <p className="text-sm text-ink-secondary max-w-2xl">
            Reads the market and your portfolio, proposes guarded trades you sign on-device, and carries a verifiable
            ENS identity. Run it locally, connect external agents over MCP, or spin up a named sub-agent of your own.
          </p>
        </div>
      </div>

      {/* Capability cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {CAPS.map(c => (
          <div key={c.title} className="rounded-xl border border-hairline bg-surface-card p-4">
            <div className="text-sm font-semibold text-ink-primary">{c.title}</div>
            <p className="text-caption text-ink-muted mt-1">{c.body}</p>
          </div>
        ))}
      </div>

      {/* Console */}
      <div className="rounded-2xl border border-hairline bg-surface-card overflow-hidden flex flex-col min-h-[640px]">
        <AgentConsole active layout="page" />
      </div>
    </div>
  )
}

function Spark() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M8 1.5l1.4 3.6L13 6.5l-3.6 1.4L8 11.5 6.6 7.9 3 6.5l3.6-1.4L8 1.5z" fill="currentColor" />
    </svg>
  )
}
