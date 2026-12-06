// Connect an external agent (Claude, Cursor, …) over MCP: show the server URL and
// mint a per-user bearer token.
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { mintAgentToken } from '../../lib/agentApi'
import CodeRow from './CodeRow'

export default function ConnectPanel() {
  const { googleAccessToken } = useAuth()
  const [token, setToken] = useState<string | null>(null)
  const [minting, setMinting] = useState(false)
  const mcpUrl = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp'

  return (
    <div className="space-y-4 text-sm">
      <p className="text-ink-secondary">Connect any external agent to your account over MCP. Add the URL, then paste the token. The agent acts only within your account and within spending guardrails.</p>
      <CodeRow label="MCP Server URL" value={mcpUrl} />
      {token ? (
        <CodeRow label="Agent token (Authorization: Bearer …)" value={token} />
      ) : (
        <button
          type="button"
          disabled={minting}
          onClick={async () => {
            if (!googleAccessToken) { setToken(null); return }
            setMinting(true)
            try { const r = await mintAgentToken(googleAccessToken); setToken(r.token) } finally { setMinting(false) }
          }}
          className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold"
        >
          {minting ? 'Minting…' : googleAccessToken ? 'Generate agent token' : 'Sign in to generate token'}
        </button>
      )}
      <div className="text-caption text-ink-muted">
        The token maps to your Google identity server-side. Rotate it any time by generating a new one. Keep it secret.
      </div>
    </div>
  )
}
