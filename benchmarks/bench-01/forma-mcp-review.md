# Forma MCP + CLI — Candid Agent Review

**Reviewer:** an AI coding agent (Claude) with no prior knowledge of Forma
**Task:** build an 8-slide, 8-archetype animated Q4 SaaS board deck via `forma.execute`, lint it, export `.pptx`
**Date:** 2026-12-08
**Artifacts:** `benchmarks/bench-01/deck.forma.json`, `benchmarks/bench-01/deck.pptx`

This is written as an independent evaluation of a third-party developer tool. Nothing here is
diplomatic. Where I could not test something, I say so instead of guessing.

---

## 0. What actually happened (the honest timeline)

| Step | Cost |
|---|---|
| Discover that a `forma` MCP server exists and find its tool | 2 failed `execute` calls (`tools.forma.search` does not exist) + 1 catalog search |
| Read `mcp/src/core/archetypes.ts` (748 lines) | required |
| Read `mcp/src/core/schema.ts` (slot schemas) | required |
| Read `mcp/src/core/ooxml-motion.ts` (motion target matching) | required |
| Read `mcp/src/core/linter.ts` (overflow math) | required |
| Read `mcp/src/core/sdk.ts`, `sandbox/executor.ts`, `mcp/server.ts`, `cli/index.ts` | required |
| Read `benchmarks/prompts.json` (50 worked slot examples) | **this was the actual documentation** |
| Write the 8-slide script | 1 call, 65 ms, lint clean first try |

So: the deck itself was one 65 ms call. Getting to the point where I could *write* that call
cost roughly 25–30k tokens of source reading. That ratio is the single most important finding
in this review. Forma's headline claim is "one tool, ~700 tokens, no round trips" — the token
saving is real for the *edit* turn and nonexistent for the *first* turn.

The project directory `benchmarks/bench-01` did not exist when I started. The MCP server
silently `mkdir -p`'d it and wrote a default deck. Convenient, but I only noticed because a
`read` call failed first. A tool that creates state as a side effect without saying so is a
minor trust problem.

---

## 1. First-Turn Clarity — **the biggest failure**

**Verdict: the inline `.d.ts` contract was not sufficient. Not close.**

The tool description is well-written as *prose* — it explains atomicity, the erasable-TS rule,
and the lint-gates-commit behaviour clearly. But the load-bearing part of the API is typed as:

```ts
addSlide(input: {
  archetype: "title" | "agenda" | ... ;
  slots: Record<string, unknown>;   // <-- this is where the entire product lives
  motion?: { ... }
}): string;
```

`Record<string, unknown>` is a black hole. Every archetype has a different, strict, non-obvious
slot shape with hard cardinality limits, and none of it is in the contract:

- `agenda.items` → 2–6 items of `{number?, title, description?}`
- `metric-cards.cards` → **2–4** of `{label, value, delta?}` (4 is the max, not 5 or 6)
- `timeline.milestones` → **3–5** of `{date, title, description?}`
- `comparison.columns` → 2–5, `rows` → 1–8, and each row's `values` array must be `min(2)`
- `two-column.left/right` → must have **either** `body` **or** `bullets`, validated by a
  `.refine()` that is invisible from the contract
- `chart-takeaway.chart` → nested `{type, title?, labels(min 2), series(1–4 of {name, values})}`

I would have shipped invalid slots on Turn 1 without reading `schema.ts`. The failure mode is
worse than a compile error: `addSlide` **throws**, the whole script aborts, and the deck is
rolled back — so one wrong key on slide 7 discards slides 1–6 and I re-send everything.

**The motion `target` field is worse than undocumented — it is a convention-based string match
with silent failure.** From `ooxml-motion.ts`:

```ts
function matchTargetShapes(shapes, slideId, target) {
  if (s.name === target || s.name === `forma_${slideId}_${target}`) return true;
  if (target === "cards" && s.name.startsWith(`forma_${slideId}_card_`)) return true;
  ...
  return s.name.includes(`_${target}`);
}
// and in buildTimingXml:
const targets = matchTargetShapes(shapes, slideId, step.target);
if (targets.length === 0) continue;   // <-- typo = silently no animation, no warning
```

