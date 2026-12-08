# OpenCode Prompt B — WITHOUT Forma MCP (Baseline)

Copy and paste everything inside the block below into a fresh OpenCode session (with `forma` MCP **disabled** or ignored — do not use any Forma tools, CLI, or SDK):

```text
You are running Benchmark 03 (Arm B: WITHOUT Forma MCP — Raw Baseline).

Read the 10-slide presentation brief at:
D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/brief.md

Your goal:
1. Record your exact start timestamp (ISO-8601) before starting work.
2. Build the exact same 10-slide deck from scratch WITHOUT using Forma MCP, Forma CLI, or `@forma/sdk`. You may use Python (`python-pptx`) or Node.js (`pptxgenjs` or custom XML) in a temporary/local script inside `without-forma/`.
3. Output the final PowerPoint file to:
   D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/without-forma/deck.pptx
4. Requirements you must still satisfy:
   - Clean light executive theme (no dark/neon), 16:9 widescreen, crisp typography, zero overlapping or clipped text.
   - Preserve special characters (`—`, `·`, `“…”`, `→`) cleanly.
   - Include slide transitions and entrance animations in the exported `.pptx` if possible.
   - Verify the generated `.pptx` opens cleanly as valid OOXML / ZIP.
5. After `deck.pptx` is built, record your end timestamp and write:
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/without-forma/metrics.json` with:
     {
       "arm": "without-forma",
       "startedAt": "...",
       "finishedAt": "...",
       "durationSeconds": <number>,
       "toolCalls": <number>,
       "retriesOrErrors": <number>,
       "packagesInstalled": ["..."],
       "slideCount": 10,
       "hasAnimations": <boolean>,
       "pptxBytes": <number>,
       "notes": "..."
     }
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/without-forma/report.md` summarizing total time, packages/dependencies needed, errors/retries hit, whether animations/overflow checks were verified, and any limitations.
```
