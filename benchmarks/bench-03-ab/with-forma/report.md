# Benchmark 03 — Arm A (WITH Forma) Report

**Deck:** Q4 Cloud Reliability & AI Platform Review (Nimbus Systems)
**Output:** `benchmarks/bench-03-ab/with-forma/deck.pptx` (47,078 bytes, 10 slides, 16:9)
**Theme:** `executive-light` preset (Carlito, off-white canvas, navy primary, amber accent)
**Window:** 2026-12-08T12:27:48.822Z → 2026-12-08T12:46:41.575Z (1,133 s ≈ 18 min 53 s)

## What happened

1. Read the brief and the Forma spec, recorded the start timestamp.
2. Inspected the published slot contracts for all 8 archetypes (`forma schema`).
3. Initialized the project with `forma init` and authored all 10 slides in a single `forma exec` script: title, agenda, section divider (title archetype), 4 KPI metric cards, two-column architecture split, comparison table, timeline, second divider, two-column pilot results, and closing slide. Each slide got a fade/wipe transition plus entrance steps (appear/fade, staggered where appropriate).
4. Locked Slide 4 through Forma's own Studio lock endpoint (`PUT /api/slide/s04`, `lockedByHuman: true`), since the CLI exposes no lock command.
5. Ran `forma lint --strict` → **0 errors, 0 warnings**.
6. Built with `forma build` → 10 validated slides, **23 motion steps matched, 68 shapes matched**, no warnings.
7. Spot-checked the OOXML inside `deck.pptx`: 10 slide parts, unique sequential `p:cNvPr` ids, `p:transition` before `p:timing` on every slide, timing present, no stray `p:bldLst`.

## Friction and errors (4 retries/errors)

- **2× atomic lint rollback (Slide 4).** The first two authoring scripts were rejected because the four KPI card labels overflowed their one-line card budget at 20pt/18pt (e.g. "P95 Gateway Latency", "Quarterly Cloud Spend", "Sev-1 Customer Outages", and the "Down from 3 in Q2" delta). Nothing was written to disk either time. Labels were shortened to "API Availability", "P95 Latency", "Q4 Cloud Spend", "Sev-1 Outages" and "Down from 3"; the third run passed.
- **2× local PowerShell quoting failures** while running ad-hoc JS verification one-liners. Not a Forma issue; retried by putting the JS in temp script files.

Everything else was first-try: init, all 10 slides' content and motion, lock, strict lint, and build.

## What Forma caught or prevented

- **KPI overflow before export.** The mathematical linter rejected the overflowing metric-card labels and reported exact per-slot character budgets (`maxChars`, `maxLines`, overflow line text) instead of letting clipped text ship. The whole transaction rolled back atomically, leaving the deck file untouched.
- **Lock integrity.** After locking Slide 4, a deliberate negative test (`forma.updateSlide("s04", ...)`) was refused host-side: `Slide "s04" is lockedByHuman and cannot be modified`. Locked content can no longer be mutated by subsequent agent scripts.
- **Motion target validation.** Every animation step referenced a real archetype target; the build matched all 23 steps to 68 shapes, and the OOXML checks confirmed transition/timing ordering and unique shape ids, which is what avoids PowerPoint repair dialogs and flicker.

## Notes on fidelity

- Slide 3 and 8 are section dividers mapped to the `title` archetype (title + quoted subtitle), since Forma v1 has no dedicated divider archetype.
- Slide 4 labels were shortened from the brief's wording to satisfy the card text budget; values and deltas are unchanged (delta "Down from 3 in Q2" became "Down from 3").
- Theme is the untouched `executive-light` preset; special characters (—, ·, “”, →) are preserved in the deck JSON and exported XML.
