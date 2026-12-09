# Forma v0.2 — Final Upgrade Specification

Forma v0.2 upgrades all four surfaces (**MCP, CLI, Desktop App, and Browser App**) around three goals: **beating raw AI in 1 turn** (speed, glued vector shapes, and Keynote-grade Morph motion), introducing **4D Combo Presets** (1-line visual + layout + shape + motion bundles), and replacing the utilitarian app and generic AI chat sidebar with an **editorial-grade studio UI** adapted cleanly on top of DeckCraft.

---

## 1. Unified v0.2 Architecture (The Warm Core Spine)

To eliminate cold-start lag and keep Desktop, Browser, CLI, and MCP visually and behaviorally identical, all four surfaces share one **Warm Forma Daemon (`forma-core`)** and one **Design Token Contract (`forma-tokens.json`)**:

```text
forma/
├── spec/
│   ├── FORMA_V0.2_SPEC.md       # This master spec
│   └── forma-tokens.json        # Single source of truth for Desktop (egui) + Browser (Tailwind) UI
├── engine/                      # Pre-built cloud-compiled binaries (never cargo build locally)
│   ├── forma-slides.exe         # Rebranded & restyled DeckCraft Desktop + headless renderer
│   └── forma-slides-wasm/       # DeckCraft WASM renderer for Browser App (zero-install preview)
├── core/                        # Warm TypeScript brain (Node 22.18+/24 LTS, zero DOM imports)
│   ├── combos/                  # 8 4D Combo Presets (Theme + Pacing + Shape Grammar + Motion)
│   ├── shapes/                  # Glued <p:cxnSp> diagram solvers + SVG-to-DrawingML (<a:custGeom>)
│   ├── motion/                  # p159:morph (!! auto-match) + decel="80000" easing + profiles
│   ├── normalizer/              # Host-side synonym fixer + 4-stage Auto-Heal (zero retry tax)
│   ├── daemon.ts                # Warm runtime (pre-loaded opentype fonts, Lucide paths, QuickJS)
│   ├── mcp-server.ts            # Lean stdio MCP (800-token execute() + 25-line Golden Example)
│   └── cli.ts                   # `forma` v0.2 CLI (build, restyle, preview, clone-brand, bench)
├── apps/
│   ├── browser/                 # Forma Browser Studio (React + Tailwind + DeckCraft WASM + AI Director)
│   └── desktop-patch/           # Surgical Rust UI/theme overlay applied to forked deckcraft-src/
└── skills/
    └── forma-slides/SKILL.md    # Ultra-slim 350-token taste & 1-turn speed contract

```

**Core Performance Contract:**

* **Startup Pre-Warm:** Load `Carlito`/`Arimo`/`Inter` `opentype.js` font buffers, 150 Lucide SVG paths, Combo Preset definitions, and the `quickjs-emscripten` WASM module **once** on daemon/MCP boot. Reset only the sandbox context between executions.
* **Single-Batch Handoff:** Never spawn `forma-slides.exe` per slide. Pass the entire deck IR in one batch payload (or over a persistent local IPC/HTTP bridge on `127.0.0.1`) so end-to-end local build stays **under 300 ms**.

---

## 2. Combo Presets System (4D Design Packages)

A **Combo Preset** is not just a color palette. It is a deterministic **4-dimensional package** binding **Theme + Layout Pacing Grammar + Shape Language + Motion Choreography** into a single token (`combo: "swiss-keynote"`).

### The 8 Flagship v0.2 Combos

