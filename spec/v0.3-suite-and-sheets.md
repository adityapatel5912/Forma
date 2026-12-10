# Forma v0.3 — Suite Architecture & Forma Sheets Specification

## 0. Mandate: Differentiate `Forma` (Suite) vs. `Forma Slides` (App 1) vs. `Forma Sheets` (App 2)

Until v0.2, this repository treated **Forma** and **Forma Slides** as the same entity. Before implementing a single line of Forma Sheets, the codebase, binaries, MCP server, CLI, skills, and Studio UI MUST be cleanly separated into a **Suite + App** hierarchy—with **zero regressions** on the existing Forma Slides v0.2 pipeline (`vitest` suite + Benchmark 06 golden artifacts must remain 100% green).

### Product Identity & Domain Boundaries

| Entity | Role | Accent Token | Canonical File | Native Engine Binaries |
| :--- | :--- | :--- | :--- | :--- |
| **Forma (Suite)** | Shared core, unified MCP gateway, unified `forma` CLI, `forma.links` data bus, `Forma Hub` shell, shared design tokens | Warm Alabaster `#FAF9F6` / Ink `#111214` / Gold Lock `#C9A961` | `project.forma.json` | Orchestrates app engines via local warm daemon |
| **Forma Slides** | Presentation compiler, glued diagrams, Morph choreography, Studio & desktop viewer (currently v0.2) | Coral-Red `#E84D37` | `deck.forma.json` → `.pptx` | `engine/slides/forma-slides.exe` + `forma-slides-cli.exe` |
| **Forma Sheets** | Formula-verified spreadsheet compiler, financial/data models, Excel charts, Studio & desktop app (new in v0.3) | Emerald `#16A34A` | `book.forma.json` → `.xlsx` | `engine/sheets/forma-sheets.exe` + `forma-sheets-cli.exe` |
| **Forma Docs** *(Reserved v0.4)* | Pagination-linted documents synced to `project.forma.json` | Cobalt `#2563EB` | `doc.forma.json` → `.docx`/`.pdf` | `engine/docs/` *(reserved only; do NOT build in v0.3)* |

### Non-Negotiable Engineering Guardrails

1. **8 GB RAM Rule (Zero Local Rust Builds):** NEVER run `cargo build`, `cargo check`, or local Rust compilation. All Rust binaries (`forma-slides*.exe` and `forma-sheets*.exe`) MUST be compiled in the cloud via GitHub Actions (`windows-latest`) and downloaded into `engine/<app>/`.
2. **MIT License Purity:** NEVER install `hyperformula` (GPLv3/commercial) or any GPL/AGPL dependency. Use `forma-sheets-cli.exe` (forked from MIT/Apache-2.0 GridCraft) as the primary formula oracle, paired with an MIT-licensed pure-TS fallback writer (`exceljs` or `fflate` OOXML) + static formula AST auditor when the native binary is absent (e.g., macOS/Linux CI without binary).
3. **Zero Slides Regression & Backward Compatibility:**
   - Every existing standalone command (`forma build deck.forma.json`, `forma restyle`, `forma serve -d <deck-dir>`) MUST keep working without breaking existing scripts or benchmarks.
   - Capture a locked v0.2 Slides regression snapshot before refactoring folder paths.
4. **Pure Core & Erasable TypeScript:** Everything inside `mcp/src/core/` MUST have zero React/Vite/DOM imports and strictly use erasable TypeScript (no `enum`, `namespace`, or constructor parameter properties) compatible with Node `>= 22.18` / `24 LTS` `module.stripTypeScriptTypes`.
5. **Host-Side Lock Integrity:** Enforce `lockedByHuman` (both slide locks and sheet/range locks) and `mode: "passthrough"` protection strictly on the **host side** of the QuickJS bridge (32 MB cap, synchronous mutations only, atomic rollback).

---

## 1. Target Repository Structure (Suite Refactor)

Refactor the current single-app layout cleanly into suite-aware domains without duplicating shared utilities:

