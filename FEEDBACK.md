# Uniswap Developer Feedback

**Project:** Stonks — an agentic, self-custodial tokenized-stock trading app.
**Where Uniswap is used:** `server/dex/providers/uniswap.ts` — a first-class, on-chain
Uniswap v3 integration wired into the DEX selector (`server/dex/selector.ts`). The
in-browser local LLM and the server-side MCP agent both route swap quotes through it.

## What we integrated
- **QuoterV2** (`quoteExactInputSingle`) to price swaps across the 0.05% / 0.3% / 1%
  fee tiers and pick the best pool — see `bestQuote()`.
- **SwapRouter02** (`exactInputSingle`) to build the swap calldata the user signs
  on-device with their MPC/AA wallet — see `buildExactInputSingle()`.
- Addresses for Ethereum, Arbitrum, Polygon and Base — see the `UNISWAP_V3` map.
- RPC runs over our existing gateway, so no extra infra was needed to read pools.

## What went well
- The v3 periphery ABIs are stable and well documented; quoting with QuoterV2 via a
  static call and building `exactInputSingle` calldata was straightforward with viem.
- Deterministic router/quoter addresses across several chains made multi-chain support
  mostly a config map.

## Friction / suggestions
- **Quoter is `nonpayable` in the ABI** but used read-only via `eth_call`/simulate.
  This trips up strict typing and newcomers; a clearly-documented read path (or a
  view-typed quoter interface) would help.
- **Fee-tier discovery:** we probe three tiers in parallel because there is no cheap
  on-chain "best pool for this pair" primitive without the subgraph. A lightweight
  on-chain best-route hint would remove a round-trip.
- **Base uses different periphery addresses** than the ETH/Arb/Polygon trio; a single
  canonical, machine-readable address registry per chain (one JSON) would reduce
  copy-paste errors.
- The **Trading API** needs a key for some endpoints; for a hackathon, going straight
  to on-chain v3 was the lowest-friction path and easiest for judges to verify.

## Where to verify
- Quote + calldata construction: `server/dex/providers/uniswap.ts`
- Selector wiring + ranking: `server/dex/selector.ts`
