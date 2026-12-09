<p align="center">
  <img src="engine/assets/app-icon/forma-mark.svg" width="84" alt="Forma logo" />
</p>

<h1 align="center">Forma v0.2</h1>

<p align="center">
  <strong>AI-agent-native presentations that humans can actually edit.</strong><br/>
  A deterministic TypeScript + QuickJS presentation compiler paired with an Editorial Browser Studio and a native Rust/Skia desktop engine.
</p>

<p align="center">
  <img alt="Version: v0.2" src="https://img.shields.io/badge/release-v0.2-E84D37" />
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-111214" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Rust Engine" src="https://img.shields.io/badge/Rust-forma.exe-000000?logo=rust&logoColor=white" />
  <img alt="Tests: 20/20" src="https://img.shields.io/badge/vitest-20%2F20%20passing-16A34A" />
</p>

<p align="center">
  <img src="assets/banner.png" alt="Forma v0.2 banner" width="100%" />
</p>

---

## Why Forma?

Raw LLM slide scripts fail in three predictable ways: **overlapping or clipped text**, **unattached fake arrow lines**, and **zero native animations**—while overwriting human edits every time the AI runs again.

Forma solves this by separating **semantic intent** (what an agent writes in ~15 lines of TypeScript) from **deterministic OOXML geometry & playback** (`opentype.js` glyph measurement, glued PowerPoint `<p:cxnSp>` connectors, `<a:custGeom>` Lucide vectors, and `p159:morph` transitions).

---

## Verified 3-Way Benchmark: Forma v0.2 vs Manus 2.0 vs Gemini (`gslides`)

In [Benchmark 06](benchmarks/bench-06-investor-3way/comparison.md), all three systems received the exact same 10-slide Series Seed pitch brief (**Turn 1: Create**) followed by a surgical revision locking Slides 1 & 5, switching to a dark investor palette, and updating Q4 ARR (`$6.4M → $7.2M`) (**Turn 2: Iterate**).

<p align="center">
  <img src="assets/benchmarks/bench06-comparison.png" alt="Benchmark 06 3-Way Speed and OOXML Scorecard" width="100%" />
</p>

| Metric | **Gemini (`gslides`)** | **Manus 2.0 (Standalone)** | **OpenCode + Forma v0.2** |
| :--- | :--- | :--- | :--- |
| **Turn 1 Active Time** | ~10m (`~600 s`) | 8m 21s active *(17m 18s w/ pause)* | **65.81 s** (`1.91 s` Forma compile) |
| **Turn 2 Active Time** | 16m 03s (`963 s`, `15` calls) | 5m 22s active (`345 s` turn) | **52.98 s** (`0.22 s` Forma compile) |
| **Total Active Time** | ~26m (`1,563 s`) | 13m 43s (`823 s`) | **118.79 s (`6.9×` vs Manus, `13.2×` vs Gemini)** |
| **Tool Calls / Retries** | Sequential API edits (`15` T2) | Multi-script + PNG review loop | **2 MCP calls total · `0` retries** |
| **Glued Connectors (`<a:stCxn>`)** | `0 / 47` glued | `0` glued (`0 <p:cxnSp>`) | **`12 / 12` (`100%` truly glued `<p:cxnSp>`)** |
| **Native Excel Charts** | `0` *(static PNG / shapes)* | `2` *(black text unreadable on dark S2)* | **`2 / 2` native high-contrast charts** |
| **Vector Icons (`<a:custGeom>`)** | `0` (`9` raster PNGs) | `0` (`4` raster `<p:pic>` PNGs) | **`22` native `<a:custGeom>` vectors (`0` PNGs)** |
| **Animations & Morph** | `0 / 10` slides | `0 / 10` slides | **`10 / 10` animated (`121` shapes) + `p159:morph`** |
| **Locked Slides (`s01`, `s05`)** | Visual match | PNG pixel-identical | **Byte-identical (`7,331 B` & `43,814 B`)** |
| **Export Size (`v2.pptx`)** | `1,791 KB` | `886 KB` | **`69.5 KB`** |

> Full unzipped `.pptx` artifacts and telemetry live in [`benchmarks/bench-06-investor-3way/`](benchmarks/bench-06-investor-3way/comparison.md).

---

## How We Built It (Brain & Body Architecture)

```text
┌───────────────────────────── Forma v0.2 ──────────────────────────────┐
│                                                                       │
│  AI Coding Agent (OpenCode / Cursor / Claude Code)                    │
│       │  single MCP tool: execute(code) · <= 800-token contract       │
│       ▼                                                               │
│  ┌────────────────────── TypeScript Brain (mcp/) ──────────────────┐  │
│  │ • Warm Daemon (`quickjs-emscripten` 32 MB WASM, atomic rollback)│  │
│  │ • Forgiving Normalizer + 4-Stage Auto-Heal (`opentype.js`)      │  │
│  │ • 8 4D Combos + Variety Enforcer + 12-Col Bento Grid            │  │
│  │ • 8 Glued Diagram Solvers (`<p:cxnSp>`) + 150+ Lucide Vectors   │  │
│  │ • Keynote `<p:timing>` + `p159:morph` + Strict ECMA-376 Checker │  │
│  └───────────────┬─────────────────────────────┬───────────────────┘  │
│                  │                             │                      │
│                  ▼                             ▼                      │
│   Browser Studio (`apps/browser/`)    Native Rust Body (`engine/`)    │
│   • Editorial AI Director & `@ctx`    • `forma.exe` (Skia UI)         │
│   • `Ctrl+K` Bar & Motion Scrubber    • `forma-cli.exe` PNG renderer  │
│   • `2×4` Combo Gallery Preview       • Cloud-built on `windows-latest`│
└───────────────────────────────────────────────────────────────────────┘
```

