# Agentic Markets — setup checklist (what you do)

Everything is code-complete and on `main`. These are the external accounts/values to
plug in so the ENS and Hedera live demos actually fire. ENS resolution, Uniswap v3,
the MCP server and the in-browser agent already work with just `TATUM_API_KEY`.

---

## 1. ENS — give the agent an identity (ENS track)

The app only **reads** the agent's ENS records, so you don't need any private key in
env — just register a name and add text records in the ENS app.

1. **Register a name on Sepolia** (free test ETH):
   - ENSv2 test app: **https://sepolia.app.ens.domains** (runs on Sepolia).
   - Get Sepolia ETH from a faucet (e.g. Alchemy/Infura Sepolia faucet).
   - Register a `.eth` name (commit → wait 60s → register).
2. **Add text records** on that name (in the ENS app → Records → Text):
   - `com.stonks.mcp` = `https://<your-host>/mcp`
   - `com.stonks.agent` = short capability line, e.g. "Tokenized-stock trading agent"
   - `description` = one line about the agent
   - `url` = your app URL
   - `eth.payment` = e.g. `USDC@ethereum`
3. **Set env** and redeploy:
   ```
   ENS_NETWORK=sepolia
   AGENT_ENS_NAME=yourname.eth
   ```
   Verify live at `GET /api/agent/identity` (and the Agent dock → Identity tab).

> Scoring tip: the ENS judges emphasise **ENSv2** + the agent ENSIPs
> (25 registry verification, 26 agent text records, 28 name-owned accounts, 31 payment
> prefs) — https://docs.ens.domains. If you want to align our record **keys** to the
> exact ENSIP-26 names, tell me and I'll update `AGENT_RECORD_KEYS` in
> `server/integrations/ens.ts` (one small edit). Writing records from the app is also
> supported via `ENS_CONTROLLER_PK` + `ENS_RESOLVER_ADDRESS` if you prefer that over the UI.

---

## 2. Hedera — Smartest DeFi Agent (decide → act → audit)

1. **Testnet account** at **https://portal.hedera.com** → create an **ECDSA** account
   (not ED25519 — you need ECDSA for the EVM swap). You get:
   - Account ID `0.0.x`, a private key, and ~1000 test HBAR.
   - Set:
     ```
     HEDERA_ACCOUNT_ID=0.0.xxxxx
     HEDERA_PRIVATE_KEY=<that account's private key>   # native SDK: association + HCS
     HEDERA_EVM_PK=<ECDSA hex private key>              # EVM swap (viem)
     ```
2. **HCS topic** (the audit trail). Easiest: **https://portal.hedera.com/playground**
   → create a topic, or run a `TopicCreateTransaction`. Set:
   ```
   HEDERA_HCS_TOPIC=0.0.xxxxx
   ```
   (Tell me if you want a `scripts/hedera-create-topic.mjs` — I'll add it.)
3. **SaucerSwap testnet ids** — verify on https://docs.saucerswap.finance/developerx/contract-deployments
   and HashScan, then set:
   ```
   HEDERA_DEX_ROUTER_ID=0.0.19264     # SaucerSwap V1 router (UniswapV2-style)
   HEDERA_WHBAR_ID=0.0.15058          # WHBAR (confirm 15057 vs 15058)
   HEDERA_SWAP_TOKEN_ID=0.0.xxxxx     # output token, e.g. testnet SAUCE — confirm the id
   HEDERA_SWAP_HBAR=0.01
   ```
   The app auto-associates the output token to your account before swapping.

Run it from the Agent dock → **Hedera** tab (or MCP tool `hedera_defi_agent`). Results
link to HashScan for both the swap tx and the HCS topic.

> Honest status: I couldn't test against a live testnet account, and I couldn't confirm
> the SAUCE testnet token id or WHBAR (15057 vs 15058). Once you set these, run it once;
> if the swap reverts, paste me the error and I'll adjust. Even if the swap leg fails,
> the decision + HCS audit still run.

---

## 3. Uniswap — Build with Uniswap

Already integrated (Uniswap v3 Quoter/Router, `server/dex/providers/uniswap.ts`).
To qualify you must:
1. Keep **`FEEDBACK.md`** in the repo root (done).
2. Submit the **Uniswap Developer Feedback Form**:
   **https://developers.uniswap.org/hackathon-feedback**
   - It's a short form from the Uniswap Foundation collecting developer feedback on
     building with their stack during the hackathon.
   - Paste the **link to your FEEDBACK.md** (e.g.
     `https://github.com/productshiv/stocks/blob/main/FEEDBACK.md`) and answer the
     few questions. Our FEEDBACK.md already has code pointers for the auditors.

---

## 4. Submission mechanics
- Make the repo **public**.
- Dashboard → select **Continuity Track**; confirm in Discord whether the ENS $5k and
  Hedera $7k prizes are open to Continuity (only Uniswap $2k + Hedera "Built on Hedera"
  are explicitly flagged continuity-only).
- Create + submit the project; record a ≤5-min demo focused on the **new** agentic work.
- Local LLM demo needs a **WebGPU** browser (Chrome/Edge).