```text
Forma/
├── AGENTS.md
├── LICENSE
├── NOTICE                           # Must include ArtCraft DeckCraft + GridCraft notices & asset attributions
├── STATUS.md
├── .github/workflows/
│   ├── ci.yml                       # TypeScript build + vitest + Slides & Sheets regression tests
│   ├── build-slides-engine.yml      # Cloud Rust build -> forma-slides.exe & forma-slides-cli.exe
│   └── build-sheets-engine.yml      # Cloud Rust build -> forma-sheets.exe & forma-sheets-cli.exe
├── assets/
│   └── brand/                       # User-supplied official brand assets (auto-consumed by CI & UI)
│       ├── forma/                   # logo.png, banner.png (Suite)
│       ├── slides/                  # icon.png, banner.png (Forma Slides — Coral)
│       └── sheets/                  # icon.png, banner.png (Forma Sheets — Emerald) [DROP-IN SLOT]
├── spec/
│   ├── forma-tokens.json            # Extended with per-app accents (slides=#E84D37, sheets=#16A34A, docs=#2563EB)
│   ├── v0.2-slides.md
│   └── v0.3-suite-and-sheets.md     # This spec
├── engine/
│   ├── slides/                      # Pre-built forma-slides.exe + forma-slides-cli.exe (rebranded DeckCraft)
│   ├── slides-src/                  # Optional forked DeckCraft source / patches (cloud-built only)
│   ├── sheets/                      # Pre-built forma-sheets.exe + forma-sheets-cli.exe (rebranded GridCraft)
│   └── sheets-patch/                # Surgical brand/theme/icon patch applied to forked GridCraft in CI
├── skills/
│   ├── forma-slides/SKILL.md        # <= 350 tokens (Slides-only taste & 1-turn rules)
│   ├── forma-sheets/SKILL.md        # <= 350 tokens (Sheets-only modeling & 1-turn rules)
│   └── forma-suite/SKILL.md         # <= 250 tokens (Cross-app Sheets -> Links -> Slides rules)
├── apps/
│   └── browser/                     # Unified Forma Browser Studio (Hub + Slides Studio + Sheets Studio + Links Drawer)
├── benchmarks/
│   ├── bench-06-investor-3way/      # Preserved Slides benchmark
│   └── bench-07-suite-model-sync/   # New Sheets + Live Slide Sync benchmark
└── mcp/
    └── src/
        ├── core/
        │   ├── shared/              # Suite spine: project.forma.json, forma.links, QuickJS host, opentype font cache, tokens
        │   ├── slides/              # Existing v0.2 Slides compiler, combos, shapes, motion, splicer (moved cleanly)
        │   └── sheets/              # NEW Forma Sheets compiler
        │       ├── schema.ts        # Zod schema for book.forma.json (passthrough/native tabs, assumptions, tables, charts, locks)
        │       ├── combos.ts        # 6 4D Sheet Combo Presets + styling grammar
        │       ├── normalizer.ts    # Forgiving alias fixer + auto-heal layout solver
        │       ├── linter.ts        # Zero-formula-error oracle, anti-hardcoded-total audit, opentype ### auto-width, chart collision check
        │       ├── compiler.ts      # Compiles book.forma.json -> single batch JSONL script for forma-sheets-cli.exe
        │       ├── adapter.ts       # SheetEngineAdapter (GridCraft CLI primary + MIT TS fallback)
        │       ├── splicer.ts       # Passthrough tab & locked-range protection for imported corporate .xlsx
        │       └── sdk.ts           # Synchronous forma.sheets.* QuickJS surface
        ├── daemon/                  # Unified Warm Daemon (pre-loads fonts, Lucide, Slides & Sheets combos, QuickJS)
        ├── mcp/
        │   └── server.ts            # 2-Tool Progressive Code Mode MCP: describe(domain) + execute(code)
        └── cli/
            └── index.ts             # Unified `forma` CLI (suite + slides + sheets + sync + serve + bench)
```

---

## 2. The Cross-App Data Connection (`project.forma.json` + `forma.links`)

This is the architectural core that makes Forma an Office Suite instead of two disconnected apps.

### A. Unified Project Manifest (`project.forma.json`)

A Forma project folder wraps one or more Sheets and Slides artifacts alongside a single verified data registry:

