---
target: Markets page
total_score: 23
max_score: 36
na_heuristics: 10
p0_count: 0
p1_count: 3
timestamp: 2026-07-23T06-14-23Z
slug: src-pages-marketspage-tsx
---
Method: dual-agent (A: 09b2f718-67fb-4814-a862-335f6306f8d1 · B: b8537ea5-ef54-4ba0-a5ea-030c044f0e55)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 3 | Refresh + Updated; individual cards show — without stale reason |
| 2 | Match System / Real World | 3 | Familiar Buy/Sell; token tickers (*x) less clear for equity-first users |
| 3 | User Control and Freedom | 2 | Global search persists across nav without clear reset |
| 4 | Consistency and Standards | 2 | Mobile Markets was Stocks-only vs sidebar Home = all |
| 5 | Error Prevention | 2 | Nested buttons on AssetCard (invalid HTML / ambiguous targets) |
| 6 | Recognition Rather Than Recall | 3 | Section headers + search placeholder help |
| 7 | Flexibility and Efficiency | 3 | Search + in-card trade; no sort beyond category |
| 8 | Aesthetic and Minimalist Design | 3 | Calm tokens; Home multi-section scroll is dense |
| 9 | Error Recovery | 2 | Empty state always blamed search |
| 10 | Help and Documentation | n/a | Operate browse surface |
| **Total** | | **23/36** | Needs work |

## Design Specificity Verdict

**LLM**: Moderately Stonks-specific (cross-venue sections, Quiet Terminal tokens, CryptoBoard) but still reads as a generic token dashboard (sparkline cards + gainer/loser strip).

**Deterministic scan**: 0 findings on MarketsPage, AssetCard, CryptoBoard. Browser overlay skipped (dev server not running).

## Overall Impression

Solid operate-mode browse with good brand tokens; biggest gaps were interaction hygiene (nested buttons), mobile IA (Markets ≠ full catalog), and empty-state recovery.

## What's Working

1. CryptoBoard density for few crypto assets
2. Home sectioned feed with counts
3. Live refresh + muted P&L styling

## Priority Issues

- **[P1] Nested buttons on AssetCard** — invalid nesting, ambiguous clicks. Fix: article + separate hit targets.
- **[P1] Mobile Markets → stocks only** — Fix: Markets opens full catalog (home).
- **[P1] Empty state always “search”** — Fix: distinguish search miss vs empty category + Clear search.
- **[P2] Stat strip scope unclear** — Fix: scope label above stats.
- **[P2] CryptoBoard “Stablecoins” label** — Fix: Other assets when mixed.

## Persona Red Flags

- Between-meetings trader: mobile Markets missed crypto/ETFs; token tickers slow recognition; no clear search clear.

## Minor Observations

- ▲/▼ chips slightly loud; StocksPage may drift if unused.

## Questions

1. Discovery vs execution — keep Buy/Sell on every card?
2. Is tokenized equity the hero, or equal peer with crypto/ETFs?
