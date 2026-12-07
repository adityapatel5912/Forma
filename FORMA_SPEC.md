# Forma: Master Engineering & MVP Blueprint (`FORMA_SPEC.md`)

**Forma** is a standalone, AI-agent-native and human-usable presentation platform (**Slides-first MVP**; Docs and Sheets strictly deferred to Phase 3+). It combines a **lightweight TypeScript brain** (deterministic layout math, overflow linter, single-tool Code Mode MCP, and PowerPoint animation safety) with a **pre-built DeckCraft Rust engine** (handling full PowerPoint rendering, desktop editing, and `.pptx` playback) inside one unified repository.

---

## 1. Core Positioning & Non-Negotiable Constraints

* **The Split (Body vs. Brain):**
  * **DeckCraft (Rust — The Body):** Provides the real PowerPoint-grade desktop editor, slide canvas, and headless CLI (`deckcraft-cli.exe`). Used strictly as a **pre-built executable** on local machines.
  * **Forma (TypeScript — The Brain):** Owns the `.forma.json` blueprint format, 8 strict slide archetypes, math-based text-overflow linter, single-tool `execute(code)` MCP server, human slide locks, brand theme sync, and PowerPoint XML animation/splicing fallback.

* **Zero Vendor Lock-In:** Fork ArtCraft's open-source DeckCraft repository (dual-licensed **MIT OR Apache-2.0**) and pin a working release binary. Even if upstream disappears, Forma stays 100% functional forever. Before any public launch, remove all ArtCraft trademarks/logos while retaining required `LICENSE` and `NOTICE` attributions.
* **Hardware Guardrail (8 GB RAM Windows PC):**
  * **Never run `cargo build` locally** during daily development. Running a compiled Rust `.exe` uses minimal RAM; compiling Rust from source spikes CPU and memory past 8 GB. Any future Rust edits (such as rebranding to Forma) must compile in the cloud via **GitHub Actions**.
  * Keep the TypeScript workspace flat and lean (`Node 22.18+ / 24 LTS`, `pnpm`). No Turborepo/Nx daemons or multi-package parallel `tsc --watch` processes.

* **Two-Environment Workflow (AI Studio Neon + Local Antigravity Hydrogen):**
  * All TypeScript engine logic communicates with DeckCraft through a single `DeckEngineAdapter` interface.
  * **Google AI Studio (Neon)** builds and tests core TypeScript modules using a lightweight mock/pure-TS adapter and syncs via **two-way GitHub sync**.
  * **Local Antigravity (Hydrogen)** pulls commits on Windows, binds the real `deckcraft-cli.exe`, runs the local `stdio` MCP server, and verifies exported `.pptx` files directly in desktop Microsoft PowerPoint.

* **Target MVP Timeline:** 3 weeks (Slides-first).

---

## 2. Repository Structure

Keep everything inside one clean `forma/` repository with strict boundaries between the pre-built binary, optional Rust source, and daily TypeScript code:

```text
forma/
├── FORMA_SPEC.md               # This file (single source of truth)
├── AGENTS.md                   # Hard guardrails for Neon (AI Studio) & Hydrogen (Antigravity)
├── STATUS.md                   # Short rolling log of completed milestones & active blockers
├── .github/
│   └── workflows/
│       └── build-engine.yml    # Cloud Rust build (compiles forked DeckCraft .exe on GitHub)
├── engine/                     # Pre-built deckcraft-cli.exe + DeckCraft desktop binary (gitignored or release-pinned)
├── deckcraft-src/              # Optional forked Rust source (untouched during daily TS work)
├── assets/
│   ├── fonts/                  # Bundled metric-equivalent fonts: Carlito (Calibri) & Arimo (Arial)
│   └── ground-truth/           # 1 real unzipped slide1.xml exported from Microsoft PowerPoint
├── mcp/                        # Daily TypeScript workspace (strictly isolated engine + MCP + CLI)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── core/               # 100% pure TS (zero React/DOM imports; safe for AI Studio & Node)
│       │   ├── schema.ts       # Zod schemas for deck.forma.json, themes, archetypes, motion
│       │   ├── linter.ts       # opentype.js glyph measurement + 3-tier auto-fit + contrast check
│       │   ├── archetypes.ts   # 8 deterministic slide layout builders (intent -> exact geometry)
│       │   ├── adapter.ts      # DeckEngineAdapter interface (DeckCraft CLI + Mock/TS fallback)
│       │   ├── ooxml-motion.ts # cNvPr/@id dedup + validated ECMA-376 <p:timing> injector
│       │   ├── splicer.ts      # fflate OOXML merger (passthrough + native slides + theme1.xml sync)
│       │   ├── ingest.ts       # One-way source text extraction (.md, .txt, .docx, text .pdf)
│       │   └── sdk.ts          # Synchronous @forma/sdk surface exposed to agents
│       ├── sandbox/
│       │   └── executor.ts     # stripTypeScriptTypes + QuickJS WASM (32 MB cap, sync-only, rollback)
│       ├── mcp/
│       │   └── server.ts       # Thin ~150-line stdio MCP server exposing 1 tool: execute(code)
│       ├── cli/
│       │   └── index.ts        # Direct `forma` CLI for terminal agents & quick local testing
│       └── studio/             # Optional lightweight React + Vite inspector (slot form, linter, locks)
└── benchmarks/                 # 50-prompt test harness measuring defects, PowerPoint opens, tokens & speed
```

