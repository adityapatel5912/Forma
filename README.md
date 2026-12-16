<p align="center">
  <img src="assets/logo.jpg" width="96" alt="Forma logo" />
</p>

<h1 align="center">Forma</h1>

<p align="center">
  <strong>AI-agent-native office files that humans can still edit.</strong><br/>
  <strong>Forma v0.5 Suite (v0.5.2)</strong> unites <strong>Forma Slides</strong>, <strong>Forma Sheets</strong>, a <strong>Zero-Paywall Browser Studio</strong>, and the <strong>Global <code>forma-mcp</code> Package</strong> around <code>forma.links</code> and semantic <code>@</code> references — a zero-archaeology TypeScript + QuickJS compiler suite with editorial typography (<code>IBM Plex Serif</code> + <code>IBM Plex Sans</code> + <code>IBM Plex Mono</code>), a 12-column declarative <code>canvas</code> grid, multi-layer native <code>&lt;a:custGeom&gt;</code> vectors, <code>flowSpec</code> diagrams, merged Sheets KPI grids, live MIT DAG formula evaluation, browser-memory BYOK AI keys, and host-enforced locks.
</p>

<p align="center">
  <a href="https://forma-studio-beryl-theta.vercel.app"><img alt="Live Studio on Vercel" src="https://img.shields.io/badge/Live%20Studio-Vercel-111214?style=flat-square&logo=vercel&logoColor=white" /></a>
  <a href="https://www.npmjs.com/package/forma-mcp"><img alt="npm version" src="https://img.shields.io/npm/v/forma-mcp?style=flat-square&color=cb3837" /></a>
  <a href="https://www.npmjs.com/package/forma-mcp"><img alt="npm package" src="https://img.shields.io/badge/package-forma--mcp%400.5.2-cb3837?style=flat-square&logo=npm&logoColor=white" /></a>
  <img alt="Vitest 89/89 passing" src="https://img.shields.io/badge/tests-89%2F89%20passing-16A34A?style=flat-square" />
  <a href="https://github.com/adityapatel5912/Forma/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/adityapatel5912/Forma?style=flat-square&color=green" /></a>
  <img alt="Node.js 22.18+" src="https://img.shields.io/badge/node-22.18%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" />
  <img alt="MCP Code Mode" src="https://img.shields.io/badge/MCP-Code%20Mode-6e56cf?style=flat-square" />
</p>

<p align="center">
  <strong>Live Browser Studio:</strong> <a href="https://forma-studio-beryl-theta.vercel.app">forma-studio-beryl-theta.vercel.app</a> &nbsp;·&nbsp;
  <strong>npm Package:</strong> <a href="https://www.npmjs.com/package/forma-mcp">npmjs.com/package/forma-mcp</a>
</p>

<p align="center">
  <img src="assets/banner.jpg" alt="Forma banner" width="100%" />
</p>

---

## Quick Start (Global MCP — Zero Rust / Zero Chrome Required)

Run Forma directly with **Node.js 22.18+** — no Rust toolchain, Cargo, LibreOffice, or headless Chrome required:

```bash
# Run directly via npx (no install needed)
npx -y forma-mcp --help

# Or install globally
npm install -g forma-mcp
forma-mcp --version
```

### Add to Your MCP Client

