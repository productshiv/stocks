---
name: Stonks
description: Clean matte trading UI for tokenized stocks — operate-mode dashboard with dual themes
colors:
  primary: "#0F766E"
  primary-bright: "#2DD4BF"
  secondary: "#6366F1"
  bg-dark: "#0E0E10"
  bg-light: "#F4F5F7"
  surface-dark: "#1C1C22"
  surface-light: "#FFFFFF"
  ink-dark: "#F5F5F7"
  ink-light: "#111827"
  gain: "#22A86E"
  loss: "#DC4848"
  warning: "#D9A030"
typography:
  display:
    fontFamily: "Space Grotesk, Google Sans Flex, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.2
  title:
    fontFamily: "Space Grotesk, Google Sans Flex, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Google Sans Flex, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  caption:
    fontFamily: "Google Sans Flex, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
  mono:
    fontFamily: "Anonymous Pro, ui-monospace, monospace"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  card:
    backgroundColor: "{colors.surface-light}"
    rounded: "{rounded.md}"
    padding: "20px"
  input:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
---

## Overview

**Creative north star: The Quiet Terminal** — a professional trading desk that feels calm and precise, not neon DeFi. Matte charcoal dark mode and clean paper-light mode share one teal primary, indigo secondary, and semantic green/red for P&amp;L. Brand lives in the Stonks mark, spacing, and typography — not in glow effects.

Operate-mode surfaces (Markets, Portfolio, Swap) prioritize scanability. Persuade mode is limited to the signed-out landing page.

## Colors

### Dual theme

| Role | Dark | Light |
|------|------|-------|
| Background | `#0E0E10` | `#F4F5F7` |
| Surface / card | `#1C1C22` | `#FFFFFF` |
| Raised | `#22222A` | `#F8F9FB` |
| Border | `#30303A` | `#E2E5EB` |
| Ink primary | `#F5F5F7` | `#111827` |
| Ink secondary | `#A8AAB4` | `#4B5563` |
| Ink muted | `#8B8D98` | `#6B7280` |
| Primary | `#2DD4BF` (on dark) | `#0F766E` (on light) |
| Secondary | `#818CF8` | `#4F46E5` |
| Gain | `#34A86E` | `#15803D` |
| Loss | `#DC4848` | `#DC2626` |

Primary shifts intentionally: brighter teal on dark for visibility; deeper teal on light for AA contrast on white. Gain/loss stay muted — never neon.

Do not introduce purple-pink gradients, zero-offset colored glows, or gradient text for body/headings.

## Typography

- **Display / titles:** Space Grotesk, weights 500–600 only.
- **Body / UI:** Google Sans Flex, 400–600.
- **Prices / addresses / timers:** Anonymous Pro (tabular nums).
- Scale: caption 14 · body 16 · lead 18 · h3 24 · h2 32 · h1 40.
- Prefer weight and size for emphasis — not gradient fills.

## Layout

- App shell: sticky sidebar (240px) + top bar (56px) + main content `max-w-[1400px]`.
- Spacing base 4px; common rhythm 8 / 12 / 16 / 24.
- Markets grid: 1 → 2 → 3 → 4 columns.
- Mobile: bottom nav replaces sidebar; center Add action.

## Elevation & Depth

- Prefer tonal layering (surface vs raised) over heavy shadows.
- Cards: soft offset shadow `0 4px 24px` at low opacity — never pure glow halos.
- Dark: subtle top hairline highlight on cards.
- Light: 1px border + soft shadow; avoid frosted glass wash on white.

## Shapes

- Default radius: 12px (`rounded-xl` / elegant).
- Search pill: full round.
- Badges: pill (`rounded-full`) or 8px for change chips.
- No colored side borders thicker than 1px on cards (nav active rail is the exception: 3px primary).

## Components

- **Asset card:** logo, ticker, sector badge, sparkline, price, 24h chip, Buy/Sell. Soft asset-color glow at ≤25% opacity.
- **Buttons:** primary = solid teal; Add Money chrome = outline/ghost in dark, solid or outline with clear contrast in light; Buy/Sell = muted semantic fills without loud borders.
- **Inputs:** raised fill, hairline border, primary focus ring.
- **Sidebar Invite:** solid `secondary` fill + white text (readable in both themes).
- **Icons:** stroke SVGs, 1.4–1.6 weight — no emoji decoration.

## Do's and Don'ts

**Do**

- Use semantic CSS variables (`--c-*`) for all theme colors.
- Keep light and dark parity for hierarchy and spacing.
- Use `fullLogoLight.png` on dark UI and `fullLogo.png` on light UI.
- Verify AA contrast after token changes.

**Don't**

- Don't use emoji as empty-state or feature icons.
- Don't ship neon cyan/violet glows or purple-on-white defaults.
- Don't force AA-upgrade modals when the wallet is already account-abstracted.
- Don't invent testimonials or unsupported claims on the landing page.