---

## 3. Canonical Data Model (`deck.forma.json`)

For v1, **do not zip the workspace into a binary `.forma` container**. Store every project as a Git-friendly directory containing `deck.forma.json` plus a hidden `.forma-cache/` folder (holding original unpacked OOXML whenever a user imports an existing `.pptx`).

### Hybrid Slide Modes

Every slide operates in one of two explicit modes so Forma never destroys complex corporate decks:

1. **`mode: "passthrough"` (Untouched Legacy Slides):** Preserves original `slideN.xml`, relationships, and media 100% intact. Supports optional safe text-only swaps inside existing `<a:t>` runs without touching geometry. Can be upgraded on demand via **"Remaster Slide"**.
2. **`mode: "native"` (AI-Built or Remastered Slides):** Strictly driven by Forma's 8 semantic archetypes, shared `theme` tokens, deterministic coordinates, and named PowerPoint animations.

### Reference Schema (`deck.forma.json`)

```json
{
  "version": "1.0",
  "meta": {
    "title": "Q4 Executive Review",
    "aspectRatio": "16:9",
    "sourcePptxCache": ".forma-cache/base-deck"
  },
  "theme": {
    "source": "extracted-theme1.xml",
    "fontFamily": "Carlito",
    "colors": {
      "background": "#0E0E10",
      "surface": "#18181B",
      "primary": "#00E5FF",
      "accent": "#C9A961",
      "textPrimary": "#F4F4F5",
      "textMuted": "#A1A1AA"
    },
    "typeScalePt": {
      "display": 36,
      "heading": 24,
      "body": 20,
      "bodyMin": 18,
      "caption": 14
    }
  },
  "slides": [
    {
      "id": "s01",
      "mode": "passthrough",
      "lockedByHuman": true,
      "sourceSlidePath": "ppt/slides/slide1.xml",
      "textOverrides": []
    },
    {
      "id": "s02",
      "mode": "native",
      "lockedByHuman": false,
      "archetype": "metric-cards",
      "slots": {
        "heading": "Q4 Revenue Acceleration",
        "cards": [
          { "label": "ARR", "value": "$4.2M", "delta": "+38% YoY" },
          { "label": "Net Retention", "value": "124%", "delta": "+6 pts" },
          { "label": "Payback", "value": "7.4 mo", "delta": "-2.1 mo" }
        ]
      },
      "motion": {
        "transition": "fade",
        "steps": [
          { "target": "heading", "preset": "appear", "trigger": "with-previous" },
          { "target": "cards", "preset": "fly_in", "trigger": "stagger", "delayMs": 150 }
        ]
      }
    }
  ]
}
```

---

## 4. Deterministic Polish Engine & PowerPoint Motion

This layer is Forma's product moat: AI agents supply **structured content and intent**, never raw `x, y, width, height` coordinates or XML.

### A. The 8 Strict v1 Slide Archetypes