- **Claude Desktop** (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "forma": {
      "command": "npx",
      "args": ["-y", "forma-mcp"]
    }
  }
}
```

- **Cursor** (`.cursor/mcp.json`):
```json
{
  "mcpServers": {
    "forma": {
      "command": "npx",
      "args": ["-y", "forma-mcp"]
    }
  }
}
```

- **Generic MCP Clients** (or Streamable HTTP for browser clients via `forma-mcp --http --port 3333`):
```json
{
  "mcpServers": {
    "forma": {
      "command": "forma-mcp",
      "args": ["--domain", "suite"]
    }
  }
}
```

### Try Your First Prompt

> *"Using Forma, build a 3-tab SaaS ARR financial model (`v1.xlsx`) with live formulas and a linked 5-slide Series B investor deck (`v1.pptx`) using `editorial-serif` and `swiss-editorial-sheet`."*

Your agent calls `describe("suite")` once, then compiles both `v1.xlsx` and `v1.pptx` in a single `execute()` turn in **under 1 second** with live `forma.links` bindings and zero manual layout coordinates.

---

## Forma Suite Status

Forma is an **AI-agent-native Office suite** sharing one Git-friendly blueprint model, deterministic geometry solvers, and host-enforced human locks:

| Module | Status | Scope & Capabilities |
| :--- | :--- | :--- |
| **Global MCP Package (`forma-mcp`)** | **Live ([npm](https://www.npmjs.com/package/forma-mcp))** | Zero-toolchain `npx -y forma-mcp` npm package (`2.9 MB`), stdio + `--http` Streamable HTTP transport, `--version`/`--help`, bundled `IBM Plex` + `Inter` fonts, & isolated session workspaces when `projectDir` is omitted |
| **Browser Studio (Slides + Sheets)** | **Live ([Vercel](https://forma-studio-beryl-theta.vercel.app))** | Zero-paywall Google Slides & Sheets-grade web studio (`forma serve` + [live cloud sandbox](https://forma-studio-beryl-theta.vercel.app)), `.pptx`/`.xlsx` upload & export, pure-TS MIT DAG formula evaluator, `{{links.*}}` `rawTemplate` editor, & browser-memory BYOK AI keys (`Gemini`, `OpenAI`, `Anthropic`, `Ollama`, `$0` Local Mode) |
| **Desktop App Bridge (`engine/`)** | **Next (Run 2)** | Native Skia (`forma-slides.exe`) & GridCraft (`forma-sheets.exe`) desktop window bridge with SSE read-only mirror lock |
| **Forma Slides** | **v0.4 (Live)** | Deterministic `.pptx` compiler, **11 archetypes** incl. bespoke **12×6 `canvas`** grid & **multi-variant layouts** (`split-hero`, `editorial-ledger`, `before-after`, `hero-plus-two`, `spotlight-column`), **multi-layer native `<p:grpSp>`/`<a:custGeom>` AI vector primitives** (`path`, `rect`, `circle`, `line`, `polygon`, `polyline`, non-square `viewBoxW`/`viewBoxH`, `fillOpacity`, `strokeDash`), **10 glued `<p:cxnSp>` diagrams** (`swimlane`, `flywheel`, `groups`, `flowSpec` shorthand, `73,152` EMU clearance), `editorial-serif` (`IBM Plex Serif` + `IBM Plex Sans` + `IBM Plex Mono`), `hairline` card mode, `autoDarkPacing`, `spotlightSeries` charts, `!!forma_` auto-Morph, & `lockedByHuman` OOXML splicer |
| **Forma Sheets** | **v0.4 (Live)** | Deterministic `.xlsx` compiler, `@` semantic ref engine, explicit `{ op: "RATIO" }` summaries, **native `range.merge`** (`A1:<EndCol>1` banners + balanced multi-col KPI tiles), **`xl/styles.xml` unified `Inter` + `IBM Plex Mono`** (`0` Calibri leakage), conditional **`dataBars`**, zero-dash accounting formats, schema-validated ECMA-376 Excel OOXML chart writer ([ooxml-charts.ts](mcp/src/core/sheets/ooxml-charts.ts)), **8 combos** (incl. `swiss-editorial-sheet`, `ib-navy-model`), & `lockedRanges` |
| **Forma Links** | **v1.0+ (Live)** | Shared `project.forma.json` reactive bus + persisted `lastLayoutMap`, declarative `setOutputs()` (`v1`/`v2`), locked-slide binding freeze + stale alerts, & `0`-byte-diff verified diffs |
| **Forma Docs** | **Planned (v0.6)** | Pagination-linted `.docx` / `.pdf` briefs synchronized to the same project sources and design tokens |

---

## Why Forma?

Raw LLM slide scripts break in three predictable ways: **overlapping or clipped text**, **unattached fake arrow lines**, and **zero native animations**—while overwriting human edits on every follow-up turn.

Forma separates **semantic intent** (written once in ~15 lines of TypeScript) from **deterministic OOXML geometry & playback** (`opentype.js` glyph measurement, glued PowerPoint `<p:cxnSp>` connectors, native `<a:custGeom>` vectors, and `p159:morph` transitions), enforced inside a 32 MB QuickJS WASM sandbox with host-side `lockedByHuman` and `passthrough` XML protection.

---

## System Architecture (Forma v0.4)

```mermaid
flowchart LR
  Agent["AI Agent / CLI / Studio"] -->|"describe('suite') + execute(formaScript)"| MCP["MCP Gateway & Pre-Flight Guard<br/>(mcp/src/mcp/)"]
  MCP -->|"32 MB WASM · sync SDK"| QJS["QuickJS Sandbox<br/>(mcp/src/sandbox/)"]
  QJS -->|"IR: project / book / deck"| Core["Pure-TS Suite Core (mcp/src/core/)"]
  subgraph Core
    Shared["core/shared/<br/>project.ts · links.ts (SHA-256) · fonts.ts"]
    Sheets["core/sheets/<br/>@ semantic-refs · layout · compiler · linter · ooxml-charts"]
    Slides["core/slides/<br/>normalizer · archetypes (12x6 canvas) · shapes/{svg,diagrams,bento} · ooxml-motion"]
  end
  Sheets -->|"ExcelJS + GridCraft CLI"| XLSX["v1.xlsx<br/>(ECMA-376 + merged KPIs + charts)"]
  Slides -->|"PureTsPptxAdapter + XML Splicer"| PPTX["v1.pptx<br/>(custGeom + cxnSp + .fntdata + Morph)"]
  Shared <-->|"6 links -> 23 consumers"| Sheets
  Shared <-->|"live scalars & series"| Slides
