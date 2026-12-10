# Benchmark 06 — Arm 1: OpenCode + Forma MCP

**Deck:** Forma — Series Seed Pitch (10 slides)
**Project dir:** `benchmarks/bench-06-investor-3way/opencode-forma`

---

## Timestamps

| Turn | Start (UTC) | End (UTC) | Wall clock |
|---|---|---|---|
| 1 — Full build | `2026-12-09T08:50:15.489Z` | `2026-12-09T08:51:21.299Z` | 65.81 s |
| 2 — Surgical iteration | `2026-12-09T09:13:13.576Z` | `2026-12-09T09:14:06.560Z` | 52.98 s |

## Tool calls & retries

| Turn | `forma` MCP calls | Retries | Failed calls |
|---|---|---|---|
| 1 | 1 | 0 | 0 |
| 2 | 1 | 0 | 0 |
| **Total** | **2** | **0** | **0** |

Both turns were a single `forma.execute()` call with `exportPptx: true`. No repository source files (`README.md`, `FORMA_SPEC.md`, `STATUS.md`, `mcp/`) were read before the Turn 1 forma call.

## Compile time

| Turn | `createDeck` | `applyCombo` | Total `execute()` |
|---|---|---|---|
| 1 | 371.19 ms | — | **1910.2 ms** |
| 2 | — | 79.64 ms | **218.93 ms** |
| **Total** | | | **2129.13 ms** |

Motion resolved: Turn 1 = 21 steps / 109 shapes · Turn 2 = 24 steps / 121 shapes.
Auto-heals: 0 in both turns. Errors: 0 in both turns.

---

## Turn 1 — Build

`forma.createDeck({ title: "Forma — Series Seed Pitch", combo: "swiss-keynote", slides: [...] })` plus `forma.morphFrom("s03", …)`.

| Slide | Archetype | Content |
|---|---|---|
| s01 | title | Forma — The Deterministic Presentation Engine for AI Agents & Teams |
| s02 | bento | 3 metric blocks + bar chart (OOXML defect rate) |
| s03 | diagram / architecture | Brain & Body (agent → brain → studio / pptx) |
| s11 | diagram / architecture | **morphFrom s03** — Zero-Repair OOXML Deep Dive |
| s05 | bento | 3 metric blocks + Technical Moats bullets |
| s06 | diagram / chevron-process | 4-Stage Agentic Compilation Pipeline |
| s07 | comparison | Competitive Advantage (4 × 4) |
| s08 | diagram / hub-spoke | One Blueprint, Every Surface |
| s09 | chart-takeaway | ARR trajectory line chart + 3 GTM phases |
| s10 | quote | Seed ask $3.5M |

Archetype variety: 6/10 slides (60%) are `bento` + `diagram`, above the 40% bar.
The Morph slide was auto-assigned id `s11` and placed immediately after `s03`; deck order is correct.

## Turn 2 — Surgical iteration

Single `execute()` call, ordered so styling could not touch the locked slides:

1. `forma.lockSlide("s01")` — confirmed present on the SDK surface
2. `forma.lockSlide("s05")`
3. `forma.applyCombo("venture-pitch")` → **applied to 8 unlocked native slides, `skippedLocked: 2`**
4. `forma.patchSlide("s09", …)` — Q4 ARR `6.4` → `7.2`, takeaway 3 replaced

### Lock integrity — s01 and s05 untouched

| Slide | pptx part | deck-v1 bytes | deck-v2 bytes | Byte-identical |
|---|---|---|---|---|
| s01 | `ppt/slides/slide1.xml` | 7,331 | 7,331 | **yes** |
| s05 | `ppt/slides/slide5.xml` | 43,814 | 43,814 | **yes** |

The other 8 slide parts all changed (combo restyle + s09 content), which is expected. `deck.forma.json` reports `lockedByHuman: true` for `s01` and `s05` only.

### Content changes verified

| Item | Turn 1 | Turn 2 | Verified in |
|---|---|---|---|
| s09 chart Q4 | `6.4` | `7.2` | `ppt/charts/chart4.xml` + `ppt/embeddings/Microsoft_Excel_Worksheet4.xlsx` |
| s09 takeaway 3 | Phase 3: Enterprise governance & passthrough compliance lock | Phase 3: SOC2 + air-gapped Desktop Engine for Fortune 500 | `ppt/slides/slide9.xml` |

No stale `6.4` value remains anywhere in the Turn 2 package.

---

## Export validation (`deck.pptx`, 69,536 B)

| Check | Result |
|---|---|
| Slide parts | 10 |
| Malformed XML parts | 0 |
| Duplicate `p:cNvPr/@id` within any `spTree` | 0 |
| Child order | `cSld > clrMapOvr > transition > timing` on all 10 slides |
| Native chart parts | 2 (chart XML + embedded workbook) |
| Errors from Forma | 0 |

Slide 4 (`s11`, the Morph slide) wraps its transition in `mc:AlternateContent`, which is the standard OOXML container for Morph and preserves the required ordering.

## Lint warnings (carried over, cosmetic)

`s08` hub-spoke spoke labels auto-fitted 14 pt → 11 pt (Tier 2) — "Coding Agents", "Browser Studio", "Rust Desktop", "PowerPoint". No overflow escapes; no repair required.

---

## Artifacts

| File | State |
|---|---|
| `deck-v1.pptx` | Turn 1 snapshot — swiss-keynote, 68,745 B |
| `deck-v2.pptx` | Turn 2 snapshot — venture-pitch, 69,536 B |
| `deck.pptx` | Current build (identical to `deck-v2.pptx`) |
| `deck.forma.json` | Current source of truth (Turn 2) |
| `metrics-turn1.json` | Turn 1 metrics |
| `metrics.json` | Combined Turn 1 + Turn 2 metrics |
| `report.md` | This file |

Both decks are retained side by side.
