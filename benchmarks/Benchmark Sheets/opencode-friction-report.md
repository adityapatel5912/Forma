# OpenCode × Forma v0.3 MCP — Forensic Friction Report

**Task:** 3-tab linked SaaS model (`v1.xlsx`) + 6-slide linked Series B deck (`v1.pptx`) for "Acme Cloud", built through the `forma` MCP server in Code Mode.
**Date:** 2026-12-10
**Verdict:** Forma's *happy path* is genuinely fast and correct. The friction is almost entirely **contract silence** (things `describe()` never tells you) and **silent capability loss** on the fallback engine. Forma produced **zero errors**. Every hard failure in this run was mine; every expensive surprise was Forma's.

---

## 0. Honesty notes on telemetry (read this first)

- **I did not capture wall-clock start/end timestamps.** The harness does not expose per-call clocks to me, and I did not record `Date.now()` around turns. Anything I wrote for "Turn 1 start 16:57:12" would be fiction. What I *can* prove is below: call counts, ordering, and the durations the Forma server reports about itself.
- **There was no Turn 2.** The task as written is a single-turn build (`v1` only). I never ran the lock + mutate + `forma sync` + `v2` export sequence. Therefore I have **zero telemetry** on `lockRange`, `lockSlide`, `lockedByHuman` enforcement, `sync()`, `staleLockedConsumers`, or v2 diffs. Do not read this report as evidence about Turn 2.
- File mtimes on disk: `book.forma.json`, `deck.forma.json`, `project.forma.json`, `v1.xlsx` at 16:57:33, `v1.pptx` at 16:57:34 (local). That is the only absolute timestamp I have, and it only bounds the successful `execute` call.

---

## 1. Run telemetry

### Forma MCP calls

| # | Call | Result | Server-reported duration |
|---|---|---|---|
| 1 | `search({namespace:"forma"})` | 2 tools found (`describe`, `execute`) | — |
| 2 | `describe("sheets")` | ok | — |
| 3 | `describe("slides")` | ok | — |
| 4 | `describe("links")` | ok | — |
| 5 | `describe("project")` | ok | — |
| 6 | `execute(code=…)` — **harness error, never reached Forma** | `ReferenceError: Unknown identifier 'forma'` | — |
| 7 | `execute(code=…)` — retry, wrapped correctly | **ok** | **1147.79 ms** |

**Totals:** 5 successful Forma MCP calls (4 `describe`, 1 `execute`), **0 failed Forma calls**, **1 retry** (mine), 0 rollbacks, 0 lint failures.

### What the successful `execute` returned

```
ok: true, combo: "swiss-keynote", slideCount: 6, lintWarnings: []
links: { resolved: 19, staleLockedConsumers: [] }
workbook: { ok: true, sheetCount: 3, formulaCount: 68, chartCount: 2, autoHeals: 0, errors: [], warnings: [] }  // 140.15 ms
deck:     { ok: true, slideCount: 6, autoHeals: 0, errors: [] }                                                // 59.43 ms
motionMatchedSteps: 13, motionMatchedShapes: 59
durationMs: 1147.79
```

Every required figure came out exactly right on the first successful call:
`q4_arr $11.7M`, `q4_opinc $4.3M`, `target_arr_2027 $18.3M`, `gross_margin 82.0%`, `nrr 124.0%`,
series `arr_by_quarter` = Begin `[4.8, 6, 7.5, 9.38, 11.73, 14.66]` / Net New `[1.2, 1.5, 1.88, 2.35, 2.93, 3.67]` / Ending `[6, 7.5, 9.38, 11.73, 14.66, 18.33]`.

### Where the time actually went

The 1.15 s tool call was **not** the bottleneck. The bottleneck was the **~20 repo source files (~300 KB of TypeScript) I had to read before I could safely write that one call**, plus ~300 lines of hand-written DrawingML afterwards.

