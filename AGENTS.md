# AGENTS.md — Forma Engineering Guardrails

Read `spec/v0.3-suite-and-sheets.md` and `STATUS.md` before writing code. Update `STATUS.md` at the end of every milestone.

## Product Topology

| Entity | Role | Canonical File | Native Engine Binaries |
| :--- | :--- | :--- | :--- |
| **Forma (Suite)** | Shared core, unified MCP gateway, unified `forma` CLI, `forma.links` bus, Forma Hub shell | `project.forma.json` | Orchestrates app engines |
| **Forma Slides** (v0.2) | Presentation compiler, glued diagrams, Morph choreography | `deck.forma.json` → `.pptx` | `engine/slides/forma-slides.exe` + `forma-slides-cli.exe` |
| **Forma Sheets** (v0.1) | Formula-verified spreadsheet compiler | `book.forma.json` → `.xlsx` | `engine/sheets/forma-sheets.exe` + `forma-sheets-cli.exe` |
| **Forma Docs** *(reserved v0.4)* | Pagination-linted documents | `doc.forma.json` | *do NOT build in v0.3* |

## Hard Constraints

1. **Stack:** TypeScript only inside `mcp/`. Target Node >= 22.18 / 24 LTS with `pnpm`. Never introduce Turborepo, Nx, headless Chrome, LibreOffice, `node:vm`, or `isolated-vm`.
2. **8 GB RAM Rule:** Never run `cargo build`, `cargo check`, or any local Rust compilation. All engine binaries are cloud-built on `windows-latest` (`.github/workflows/build-slides-engine.yml`, `.github/workflows/build-sheets-engine.yml`) and dropped into `engine/<app>/`. Treat them as pre-built external executables resolved through `mcp/src/core/shared/engine.ts` (consumed by `mcp/src/core/slides/adapter.ts` and `mcp/src/core/sheets/adapter.ts`). Backward-compatible lookups (`engine/*.exe`, `deckcraft*.exe`, repo-root `.exe`) must keep working.
3. **Pure Core Separation:** Code inside `mcp/src/core/` (`core/shared/`, `core/slides/`, `core/sheets/`) must have ZERO React, Vite, or browser DOM imports so it runs identically in Node, CLI, stdio MCP, and AI Studio tests. `mcp/src/daemon/` is the unified warm daemon and may import app cores.
4. **Erasable TypeScript Only:** Never use TypeScript `enum`, `namespace`, or parameter properties anywhere in SDK/sandbox code—all code must pass Node's `module.stripTypeScriptTypes()`.
5. **Sync Sandbox Rule:** All `@forma/sdk` mutations exposed inside `quickjs-emscripten` MUST be strictly synchronous. Perform file I/O, `officeparser` ingest, and `.pptx`/`.xlsx` export on the host outside QuickJS.
6. **Lock & Passthrough Integrity:** Enforce `lockedByHuman` (slide locks AND sheet/range locks) and `mode: "passthrough"` protection on the host side of the bridge. Never mutate locked slides/tabs or rewrite untouched passthrough XML geometry.
7. **OOXML Safety Checklist:** Every `.pptx` export path MUST:
   - Normalize `p:cNvPr/@id` inside `p:spTree` to unique sequential integers starting at 2 before injecting `<p:timing>`.
   - Maintain strict child ordering: `p:cSld` -> `p:clrMapOvr` -> `p:transition` -> `p:timing` -> `p:extLst`.
   - Prefix new media paths with `forma_`, target a blank `slideLayout`, and assign `p:sldId/@id >= 256` when splicing into existing `.pptx` files.
   - Pass a strict namespace-aware XML validation unit test before declaring any slide export task complete.
8. **MIT License Purity:** Never install `hyperformula` (GPLv3/commercial) or any GPL/AGPL dependency. The Forma Sheets formula oracle is `forma-sheets-cli.exe` (forked MIT/Apache-2.0 GridCraft) driven in single-batch `--script` mode, with an MIT pure-TS fallback (`exceljs`) flagged as `verifiedBy: "static-fallback"`.
9. **Brand Assets:** Never invent placeholder raster logos. Official artwork is user-supplied under `assets/brand/{forma,slides,sheets}/` (see `assets/brand/README.md`). The Browser Studio and both engine workflows consume those paths automatically; UI must fall back to token-colored vector glyphs when a file is absent.
10. **Scope Discipline:** Suite MVP = Slides v0.2 + Sheets v0.1. Do NOT build `.docx` writers (Docs is reserved for v0.4), zipped `.forma` containers, `search()` MCP tools, or freeform drag-and-drop canvas editors.

## Verification Discipline

- `cd mcp && pnpm build && pnpm vitest run --no-file-parallelism` must be 100% green. On 8 GB machines the parallel default exceeds the CLI suite's 20 s per-test budget purely from process contention; assertions are unchanged.
- `node benchmarks/lock-slides-regression.mjs --verify` must report zero regressions against `benchmarks/regression-slides-v0.2.json` (keep `spec/forma-tokens.json` LF-normalized; add v0.3 suite accents to `spec/forma-suite-tokens.json`).
- `node mcp/dist/cli/index.js bench --suite benchmarks/bench-07-suite-model-sync --no-write --json` verifies cross-app Sheets + Links + Slides reactive sync (`0` formula errors, `0` hardcoded totals, `0` `###` truncations, `0` cross-app mismatches, `0 B` locked diffs).
- Never weaken an assertion to make a suite pass. Only test *paths* may move during the suite refactor.
