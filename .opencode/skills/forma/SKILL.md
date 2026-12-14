---
name: forma
description: Build, link, lock, sync, and export Sheets (.xlsx) + Slides (.pptx) in 1 turn via Forma MCP describe("suite") + execute().
---

# Forma v0.4 Suite Rules

1. **Discover Once:** Call `forma.describe({ domain: "suite" })` ONCE at the start of a linked Sheets+Slides task. Never read repo source files to guess APIs or cell coordinates.
2. **One Call Per Turn:** Run Turn 1 (`forma.project.setOutputs` -> `forma.sheets.createWorkbook` -> `forma.links.publish*` -> `forma.createDeck` -> `return forma.links.sync()`) and Turn 2 (`forma.project.setOutputs` -> `forma.sheets.lockRange` / `forma.lockSlide` -> `forma.sheets.patchCells` -> `forma.applyCombo` -> `return forma.links.sync()`) in a single `forma.execute({ formaScript, outputs })` call per turn.
3. **Never Guess A1 Coordinates:** Use `@` semantic refs (`@Assumptions.<key>`, `@this.<colKey>`, `@<Table>.<col>["<row>"]`, `@<Table>.(c1,c2)[header:*]`), `formula` (never `value`) on `kpi-banner` items, `source` (never `table`+`source`) on workbook `chart` blocks, and `{ op: "RATIO", numerator, denominator }` for margins.
4. **v0.4 Combos & Typography:** Use `swiss-editorial-sheet` / `ib-navy-model` / `emerald-executive` for Sheets (`Inter` unified across `xl/styles.xml`, full-width merged banners, balanced KPI tiles, `dataBars`) and `editorial-serif` (`IBM Plex Serif` display + `IBM Plex Sans` body + `IBM Plex Mono` eyebrows) or `swiss-keynote` (`autoDarkPacing`, `themeOverrides`).
5. **Bespoke Craft, Multi-Layer Vectors & Diagrams:** Mix `title` (`split-hero` / `editorial-ledger`), 12-col `canvas` (`kind: "vector"` multi-layer `<a:custGeom>` with `layers[]` & `viewBoxW`/`viewBoxH`, `chart` with `spotlightSeries`, `stat-row`, `metric`, `diagram`), `metric-cards` (`hero-plus-two`), `two-column` (`stat-led` / `before-after`), `comparison` (`spotlight-column`), and `diagram` (`flowSpec`, `groups`, `numbered-pillars`, `swimlane`, `flywheel`), plus `subheadline`, `sourceFootnote`, and `cardStyle: "hairline"`. Never post-process `.xlsx`/`.pptx` externally.