```json
{
  "version": "1.0",
  "meta": {
    "name": "Q4 Board Package",
    "activeComboFamily": "swiss"
  },
  "artifacts": {
    "sheets": [{ "id": "model", "path": "sheets/model.forma.json", "exportPath": "exports/model.xlsx" }],
    "slides": [{ "id": "deck", "path": "slides/deck.forma.json", "exportPath": "exports/deck.pptx" }]
  },
  "links": {
    "q4_arr": {
      "kind": "scalar",
      "source": { "artifactId": "model", "sheet": "Summary", "ref": "E12" },
      "formula": "=SUM(B12:D12)",
      "raw": 7200000,
      "formatted": "$7.2M",
      "formatType": "currency_m",
      "hash": "sha256:9f82...",
      "verifiedBy": "forma-sheets-cli",
      "consumers": [
        { "artifactId": "deck", "slideId": "s02", "slot": "cards[0].value" },
        { "artifactId": "deck", "slideId": "s01", "slot": "subtitle", "locked": true }
      ]
    },
    "arr_by_quarter": {
      "kind": "series",
      "source": { "artifactId": "model", "sheet": "ARR_Forecast", "range": "A1:E4" },
      "categories": ["Q1", "Q2", "Q3", "Q4"],
      "series": [
        { "name": "Enterprise", "values": [1.8, 2.4, 3.1, 4.2] },
        { "name": "Self-Serve", "values": [1.1, 1.5, 2.2, 3.0] }
      ],
      "numberFormat": "$#,##0.0\"M\"",
      "hash": "sha256:4c11...",
      "consumers": [
        { "artifactId": "deck", "slideId": "s04", "slot": "chart" }
      ]
    }
  }
}
```

### B. Binding Syntax Inside Forma Slides

**Scalar Interpolation:** Any string slot in `deck.forma.json` may embed `{{links.<key>}}` (defaults to `formatted`) or `{{links.<key>.raw}}`. At Slides compile time, `core/shared/links.ts` resolves placeholders **before** running the `opentype.js` 4-stage Auto-Heal linter—so if `"$900K"` grows to `"$12.4M"`, Slides automatically adjusts spacing/font with zero clipping.

**Live Native Chart Binding:** Any `chart-takeaway` or bento chart block in Slides accepts `dataLink: "<seriesKey>"`. Forma injects the verified `categories`, `series`, and `numberFormat` directly into the native PowerPoint embedded Excel chart XML—eliminating manual number copying and hallucinated chart points.

### C. Deterministic Propagation & Lock Safety (`forma sync`)

When `forma.links.sync()` or `forma sync` executes:

1. **Recalculate:** Compile & recalculate all modified Sheets via `forma-sheets-cli.exe` (`run` + `check --json`). Abort atomically if any formula evaluates to an Excel error (`#REF!`, `#DIV/0!`, `#NAME?`, `#VALUE!`, `#N/A`, `#NUM!`).
2. **Re-extract & hash:** Re-extract every published scalar and series link directly from the verified evaluated values (never trusting unverified LLM arithmetic) and compute SHA-256 content hashes.
3. **Propagate to changed consumers:** Identify downstream Slides whose consumed link hashes changed:
   - **Unlocked `native` slides:** Re-resolve bindings, re-run `opentype.js` Auto-Heal, re-compile `.pptx`.
   - **`lockedByHuman: true` or `mode: "passthrough"` slides:** NEVER mutate bytes (strict 0-byte-diff preserved). Emit a structured `staleLockedConsumers[]` warning so the human (or Studio UI badge) sees *"Slide s01 is locked and still shows $6.4M (Model is $7.2M) — Unlock & Sync?"*

---

## 3. Forma Sheets Engine ("Body") — Rebranding ArtCraft's GridCraft

Replicate the exact DeckCraft → `forma-slides.exe` workflow for ArtCraft's GridCraft (`github.com/storytold/gridcraft`).

### A. Brand & Legal Compliance