| Combo ID | Palette & Typography | Shape & Layout Grammar | Motion Choreography | Best Use Case |
| --- | --- | --- | --- | --- |
| **`swiss-keynote`** *(Default)* | `#FAF9F6` Alabaster, `#111214` Ink, `#E84D37` Coral; `Inter` SemiBold | Crisp `6px` radii, hairline `1px` cards, 12-col asymmetric Bento + `chevron-process` | `executive-snappy` (`180ms`, `decel="80000"`) + auto `morphFrom` between narrative beats | Product launches, demos, founder decks |
| **`obsidian-architect`** | `#0E0E10` Matte Black, `#18181B` Surface, `#00E5FF` Cyan, `#C9A961` Brass; `Inter` + `JetBrains Mono` | Sharp `4px` radii, subtle cyan hairline borders, `architecture` & `layered-stack` glued diagrams | `cinematic` (`250ms` header fade → `120ms` staggered node build + `pulse` on highlighted node) | Technical RFCs, AI/system architecture, hackathons |
| **`boardroom-editorial`** | `#FFFFFF` Pure White, `#0F172A` Navy, `#B48A3E` Muted Gold; crisp `Inter` + tabular numbers | Structured `metric-cards`, `comparison` matrices, `chart-takeaway`, subtle bottom rules | `data-reveal` (clean `fade`, charts animate `byCategory`, zero gimmicky fly-ins) | Investor updates, QBRs, executive briefings |
| **`venture-pitch`** | Alternating Dark Hero (`#111214`) & Crisp Light (`#FAFAFA`) slides + `#4F46E5` Indigo | Oversized KPI typography, `funnel` + `timeline` + `matrix2x2`, high visual contrast | Aggressive `morphFrom` zoom transitions + `220ms` eased `fly_in` stat reveals | Seed / Series A pitch decks |
| **`academic-clarity`** | `#FCFCFA` Paper, `#1E293B` Slate, `#2563EB` Cobalt, `#16A34A` Emerald | High-legibility callout blocks, `flow` + `cycle` diagrams, clean step numbering | `stagger_bullets` + `dim-others` emphasis to focus attention one concept at a time | Teaching, research talks, technical explainers |
| **`blueprint-spec`** | `#F4F6F8` Drafting Tint, `#0B132B` Ink, `#1D4ED8` Blueprint Blue; monospace micro-labels | `2px` sharp frames, `1px` technical callout lines, `hub-spoke` + `architecture` + corner badges | Mechanical crisp `wipe` (left-to-right, `200ms`, `decel="65000"`) | Engineering reviews, hardware/spec walkthroughs |
| **`minimal-story`** | `#F7F4EF` Warm Sand, `#1C1917` Espresso, `#C2410C` Terracotta | 50%+ negative space, giant `quote` slides, single-focus hero visuals, clean 2-col splits | Slow editorial `fade` (`400ms`) + silky `morphFrom` scene shifts | Keynotes, storytelling, brand narratives |
| **`data-warroom`** | `#F8FAFC` Cool Surface, `#0F172A` Graphite, `#059669` Positive / `#DC2626` Negative deltas | Dense multi-KPI Bento grids, dual-axis bar/line charts, highlighted variance pills | `data-reveal` (`bySeries` chart build + `dim-others` on non-active KPI cards) | Growth analytics, financial models, ops reviews |

### Combo Engine Behavior

1. **Deck-Level Variety Enforcer:** Each Combo defines a `pacingRules` pattern (e.g., never allow 2 identical layouts back-to-back; require at least 1 diagram or Bento slide per 3 slides). If an agent outputs 4 flat bullet slides in a row, Forma silently upgrades slide 2 into a `chevron-process` or `bento` grid matching the active Combo.
2. **Instant Non-Destructive Restyle (`applyCombo`):** Switching a deck from `swiss-keynote` to `obsidian-architect` updates palette tokens, card radii, border widths, diagram connector colors, icon tints, and `<p:timing>` choreography across every `native` slide in under 100 ms—while leaving `lockedByHuman` and `passthrough` slides untouched.
3. **Custom Brand Combos:** Running `forma clone-brand corp.pptx --save-combo acme` extracts colors, fonts, and clean blank layout into a reusable local Combo Preset.

---

## 3. MCP & Skill Upgrade (The 1-Turn Speed & Shape Moat)

### A. Strict MCP vs. Skill Boundary (Cut Agent Thinking Time by 50%+)

