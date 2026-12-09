# Benchmark 05 (v0.2) — Arm A: WITH Forma MCP

**Deck:** ApexCloud v3.0: Autonomous Inference Platform (10 slides, 16:9, `swiss-keynote`)
**Window:** 2026-12-09T11:43:23+05:30 → 2026-12-09T11:45:51+05:30 (**148s wall clock**)
**Output:** `deck.pptx` (65,863 bytes), `deck.forma.json`

## Speed

- One successful `forma.execute` call built the entire deck: `createDeck` (9 slides) + `morphFrom("s03")` → `s04` + `lockSlide("s04")` + `getOutline`.
- Forma-side duration for the successful call: **282 ms** (sandbox build + export), of which `createDeck` itself was 72.7 ms.
- One retry: the first attempt used the `forma` SDK in the harness Code Mode runtime, where it is not defined (`Unknown identifier 'forma'`). The script was resubmitted as `code` to `forma.execute` and succeeded first try.
- 2 execute calls total, 1 error/retry, 0 Forma lint errors.

## Deck structure

| # | Archetype | Content |
|---|-----------|---------|
| 1 | title | ApexCloud v3.0 · Sub-40ms Distributed Inference & Deterministic Governance |
| 2 | bento | 3 KPI metrics (38ms / 86% / $14.8M) + bar chart of inference volume |
| 3 | diagram: architecture | Edge Router → Warm Scheduler (highlighted) → Tensor Engine / Telemetry Store |
| 4 | diagram (morph from s03, **locked**) | Zero-Cold-Start Routing zoom on Edge Router + Warm Scheduler |
| 5 | diagram: chevron-process | Ingest → Batch → Execute → Verify |
| 6 | diagram: hub-spoke | ApexCloud Core ↔ PyTorch, vLLM, Kubernetes, OpenTelemetry |
| 7 | two-column | Legacy Inference Stack vs ApexCloud v3.0, 5 bullets each |
| 8 | comparison | Security matrix: Cold Start, Tenant Isolation, Audit Trail, Cost / 1M Tok |
| 9 | chart-takeaway | Enterprise Tenants line chart (18 → 42 → 89 → 164) + 3 takeaways |
| 10 | quote | "Latency is a feature; determinism is the moat." — Elena Vance, CTO |

## Glued connectors

12 native glued connector edges across four diagrams (s03: 3, s04: 2, s05: 3, s06: 4). No manual arrow or line placement was needed; edges are declared as `{ from, to }` node references.

## Morph transition

- `s04` was created with `forma.morphFrom("s03")`, inserted directly after `s03`, and given `transition: "morph"`.
- Matching `morphKey` values (`edge-router`, `warm-scheduler`) link the same shapes across s03/s04 so PowerPoint can interpolate them.
- `forma.lockSlide("s04")` set `lockedByHuman: true`; confirmed in the outline.

## Motion & auto-heal telemetry

- `motionMatchedSteps`: **10** (every slide carries a staggered entrance step with 30% deceleration easing)
- `motionMatchedShapes`: **121**
- Transitions used: fade, wipe, and morph on s04.
- Auto-heals: 0 structural heals. 1 lint warning: s06 hub label `ApexCloud Core` auto-fitted 15pt → 10pt (Tier 2). No text overflow errors, no encoding issues (—, ·, → preserved in slot text).