* **Upstream Fork:** Fork `storytold/gridcraft` and pin a verified stable release tag (v0.20.x+).
* **Trademark Replacement (Automated via `engine/sheets-patch/` + CI):**
  * Replace app name (GridCraft → Forma Sheets), binary names (`gridcraft.exe` → `forma-sheets.exe`, `gridcraft-cli.exe` → `forma-sheets-cli.exe`), window title, About/Backstage brand strings, and application icons (`assets/brand/sheets/icon.png` converted to `.ico` + embedded RGBA window icon during CI build).
  * Remove all ArtCraft logos/wordmarks from `docs/brand/`.
* **Keep Required Notices:** Copy GridCraft's `NOTICE` and `ATTRIBUTION.md` entries into Forma's root `NOTICE` file (MIT / Apache-2.0 compliance).
* **Desktop Visual Alignment (`engine/sheets-patch/`):**
  * Apply `spec/forma-tokens.json` (Warm Paper & Ink default light theme with Emerald `#16A34A` active cell border, tab indicator, and ribbon accent + Obsidian Studio dark toggle) to GridCraft's decoupled egui UI crate.
  * Inject Inter + JetBrains Mono fonts and clean rounded geometry (6px controls, hairline borders) matching `forma-slides.exe`.
  * Preserve GridCraft's automatic DirectX 12 → OpenGL (`WGPU_BACKEND`) fallback for older 8 GB Windows machines.
* **Cloud Build Workflow (`.github/workflows/build-sheets-engine.yml`):**
  * Runs on `windows-latest` (plus optional `ubuntu-latest` for headless CLI CI tests).
  * Checks out pinned GridCraft fork, applies `engine/sheets-patch/` + `assets/brand/sheets/icon.png`, compiles `forma-sheets.exe` and `forma-sheets-cli.exe` with `--release`, verifies `forma-sheets-cli.exe version` and `eval '=SUM(1,2,3)'`, and uploads downloadable release artifacts.

### B. Batch Execution Bridge (`SheetEngineAdapter`)

Never drive `forma-sheets-cli.exe` one cell per process spawn. `core/sheets/compiler.ts` compiles the entire `book.forma.json` into a single deterministic JSONL command script (`batch.jsonl`) using GridCraft's native command grammar (`sheet.add`, `range.setValues`, `cell.set`, `home.bold`, `home.numberFormat`, `home.fillColor`, `insert.table`, `insert.chart`, `view.freezePanes`, `page.setup`, etc.).

`SheetEngineAdapter` executes **1 single batch call**:

```bash
forma-sheets-cli.exe run --script batch.jsonl --out model.xlsx --print Summary!A1:H30
```

followed by a fast verification read (`info --json` / `check --json` / `cat --json`) to capture evaluated values for `forma.links` and confirm zero calculation errors in under **350 ms**.

**Cross-Platform Fallback:** When `forma-sheets-cli.exe` is unavailable (e.g., macOS/Linux without local binary), fall back cleanly to an MIT pure-TS `.xlsx` writer (`exceljs`) + static formula AST linter, flagging `verifiedBy: "static-fallback"` in telemetry.

---

## 4. Forma Sheets Brain ("The Spreadsheet Moat")

Raw AI spreadsheet scripts fail in five predictable ways: broken formulas (`#REF!`/`#DIV/0!`), hardcoded fake totals, `###` truncated columns, unreadable raw grids with zero hierarchy, and overlapping floating charts. Forma Sheets eliminates all five deterministically in 1 turn.

### A. Canonical Schema (`book.forma.json`)

Agents author semantic blocks, never manual cell-by-cell styling loops.

**Tab Modes:**

