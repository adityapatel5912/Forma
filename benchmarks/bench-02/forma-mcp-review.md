# Forma MCP + CLI — Candid Agent Review

**Reviewer:** an AI agent (MiniMax M4) driving the `forma` MCP server and CLI in a real session
**Task:** distill `benchmarks/bench-02/brief.md` (640 words of messy quarterly notes) into a 5-slide executive deck
**Date:** 2026-12-08
**Scope of evidence:** 4 MCP `execute` turns, 6 CLI invocations, plus deliberate fault-injection probes run afterward to test claims I could not otherwise verify

---

## TL;DR

The core architecture is genuinely good and I would not want to go back to the alternatives. The single-tool `execute(code)` model, deterministic opentype.js linting, and atomic rollback are the right design, and they worked. But the **agent-facing contract has real defects**, and the single worst one — the `returnValue` field is structurally unreachable — is invisible unless you read the source. I could not write valid code on Turn 1. I had to read roughly 1,500 lines of Forma source to learn slot shapes that should have been in the tool description.

**Rating: 6/10.** Strong bones, unfinished ergonomics.

---

## 1. First-Turn Clarity: the `.d.ts` contract was *half* enough

**Verdict: enough to know the verbs, not enough to know the nouns.**

The inline contract in the `execute` tool description was good on the things it covered. I knew every SDK method, every archetype name, the full `motion`/`steps`/`preset`/`trigger` union, and the `lint()` return shape without opening a file. That is more than most MCP servers give you, and it meant I never guessed a method signature or misspelled a preset.

What it does **not** contain is the slot schema for any archetype. It declares:

```ts
addSlide(input: {
  archetype: "title" | "agenda" | "two-column" | "metric-cards" | ...;
  slots: Record<string, unknown>;   // <-- this is where the actual work is
  ...
})
```

`Record<string, unknown>` is a hole where the entire content model should be. Is a metric card `{ label, value, delta }` or `{ title, metric, change }`? Does `agenda` want `items: string[]` or `items: {title, description}[]`? Does `comparison` want a flat `string[][]` or `{label, values}[]`? The description answers none of this, and there is no `getArchetypeSchema()` or `describe(archetype)` escape hatch.

So my actual workflow was: read `mcp/src/core/archetypes.ts` (748 lines) to learn slot shapes, then grep `mcp/src/core/schema.ts` for the cardinality constraints, then read `linter.ts` to understand what "overflow" means. That is backwards. A tool whose whole pitch is "one tool, low token cost" made me spend ~25–30k tokens reading its own implementation to use it correctly.

**Turn 1 failed outright.** I wrote idiomatic code with a top-level `return`:

```ts
const src = forma.getSourceMaterial("brief.md");
return { chars: src.length, head: src.slice(0, 300) };
```

Rejected: `TypeScript syntax error (erasable TS required): Return statement is not allowed here`.

This is a trap, and the error message actively misdirects. It blames erasable-TS, which sends you hunting for an `enum`/`namespace`/parameter-property violation that does not exist. The real cause is a mismatch between two layers: `executor.ts:112` runs `stripTypeScriptTypes(code, { mode: "strip" })`, which parses the code as an **ES module** (where top-level `return` is illegal), and then `executor.ts:137` wraps the *result* in `(function() { ... })()` — a **function body**, where `return` is exactly what you'd expect to write. The two layers disagree about what the code is, and the agent pays for it.

Worse, **there is no legal way to return a value at all.** I verified this directly against the compiled executor:

```js
executeFormaScript('(() => { return 42 })()', deck)   // returnValue: undefined
executeFormaScript('const x = 7; x * 2', deck)         // returnValue: undefined
```

Both yield `{}` — `returnValue` is never populated. An inner IIFE returns into a discarded expression statement; a top-level `return` is a parse error; a bare final expression is a statement inside the wrapper function, whose completion value is `undefined`. So `server.ts:118` faithfully serializes `returnValue: result.returnValue`, and it is **always `undefined`**. It is dead code in the response contract.

The only working read-back channel is `console.log`, which I found by accident after two failed turns. This is never stated anywhere.

---

## 2. Sandbox & Language Constraints

**The sync-only QuickJS model: correct, and I never fought it.**

The "all mutations strictly synchronous, do I/O on the host" rule is the right call and it never cost me anything. `addSlide` in a loop, five slides, one atomic commit — that is genuinely pleasant. The 32 MB cap and 2 s interrupt handler are sensible, and I never hit them. The fact that host-side `lockedByHuman` enforcement means I *cannot* corrupt a passthrough slide even if I write buggy code is the single best property of this system; it is safety by construction rather than by prompt.

**Erasable-TS rule: mostly invisible, one sharp edge.** The rule itself never bit me — I naturally write erasable TS. But the error it emits is over-broad. Because `stripTypeScriptTypes` is the gate for *all* syntax errors, every syntax problem gets stamped "erasable TS required," which is wrong for the most common case an agent will hit (the `return` trap above).

**Runtime errors: good.** When I probed an invalid slide, I got:

```
Sandbox runtime error: Invalid slots for archetype "metric-cards": cards: Array must contain at least 2 element(s)
```

That is a clean, specific, correctly-attributed message. My only complaint is that it should never have been reachable — `metric-cards` requires 2–4 cards, and that constraint appears nowhere in the tool description. I only discovered the full constraint set by grepping `schema.ts`:

| Archetype | Constraint | In tool description? |
|---|---|---|
| `agenda` | `items` 2–6 | No |
| `metric-cards` | `cards` 2–4 | No |
| `comparison` | `columns` 2–5, `rows` 1–8 | No |
| `timeline` | `milestones` 3–5 | No |
| `chart-takeaway` | `labels` ≥2, `series` 1–4, `takeaways` 1–5 | No |
| `two-column` | needs `body` **or** ≥1 bullet | No |

Six of eight archetypes have cardinality rules an agent cannot know. Each one is a wasted turn.

---

## 3. Linter & Auto-Fit Feedback

**The Tier 3 overflow error is the best error message in the whole system.** I deliberately injected a 6-bullet column to force a rejection, and got:

```json
{
  "slideId": "s02",
  "slot": "left.body",
  "reason": "Slide s02 slot \"left.body\" overflows by ~292 chars at 18pt; max allowed is ~300 chars",
  "maxChars": 300
}
```

Slot path, direction of error, magnitude, target font size, and an exact character budget. That is fully actionable in one turn — you know precisely how much to cut and where. It also correctly **rolled back** and left the deck untouched, which I confirmed. This is materially better than the "render a PNG and ask a vision model what looks wrong" loop, and it is the strongest argument for Forma's existence. `lint()` inside the script returning `{ ok, errors }` also means I could self-check before commit.

**But there are two real problems.**

**(a) False-positive warnings on every single two-column slide.** My real deck produced:

```
s03 left.title  — Auto-fitted to 18pt (Tier 2)
s03 right.title — Auto-fitted to 18pt (Tier 2)
```

I assumed my titles were too long. They were `"Wins"` and `"Regressions"`. I then probed with titles of `"L"` and `"R"` — one character — and got the identical warning. The cause is arithmetic in Forma's own layout: the column-title box is `h: 0.55in` (`archetypes.ts:344`), so `availH = 0.55 - 0.12 = 0.43in`, while a single 24pt line measures `24/72 × 1.18 × 1.14 = 0.448in` (`linter.ts:143-144`, incl. the 14% `VERTICAL_SAFETY_BUFFER`). 0.448 > 0.43, so **every two-column title always auto-fits, forever, regardless of content.** The linter is warning about a layout it designed itself. Net effect: a permanent 2-warning tax on a valid, well-formed deck, which trains an agent to ignore warnings — the exact behavior you don't want.

**(b) The warnings are unactionable by design.** "Auto-fitted to 18pt (Tier 2)" tells me what happened, not what to do. There is no `maxChars` on warnings, no current-vs-budget numbers. And since Tier 2 is a *silent visual downgrade*, a deck can ship with titles shrunk 25% below the theme's heading scale while still reporting `ok: true`. I could not tell from the response whether my deck looked the way I intended.

**Honest caveat:** my actual deck passed lint on the first attempt with zero errors, so I never had to *fix* an overflow in the real task. The assessment above is from a deliberately induced failure, not from organic iteration.

---

## 4. CLI Workflow

`init` → `import` → `build` → `open` worked first try and was the smoothest part of the session.

- `init bench-02` — clean, one line, created `deck.forma.json`.
- `import bench-02/brief.md -d bench-02` — good output: `Ingested brief.md (3347 chars) -> ...\.forma-cache\sources\brief.md.txt`. Tells you the char count *and* the cache path. This is exactly the right amount of feedback.
- `build -d bench-02 -o bench-02/deck.pptx` — `Exported ... (5 native slides XML-validated)`. Excellent: it reports the validation count, not just "done." I independently confirmed 5 `ppt/slides/slideN.xml` entries in a 27 KB zip.
- `open` — found `engine/deckcraft.exe` and launched it. The `--open` flag on `build` is a nice touch.

**Rough edges:**