```

### Architectural Layers & Guarantees

1. **Zero-Archaeology MCP & Synchronous Sandbox (`mcp/src/mcp/`, `mcp/src/sandbox/`):**
   - `describe("suite" | "slides" | "sheets" | "links" | "project")` returns a compact token-budgeted contract (`SUITE_CONTRACT = 685` est. tokens `<= 1,100`) alongside [`mcp/src/mcp/preflight.ts`](mcp/src/mcp/preflight.ts) double-wrap detection.
   - [`mcp/src/sandbox/executor.ts`](mcp/src/sandbox/executor.ts) runs user `formaScript` inside a 32 MB `quickjs-emscripten` WASM isolate where every `@forma/sdk` mutation is strictly synchronous; file I/O, formula evaluation, layout solving, font subsetting/embedding, linting, and `.xlsx`/`.pptx` packaging occur on the Node host.
   - All `mcp/src/core/**` modules are **pure erasable TypeScript** (verified against Node `module.stripTypeScriptTypes()`) with zero React, Vite, or DOM imports.
2. **Cross-App Reactive Bus (`mcp/src/core/shared/links.ts`, `project.ts`, `fonts.ts`):**
   - `forma.links.publishScalar()` / `publishSeries()` hashes verified workbook values (SHA-256) into `project.forma.json` and resolves `{{links.*}}` placeholders and `dataLink` chart series caches (`<c:v>` / `<c:numCache>`) across slides before linting.
   - Host-side `lockedByHuman` / `lockedRanges` guards block any mutation to locked slides or workbook ranges (`0 B` byte diff) and surface `staleLockedConsumers` alerts when upstream workbook links change.
   - [`mcp/src/core/shared/fonts.ts`](mcp/src/core/shared/fonts.ts) pre-warms SIL OFL 1.1 static TTFs (`Inter`, `Inter Tight`, `IBM Plex Serif`, `IBM Plex Sans`, `IBM Plex Mono`, `Carlito`, `Arimo`) via `opentype.js` for deterministic text wrapping and `.fntdata` embedding.
3. **Forma Sheets v0.4 Compiler & OOXML Chart Engine (`mcp/src/core/sheets/`):**
   - **Semantic `@` Engine (`semantic-refs.ts`):** Lowers `@Assumptions.Key`, `@this.col`, `@Table.col["row"]`, and `@Table.(c1,c2)[header:*]` into exact Excel A1/R1C1 formulas; enforces explicit `{ op: "RATIO" }` summaries (no bare `MARGIN` ops).
   - **Layout & Craft (`layout.ts`, `compiler.ts`, `linter.ts`, `adapter.ts`):** Emits native `range.merge` (`A1:<EndCol>1` full-width banners + balanced multi-col KPI grids), unifies `xl/styles.xml` on `Inter` + `IBM Plex Mono` (`0` Calibri leakage) with a `×1.22` monospace column-width buffer, applies conditional `dataBars` and zero-dash accounting formats, and injects schema-validated `<c:chartSpace>` charts (`ooxml-charts.ts`) with strict `<worksheet>` child ordering (`sheetData -> mergeCells -> printOptions -> pageMargins -> pageSetup -> drawing`).
4. **Forma Slides v0.4 Compiler, 12×6 `canvas`, Native Vectors & Glued Diagrams (`mcp/src/core/slides/`):**
   - **Editorial Archetypes & Variants (`schema.ts`, `archetypes.ts`, `combos/`):** `editorial-serif` (`IBM Plex Serif` display + `IBM Plex Sans` body + `IBM Plex Mono` eyebrows/footers), `split-hero`, `editorial-ledger`, `hero-plus-two`, `stat-led`, `spotlight-column`, `hairline` rules, `autoDarkPacing`, and the declarative **12×6 `canvas` grid** with deterministic overlap rejection (`linter.ts`).
   - **Phase 6 Multi-Layer Vector Engine (`shapes/svg.ts`, `ooxml-motion.ts`):** Compiles non-square `viewBoxW × viewBoxH` schematics across `path`, `rect`, `circle`, `line`, `polygon`, `polyline`, and `"text"` layers into grouped `<p:grpSp>` + `<a:custGeom>` shapes injected ahead of `_txt_N` labels for clean z-ordering, WCAG-checked (`>= 3.0:1` graphics, `>= 4.5:1` text), with zero raster PNGs.
   - **Glued Diagrams & Keynote Morph (`shapes/diagrams.ts`, `ooxml-motion.ts`):** Expands `parseFlowSpec` shorthand (`A [sliders] -> B => *C* [link]`) and `groups` zones into `10` diagram solvers (incl. `swimlane` with `0.72"` arrow gaps + `rot="5400000"` `V → H → V` cross-lane elbows and `flywheel`), normalizes unique sequential `p:cNvPr/@id >= 2`, enforces strict `<p:sld>` child order, and wires `!!forma_*` `p159:morph` transitions while excluding static chrome.

---

## Verified 3-Way Benchmarks: Forma vs Manus 2.0 vs Gemini

### 1st Official Benchmark (Slides v0.2 — 10-Slide Series Seed Deck)

In [1st Official Benchmark](benchmarks/1st%20Official/comparison.md), all three platforms received the identical 10-slide Series Seed pitch brief (**Turn 1: Create**) followed by a surgical investor revision locking Slides 1 & 5, switching to a dark palette, and updating Q4 ARR (`$6.4M → $7.2M`) (**Turn 2: Iterate**).

<p align="center">
  <img src="assets/benchmarks/bench06-comparison.png" alt="Benchmark 06 3-Way Speed and OOXML Scorecard" width="100%" />
</p>

| Metric | **Gemini (`gslides`)** | **Manus 2.0 (Standalone)** | **OpenCode + Forma v0.2** |
| :--- | :--- | :--- | :--- |
| **Turn 1 Active Time** | ~10m (`~600 s`) | 8m 21s active *(17m 18s w/ pause)* | **65.81 s** (`1.91 s` Forma compile) |
| **Turn 2 Active Time** | 16m 03s (`963 s`, `15` calls) | 5m 22s active (`345 s` turn) | **52.98 s** (`0.22 s` Forma compile) |
| **Total Active Time** | ~26m (`1,563 s`) | 13m 43s (`823 s`) | **118.79 s (`6.9×` vs Manus, `13.2×` vs Gemini)** |
| **Tool Calls / Retries** | Sequential API edits (`15` in T2) | Multi-script + PNG review loop | **2 MCP calls total · `0` retries** |
| **Glued Connectors (`<a:stCxn>`)** | `0 / 47` glued | `0` glued (`0 <p:cxnSp>`) | **`12 / 12` (`100%` truly glued `<p:cxnSp>`)** |
| **Native Excel Charts** | `0` *(static PNG / shapes)* | `2` *(black text unreadable on dark S2)* | **`2 / 2` native high-contrast charts** |
| **Vector Icons (`<a:custGeom>`)** | `0` (`9` raster PNGs) | `0` (`4` raster `<p:pic>` PNGs) | **`22` native `<a:custGeom>` vectors (`0` PNGs)** |
| **Animations & Morph** | `0 / 10` slides | `0 / 10` slides | **`10 / 10` animated (`121` shapes) + `p159:morph`** |
| **Locked Slides (`s01`, `s05`)** | Visual match | PNG pixel-identical | **Byte-identical (`7,331 B` & `43,814 B`)** |
| **Export Size (`v2.pptx`)** | `1,791 KB` | `886 KB` | **`69.5 KB`** |

### Side-by-Side Visual Render Inspection

<p align="center">
  <img src="assets/showcase/bench06-visual-compare.png" alt="Side-by-side Slide 2 and Slide 8 visual renders across Gemini, Manus 2.0, and Forma v0.2" width="100%" />
</p>

> **Methodology (2026-12-09):** OpenCode (`MiniMax M4 High`) via Forma `execute()` MCP (`opencode.json`), Manus 2.0 autonomous sandbox (excluding manual Turn 1 clarification pause for strict fairness: `8m 21s + 5m 22s` active work), and Gemini with Google Slides (`gslides`). Full decks, JSON logs, and unzipped audits live in [`benchmarks/1st Official/`](benchmarks/1st%20Official/comparison.md).

### 2nd Official Benchmark (Suite — Linked `v1.xlsx` Model + `v1.pptx` Investor Deck)

In [2nd Official Benchmark](benchmarks/2nd%20Official/comparison.md), all three platforms generated an **Acme Cloud Series B** 3-tab SaaS financial model (`v1.xlsx`) with live formulas and 2 native charts **plus** a linked 6-slide investor deck (`v1.pptx`). **Forma v0.4** completed the combined workbook + deck workflow in **~2 min** (`723 ms` deterministic compile/export), adding `editorial-serif` typography, `swiss-editorial-sheet` merged banners & KPI grid (`12` merges, `Inter` `xl/styles.xml`), 12-column `canvas` + `vector` multi-layer `<p:grpSp>` schematic with `"text"` labels, `spotlightSeries`, and `swimlane` + `flowSpec` + `V → H → V` glued connectors:

<p align="center">
  <img src="assets/benchmarks/bench07-comparison.png" alt="2nd Official Benchmark 3-Way Speed and Suite Engineering Scorecard" width="100%" />
</p>

| Metric | **Gemini** | **Manus 2.0** | **Forma v0.4 (Suite + Craft Overhaul)** |
| :--- | :--- | :--- | :--- |
| **Total Wall-Clock Time (Combined)** | `10 min` | `17 min` | **`~2 min` end-to-end** *(`723 ms` compile/export · `403.7 ms` QuickJS)* |
| **Excel Formulas / Merges / Charts** | `68` `<f>` · `4` merges · `2` charts | `73` `<f>` · `6` merges · `2` charts | **`68` `<f>` · `12` merges (`Inter` styles) · `2` charts (`0` errors, `0` Excel COM repairs)** |
| **Slide Charts & Glued Connectors** | `1` chart · `0` glued | `1` chart · `0` glued | **`1` `spotlightSeries` chart · `3` glued `<p:cxnSp>` (`73,152` EMU, `V → H → V`)** |
| **Native Vectors vs Raster PNGs** | `0` vectors · `8` PNGs | `0` vectors · `6` PNGs | **`18` `<a:custGeom>` paths (`1` `<p:grpSp>`) · `0` raster PNGs** |
| **Animations & Embedded Fonts** | `0 / 6` slides · `0` fonts | `0 / 6` slides · `2` fonts | **`6 / 6` animated · `6` `.fntdata` (`IBM Plex Sans`, `IBM Plex Serif`, `IBM Plex Mono`)** |
| **Model → Deck Link Provenance** | Static values | Static values | **`6` published links · `23` resolved consumers (`0` mismatches)** |

### Side-by-Side Visual Render Inspection (Slides & Sheets)

<p align="center">
  <img src="assets/showcase/bench07-slides-compare.png" alt="Side-by-side Slide 2 and Slide 4 visual renders across Gemini, Manus 2.0, and Forma v0.4" width="100%" />
</p>

<p align="center">
  <img src="assets/showcase/bench07-sheets-compare.png" alt="Side-by-side Executive_Summary and ARR_Model Excel renders across Gemini, Manus 2.0, and Forma v0.4" width="100%" />
</p>

> Full 3-tab Sheet & 6-slide Deck visual renders, OOXML audit, and v0.4 architecture notes live in [`benchmarks/2nd Official/comparison.md`](benchmarks/2nd%20Official/comparison.md).

---

## Verified v0.3 Suite Benchmark: Cross-App SaaS Model + Deck Sync (`Bench 07`)

In [`benchmarks/bench-07-suite-model-sync/`](benchmarks/bench-07-suite-model-sync/summary.md), a single `execute()` script authors a **3-tab SaaS financial model (`Assumptions`, `ARR_Model`, `Executive_Summary`)** with **68 live formulas + 2 native charts** alongside a **6-slide linked investor deck**. Turn 2 locks `Assumptions!B2:B5` and Slide `s01`, updates the unlocked growth driver `Assumptions!B6` (`25% → 50%`), and runs `forma sync`:

| Metric | Measured Result |
| :--- | :--- |
| **Total Tool Calls** | **`2` turns** (`1` create + `1` `forma sync`) |
| **Workbook & Deck Scope** | **`3` tabs · `68` live formulas · `2` charts · `6` linked slides** |
| **Formula Errors / Hardcoded Totals / `###`** | **`0` errors · `0` hardcoded totals · `0` truncations** |
| **Cross-App Number Mismatches** | **`0`** (`s02`, `s03`, `s05`, `s06` + PowerPoint chart `<c:v>` XML updated automatically) |
| **Locked Integrity (`Assumptions!B2:B5` & `s01`)** | **`0 B` byte diff** on locked cells & `slide1.xml` + stale-consumer alerts on `s01` |

Reproduce directly via: `node mcp/dist/cli/index.js bench --suite benchmarks/bench-07-suite-model-sync --json`

---

## 1-Turn Code Mode Ergonomics (Zero-Archaeology v0.4)

Call `describe("suite")` **once** (`685` estimated tokens) to inspect the complete contract and semantic `@` reference grammar (`@Assumptions.Key`, `@this.colKey`, `@Table.col["row"]`, `@Table.(c1,c2)[header:*]`, `@Block[all]`), then execute **one synchronous `formaScript`** inside Forma's 32 MB QuickJS sandbox with declarative `v1` / `v2` outputs and a single authoritative `{ ok, durationMs, artifacts, layoutMap, audit }` response:

```ts
forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
forma.sheets.createWorkbook({
  title: "Acme Cloud SaaS Model",
  combo: "swiss-editorial-sheet",
  sheets: [
    { name: "Assumptions", blocks: [{ id: "Assumptions", kind: "assumptions", rows: [{ key: "BaseARR", label: "Q1 ARR", value: 4.8, format: "currency_m", formulaName: "BaseARR" }] }] },
    { name: "ARR_Model", blocks: [
      { id: "QuarterlyARR", kind: "table", name: "QuarterlyARR", columns: [/* ... */], rows: [/* ... */], summaryRow: { label: "Total / Avg", ops: { ending_arr: "AVERAGE", op_margin: { op: "RATIO", numerator: "op_income", denominator: "ending_arr" } } } },
      { kind: "chart", type: "column", title: "Quarterly ARR ($M)", source: "@QuarterlyARR.(quarter,ending_arr)[header:*]" },
    ] },
  ],
});
forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2026 Q4"]', formatType: "currency_m" });
forma.links.publishSeries("arr_by_quarter", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,ending_arr)[header:*]" });
forma.createDeck({
  title: "Forma — Series B Investor Deck",
  combo: "editorial-serif",
  slides: [
    { id: "s01", archetype: "title", variant: "split-hero", slots: { eyebrow: "01 / COVER", title: "Forma", subtitle: "{{links.q4_arr}}", heroStats: [{ label: "Q4 ARR", value: "{{links.q4_arr}}", accent: true }] } },
    { id: "s02", archetype: "canvas", cardStyle: "hairline", slots: { eyebrow: "02 / TRACTION", heading: "ARR Trajectory", blocks: [
      { col: 1, row: 1, colSpan: 4, rowSpan: 4, kind: "metric", style: "dark", label: "Q4 ARR", value: "{{links.q4_arr}}", morphKey: "q4" },
      { col: 1, row: 5, colSpan: 4, rowSpan: 2, kind: "vector", viewBoxW: 200, viewBoxH: 50, layers: [{ kind: "rect", x: 4, y: 10, w: 60, h: 30, rx: 6, fill: "primary", fillOpacity: 0.15, stroke: "primary" }, { kind: "line", x1: 72, y1: 25, x2: 120, y2: 25, stroke: "accent", strokeDash: "dashed" }, { kind: "circle", cx: 148, cy: 25, r: 14, fill: "accent" }] },
      { col: 5, row: 1, colSpan: 8, rowSpan: 6, kind: "chart", style: "card", title: "Quarterly ARR", chart: { type: "bar", dataLink: "arr_by_quarter", spotlightSeries: "Ending ARR ($M)" } },
    ] } },
    { id: "s03", archetype: "diagram", variant: "swimlane", slots: { heading: "Live Architecture", diagramType: "swimlane", flowSpec: "Assumptions [sliders] -> ARR Engine [calculator] => *Links* [link] -> Slides [presentation]", groups: [{ id: "m", label: "Oracle", nodeIds: ["assumptions", "arr_engine"] }, { id: "d", label: "Deck", nodeIds: ["links", "slides"], style: "accent" }] } },
  ],
});
forma.lockSlide("s01"); // Freezes s01 bindings & preserves 0-byte-diff on Turn 2 `forma.links.sync()`
return forma.links.sync();
```

---

## Connect to Your AI Agent (MCP)

Build `mcp/` first (`cd mcp && pnpm install && pnpm build`), then register `mcp/dist/mcp/server.js` as a local stdio MCP server:

- **OpenCode** ([`opencode.json`](opencode.json)):
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "forma": {
      "type": "local",
      "command": ["node", "/ABS/PATH/TO/Forma/mcp/dist/mcp/server.js"],
      "enabled": true
    }
  }
}
```

