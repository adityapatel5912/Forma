# OpenCode Prompt A — WITH Forma MCP

Copy and paste everything inside the block below into an OpenCode session where the `forma` MCP server is enabled:

```text
You are running Benchmark 03 (Arm A: WITH Forma MCP).

Read the 10-slide presentation brief at:
D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/brief.md

Your goal:
1. Record your exact start timestamp (ISO-8601) using a quick shell/node check before starting work.
2. Build the complete 10-slide deck into:
   - Folder: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/with-forma
   - Final PowerPoint file: D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/with-forma/deck.pptx
3. Use ONLY the `forma` MCP (`execute(code)`) and `forma` CLI (`node "D:/Aditya/Hackathon Projects/Forma/mcp/dist/cli/index.js" ...`) to initialize, author, lint, lock Slide 4 (`lockedByHuman: true`), and build `deck.pptx`. Do NOT write raw `pptxgenjs` scripts or bypass `@forma/sdk`.
4. Use the `executive-light` theme preset and verify the deck passes `forma lint --strict` with 0 errors.
5. After `deck.pptx` is built, record your end timestamp and write:
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/with-forma/metrics.json` with:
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
       "pptxBytes": <number>,
       "notes": "..."
     }
   - `D:/Aditya/Hackathon Projects/Forma/benchmarks/bench-03-ab/with-forma/report.md` summarizing how long it took, what errors/friction (if any) happened, and what Forma caught or prevented.
```