| Surface | Hard Token Cap | Contents | Strictly Forbidden |
| --- | --- | --- | --- |
| **`execute(code)` MCP Tool Description** | **~800 tokens** | Compact `.d.ts` signatures (`createDeck`, `patchSlide`, `morphFrom`, `applyCombo`, `getOutline`) + **1 complete 25-line Golden Example** demonstrating Combo + Bento + Glued Diagram + Icon + Morph. | Prose tutorials, exhaustive icon lists, architecture lore. |
| **`skills/forma-slides/SKILL.md`** | **~350 tokens** | **5 hard execution rules only:** (1) Always build new decks in **1 single `forma.createDeck()` call**; (2) Always pick a `combo` preset instead of specifying hex colors manually; (3) Mix `bento` and `diagram` on at least 40% of slides; (4) Chain related slides with `morphFrom`; (5) Never invent raw coordinates. | Repeating TypeScript API docs already inside the MCP schema. |

### B. Upgraded `@forma/sdk` v0.2 Surface

```ts
declare const forma: {
  // 1-TURN GREENFIELD BUILDER
  createDeck(spec: {
    title: string;
    combo?: "swiss-keynote" | "obsidian-architect" | "boardroom-editorial" | "venture-pitch"
          | "academic-clarity" | "blueprint-spec" | "minimal-story" | "data-warroom" | string;
    themeOverrides?: Partial<ThemeTokens>;
    slides: SlideInput[];
  }): DeckBuildReport;

  // SURGICAL & RESTYLE OPERATIONS (0 byte-diff on locked/passthrough slides)
  applyCombo(comboId: string): DeckBuildReport;
  getOutline(): SlideSummary[];
  patchSlide(slideId: string, patch: Partial<SlideInput>): void;
  morphFrom(sourceSlideId: string, overrides: SlideInput): string; // Auto-tags !! keys + p159:morph
  reorderSlides(ids: string[]): void;
  deleteSlide(slideId: string): void;
  getSourceMaterial(name?: string): string;
};

```

### C. Shape, Diagram & Motion Upgrades (Where Raw AI Fails)

1. **8 Glued-Connector Diagram Solvers (`layout: "diagram"`):** `flow`, `architecture`, `cycle`, `funnel`, `hub-spoke`, `matrix2x2`, `chevron-process`, `layered-stack`. Pure TypeScript layout solver computes non-overlapping boxes sized via `opentype.js` and emits **real PowerPoint glued connectors** (`<p:cxnSp>` with `<a:stCxn>` / `<a:endCxn>`). Dragging any node in PowerPoint keeps arrows snapped cleanly.
2. **Native SVG-to-DrawingML Compiler (`forma.icon` & `kind: "svg"`):**
* Bundle 150 Lucide vector icons compiled directly into native `<a:custGeom>` shapes tinted to the active Combo accent—never blurry PNGs.
* **Fuzzy Icon Matcher:** Map unknown names (`"growth-chart"`, `"ai-brain"`) to nearest Lucide vector silently so typos never trigger an LLM retry.
* Allow custom inline SVG path primitives (`d="M... C... Z"`) compiled straight to editable PowerPoint vector shapes.


3. **12-Column Auto-Layout Bento Grid (`layout: "bento"`):** Composable `colSpan: 3|4|6|8|12` + `rowSpan: 1|2` blocks (`metric`, `bullets`, `chart`, `diagram`, `callout`, `quote`, `svg`) with deterministic 8 pt grid snapping and `resolveCollisions()`.
4. **Keynote-Grade Motion (`ooxml-motion.ts` v2):**
* **Auto-Morph:** `morphFrom()` prefixes matching element `p:cNvPr/@name` attributes with `!!forma_<key>` and injects valid `p159:morph` transitions.
* **Physics Easing:** Default `decel="80000"` on every `fly_in`, `wipe`, and `zoom` `<p:cTn>` node.
* **Focus & Data Builds:** Support `byCategory` / `bySeries` chart builds and `dim-others` emphasis animations.


5. **Forgiving Alias Normalizer + 4-Stage Auto-Heal (Zero Retry Tax):**
* Normalize common LLM key drift (`title`/`header` → `heading`, `bullets`/`points` → `items`, `kpi` → `metric`) before Zod validation.
* Auto-heal overflow in under 30 ms (1: step font down to `bodyMin` → 2: tighten card padding → 3: rebalance adjacent column/bento spans → 4: auto-split >35% overflow onto `s04b` with a warning) instead of hard-rejecting and burning a 10-second retry turn. Keep `strict: true` for CI tests.



