---
name: forma
description: Build, link, lock, sync, and export Sheets (.xlsx) + Slides (.pptx) in 1 turn via Forma MCP describe("suite") + execute().
---

# Forma v0.3.7 Suite Rules

1. **Discover Once:** Call `forma.describe({ domain: "suite" })` ONCE at the start of a linked Sheets+Slides task. Never read repo source files to guess APIs or cell coordinates.
2. **One Call Per Turn:** Run Turn 1 (`forma.project.setOutputs` -> `forma.sheets.createWorkbook` -> `forma.links.publish*` -> `forma.createDeck` -> `return forma.links.sync()`) and Turn 2 (`forma.project.setOutputs` -> `forma.sheets.lockRange` / `forma.lockSlide` -> `forma.sheets.patchCells` -> `forma.applyCombo` -> `return forma.links.sync()`) in a single `forma.execute({ formaScript, outputs })` call per turn.
3. **Never Guess A1 Coordinates:** Use `@` semantic refs (`@Assumptions.<key>`, `@this.<colKey>`, `@<Table>.<col>["<row>"]`, `@<Table>.(c1,c2)[header:*]`), `formula` (never `value`) on `kpi-banner` items, `source` (never `table`+`source`) on workbook `chart` blocks, and `{ op: "RATIO", numerator, denominator }` for margins.
4. **Pick Combos + Editorial Font Triad:** Choose a Sheets combo (`emerald-executive`, etc.) and Slides combo (`swiss-keynote`, `obsidian-architect`, etc.); `themeOverrides` supports `colors` (`background`, `surface`, `accent`, `accentText`, `textPrimary`, `textMuted`), `typeScalePt.{display,heading,kpi}`, and `fontFamily` / `fontFamilyDisplay` (`"Inter Tight"`) / `fontFamilyMono` (`"IBM Plex Mono"`).
5. **Visual Variety & Provenance:** Mix `bento` (supports `metric`, `chart` with `dataLink`, `bullets`, `callout`, `diagram`) and `diagram` slides with Lucide `icon` names; never post-process `.xlsx`/`.pptx` externally.
