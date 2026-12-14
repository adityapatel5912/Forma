# 2nd Official 3-Way Suite Benchmark — Linked SaaS Model (`v1.xlsx`) + Investor Deck (`v1.pptx`)

All three systems received the identical **Acme Cloud Series B** linked workbook + 6-slide investor deck brief:

- **Excel (`v1.xlsx`):** 3 worksheets (`Assumptions`, `ARR_Model`, `Executive_Summary`), `68` live cross-sheet formulas (zero hardcoded totals), `2` native OOXML charts (`Quarterly Ending ARR ($M)` column chart, `Unit Economics Trajectory ($M)` line chart), freeze panes, accounting borders, merged banners & balanced KPI grid (`swiss-editorial-sheet`), unified `Inter` + `IBM Plex Mono` typography across `xl/styles.xml`, `dataBars`, zero-dash accounting formats, and landscape fit-to-width print layout.
- **PowerPoint (`v1.pptx`):** 6 linked 16:9 editorial slides (`editorial-serif` pairing `IBM Plex Serif` + `IBM Plex Sans` + `IBM Plex Mono`, `split-hero` cover with `heroStats[]`, 12-column `canvas` with multi-layer `<p:grpSp>`/`<a:custGeom>` pipeline schematic & `spotlightSeries` bar chart, `metric-cards` `hero-plus-two`, `swimlane` diagram with `flowSpec` + `groups` + `rot90` `V → H → V` glued connectors, `two-column` `stat-led` + `hairline`, and `comparison` `spotlight-column`) tying every metric and chart directly to the workbook.

---

## Observed 3-Way Benchmark Comparison

<p align="center">
  <img src="../../assets/benchmarks/bench07-comparison.png" alt="2nd Official 3-Way Speed & Engineering Scorecard" width="100%" />
</p>

<p align="center">
  <img src="../../assets/showcase/bench07-slides-compare.png" alt="2nd Official Side-by-Side PowerPoint Slides Comparison" width="100%" />
</p>

<p align="center">
  <img src="../../assets/showcase/bench07-sheets-compare.png" alt="2nd Official Side-by-Side Excel Sheets Comparison" width="100%" />
</p>

> **Provenance note:** Gemini (`10 min`) and Manus 2.0 (`17 min`) baseline wall-clock runs are from the official 2nd Benchmark suite (`benchmarks/2nd Official/{gemini,manus}`). **Forma v0.4** completed the combined linked workbook + 6-slide investor deck workflow in **~2 minutes** end-to-end (with deterministic `executeFormaScript()` + `ExcelJsSheetAdapter` + `PureTsPptxAdapter` compilation & OOXML export in **`723 ms`**, QuickJS sandbox in **`403.7 ms`**) using `FORMA_FONT_MODE=bundled-inter`, and was verified cleanly in Desktop Excel COM (`0` repairs) and Desktop PowerPoint COM (`6/6` visual slide renders).

