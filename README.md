# Stonks — agentic, self-custodial tokenized-stock trading

A brokerage-simple app for trading tokenized US stocks (xStock / Ondo) from a
Google-signed-in MPC/AA wallet — now with an **agentic layer**: an in-browser local
LLM, a server-side MCP endpoint for external agents, ENS agent identity, a first-class
Uniswap v3 integration, and a Hedera DeFi agent.

Built on [Tatum](https://tatum.io) wherever possible (RPC, wallets, market data,
notifications); Hedera is the one integration Tatum does not cover.

---

## 🏆 ETHGlobal Agentic Markets — Continuity Track

This repository existed before the hackathon as a working tokenized-stock platform.
For **Agentic Markets** we entered the **Continuity Track** and built a new **agentic
layer** on top. Per the continuity rules, here is exactly what is old vs new.

### What already existed (before the hackathon)
- Google OAuth sign-in; Tatum **MPC + account-abstraction** wallets; Drive-backed
  encrypted key shares (self-custodial).
- Markets, portfolio, deposits, in-app **bridging**, gas-sponsored execution.
- DEX swap execution via aggregators (0x, Kyber, SushiSwap, ParaSwap, PancakeSwap),
  commission handling, multi-venue sells.
- Mongo/Postgres persistence, admin vault, dark/light theming.

### What is NEW (built during Agentic Markets)
| Area | What's new | Code |
|------|-----------|------|
| **Local AI agent** | Small LLM runs **in the browser** (WebLLM/WebGPU) and drives the agent tools via a JSON tool-calling loop. Prompts, portfolio and keys never leave the device. | `src/hooks/useLocalLlm.ts`, `src/components/AgentDock.tsx` |
| **MCP server** | Server-side **Model Context Protocol** endpoint (`/mcp`) so any external agent (Claude, Cursor, …) can connect with a URL + a per-user token linked to the user's Google identity. Read + **guarded** propose; keys never server-side. | `server/agent/*` |
| **ENS** | Live ENS resolve/reverse + the **agent's own ENS identity** and agent text records (MCP endpoint, payment prefs). | `server/integrations/ens.ts` |
| **ENS sub-agent fleet** | Each user registers a **skill-scoped sub-agent** under our namespace (`alex.cropsfire.eth`) — **gasless** offchain subnames (Namespace / CCIP-Read), with agent text records baked in. | `server/integrations/ensSubnames.ts`, `server/agent/profiles.ts` |
| **Uniswap v3** | First-class on-chain integration: **QuoterV2** + **SwapRouter02**, wired into the DEX selector. | `server/dex/providers/uniswap.ts`, `FEEDBACK.md` |
| **Hedera** | **DeFi agent**: decide → act (SaucerSwap v2 swap on Hedera testnet) → audit (HCS decision log). | `server/integrations/hedera.ts` |

### Track mapping
- **Hedera — Smartest DeFi Agent:** `hedera_defi_agent` tool runs the decide→act→audit loop on testnet with an HCS audit trail.
- **ENS — AI Agents with ENSv2:** the agent has a resolvable ENS name + agent records; other agents can find/verify/pay it (`/api/agent/identity`). Users **manage a fleet as a subtree of our namespace** — gasless skill-scoped sub-agents under `ENS_PARENT_NAME` (`/api/agent/subname`).
- **Uniswap — Build with Uniswap:** on-chain v3 Quoter/Router integration (`FEEDBACK.md` included).
- **Agentic, self-custodial, local-AI** positioning across all of the above.

---

## The agentic layer

### In-browser local LLM
Open the **Agent** dock (bottom-right) → **Chat**. A small model loads once (cached)
and runs on WebGPU, entirely client-side. It can list markets, read your portfolio,
and **propose guarded trades** you sign on-device. No WebGPU? The quick actions still
call the agent tools directly.

### Connect an external agent over MCP
Agent dock → **Connect** → generate a token. In your MCP client add:

```
URL:   https://<your-host>/mcp
Header: Authorization: Bearer <your token>
```

Tools exposed: `list_markets`, `get_portfolio`, `get_quote`, `propose_trade`,
`resolve_ens`, `agent_identity`, `hedera_defi_agent`. Execution is self-custodial:
tools **read and propose**; signing happens on the user's device, and the server never
holds the key. A per-trade USD guardrail (`AGENT_MAX_TRADE_USD`) bounds proposals.

---

## Setup

```bash
npm install
cp .env.example .env.local   # set TATUM_API_KEY (+ optional ENS/Hedera vars)
npm run dev                  # Vite :5173 + Express :4000
```

Open [http://localhost:5173](http://localhost:5173). ENS/Hedera agent features are
config-gated (see `.env.example`) and degrade gracefully when unset.

## Architecture

```
Browser (Vite)  ── in-browser LLM (WebLLM) ──┐
   │ /api/* proxy                            │  signs on-device (MPC share)
   ▼                                         ▼
Express (:4000) ── /mcp (external agents) ── agent tools ──► existing REST API
   │ x-api-key (never in browser)                              (Tatum, DEX, …)
   ▼
Tatum API · Uniswap v3 (on-chain) · ENS (resolve) · Hedera testnet (DeFi + HCS)
```

The Tatum API key lives only on the Express backend.

## Tatum APIs used
| Endpoint | Purpose |
|----------|---------|
| `GET /v4/data/rate/contract` | ERC-20 price by contract + chain |
| `GET /v4/data/rate/symbol` | Native asset price |
| `GET /v4/data/wallet/portfolio` | Wallet holdings + balances |
| Tatum RPC gateway | Uniswap v3 quoting + ENS resolution |

## Extending
- **More tokens:** edit the catalog in `server/stocks.ts`.
- **On-chain trading:** `server/dex/providers/*` — add a provider implementing `DexQuoteProvider`.
- **Agent tools:** add to `server/agent/tools.ts`; they appear over both MCP and the browser agent automatically.