- **Cursor / Claude Code / Antigravity (`mcpServers`):**
```json
{
  "mcpServers": {
    "forma": {
      "command": "node",
      "args": ["/ABS/PATH/TO/Forma/mcp/dist/mcp/server.js"]
    }
  }
}
```

> Agent instructions live in [`skills/forma-slides/SKILL.md`](skills/forma-slides/SKILL.md), [`skills/forma-sheets/SKILL.md`](skills/forma-sheets/SKILL.md), and [`skills/forma-suite/SKILL.md`](skills/forma-suite/SKILL.md); zero-archaeology MCP contracts are served via `describe("suite" | "slides" | "sheets" | "links" | "project")` + `execute({ formaScript, outputs, strictCapabilities })` (with legacy `code` fallback and double-wrap pre-flight detection in [`mcp/src/mcp/preflight.ts`](mcp/src/mcp/preflight.ts)).

---

## Unified Forma Hub Studio & Native Rust Engines

<p align="center">
  <img src="assets/showcase/browser-studio.png" alt="Forma Hub Browser Studio showing 3-pane workspace, Morph filmstrip badge, and Editorial AI Director" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="assets/showcase/ui-slides-s01.png" alt="Forma Slides Studio — Split Hero Cover with IBM Plex Serif & Live Links" width="100%" />
      <br/><sub><b>Slides Studio:</b> Split-Hero cover, local <code>IBM Plex Serif</code>, &amp; Filmstrip CRUD</sub>
    </td>
    <td width="50%">
      <img src="assets/showcase/ui-slides-s02.png" alt="Forma Slides Studio — 12-Column Canvas, Multi-Layer Vector Schematic & Spotlight Chart" width="100%" />
      <br/><sub><b>12×6 Canvas &amp; Vectors:</b> Multi-layer SVG schematic + spotlight chart</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="assets/showcase/ui-slides-s04-byok.png" alt="Forma Slides Studio — Swimlane Diagram & Browser-Memory BYOK Key Vault" width="100%" />
      <br/><sub><b>BYOK Key Vault:</b> Browser-only API keys (<code>Gemini</code>, <code>OpenAI</code>, <code>Anthropic</code>, <code>Ollama</code>) + <code>$0</code> Local Mode</sub>
    </td>
    <td width="50%">
      <img src="assets/showcase/ui-sheets-executive.png" alt="Forma Sheets Studio — Executive Summary with Merged Banners, KPI Tiles, DataBars & Link Pips" width="100%" />
      <br/><sub><b>Sheets Studio:</b> Merged banners &amp; KPIs, live MIT DAG eval, <code>dataBars</code>, &amp; <code>🔗</code> link pips</sub>
    </td>
  </tr>
