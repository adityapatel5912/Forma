# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

Forma v0.2 Upgrade Complete — All 5 phases implemented and verified (20/20 tests passing across 6 suites; 3-track benchmark + 50-prompt regression passing 100%; Desktop App `ui-egui` Option B parity + `.github/workflows/build-engine.yml` ready for cloud `windows-latest` compilation).

## Completed

- [x] v0.2 Phase 0: Audited repo (`ui-egui` Option B), locked `golden-v01.test.ts` (10/10 passing), captured `benchmarks/baseline-v0.1.json` (`lintMs: 82.16`, `coldExportMs: 316.68`)
- [x] v0.2 Phase 1: Warm `daemon.ts` runtime, 8 4D Combo Presets + Variety Enforcer, 150+ Lucide icons + fuzzy matcher, forgiving normalizer + 4-stage Auto-Heal, slim MCP (`~759` tokens) & `skills/forma-slides/SKILL.md` (`~307` tokens). Gate: warm 8-slide `execute()` in `216.34 ms` (`< 300 ms`), 15/15 tests passing.
- [x] v0.2 Phase 2: 8 glued `<p:cxnSp>` diagram solvers (`diagrams.ts`), native SVG-to-DrawingML `<a:custGeom>` compiler (`svg.ts`), 12-col collision-resolved Bento (`bento.ts`), Keynote motion (`p159:morph` + `!!forma_`, `decel="80000"`, `byCategory`/`bySeries`, `dim-others`), and fixed `<p:extLst>` table slide placement (`ooxml-motion.ts`). Gate: 18/18 tests passing.
- [x] v0.2 Phase 3: Forma CLI v0.2 (`init`, `build`, `restyle`, `preview`, `clone-brand`, `diff`, `serve`, `bench`). Gate: 19/19 tests passing; Track 1 `37.45ms` compile / `100%` XML clean; Track 2 `70.14ms` / `1` auto-heal / `0` overflows; Track 3 `6.25ms` / `0` protected byte-diffs.
- [x] v0.2 Phase 4: Locked `spec/forma-tokens.json`, built 3-pane Browser Studio + Editorial AI Director in `apps/browser/` (`vite build` 1.46s, 265.70 kB JS), upgraded `mcp/src/studio/server.ts`, verified all UI flows via Vitest (20/20) and live Playwright (Combo Gallery hover preview, Execution Card + Revert, `Ctrl+K` popover, Motion Scrubber, 0 console errors).
- [x] v0.2 Phase 5: Applied Option B Desktop parity (`engine/crates/ui-egui/src/theme.rs`, `canvas.rs`, `panels/ai_chat.rs`) + `apps/desktop-patch/` (`README.md`, `desktop-v02.patch`) + updated `.github/workflows/build-engine.yml` (`forma-slides.exe` + `forma.exe` + `forma-cli.exe` on `windows-latest`, zero local `cargo build`). Final `forma bench` (`benchmarks/results-v0.2.json`): Track 1 `37.45ms` compile (`1` turn, `0` overlaps, `100%` XML), Track 2 `70.14ms` (`1` auto-heal, `0` overflows, `100%` XML), Track 3 `6.25ms` (`0` protected byte-diffs, `100%` XML), 50-prompt regression `50/50` (`avgCompileMs: 2.36ms`).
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
