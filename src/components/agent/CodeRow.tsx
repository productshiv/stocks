import { useState } from 'react'

/** A labelled, copyable monospace value (MCP URL, token, …). */
export default function CodeRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-1">
      <div className="text-caption text-ink-muted">{label}</div>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate bg-surface-raised border border-hairline rounded-lg px-2.5 py-1.5 text-xs font-mono text-ink-secondary">
          {value}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
          className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary-muted text-primary font-semibold"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}
