// Dedicated Agent page. Chat is always present on the left; Connect, Identity,
// Fleet and Hedera are shown directly as sections on the right (no tabs).
import type { ReactNode } from 'react'
import type { NavKey } from '../lib/nav'
import ChatPanel from '../components/agent/ChatPanel'
import ConnectPanel from '../components/agent/ConnectPanel'
import IdentityPanel from '../components/agent/IdentityPanel'
import FleetPanel from '../components/agent/FleetPanel'
import HederaPanel from '../components/agent/HederaPanel'

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`relative rounded-2xl border border-hairline bg-surface-card ${className}`}>
      <header className="px-4 py-3 border-b border-hairline">
        <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}

export default function AgentPage({ onNavigate }: { onNavigate?: (key: NavKey) => void }) {
  return (
    <div className="px-3 sm:px-4 lg:px-6 py-6 max-w-[1600px] mx-auto">
      <h1 className="text-xl font-display font-bold text-ink-primary mb-4">Agent</h1>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
        {/* Chat — always present, left column */}
        <section className="lg:col-span-3 rounded-2xl border border-hairline bg-surface-card overflow-hidden flex flex-col h-[calc(100vh-10rem)] min-h-[520px] lg:sticky lg:top-20">
          <header className="px-4 py-3 border-b border-hairline flex items-center gap-2">
            <h2 className="text-sm font-semibold text-ink-primary">Chat</h2>
            <span className="ml-auto text-caption text-ink-muted">runs on-device</span>
          </header>
          <ChatPanel />
        </section>

        {/* Everything else, stacked */}
        <div className="lg:col-span-2 space-y-4">
          <Section title="Connect an external agent"><ConnectPanel /></Section>
          <Section title="Agent identity"><IdentityPanel /></Section>
          <Section title="Your sub-agent fleet" className="z-20"><FleetPanel /></Section>
          <Section title="Hedera DeFi agent" className="z-10"><HederaPanel onNavigate={onNavigate} /></Section>
        </div>
      </div>
    </div>
  )
}