### Key v0.2 Capabilities
- **1-Turn Warm MCP Runtime:** Pre-loads `Inter`, `Carlito`, and `Arimo` font buffers, 150+ Lucide SVG paths, all 8 Combos, and the QuickJS WASM module once at boot (`~84 ms` warm 8-slide compile).
- **8 4D Combo Presets:** `swiss-keynote` (default), `obsidian-architect`, `boardroom-editorial`, `venture-pitch`, `academic-clarity`, `blueprint-spec`, `minimal-story`, and `data-warroom` — binding palette, typography, card geometry, pacing, and motion choreography.
- **Shape Moat:** All 8 diagram types (`flow`, `architecture` topological DAG + `bentConnector3` elbows, `cycle`, `funnel`, `hub-spoke`, `matrix2x2`, `chevron-process`, `layered-stack`), 12-column Bento grid (`resolveCollisions()`), and inline `<a:custGeom>` vectors with zero PNG icon fallbacks.
- **Keynote-Grade Choreography & Morph:** Auto-sequenced 3-beat slide timing (header/chrome → atomic staggered card/node groups → outward directional connector wipes) + `morphFrom(sourceSlideId, overrides)` (`!!forma_` shape matching + `p159:morph`).
- **Hybrid Modes & Host Locks:** Protect finalized slides (`lockedByHuman`) and imported corporate slides (`mode: "passthrough"`) on the host side of the sandbox bridge with verified 0-byte-diff splicing.
- **Unified Studio & Desktop UI:** Light-first **Warm Paper & Ink** (`#F3F1EC` / `#FAF9F6` / `#E84D37` coral / `#C9A961` gold lock) + **Obsidian Studio** dark mode shared via `spec/forma-tokens.json`.

---

## Repository Layout

```text
Forma/
├── AGENTS.md                        # Hard engineering guardrails (Node >=22.18, zero local cargo build)
├── FORMA_SPEC.md                    # Core product & OOXML safety spec
├── Forma v0.2 — Final Upgrade Specification.md
├── STATUS.md                        # Milestone & verification log
├── LICENSE                          # MIT License
├── opencode.json                    # MCP server config pointing to mcp/dist/mcp/server.js
├── spec/forma-tokens.json           # Unified Warm Paper & Ink + Obsidian Studio design tokens
├── apps/browser/                    # React + Vite 3-Pane Browser Studio & Editorial AI Director
├── skills/forma-slides/SKILL.md     # <=350-token 1-turn agent execution skill
├── benchmarks/
│   ├── bench-06-investor-3way/      # Verified 3-way pitch benchmark (Forma vs Manus 2.0 vs Gemini)
│   └── ...                          # 50-prompt regression & v0.1/v0.2 baselines
├── demo-deck/                       # Golden v0.1 animated showcase deck
├── engine/                          # Rust Skia Desktop & headless CLI engine (cloud-compiled)
└── mcp/                             # TypeScript Core, QuickJS Sandbox, MCP Server, CLI & Studio server
```

---

## Getting Started

### Prerequisites
- **Node.js** `>= 22.18` (or `24 LTS`) + `pnpm`
- *(Pre-built Windows binaries `forma.exe` / `engine/forma-cli.exe` are built in GitHub Actions via [`.github/workflows/build-engine.yml`](.github/workflows/build-engine.yml); local Rust compilation is never required.)*

### Install, Build & Test

```bash
cd mcp
pnpm install --no-frozen-lockfile
pnpm build
pnpm test
```

### Forma CLI v0.2

```bash
# Initialize a deck with any 4D Combo Preset
node mcp/dist/cli/index.js init my-deck --combo swiss-keynote

# Build .pptx with telemetry (slides · compile ms · overflows · auto-heals)
node mcp/dist/cli/index.js build benchmarks/bench-06-investor-3way/opencode-forma/deck.forma.json -o out.pptx

# Non-destructive restyle (skips lockedByHuman & passthrough slides)
node mcp/dist/cli/index.js restyle my-deck --combo obsidian-architect -o dark.pptx

# Render PNG slide previews via headless engine/forma-cli.exe
node mcp/dist/cli/index.js preview out.pptx --slides 1,3,6 --png

# Verify 0-byte diff on protected/locked slides + OOXML validity
node mcp/dist/cli/index.js diff out.pptx dark.pptx

# Launch Browser Studio + Warm Daemon + Editorial AI Director
node mcp/dist/cli/index.js serve -d benchmarks/bench-06-investor-3way/opencode-forma --port 4173

# Run 3-track A/B + 50-prompt benchmark suite
node mcp/dist/cli/index.js bench --suite benchmarks
```

Then open **`http://127.0.0.1:4173`** in your browser or **`forma.exe out.pptx`** on Windows desktop.

---

## License

Released under the [MIT License](LICENSE).
