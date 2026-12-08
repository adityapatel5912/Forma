# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

Phase 2 In Progress — Fixed all 3 PowerPoint visual/OOXML bugs (bold spacing/`breakLine`, 7-bit ASCII numeric XML entities for special characters, and flicker-free `<p:timing>`), addressed all high-priority OpenCode agent review DX issues, re-exported `benchmarks/bench-01/deck.pptx` and `demo-deck/forma-demo.pptx`, and running `Build Forma Windows Binaries` (`48041552275`) on GitHub Actions.

## Completed

- [x] Phase 1: Pure TypeScript Core, QuickJS 32 MB sandbox, single-tool `execute(code)` MCP, `forma` CLI, Inspector Studio, and 50-prompt benchmark harness
- [x] OpenCode MCP integration (`opencode.json` + `~/.config/opencode/opencode.json`)
- [x] Phase 2a: Downloaded pre-built `engine/deckcraft.exe` (`0.20.0-nightly`) and bound `DeckCraftCliAdapter` / `forma open` / `forma build --open`
- [x] Phase 2b: Forked `storytold/deckcraft` -> `adityapatel5912/deckcraft`, added **Forma AI** Chat Side Panel (`panels/ai_chat.rs`) + `/api/ai-chat`, rebranded UI/PE metadata to **Forma**, and pushed `build-forma-windows.yml` (`0b9e0f1`)
- [x] Phase 2c (Post-Review Fixes):
  - Fixed bold/bullet paragraph separation (`breakLine: true` in `archetypes.ts` + `adapter.ts`, validated in `ooxml-motion.ts`)
  - Fixed special characters (`·`, `—`, `“`, `”`, `•`) via 7-bit ASCII numeric XML entity encoding (`encodeNonAsciiXml`)
  - Fixed `<p:timing>` PowerPoint animation flicker (single click/auto sequence, `fill="hold"` on every `<p:animEffect>`, valid ECMA-376 filters, logical stagger grouping, zero-match motion target lint error)
  - Fixed OpenCode review DX issues: complete 8-archetype slot + target schemas in `execute` contract, working top-level `returnValue`, safe `JSON.parse` bridge, line-based overflow errors, zero-warning `two-column` titles, `describeArchetype` / `listTargets` / `lintSlide` / `describeSlide` / `dryRun`, `forma schema`, `--json`, `--slide`, `--strict`, and `-o` resolution relative to `-d`

## Next

- [ ] Download `forma.exe` + `deckcraft-cli.exe` into `engine/` once `Build Forma Windows Binaries` (`48041552275`) completes
- [ ] User re-verifies `benchmarks/bench-01/deck.pptx` and `demo-deck/forma-demo.pptx` in desktop Microsoft PowerPoint

## Blockers

- None.