1. `title` — Cover slide (title, subtitle, presenter/date footer).
2. `agenda` — Numbered section roadmap (3–6 items).
3. `two-column` — Side-by-side structured comparison or narrative + bullets.
4. `metric-cards` — 2–4 KPI callout cards with large figures and delta badges.
5. `comparison` — Structured feature/option matrix table.
6. `timeline` — 3–5 chronological horizontal milestones.
7. `chart-takeaway` — Structured bar/line data chart paired with key executive takeaway bullets.
8. `quote` — High-impact pull quote with attribution.

### B. Zero-Vision Text Measurement & 3-Tier Auto-Fit (Under 50 ms)

Competitors burn 8–20 seconds per slide on screenshot + Vision LLM loops. Forma catches overflow mathematically in Node:

* **Metric-Compatible Bundled Fonts:** Bundle open-source `Carlito` (exact glyph widths of Microsoft `Calibri`) and `Arimo` (exact glyph widths of `Arial`).
* **Exact Measurement:** Compute glyph advance widths with `opentype.js`, subtract PowerPoint's default internal cell padding (`0.1 in` / `91440` EMUs per side), and add a **12%–15% vertical safety buffer**.
* **WCAG Contrast Check:** Reject foreground/background pairs below **4.5:1** contrast ratio (`3:1` for large display headings).
* **3-Tier Fallback Logic:**
  1. **Tier 1:** Render using the standard `theme.typeScalePt.body` token (e.g., `20pt`).
  2. **Tier 2:** If calculated text height overflows by **at most 18%**, automatically step down to `bodyMin` (e.g., `18pt`) and tighten vertical spacing.
  3. **Tier 3:** If text still overflows, reject the transaction and return a structured error with exact character budgets (e.g., `Slide s03 slot "col_left.body" overflows by 94 chars at 18pt; max allowed is ~260 chars`).

### C. Dual-Path Animations & The 3 Mandatory OOXML Fixes

* **v1 Guaranteed PowerPoint Presets:** `appear` (1 ms `p:set`), `fade`, `wipe`, `fly_in`, plus `stagger_bullets` (paragraph-by-paragraph reveal).
* **Execution Strategy:**
  1. **Primary (`deckcraft-cli`):** Map presets directly to DeckCraft CLI animation/transition commands whenever supported.
  2. **Fallback (`ooxml-motion.ts`):** For any animation not exposed by `deckcraft-cli` (or when exporting via pure TS inside AI Studio), compile slide shapes with deterministic element names (`forma_s02_card_01`) and inject validated ECMA-376 `<p:timing>` XML post-export.

* **Mandatory OOXML Patches (Must Implement Before Week 1 Ends):**
  1. **Deduplicate `p:cNvPr/@id`:** Standard JS generators (like `PptxGenJS`) use separate counters for tables and shapes, creating colliding IDs on slides like `comparison`. Before writing `<p:timing>`, normalize every `p:cNvPr/@id` inside `p:spTree` to strictly unique sequential integers starting at `2` (leaving `1` for the root group `p:nvGrpSpPr`), then map `cNvPr@name` to `cNvPr@id` for `p:spTgt@spid`.
  2. **Strict ECMA-376 Element Ordering:** Enforce exact child sequence inside `slideN.xml`: `p:cSld` -> `p:clrMapOvr` -> `p:transition` -> `p:timing` -> `p:extLst`. Maintain sequential unique `<p:cTn id="1..N">` counters. Emit `<p:bldLst>` **only** for paragraph-animated text (`stagger_bullets`), never on images or grouped shapes.
  3. **Safe `fflate` Splicer Collisions (When Merging With Imported Corporate `.pptx`):**
     * Prefix all newly generated media/chart assets with `forma_` (e.g., `media/forma_s03_img1.png`) and rewrite their `.rels` targets so original deck media is never overwritten.
     * Point all `native` slides to a guaranteed blank `slideLayout` inside the archive so corporate footers or placeholders on `slideLayout1.xml` do not bleed through.
     * Allocate new `p:sldId/@id` values in `ppt/presentation.xml` starting at `Math.max(256, maxExistingId + 1)`.

---

## 5. Single-Tool Code Mode MCP & Security Sandbox

### Why 1 Tool Instead of 100

