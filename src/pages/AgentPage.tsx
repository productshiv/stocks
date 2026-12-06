// Dedicated Agent page. Chat is always present on the left; Connect, Identity,
// Fleet and Hedera are shown directly as sections on the right (no tabs).
import type { ReactNode } from 'react'
import ChatPanel from '../components/agent/ChatPanel'
import ConnectPanel from '../components/agent/ConnectPanel'
import IdentityPanel from '../components/agent/IdentityPanel'
import FleetPanel from '../components/agent/FleetPanel'
import HederaPanel from '../components/agent/HederaPanel'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-hairline bg-surface-card overflow-hidden">
      <header className="px-4 py-3 border-b border-hairline">
        <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}

export default function AgentPage() {
  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 max-w-6xl mx-auto">
      <h1 className="text-xl font-display font-bold text-ink-primary mb-4">Agent</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Chat — always present, left column */}
        <section className="rounded-2xl border border-hairline bg-surface-card overflow-hidden flex flex-col h-[calc(100vh-10rem)] min-h-[520px] lg:sticky lg:top-20">
          <header className="px-4 py-3 border-b border-hairline flex items-center gap-2">
            <h2 className="text-sm font-semibold text-ink-primary">Chat</h2>
            <span className="ml-auto text-caption text-ink-muted">runs on-device</span>
          </header>
          <ChatPanel />
        </section>

        {/* Everything else, stacked */}
        <div className="space-y-4">
          <Section title="Connect an external agent"><ConnectPanel /></Section>
          <Section title="Agent identity"><IdentityPanel /></Section>
          <Section title="Your sub-agent fleet"><FleetPanel /></Section>
          <Section title="Hedera DeFi agent"><HederaPanel /></Section>
        </div>
      </div>
    </div>
  )
}
