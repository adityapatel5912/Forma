# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

**Forma v0.3.1 Suite — Phases 0–4 COMPLETE** (Zero-archaeology `describe("suite")` + `formaScript` pre-flight guard, `@` semantic reference engine + `RATIO` summary op + universal `cellOverrides` width solver, host-side ECMA-376 native OOXML Excel chart writer `ooxml-charts.ts` + unified `audit`, Slides `themeOverrides` / unified contrast auto-heal / opt-in `Inter` bundling / embedded chart provenance, and atomic Turn 2 `setOutputs` + `lastLayoutMap` + `forma diff --xlsx`). All `17/17` Vitest files (`62/62` tests) pass sequentially and all `17/17` v0.2 regression hashes match with `0` regressions.

## Completed

### v0.3 Phase 0 — Codebase Audit, Suite vs. Slides Separation & Regression Lock

- [x] **Audit:** Mapped `mcp/` (40 files, `core/` = 18 files / 8,230 lines), the full repo tree, the single `build-engine.yml` workflow, and every `engine/` / `assets/` / `skills/` / `spec/` reference. Key hazards found and handled: depth-sensitive `assets/fonts` paths, non-recursive core-purity guard, hardcoded `stripTypeScriptTypes` file list, and `benchmarks/run.ts` importing `mcp/src/core/*` directly.
- [x] **Regression lock captured** — `benchmarks/regression-slides-v0.2.json` + reproducible `benchmarks/lock-slides-regression.mjs` (`--verify` mode): `6` suites, `20/20` tests, `17` artifact SHA-256 hashes, engine binary identity. Artifacts are keyed logically so folder renames don't break the lock.
- [x] **Core split:** `mcp/src/core/` → `core/slides/` (16 files: compiler, archetypes, combos, motion, normalizer, shapes, ooxml-motion, splicer, sdk, schema, bench, brand, adapter, linter) + `core/shared/` (`ingest.ts`, new `fonts.ts`, new `engine.ts`); warm daemon moved to `mcp/src/daemon/`.
- [x] **Shared spine extracted:** `core/shared/fonts.ts` — suite-wide `opentype.js` font cache with depth-independent `assets/fonts` resolution (fixes the silent breakage that per-module `../../../` constants caused); `core/shared/engine.ts` — app-aware binary resolution (`engine/slides/`, `engine/sheets/`) with full backward compatibility.
- [x] **Engine separation:** `engine/` → `engine/slides-src/` (637 tracked Rust source files, cloud-built only); binaries hardlinked into `engine/slides/forma-slides.exe` + `forma-slides-cli.exe` (zero extra disk); `engine/sheets/` created; `.cargo/config.toml` `CRAFT_FONTS_DIR` depth corrected; `apps/desktop-patch/desktop-v02.patch` repointed.
- [x] **CI:** `build-engine.yml` → `build-slides-engine.yml` (workspace `engine/slides-src`, artifact `forma-slides-windows-x86_64`, brand-icon injection step, binary verification) + reusable `.github/scripts/png-to-ico.ps1` (verified locally: 7 sizes, loads as a valid icon).
- [x] **Brand slots:** `assets/brand/{forma,slides,sheets}/` with `assets/brand/README.md` (exact filenames, pixel sizes, accent tokens, CI/Studio consumption contract). User-supplied **Emerald F-Grid Sparkle Icon** installed at `assets/brand/sheets/icon.png` (`1254×1254`); a Coral **Forma Slides** variant derived from it at `assets/brand/slides/icon.png` via `.github/scripts/derive-app-icon-variant.ps1`.
- [x] **Spec normalized:** `# Forma v0.3.md` → `spec/v0.3-suite-and-sheets.md`.
- [x] **Guardrails updated:** `AGENTS.md` now encodes suite topology, cloud-only Rust, MIT license purity, brand-asset rules, and the verification commands.

### v0.3 Phase 0b — Forma Slides Rebrand

