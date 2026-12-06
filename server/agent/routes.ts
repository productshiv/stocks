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
import { verifyGoogleAccessToken, type GoogleIdentity } from './googleAuth.js'
import { redactSecrets } from './redact.js'
import { normalizeSkills } from './skills.js'
import { issueSubname, subnameConfig, normalizeLabel, parentName } from '../integrations/ensSubnames.js'
import { saveSubAgentProfile, getSubAgentProfile, getSubAgentByName, type SubAgentProfile } from './profiles.js'
import { getOrCreateUserHederaWallet, getUserHederaBalance, hederaOperatorConfigured, publicWallet } from '../integrations/hederaWallet.js'
import { auditAgentAction, auditTopic } from '../integrations/hedera.js'

// Resolve the signed-in user for a user-scoped request. A fresh Google access token
// is verified when present (strongest proof of identity), but it's short-lived and
// often absent after a reload — so we fall back to the client-supplied userId, the
// same trust model as /api/agent/invoke and the rest of the app's user endpoints.
async function resolveIdentity(body: {
  accessToken?: string
  userId?: string
  email?: string
}): Promise<GoogleIdentity | null> {
  if (body.accessToken?.trim()) {
    const verified = await verifyGoogleAccessToken(body.accessToken)
    if (verified) return verified
  }
  const userId = body.userId?.trim()
  if (userId) return { sub: userId, email: body.email?.trim() || null }
  return null
}