| Metric | **Gemini** | **Manus 2.0** | **Forma v0.4 (Suite + Craft Overhaul)** |
| :--- | :--- | :--- | :--- |
| **Total Turn Time (Sheets + Slides Combined)** | `10 min` | `17 min` | **`~2 min` end-to-end** *(`723 ms` compile/export · `403.7 ms` QuickJS sandbox)* |
| **Excel Worksheets / Formulas (`v1.xlsx`)** | `3` tabs · `68` `<f>` | `3` tabs · `73` `<f>` | **`3` tabs · `68` `<f>`** |
| **Excel Merges & Styles Font** | `4` merges | `6` merges | **`12` merges (`A1` banners + balanced KPIs) · `Inter` + `IBM Plex Mono` (`0` Calibri)** |
| **Excel Formula Errors / `###` Truncations** | `0` | `0` | **`0` errors · `0` truncations** |
| **Native Excel Charts** | `2` | `2` | **`2`** *(`auditOk: true`, `0` Excel COM repair dialogs)* |
| **PowerPoint Slides (`v1.pptx`)** | `6` | `6` | **`6` (`0` auto-fit downgrades, all `validateSlideXml` OK)** |
| **Native PowerPoint Charts** | `1` | `1` | **`1`** *(`ppt/charts/chart1.xml`, `spotlightSeries`, bound via `forma.links`)* |
| **Glued Connectors (`<a:stCxn>`)** | `0` | `0` | **`3` truly glued `<p:cxnSp>` (`73,152` EMU clearance, `V → H → V` cross-lane)** |
| **Native Vectors (`<a:custGeom>`)** | `0` | `0` | **`18` `<a:custGeom>` paths incl. `1` multi-layer `<p:grpSp>` schematic (`0` PNGs)** |
| **Raster Images (`ppt/media/*`)** | `8` | `6` | **`0` PNGs (`0` spurious `ppt/media/forma_` entries)** |
| **Animations & Transitions** | `0 / 6` slides | `0 / 6` slides | **`6 / 6` timed & transitioned slides (`!!forma_*` Morph keys)** |
| **Embedded Font Files (`ppt/fonts/*`)** | `0` | `2` | **`6` (`IBM Plex Sans`, `IBM Plex Serif`, `IBM Plex Mono`)** |
| **Workbook → Deck Link Provenance** | Static values | Static values | **`6` published links · `23` resolved consumers (`0` mismatches)** |
| **Export File Sizes** | `17,114 B` `.xlsx` · `149,706 B` `.pptx` | `21,398 B` `.xlsx` · `4,895,491 B` `.pptx` | **`16,991 B` `.xlsx` · `555,524 B` `.pptx`** |

---

## Visual Showcase — Rendered Excel Sheets & PowerPoint Slides

All 3 Excel tabs (`Excel.Application` COM) and 6 PowerPoint slides (`PowerPoint.Application` COM) from `benchmarks/2nd Official/Forma/v1.{xlsx,pptx}` rendered with zero clipping, zero overlaps, and zero repair dialogs:

### Excel Workbook (`Forma/v1.xlsx`)

| Tab 1: `Assumptions` | Tab 2: `ARR_Model` | Tab 3: `Executive_Summary` |
| :---: | :---: | :---: |
| ![Assumptions](Forma/renders/sheet-1-Assumptions.png) | ![ARR_Model](Forma/renders/sheet-2-ARR_Model.png) | ![Executive_Summary](Forma/renders/sheet-3-Executive_Summary.png) |
| Monospace `IBM Plex Mono` `Formula Name` col (`×1.22` buffer), merged `A1:D1` banner, blue driver inputs | `68` live `<f>` formulas, accounting borders, native `Quarterly Ending ARR ($M)` column chart | `12` total workbook merges, balanced 3-tile KPI grid (`A:E`), `dataBars` on `Delta` & `Growth %`, trajectory chart |

### PowerPoint Investor Deck (`Forma/v1.pptx`)

| Slide 1: Split Hero Cover (`title` · `split-hero`) | Slide 2: 12-Col `canvas` + Vector Pipeline + Spotlight Chart |
| :---: | :---: |
| ![Slide 1](Forma/renders/slide-1.png) | ![Slide 2](Forma/renders/slide-2.png) |
| `IBM Plex Serif` display title, vertical accent rule, 3 live `heroStats[]` | `68`-formula live `<c:chartSpace>` (`spotlightSeries`) + labeled 4-stage `<p:grpSp>` vector schematic |

| Slide 3: `metric-cards` (`hero-plus-two`) | Slide 4: Dark `swimlane` (`flowSpec` + `V → H → V` Connectors) |
| :---: | :---: |
| ![Slide 3](Forma/renders/slide-3.png) | ![Slide 4](Forma/renders/slide-4.png) |
| `autoDarkPacing` contrast polarity + hairline metric strip | `Financial Oracle` → `Executive Narrative` lanes with `rot90` `V → H → V` glued connector & `0.72"` arrow gaps |

| Slide 5: `two-column` (`stat-led` + `hairline`) | Slide 6: `comparison` (`spotlight-column`) |
| :---: | :---: |
| ![Slide 5](Forma/renders/slide-5.png) | ![Slide 6](Forma/renders/slide-6.png) |
| Large editorial `stat-led` callouts eliminating text walls | Aligned KPI sidebar + isolated `#C83622` spotlight column (`2027 Q2 Run-Rate`) & slate `#1E293B` headers |