- [x] **Desktop app rebranded** (`engine/slides-src/`, `65` string-literal edits, zero crate/extension/URI renames): window name, About dialog, Backstage, ribbon/task-pane labels, AI Director panel, Windows VERSIONINFO (`ProductName`, `FileDescription`, `OriginalFilename`, `InternalName`), crash-reporter name, CLI `--version`, `.pptx` `<Application>`, PDF creator/producer, and the native-format generator string — all now **Forma Slides**.
- [x] **Deliberately preserved** (contracts/storage, not branding): crate names, `.deckcraft` extension, `deckcraft://` MCP URIs, postMessage protocol, `DECKCRAFT_*` env vars, `ai.storyteller.deckcraft` bundle id, and `%APPDATA%\DeckCraft` settings paths — renaming these would orphan existing user settings and break external contracts.
- [x] **Browser Studio + daemon** rebranded to **Forma Slides Studio** (HTML title, loading copy, aria-label, daemon banner).
- [x] **CI icon pipeline fixed:** the previous step only wrote the `.ico`, which the running app never reads. `.github/scripts/apply-brand-icon.ps1` now writes the PE `.ico` **and** every hicolor PNG (window icon `256px`, host/update icon `128px`), resizing per canvas.
- [x] **Two CI-script bugs found and fixed before shipping:** non-ASCII characters in BOM-less `.ps1` break Windows PowerShell 5.1 parsing (all scripts are now pure ASCII), and repeated `-PngTarget` flags do not accumulate on a `[string[]]` parameter.

**Phase 0 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| `cd mcp && pnpm build` | ✅ clean (`tsc` + Vite studio bundle) |
| `pnpm vitest run --no-file-parallelism` | ✅ `6/6` suites, `20/20` tests |
| `node benchmarks/lock-slides-regression.mjs --verify` | ✅ `0` regressions, `17/17` artifact hashes identical |
| Benchmark 06 build command | ✅ unchanged (`forma bench --suite benchmarks` — 3/3 tracks pass, `0` protected byte-diffs) |
| Slides behaviour drift | ✅ none — only file paths and brand strings moved |

### v0.3 Phase 1 — Shared Suite Spine (`project.forma.json` + `forma.links`) & 2-Tool MCP