Exposing dozens of individual MCP tools bloats context on every turn. Because `@forma/sdk` has fewer than 30 core methods, even a `search()` tool wastes an extra round-trip. Forma registers **exactly 1 MCP tool: `execute(code)`**, inlining a compact ~700-token TypeScript `.d.ts` contract directly inside the tool description so agents write complete multi-slide batch scripts on Turn 1.

### Inline SDK Contract (Given to Agents Inside `execute` Description)

```ts
// RULE: Use erasable TypeScript only (no enum, namespace, or import statements).
// All methods are synchronous. Changes commit atomically only if lint() passes.

declare const forma: {
  getOutline(): Array<{ id: string; mode: "passthrough" | "native"; lockedByHuman: boolean; archetype?: string; heading?: string }>;
  getTheme(): ThemeTokens;
  setTheme(patch: Partial<ThemeTokens>): void;

  addSlide(input: {
    id?: string;
    afterSlideId?: string;
    archetype: "title" | "agenda" | "two-column" | "metric-cards" | "comparison" | "timeline" | "chart-takeaway" | "quote";
    slots: Record<string, unknown>;
    motion?: SlideMotion;
  }): string;

  updateSlide(slideId: string, patch: { slots?: Record<string, unknown>; motion?: SlideMotion }): void;
  remasterSlide(passthroughSlideId: string, targetArchetype: string, slots: Record<string, unknown>, motion?: SlideMotion): void;
  reorderSlides(orderedIds: string[]): void;
  deleteSlide(slideId: string): void;

  getSourceMaterial(docName?: string): string; // Pre-extracted text from imported .md/.txt/.docx/.pdf
  lint(): { ok: boolean; errors: Array<{ slideId: string; slot: string; reason: string; maxChars?: number }> };
};
```

### 8 GB RAM-Safe Sandbox & Security Rules

* **No `node:vm` (insecure) and no `isolated-vm` (heavy Windows C++ builds).**
* **Two-Step Execution:**
  1. Strip TypeScript types on the host in sub-millisecond time via Node's built-in `module.stripTypeScriptTypes(code)`.
  2. Run the stripped JS inside a reusable **`quickjs-emscripten`** WASM context with `memoryLimitBytes: 32 * 1024 * 1024` (32 MB), a strict execution timeout (e.g., 2,000 ms), and **zero filesystem or network access**.

* **Strictly Synchronous Inside the Sandbox:** Load `deck.forma.json` and pre-extracted `officeparser` source text on the host *before* entering QuickJS. Expose only synchronous mutations inside QuickJS so you avoid heavy Asyncify WASM builds and async race conditions.
* **Atomic Rollback:** Deep-clone `deck.forma.json` in memory before calling `execute(code)`. Commit to disk and trigger async `.pptx` / `deckcraft-cli` build **only** if the script finishes cleanly and passes both Zod validation and `lint()`.
* **Host-Side Lock Enforcement:** Check `lockedByHuman === true` and `mode === "passthrough"` on the **host side** of the QuickJS bridge before applying any mutation—preventing prompt-injected scripts from overwriting protected slides.
* **Dual Entrypoint:** Expose the exact same engine over a thin ~150-line **stdio MCP server** (`mcp/src/mcp/server.ts`) and a direct **`forma` CLI** (`forma exec`, `forma build`, `forma import`, `forma lint`).

---

## 6. Cloud Rust Build Strategy (Protecting Your Laptop)

1. **Fork** ArtCraft's DeckCraft repository into your own GitHub account so you own a permanent snapshot.
2. **Download** the latest pre-built Windows release binary directly into `forma/engine/deckcraft-cli.exe` (and the DeckCraft desktop GUI binary) for immediate use.
3. **Only when you want to customize the Rust app** (for example, rebranding the window title/icons to **Forma** or adding a missing CLI flag): edit files in your forked `deckcraft-src/` and trigger a GitHub Actions workflow (`windows-latest` runner) that compiles the binary in the cloud and uploads `deckcraft-cli.exe` as a downloadable artifact.

---

## 7. Phased 3-Week Execution Roadmap

### Day 0: 30-Minute Local Sanity Check (Before Writing Any Code)