</table>

- **Unified 44px Suite Switcher Rail (`apps/browser/`):** Switch cleanly between **Forma Slides** (`#E84D37` Coral), **Forma Sheets** (`#16A34A` Emerald), and the **Links Dependency Drawer** (`Sheet Cell → Link Key → Slide Target`, stale-lock alerts, and 1-click **Sync All** / **Unlock & Sync**), backed by [`spec/forma-tokens.json`](spec/forma-tokens.json) and [`spec/forma-suite-tokens.json`](spec/forma-suite-tokens.json).
- **Zero-Paywall Google Slides-Grade Stage (`apps/browser/src/App.tsx`, `SlideCanvas.tsx`):** Renders local `/assets/fonts/*` (`IBM Plex Serif`, `IBM Plex Sans`, `IBM Plex Mono`, `Inter`), multi-layer `layers[]` vectors & `rot90` connectors, Filmstrip CRUD (`+ New` / `⧉ Duplicate` / `× Delete`), full Combo Gallery, and an HTML overlay inline editor that edits `rawTemplate` (preserving `{{links.*}}` tokens with live preview and explicit **Unlink**).
- **Zero-Paywall Google Sheets-Grade Grid (`apps/browser/src/components/SheetsStudio.tsx`, `mcp/src/core/sheets/{eval,mutate}.ts`):** Pure-TS MIT DAG formula evaluator (`#CYCLE!` detection, `NPV`/`IRR`, cached fallback), transactional row/column/tab mutations with A1 shifting & `lockedRanges` enforcement, merged cell spans with Anchor Redirection, conditional `dataBars`, monospace `IBM Plex Mono` formula names, clickable `🔗` slide link pips, Quick Aggregation Bar (`SUM` / `AVG` / `COUNT`), and `.xlsx` import/export.
- **Browser-Memory BYOK AI Director (`apps/browser/src/components/ByokKeyVault.tsx`, `AiDirector.tsx`, `mcp/src/studio/llm.ts`):** Bring your own key (`Gemini`, `OpenAI`, `Anthropic`, `OpenRouter`, `Ollama`, `Custom OpenAI`) stored strictly in `sessionStorage`/`localStorage` (sent only in `X-Forma-Api-Key`, never written to disk) with `1×` QuickJS repair retry and `$0` Local Mode fallback, protected by per-boot `X-Forma-Session` CSRF tokens and a serial mutation mutex.
- **Cloud-Built Native Rust Desktop Engines (`engine/`):**
  - **Forma Slides (`engine/slides/`):** Hardware-accelerated Skia canvas (`forma-slides.exe` + `forma-slides-cli.exe`), built on `windows-latest` via [`.github/workflows/build-slides-engine.yml`](.github/workflows/build-slides-engine.yml).
  - **Forma Sheets (`engine/sheets/`):** Forked MIT/Apache-2.0 GridCraft desktop spreadsheet + formula oracle (`forma-sheets.exe` + `forma-sheets-cli.exe`), built on `windows-latest` via [`.github/workflows/build-sheets-engine.yml`](.github/workflows/build-sheets-engine.yml) (with an MIT `exceljs` `static-fallback` mode when local binaries are absent).