The legal target vocabulary (`heading`, `title`, `subtitle`, `footer`, `items`, `cards`,
`left`, `right`, `table`, `milestones`, `chart`, `takeaways`, `quote`, `attribution`, `chrome`)
exists **only** as shape-naming conventions inside the archetype compilers. I reverse-engineered
it. If I had written `target: "columns"` or `target: "body"` or `target: "milestones_text"`,
the export would have succeeded, lint would have passed, and the slide would have shipped with
**no animation at all** and nothing in the response to tell me. That is the most dangerous
behaviour I found in the whole system: a silent, invisible no-op on the feature the user
specifically asked for.

I also could not predict **fan-out**. `target: "cards"` on the metric-cards slide matched every
card rect, label, value and delta — 17 shapes. `trigger: "stagger"` then adds `idx * 140ms`
per shape, so my "staggered zoom" on s03 produced a ~2.4-second delay cascade across 17
elements including background rectangles. I did not intend that and had no way to know it
without unzipping the `.pptx` and counting `<p:spTgt>` nodes. (I did: 36 spTgt on slide 3.)

**What saved me:** `benchmarks/prompts.json` — 50 complete worked examples, one per archetype
variant. That file, not the tool description, is why my deck worked first try. A shipped
benchmark fixture is doing the job of API documentation.

---

## 2. Sandbox & Language Constraints

**Friction: essentially zero. This is the best-engineered part.**

- I wrote plain ES2020 with no type annotations, so `stripTypeScriptTypes(mode: "strip")` never
  had anything to do. The erasable-TS rule is a real constraint but a cheap one — no `enum`,
  no `namespace`, no parameter properties, no `import`. Fine for this API shape, which is
  synchronous and closure-based.
- The sync-only rule fits naturally. `addSlide`/`lint`/`updateSlide` are all in-memory deck
  mutations; the host does file I/O and `.pptx` packaging after the fact. I never wished for
  `await`.
- 65 ms wall clock including QuickJS spin-up, lint and export is genuinely fast.

**Caveats I have to be honest about:**

- **I never triggered a runtime or validation error, so I cannot vouch for error quality.**
  My script passed first try. The contract promises `"Sandbox runtime error: <msg>"` — but
  QuickJS `vm.dump()` of an error object loses the stack, and I saw no line/column plumbing in
  `executor.ts`. With a 2,000 ms interrupt handler and no stack traces, a timeout or an
  exception in a 300-line script would be painful to localize. **Untested, and I'd want it
  tested before trusting it.**
- The bridge marshals every return value through `JSON.stringify` → `vm.evalCode("(...)")`.
  It works. It is also a JSON-eval per call, which is a code-smell and a potential injection
  surface if any host value ever contains attacker-controlled strings. Not a problem at this
  scale, but it is not how I'd build a bridge.
- 32 MB / 2 s is tight for large decks. The Q3 brief in `bench-02` already mentions two OOM
  reports from large decks. I used maybe a few MB.
- **All-or-nothing rollback is a double-edged sword.** For safety it is exactly right — an
  agent can never leave a deck half-broken. For iteration it is expensive: a lint failure on
  slide 8 throws away slides 1–7 and I must re-emit the entire script. There is no
  `addSlide` dry-run and no per-slide lint, so the only way to validate a candidate slide is to
  commit the whole batch and hope.

---

## 3. Linter & Auto-Fit Feedback

**Verdict: good design, but I never exercised the failure path — so treat this section as
design review, not field testing.**

My deck passed lint on the first attempt. `forma.lint()` inside the sandbox returned
`{"ok":true,"errors":[]}`. I therefore **never saw a `maxChars` message** and cannot honestly
claim the "tighten only the offending text and re-run" loop is fast or slow. I did not earn
that opinion.

What I can say from reading `linter.ts`:

- The 3-tier model is sound and the right call: Tier 1 exact `opentype.js` metrics → Tier 2
  step-down to `minFontSizePt` if overflow ≤ 18% → Tier 3 hard reject. Deterministic font
  measurement instead of a vision-model screenshot loop is a genuinely better architecture for
  an agent, both for latency and for reproducibility.