* `mode: "passthrough"` — Untouched legacy tabs imported from an existing `.xlsx` (preserved byte-safe during corporate workbook updates).
* `mode: "native"` — Structured AI-built tabs composed from deterministic blocks:
  * **`kpi-banner`** — Top executive summary strip with auto-styled KPI cards referencing live formula cells.
  * **`assumptions`** — Dedicated blue-input assumptions block (`key`, `label`, `value`, `unit`, `format`, `lockedByHuman?`) that automatically registers Excel Defined Names (e.g., `Assump_GrowthRate`) so downstream formulas stay human-readable.
  * **`table`** — Structured data/financial table with typed columns (`text`, `currency`, `currency_k`, `currency_m`, `percent`, `integer`, `decimal`, `date`, `multiple`), automatic `summaryRow` (`SUM`/`AVERAGE`/`MARGIN`), Zebra striping, Excel Table (ListObject) styling, and auto-filter.
  * **`chart`** — Native Excel chart (`bar`, `column`, `line`, `area`, `pie`, `combo`) bound to a table/range and auto-placed in a non-overlapping layout zone (right of table or below KPI strip—never covering cells).
  * **`conditionalRules`** — High-level semantic rules (variance-RAG red/green, data-bars, top-n, threshold).

**Granular Human Locks (`lockedByHuman`):** Supported at the sheet level AND at the range/assumption level (e.g., lock historical actuals `FY24!B2:E20` or key assumptions while letting the agent rebuild forecast columns). Checked strictly on the host side before committing.

### B. The 5 Deterministic Sheet Guardrails (`core/sheets/linter.ts`)

1. **Zero Formula Errors (Hard Gate):** Every formula cell is evaluated via `forma-sheets-cli.exe`. Any `#REF!`, `#DIV/0!`, `#NAME?`, `#VALUE!`, `#N/A`, `#NUM!`, or circular reference fails atomically or triggers an auto-heal wrap (`=IFERROR(expr, 0)` when denominator is zero on forecast rows, with a warning).
2. **Anti-Hardcoded-Total Audit ("No Fake Spreadsheets"):** Static AST scanner flags any numeric literal placed in rows/columns labeled `Total`, `Subtotal`, `Net`, `Gross Margin`, `YoY`, `Growth`, `Average`, `Variance`, or `CAGR`. Auto-synthesizes or requires live formulas (`=SUM(...)`, `=AVERAGE(...)`, `=(C2-B2)/B2`).
3. **Zero `###` Column Truncation (`opentype.js` Auto-Width):** Reuses the warm `core/shared/` `opentype.js` font cache to measure the widest formatted string in every column (including currency symbols, negative parentheses `($1,240.50)`, bold headers, and AutoFilter arrow width), adding an **18% width buffer** and writing explicit column widths and wrapped row heights into `.xlsx`.
4. **Non-Overlapping Chart & Block Placer (`resolveSheetLayout`):** Tracks an occupied cell-grid bounding box per sheet so `kpi-banner`, `assumptions`, `table`, and `chart` blocks snap cleanly with 1-row/1-column visual gutters and zero overlapping objects.
5. **Executive Print & View Readiness:** Automatically applies `freezePanes` below headers/left label columns, hides raw gridlines on executive dashboard tabs (keeps gridlines on model tabs), adds accounting top-thin / bottom-double borders on total rows, and configures `fitToWidth: 1` landscape print areas.

### C. 6 4D Sheet Combo Presets (`core/sheets/combos.ts`)

| Combo ID | Paired Slides Combo | Visual & Modeling Grammar |
| :--- | :--- | :--- |
| **`emerald-executive`** *(Default)* | `swiss-keynote` | `#FAF9F6` header wash, `#111214` ink, `#16A34A` Emerald primary headers & KPI accents, subtle zebra rows, hidden dashboard gridlines |
| **`wall-street-model`** | `boardroom-editorial` | Classic IB standard: `#0000FF` hardcoded inputs, `#000000` formulas, `#008000` cross-sheet links, `#0F172A` section banners, accounting double-underlines |
| **`swiss-clean`** | `swiss-keynote` | Ultra-clean editorial white/alabaster, `#E84D37` coral highlight accent on variance callouts, Inter + tabular numerals |
| **`obsidian-ledger`** | `obsidian-architect` | Deep `#18181B` header bands with `#00E5FF` cyan top rules, crisp high-contrast light print-safe data cells, `#C9A961` gold summary highlights |
| **`boardroom-financial`** | `boardroom-editorial` | `#0F172A` Navy headers, `#B48A3E` Muted Gold totals, clean quarterly grouping dividers, executive chart palette |
| **`ops-warroom`** | `data-warroom` | Dense operational telemetry with automatic RAG conditional formatting (`#059669` / `#DC2626`), inline data bars, and sparkline trend columns |