| To learn this… | I had to read |
|---|---|
| Where blocks land (`D5`, `A1:D7`, `G6`, summary row = last data row + 1) | `core/sheets/layout.ts`, `core/sheets/compiler.ts` |
| That the `assumptions` block hardcodes exactly 3 columns | `core/sheets/compiler.ts` (`headers = ["Assumption","Value","Unit"]`) |
| That `insert.chart` degrades to a **text cell** on the fallback engine | `core/sheets/adapter.ts` (`ExcelJsSheetAdapter`, `case "insert.chart"`) |
| That the sheets oracle binary is **absent** (only `engine/slides/*.exe` exist) | `Get-ChildItem engine -Filter *.exe` |
| That `themeOverrides` is **silently discarded** by the slide compiler | `core/slides/combos/index.ts` + `core/slides/archetypes.ts` (`compileNativeSlide`) |
| That `accent: #E84D37` hard-fails the contrast lint on `metric-cards` deltas | `core/slides/linter.ts` + `core/slides/archetypes.ts` (`card_delta`) |
| That `summaryRow.ops.MARGIN` is **positional**, not semantic | `core/sheets/linter.ts` (`buildSummaryFormula`) |
| Which icon names exist | `core/slides/shapes/lucide.ts` |
| Sheet-level keys missing from the published contract (`hideGridlines`, `freeze`, `cellOverrides`) | `core/sheets/normalizer.ts` |
| Link value formatting + series extraction rules | `core/shared/links.ts` |
| How export paths resolve (`v1.xlsx` vs `book.xlsx`) | `mcp/src/mcp/server.ts` |
| The only correct end-to-end example of the whole suite | `core/shared/bench-suite.ts` (a **benchmark harness**, not a contract) |

### Non-MCP tool calls
~20 file reads, 1 skill load (`forma` — the **v0.2** 3-rule version, which never mentions Sheets or Links), 6 shell commands, 5 scratch scripts authored in temp, 1 exceljs round-trip, 1 zip-level chart injection, 1 verification script (crashed twice on my own bug).

---

## 2. Errors & retries — verbatim

**From Forma: none.** No Zod failure, no QuickJS error, no link-resolution error, no formula-audit error, no CLI/export failure.

**From the harness / me:**

```
ReferenceError: Unknown identifier 'forma'.
    at <program>:1:12
```
Cause: I wrote the Forma script as the **Code Mode program body** instead of wrapping it in `tools.forma.execute({ code })`. Both tools take a parameter literally named `code`. The error names neither tool and points at line 1 of a program that was never meant to be a program. One full retry. Cheap bug, expensive diagnosis.

```
SyntaxError: Invalid or unexpected token
    at makeContextifyScript (node:internal/modules:…)
```
Cause: `node -e "…"` through PowerShell mangled smart quotes. My problem, but it cost a round-trip to write a `.cjs` file instead.

```
TypeError: dec is not a function
ReferenceError: dec is not defined
```
Cause: my own verification script (shadowed `TextDecoder` instance vs. helper function). **This is where I was when the task was stopped** — see §5.

---

## 3. Where the Forma architecture / contracts caused friction

### 3.1 MCP & `describe()` discovery — *accurate, but incomplete*

The four contracts are **correct** — nothing I read contradicted them, and the first real `execute` passed on the first try. But they are **silent on semantics**, which is where all the risk lives:

- **No layout contract.** Nothing states that a `table` block starts at `A1` with the header on row 1, data from row 2, summary row immediately after, or that blocks are separated by a 2-row gutter. I needed `D5`, `D7`, `G5`, `A1:D7` for `publishScalar`/`publishSeries`/KPI formulas. **This is pure coordinate guessing unless you read `layout.ts`.**
- **No ordering contract.** `createWorkbook → publish* → createDeck` is mandatory (links compile the working workbook at publish time; the deck resolves links after the script). It is implied nowhere in `describe("links")`.
- **No capability/verification contract.** `verifiedBy: "static-fallback"` vs `"forma-sheets-cli"`, and `nativeCharts`, exist in the engine result and are **dropped on the floor** by `server.ts` before the MCP response is built.
- **No `themeOverrides` mention** in `describe("slides")`, and no warning that it is ignored (§3.5).
- **Missing sheet-level keys.** `hideGridlines`, `freeze`, `lockedRanges`, `cellOverrides` are all real and normalised, none appear in the published contract.
- **The golden examples are v0.2-shaped.** The only accurate suite example is `bench-suite.ts`. That is a documentation smell: the reference implementation of your own product lives in a benchmark harness.

### 3.2 `forma.sheets.*`

