# Q3 Engineering Review Notes (raw)

**Date:** 2026-10-14 · **Owner:** VP Eng · **Attendees:** Platform, Product Eng, SRE, Security, Data.

## Headline numbers
- Uptime 99.94% (target 99.95%) — MISSED by 0.01, mostly the Sept 18 incident.
- P99 API latency 148 ms (was 121 ms in Q2) → regression, investigate. P50 42 ms, P95 88 ms.
- Deploys 1,284 this quarter (~14/day), change failure rate 2.3% (up from 1.1%!). MTTR 47 min (down from 2.1 h).
- Cloud spend $412K/mo (+18% QoQ) while traffic grew 31% → unit cost actually improved 10%, but finance is nervous. Committed-use discount renewal in Nov.
- ARR $4.2M, NRR 124%, gross margin 78%.

## The Sept 18 incident (retro)
Primary DB failover took 6m40s instead of the promised <15s. Root cause: stale health check + connection pool stampede. 12k users affected, 34 min partial outage. Action items: (1) fix health check quorum [done], (2) jittered backoff in client [in progress, owner Priya], (3) chaos drill monthly [proposed]. We were lucky it wasn't during a demo.

## Platform / infra
K8s upgrade 1.29 → 1.31 completed on staging, prod cutover blocked on the ingress controller (nginx ingress is EOL for our version). Two options: migrate to Gateway API (2-3 wk, preferred) or pin and patch (3 days, tech debt). Cache hit rate 71% → 84% after edge changes; origin egress down $38K/mo. Postgres 16 upgrade needs a 4-hour window. Kafka lag spikes during batch jobs; consumer rebalance storms are the suspected cause.

## Product engineering
Slides-first MVP is feature complete except the OOXML splicer edge cases. 8 archetypes live; 3 more in review. The overflow linter catches ~92% of issues pre-render; remaining 8% are font metric mismatches (Carlito vs Calibri substitution). Sandbox: QuickJS at 32 MB cap; two OOM reports from large decks, need streaming ingest. Passthrough mode preserved 100% of locked slides across 40 test decks (good). Lock safety test: 0 byte diffs across 10-turn adversarial edits.

## Security
SOC 2 Type I controls audited; 3 medium findings (access reviews cadence, secrets rotation, logging retention). Pen test: 1 high (SSRF in the import pipeline via remote image URLs — fix merged, verify next week), 4 medium. Dependency audit: 17 advisories, 2 critical in transitive deps. We still don't have a formal threat model for the sandbox bridge.

## Data / ML
Eval harness at 50 prompts; deterministic pass rate 94%. Token usage per deck down 38% after prompt compaction. No PII found in the telemetry sample (manual audit of 200 rows). Need a data retention policy before GA.

## Risks (ranked)
1. **Ingress migration** could slip prod K8s upgrade past Black Friday freeze.
2. **Change failure rate doubling** — likely correlation with the Friday deploys experiment; revert.
3. **Cloud cost** growth outpaces budget unless committed-use renewal is favorable.
4. **Splicer edge cases** on corporate templates could damage customer trust at GA.
5. **Hiring**: 2 senior TS roles open for 11 weeks; burnout risk in Platform (on-call load 1.4x target).

## Decisions needed from this meeting
- Approve Gateway API migration (2-3 weeks, one engineer).
- Approve 4-hour Postgres window on Nov 2.
- Revert Friday deploys, yes/no.
- Budget headroom: $60K one-time for pen-test remediation + chaos tooling?

## Next review: Nov 12. Please add items to the shared doc.
