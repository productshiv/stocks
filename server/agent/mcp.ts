// Server-side MCP endpoint. An external agent (Claude, etc.) connects with just the
// server URL + the user's agent token (Authorization: Bearer <token>). The token maps
// to the user's Google identity, so the agent acts within that user's account only.
//
// Stateless transport: a fresh McpServer + transport per request (the pattern the SDK
// documents for serverless/stateless hosting).
import type { Request, Response } from 'express'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { ZodObject, ZodRawShape } from 'zod'
import { AGENT_TOOLS } from './tools.js'
import { resolveAgentToken } from './tokens.js'
import { redactSecrets } from './redact.js'
import { auditAgentAction } from '../integrations/hedera.js'

function buildServer(userId: string): McpServer {
  const server = new McpServer({ name: 'cropsfi-agent', version: '1.0.0' })
  for (const tool of AGENT_TOOLS) {
    const shape = (tool.schema as ZodObject<ZodRawShape>).shape ?? {}
    server.tool(tool.name, tool.description, shape, async (args: Record<string, unknown>) => {
      try {
        const result = await tool.run(userId, args ?? {})
        // Notarize every external-agent action to Hedera HCS (non-blocking).
        void auditAgentAction({ action: 'tool.invoke', tool: tool.name, subject: userId, source: 'mcp', ok: true })
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
      } catch (err) {
        void auditAgentAction({ action: 'tool.invoke', tool: tool.name, subject: userId, source: 'mcp', ok: false })
        return {
          content: [{ type: 'text' as const, text: `Error: ${redactSecrets(err instanceof Error ? err.message : 'tool failed')}` }],
          isError: true,
        }
      }
    })
  }
  return server
}

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const record = resolveAgentToken(req.headers.authorization)
  if (!record) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: add Authorization: Bearer <your Stonks agent token>' },
      id: null,
    })
    return
  }
  const server = buildServer(record.userId)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  res.on('close', () => {
    void transport.close()
    void server.close()
  })
  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: err instanceof Error ? err.message : 'Internal error' },
        id: null,
      })
    }
  }
}