- The Tier 3 message is well-intentioned: `overflows by ~N chars at 18pt; max allowed is ~M chars`.
  But **chars are not the constraint — word wrapping is.** `maxChars = totalChars * fitRatio * 0.92`
  is a linear approximation of a greedy line-breaker. Shortening a string by the suggested
  count may not remove a single line, and conversely dropping one long word might fix it with
  half the cuts. An agent following `maxChars` literally will over-trim or under-trim. A
  better contract would be "max N lines; the 3rd line starts with `…`" or "max 2 lines at
  20pt / 3 lines at 18pt", because lines are what the geometry actually cares about.
- Contrast checking is bundled in and thresholds are correct (3:1 at ≥24pt, 4.5:1 below).
  Nice that it is free.
- **`forma.lint()` inside the sandbox drops warnings.** It returns `{ok, errors}` only, while
  the host response and the CLI return `warnings` too. So the two Tier-2 auto-fits on s04 were
  invisible to my own script. An agent that wants to know "did anything get shrunk?" must look
  at the host response, not at `lint()`. Inconsistent, and easy to fix.

---

## 4. CLI Workflow

**Verdict: works, minimal, a few rough edges.** `node ../mcp/dist/cli/index.js lint -d ./bench-01`
ran clean in 40.36 ms and printed machine-readable JSON — good, no log noise to parse.

Rough edges:

1. **`-d` is silently resolved against `process.cwd()`** and there is no `--help` on subcommands
   (only a bare `forma` with no args prints usage). I had to read `cli/index.ts` to know that
   `lint` exists and that `-d` is the project flag.
2. **No per-slide targeting.** `lint --slide s04`, `lint --strict` (fail on warnings),
   `lint --fix` — none exist. Every lint run is whole-deck. For a 40-slide deck, per-slide
   iteration matters.
3. **Exit code is binary.** `ok: false` → exit 1; warnings never affect it. An agent cannot
   distinguish "broken" from "auto-fitted" without parsing stdout.
4. **`build` reports only `validatedSlides`** — it does not report how many motion steps actually
   matched shapes. Given the silent target no-op described in §1, `build` is exactly where a
   "3 of 21 motion steps matched no shapes" line belongs, and it is missing.
5. **`lint` timing is measured inside the process** (`performance.now()` around `lintDeck`).
   The 40.36 ms includes first-call `opentype.js` parse of Carlito Regular/Bold. Honest enough,
   but it is not comparable to the MCP figure, which also includes sandbox spin-up and export.
   Two different numbers that both look like "lint latency" will confuse anyone benchmarking.
6. `init`, `import`, `exec`, `build`, `open`, `studio` all exist and are sensibly factored. I
   used none of them except `lint`, because the MCP tool does everything in one shot. That is
   arguably a compliment to the MCP path and an argument that the CLI is somewhat redundant
   for agent use.

---

## 5. Comparison vs. Alternatives

**vs. raw PptxGenJS script.** If I wrote the same deck with PptxGenJS I would have spent
comparable tokens on the script, *but* PptxGenJS gives me coordinates I must invent, no
overflow detection, no WCAG checking, and no animation presets. I would have had to render and
look at images to know whether text overflowed — which is the slow, expensive loop Forma
eliminates. **Forma wins clearly on correctness and on turn count.** Where PptxGenJS wins:
its API is fully documented and self-describing, so the discovery tax is near zero, and I can
do arbitrary layouts instead of being limited to 8 fixed archetypes.

**vs. a 20-tool slide MCP.** Not close. Forma is one call, atomic, host-enforced, and
lint-gated; a 20-tool server means 8+ round trips for an 8-slide deck, per-slide partial
failure states, and lock safety that depends on prompt compliance rather than host code. The
`lockedByHuman` / passthrough enforcement living on the host side of the bridge (and the
0-byte-diff lock test in `benchmarks/run.ts`) is the right security posture and I would not
trade it away.

**The honest catch:** the "12,000 tokens → ~700 tokens" comparison in Forma's own deck is
measuring the wrong turn. My single `execute` call was ~1.9k tokens of script. My *first* turn
was ~25–30k tokens of source reading because the slot contract is not discoverable. For a
one-shot deck the total is roughly a wash against PptxGenJS. The saving only materialises on
turn 2+, once the agent has internalised the schemas — which means the pitch is "cheap edits",
not "cheap first draft", and the marketing should say so.

**Reliability:** what I verified directly, by unzipping `deck.pptx`:

- all 8 transitions present and distinct (`fade, wipe, push, split, cover, uncover, zoom, fade`)
- `<p:animEffect>` and `<p:spTgt>` nodes on all 8 slides; `<p:bldP>` on the two
  `stagger_bullets` slides
- child ordering `cSld > clrMapOvr > transition > timing` — correct per ECMA-376
- `p:cNvPr/@id` values `1,2,3,4,5,6`, unique, sequential from 2 on the sampled slide

**What I did not verify:** I never opened the file in PowerPoint, and I never saw a render.
No repair dialog, no visual check, no confirmation that `wipe(right)` on a group of 17 shapes
looks acceptable rather than chaotic. The architecture is "zero-vision", which is right for
speed and wrong for confidence: **an agent using Forma is structurally blind.** It can know
the text fits and the XML is valid; it cannot know the slide looks good. For a board deck that
is a real gap, and the honest framing is "provably not broken" rather than "provably good".

---

## 6. Top 5 Fixes Needed (ranked by agent impact)

**1. Ship the slot schemas and the motion-target vocabulary in the tool contract.**
Replace `slots: Record<string, unknown>` with a discriminated union of the eight literal slot
types, including `.min()/.max()` cardinality, and add a `MotionTarget` string-literal union
per archetype. Alternatively add `forma.describeArchetype(name)` and `forma.listTargets(name)`.
This single change removes ~25k tokens of source reading and every Turn-1 slot guess. It is
the difference between "usable from the tool description" and "usable only with repo access".

**2. Fail loudly when a motion step matches zero shapes.**
`if (targets.length === 0) continue;` is a silent no-op on a user-requested feature. Make it a
lint error, or at minimum a warning surfaced in `lint()`, the host response and `build` output.
Also report the *resolved shape count* per step so the fan-out is visible (`cards → 17 shapes`).
Today a typo'd target produces a deck that validates perfectly and animates not at all.

**3. Add per-slide dry-run linting and incremental commit.**
`forma.lintSlide(archetype, slots)` — validate one candidate slide before committing — plus
an `addSlide({ ..., dryRun: true })`. Pair it with either partial commit (keep the slides that
linted clean, report the ones that failed) or a stable "patch" path, so one bad slot on slide 8
does not cost a full re-send of slides 1–7. The current all-or-nothing rollback is correct but
punishing for iteration.

**4. Make overflow errors speak in lines, not characters.**
Report `max N lines at 20pt` (or the exact wrapping), and include the offending text with the
overflowing line marked. Char budgets are a linear approximation of a greedy line-breaker and
will send agents into over-trim/under-trim loops. Also return `warnings` from the in-sandbox
`forma.lint()` so Tier-2 auto-fits are visible to the script, not just to the host.

**5. Give the agent eyes, or an explicit blind-mode contract.**
A `forma.renderSlide(slideId)` → PNG, or a `forma.describeSlide(slideId)` that returns the
compiled element boxes and font sizes as JSON, would close the biggest confidence gap. If
rendering is out of scope for v1, then say so in the tool description: "this tool guarantees
fit and OOXML validity, not aesthetics", so agents stop assuming a clean lint means a good
slide.

**Honourable mentions:** surface the directory-creation side effect in the response; add
`lint --slide/--strict/--fix`; distinguish exit codes for errors vs warnings; report motion-step
match counts from `build`; and stop marshalling bridge return values through `evalCode`.

---

## 7. Rating

**6 / 10 — as it exists today, for an agent without source access.**
**8 / 10 — with fixes #1 and #2 applied.**

The core architecture is genuinely good and better than the alternatives I have used: one
synchronous call, host-enforced locks, deterministic font-metric linting instead of a vision
loop, atomic rollback, and 65 ms end-to-end. The exported XML is clean and correctly ordered
where I checked it. The sandbox constraints cost me nothing.

But a tool is judged by whether it can be used from its own description, and this one cannot.
The entire value proposition — the 8 strict archetypes — is hidden behind
`Record<string, unknown>`, and the animation feature that the user explicitly asked for fails
*silently* on a target typo. I spent more tokens reading Forma's source than writing the deck.
That is a documentation and contract defect, not an architecture defect, which is exactly why
it is so cheap to fix and so important that it gets fixed.

The line I would put in the README: **Forma is currently a good tool with an undocumented
API. Fix the contract and it becomes the obvious default for agent-built slides.**