---

## 5. Scaling MCP, Skills & CLI Without Token Bloat

### A. 2-Tool Progressive Code Mode MCP (`mcp/src/mcp/server.ts`)

Do NOT cram Sheets + Slides schemas into one bloated prompt—preserve Forma Slides' sub-60s 1-turn speed.

**Default Suite Mode (2 Tools, ~650 tokens upfront):**

* `describe(domain)` — Accepts `"slides"` | `"sheets"` | `"links"` | `"project"`. Returns that single domain's compact `<= 750`-token `.d.ts` contract + 25-line Golden Example.
* `execute(code)` — Runs a single synchronous QuickJS script with full access to `forma.slides`, `forma.sheets`, `forma.links`, and `forma.project` inside one atomic cross-app transaction.

**Optional Single-Domain Fast Mode (`--domain slides` or `--domain sheets`):** Exposes only the single `execute(code)` tool with that domain's contract pre-inlined (100% preserving v0.2 Slides 1-call behavior for Slides-only benchmarks).

### B. Compact `forma.sheets` & `forma.links` SDK Surface (Inside QuickJS)

```ts
declare const forma: {
  sheets: {
    createWorkbook(spec: {
      title: string;
      combo?: "emerald-executive" | "wall-street-model" | "swiss-clean" | "obsidian-ledger" | "boardroom-financial" | "ops-warroom";
      sheets: SheetSpec[];
    }): SheetBuildReport;

    applyCombo(comboId: string): SheetBuildReport;
    getSummary(): WorkbookSummary;
    patchCells(sheet: string, updates: Record<string, string | number>): void; // Respects lockedByHuman ranges
    addTable(sheet: string, table: TableSpec): void;
    addChart(sheet: string, chart: ChartSpec): void;
    lockRange(sheet: string, range: string, locked?: boolean): void;
    audit(): SheetAuditReport;
  };

  links: {
    publishScalar(key: string, ref: { sheet: string; cell: string; formatType?: FormatType; artifactId?: string }): void;
    publishSeries(key: string, ref: { sheet: string; range: string; artifactId?: string }): void;
    list(): LinkRegistrySummary;
    sync(): SyncReport; // Recalc Sheets -> refresh links -> update unlocked Slides -> report 0-byte-diff on locked slides
  };

  slides: FormaSlidesSDK; // Unchanged v0.2 Slides API, now resolving {{links.*}} and dataLink automatically
};
```

### C. Slim Agent Skills (`<= 350` tokens each, zero duplicate API docs)

* **`skills/forma-slides/SKILL.md`** — Preserved as-is (Slides taste & 1-turn rules).
* **`skills/forma-sheets/SKILL.md`** (`<= 350` tokens) — 5 hard rules:
  1. Build new workbooks in **1 `forma.sheets.createWorkbook()` call**.
  2. Always isolate inputs in an `assumptions` block and use live Excel formulas for every total/margin/growth cell—never hardcode computed numbers.
  3. Pick a 4D Sheet combo.
  4. Always publish key executive KPIs and chart ranges via `forma.links.publishScalar` / `publishSeries`.
  5. Never guess chart coordinates—let Forma place charts cleanly.
* **`skills/forma-suite/SKILL.md`** (`<= 250` tokens) — Cross-app rule: Always build/update Sheets first, publish verified links, bind Slides to `{{links.*}}` and `dataLink`, then call `forma.links.sync()` in the same `execute(code)` transaction.

### D. Unified `forma` CLI v0.3

