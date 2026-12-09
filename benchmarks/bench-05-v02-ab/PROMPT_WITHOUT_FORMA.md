# OpenCode Prompt B — Bench 05 (v0.2) WITHOUT Forma MCP (Baseline)

Copy and paste everything inside the block below into a fresh OpenCode session (with `forma` MCP **disabled** — do NOT use Forma MCP, Forma CLI, or `@forma/sdk`):

```text
You are running Benchmark 05 (v0.2 — Arm B: WITHOUT Forma MCP — Raw Baseline).

Read the 10-slide presentation brief at:
D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/brief.md

Your goal:
1. Record your exact start timestamp (ISO-8601) before starting work.
2. Build the exact same 10-slide deck from scratch WITHOUT using Forma MCP, Forma CLI, or `@forma/sdk`. Use Python (`python-pptx`) or Node.js (`pptxgenjs`) inside `without-forma/`.
3. Output the final PowerPoint file to:
   D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/without-forma/deck.pptx
4. Requirements you must satisfy:
   - Swiss Keynote light editorial theme (`#FAF9F6` background, `#FFFFFF` cards, `#E84D37` coral accent), 16:9 widescreen.
   - Slide 2: Bento grid with KPI metrics, vector icons, and native bar chart.
   - Slides 3, 5, 6: Architecture diagram, 4-step chevron process, and hub-spoke diagram with real PowerPoint connectors and vector icons.
   - Slide 4: Morph transition (`p159:morph` + `!!` shape naming) linked from Slide 3.
   - Slide 9: Native line chart + takeaways.
   - Include slide transitions and eased entrance animations, preserve special characters (`—`, `·`, `“…”`, `→`), and ensure zero overlapping shapes, zero clipped text, and valid OOXML.
5. Record your exact end timestamp and write:
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-05-v02-ab/without-forma/metrics.json`:
     {
       "arm": "without-forma",
       "startedAt": "...",
       "finishedAt": "...",
       "durationSeconds": <number>,
       "toolCalls": <number>,
       "retriesOrErrors": <number>,
       "packagesInstalled": ["..."],
       "slideCount": 10,
       "hasGluedConnectors": <boolean>,
       "hasMorphTransition": <boolean>,
       "hasVectorIcons": <boolean>,
       "hasAnimations": <boolean>,
       "pptxBytes": <number>,
       "notes": "..."
     }
   - `D:/Aditya/Hackathon Projects\Forma/benchmarks/bench-05-v02-ab/without-forma/report.md` summarizing total time, tool calls, packages installed, errors/retries hit, and any missing features or layout defects.
```