1. **Experimental warning spam on every `exec`.** Node prints `ExperimentalWarning: stripTypeScriptTypes is an experimental feature` to stderr on each run. Harmless, but it is noise in a tool whose pitch is deterministic cleanliness, and it pollutes output an agent may be parsing.
2. **`forma exec` discards `returnValue` entirely.** The CLI prints only `Committed N slides in X ms (Y warnings)`. Combined with the dead `returnValue`, the CLI has *no* data-return channel whatsoever — `console.log` is the only option, and the CLI's `exec` path doesn't surface `logs` at all. An agent scripting against the CLI is flying blind.
3. **No `--json` flag.** For agent consumption, human-readable prose is the wrong output format. Every command should offer machine-readable output.
4. **`--open` has a misleading alias.** `build --connect` also opens the file. `--connect` sounds like "connect to a server," not "open the file."
5. **`-o` is silently relative to CWD, not project dir.** `build -d bench-02 -o bench-02/deck.pptx` worked only because I ran from `benchmarks/`. `path.resolve()` against `process.cwd()` with a `-d` flag in play is a footgun.
6. **No `forma schema` / `forma archetypes` command.** The single most valuable missing command (see Fix #1).

---

## 5. Comparison vs. Alternatives

**vs. raw PptxGenJS.** Not close. Writing PptxGenJS means hand-computing `x/y/w/h` in inches for every text box, and I would have had no way to know whether text overflowed short of rendering it. I would have shipped the deck and hoped. Forma's archetype layout engine did all geometry, and the linter told me — with real opentype.js advance widths, not estimates — that everything fit. Speed: 124 ms for the whole 5-slide build vs. several seconds of render-and-inspect per slide. **Forma wins decisively.**

**vs. a 20-tool slide MCP.** Also not close, but for a subtler reason. The 20-tool pattern costs context on every turn (tool schemas re-sent), forces multi-turn choreography for what should be one atomic edit, and — critically — makes correctness a *prompt* problem. Forma's `execute(code)` did the entire deck in one commit that either lints or rolls back. Token-wise, the single-tool model is clearly right: my final build script was ~60 lines of dense JSON, versus a 20-tool equivalent needing many round trips.

**The irony:** Forma won on *runtime* token cost while losing on *setup* token cost. The ~25–30k tokens I burned reading `archetypes.ts`, `schema.ts`, and `linter.ts` to learn slot shapes is more than a 20-tool MCP's schema overhead would have cost me for this task. A tool optimized for token efficiency should not require reading its source to use. That gap is the whole ballgame, and it is fixable.

**Reliability.** One real bug (`returnValue`), one misleading error (top-level `return`), one false positive (two-column titles), one hidden constraint class (cardinality). Zero data loss, zero corrupt exports, zero sandbox escapes, rollback verified working. The failure mode is "wasted turns," not "broken deck" — which is the correct side to fail on.

---

## 6. Top 5 Fixes Needed (ranked by agent impact)

### 1. Put the slot schemas in the tool description — or add `forma.describe(archetype)`
**Impact: highest.** Replace `slots: Record<string, unknown>` with the eight real shapes, including cardinality (`cards` 2–4, `milestones` 3–5, etc.). If the description is too long, add a synchronous `forma.getArchetypeSchema(name)` returning JSON Schema, and tell the agent to call it first. This single change would have eliminated ~1,500 lines of source reading and at least one failed turn. **The current contract is a promise the implementation doesn't keep.**

### 2. Fix `returnValue` — pick one layer and commit to it
**Impact: highest.** Either (a) wrap the code in a function *before* type-stripping so top-level `return` is legal and `returnValue` actually works, or (b) delete `returnValue` from the response and document `console.log` as the output channel. The current state — advertising a field that is provably always `undefined`, while rejecting the only syntax that could populate it — is the worst of both. Also fix the error text: distinguish "you used a non-erasable TS construct" from "top-level return is not allowed; the script body is a module."

### 3. Kill the two-column title false positive
**Impact: high, and a 2-line fix.** Either raise the column-title box height from `0.55in` to `~0.6in`, or exempt `*.title` slots from Tier 2, or relax `VERTICAL_SAFETY_BUFFER` for single-line elements. A linter that permanently warns on its own built-in layout destroys trust in every other warning it emits.

### 4. Make warnings actionable and surface them as structured data
**Impact: medium-high.** Give Tier 2 warnings the same treatment as Tier 3: `{ slot, fromPt, toPt, maxChars, overBy }`. An agent should be able to decide "shrink the title by 8 chars" from the warning alone. Additionally, mark Tier 2 auto-fit as a *quality* signal, not a neutral event — it silently degrades typography below the theme scale.

### 5. Add `forma schema` to the CLI and `--json` everywhere
**Impact: medium.** A CLI command printing all archetype slot schemas as JSON gives agents a discovery path that costs ~1k tokens instead of ~25k, and it helps human users too. Pair it with `--json` on `init`/`import`/`build`/`lint`/`exec`, and make `exec` surface `logs` and `returnValue`. Suppress the `stripTypeScriptTypes` ExperimentalWarning.

**Honorable mentions:** `build --connect` alias is confusing; `-o` should resolve relative to `-d`, not CWD; add a `forma preview`/thumbnail path so an agent can *see* a deck without launching a 217 MB desktop binary.

---

## Final Assessment

I came in skeptical of "one tool that runs code" as an MCP design, and I left a convert on the substance. Deterministic font-metric linting with exact character budgets, host-enforced lock safety, and atomic rollback are real engineering, not marketing, and they produced a deck that passed on the first build and opened cleanly.

What Forma's has not done is finish the **agent-facing surface**. The tool description stops precisely where the agent's real work begins (`slots: Record<string, unknown>`), the response contract contains a field that can never be set, and the linter warns about a defect in its own layout. None of these are deep problems — they are the last 20% of the work, and they are the difference between an agent that succeeds in 1 turn and one that succeeds in 4 after reading your source.

**6/10.** Fix items 1–3 and it is an 8.5. The engine deserves better ergonomics than this.