---

## 4. CLI Upgrade (`forma` v0.2)

Upgrade `forma` into a fast, scriptable Swiss Army knife for both terminal agents and automated benchmarking:

| Command | Behavior |
| --- | --- |
| `forma init [name] --combo <id>` | Scaffolds a project folder with `deck.forma.json` pre-bound to a Combo Preset. |
| `forma build <file> [--combo <id>] [-o out.pptx]` | Runs normalizer → diagram/bento solver → auto-heal → SVG-to-DrawingML → eased motion → single-batch `.pptx` build. Prints a crisp 1-line telemetry bar (`8 slides · 184ms · 0 overflows · 2 auto-heals`). |
| `forma restyle <file> --combo <id>` | Hot-swaps the Combo Preset across all unlocked native slides and rebuilds. |
| `forma preview <out.pptx> --slides 1,3 --png` | Renders specific slides to PNG via headless `forma-slides.exe` for instant visual spot-checks. |
| `forma clone-brand <corp.pptx> --save-combo <name>` | Extracts corporate theme colors, fonts, logos, and clean blank layout into a reusable Combo Preset. |
| `forma diff <old.pptx> <new.pptx>` | Verifies **0 byte-diff** on `lockedByHuman` and `passthrough` slides plus XML namespace validity. |
| `forma serve [--port 4173]` | Starts the warm local Forma daemon + Browser Studio UI + live IPC bridge for the Desktop App. |
| `forma bench --suite benchmarks/` | Runs timed A/B benchmarks (Forma vs. raw baseline) tracking: LLM turns, wall-clock seconds, local compile ms, overlap count, overflow count, and PowerPoint clean-open rate. |

---

## 5. Redesigning the AI Chat Section → The "AI Director"

Generic chat bubbles (`User:` / `Assistant:` grey pills + walls of markdown) make creative software look like a cheap wrapper. Replace the chat sidebar with an **Editorial AI Director** modeled after Cursor Composer + Figma AI + Linear.

### 5 Rules That Make the AI Panel Instantly Attractive

1. **Zero Chat Bubbles — Use an Editorial Action Feed:**
* User instructions render as clean, left-aligned hairline prompt headers (`#111214` Medium 13px with a subtle `2px` `#E84D37` left accent bar).
* AI responses render as **Structured Execution Cards** (`#FFFFFF` card on `#FAF9F6` panel, `1px solid #E7E5DF`, `10px` radius) instead of raw text paragraphs:
* **Top status bar:** `[✓] Updated 3 slides · 142ms · 0 overflows` + **1-click `Revert` pill**.
* **Visual Diff Strip:** Clickable mini 16:9 thumbnails of only the slides touched, with hover-to-compare *Before / After* and tiny pill tags (`+Morph`, `Auto-Healed`, `Glued Flow`).
* **Collapsible Code Drawer:** The `execute(code)` script is collapsed by default behind a sleek `View Script (18 lines)` disclosure button—never cluttering the feed with raw TypeScript.




2. **Smart Composer Bar (Bottom-Anchored, Floating Card):**
* Rounded `12px` pure white `#FFFFFF` input box with subtle border glow (`#E84D37` at 25% opacity) on focus.
* **Context Chips Row (Top of input):** Auto-attaches active selection (`@s03`, `@diagram_1`, `@locked: s01`) with `×` to remove. Typing `@` pops up a crisp fuzzy menu of slides, locked elements, or imported source docs.
* **Bottom Controls inside input:**
* Compact **Combo Preset Pill** (shows 3 color dots + `Swiss Keynote ▾`) so users can switch aesthetic right before sending a prompt.
* **Mode Toggle:** `Create` (1-shot deck/slide) vs `Surgical` (strictly patch selected slide/element).
* Coral-red circular send button with the 4-point Forma spark icon.




