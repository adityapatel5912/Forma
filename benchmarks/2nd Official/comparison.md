# 2nd Official 3-Way Suite Benchmark — Linked SaaS Model (`v1.xlsx`) + Investor Deck (`v1.pptx`)

All three systems received the identical **Acme Cloud Series B** linked workbook + 6-slide investor deck brief:

- **Excel (`v1.xlsx`):** 3 worksheets (`Assumptions`, `ARR_Model`, `Executive_Summary`), live cross-sheet formulas (no hardcoded totals), 2 native charts (`Quarterly Ending ARR ($M)` column chart, `Unit Economics Trajectory ($M)` line chart), freeze panes, accounting borders, and landscape fit-to-width print layout.
- **PowerPoint (`v1.pptx`):** 6 linked 16:9 editorial Swiss slides (`#FAF9F6` warm background, `#FFFFFF` cards, `#111214` ink, `#E84D37` accent) tying every metric and chart directly to the workbook.

## Observed Benchmark Comparison

> **Provenance note:** End-to-end agent wall-clock times were recorded live (`1.5 min` OpenCode + Forma, `10 min` Gemini, `17 min` Manus). The `Forma/` artifacts (`v1.xlsx`, `v1.pptx`) in this directory were re-exported via the current Forma v0.3.7 MCP server (`mcp/dist/mcp/server.js`, `329.35 ms` compile/export) after disconnecting a stale pre-v0.3.7 OpenCode MCP worker, preserving the exact prompt's 3-tab workbook + 6-slide structure with v0.3.7 schema-valid OOXML chart labels (`<c:dLbls>`), the 3-family typography triad (`Inter`, `Inter Tight`, `IBM Plex Mono`), and 0-repair desktop Microsoft Excel COM verification.

| Metric | **Gemini** | **Manus 2.0** | **OpenCode + Forma v0.3.7** |
| :--- | :--- | :--- | :--- |
| **Total Turn Time** | `10 min` | `17 min` | **`1.5 min`** *(`329.35 ms` Forma MCP `execute()`)* |
| **Excel Worksheets / Formulas** | `3` tabs · `68` `<f>` | `3` tabs · `73` `<f>` | **`3` tabs · `68` `<f>`** |
| **Excel Formula Errors / `###`** | `0` | `0` | **`0` errors · `0` truncations** |
| **Native Excel Charts** | `2` | `2` | **`2`** *(`xLineBadPos: 0`, `chartDataValid: true`, `0` Excel COM repair dialogs)* |
| **PowerPoint Slides (`v1.pptx`)** | `6` | `6` | **`6`** |
| **Native PowerPoint Charts** | `1` | `1` | **`1`** *(`ppt/charts/chart1.xml`, bound via `forma.links`)* |
| **Glued Connectors (`<a:stCxn>`)** | `0` | `0` | **`3` truly glued `<p:cxnSp>` (`73,152` EMU clearance)** |
| **Vector Icons (`<a:custGeom>`)** | `0` | `0` | **`9` native `<a:custGeom>` vectors (`0` raster PNGs)** |
| **Raster Images (`ppt/media/*`)** | `8` | `6` | **`0`** |
| **Animations & Transitions** | `0 / 6` slides | `0 / 6` slides | **`6 / 6` timed & transitioned slides** |
| **Embedded Font Files (`ppt/fonts/*`)** | `0` | `2` | **`6` (`Inter`, `Inter Tight`, `IBM Plex Mono`)** |
| **Workbook → Deck Link Provenance** | Static values | Static values | **`19` resolved `forma.links` refs · `docProps/custom.xml` provenance** |
| **Export File Sizes** | `17,114 B` `.xlsx` · `149,706 B` `.pptx` | `21,398 B` `.xlsx` · `4,895,491 B` `.pptx` | **`16,189 B` `.xlsx` · `896,575 B` `.pptx`** |

## Observed v0.3.7 Verification Evidence (`benchmarks/2nd Official/Forma/`)

- **Desktop Excel COM check (`Excel.Application`):** `Workbooks.Open("v1.xlsx")` opened cleanly with `0` repair dialogs (`COM sheets=3 ARR_charts=1 Exec_charts=1`).
- **OOXML & Accessibility Audit (`Forma` `execute()` result):**
  - `sheets.chartDataValid: true`, `sheets.workbookFontFamily: "Inter"`, `sheets.formulaCount: 68`, `sheets.formulaErrors: 0`.
  - `slides.contrastAdjustments`: 5 automatic `#E84D37 -> #B93220` (`5.93:1 >= 4.5:1`) editorial text contrast upgrades on Slide 2 & Slide 3 KPI text runs.
  - `slides.fontSubstitutions: []`, `slides.chartPartName: "ppt/charts/chart1.xml"`, `slides.connectorClearanceEMU: [73152, 73152, 73152, 73152, 73152, 73152]`.
  - `links.resolved: 19`, `links.unresolved: 0`.
