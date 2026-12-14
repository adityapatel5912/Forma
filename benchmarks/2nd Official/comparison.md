# 2nd Official 3-Way Suite Benchmark — Linked SaaS Model (`v1.xlsx`) + Investor Deck (`v1.pptx`)

All three systems received the identical **Acme Cloud Series B** linked workbook + 6-slide investor deck brief:

- **Excel (`v1.xlsx`):** 3 worksheets (`Assumptions`, `ARR_Model`, `Executive_Summary`), live cross-sheet formulas (no hardcoded totals), 2 native charts (`Quarterly Ending ARR ($M)` column chart, `Unit Economics Trajectory ($M)` line chart), freeze panes, accounting borders, merged banners & KPI grid (`swiss-editorial-sheet`), `Inter` typography across `xl/styles.xml`, `dataBars`, and landscape fit-to-width print layout.
- **PowerPoint (`v1.pptx`):** 6 linked 16:9 editorial slides (`editorial-serif` pairing `IBM Plex Serif` + `IBM Plex Sans` + `IBM Plex Mono`, `split-hero` cover with `heroStats[]`, 12-column `canvas` with multi-layer `<p:grpSp>`/`<a:custGeom>` vector & `spotlightSeries` bar chart, `metric-cards` `hero-plus-two`, `swimlane` diagram with `flowSpec` & `groups`, `two-column` `stat-led` + `hairline`, and `comparison` `spotlight-column`) tying every metric and chart directly to the workbook.

## Observed Benchmark Comparison

> **Provenance note:** Gemini (`10 min`) and Manus 2.0 (`17 min`) baseline wall-clock runs are from the official 2nd Benchmark suite (`benchmarks/2nd Official/{gemini,manus}`). The `benchmarks/2nd Official/Forma/` v0.4 Phase 6 artifacts (`v1.xlsx`, `v1.pptx`, `book.forma.json`, `deck.forma.json`, `project.forma.json`) were generated clean-room via `executeFormaScript()` + `ExcelJsSheetAdapter` + `PureTsPptxAdapter` (`723 ms` end-to-end compile/export, `403.7 ms` QuickJS sandbox) using `FORMA_FONT_MODE=bundled-inter`. Live end-to-end OpenCode CLI (`v2.5.1`) agent turn timing against Forma v0.4 MCP awaits the user's benchmark prompt run (prior v0.3.7 OpenCode + Forma MCP turn completed in `1.5 min`).

| Metric | **Gemini** | **Manus 2.0** | **Forma v0.4 (Clean-Room Showcase)** |
| :--- | :--- | :--- | :--- |
| **Total Turn Time** | `10 min` | `17 min` | **`723 ms` compile/export** *(`403.7 ms` QuickJS; prior OpenCode v0.3.7 turn: `1.5 min`, v0.4 live CLI pending)* |
| **Excel Worksheets / Formulas** | `3` tabs · `68` `<f>` | `3` tabs · `73` `<f>` | **`3` tabs · `68` `<f>`** |
| **Excel Merges & Styles Font** | `4` merges | `6` merges | **`12` merges (`A1` banners + balanced KPIs) · `Inter` + `IBM Plex Mono` (`0` Calibri)** |
| **Excel Formula Errors / `###`** | `0` | `0` | **`0` errors · `0` truncations** |
| **Native Excel Charts** | `2` | `2` | **`2`** *(`auditOk: true`, `0` Excel COM repair dialogs)* |
| **PowerPoint Slides (`v1.pptx`)** | `6` | `6` | **`6` (`0` auto-fit downgrades, all `validateSlideXml` OK)** |
| **Native PowerPoint Charts** | `1` | `1` | **`1`** *(`ppt/charts/chart1.xml`, `spotlightSeries`, bound via `forma.links`)* |
| **Glued Connectors (`<a:stCxn>`)** | `0` | `0` | **`3` truly glued `<p:cxnSp>` (`73,152` EMU clearance)** |
| **Native Vectors (`<a:custGeom>`)** | `0` | `0` | **`18` `<a:custGeom>` paths incl. `1` multi-layer `<p:grpSp>` schematic (`0` PNGs)** |
| **Raster Images (`ppt/media/*`)** | `8` | `6` | **`0` PNGs (`0` spurious `ppt/media/forma_` entries)** |
| **Animations & Transitions** | `0 / 6` slides | `0 / 6` slides | **`6 / 6` timed & transitioned slides** |
| **Embedded Font Files (`ppt/fonts/*`)** | `0` | `2` | **`6` (`IBM Plex Sans`, `IBM Plex Serif`, `IBM Plex Mono`)** |
| **Workbook → Deck Link Provenance** | Static values | Static values | **`6` published links · `23` resolved consumers (`0` mismatches)** |
| **Export File Sizes** | `17,114 B` `.xlsx` · `149,706 B` `.pptx` | `21,398 B` `.xlsx` · `4,895,491 B` `.pptx` | **`16,991 B` `.xlsx` · `555,524 B` `.pptx`** |

## Observed v0.4 Verification Evidence (`benchmarks/2nd Official/Forma/`)

- **OOXML & Accessibility Audit (Clean-Room Showcase):**
  - `sheets`: `formulaCount: 68`, `formulaErrors: 0`, `charts: 2`, `merges: 12`, `stylesFonts: ["Inter", "IBM Plex Mono"]`, `auditOk: true`.
  - `slides`: `validatedSlides: 6`, `autoFitDowngrades: 0`, `slideXmlAllValid: true`, `fontFiles: 6`, `custGeomCount: 18`, `grpSpCount: 1`, `gluedConnectors: 3`, `pptMedia: ["ppt/media/"]`.
  - `links`: `publishedLinks: 6`, `resolvedConsumers: 23`, `mismatches: 0`.
- **Desktop Excel COM check (`Excel.Application`):** verified in final Gate 5 on `v1.xlsx` (`0` repair dialogs, merged banners & KPI grid intact).