1. Download pre-built `deckcraft-cli.exe` into `forma/engine/` and run its `--help` / command list to document which slide and animation commands it natively supports.
2. Create one real 1-slide deck in desktop Microsoft PowerPoint containing **Appear**, **Fade**, **Wipe**, **Fly In**, and **bullet-by-bullet reveal**. Rename `.pptx` to `.zip`, extract `ppt/slides/slide1.xml`, and save it in `assets/ground-truth/slide1.xml` as exact XML ground truth for your coding agent.
3. Create the private GitHub repo `forma`, commit `FORMA_SPEC.md` and `AGENTS.md`, and connect two-way GitHub sync to Google AI Studio Build Mode (Neon).

### Week 1: Core Compiler, Linter & Animation Risk Spike

* **Deliverables:**
  * `schema.ts` (Zod schemas for `deck.forma.json`).
  * `linter.ts` (bundled `Carlito`/`Arimo` + `opentype.js` 3-tier auto-fit + WCAG contrast check).
  * First 3 archetypes (`title`, `two-column`, `metric-cards`).
  * `adapter.ts` + `ooxml-motion.ts` (with `p:cNvPr/@id` dedup and namespace-aware XML validation test).
  * `executor.ts` risk spike (confirm `module.stripTypeScriptTypes` + `quickjs-emscripten` 32 MB sync execution works cleanly on Windows Node 22.18+/24).

* **Exit Gate:** Export a 5-slide animated `.pptx` deck that opens in desktop Microsoft PowerPoint and DeckCraft with **zero repair dialogs**, working animations, and zero clipped text.

### Week 2: Single-Tool MCP, Hybrid `.pptx` Splicer & Source Ingest

* **Deliverables:**
  * Remaining 5 archetypes (`agenda`, `comparison`, `timeline`, `chart-takeaway`, `quote`).
  * Complete `mcp/server.ts` (`execute(code)` stdio MCP server with inline `.d.ts`, atomic rollback, host-side `lockedByHuman` protection) + `forma` CLI.
  * `splicer.ts` (`theme1.xml` color/font extractor + `fflate` slide merger with `forma_` media prefixing, blank layout routing, and `p:sldId/@id` allocation).
  * `ingest.ts` (one-way `.md`, `.txt`, `.docx`, text `.pdf` context extractor via `officeparser`).
  * Live binding to `forma/engine/deckcraft-cli.exe` (and `--connect` bridge to open DeckCraft desktop editor).

* **Exit Gate:** Connect Forma's local `stdio` MCP to Antigravity (`.agents/mcp_config.json`); import an existing corporate `.pptx` plus a `.pdf` brief, keep Slide 1 as `passthrough`, lock Slide 2, remaster Slide 3, add 4 new animated `native` slides, and verify zero corruption in desktop PowerPoint.

### Week 3: Inspector Studio & 50-Prompt Benchmark Proof

* **Deliverables:**
  * Lightweight `studio` UI (or DeckCraft live preview + compact web control panel): live slide preview, Linter Warning Inspector, structured side-panel slot editor, one-click `lockedByHuman` switches, and **"Remaster Slide"** button. (Strictly **no** freehand drag-and-drop canvas building in v1—DeckCraft handles full visual editing when needed.)
  * Automated benchmark runner in `benchmarks/`.

* **Exit Gate:** Run the 50-prompt messy-deck benchmark and log objective results against raw LLM `PptxGenJS` baselines.

---

## 8. Objective Benchmark Suite (The Moat Test)

Track these four metrics across 50 messy real-world prompts (dense text dumps, multi-metric reports, corporate deck updates) to prove Forma's advantage objectively:

| Benchmark Metric | Target | Baseline Comparison |
| --- | --- | --- |
| **Zero-Defect Visual Pass Rate** | **Greater than 98%** | Exported slides rendered to PNG show zero text clipping, zero overlapping bounding boxes, and WCAG AA contrast (at least `4.5:1`). |
| **PowerPoint Clean Open Rate** | **100%** | Every animated `.pptx` opens in desktop Microsoft PowerPoint with zero XML repair dialogs. |
| **10-Turn Surgical Edit Cost & Safety** | **80%–90% fewer tokens** | Cumulative tokens across 10 sequential edits vs. raw script/Computer Use, with **0 byte-diff** on `lockedByHuman` and `passthrough` slides. |
| **Self-Correction Latency** | **Less than 50 ms** | Local mathematical linter feedback loop vs. 8,000–20,000 ms screenshot + Vision LLM loops. |
