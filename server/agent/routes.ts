// Agent HTTP surface:
//   POST /mcp                  — Model Context Protocol endpoint (external agents)
//   POST /api/agent/token      — mint the signed-in user's agent token
//   GET  /api/agent/tools      — OpenAI-style tool specs for the in-browser local LLM
//   POST /api/agent/invoke     — invoke a tool from the in-browser local LLM
//   GET  /api/agent/identity   — the agent's live ENS identity (public)
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import { handleMcpRequest } from './mcp.js'
import { AGENT_TOOLS, toolByName } from './tools.js'
import { mintAgentToken } from './tokens.js'
import { agentIdentity, maxTradeUsd } from './toolkit.js'
import { verifyGoogleAccessToken } from './googleAuth.js'
import { redactSecrets } from './redact.js'

function jsonSchemaFor(schema: z.ZodTypeAny): Record<string, unknown> {
  try {
    return z.toJSONSchema(schema) as Record<string, unknown>
  } catch {
    return { type: 'object', properties: {} }
  }
}

/** OpenAI-style function-tool specs the browser LLM can use directly. */
function openAiToolSpecs() {
  return AGENT_TOOLS.map(t => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: jsonSchemaFor(t.schema),
    },
  }))
}

export function registerAgentRoutes(app: Express): void {
  // MCP endpoint — handles POST (JSON-RPC), and GET/DELETE routed by the transport.
  app.post('/mcp', (req, res) => void handleMcpRequest(req, res))
  app.get('/mcp', (req, res) => void handleMcpRequest(req, res))
  app.delete('/mcp', (req, res) => void handleMcpRequest(req, res))

  // Mint / rotate the signed-in user's agent token. Identity is verified server-side
  // from the Google access token — never a client-supplied userId — so nobody can mint
  // a durable agent credential for someone else.
  app.post('/api/agent/token', async (req, res) => {
    const schema = z.object({ accessToken: z.string().min(1) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'accessToken is required' }); return
    }
    const identity = await verifyGoogleAccessToken(parsed.data.accessToken)
    if (!identity) {
      res.status(401).json({ error: 'Could not verify your Google session — sign in again' }); return
    }
    try {
      const rec = await mintAgentToken(identity.sub, identity.email)
      res.json({ token: rec.token, createdAt: rec.createdAt, mcpPath: '/mcp' })
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'mint failed') })
    }
  })

  // Tool specs for the in-browser local LLM (OpenAI function-calling shape).
  app.get('/api/agent/tools', (_req, res) => {
    res.json({ tools: openAiToolSpecs(), guardrail: { maxTradeUsd: maxTradeUsd() } })
  })

  // Invoke a tool from the in-browser local LLM. userId identifies the signed-in user
  // (same trust model as the rest of the app's user-scoped endpoints).
  app.post('/api/agent/invoke', async (req, res) => {
    const schema = z.object({
      tool: z.string(),
      userId: z.string().min(1),
      args: z.record(z.string(), z.unknown()).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'tool and userId are required' }); return
    }
    const tool = toolByName(parsed.data.tool)
    if (!tool) {
      res.status(404).json({ error: `Unknown tool "${parsed.data.tool}"` }); return
    }
    const argCheck = tool.schema.safeParse(parsed.data.args ?? {})
    if (!argCheck.success) {
      res.status(400).json({ error: 'Invalid tool arguments', details: argCheck.error.issues }); return
    }
    try {
      const result = await tool.run(parsed.data.userId, (parsed.data.args ?? {}) as Record<string, unknown>)
      res.json({ ok: true, result })
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err instanceof Error ? err.message : 'tool failed') })
    }
  })

  // Public: the agent's live ENS identity.
  app.get('/api/agent/identity', async (_req: Request, res: Response) => {
    try {
      res.json(await agentIdentity())
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'identity lookup failed' })
    }
  })
}