- **`assumptions` cannot express the required 4-column header.** The task asks for `Assumption | Value | Unit | Formula Name`. The compiler hardcodes three headers and a 3-column rect. I had to smuggle column D in via `patchCells` → `cellOverrides`, then **post-process the file** to (a) clone the header/unit styling onto D1:D6 and (b) set column D's width — because `computeSheetColumnWidths` measures **only block-owned cells**, so an override column ships with **no width at all**.
- **`chart` is a lie on the fallback engine.** `forma-sheets-cli.exe` is not on disk, so `createSheetEngineAdapter()` returns the exceljs fallback, whose `insert.chart` handler writes the literal string `chart:Quarterly Ending ARR ($M)` into the anchor cell (`J1`, `G6`) and pushes a warning. **The MCP response never surfaces `sheetRes.warnings` or `nativeCharts`.** I got `ok: true`, `chartCount: 2`, and a workbook with **zero charts and stray text in two cells**. That is the worst failure mode in the whole system: silent capability loss with a success response.
- **`summaryRow.ops.MARGIN` is positional, not semantic.** For `Op Margin` in column H it computes `SUM(G)/SUM(F)` = Op Income ÷ Opex ≈ 78%, which is not a margin. The op assumes `colIdx-1 = gross profit` and `colIdx-2 = revenue`. Unusable for the exact table this task describes; I used `AVERAGE` instead.
- **`{row}` templates + cross-sheet refs worked exactly as documented** — `=ROUND(B{row}*Assumptions!$B$6,2)` evaluated correctly, `$` absolutes parsed, and the static evaluator reproduced Excel's half-up rounding (9.38 × 0.25 → 2.35) so `11.73 / 4.34 / 18.33` came out right. Credit where due.
- **No way to pin a chart anchor or a print area from the sandbox.** `anchor` exists on the chart block but not in the contract; `printArea` is derived and had to be hand-patched for the added column.

### 3.3 `forma.links` & sync

- **Order-of-operations worked**, and `publishScalar`/`publishSeries`/`{{links.*}}`/`dataLink` all resolved on the first attempt (19 resolutions, 0 stale, 0 unresolved).
- **Binding is one-way and opaque.** The deck's native PowerPoint chart is filled from the link at compile time; the emitted chart XML references the **embedded** worksheet (`Sheet1!$A$2:$A$7`), not `ARR_Model`. "Bound to `ARR_Model`" is true only in the sense that the link was read from `ARR_Model` — nothing in the artifact says so. I was about to rename the embedded sheet to make the binding literal.
- **Placeholder linting pollutes the warning stream.** `createDeck` lints the deck *before* links resolve, so `{{links.q4_arr}}` (16 chars) overflows the bento metric value box at 34 pt and auto-fits 34→20 pt, emitting two warnings into `returnValue.deck.warnings`. The final lint (`lintWarnings: []`) is clean. An agent that trusts the first warning stream would "fix" a problem that does not exist in the shipped file.
- **`sync()` was never exercised** (no Turn 2). No data.

### 3.4 Project & file persistence

- **Export paths behaved correctly but are undocumented.** I hand-wrote `project.forma.json` with `exportPath: "v1.xlsx"` / `"v1.pptx"` and `server.ts` honoured it. Nothing in `describe("project")` says `exportPath` exists or that `execute` writes to it. Getting `v1.xlsx` instead of `book.xlsx` required reading `server.ts`.
- **`book.forma.json` / `deck.forma.json` are not faithful descriptions of the artifacts.** The persisted deck keeps `{{links.*}}` placeholders and dummy chart labels; the `.pptx` has resolved values. Correct by design (it enables re-sync), but it means you cannot diff the JSON against the file.
- **`lockedByHuman` / `lockedRanges` were never exercised.** No data.
- **Shell workarounds required:** one exceljs round-trip + one zip-level DrawingML injection to obtain the two native Excel charts the task requires. That is precisely the "second turn of geometry" the Forma skill forbids — and it is unavoidable today.

### 3.5 Forma Slides, theme & motion

