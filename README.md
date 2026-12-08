<p align="center">
  <img src="assets/logo.png" width="96" alt="Forma logo" />
</p>

<h1 align="center">Forma</h1>

<p align="center">
  <strong>AI-agent-native presentations that humans can still edit.</strong><br/>
  A slides-first platform pairing a deterministic TypeScript brain with a PowerPoint-grade desktop engine.
</p>

<p align="center">
  <img alt="Status: MVP" src="https://img.shields.io/badge/status-MVP%20%2F%20Phase%202-blue" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Node >= 22.18" src="https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white" />
  <img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white" />
</p>

<p align="center">
  <img src="assets/banner.png" alt="Forma banner" width="100%" />
</p>

## What is Forma?

Forma is a standalone presentation platform built for two audiences at once: AI agents and people. Decks live in a Git-friendly `.forma.json` workspace instead of an opaque binary container, so an agent can generate, inspect and revise them while a human keeps working in a familiar slide editor.

The architecture splits cleanly in two:

- **The brain (TypeScript)** owns the `.forma.json` blueprint format, eight strict slide archetypes, a math-based text-overflow linter, the single-tool `execute(code)` MCP server, human slide locks, brand-theme sync, and the validated PowerPoint animation/splicing path.
- **The body (DeckCraft, Rust)** provides the real desktop editor, slide canvas and `.pptx` rendering/playback through a pre-built `deckcraft-cli.exe`, consumed as an external executable via `DeckEngineAdapter` (`mcp/src/core/adapter.ts`). It is never compiled locally on the 8 GB development machine.

## Highlights

- **Agent-native by design** — one MCP tool, `execute(code)`, backed by a synchronous `@forma/sdk` surface inside a QuickJS WASM sandbox with a 32 MB cap and rollback.
- **Hybrid slide modes** — AI-built slides are `native`; imported corporate slides stay `passthrough`, preserving their original XML, relationships and media instead of being flattened.
- **Deterministic layouts** — intent maps to exact geometry through eight semantic archetypes, with an overflow linter that measures real glyph metrics and auto-fits text.
- **PowerPoint-safe output** — `p:cNvPr/@id` normalization, strict OOXML child ordering, and a validated ECMA-376 `<p:timing>` injector for animations.
- **Human in the loop** — `lockedByHuman` slides and passthrough geometry are protected on the host side of the sandbox bridge.
- **Zero vendor lock-in** — DeckCraft is open source; Forma keeps working even if upstream disappears.

## Architecture

```text
┌────────────────────────────── Forma repo ──────────────────────────────┐
│                                                                        │
│  Agent / CLI / Studio                 Human desktop editor             │
│          │                                    │                        │
│          ▼                                    ▼                        │
│  ┌───────────────────┐               ┌────────────────────┐            │
│  │  MCP: execute()   │               │ DeckCraft (Rust)   │            │
│  │  QuickJS sandbox  │               │ deckcraft-cli.exe │            │
│  │  @forma/sdk       │               │ pre-built binary   │            │
│  └─────────┬─────────┘               └─────────┬──────────┘            │
│            │                                   │                       │
│            ▼                                   │                       │
│  ┌─────────────────────────────────────────────┴────────────┐          │
│  │         TypeScript core (pure, no DOM/React)              │          │
│  │  schema · archetypes · linter · adapter · ooxml-motion    │          │
│  │  splicer · ingest · sdk                                   │          │
│  └──────────────────────────────┬───────────────────────────┘          │
│                                 ▼                                      │
│                    deck.forma.json  ──►  .pptx export                  │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

## Repository layout

```text
Forma/
├── AGENTS.md                        # Hard engineering guardrails for agent contributors
├── FORMA_SPEC.md                    # Master specification: product, data model, MVP plan
├── STATUS.md                        # Rolling milestone log and active blockers
├── opencode.json                    # OpenCode local MCP configuration for Forma
├── .github/workflows/
│   └── build-engine.yml             # Cloud Windows Rust build workflow for DeckCraft/Forma
├── assets/
│   ├── logo.png & banner.png        # Brand assets
│   └── fonts/                       # Bundled Carlito & Arimo TTF metrics for opentype.js
├── benchmarks/
│   ├── prompts.json & run.ts        # 50-prompt deterministic & OOXML benchmark harness
│   └── bench-01/, bench-02/         # Agent benchmark outputs and candid MCP reviews
├── demo-deck/                       # Showcase deck (deck.forma.json + forma-demo.pptx)
├── engine/                          # Pre-built desktop engine binaries (gitignored .exe) & licenses
└── mcp/                             # TypeScript workspace (Core, Sandbox, MCP, CLI, Studio)
    ├── src/core/                    # Pure TS engine: schema, archetypes, linter, ooxml-motion, splicer, ingest, adapter, sdk
    ├── src/sandbox/                 # 32 MB QuickJS WASM sandbox (sync @forma/sdk + rollback)
    ├── src/mcp/                     # Single-tool execute(code) stdio MCP server
    ├── src/cli/                     # forma CLI (init, import, exec, lint, build, open, schema, studio)
    ├── src/studio/                  # React + Vite Inspector Studio & /api/ai-chat endpoint
    └── tests/                       # Vitest unit & OOXML validation suite
