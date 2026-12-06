// Render an agent's ENS text records (ENSIP-26) as readable fields instead of raw
// key:value / JSON — description as prose, agent-context as chips, mcp as a link.

function prettyKey(k: string): string {
  return k
    .replace(/\[.*?\]/g, '')
    .replace(/[-_]/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase())
}

export default function AgentRecords({ records }: { records: Record<string, string> }) {
  const entries = Object.entries(records)
  if (entries.length === 0) return null
  return (
    <div className="space-y-2">
      {entries.map(([k, v]) => {
        if (k === 'description') {
          return <p key={k} className="text-caption text-ink-secondary leading-relaxed">{v}</p>
        }
        if (k.startsWith('agent-endpoint') || /^https?:\/\//.test(v)) {
          return (
            <div key={k} className="flex items-center justify-between gap-2">
              <span className="text-caption text-ink-muted">MCP endpoint</span>
              <a href={v} target="_blank" rel="noreferrer" className="text-caption text-primary break-all text-right">
                {v.replace(/^https?:\/\//, '')} ↗
              </a>
            </div>
          )
        }
        if (k === 'agent-context') {
          let obj: Record<string, unknown> | null = null
          try { obj = JSON.parse(v) as Record<string, unknown> } catch { /* show raw below */ }
          if (obj) {
            const note = typeof obj.note === 'string' ? obj.note : null
            return (
              <div key={k} className="flex flex-wrap gap-1.5">
                {Object.entries(obj).map(([ck, cv]) => {
                  if (ck === 'note') return null
                  if (typeof cv === 'boolean') {
                    return cv ? <span key={ck} className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">{prettyKey(ck)}</span> : null
                  }
                  if (Array.isArray(cv)) {
                    return cv.length ? <span key={ck} className="text-[11px] px-2 py-0.5 rounded-full bg-surface-muted text-ink-secondary">{prettyKey(ck)}: {cv.join(', ')}</span> : null
                  }
                  return <span key={ck} className="text-[11px] px-2 py-0.5 rounded-full bg-surface-muted text-ink-secondary">{prettyKey(ck)}: {String(cv)}</span>
                })}
                {note && <p className="w-full text-caption text-ink-muted italic">{note}</p>}
              </div>
            )
          }
        }
        return (
          <div key={k} className="text-caption">
            <span className="text-ink-muted">{prettyKey(k)}: </span>
            <span className="text-ink-secondary break-all">{v}</span>
          </div>
        )
      })}
    </div>
  )
}