```bash
# Suite & Project Commands
forma init my-board-pack --type project --combo emerald-executive
forma sync project.forma.json                  # Recalc Sheets -> propagate links -> refresh unlocked Slides -> 0B-diff check
forma serve -p project.forma.json --port 4173  # Launches Unified Forma Hub (Slides + Sheets + Links + Editorial AI Director)

# Forma Sheets Commands
forma sheets init budget --combo wall-street-model
forma sheets build sheets/model.forma.json -o exports/model.xlsx
forma sheets restyle sheets/model.forma.json --combo emerald-executive -o exports/model.xlsx
forma sheets audit exports/model.xlsx          # Runs formula oracle, hardcoded-total check, ### truncation check
forma sheets eval "=XLOOKUP(\"Q4\",A2:A5,B2:B5)" --in exports/model.xlsx
forma sheets diff old.xlsx new.xlsx            # Verifies 0-diff on locked ranges & passthrough tabs

# Forma Slides Commands (also aliased at root for 100% v0.2 backward compatibility)
forma slides build deck.forma.json -o out.pptx # Same as `forma build deck.forma.json -o out.pptx`
forma slides restyle ...
forma slides preview ...
forma slides diff ...

# Benchmarks
forma bench --suite benchmarks/bench-07-suite-model-sync
```

---

## 6. Browser Studio Upgrade (Unified Forma Hub + Sheets Studio)

Extend `apps/browser/` using `spec/forma-tokens.json` without bloating or breaking the existing Slides Studio.

* **Suite Switcher Rail (44px left icon bar):** Switch cleanly between Slides (Coral `#E84D37` indicator), Sheets (Emerald `#16A34A` indicator), and Links Inspector (shows live dependency graph Sheet Cell → Link Key → Slide Target, stale-lock alerts, and a 1-click **Sync All** button).
* **Forma Sheets Studio View:**
  * **Top bar (44px):** Forma Sheets icon, workbook title, 2×3 Sheet Combo Gallery Pill with instant preview, live formula health badge (`✓ 48 formulas · 0 errors`), and Emerald **Export .xlsx** button.
  * **Main stage:** Crisp Warm Paper & Ink data grid with live formula bar, semantic input/formula tinting, gold lock badges on `lockedByHuman` tabs/ranges, and live rendered chart cards beside tables.
  * **Right panel (340px):** The exact same Editorial AI Director (structured white Execution Cards showing `✓ 3 tabs · 48 formulas · 0 errors · 2 links synced · 134 ms` + clickable changed-tab/link pills + 1-click Revert + `@Sheet!A1:D10` context chips — strictly zero chat bubbles).

---

## 7. Phased Execution Plan & Verification Gates

### Phase 0: Suite vs. Slides Separation & Regression Lock

* Audit existing paths and capture a locked v0.2 Slides regression fixture (`benchmarks/regression-slides-v0.2.json`).
* Split `mcp/src/core/` into `core/shared/` + `core/slides/` and move existing binaries/config cleanly to `engine/slides/` (preserving backward-compatible fallback path lookup if `forma.exe` is still at repo root).
* Create brand asset drop-in folders `assets/brand/{forma,slides,sheets}/` with a clear `assets/brand/README.md` listing exact filenames & pixel sizes for the user's logo/banner drop-ins.

**Gate:** `cd mcp && pnpm build && pnpm test` passes 100% with zero Slides regressions; existing Benchmark 06 build command runs identically.

### Phase 1: Shared Suite Spine (`project.forma.json` + `forma.links`) & 2-Tool MCP

* Implement `core/shared/project.ts` and `core/shared/links.ts` (Zod schemas, SHA-256 link hashing, scalar `{{links.*}}` interpolation + Slides native chart `dataLink` resolver, host-side locked-slide stale detection).
* Upgrade `mcp/src/mcp/server.ts` to 2-tool Progressive Code Mode (`describe(domain)` + `execute(code)`) with optional `--domain slides|sheets` 1-tool fast mode.
* Update Slides compiler to optionally resolve links from `project.forma.json` while staying 100% backward-compatible with standalone `deck.forma.json`.

**Gate:** Unit tests verify scalar + chart series link resolution, automatic Slides Auto-Heal when a linked value expands in length, and strict 0-byte-diff + stale-link warning on `lockedByHuman: true` slides.

### Phase 2: Forma Sheets Engine Setup & Cloud Build Pipeline

