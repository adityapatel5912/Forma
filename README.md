<p align="center">
  <img src="assets/logo.png" width="84" alt="Forma logo" />
</p>

<h1 align="center">Forma</h1>

<p align="center">
  <strong>AI-agent-native office files that humans can still edit.</strong><br/>
  Starting with <strong>Forma Slides (v0.2)</strong> — a deterministic TypeScript + QuickJS presentation compiler paired with an Editorial Browser Studio and a native Rust/Skia desktop engine.
</p>

<p align="center">
  <a href="https://github.com/adityapatel5912/Forma/actions/workflows/build-engine.yml">
    <img alt="Build Forma Engine" src="https://github.com/adityapatel5912/Forma/actions/workflows/build-engine.yml/badge.svg" />
  </a>
  <img alt="Version: v0.2" src="https://img.shields.io/badge/release-v0.2-E84D37" />
  <img alt="Vitest: 20/20 passing" src="https://img.shields.io/badge/vitest-20%2F20%20passing-16A34A" />
  <img alt="Node: >=22.18" src="https://img.shields.io/badge/node-%3E%3D22.18-339933" />
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-111214" /></a>
</p>

<p align="center">
  <img src="assets/banner.png" alt="Forma banner" width="100%" />
</p>

---

## Forma Suite Status

Forma is an **AI-agent-native Office suite** sharing one Git-friendly blueprint model, deterministic geometry solvers, and host-enforced human locks:

| Module | Status | Scope & Capabilities |
| :--- | :--- | :--- |
| **Forma Slides** | **v0.2 (Live)** | Deterministic `.pptx` compiler, 8 glued `<p:cxnSp>` diagrams, 150+ `<a:custGeom>` Lucide vectors, `p159:morph` motion, Browser Studio & Rust/Skia desktop viewer |
| **Forma Sheets** | **v0.1 (Next)** | Formula-verified `.xlsx` engine + `forma.links` live data sync from spreadsheet cells directly into Slides charts & KPI cards |
| **Forma Docs** | **Planned** | Pagination-linted `.docx` / `.pdf` briefs synchronized to the same project sources and design tokens |

---

## Why Forma?

Raw LLM slide scripts break in three predictable ways: **overlapping or clipped text**, **unattached fake arrow lines**, and **zero native animations**—while overwriting human edits on every follow-up turn.

Forma separates **semantic intent** (written once in ~15 lines of TypeScript) from **deterministic OOXML geometry & playback** (`opentype.js` glyph measurement, glued PowerPoint `<p:cxnSp>` connectors, native `<a:custGeom>` vectors, and `p159:morph` transitions), enforced inside a 32 MB QuickJS WASM sandbox with host-side `lockedByHuman` and `passthrough` XML protection.

---

## Verified 3-Way Benchmark: Forma v0.2 vs Manus 2.0 vs Gemini (`gslides`)

In [Benchmark 06](benchmarks/bench-06-investor-3way/comparison.md), all three platforms received the identical 10-slide Series Seed pitch brief (**Turn 1: Create**) followed by a surgical investor revision locking Slides 1 & 5, switching to a dark palette, and updating Q4 ARR (`$6.4M → $7.2M`) (**Turn 2: Iterate**).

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

> **Methodology (2026-12-09):** OpenCode (`MiniMax M4 High`) via Forma `execute()` MCP (`opencode.json`), Manus 2.0 autonomous sandbox (excluding manual Turn 1 clarification pause for strict fairness: `8m 21s + 5m 22s` active work), and Gemini with Google Slides (`gslides`). Full decks, JSON logs, and unzipped audits live in [`benchmarks/bench-06-investor-3way/`](benchmarks/bench-06-investor-3way/comparison.md).

---

## 1-Turn Code Mode Ergonomics

Instead of calling 40 coordinate-tweaking tools, an AI agent executes **one synchronous script** inside Forma's 32 MB QuickJS sandbox:

```ts
forma.createDeck({
  title: "Forma — Series Seed Pitch",
  combo: "swiss-keynote", // 4D preset: palette + type + shape + Keynote motion
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Forma", subtitle: "Deterministic Office Engine" } },
    {
      id: "s02",
      archetype: "bento",
      slots: {
        heading: "Traction & Speed",
        blocks: [
          { colSpan: 4, rowSpan: 1, kind: "metric", label: "Warm Compile", value: "84ms", delta: "0 retries", icon: "zap" },
          { colSpan: 8, rowSpan: 1, kind: "chart", title: "ARR ($M)", chart: { type: "bar", labels: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "ARR", values: [0.4, 1.2, 2.9, 7.2] }] } },
        ],
      },
    },
    {
      id: "s03",
      archetype: "diagram",
      slots: {
        heading: "Brain & Body",
        diagramType: "architecture",
        nodes: [
          { id: "mcp", label: "MCP Agent", icon: "terminal", morphKey: "mcp" },
          { id: "core", label: "TS Core", sublabel: "QuickJS + OOXML", icon: "cpu", highlight: true, morphKey: "core" },
          { id: "ppt", label: "PowerPoint", icon: "file-check", morphKey: "ppt" },
        ],
        edges: [{ from: "mcp", to: "core" }, { from: "core", to: "ppt" }],
      },
    },
  ],
});
forma.morphFrom("s03", { heading: "Zero-Repair OOXML Deep Dive" }); // auto-prefixes !!forma_ keys + p159:morph
forma.lockSlide("s01"); // Host-enforced 0-byte-diff protection across all future agent edits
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

> Agent instructions live in [`skills/forma-slides/SKILL.md`](skills/forma-slides/SKILL.md) (`~307` tokens) and are embedded directly in the MCP server instructions.

---

## Browser Studio & Native Rust Desktop App

<p align="center">
  <img src="assets/showcase/browser-studio.png" alt="Forma v0.2 Browser Studio showing 3-pane workspace, Morph filmstrip badge, and Editorial AI Director" width="100%" />
</p>

- **3-Pane Editorial Studio (`apps/browser/`):** **Warm Paper & Ink** light chrome (`#FAF9F6` / `#F3F1EC` dot-grid / `#E84D37` coral / `#C9A961` gold locks) plus **Obsidian** dark toggle backed by [`spec/forma-tokens.json`](spec/forma-tokens.json).
- **Editorial AI Director:** Structured Execution Cards with 1-click **Revert**, live 4-step progress bar, `@context` composer chips, and canvas-anchored **`Ctrl+K`** floating prompt popover.
- **Live Motion & Morph:** Interactive **Motion Scrubber**, vertical coral **`↕ Morph`** filmstrip badges, and hover-preview **2×4 Combo Gallery** across all 8 presets (`swiss-keynote`, `obsidian-architect`, `boardroom-editorial`, `venture-pitch`, `academic-clarity`, `blueprint-spec`, `minimal-story`, `data-warroom`).
- **Native Rust Desktop (`engine/`):** Hardware-accelerated Skia canvas (`forma.exe`) and headless PNG renderer (`forma-cli.exe`), compiled in the cloud on `windows-latest` via [`.github/workflows/build-engine.yml`](.github/workflows/build-engine.yml).

---

## Installation, CLI & Platform Support

### Prerequisites
- **Node.js** `>= 22.18` (or `24 LTS`) + **pnpm**

| Platform | What Runs Natively | Desktop / PNG Renderer |
| :--- | :--- | :--- |
| **macOS & Linux** | Full TypeScript brain, QuickJS sandbox, `forma` MCP server, CLI `.pptx` export, SVG fallbacks, and Browser Studio (`forma serve`) | Full browser & `.pptx` workflow without `.exe` binaries |
| **Windows** | Everything above **plus** native desktop editor & Skia slide rendering | Download `forma.exe` / `forma-cli.exe` from GitHub Releases or [Cloud Rust Build](.github/workflows/build-engine.yml) artifacts into `engine/` |

### Install, Build & Test

```bash
cd mcp
pnpm install
pnpm build
pnpm test
```

