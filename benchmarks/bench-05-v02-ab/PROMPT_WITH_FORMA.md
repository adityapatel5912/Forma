# OpenCode Prompt A — Bench 05 (v0.2) WITH Forma MCP

Copy and paste everything inside the block below into an OpenCode session where the `forma` MCP server is enabled:

```text
You are running Benchmark 05 (v0.2 — Arm A: WITH Forma MCP).

Read the 10-slide presentation brief at:
D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/brief.md

Your goal:
1. Record your exact start timestamp (ISO-8601) before starting work.
2. Build the complete 10-slide deck into:
   - Folder: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/with-forma
   - Final PowerPoint file: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/with-forma/deck.pptx
3. Follow Forma v0.2 1-Turn Speed Rules:
   - Call `forma` MCP `execute(code)` **directly on Turn 1** (do NOT read `FORMA_SPEC.md` or run `forma schema`/`forma init` first) with `projectDir` and `exportPptx: true`.
   - Use ONE `forma.createDeck({ title: "ApexCloud v3.0", combo: "swiss-keynote", slides: [...] })` call + `forma.morphFrom("s03", ...)` for Slide 4 + `forma.lockSlide("s04")`.
   - Use `bento` (with `metric`, `chart`, and Lucide `icon` names), `diagram` (`architecture`, `chevron-process`, `hub-spoke`), `two-column`, `comparison`, `chart-takeaway`, and `quote`.
4. Record your exact end timestamp and write:
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/with-forma/metrics.json`:
     {
       "arm": "with-forma-v0.2",
       "startedAt": "...",
       "finishedAt": "...",
       "durationSeconds": <number>,
       "toolCalls": <number>,
       "retriesOrErrors": <number>,
       "slideCount": 10,
       "lintErrors": <number>,
       "lintWarnings": <number>,
       "motionMatchedSteps": <number>,
       "motionMatchedShapes": <number>,
       "pptxBytes": <number>,
       "notes": "..."
     }
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/with-forma/report.md` summarizing wall-clock speed, tool call count, glued connectors, Morph transition, and auto-heal telemetry.
```
