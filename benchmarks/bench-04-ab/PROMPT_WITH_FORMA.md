# OpenCode Prompt A — Bench 04 WITH Forma MCP

Copy and paste everything inside the block below into an OpenCode session where the `forma` MCP server is enabled:

```text
You are running Benchmark 04 (Arm A: WITH Forma MCP).

Read the 10-slide presentation brief at:
D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-04-ab/brief.md

Your goal:
1. Record your exact start timestamp (ISO-8601) before starting work.
2. Build the complete 10-slide deck into:
   - Folder: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-04-ab/with-forma
   - Final PowerPoint file: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-04-ab/with-forma/deck.pptx
3. Use `forma` MCP (`execute(code)`) in as few calls as possible (ideally 1–2 `execute` calls):
   - Use `forma.setThemePreset("consulting-navy")`
   - Author all 10 slides with rich transitions (`fade`, `wipe`, `push`, `cover`) and staggered entrance animations (using `target: "all"` or specific targets like `cards`, `items`, `milestones`, `left`, `right`, `chart`, `takeaways`, `table`).
   - Lock Slide 4 using `forma.lockSlide("s04")` inside your script, and verify `forma lint --strict` passes with 0 errors.
4. Record your exact end timestamp and write:
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-04-ab/with-forma/metrics.json` with:
     {
       "arm": "with-forma",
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
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-04-ab/with-forma/report.md` summarizing total time, tool calls, errors/retries (if any), and visual/motion quality.
```
