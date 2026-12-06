// Connect an external agent (Claude, Cursor, …) over MCP: show the server URL and
// mint a per-user bearer token.
import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { mintAgentToken } from '../../lib/agentApi'
import CodeRow from './CodeRow'

export default function ConnectPanel() {
  const { user, googleAccessToken } = useAuth()
  const signedIn = Boolean(user?.sub)
  const [token, setToken] = useState<string | null>(null)
  const [minting, setMinting] = useState(false)
  const mcpUrl = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp'

  return (
    <div className="space-y-4 text-sm">
      <CodeRow label="MCP Server URL" value={mcpUrl} />
      {token ? (
        <CodeRow label="Agent token (Authorization: Bearer …)" value={token} />
      ) : (
        <button
          type="button"
          disabled={minting || !signedIn}
          onClick={async () => {
            if (!user?.sub) return
            setMinting(true)
            try {
              const r = await mintAgentToken({ userId: user.sub, email: user.email, accessToken: googleAccessToken })
              setToken(r.token)
            } finally { setMinting(false) }
          }}
          className="w-full py-2.5 rounded-xl border border-primary/30 bg-primary-muted text-primary text-sm font-semibold disabled:opacity-40"
        >
          {minting ? 'Minting…' : signedIn ? 'Generate agent token' : 'Sign in to generate token'}
        </button>
      )}
    </div>
  )
}
