# Tatum Stocks

A two-page stock-market-style dashboard for onchain token prices and portfolio management, powered by the [Tatum API](https://tatum.io).

## Pages

| Page | What it does |
|------|-------------|
| **Markets** | Live prices for 10 curated tokens (WBTC, ETH, LINK, UNI, AAVE, MKR, CRV, LDO, USDT, USDC) via Tatum's `/v4/data/rate/contract`. Click any row to open a trade modal with Buy/Sell links to Uniswap. Auto-refreshes every 30s. |
| **Wallet** | Connect MetaMask or paste any address. Shows native balance, all token holdings, total portfolio value in USD. One-click links to fiat on-ramps (Coinbase, Transak, MoonPay). Supports Ethereum, Base, Polygon, Arbitrum, BNB Chain. |

## Tatum APIs used

| Endpoint | Purpose |
|----------|---------|
| `GET /v4/data/rate/contract` | Price of any ERC-20 by contract address + chain |
| `GET /v4/data/rate/symbol` | Price of native assets (ETH) by symbol |
| `GET /v4/data/wallet/portfolio` | All holdings + balances for a wallet address |

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure your Tatum API key
cp .env.example .env.local
# Edit .env.local and set TATUM_API_KEY=your_key

# 3. Start both the API server (port 4000) and Vite (port 5173)
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Architecture

```
Browser (Vite :5173)
    ↓ /api/* proxy
Express (:4000)
    ↓ x-api-key header (never in browser)
Tatum API (api.tatum.io)
```

The Tatum API key lives exclusively on the Express backend. The browser never sees it.

## Extending

**Add more tokens:** Edit the `STOCKS` array in `server/index.ts`. Any ERC-20 on the supported chains works — just add the contract address.

**Supported chains for contract prices:**
`ethereum-mainnet`, `solana-mainnet`, `base-mainnet`, `arb-one-mainnet`, `bsc-mainnet`, `polygon-mainnet`, `optimism-mainnet`, `berachain-mainnet`, `unichain-mainnet`, `celo-mainnet`

**Add actual on-chain trading:** Integrate [Uniswap SDK](https://docs.uniswap.org/sdk/v3/overview) or [0x API](https://0x.org/docs) on the backend for swap quotes and transaction signing.
