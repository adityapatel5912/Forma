# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

Phase 2 In Progress — Built and downloaded `engine/forma.exe` (`204.9 MB`) via `Build Forma Engine (Cloud Rust Build)` run `48053911133`, included the Rust engine in `engine/` with `Forma Icon.png` & cleaned UI branding, and added the 10-slide OpenCode A/B benchmark (`benchmarks/bench-03-ab/`).

## Completed

- [x] Phase 1: Pure TypeScript Core, QuickJS 32 MB sandbox, single-tool `execute(code)` MCP, `forma` CLI, Inspector Studio, and 50-prompt benchmark harness
- [x] OpenCode MCP integration (`opencode.json` + `~/.config/opencode/opencode.json`)
- [x] Phase 2a: Integrated pre-built Windows engine binaries (`engine/*.exe`) and bound `FormaCliAdapter` / `forma open` / `forma build --open`
- [x] Phase 2b: Added native Rust desktop & CLI engine workspace in `engine/` with **Forma AI** Chat Side Panel (`panels/ai_chat.rs`) + `/api/ai-chat` and cloud Windows build workflow (`build-forma-windows.yml`)
- [x] Phase 2c (Post-Review Fixes):
  - Fixed bold/bullet paragraph separation (`breakLine: true` in `archetypes.ts` + `adapter.ts`, validated in `ooxml-motion.ts`)
  - Fixed special characters (`·`, `—`, `“`, `”`, `•`) via 7-bit ASCII numeric XML entity encoding (`encodeNonAsciiXml`)
  - Fixed `<p:timing>` PowerPoint animation flicker (single click/auto sequence, `fill="hold"` on every `<p:animEffect>`, valid ECMA-376 filters, logical stagger grouping, zero-match motion target lint error)
  - Fixed OpenCode review DX issues: complete 8-archetype slot + target schemas in `execute` contract, working top-level `returnValue`, safe `JSON.parse` bridge, line-based overflow errors, zero-warning `two-column` titles, `describeArchetype` / `listTargets` / `lintSlide` / `describeSlide` / `dryRun`, `forma schema`, `--json`, `--slide`, `--strict`, and `-o` resolution relative to `-d`

- [x] Phase 2d: Built and downloaded `engine/forma.exe` (`48053911133`) with `Forma Icon.png`, Forma branding, and Forma AI side panel; added 10-slide OpenCode A/B benchmark (`benchmarks/bench-03-ab/`)

## Next

- [ ] Run OpenCode A/B benchmark (`benchmarks/bench-03-ab/PROMPT_WITH_FORMA.md` vs `PROMPT_WITHOUT_FORMA.md`)
- [ ] User verifies `engine/forma.exe` (`node mcp/dist/cli/index.js open -d demo-deck`) and re-verifies `demo-deck/forma-demo.pptx` in desktop Microsoft PowerPoint

## Blockers

- None.