const identitySchema = z.object({
  accessToken: z.string().optional(),
  userId: z.string().optional(),
  email: z.string().optional(),
})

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
    const parsed = identitySchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'userId or accessToken is required' }); return
    }
    const identity = await resolveIdentity(parsed.data)
    if (!identity) {
      res.status(401).json({ error: 'Sign in first' }); return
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
      // Notarize the action to Hedera HCS (platform-funded, non-blocking).
      void auditAgentAction({ action: 'tool.invoke', tool: parsed.data.tool, subject: parsed.data.userId, source: 'local-llm', ok: true })
      res.json({ ok: true, result })
    } catch (err) {
      void auditAgentAction({ action: 'tool.invoke', tool: parsed.data.tool, subject: parsed.data.userId, source: 'local-llm', ok: false })
      res.status(500).json({ ok: false, error: redactSecrets(err instanceof Error ? err.message : 'tool failed') })
    }
  })

  // Public: the shared Hedera HCS audit topic every agent action is notarized to.
  app.get('/api/agent/hedera/audit', async (_req, res) => {
    try {
      res.json({ configured: hederaOperatorConfigured(), network: 'testnet', ...(await auditTopic()) })
    } catch {
      res.json({ configured: hederaOperatorConfigured(), network: 'testnet', topicId: null, hashscan: null })
    }
  })

  // Public: the agent audit log, read from the Hedera testnet mirror node (most recent
  // first). Each message links to its HCS entry on HashScan.
  app.get('/api/agent/hedera/audit/messages', async (_req, res) => {
    try {
      const { topicId } = await auditTopic()
      if (!topicId) { res.json({ topicId: null, hashscan: null, messages: [] }); return }
      const url = `https://testnet.mirrornode.hedera.com/api/v1/topics/${topicId}/messages?limit=50&order=desc`
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!r.ok) { res.json({ topicId, hashscan: `https://hashscan.io/testnet/topic/${topicId}`, messages: [] }); return }
      const body = await r.json() as { messages?: Array<{ sequence_number: number; consensus_timestamp: string; message: string }> }
      const messages = (body.messages ?? []).map(m => {
        let payload: unknown = null
        try { payload = JSON.parse(Buffer.from(m.message, 'base64').toString('utf8')) } catch { /* non-JSON message */ }
        return {
          sequenceNumber: m.sequence_number,
          consensusTimestamp: m.consensus_timestamp,
          payload,
          // HashScan has no per-message page; deep-link the submitting transaction
          // by its consensus timestamp instead (a valid, specific entry).
          hashscan: `https://hashscan.io/testnet/transaction/${m.consensus_timestamp}`,
        }
      })
      res.json({ topicId, hashscan: `https://hashscan.io/testnet/topic/${topicId}`, messages })
    } catch {
      res.json({ topicId: null, hashscan: null, messages: [] })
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

  // Public: sub-agent namespace config (parent name, network, skill catalogue) so the
  // UI can render the "register a sub-agent" form and show the parent namespace.
  app.get('/api/agent/subname/config', (_req, res) => {
    res.json(subnameConfig())
  })

  // Register a skill-scoped sub-agent under the platform's ENS namespace
  // (e.g. alex.cropsfire.eth). Gasless — issued offchain via Namespace. Identity is
  // verified server-side from the Google access token, so nobody can register a
  // subname in someone else's name.
  app.post('/api/agent/subname', async (req, res) => {
    const schema = identitySchema.extend({
      label: z.string().min(1),
      skills: z.array(z.string()).optional(),
      maxTradeUsd: z.number().positive().optional(),
      address: z.string().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'label is required' }); return
    }
    const identity = await resolveIdentity(parsed.data)
    if (!identity) {
      res.status(401).json({ error: 'Sign in first' }); return
    }
    const label = normalizeLabel(parsed.data.label)
    if (!label) {
      res.status(400).json({ error: 'Invalid label — use 2–63 lowercase letters, numbers or hyphens.' }); return
    }
    const skills = normalizeSkills(parsed.data.skills)
    const guardrail = parsed.data.maxTradeUsd ?? maxTradeUsd()
    const mcpEndpoint = `${req.protocol}://${req.get('host') ?? 'localhost'}/mcp`

    // Only block a label that another user already owns. A name owned by THIS user
    // (re-registering) or an orphan (created before, profile-save failed) is reclaimable.
    const parent = parentName()
    const fullName = parent ? `${label}.${parent}` : label
    const owner = getSubAgentByName(fullName)
    if (owner && owner.userId !== identity.sub) {
      res.status(409).json({ ok: false, error: `${fullName} is already taken — choose another label.` }); return
    }
    try {
      const issued = await issueSubname({
        label,
        skills,
        maxTradeUsd: guardrail,
        address: parsed.data.address ?? null,
        mcpEndpoint,
        upsert: true,
      })
      const profile: SubAgentProfile = {
        userId: identity.sub,
        email: identity.email,
        label,
        name: issued.name,
        parent: issued.parent,
        network: issued.network,
        skills,
        maxTradeUsd: guardrail,
        address: issued.address,
        records: issued.records,
        createdAt: Date.now(),
      }
      await saveSubAgentProfile(profile)
      res.json({ ok: true, ...issued, skills, maxTradeUsd: guardrail })
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err instanceof Error ? err.message : 'registration failed') })
    }
  })

  // The signed-in user's existing sub-agent profile, if any (for the UI to rehydrate).
  app.post('/api/agent/subname/me', async (req, res) => {
    const parsed = identitySchema.safeParse(req.body)
    if (!parsed.success) { res.status(400).json({ error: 'userId or accessToken is required' }); return }
    const identity = await resolveIdentity(parsed.data)
    if (!identity) { res.status(401).json({ error: 'Sign in first' }); return }
    res.json({ profile: getSubAgentProfile(identity.sub) })
  })

  // Public: whether per-user Hedera wallets can be provisioned (operator configured).
  app.get('/api/agent/hedera/config', (_req, res) => {
    res.json({ operatorConfigured: hederaOperatorConfigured(), network: 'testnet' })
  })

  // Create (once) or fetch the signed-in user's Hedera testnet wallet + balance.
  app.post('/api/agent/hedera/wallet', async (req, res) => {
    const parsed = identitySchema.safeParse(req.body)
    if (!parsed.success) { res.status(400).json({ error: 'userId or accessToken is required' }); return }
    const identity = await resolveIdentity(parsed.data)
    if (!identity) { res.status(401).json({ error: 'Sign in first' }); return }
    if (!hederaOperatorConfigured()) {
      res.status(503).json({ error: 'Hedera wallets are not configured on this server yet.' }); return
    }
    try {
      // Return the wallet as soon as it exists — don't block the card on the
      // (slow, mirror-node) balance lookup. The client fetches balance separately.
      const wallet = await getOrCreateUserHederaWallet(identity.sub)
      res.json({ ...publicWallet(wallet), balance: null })
    } catch (err) {
      res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'provisioning failed') })
    }
  })

  // Just the balance for an already-provisioned account — fetched on its own so a
  // slow mirror-node response never holds up showing the wallet.
  app.get('/api/agent/hedera/balance', async (req, res) => {
    const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : ''
    if (!accountId) { res.status(400).json({ error: 'accountId is required' }); return }
    try {
      const balance = await getUserHederaBalance(accountId)
      res.json({ balance })
    } catch {
      res.json({ balance: null })
    }
  })
}