* Create `.github/workflows/build-sheets-engine.yml` (cloud-building forked `storytold/gridcraft` on `windows-latest` into `forma-sheets.exe` and `forma-sheets-cli.exe` with `engine/sheets-patch/` rebranding + `assets/brand/sheets/icon.png` injection). Do NOT run `cargo build` locally.
* Update root `NOTICE` with required GridCraft MIT/Apache-2.0 attribution entries.
* Implement `core/sheets/adapter.ts` driving `forma-sheets-cli.exe run --script` (single-batch JSONL), `eval`, and `check --json`, with a clean MIT pure-TS fallback (`exceljs`) when the binary is not present on disk.

**Gate:** Smoke test generates a valid `.xlsx` with live formulas, cached values, and a native chart via `SheetEngineAdapter` (using downloaded pre-built `gridcraft-cli.exe` / `forma-sheets-cli.exe` if present, or fallback + mocked CLI batch contract tests).

### Phase 3: Forma Sheets Brain, Linter, 6 Combos & Skills

* Implement `core/sheets/schema.ts`, `combos.ts` (6 4D Sheet Combos), `normalizer.ts`, `linter.ts` (zero formula errors, anti-hardcoded-total audit, `opentype.js` zero-`###` column auto-width, non-overlapping chart placement, print/freeze polish), `compiler.ts`, `splicer.ts`, and `sdk.ts`.
* Enforce host-side `lockedByHuman` range & passthrough tab protection inside the QuickJS bridge.
* Write `skills/forma-sheets/SKILL.md` (`<= 350` tokens) and `skills/forma-suite/SKILL.md` (`<= 250` tokens).

**Gate:** Unit + integration tests prove: (a) 1-turn workbook build with assumptions, table, live formulas, and non-overlapping native chart compiles under **350 ms**, (b) hardcoded total is caught/auto-fixed, (c) `#DIV/0!` / `#REF!` fails or auto-guards cleanly, (d) `lockedByHuman` range mutation is blocked on host, (e) zero `###` column width violations.

### Phase 4: End-to-End Cross-App Reactive Sync & CLI v0.3

* Wire `forma.links.sync()` and `forma sync` end-to-end: mutate 1 assumption in `sheets/model.forma.json` (e.g., Q4 ARR `$6.4M` → `$7.2M`) → recalc `.xlsx` → update `project.forma.json` links → surgically recompile unlocked Slides KPIs + native PowerPoint chart XML → verify 0-byte-diff on locked slides.
* Ship unified `forma` CLI v0.3 (`forma sheets ...`, `forma slides ...`, `forma sync`, `forma serve`, backward-compatible root aliases).

**Gate:** End-to-end CLI test runs `forma init --type project` → 1-turn `execute(code)` creating Sheets + Slides + Links → 2nd-turn assumption tweak + `forma sync` → verifies `.xlsx` and `.pptx` both pass strict OOXML + formula + 0-byte-diff lock checks.

### Phase 5: Unified Browser Studio (Hub + Sheets Studio + Links Drawer)

* Upgrade `apps/browser/` with the Suite Switcher Rail (Slides | Sheets | Links), Forma Sheets Studio grid + formula bar + 2×3 Sheet Combo Gallery + Links Dependency Drawer (Sync All + stale-lock alerts) + Editorial AI Director Execution Cards for Sheets & Sync.

**Gate:** Vite production build passes with zero TS errors; Playwright/headless smoke check verifies switching between Slides, Sheets, Links, and running an AI Director action.

### Phase 6: Benchmark 07 (Suite Moat Proof) & Docs Update

* Create `benchmarks/bench-07-suite-model-sync/`:
  * **Turn 1:** Build a 3-tab SaaS financial model (`.xlsx`, 40+ formulas, 2 charts) + linked 6-slide investor deck (`.pptx`).
  * **Turn 2:** Lock `Assumptions!B2:B5` and Slide `s01`, update a growth driver in Sheets, and run `forma sync`.
* Measure wall-clock time, tool calls, formula errors (`0`), hardcoded totals (`0`), `###` truncations (`0`), cross-app number mismatches (`0`), and locked-slide/range byte-diffs (`0 B`).
* Update `README.md`, `AGENTS.md`, and `STATUS.md` to reflect the Forma Suite (Slides v0.2 + Sheets v0.1).

---
