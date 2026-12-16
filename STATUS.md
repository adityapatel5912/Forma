# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

**Forma v0.5.2 — End-to-End Hardening & Packaging Release (COMPLETE)** — Hardened Studio/MCP security (unconditional `X-Forma-Session` CSRF + `studioFetch` header split, static path traversal & Zip-Slip guards, `__proto__` pollution & schema validation on `PATCH /api/slides/:id`, BYOK SSRF guard, `--http` MCP Bearer auth/Host/Origin/4 MB cap, output path containment, serial mutation locks & atomic writes), implemented exact `NPV`/`IRR` + multi-column `data-bars` + sheet-qualified `lockedRanges`/`cellOverrides`/index-accurate `splice()` in `mutate.ts` + oracle timeout forwarding, bundled `assets/brand/**/*.png` + `spec/*.json` into `forma-mcp@0.5.2`, removed dead legacy Studio files, updated CLI `--version` & contracts, and passed all gates (`23/23` Vitest suites, `89/89` tests).

## Completed

### v0.5.2-live — Full-Stack Vercel Container Deployment & Public Links

- [x] **Vercel Container Deployment (`Dockerfile`, `vercel.json`, `render.yaml`):** Deployed full-stack Forma Hub Studio (Frontend + Node 22 Studio Server + QuickJS WASM + Sheets DAG eval + `.pptx`/`.xlsx` import & export) to [`https://forma-studio-beryl-theta.vercel.app`](https://forma-studio-beryl-theta.vercel.app) (`dpl_3aiTm3LSnrsCdzcw7bdiu37RShP7`, `READY`).
- [x] **Cloud Hosting & Sandbox Isolation (`mcp/src/studio/server.ts`, `apps/browser/src/lib/aiKeys.ts`):** Added `GET /healthz` (for CronJob.org keep-warm pings), `GET /api/session`, `POST /api/reset-demo`, `FORMA_DEMO_SANDBOX=1` per-container workspace copy from `benchmarks/2nd Official/Forma`, and `0.0.0.0`/`PORT` + trusted cloud Origin/CORS handling.
- [x] **Docs & Links (`README.md`, `mcp/README.md`):** Added Live Studio (Vercel) & `forma-mcp` (npm) badges and links, tagged `v0.5.2-live`.

### v0.5.2 Hardening — Security, Financial Evaluator, Mutations & `forma-mcp@0.5.2` Packaging

- [x] **Browser Studio & Studio Server Security (`apps/browser/src/lib/aiKeys.ts`, `App.tsx`, `SheetsStudio.tsx`, `mcp/src/studio/server.ts`, `llm.ts`, `core/slides/splicer.ts`):** Split `buildStudioHeaders()` (`X-Forma-Session` only) from `buildDirectorHeaders(byok)`, routed all Studio mutations through `studioFetch()` with `!res.ok` error guards, removed redundant `/api/deck` mount fetch, enforced constant-time `X-Forma-Session` unconditionally on `/api/*` mutations, added `10 MB` body cap (`413`), static path traversal (`403`/`400` + `realpathSync`), Zip-Slip + `50 MB`/`2,000`-entry zip limits, `__proto__`/`constructor`/`prototype` block + cloned draft `validateArchetypeSlots()` on `PATCH /api/slides/:id`, `validateLlmBaseUrl()` SSRF guard, serial `withMutationLock()` + atomic `writeFileAtomicSync` across all mutating routes, and `/api/revert` -> `/api/redo` stack parity.
- [x] **MCP Server & Output Containment (`mcp/src/mcp/server.ts`):** Added `resolveContainedOutputPath()` for `outputs.workbook`/`outputs.deck`, hardened `--http` mode (`Host` + loopback `Origin` reflection + `Vary: Origin`, `Authorization: Bearer <token>`, `4 MB` POST cap, `try/catch` around `transport.handleRequest`), guarded CLI flag exits & `main()` with entrypoint check, and updated `FORMA_SKILL_MARKDOWN` to v0.5 Suite rules.
- [x] **Financial Evaluator, Sheet Mutations & Oracle Timeout (`core/sheets/{formula,eval,mutate,adapter}.ts`):** Replaced fabricated `NPV`/`IRR` workbook scan with real `NPV` (`rate > -1` else `#DIV/0!`) and Newton-Raphson `IRR` (`#NUM!` on `<2` cashflows or missing sign change), fixed multi-column `data-bars`, enforced `sheet.lockedByHuman` + sheet-qualified `lockedRanges` + `cellOverrides` persistence + exact index `splice()` in `mutate.ts`, and forwarded `timeoutMs` into `GridCraftCliSheetAdapter` (`30_000 ms` default).
- [x] **Packaging, Contracts, Dead Code & CI (`mcp/package.json`, `prepare-package.mjs`, `.gitignore`, `cli/index.ts`, `contracts.ts`, `ci.yml`, `README.md`):** Bumped `forma-mcp@0.5.2` (`engines.node >= 22.18.0`), bundled `assets/brand/**/*.png` & `spec/*.json`, wired `resolveFontsDir()` & packaged `spec/`/`assets/brand/` lookup paths, deleted dead legacy `mcp/src/studio/{App.tsx,main.tsx,index.html}`, added dynamic `forma --version`, replaced `any` in `SUITE_CONTRACT` while keeping token budget `<= 1,100`, updated `ci.yml` with `push`/`pull_request` + tarball verification, and added `mcp/src/__tests__/phase13-v052-hardening.test.ts` (`89/89` tests green).

### v0.5 Run 3 — Global `forma-mcp` Package, CI Fixes & Public Repo Readiness

- [x] **Publish-Ready `forma-mcp@0.5.0` (`mcp/package.json`, `mcp/scripts/prepare-package.mjs`):** Removed `"private": true`, wired `"bin": { "forma": "./dist/cli/index.js", "forma-mcp": "./dist/mcp/server.js" }`, added strict `"files"` whitelist (`dist/**`, `!dist/__tests__/**`, `!dist/**/*.map`, `assets/fonts/*.ttf`, `LICENSE`, `NOTICE`, `README.md`), and `prepack` / `prepublishOnly` hooks (`2.9 MB` packed, `7.9 MB` unpacked).
- [x] **MCP Stdio Hygiene, CLI Flags & Streamable HTTP (`mcp/src/mcp/server.ts`):** Added `--version` (`forma-mcp 0.5.0`), `--help`, `--http --port <N>` (`StreamableHTTPServerTransport`), auto-provisioned isolated temp workspaces when `projectDir` is omitted, and verified zero `console.log` to `stdout`.
- [x] **CI Workflow Fixes (`.github/workflows/build-sheets-engine.yml`, `ci.yml`):** Replaced failing `actions/checkout@v4` shallow SHA fetches with `git clone --depth 1 --branch ...`, added `gridcraft_ref` default (`v0.20.0`), pinned `pnpm/action-setup@v4` (`version: "10"`), and set `--testTimeout=60000` for serial Windows CI Vitest runs.
- [x] **Clean-Room Tarball Verification & README Quick Start (`README.md`):** Verified isolated temp-dir `npm install forma-mcp-0.5.0.tgz` + `forma-mcp --version`/`--help` + stdio JSON-RPC `initialize` & `tools/list` (`MCP_HANDSHAKE_OK`); added **Quick Start (Global MCP)** for Claude Desktop, Cursor, and generic MCP clients.

### v0.5 Run 1 — Zero-Paywall Browser Studio, DAG Eval & BYOK AI Key Vault

- [x] **Protocol, CSRF & Concurrency (`mcp/src/studio/protocol.ts`, `server.ts`):** Added erasable TS contracts (`DirectorRequest`, `PatchSlideRequest`, `MutateSheetRequest`, `DesktopStatusResponse`), per-boot `X-Forma-Session` CSRF + `Host`/`Origin` validation, serial `withMutationLock` mutex, `/assets/fonts/*` (`Cache-Control: immutable`), multi-step `/api/redo`, Slide Filmstrip CRUD (`POST /api/slides`, `/duplicate`, `DELETE`, `PATCH /api/slides/:id` with `expectedRevision` `409` check), and `POST /api/sheets/import` (ExcelJS normalization).
- [x] **Sheets Live DAG Evaluator & Transactional Mutator (`mcp/src/core/sheets/eval.ts`, `mutate.ts`, `sheets-routes.ts`):** Built zero-dependency MIT DAG evaluator (`#CYCLE!` detection, `NPV`/`IRR`, cached fallback, `dataBarPct` normalization), atomic row/col/tab mutations with A1 formula shifting and `lockedRanges` enforcement, and enriched grid cells (`colSpan`, `rowSpan`, `mergedSkip`, `mergeAnchor`, `dataBarPct`, `monospace`, `publishedLinkKeys`).
- [x] **BYOK LLM Bridge & Browser Key Vault (`mcp/src/studio/llm.ts`, `apps/browser/src/lib/aiKeys.ts`, `ByokKeyVault.tsx`, `AiDirector.tsx`):** Added `X-Forma-Api-Key` header-only BYOK support (`Gemini`, `OpenAI`/`OpenRouter`, `Anthropic`, `Ollama`, `Custom OpenAI`) with `1×` QuickJS repair retry, `$0` Local Mode fallback button, and session/local browser-only key storage (never written to disk).
- [x] **Google Slides & Sheets-Grade UI (`apps/browser/src/App.tsx`, `SlideCanvas.tsx`, `SheetsStudio.tsx`, `ComboGallery.tsx`, `tokens.css`):** Rendered local `IBM Plex` + `Inter` fonts, multi-layer `layers[]` vectors & `rot90` connectors, HTML overlay inline editor preserving `{{links.*}}` `rawTemplate` + live preview + `Unlink`, Filmstrip `+ New` / `⧉` / `×`, Sheets merged cell spans + `dataBars` + link pips `🔗` + Quick Aggregation Bar, and removed the 8-item combo gallery cap.
- [x] **Tests & UI Verification (`mcp/src/__tests__/phase12-studio-v05.test.ts`):** Added `4` integration tests covering offline fonts, enriched Sheets merges/`dataBars`, Slide CRUD + `PATCH rawTemplate`, CSRF Origin guard, DAG `#CYCLE!`, and BYOK header redaction; captured 4 live Playwright UI screenshots (`ui-slides-s01.png`, `ui-slides-s02.png`, `ui-slides-s04-byok.png`, `ui-sheets-executive.png`).

### v0.4 Visual Polish, `2nd Official` Showcase Renders & Architecture Documentation

- [x] Added `"text"` layer support (`svg.ts`, `schema.ts`, `archetypes.ts`), `<prefix>_svg` vs `<prefix>_txt_N` collision exemption (`linter.ts`), and pre-`_txt_N` z-order injection (`ooxml-motion.ts`), upgrading Slide 2 (`Deterministic Sync Architecture`) to a labeled 4-stage `<p:grpSp>` pipeline (`18` `<a:custGeom>` paths).
- [x] Fixed `solveSwimlane` horizontal arrow spacing (`gapX = 0.72"`) and added `73,152` EMU vertical clearance + `rot90` (`rot="5400000"`) `V → H → V` routing (`diagrams.ts`) for clean cross-lane `ARR Engine -> Forma Links` connectors.
- [x] Copied all 9 COM-rendered PNG previews into `benchmarks/2nd Official/Forma/renders/`, documented the **~2 min** combined Sheets + Slides benchmark & full v0.4 architecture in `benchmarks/2nd Official/comparison.md` and `README.md`, and passed all 5 verification gates.

### v0.4 Phase 6 — Native Multi-Layer Vector Diagrams & AI SVG Primitives

- [x] Extended `CompiledSvgElement` & `shapes/svg.ts` with non-square `viewBoxW`/`viewBoxH`, all 6 SVG primitives (`path`, `rect`, `circle`, `line`, `polygon`, `polyline`), `fill`, `fillOpacity` (`<a:alpha>`), `stroke`, `strokeWidthPt`, `strokeDash` (`"solid"|"dashed"|"dotted"`), and grouped `<p:grpSp>` + layered `<p:sp><a:custGeom>` OOXML emission compatible with `deduplicateShapeIds` and `!!morphKey`.
- [x] Added semantic vector color resolution (`"accent"`, `"primary"`, `"surface"`, `"muted"`, hex via `resolveAccessibleGraphicColor >= 3.0:1`), shared `buildVectorBlockElements`, and `"vector"` / `"svg"` block support across `canvas` (`archetypes.ts`) and `bento` (`shapes/bento.ts`).
- [x] Added `parseFlowSpec` shorthand (`"A [sliders] -> B => *C* [link]"`), `DiagramGroupSchema` container zones (`groups`), and `"swimlane"` + `"flywheel"` diagram solvers in `normalizer/index.ts`, `schema.ts`, and `shapes/diagrams.ts` preserving glued `<p:cxnSp>` connectors and `73,152` EMU clearance.
- [x] Updated `SUITE_CONTRACT` (`685` estimated tokens `<= 1,100`), `skills/forma-suite/SKILL.md`, `.opencode/skills/forma/SKILL.md`, `README.md`, `benchmarks/2nd Official/comparison.md`, and `phase11-v04-craft.test.ts` (`7/7` v0.4 tests green; `21/21` files, `80/80` tests passing).

### v0.4 Phase 5 — Unified DX Contract, Media Hygiene Fix & `2nd Official/Forma` Showcase

- [x] Fixed `normalizeMediaPrefixedParts` in `mcp/src/core/slides/adapter.ts` to skip empty `ppt/media/` zip entries (`!base`), eliminating spurious `"ppt/media/forma_"` entries, and fixed ECMA-376 `<drawing>` placement vs nested `<cfRule><extLst>` (`findTopLevelWorksheetChild` in `ooxml-charts.ts`), diagram `stepBadge`/`icon` clearance (`diagrams.ts`), `buildHeader` subheadline clearance (`archetypes.ts`), and `SlideSchema` canvas overlap validation (`schema.ts`).
- [x] Rebuilt `benchmarks/2nd Official/Forma/{v1.xlsx,v1.pptx,book.forma.json,deck.forma.json,project.forma.json}` clean-room (`723 ms` end-to-end, `403.7 ms` QuickJS): `68` formulas, `2` Excel charts, `12` merges (`Inter` + `IBM Plex Mono` in `xl/styles.xml`), `6` slides (`0` auto-fit downgrades, `6` `.fntdata` for `IBM Plex Sans`/`IBM Plex Serif`/`IBM Plex Mono`, `10` `<a:custGeom>` vectors incl. `1` `<p:grpSp>`, `3` glued connectors, `23` resolved link consumers).

### v0.4 Phase 4 — Forma Sheets v0.4 Institutional & Dashboard Craft

- [x] Added `RangeMergeCommand` (`range.merge`), `spanCols` on KPIs, `dataBars` on table columns, `showZerosAsDash`, and extended `swiss-editorial-sheet` + `ib-navy-model` combos (`commands.ts`, `schema.ts`, `combos.ts`, `normalizer.ts`).
- [x] Upgraded `layout.ts` with pre-scanned `maxTableCol` for full-width merged sheet banners (`A1:<EndCol>1`, `A2:<EndCol>2`) and balanced multi-column KPI dashboard grids (fixing empty trailing columns above wide tables while preserving 1-col KPI layout on standalone summary sheets).
- [x] Unified `xl/styles.xml` fonts in `compiler.ts` & `sheets/adapter.ts` (`Inter` + `IBM Plex Mono`, zero `Calibri` leakage), wired `data-bars` conditional formatting & zero-dash accounting formats, and updated `auditXlsxBuffer` (`linter.ts`) for merged banner/KPI spans (`tsc` + Vite build green).

### v0.4 Phase 3 — Bespoke 12-Column `canvas` Archetype & Keynote Auto-Morph Engine

- [x] Added declarative `"canvas"` archetype (`12×6` grid, `card`/`hairline`/`dark`/`accent`/`plain` styles, all block kinds) across `schema.ts`, `normalizer/index.ts`, `archetypes.ts`, `combos/index.ts`, and `linter.ts`.
- [x] Added deterministic `12×6` grid overlap rejection in `CanvasSlotsSchema` and `lintSlide` so colliding bespoke blocks fail loudly before export.
- [x] Upgraded `motion/index.ts`, `ooxml-motion.ts`, and `adapter.ts` for automatic cross-slide `!!forma_<morphKey>` pairing (`p14:dur="900"`) while excluding static chrome (`eyebrow`, `footer*`, rules) from Morph renaming (`tsc` + Vite build green).

### v0.4 Phase 2 — Multi-Variant Archetypes, Editorial Micro-Visuals & Polish Depth

- [x] Extended `schema.ts` & `normalizer/index.ts` with multi-variant selectors, `heroStats[]`/`heroVisual` on `title`, `stats[]` on `two-column`, `heroMetrics[]` on `comparison`, `stepBadge` on `diagram`, `spotlightSeries` on charts, and `sparkline`/`progress-bar`/`stat-row`/`divider`/`pill`/`image` on `bento`.
- [x] Implemented all archetype variants in `archetypes.ts`, `shapes/diagrams.ts` (`numbered-pillars` + `stepBadge`), and `shapes/bento.ts` while preserving 100% identical v0.2/v0.3 defaults when `variant` is omitted.
- [x] Added `spotlightSeries` series dimming + selective `<c:dLbls>`, DrawingML `<a:gradFill>`/`<a:outerShdw>`, and `forma_` media prefixing in `slides/adapter.ts` (`tsc` + Vite build green).

### v0.4 Phase 1 — Editorial Typography Triad, Narrative Chrome & Slide Pacing Foundation

- [x] Bundled `IBMPlexSerif-{Regular,Bold}.ttf` & `IBMPlexSans-{Regular,Bold}.ttf` (SIL OFL 1.1) in `assets/fonts/`, verified via `opentype.js`, updated `NOTICE` and `core/shared/fonts.ts`, and registered `IBM Plex Serif` + `IBM Plex Sans` in `FontFamilySchema`, `linter.ts`, and `adapter.ts` (`embedDeckFontsInPptx`).
- [x] Added `editorial-serif` extended combo (`IBM Plex Serif` display + `IBM Plex Sans` body + `IBM Plex Mono` eyebrows + `altDarkTheme` + `alternatingDarkLight: true`) while preserving all 8 core combos in `listAllCombos()`.
- [x] Added `subheadline`, `sourceFootnote`, `cardStyle` (`"cards"|"hairline"|"borderless"`), `surfaceMode` (`"light"|"dark"`), `variant`, and `autoDarkPacing` across `schema.ts`, `normalizer/index.ts`, `sdk.ts`, `links.ts`, `archetypes.ts`, and `shapes/bento.ts` (`tsc` + Vite build green).

### v0.4 Phase 0 — Regression Lock Verification & Benchmark Hygiene

- [x] Verified `benchmarks/lock-slides-regression.mjs` resolves `benchmarks/1st Official/{summary.json,comparison.md}` cleanly with `node benchmarks/lock-slides-regression.mjs --verify` (`73/73` tests passed, `17/17` v0.2 SHA-256 hashes matched, `0` regressions, `0` vanished).
- [x] Confirmed `benchmarks/1st Official/` and `benchmarks/2nd Official/{gemini,manus}` remain untouched.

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

### v0.3.2 Visual Craft & Editorial Polish — Sheets `.xlsx` & Slides `.pptx`

- [x] **Forma Sheets Typography, Spacing, Borders & KPI Cards:** Extended `CellSetCommand` (`commands.ts`), `ExcelJsSheetAdapter` (`sheets/adapter.ts`), `compiler.ts`, `layout.ts`, `normalizer.ts`, `schema.ts`, `linter.ts`, `sheets-routes.ts`, and Browser Studio (`apps/browser/src/types.ts`, `SheetsStudio.tsx`) with optional sheet `title`/`subtitle` banners, `fitToWidth`/`fitToHeight` print passthrough (`fitToHeight: false` -> `0`, `0.4/0.5"` margins), explicit Calibri sizing, `middle` vertical alignment, `indent: 1`, `wrapText: false`, centered headers, row heights (`30pt` headers, `21pt` data/assumptions rows, `26pt` totals, `30pt` KPI tiles), `#FFFFFF` KPI tiles (`#E5E1D8` border + thick accent left stripe + inherited `$#,##0.0"M"`/`0.0%` formats even for `cellOverrides` and omitted KPI `format`), `#FAF9F6` even-row zebra fills, `#E5E1D8` data hairlines, explicit `showGridLines: !hideGridlines` persistence, and `Assumptions` duplicate-`Unit` deduping.
- [x] **Native OOXML Excel Chart Aesthetics (`sheets/ooxml-charts.ts`, `layout.ts`):** Expanded default chart span to `7×14`, added clean white `#FFFFFF` rounded container framing (`<c:spPr>` `#E5E1D8` border), `<c:majorGridlines>` `#E5E1D8` hairlines, muted `9pt` Calibri axis & legend `<c:txPr>`, `12.5pt` bold titles, `<c:gapWidth val="80"/>` / `<c:overlap val="-15"/>` bars, and primary-series `<c:dLbls><c:showVal val="1"/>` data labels.
- [x] **Forma Slides Editorial `v0.3.2` Mode & DX Hardenings (`schema.ts`, `sdk.ts`, `combos/index.ts`, `normalizer/index.ts`, `archetypes.ts`, `shapes/bento.ts`, `shapes/diagrams.ts`, `slides/adapter.ts`, `linter.ts`, `links.ts`, `executor.ts`, `contracts.ts`, `server.ts`):** Updated `describe("suite")` with all 10 archetype signatures & `bento` block shapes (`<= 1,100` tokens), added actionable slot/archetype validation errors, snapped `colSpan`, inferred `bento` `chart`/`metric`/`dataLink` and `comparison` array rows/highlighted columns (`highlightColumn`), normalized `kicker`/`detail`/`themeOverrides` aliases (`typeScalePt.{display,heading,kpi}`), pruned stale unlocked link consumers, isolated `dryRun` probes, added `formulaErrors` to `audit.sheets`, enabled atomic temp+rename writes, defaulted MCP to `FORMA_FONT_MODE=bundled-inter` (0 `Inter→Arimo` substitution warnings), and upgraded `"editorial"` Slides (`>= 88pt` cover titles, `>= 38pt` inner headings, `12pt` uppercase eyebrows on all slides, running footers on slides 2+, `0.06"` accent bars, `0.14/0.18"` card margins, `40pt` KPI figures, `16pt` diagram labels + large triangle arrowheads, and live-referenced PPTX charts with `<c:majorGridlines>`, `<c:dLbls>`, `gapWidth="60"`, axis `sz="900"`). Added `mcp/src/__tests__/phase8-visual-polish.test.ts` (`3` tests) while keeping `17/17` v0.2 SHA-256 hashes unchanged.

### v0.3.3 Bench-07 P0 Correctness & P1/P2 Visual Craft Hardening

- [x] **P0 #1 & #2 (Sheets Chart Data Binding + `chartDataValid` Audit):** Fixed `core/sheets/compiler.ts` (`resolveTableChartSpan`) so `[header:*]` and multi-column `seriesRefs` expand/strip header rows to data body (`firstDataRow..lastDataRow`) and split multi-column series into one `<c:ser>` per column (`<c:tx>` from `headerRow`, `cat` = row keys, `val` = non-zero numeric data), warn on simultaneous `table` + `source` (`CHART_SOURCE_PRECEDENCE`), and emit `<c:legend>` (`<c:legendPos val="b"/>`) cleanly in `ooxml-charts.ts`. Added `auditXlsxChartData()` in `ooxml-charts.ts` wired into `ExcelJsSheetAdapter.runBatch`, `auditXlsxBuffer`, `compileWorkbook`, and `audit.sheets.chartDataValid` to fail loudly on non-numeric/header-row refs or zeroed `numCache` mismatches. Skipped overflowing row 1/2 `A1` banner titles when measuring column `A` truncation risk in `auditXlsxBuffer`.
- [x] **P0 #3, #4 & #5 (Slides Highlight Contrast, Locked-Slide Immutability, `themeOverrides` Persistence):** Added `mixHexColors`, `isDarkHex`, `resolveThemeBorderColor`, `resolveChartSeriesPalette` to `core/slides/contrast.ts`. Updated `compileComparisonSlide` + `adapter.ts` so `highlightColumn` headers use accent fill (`>= 4.5:1` auto-contrasted text) and body cells tint `16%` accent over row surfaces (`>= 4.5:1` via `resolveAccessibleTextColor`). Added `DeckDocument.themeOverrides` (`ThemeOverridesSchema`) and `NativeSlide.lockedTheme`/`lockedStyleVersion` in `schema.ts`/`combos/index.ts`/`sdk.ts`/`archetypes.ts` so `applyCombo` persists & re-applies `themeOverrides` while locked slides keep exact `0 B` XML parity.
- [x] **P1 Visual Craft (`#6`–`#15`):** Re-themed PPTX charts from `surface`/`textMuted`/`borderColor`/high-contrast series palette + deck `fontFace` (never hardcoded `#FFFFFF`/`#E5E1D8`/`Arial`); enabled primary-series `<c:dLbls><c:showVal val="1"/>` (`<= 3` series); embedded bundled TTFs as spec EOT v2.2 `ppt/fonts/font*.fntdata` + `<p:embeddedFontLst>` + `theme1.xml` major/minor typefaces; sized `metric-cards`, `comparison` rows (`rowH`), and `diagram` nodes proportionally; added `paraSpaceBeforePt` (`<a:spcBef>`) on bullets, `0.08"` connector endpoint clearance (`diagrams.ts`), `0.08"` Bento chart title gutter, unified `resolveThemeBorderColor`, `12.433"` cover right-edge alignment, and populated speaker notes via `addNotes`.
- [x] **P2 DX & Audit Completeness:** Promoted block-level `kpi` & string `value: "=@..."` to `kpi-banner` formulas in `sheets/normalizer.ts` + `semantic-refs.ts` and documented in `SUITE_CONTRACT`; added `lockedSlidesPreserved`, `lockedRangesEnforced`, `chartDataValid`, `oracleAvailable`, and `strictOracle` fail-loud option + fallback warning (`executor.ts`, `server.ts`); fixed `detectStaleLockedConsumers` false positive on compound strings (`links.ts`); populated `project.forma.json.artifacts` & `verifiedBy`; enforced `<calcPr fullCalcOnLoad="1"/>`, `"Total / Avg"` mixed summary label, consistent print `pageSetup.showGridLines: false` + `fitToHeight: 0`; made `dataLink` charts omit dead `labels`/`series` stubs in `deck.forma.json`. Added `mcp/src/__tests__/phase9-bench07-fixes.test.ts` (`3` tests).
- [x] **v0.3.3 Post-Benchmark Follow-Up Fixes (`opencode-v033-report.md`):** Fixed hybrid dark+light override contrast on PPTX charts (`mutedColor`/`textColor` `>= 4.5:1`, `resolveChartSeriesPalette` + `resolveAccessibleGraphicColor` `>= 3.0:1`), `s04` diagram icons/connectors & bento SVGs (`>= 3.0:1` against surface/background), workbook chart `<c:dLbls>` target (`/\bending\b/i` before `income`/`last` so `Ending ARR` gets labels instead of `Begin ARR`), non-zero `<xdr:xfrm>` anchor extents in `drawing*.xml`, and `docProps/app.xml` font list syncing when embedding bundled fonts (`Inter`). Verified all gates cleanly (`19/19` Vitest files, `70/70` tests, `17/17` v0.2 hashes, `bench-07-suite-model-sync` `passed: true` in `745.36 ms`).

- [x] v0.2 Phase 0–5, visual polish, and Benchmark 06 (3-way Series Seed pitch) — see git history.
- [x] OpenCode + Forma v0.2: `118.79 s` total vs Manus `823 s` (`6.9×`) and Gemini `1,563 s` (`13.2×`); `12/12` glued connectors, `22` vector icons, `10/10` animated slides, byte-identical locked slides.

## Next

- [x] **Phase 3:** Sheets brain — schema, 6 combos, normalizer, linter, compiler, splicer, SDK + skills.
- [x] **Phase 4:** end-to-end `forma.links.sync()` + unified `forma` CLI v0.3.
- [x] **Phase 5:** Unified Browser Studio (Hub + Sheets Studio + Links drawer).
- [x] **Phase 6:** Benchmark 07 (suite moat proof) + docs + GridCraft cloud build check.
- [x] **v0.3.1 Suite Architecture Upgrade (Phases 0–4):** `describe("suite")`, semantic `@` refs, native OOXML Excel charts, unified contrast & provenance, Turn 2 `setOutputs` + `lastLayoutMap` + `forma diff --xlsx`.
- [x] **v0.3.2 Visual Craft & Editorial Polish:** Excel typography/spacing/KPI card/native chart polish + opt-in-compatible `styleVersion: "editorial"` Slides default (`17/17` v0.2 SHA-256 hashes green).
- [x] **v0.3.3 Bench-07 P0 Correctness & P1/P2 Hardening + Post-Benchmark Polish:** Workbook chart `[header:*]` multi-series binding + `Ending ARR` data labels + non-zero `xdr:xfrm` + `chartDataValid`, `highlightColumn` contrast, locked slide `0 B` immutability + `themeOverrides` persistence, hybrid dark/light graphic & axis contrast (`contrast.ts`, `diagrams.ts`, `bento.ts`, `adapter.ts`), EOT font embedding + `docProps/app.xml` alignment, proportional containers, lock/artifact audit completeness (`19/19` Vitest files, `70/70` tests).
- [x] **v0.3.5 Suite & Slides Perfection Hardening (96/100 local; 100/100 CI):**
  - **P1-1:** Bundled `InterTight-{Regular,Medium,SemiBold,Bold}.ttf` & `IBMPlexMono-{Regular,Medium,SemiBold,Bold}.ttf` (SIL OFL 1.1) in `assets/fonts/` + `NOTICE`; added `fontFamilyDisplay` / `fontFamilyMono` overrides, `112pt` cover / `44pt` KPI scale, mono `12pt` eyebrows, 3-family `<p:embeddedFontLst>` (6 `.fntdata`), `theme1.xml` major/minor, and `docProps/app.xml`.
  - **P1-2 & P1-3:** Added strict `>= 4.5:1` editorial text contrast guard & `auditPptxSlideTextContrast()` (`#E84D37 -> #B93220` at `5.93:1` while keeping `#E84D37` fills/bars), and `resolveAccessibleGraphicColor()` across all `bento`/`metric-cards`/diagram bars (`0` raw `#00E5FF` after `obsidian-architect`).
  - **P1-4 & P2-4:** Threaded `fontFamily` through `WorkbookSpec` / `SheetComboPreset` / `adapter.ts` / `ooxml-charts.ts` (`Inter` across `xl/charts/*.xml` and `ppt/charts/*.xml`, `0` Calibri); normalized explicit `showGridLines` + `<printOptions horizontalCentered="1" gridLines="0"/>` on all tabs before `<pageMargins>`.
  - **P2-1..P2-6:** Added `.github/workflows/ci.yml` + `--strict-oracle` CLI gate, deterministic `normalizeChartPartNames()` (`ppt/charts/chart1.xml` across Turn 1 & Turn 2), exact integer `73,152` EMU `s04` connector clearance (`diagrams.ts`), zero Tier-2 auto-fit downgrades on `Bench-07` (`compileTitleSlide` height, `s04` width solve, `s05` `22pt` col titles) + `autoFitDowngrades`, `v0.3.5` `SUITE_CONTRACT`, and new `audit` signals (`workbookFontFamily`, `chartPartName`, `connectorClearanceEMU`, `autoFitDowngrades`). Verified in `mcp/src/__tests__/phase10-v035-perfection.test.ts` (`20/20` files, `72/72` tests), `17/17` v0.2 hashes, `bench-07-suite-model-sync`, and clean-room `benchmarks/Bench-07-v035-Test/`.
- [x] **v0.3.7 Shared OOXML `<c:dLbls>` Schema Fix, OpenCode Skill Sync & `2nd Official` Benchmark:** Extracted `mcp/src/core/shared/ooxml-chart-labels.ts` (`buildChartDataLabelsXml`, `resolveDefaultDLblPos`, `validateChartDLblsSchema`), fixed `<c:dLbls>` child sequence (`numFmt -> txPr -> dLblPos -> ...`) and chart-type `dLblPos` (`bar/pie -> outEnd`, `area -> ctr`, `line/scatter -> t`) across both `core/sheets/ooxml-charts.ts` and `core/slides/adapter.ts`, wired `validateChartDLblsSchema` into `auditXlsxChartData` (`chartDataValid`), enforced `.strict()` on `ThemeOverridesSchema`, added parameterized chart matrix tests (`phase10-v035-perfection.test.ts`, `73/73` green). Updated `benchmarks/lock-slides-regression.mjs` for renamed `benchmarks/1st Official/` (`17/17` v0.2 hashes), synced `.opencode/skills/forma/SKILL.md` to v0.3.7, and completed `benchmarks/2nd Official/` (`Forma` `1.5 min` / `329.35 ms` MCP `execute()` vs `Gemini` `10 min` vs `Manus 2.0` `17 min` — `68` formulas, `2` xlsx charts, `1` linked pptx chart, `6` `.fntdata` font triad, `3` glued connectors at `73,152` EMU, `9` `<a:custGeom>` vectors, `19` resolved links, `0` desktop Excel COM repairs). Removed temporary `Bench-07-v03*-Test` scratch directories and updated `README.md` & `benchmarks/2nd Official/comparison.md`.
- [ ] Run cloud workflows (`build-sheets-engine.yml` with `gridcraft_ref=v0.20.0`, `build-slides-engine.yml`) if updated engine `.exe` artifacts are desired.
- [ ] Smoke-test `forma-slides.exe` desktop window & PowerPoint playback locally before demo recording.
- [ ] Record 60–90s Hackathon Demo Video & Short Reels.

## Blockers

- None.

## Known gaps (tracked, not blocking)

- `engine/slides-src/` is missing `packaging/`, `ATTRIBUTION.md`, and `contributors/`, so `cargo test` / `cargo xtask assets` fail there. This is pre-existing and does **not** affect `cargo build --release` (the only thing CI runs). The Rust tree's tests were therefore not run — the rebranded constants and their assertions should be confirmed by a cloud `cargo test` run.
- `assets/brand/forma/` (suite logo/banner) is still an empty drop-in slot; the legacy root `assets/logo.png` and `assets/banner.png` remain in use.
- `.github/workflows/build-sheets-engine.yml` and `.github/workflows/build-slides-engine.yml` are present in the uncommitted working tree and not yet pushed to `origin/main` (per "do not commit unless asked"), so `gh workflow list` only sees `build-engine.yml` on remote `main` until committed and pushed.
