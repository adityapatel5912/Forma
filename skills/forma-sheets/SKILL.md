---
name: forma-sheets
description: Build, audit, restyle, and export formula-verified .xlsx workbooks in 1 turn via Forma MCP execute().
---

# Forma Sheets Rules

1. **One Turn, One `createWorkbook()` Call:** Author new models in a single `forma.sheets.createWorkbook({ title, combo, sheets })` call inside MCP `execute()`.
2. **Assumptions & Live Formulas Only:** Isolate drivers in an `assumptions` block (registers `Assump_<Key>` names) and use live Excel formulas (`=SUM(...)`, `=AVERAGE(...)`, `=IFERROR(...)`) for every total, margin, YoY, or growth cell—never hardcode computed totals.
3. **Pick a 4D Sheet Combo:** Select `emerald-executive`, `wall-street-model`, `swiss-clean`, `obsidian-ledger`, `boardroom-financial`, `ops-warroom`, `swiss-editorial-sheet`, or `ib-navy-model`; use `dataBars`, `showZerosAsDash`, and `spanCols` instead of manual cell styling.
4. **Publish Verified Links:** Expose executive KPIs via `forma.links.publishScalar` and chart ranges via `forma.links.publishSeries` instead of copying numbers manually.
5. **Never Guess Chart Coordinates:** Bind `chart` blocks to a `table` name; Forma places charts cleanly with 1-row/1-column gutters, `opentype.js` zero-`###` column widths, and print/freeze polish.