---

## Installation, CLI & Platform Support

### Prerequisites
- **Node.js** `>= 22.18` (or `24 LTS`) + **pnpm**

| Platform | What Runs Natively | Desktop / Renderer / Oracle |
| :--- | :--- | :--- |
| **macOS & Linux** | Full TypeScript brain, QuickJS sandbox, 2-tool `forma` MCP server, CLI `.pptx`/`.xlsx` export, `forma sync`, SVG fallbacks, and Unified Hub Studio | Full browser & `.pptx`/`.xlsx` workflow without `.exe` binaries (`exceljs` `static-fallback`) |
| **Windows** | Everything above **plus** native Skia slide & GridCraft spreadsheet apps | Download artifacts from [`build-slides-engine.yml`](.github/workflows/build-slides-engine.yml) into `engine/slides/` and [`build-sheets-engine.yml`](.github/workflows/build-sheets-engine.yml) into `engine/sheets/` |

### Install, Build & Test

```bash
cd mcp
pnpm install
pnpm build
pnpm vitest run --no-file-parallelism
```

### `forma` CLI v0.3 Examples

Run via `node mcp/dist/cli/index.js ...` (or `pnpm --dir mcp forma ...`):

```bash
# Initialize a linked Suite workspace (project.forma.json + sheets/ + slides/)
node mcp/dist/cli/index.js init --type project my-suite --combo emerald-executive

# Sheets lifecycle: init, build, restyle (respects lockedRanges), audit formulas, eval, diff
node mcp/dist/cli/index.js sheets build my-suite/sheets/model.forma.json -o my-suite/exports/model.xlsx
node mcp/dist/cli/index.js sheets audit my-suite/exports/model.xlsx --json
node mcp/dist/cli/index.js sheets restyle my-suite/sheets/model.forma.json --combo wall-street-model

# Propagate updated spreadsheet assumptions -> project.forma.json -> unlocked Slides (.pptx)
node mcp/dist/cli/index.js sync my-suite --json

# Slides & Sheets diff (verifies 0-byte-diff on locked slides AND locked workbook cell ranges)
node mcp/dist/cli/index.js slides diff v1.pptx v2.pptx
node mcp/dist/cli/index.js diff --xlsx v1.xlsx v2.xlsx --locked-ranges Assumptions!B2:B5 --json

# Launch Unified Browser Hub Studio + daemon for a Suite project
node mcp/dist/cli/index.js serve -p my-suite/project.forma.json --port 4173

# Run v0.2 Slides 3-track benchmark OR v0.3 Benchmark 07 Suite Model Sync
node mcp/dist/cli/index.js bench --suite benchmarks
node mcp/dist/cli/index.js bench --suite benchmarks/bench-07-suite-model-sync --json
```