3. **Canvas-Anchored Floating Prompt (`Ctrl+K` / Click Spark Icon on Any Element):**
* Selecting any slide card, diagram, or text block pops a compact `360px` floating command bar directly beside the selection (*"Convert to 3-step chevron"*, *"Add Morph zoom to next slide"*, *"Make punchier"*). Users never have to look away from the canvas to talk to the AI.


4. **High-Craft Empty State (No Blank Box):**
* When a new deck opens, display a visual **2×2 Quick-Start Grid** of clickable Combo Preset cards + 3 one-click starter chips (*"Turn notes into 8-slide Keynote"*, *"Import & restyle .pptx"*, *"Build architecture diagram slide"*).


5. **Streaming Phase Micro-Animation:**
* While executing, replace generic spinning loaders with a crisp horizontal 4-step live stepper inside the card: `Planning` → `Solving Shapes` → `Linting (0ms)` → `Building Motion` — with actual millisecond timings lighting up live.



---

## 6. Overall App Redesign (Desktop App + Browser App Adapted From DeckCraft)

### A. Unified Visual System (`forma-tokens.json`)

Both Desktop and Browser apps must adopt this exact visual grammar so they look like one flagship product matching your Forma logo and banner:

| Surface / Element | Light Theme ("Warm Paper & Ink" — Default) | Dark Theme ("Obsidian Studio" — Optional Toggle) |
| --- | --- | --- |
| **Canvas Stage Backdrop** | `#F3F1EC` with subtle `16px` dot grid (`#E2DFD7`) | `#09090B` with subtle `16px` dot grid (`#1F1F23`) |
| **Chrome & Side Panels** | `#FAF9F6` (Alabaster) | `#0E0E10` (Matte Black) |
| **Elevated Cards / Floating Bars** | `#FFFFFF` (`1px solid #E7E5DF`, shadow `0 8px 24px rgba(17,18,20,0.06)`) | `#18181B` (`1px solid #27272A`, shadow `0 8px 24px rgba(0,0,0,0.45)`) |
| **Primary Ink / Secondary Ink** | `#111214` / `#52555E` | `#F4F4F5` / `#A1A1AA` |
| **Brand Accent (Slides / Active)** | `#E84D37` (Forma Coral) | `#E84D37` (Forma Coral) |
| **Human Lock Accent** | `#C9A961` (Muted Brass Gold) | `#C9A961` (Muted Brass Gold) |
| **Health / Lint Pass** | `#16A34A` (Emerald) | `#22C55E` (Emerald) |
| **Typography & Radii** | `Inter` (12px–13px UI), `JetBrains Mono` (11px metrics); `8px` panels, `6px` buttons, `999px` pills | Identical |

### B. Spatial 3-Pane Studio Layout (Zero Clutter)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [F] Q4 Launch Deck  ·  [●●● Swiss Keynote ▾]      [100% ▾] [▶ Present] [Export .pptx] │
├──────────────┬──────────────────────────────────────────┬────────────────────┤
│ SLIDES (8)   │                                          │ [Director|Design|Motion]
│              │     ┌──────────────────────────────┐     │                    │
│ ┌──────────┐ │     │                              │     │  ● Make s03 a      │
│ │ 1  [Lock]│ │     │       16:9 Live Slide        │     │    glued flow...   │
│ └──────────┘ │     │        Canvas Stage          │     │                    │
│      ↕ Morph │     │   (Crisp shadow + guides)    │     │  ┌──────────────┐  │
│ ┌──────────┐ │     │                              │     │  │✓ 1 slide 92ms│  │
│ │ 2 [Native]││     └──────────────────────────────┘     │  │ [Thumb] Undo │  │
│ └──────────┘ │                                          │  └──────────────┘  │
│ ┌──────────┐ │     ┌──────────────────────────────┐     │                    │
│ │ 3 [Pass] │ │     │ ▶ 0.0s ──●────●────●── 1.4s  │     │  [@s03] [Combo ▾]  │
│ └──────────┘ │     │   Motion Timeline Scrubber   │     │  [ Ask Director... ]│
└──────────────┴──────────────────────────────────────────┴────────────────────┘