### `forma` CLI Examples

Run via `pnpm forma ...` inside `mcp/` (or `pnpm --dir mcp forma ...` from the repo root), or link the `"bin"` entry globally once with `cd mcp && npm link`:

```bash
# Show CLI commands
pnpm --dir mcp forma --help

# Initialize a v0.2 workspace with a 4D Combo Preset
pnpm --dir mcp forma init my-deck --combo swiss-keynote

# Build OOXML-validated .pptx with telemetry (slides · ms · overflows · heals)
pnpm --dir mcp forma build benchmarks/bench-06-investor-3way/opencode-forma/deck.forma.json -o out.pptx

# Non-destructive restyle (skips lockedByHuman & passthrough corporate slides)
pnpm --dir mcp forma restyle my-deck --combo obsidian-architect -o dark.pptx

# Diff two .pptx exports to prove 0-byte changes on locked/passthrough slides
pnpm --dir mcp forma diff out.pptx dark.pptx

# Render PNG previews (uses engine/forma-cli.exe on Windows, pure-TS SVG fallback elsewhere)
pnpm --dir mcp forma preview out.pptx --slides 1,3,6 --png

# Launch Browser Studio + Editorial AI Director daemon
pnpm --dir mcp forma serve -d benchmarks/bench-06-investor-3way/opencode-forma --port 4173

# Run the 3-track A/B + 50-prompt regression suite
pnpm --dir mcp forma bench --suite benchmarks
```

---

## Repository Layout

```text
Forma/
├── AGENTS.md                        # Hard engineering guardrails (erasable TS, sync sandbox, OOXML safety)
├── FORMA_SPEC.md                    # Core architecture specification & slide blueprint model
├── spec/
│   ├── v0.2-upgrade.md              # Forma v0.2 upgrade specification
│   └── forma-tokens.json            # Unified Warm Paper & Ink + Obsidian Studio design tokens
├── STATUS.md                        # Milestone & verification log
├── LICENSE                          # MIT License
├── NOTICE                           # Third-party software & font attribution notices
├── opencode.json                    # Reference OpenCode local MCP configuration
├── .github/workflows/
│   └── build-engine.yml             # Cloud Windows Rust build for forma.exe / forma-cli.exe
├── apps/browser/                    # React + Vite 3-Pane Browser Studio & Editorial AI Director
├── skills/forma-slides/SKILL.md     # <=350-token 1-turn agent execution skill
├── benchmarks/
│   ├── bench-06-investor-3way/      # Verified 3-way pitch benchmark (Forma vs Manus 2.0 vs Gemini)
│   └── ...                          # 50-prompt regression & baseline telemetry
├── assets/
│   ├── benchmarks/                  # Bench-06 speed & OOXML scorecard visual
│   ├── showcase/                    # Bench-06 side-by-side renders & Browser Studio screenshot
│   └── fonts/                       # Bundled Carlito & Arimo TTF metrics for opentype.js
├── demo-deck/                       # Golden v0.1 animated showcase deck
├── engine/                          # Native Rust Skia desktop & CLI engine workspace
└── mcp/                             # TypeScript Brain: QuickJS sandbox, MCP server, CLI, Studio server & Vitest
```

---

## Acknowledgments & Third-Party Licenses

Forma is released under the [MIT License](LICENSE). See [NOTICE](NOTICE) for full attributions covering:
- **ArtCraft DeckCraft / [`storytold/craft-libs`](https://github.com/storytold/craft-libs)** (`engine/`, MIT OR Apache-2.0)
- **Lucide Icons** (ISC License, [`mcp/src/core/shapes/lucide.ts`](mcp/src/core/shapes/lucide.ts))
- **Inter** (SIL OFL 1.1), **Carlito** (SIL OFL 1.1), and **Arimo** (Apache-2.0) fonts
- **QuickJS / `quickjs-emscripten`**, `opentype.js`, `PptxGenJS`, `fflate`, `fast-xml-parser`, `officeparser`, and `@modelcontextprotocol/sdk`
