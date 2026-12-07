<p align="center">
  <img src="assets/logo.png" width="96" alt="Forma logo" />
</p>

<h1 align="center">Forma</h1>

<p align="center">
  <strong>AI-agent-native presentations that humans can still edit.</strong><br/>
  A slides-first platform pairing a deterministic TypeScript brain with a PowerPoint-grade desktop engine.
</p>

<p align="center">
  <img alt="Status: pre-MVP" src="https://img.shields.io/badge/status-pre--MVP-orange" />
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
├── AGENTS.md          # Hard engineering guardrails for agent contributors
├── FORMA_SPEC.md      # Single source of truth: product, data model, MVP plan
├── STATUS.md          # Rolling milestone log and active blockers
├── assets/
│   ├── logo.png       # Brand mark
│   └── banner.png     # README hero banner
└── mcp/               # TypeScript workspace (planned; see FORMA_SPEC.md §2)
```

The full target layout, including `engine/`, `benchmarks/` and the `mcp/src` module boundaries, is defined in [`FORMA_SPEC.md`](FORMA_SPEC.md).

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
| Sandbox | `quickjs-emscripten` (synchronous mutations only) |
| Core libraries | Zod, `fflate`, `opentype.js`, `officeparser` (ingest) |
| Engine | DeckCraft Rust binary (pre-built; cloud-built via GitHub Actions if forked) |

## Getting started

The project is at the specification stage: there is no runnable TypeScript workspace yet. Start by reading [`FORMA_SPEC.md`](FORMA_SPEC.md), then [`AGENTS.md`](AGENTS.md) before contributing code.

Requirements once `mcp/` lands: Node.js 22.18+ (or 24 LTS) and `pnpm`.

## Status

Slides-first MVP, in progress. See [`STATUS.md`](STATUS.md) for the current milestone and blockers.

## License

Not yet declared.