```

## Documents

| Document | Purpose |
| --- | --- |
| [`FORMA_SPEC.md`](FORMA_SPEC.md) | Master engineering and MVP blueprint: positioning, data model, OOXML safety rules, roadmap. |
| [`AGENTS.md`](AGENTS.md) | Non-negotiable constraints for agent contributors (stack, RAM guardrail, sandbox purity, OOXML checklist). |
| [`STATUS.md`](STATUS.md) | What has been completed and what is blocking the next milestone. |

## Tech stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript (erasable-syntax only where the sandbox requires it) |
| Runtime | Node.js ≥ 22.18 / 24 LTS, `pnpm` |
| Agent surface | MCP stdio server, single `execute(code)` tool, Code Mode |
| Sandbox | `quickjs-emscripten` (32 MB cap, synchronous mutations only) |
| Core libraries | Zod, `pptxgenjs`, `fflate`, `fast-xml-parser`, `opentype.js`, `officeparser` |
| Studio UI | React 19, Vite, `/api/ai-chat` preview & inspector |
| Engine | DeckCraft / Forma Rust binary (`engine/*.exe`, cloud-built via GitHub Actions) |

## Getting started

### Prerequisites

- Node.js `>= 22.18` (or `24 LTS`)
- `pnpm`

### Install, build & test

```bash
cd mcp
pnpm install --no-frozen-lockfile
pnpm build
pnpm test
```

### CLI usage

```bash
# Initialize a new deck (defaults to the executive-light theme)
node mcp/dist/cli/index.js init -d my-deck

# Inspect available archetypes, slots, themes, and animation targets
node mcp/dist/cli/index.js schema

# Lint and build a .pptx presentation
node mcp/dist/cli/index.js lint -d demo-deck --strict
node mcp/dist/cli/index.js build -d demo-deck -o forma-demo.pptx

# Launch the web Inspector Studio
node mcp/dist/cli/index.js studio -d demo-deck

# Open in the local Forma/DeckCraft desktop engine (when engine/forma.exe or engine/deckcraft.exe is present)
node mcp/dist/cli/index.js open -d demo-deck
```

### Themes & Archetypes

- **Curated Themes:** `executive-light` (default), `consulting-navy`, `editorial-warm`, `slate-minimal`, `forest-sage`.
- **8 Archetypes:** `title-hero`, `section-divider`, `two-column`, `metric-cards`, `agenda`, `timeline`, `comparison`, `closing`.

### MCP Integration (OpenCode / stdio)

`opencode.json` at the repo root registers the `forma` MCP server pointing at `mcp/dist/mcp/server.js`. Agents interact through a single `execute(code)` tool with full TypeScript/SDK signatures embedded in the tool description.

### Benchmarking

```bash
cd mcp
pnpm exec tsx ../benchmarks/run.ts
```

## Status

Phase 1 is complete and Phase 2 (desktop engine integration + post-review OOXML & DX polish) is in progress. See [`STATUS.md`](STATUS.md) for the current milestone and cloud build status.

## License

Not yet declared.