---

## Repository Layout

```text
Forma/
├── AGENTS.md                           # Hard engineering guardrails (8 GB rule, erasable TS, MIT purity, OOXML safety)
├── FORMA_SPEC.md                       # Core slide architecture & blueprint model
├── spec/
│   ├── v0.2-upgrade.md                 # Forma v0.2 Slides specification
│   ├── v0.3-suite-and-sheets.md        # Forma v0.3 Suite & Sheets specification
│   ├── forma-tokens.json               # Locked Warm Paper & Ink + Obsidian Studio tokens
│   └── forma-suite-tokens.json         # Suite per-app accent tokens (Coral Slides, Emerald Sheets)
├── STATUS.md                           # Rolling milestone & verification log
├── LICENSE                             # MIT License
├── NOTICE                              # Attributions (DeckCraft, GridCraft, Lucide, fonts, npm deps)
├── opencode.json                       # Reference OpenCode local MCP configuration
├── .github/workflows/
│   ├── ci.yml                          # Build + Vitest + regression lock + strict-oracle acceptance gate
│   ├── build-slides-engine.yml         # Cloud Windows Rust build -> forma-slides*.exe
│   └── build-sheets-engine.yml         # Cloud Windows Rust build (GridCraft) -> forma-sheets*.exe
├── apps/browser/                       # Unified Forma Hub (44px Rail, Slides Studio, Sheets Studio, Links Drawer)
├── skills/
│   ├── forma-slides/SKILL.md           # Forma Slides 1-turn execution guide
│   ├── forma-sheets/SKILL.md           # Forma Sheets guardrails guide
│   └── forma-suite/SKILL.md            # Cross-app project + links guide
├── assets/
│   ├── brand/{forma,slides,sheets}/    # Official brand logos, forma-icon-hires.png & drop-in icons
│   ├── benchmarks/                     # 1st & 2nd Official 3-way scorecard PNGs
│   ├── showcase/                       # Side-by-side Slides & Sheets comparison PNGs + Studio screenshot
│   └── fonts/                          # Bundled Inter v4.1, Inter Tight, IBM Plex Serif/Sans/Mono, Carlito & Arimo TTFs
├── demo-deck/                          # Golden v0.1 animated 8-slide PPTX regression baseline
├── benchmarks/
│   ├── 1st Official/                   # Verified 3-way pitch benchmark (Forma v0.2 vs Manus 2.0 vs Gemini)
│   ├── 2nd Official/                   # Verified 3-way linked SaaS model + deck benchmark (Forma v0.4 vs Gemini vs Manus 2.0)
│   ├── bench-07-suite-model-sync/      # Verified v0.3 3-tab SaaS model + 6-slide reactive sync proof
│   ├── Benchmark Sheets/               # OpenCode v0.3 forensic friction report driving v0.3.1
│   └── lock-slides-regression.mjs      # v0.2 Slides artifact & test regression lock verifier
├── engine/
│   ├── slides/                         # Cloud-built forma-slides.exe + forma-slides-cli.exe drop-in target
│   ├── slides-src/                     # Rebranded DeckCraft Rust workspace
│   ├── sheets/                         # Cloud-built forma-sheets.exe + forma-sheets-cli.exe drop-in target
│   └── sheets-patch/                   # Surgical CI icon & string rebrand scripts for GridCraft
└── mcp/                                # TypeScript Brain & Runtime
    ├── src/core/shared/                # project.forma.json, forma.links SHA-256 bus, font metrics, engine resolution
    ├── src/core/sheets/                # @ semantic-refs, layout, compiler, linter, ooxml-charts, exceljs/GridCraft adapter
    ├── src/core/slides/                # normalizer, archetypes (12x6 canvas), shapes/{svg,diagrams,bento,lucide}, ooxml-motion, adapter
    ├── src/sandbox/                    # 32 MB quickjs-emscripten synchronous isolate
    ├── src/mcp/                        # Zero-archaeology describe()/execute() MCP server & pre-flight guard
    ├── src/daemon/                     # Unified warm HTTP/WS Studio daemon & AI Director
    ├── src/cli/                        # forma init / build / restyle / sync / diff / bench / serve
    └── src/__tests__/                  # 23 Vitest suites (89 tests) incl. phase12-studio-v05 & phase13-v052-hardening
```

---

## Acknowledgments & Third-Party Licenses

Forma is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for full attributions covering:
- **ArtCraft DeckCraft / [`storytold/craft-libs`](https://github.com/storytold/craft-libs)** (`engine/slides-src/`, MIT OR Apache-2.0)
- **ArtCraft GridCraft / [`storytold/gridcraft`](https://github.com/storytold/gridcraft)** (Forma Sheets engine oracle & desktop shell built in CI, MIT OR Apache-2.0)
- **Lucide Icons** (ISC License, [`mcp/src/core/slides/shapes/lucide.ts`](mcp/src/core/slides/shapes/lucide.ts))
- **Inter**, **Inter Tight**, **IBM Plex Serif**, **IBM Plex Sans**, **IBM Plex Mono**, **Carlito** (SIL OFL 1.1), and **Arimo** (Apache-2.0) fonts
- **QuickJS / `quickjs-emscripten`**, `opentype.js`, `PptxGenJS`, `exceljs` (MIT), `fflate`, `fast-xml-parser`, `officeparser`, and `@modelcontextprotocol/sdk`