- [x] `core/shared/project.ts` — Zod schema for `project.forma.json` (artifacts, scalar/series links, consumers), manifest discovery that walks up from a deck directory, load/save, and cross-field validation (unknown artifact ids, missing `ref`/`range`, series length mismatch).
- [x] `core/shared/links.ts` — canonical-JSON SHA-256 link hashing, `{{links.key}}` / `{{links.key.raw}}` interpolation, `dataLink` chart injection (categories + series + numberFormat), and lock-safe application that returns a **new** deck and never mutates `lockedByHuman` / `passthrough` slides.
- [x] **Stale-lock detection:** locked consumers are reported with what the slide still shows vs. what the link now holds — e.g. *"Slide s01 is locked and still shows $6.4M (q4_arr is $7.2M) - Unlock & Sync?"*.
- [x] **Resolution order:** links resolve **after** the agent script and **before** the opentype linter, so an expanded value is re-fitted by Auto-Heal. A cached clean lint is deliberately discarded once any link substituted text.
- [x] **Blueprint/compile split:** `executeFormaScript` now returns `deck` (placeholders preserved, persisted) and `compileDeck` (resolved, exported) — so a later sync can re-resolve instead of freezing numbers.
- [x] **Unknown link keys fail atomically** rather than shipping a literal `{{links.x}}` into a deck.
- [x] **2-Tool Progressive Code Mode MCP:** `describe(domain)` for `slides | sheets | links | project` + `execute(code)`; `--domain slides|sheets` fast mode inlines one contract (preserving v0.2's 1-call behaviour). Default `execute` description dropped to ~90 tokens.
- [x] Sandbox exposes read-only `forma.links.list()` and `forma.project.get()`.

**Phase 1 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| Scalar + chart series link resolution | ✅ formatted/raw interpolation and `dataLink` injection verified |
| Auto-Heal on an expanded linked value | ✅ non-strict run lints clean; the same deck fails **strict** lint, proving resolution precedes lint |
| `lockedByHuman` safety | ✅ locked slide JSON byte-identical, slide XML byte-identical across two exports with different link values, stale warning emitted |
| Backward compatibility | ✅ standalone deck with no manifest is unaffected (`linkReport` undefined) |
| Suite total | ✅ `32/32` tests (`20` v0.2 baseline + `12` new), `17/17` artifact hashes identical |

### v0.3 Phase 2 — Forma Sheets Engine Setup & Cloud Build Pipeline

- [x] `core/sheets/commands.ts` — the batch command grammar (`sheet.add`, `range.setValues`, `cell.set`, `home.*`, `insert.table`, `insert.chart`, `view.freezePanes`, `page.setup`, `column.width`, `row.height`), deterministic sorted-key JSONL serialisation, and tolerant `check --json` parsing that promotes any Excel error literal (`#REF!`, `#DIV/0!`, …) to a hard error.
- [x] `core/sheets/adapter.ts` — `GridCraftCliSheetAdapter` drives `forma-sheets-cli.exe run --script` in **one** batch call plus one `check --json` verification read (never one process per cell), with an injectable `CliRunner` so the CLI contract is testable without the binary. `ExcelJsSheetAdapter` is the MIT pure-TS fallback flagged `verifiedBy: "static-fallback"`; `createSheetEngineAdapter()` picks the oracle when the binary is on disk.
- [x] `build-sheets-engine.yml` — cloud build of the pinned GridCraft fork on `windows-latest` into `forma-sheets.exe` + `forma-sheets-cli.exe`, with patch application, brand application, and an oracle smoke check (`version` + `eval '=SUM(1,2,3)'` must return 6).
- [x] `engine/sheets-patch/` — `rebrand.ps1` (icon injection + **opt-in** display-token replacement driven by `rebrand-targets.txt`) and a README explaining why the target list starts empty: a blind replace across a Rust workspace would rename crates, `use` paths, the native extension, MCP URIs and env vars.
- [x] `NOTICE` rewritten with GridCraft MIT/Apache-2.0 attribution, per-app sections, brand-asset ownership, and an explicit license-purity note (no GPL/AGPL; Hyperformula deliberately unused).
- [x] `exceljs@4.4.0` (MIT) added as the fallback writer.

**Phase 2 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| Valid `.xlsx` with live formulas + cached values | ✅ reopened with exceljs: `B5` holds `formula: SUM(B2:B4)` **and** `result: 7.3` |
| Native chart | ✅ CLI contract verified via mocked runner (`nativeCharts: 1`); the fallback honestly reports the limitation instead of faking a chart |
| Single-batch contract | ✅ exactly 2 process launches (run + check) for an 11-command model |
| Formula-error oracle | ✅ `#DIV/0!` from `check --json` fails the build |
| Suite total | ✅ `39/39` tests, `17/17` artifact hashes identical |

### v0.3 Phase 3 — Forma Sheets Brain, Linter, 6 Combos & Skills

- [x] `core/sheets/{a1,schema,combos,formula,layout,normalizer,linter,compiler,splicer,sdk}.ts` — full deterministic Sheets brain: `WorkbookSpec` Zod schema (`native` + `passthrough` modes, `lockedRanges`, `assumptions`, `kpi-banner`, `table`, `chart`, `conditionalRules`), 6 4D Sheet Combo presets, forgiving alias normalizer, pure-TS formula AST evaluator, occupied cell-grid layout solver with 1-row/1-col gutters, 5-guardrail linter + auto-heal + `.xlsx` buffer auditor (`auditXlsxBuffer`), single-batch JSONL compiler, OOXML zip-layer passthrough/locked-range splicer (`0`-byte-diff on protected worksheet XML), and synchronous host-enforced `forma.sheets.*` SDK.
- [x] **Sandbox & MCP wired:** `mcp/src/sandbox/executor.ts` exposes `forma.sheets.*` synchronously with atomic rollback on audit failure; `mcp/src/mcp/server.ts` updates `describe("sheets")` + `execute` persistence/export while keeping `FORMA_SDK_CONTRACT` untouched.
- [x] **Skills:** `skills/forma-sheets/SKILL.md` (`<= 350` tokens) and `skills/forma-suite/SKILL.md` (`<= 250` tokens).
- [x] **Tests:** `mcp/src/__tests__/phase3-sheets-brain.test.ts` (`7` tests verifying Gates (a)–(e), `stripTypeScriptTypes`, all 6 combos, and skill token budgets).

**Phase 3 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| `cd mcp && pnpm build` | ✅ clean (`tsc` + Vite studio bundle) |
| Gate (a): 1-turn workbook build | ✅ assumptions (`Assump_*`), table, live formulas & non-overlapping chart (`E6`) compiled in `< 350 ms` |
| Gate (b): anti-hardcoded-total | ✅ strict lint catches `HARDCODED_TOTAL`; `autoHealWorkbook` synthesizes live `=SUM(...)` / `=IFERROR(...)` |
| Gate (c): `#DIV/0!` / `#REF!` guard | ✅ `#REF!` and `/0` fail atomically; dynamic zero-denominator auto-guards to `=IFERROR(...,0)` |
| Gate (d): host-side lock & 0-diff splice | ✅ locked range, locked assumption, unlock attempt & passthrough tab blocked on host; `diffWorkbooks` confirms `0` violations & byte-identical `Legacy_Actuals` XML |
| Gate (e): zero `###` truncation | ✅ `opentype.js` + 18% buffer widths pass `auditXlsxBuffer`; narrow overrides flagged `TRUNCATION_RISK` |
| Suite total | ✅ `9/9` files, `46/46` tests green, `17/17` artifact hashes identical (`0` regressions) |

### v0.3 Phase 4 — End-to-End Cross-App Reactive Sync & CLI v0.3

- [x] `core/shared/sync.ts` — deterministic host-side reactive sync (`syncProjectOnDisk` / `syncProject` + `freezeLockedSlideBindings`): recalculates Sheets via `SheetEngineAdapter` (aborting atomically on any Excel formula error), re-extracts & SHA-256 hashes scalar/series links into `project.forma.json`, propagates updates to unlocked Slides (running `autoHealDeck` + `.pptx` export), preserves `lockedByHuman` / `passthrough` slides (`0` protected byte-diffs), and reports `staleLockedConsumers[]`.
- [x] `core/shared/links.ts`, `sandbox/executor.ts`, `mcp/server.ts` — added `forma.links.publishScalar`, `forma.links.publishSeries`, and synchronous `forma.links.sync()` inside QuickJS, plus array-element placeholder resolution (`takeaways`, `bullets`) and `normalizeSlideInput` `dataLink` placeholder support.
- [x] **Unified `forma` CLI v0.3** (`mcp/src/cli/index.ts`): `forma init --type project`, `forma sync`, `forma serve -p <project.forma.json>`, `forma sheets {init,build,restyle,audit,eval,diff,import}`, `forma slides {init,build,restyle,preview,clone-brand,diff,lint,open,import,lock,unlock}`, plus 100% backward-compatible root aliases.
- [x] **Tests:** `mcp/src/__tests__/phase4-sync-cli.test.ts` — E2E test of `init --type project` -> 1-turn `exec` -> `lock` + `lockRange` -> assumption patch -> `forma sync` -> `slides diff` + `sheets diff` + `sheets audit` + `sheets eval` + `#DIV/0!` atomic abort.

**Phase 4 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| `cd mcp && pnpm build` | ✅ clean (`tsc` + Vite studio bundle) |
| End-to-end `forma init --type project` + 1-turn `exec` | ✅ `.xlsx` and `.pptx` both generated & audited cleanly |
| `forma sync` after assumption tweak | ✅ `q4_arr` + `arr_by_quarter` updated unlocked `s02`, `s01` strictly `0`-byte-diff + stale consumer warning |
| `forma sheets diff` + `forma slides diff` | ✅ `0` protected violations on locked ranges/slides and `0` XML errors |
| Suite total | ✅ `10/10` files, `47/47` tests green, `17/17` artifact hashes identical |

### Phase 5 — Unified Browser Studio (Hub + Sheets Studio + Links Drawer)
| Check | Result |
| :--- | :--- |
| Browser & server TypeScript + Vite build | ✅ Clean (`tsc -p apps/browser/tsconfig.json --noEmit` + `pnpm build`, 36 modules, `293.41 kB`) |
| 44px Suite Switcher Rail + Brand Marks | ✅ Slides (`#E84D37`) / Sheets (`#16A34A`) / Links rail; Light/Dark theme; `BrandMark` asset + SVG fallback |
| Sheets Studio + Links Drawer + AI Director | ✅ Formula bar (`fx`), gold lock badges, 2×3 combo gallery, SVG charts, reactive graph + `Sync All` + `Unlock & Sync` |
| Playwright live smoke (`127.0.0.1:4179`) | ✅ `rail-sheets`, live 14-formula SaaS ARR prompt (`0 errors`), `rail-links`, `rail-slides` verified |
| Suite total (`phase5-studio-hub.test.ts` included) | ✅ `11/11` files, `48/48` tests green (`52.13s`), `17/17` artifact hashes identical |

### v0.3 Phase 6 — Benchmark 07 (Suite Moat Proof), Docs & GridCraft Cloud Pipeline Check

- [x] `mcp/src/core/shared/bench-suite.ts` + `benchmarks/bench-07-suite-model-sync/{bench-suite.json,results.json,summary.md}` — automated Turn 1 (1-turn `executeFormaScript`: 3-tab SaaS model with `68` live formulas + `2` native charts + `6` linked slides) and Turn 2 (`Assumptions!B2:B5` + `s01` locked, unlocked growth driver `Assumptions!B6` updated `25% -> 50%`, `forma sync`).
- [x] **CLI startup optimization:** lazy-imported heavy packages (`exceljs`, `executeFormaScript`, `startStudioServer`, adapters) inside `mcp/src/cli/index.ts`, cutting lightweight CLI startup from `1,761.8 ms` to `300.1 ms` (`5.9×` speedup).
- [x] **Docs updated:** `README.md` (Suite badge, Bench 07 table, v0.3 Code Mode snippet, Unified Hub Studio, CLI v0.3, GridCraft attribution), `AGENTS.md` (verification notes), `STATUS.md`.
- [x] **Tests:** `mcp/src/__tests__/phase6-bench-07.test.ts` (`2` tests verifying `runV03SuiteBenchmark` metrics and `forma bench --suite benchmarks/bench-07-suite-model-sync --no-write --json`).
- [x] **GridCraft Cloud CI check:** verified `.github/workflows/build-sheets-engine.yml`, pure-ASCII `engine/sheets-patch/rebrand.ps1` (`nonAscii=0`), and upstream `storytold/gridcraft@v0.20.0` `Cargo.toml` / `apps/gridcraft-cli/src/main.rs` CLI grammar (`version`, `eval`, `run --script`, `check --json`). No local `cargo build` performed.

**Phase 6 Gate — PASSED**

| Check | Result |
| :--- | :--- |
| `cd mcp && pnpm build` | ✅ clean (`tsc` + Vite studio bundle, `36` modules, `293.41 kB`) |
| `forma bench --suite benchmarks/bench-07-suite-model-sync` | ✅ `2` turns (`1,611.69 ms` total), `3` tabs, `68` formulas, `2` charts, `6` slides, `0` formula errors, `0` hardcoded totals, `0` `###` truncations, `0` cross-app mismatches, `0 B` locked diffs (`Assumptions!B2:B5` & `s01`), `2` stale alerts |
| `pnpm vitest run --no-file-parallelism` | ✅ `12/12` files, `50/50` tests green (`57.69s`) |
| `node benchmarks/lock-slides-regression.mjs --verify` | ✅ `0` regressions (`50/50` tests, `17/17` artifact hashes identical) |
| Cloud GridCraft CI readiness | ✅ `build-sheets-engine.yml` + `rebrand.ps1` validated against `storytold/gridcraft@v0.20.0` (`workflow_dispatch` awaits pushing local uncommitted branch to GitHub `main`) |

### v0.3.1 Upgrade Phases 0–4 — Suite Zero-Archaeology, Native OOXML Excel Charts & Atomic Turn 2

- [x] **Phase 0 (Zero-Archaeology Contracts & Guard):** `mcp/src/mcp/contracts.ts` (`SUITE_CONTRACT` `<= 1,100` tokens, untouched `FORMA_SDK_CONTRACT`), `mcp/src/mcp/preflight.ts` (rejects double-wrapped/missing scripts before QuickJS), `mcp/src/mcp/server.ts` (`describe("suite")`, advertised `formaScript` with `code` fallback, `outputs`, `strictCapabilities`, unified `audit` + `layoutMap` + `artifacts`), and `phase7-contract.test.ts` (`4` tests).
- [x] **Phase 1 (Semantic Refs & Schema Completeness):** `mcp/src/core/sheets/semantic-refs.ts` (`@Assumptions.key`, `@this.col`, `@Table.col["row"]`, `[summary]`, `[*]`, `[header:*]`, `@Table.(c1,c2)[*|header:*]`, `@Block[all]`, loud unknown-key errors), `schema.ts` (`Assumptions.extraColumns`/`formulaName`, `TableColumn.isRowKey`/`width`, `{ op: "RATIO", numerator, denominator }` + `MARGIN_MIGRATION_ERROR`, `SheetChart` `source`/object `anchor`, `printArea`), `normalizer.ts`/`layout.ts`/`compiler.ts`/`linter.ts` (universal `computeSheetColumnWidths`, header-style inheritance for `cellOverrides`, `chart.source` column-offset fix & header expansion), `bench-suite.ts` migrated to `RATIO`, and `phase7-semantic-refs.test.ts` (`3` tests).
- [x] **Phase 2 (Host-Side Native OOXML Excel Chart Writer & Audit):** Completed `ooxml-charts.ts` (`decodeXmlEntities` wired in `resolveWorksheetPaths`), integrated into `ExcelJsSheetAdapter.runBatch` (with combo-palette theming, `<c:f>` + `<c:strCache>`/`<c:numCache>`, strict `<worksheet>` child ordering before `tableParts`/`extLst`, loud failure instead of `"chart:..."` text cells), updated `phase2-sheets-engine.test.ts` fallback assertions cleanly in place (title preserved), and added `phase7-ooxml-charts.test.ts` (`2` tests).
- [x] **Phase 3 (Slides Precedence, Contrast, Fonts & Chart Provenance):** `themeOverrides` preserved (`source: "combo:<id>+custom"`), locked slide combo preserved during unlocked `applyCombo`, unified WCAG `contrastRatio`/`resolveAccessibleTextColor` auto-heal across all archetypes (`contrastAdjustments[]`), pre-link placeholder suppression with single post-link lint, opt-in `FORMA_FONT_MODE=bundled-inter` + SIL OFL `Inter-4.1` TTFs in `assets/fonts/` + `fontSubstitutions[]`, embedded PPTX Excel sheet renamed from `Sheet1` to sanitized source sheet + `<c:f>` update + `docProps/custom.xml` `forma:sourceLink`/`forma:sourceRef`, lazy-loaded `exceljs` in `slides/adapter.ts` to preserve fast CLI startup, and added `phase7-slides-v031.test.ts` (`2` tests).
- [x] **Phase 4 (Atomic Turn 2 & Declarative `v1`/`v2` Exports):** `forma.project.setOutputs()/getOutputs()` + `outputs` respected in `server.ts` & `cli/index.ts`, `lastLayoutMap` persisted in `project.forma.json` (templates kept semantic), `forma.lockSlide` freezing bindings before Turn 2 mutation/sync inside QuickJS, `forma diff --xlsx <old> <new> [--locked-ranges ...]` reusing `diffWorkbooks`/`extractRangeCellXml`, and added `phase7-turn2-sync.test.ts` (`1` test).

**v0.3.1 Final Verification Gate — PASSED**

| Check | Result |
| :--- | :--- |
| `.\mcp\node_modules\.bin\tsc -p apps\browser\tsconfig.json --noEmit` | ✅ Exit `0` |
| `cd mcp && pnpm build` | ✅ Clean (`tsc` + Vite bundle, `36` modules, `293.41 kB`) |
| `cd mcp && pnpm vitest run --no-file-parallelism` | ✅ `17/17` files, `62/62` tests green (`100.70s`) |
| `node benchmarks/lock-slides-regression.mjs --verify` | ✅ `0` regressions (`62/62` tests, `17/17` v0.2 artifact hashes identical) |
| `node mcp/dist/cli/index.js bench --suite benchmarks/bench-07-suite-model-sync --no-write --json` | ✅ `passed: true` (`802.99 ms` total, `68` formulas, `2` charts, `6` slides, `0` errors/hardcoded totals/`###`/mismatches, `0 B` locked diffs) |

- [x] v0.2 Phase 0–5, visual polish, and Benchmark 06 (3-way Series Seed pitch) — see git history.
- [x] OpenCode + Forma v0.2: `118.79 s` total vs Manus `823 s` (`6.9×`) and Gemini `1,563 s` (`13.2×`); `12/12` glued connectors, `22` vector icons, `10/10` animated slides, byte-identical locked slides.

## Next

- [x] **Phase 3:** Sheets brain — schema, 6 combos, normalizer, linter, compiler, splicer, SDK + skills.
- [x] **Phase 4:** end-to-end `forma.links.sync()` + unified `forma` CLI v0.3.
- [x] **Phase 5:** Unified Browser Studio (Hub + Sheets Studio + Links drawer).
- [x] **Phase 6:** Benchmark 07 (suite moat proof) + docs + GridCraft cloud build check.
- [x] **v0.3.1 Suite Architecture Upgrade (Phases 0–4):** `describe("suite")`, semantic `@` refs, native OOXML Excel charts, unified contrast & provenance, Turn 2 `setOutputs` + `lastLayoutMap` + `forma diff --xlsx`.
- [ ] Commit/push uncommitted working tree to GitHub `main` and dispatch `build-sheets-engine.yml` (`gridcraft_ref=v0.20.0`) + `build-slides-engine.yml` to produce release `.exe` artifacts (`forma-sheets.exe`, `forma-sheets-cli.exe`, `forma-slides.exe`).
- [ ] Smoke-test `forma-slides.exe` desktop window & PowerPoint playback locally before demo recording.
- [ ] Record 60–90s Hackathon Demo Video & Short Reels.

## Blockers

- None.

## Known gaps (tracked, not blocking)

- `engine/slides-src/` is missing `packaging/`, `ATTRIBUTION.md`, and `contributors/`, so `cargo test` / `cargo xtask assets` fail there. This is pre-existing and does **not** affect `cargo build --release` (the only thing CI runs). The Rust tree's tests were therefore not run — the rebranded constants and their assertions should be confirmed by a cloud `cargo test` run.
- `assets/brand/forma/` (suite logo/banner) is still an empty drop-in slot; the legacy root `assets/logo.png` and `assets/banner.png` remain in use.
- `.github/workflows/build-sheets-engine.yml` and `.github/workflows/build-slides-engine.yml` are present in the uncommitted working tree and not yet pushed to `origin/main` (per "do not commit unless asked"), so `gh workflow list` only sees `build-engine.yml` on remote `main` until committed and pushed.