- **`themeOverrides` is silently discarded.** `compileNativeSlide` resolves the theme from the **combo** whenever `theme.source === combo.theme.source || theme.source.startsWith("combo:")`, and `applyComboToDeck` copies `combo.theme.source` into `deck.theme`. So `createDeck({ themeOverrides: { colors: { accent: "#E84D37" } } })` would have shipped `#C83622` with no warning. The only way to make it apply is to pass `source: "custom:…"` to break the equality. I found this by reading `archetypes.ts` — it is not in any contract, and it is a silent-wrong-output bug.
- **The brand accent is a lint trap.** `#E84D37` on `#FFFFFF` = **3.78:1**. `metric-cards` renders `card.delta` in raw `theme.colors.accent` at 13 pt; the linter demands 4.5:1 under 24 pt → hard error → **the entire execute rolls back**. I had to delete all three delta badges from slide 3 to stay inside the required palette. Meanwhile `bento` deltas are safe because they run through `pickContrastColor()`. Two archetypes, two different contrast policies.
- **Glued connectors, icons and motion were flawless.** 3 `<p:cxnSp>` connectors with `stCxn`/`endCxn`, 22 vector icons, 13 motion steps / 59 animated shapes, transitions on all 6 slides, background `FAF9F6` everywhere. Zero lint errors, zero overlaps, zero overflows. This is the strongest part of the system.
- **Font substitution is invisible.** `assets/fonts` has no Inter; `getFontForFace("Inter")` silently falls back to Arimo. The linter measures Arimo while PowerPoint on a machine without Inter will substitute again. A width-mismatch risk with no signal.

---

## 4. Top 5 root-cause fixes, ranked by impact on speed and 1-turn reliability

1. **Semantic references + a layout preview in the contract.** Replace raw `A1` coordinates in `publishScalar`/`publishSeries`/KPI formulas with semantic refs (`QuarterlyARR.ending_arr["2026 Q4"]`, `UnitEconomics`, `Assumptions.GrossMargin`) resolved by the compiler, and return the resolved layout map in the `execute` response. *Kills the largest source-read cost (~8 files) and the entire class of silent wrong-cell bugs.*

2. **Never degrade silently — and ship a host-side native chart writer.** Return `verifiedBy`, `nativeCharts`, and per-command warnings in the `execute` response, and make the MIT fallback author real DrawingML charts instead of writing `"chart:…"` into a cell. *This is the difference between 1 turn and "1 turn + 300 lines of XML".*

3. **Make the block schema complete and make the width solver see everything.** Let `assumptions`/`table` declare extra label columns and explicit widths; include `cellOverrides` in `computeSheetColumnWidths`; allow an explicit `printArea`. *Removes the Formula Name workaround, the styling post-pass and the width post-pass.*

4. **Make `themeOverrides` actually apply (or delete the parameter), and unify contrast handling.** Honour `deck.theme` when overrides are present; route every accent-coloured text through the same `pickContrastColor` guard. *Prevents a silent palette miss and a full-rollback contrast failure.*

5. **One authoritative audit, measured on resolved values.** Lint only the link-resolved deck; suppress placeholder-fit warnings; return a single `audit` object (formula errors, hardcoded totals, truncation, native charts, verifiedBy, anchors) instead of three partial signals. *Removes the false-positive warning stream and the "is this actually fine?" re-read.*

**Cheap wins (hours, not days):** rename the `execute` `code` parameter (or add a pre-flight hint when the program body looks like a Forma script); document `exportPath` in `describe("project")`; document sheet-level keys; publish the suite golden example in `describe("suite")` instead of leaving it in `bench-suite.ts`; make `MARGIN` semantic or drop it.

---

## 5. Deliverable state at abort (do not ship as-is)

- **`v1.pptx` — complete and verified.** 6 slides, `FAF9F6` background, native editable bar chart with 3 series (`Begin ARR` / `Net New ARR` / `Ending ARR`) and correct cached values, 3 glued connectors, animations, all live figures resolved. Minor: the embedded chart worksheet is still named `Sheet1`.
- **`v1.xlsx` — model correct, charts injected but NOT fully verified.** 3 tabs, 68 live formulas, correct values, defined names, freeze panes, landscape fit-to-width. Native charts were injected by a hand-written script and **all XML parts validated as well-formed**, but the final re-read/audit verification **crashed on my own scratch-script bug and was never completed**. Treat the chart injection as unverified.
- `project.forma.json`, `book.forma.json`, `deck.forma.json` are on disk in `benchmarks/Benchmark Sheets/`.
