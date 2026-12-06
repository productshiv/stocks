// Shared agent tool definitions. Both the MCP server (external agents) and the
// in-browser local LLM use this single registry, so capabilities never drift.
import { z } from 'zod'
import {
  listMarkets,
  getPortfolio,
  getQuote,
  proposeTrade,
  ensResolve,
  agentIdentity,
  hederaDefiAgent,
} from './toolkit.js'

export interface AgentTool {
  name: string
  description: string
  schema: z.ZodTypeAny
  /** userId is the authenticated user's id; args are validated by schema. */
  run: (userId: string, args: Record<string, unknown>) => Promise<unknown>
}

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: 'list_markets',
    description: 'List tradable tokenized stocks with live prices and 24h change.',
    schema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
    run: async (_userId, args) => ({ markets: await listMarkets((args.limit as number) ?? 40) }),
  },
  {
    name: 'get_portfolio',
    description: "Get the signed-in user's wallet holdings and total USD value.",
    schema: z.object({}),
    run: async userId => getPortfolio(userId),
  },
  {
    name: 'get_quote',
    description: 'Get a live swap quote to buy or sell an asset by symbol (amount in USDC for buys, shares for sells).',
    schema: z.object({
      symbol: z.string(),
      side: z.enum(['buy', 'sell']),
      amount: z.string(),
    }),
    run: async (userId, args) =>
      getQuote({ userId, symbol: String(args.symbol), side: args.side as 'buy' | 'sell', amount: String(args.amount) }),
  },
  {
    name: 'propose_trade',
    description:
      'Propose a trade: fetch a live quote and check it against spending guardrails. Returns a proposal only — the user signs on-device. Use this to act on the portfolio.',
    schema: z.object({
      symbol: z.string(),
      side: z.enum(['buy', 'sell']),
      amount: z.string(),
    }),
    run: async (userId, args) =>
      proposeTrade({ userId, symbol: String(args.symbol), side: args.side as 'buy' | 'sell', amount: String(args.amount) }),
  },
  {
    name: 'resolve_ens',
    description: 'Resolve an ENS name to an address, or reverse-resolve an address to its ENS name.',
    schema: z.object({ query: z.string() }),
    run: async (_userId, args) => ensResolve(String(args.query)),
  },
  {
    name: 'agent_identity',
    description: "Read the Stonks agent's live ENS identity and published records (MCP endpoint, payment preferences).",
    schema: z.object({}),
    run: async () => agentIdentity(),
  },
  {
    name: 'hedera_defi_agent',
    description:
      'Run the Hedera DeFi agent decide→act→audit loop for an asset: decide from the live signal, execute a DeFi action on Hedera testnet, and log the decision to HCS.',
    schema: z.object({ symbol: z.string() }),
    run: async (userId, args) => hederaDefiAgent(userId, String(args.symbol)),
  },
]

export function toolByName(name: string): AgentTool | undefined {
  return AGENT_TOOLS.find(t => t.name === name)
}
