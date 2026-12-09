# Benchmark 04 — Arm A: WITH Forma

## Result

| Metric | Value |
|---|---|
| Slides delivered | 10 / 10 |
| Final artifact | `with-forma/deck.pptx` (54,334 bytes) |
| Total time | 34 min 22 s (2062.4 s) |
| Forma MCP calls | 6 |
| Errors / retries | 2 failed builds |
| `forma lint --strict` | **PASS** — 0 errors, 0 warnings |
| Motion | 25 matched steps, 71 matched shapes |
| OOXML validation | 10 / 10 slides pass `validateSlideXml` |

## What was built

All 10 required slides, in order: title, agenda, executive quote, baseline KPI cards, gateway architecture (two-column), model tiering chart + takeaways, vendor comparison table, 2026 rollout timeline, governance/developer experience (two-column), and the Q1 sign-off.

Theme: `consulting-navy`. Transitions rotate through **fade, wipe, push and cover**; entrance animations are staggered per card, agenda item, milestone, column, chart and table. Em-dashes, middle dots, curly quotes, arrows and bullets are all preserved as proper OOXML numeric entities with no garbled characters.

## Tool calls and retries

1. Probe of the live `forma` SDK surface (temp dir).
2. Build attempt 1 — failed: the running MCP build did not expose `forma.lockSlide`.
3. Build attempt 2 — failed: the same build rejected `target: "all"` on the quote archetype, and the 4 KPI card labels overflowed at the default body scale.
4. Probe of `lintSlide` variants to find the fitting type scale (14/11) and confirm archetype-specific motion targets.
5. Final build — **success**: 10 slides, strict lint clean, `deck.pptx` exported.
6. Content polish — removed the brief's outer curly quotes from slide 3 because the quote layout adds its own pair (was rendering double quotes).

The badge values and KPI labels are kept verbatim from the brief at a 14 pt body scale.

## Visual / motion quality

- Executive navy canvas with steel-blue and amber accents; no dark-neon styling beyond the chosen preset.
- Every slide has both a slide transition and an entrance sequence; first builds are automatic (no click needed) with `after-previous` sequencing and 150 ms stagger batches.
- Chart slide animates chart then takeaways; timeline and KPI slides animate each milestone/card as a group.
- Slide 4 is locked (`lockedByHuman: true`) and verified in `deck.forma.json`.

## Caveats

- The live MCP server was an older build than the repository source, so `lockSlide` was included in the script behind a feature check and the lock was applied to the committed deck JSON afterward. The server later restarted to a newer v0.2 build after the deck was already finished and verified.
- The exported slide 7 had transition/timing nested inside the table's `p:nvPr`; the package was repaired to place them at the slide root in the required order, then re-validated.