---

## Architecture & Engineering Highlights (Forma v0.4)

1. **Pure-TS Suite Core & Synchronous QuickJS Sandbox (`mcp/src/core/`, `mcp/src/sandbox/executor.ts`):**
   - Zero React/Vite/DOM imports in `core/`, zero `cargo build` or headless Chrome/LibreOffice dependencies, and strict erasable TypeScript (`module.stripTypeScriptTypes()` clean).
   - `project.forma.json` + `forma.links` SHA-256 registry publishes `6` live scalars/series from `v1.xlsx` and resolves `23` consumers across `v1.pptx` (including native `<c:chartSpace>` XML `<c:v>` caches) with `0` mismatches.
2. **Forma Sheets v0.4 Craft Engine (`mcp/src/core/sheets/`):**
   - Native `range.merge` (`<mergeCells>` emitted strictly before `<printOptions>`/`<drawing>` via `findTopLevelWorksheetChild`), balanced multi-column KPI grids (`layout.ts`), unified `Inter` + `IBM Plex Mono` fonts in `xl/styles.xml` (`0` Calibri), `dataBar` conditional formatting, zero-dash accounting formats, and `×1.22` monospace column-width buffering in `linter.ts`.
3. **Forma Slides v0.4 Editorial Typography, 12×6 `canvas` & Keynote Morph (`mcp/src/core/slides/`):**
   - Bundled SIL OFL 1.1 `IBM Plex Serif`, `IBM Plex Sans`, and `IBM Plex Mono` (`6` `.fntdata` files embedded cleanly via `<p:embeddedFontLst>`, `0` Calibri/Arial).
   - Multi-variant archetypes (`split-hero`, `hero-plus-two`, `stat-led`, `spotlight-column`, `canvas` 12×6 grid with deterministic overlap rejection, `hairline` rules, and `autoDarkPacing`) plus `!!forma_*` auto-Morph continuity with static chrome excluded.
4. **Phase 6 Multi-Layer Native Vector Engine & Fast Diagrams (`shapes/svg.ts`, `shapes/diagrams.ts`, `ooxml-motion.ts`):**
   - Supports non-square `viewBoxW`/`viewBoxH`, all 6 SVG primitives (`path`, `rect`, `circle`, `line`, `polygon`, `polyline`) plus `"text"` layers with WCAG contrast verification (`>= 4.5:1` text, `>= 3.0:1` graphics), grouped `<p:grpSp>`/`<a:custGeom>` output injected before `_txt_N` labels for clean z-ordering, `parseFlowSpec` shorthand, `groups` container zones, and `rot="5400000"` `V → H → V` glued `<p:cxnSp>` connectors.

---

## Observed Verification Evidence (All 5 Gates Passed)

- **Gate 1 (`tsc --noEmit`):** Exit `0`.
- **Gate 2 (`pnpm build && pnpm vitest run --no-file-parallelism`):** Vite built in `812ms`; `Test Files 21 passed (21)`, `Tests 80 passed (80)` (`65.03s`).
- **Gate 3 (`node benchmarks/lock-slides-regression.mjs --verify`):** `[verify] OK - 80/80 tests, all 17 artifact hashes match the locked v0.2 baseline.` (Exit `0`).
- **Gate 4 (`node mcp/dist/cli/index.js bench --suite benchmarks/bench-07-suite-model-sync --no-write --json`):** `passed: true`, `totalWallClockMs: 769.77`, `68` formulas, `0` errors/truncations/mismatches/locked byte diffs (Exit `0`).
- **Gate 5 (Desktop Excel & PowerPoint COM Audit):**
  - `Excel.Application` COM opened `v1.xlsx` with `0` repair dialogs and `0` `#REF!/###` errors (`Assumptions` `DWidth: 27.29`, `A1Merged: true` on all 3 tabs, native charts intact).
  - `PowerPoint.Application` COM exported all 6 slides (`v1.pptx`, `555,524 B`, `6/6` validated) cleanly.