```

* **Top Floating Header (`44px`):** Ultra-clean single row. Forma mark, inline-editable deck title, **Combo Preset Switcher Pill** (opens a visual 2×4 Combo Gallery with live hover-preview on the canvas), zoom control, live health indicator (`✓ 0 issues` green dot), `Present`, and primary coral `Export .pptx` button.
* **Left Filmstrip (`204px`, collapsible):**
* Clean 16:9 thumbnails with `12px` vertical spacing and `2px` `#E84D37` active ring.
* Hovering a thumbnail reveals the **Gold Lock toggle** (`lockedByHuman`) and a `Remaster` action for `passthrough` slides.
* **Morph Bridge Indicator:** Whenever Slide $N$ and Slide $N+1$ share a `morphFrom` link, draw a sleek vertical coral connector pill (`Morph`) between their thumbnails so users can *see* choreography at a glance.


* **Center Stage + Bottom Motion Scrubber:**
* Generous breathing room around the 16:9 slide stage so the slide feels like a physical presentation board on warm drafting paper.
* Clicking a slide shows subtle slot/bento overlay boundaries only on hover (never permanent messy wireframes).
* **Collapsible Bottom Motion Bar (`48px`):** Scrub through slide transitions, `morphFrom` glides, and `stagger_bullets` steps directly inside the app before ever exporting to PowerPoint.


* **Right Contextual Inspector (`340px`):**
* **One segmented pill switcher at the top:** `Director` (AI) | `Design` (Archetype/Bento slots, Combo overrides, Theme) | `Motion` (Profile picker, Morph target, Step order). Never cram all three onto the screen simultaneously.



### C. Adapting Both Desktop App & Browser App From DeckCraft (8 GB RAM Safe)

Keep your rendering engine unified while making **both** apps look genuinely premium:

| Surface | Technical Implementation (Adapted from DeckCraft) | Key Visual & Functional Upgrades |
| --- | --- | --- |
| **Desktop App (`forma-slides.exe`)** | Forked DeckCraft Rust binary compiled via **GitHub Actions** (`windows-latest`), communicating with the local warm `forma` daemon over `127.0.0.1` IPC/HTTP. | **Option A (Fastest to ship, 100% UI parity — Recommended):** Keep DeckCraft's Rust core as the ultra-fast native rendering/export engine and host the exact same React/Tailwind **Forma Studio UI** inside a lightweight native WebView window (Tauri / `wry` shell ~10 MB, zero Electron bloat) so Desktop and Browser look 100% pixel-identical.<br>

<br>**Option B (Pure Rust `egui` skin):** If staying strictly inside DeckCraft's `ui-egui`, inject custom `Inter` + `JetBrains Mono` `.ttf` fonts into `egui::FontDefinitions`, override `egui::Visuals::light()` with exact `forma-tokens.json` colors, set `window_rounding: 10.0`, `widgets.*.rounding: 6.0`, strip default grey beveled frames, add `16px` dot-grid canvas painter, and render the AI Director panel as a native side-panel talking to `POST /api/execute`. |
| **Browser App (`apps/browser`)** | Lightweight React + Vite + Tailwind app powered by **DeckCraft WASM** (or live SVG/PNG slide preview from `forma serve`) + browser-safe QuickJS / daemon API. | Full **3-Pane Studio**, **Visual 2×4 Combo Gallery** with hover preview, **Editorial AI Director** + `Ctrl+K` floating canvas prompt, **Interactive Motion Scrubber**, drag-and-drop `.pptx`/`.pdf`/`.md` import, and 1-click `.pptx` download. Runs cleanly on any machine or in Google AI Studio without installing `.exe` files. |

*(Recommendation: Pick **Option A** for Desktop if you want to ship a genuinely Figma-grade AI Director and Combo Gallery once and get both Desktop and Browser upgraded simultaneously—hand-coding rich streaming execution cards, before/after hover diffs, and floating `Ctrl+K` popovers inside raw Rust `egui` takes 5× longer and is far harder to polish visually.)*

---

