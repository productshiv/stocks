# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

<!-- inferred from codebase + prior product work; confirm/edit freely -->
Crypto-native and fintech-curious traders who want US equity exposure without a traditional brokerage account — often signing in on desktop or mobile between market checks, funding with USDC, and placing small-to-medium swaps.

## Product Purpose

Stonks lets people trade tokenized US stocks and ETFs (xStock / Ondo venues) through a Google-signed-in MPC/AA wallet, with in-app deposits, bridging, and gas-sponsored execution on Ethereum.

Success: a user can sign in, restore or create a wallet, fund USDC, and complete a buy/sell with clear portfolio and activity feedback.

## Positioning

Brokerage-simple UI on Tatum MPC + account-abstraction wallets — Google login, Drive-backed encrypted shares, multi-chain deposit with in-app bridge — not a CEX and not a DIY DeFi terminal.

## Operating Context

Web app (Vite + Express). Primary flows: Markets browse → Asset detail / Swap → Portfolio → Deposit / Bridge → Activity. Admin vault for operators. Dark theme is default; light theme is supported.

## Capabilities and Constraints

- Auth: Google OAuth SPA (client ID only); wallet shares encrypted locally and backed up to Drive appData.
- Trading: tokenized stocks via DEX aggregators; commission on buys; Ethereum as active trade chain.
- Persistence: Mongo or Postgres (Mongo preferred when both set).
- Brand assets: `/logo.png`, `/fullLogo.png`, `/fullLogoLight.png`.
- Undecided: referral/invite rewards (UI present, behavior may be placeholder).

## Brand Commitments

- Name: **Stonks** (lowercase wordmark in logo).
- Voice: direct, calm, professional — no emoji decoration in product UI.
- Visual direction (user-confirmed): clean matte dark / professional light; muted green/red for P&amp;L; teal primary; avoid neon cyberpunk and purple-on-white AI defaults.

## Evidence on Hand

- Live prototypes: `stocks.productshiv.com`, `stocks.prototype.tatum.dev`
- Logo PNGs in `/public`
- No fabricated testimonials or performance claims in marketing copy

## Product Principles

1. Operate mode first: scanability and trust over spectacle.
2. Same wallet identity across devices via Drive restore — never surprise-create when a backup exists.
3. Semantic color means money: green = gain/buy, red = loss/sell; never decorative.
4. Theme parity: light and dark are first-class, not an afterthought tint.
5. Prefer real icons and tokens over emoji and one-off hex.

## Accessibility & Inclusion

Target WCAG 2.2 AA for text and controls in both themes. Visible focus rings required. Touch targets ≥44px on mobile nav.
