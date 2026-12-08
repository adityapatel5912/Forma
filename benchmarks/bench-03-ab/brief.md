# Benchmark 03: 10-Slide A/B Evaluation Brief

**Deck Topic:** Q4 Cloud Reliability & AI Platform Review — Nimbus Systems  
**Target Length:** 10 slides (16:9 widescreen)  
**Theme Direction:** Clean executive light theme (crisp white/off-white canvas, deep navy headings, muted slate body text, subtle accent cards — **no** dark/neon theme).  
**Typography & Special Characters:** Preserve em-dashes (`—`), middle dots (`·`), curly quotes (`“…”`), and arrows (`→`) cleanly without garbled characters.  
**Motion:** Add clean, non-flickering PowerPoint slide transitions and entrance animations (e.g., fade/appear/wipe) on key content blocks.

## Required 10 Slides

1. **Slide 1 — Title:**  
   - Title: `Q4 Cloud Reliability & AI Platform Review`  
   - Subtitle: `Nimbus Systems · Infrastructure & Platform Engineering`  
   - Footer: `Prepared for Executive Leadership · Q4 2026`
2. **Slide 2 — Agenda:**  
   1. `Q4 Reliability & Cost` — `99.98% uptime and 28% unit-cost reduction`  
   2. `Architecture Migration` — `Moving from legacy monolith to event mesh`  
   3. `2026 Rollout Roadmap` — `Multi-region failover and AI copilot GA`  
   4. `Next Steps & Sign-Off` — `Q1 budget and headcount priorities`
3. **Slide 3 — Section Divider:**  
   - Title: `Part I — Reliability & Infrastructure Economics`  
   - Subtitle: `“Resilience is cheaper than downtime.”`
4. **Slide 4 — Key Q4 Metrics (4 KPI Cards):**  
   - `99.98%` — `Core API Availability` (`+0.14% vs Q3`)  
   - `42 ms` — `P95 Gateway Latency` (`-31% YoY`)  
   - `\$1.42M` — `Quarterly Cloud Spend` (`-28% per 1M req`)  
   - `0` — `Sev-1 Customer Outages` (`Down from 3 in Q2`)
5. **Slide 5 — Architecture Split (Two-Column):**  
   - Left (`Legacy Monolith`): Shared PostgreSQL bottleneck, 18-minute deploy freezes, manual failover runbooks, tightly coupled billing worker.  
   - Right (`Event-Driven Mesh`): Isolated domain read-replicas, < 90s zero-downtime rollouts, automated regional circuit breakers, async Kafka billing pipeline.
6. **Slide 6 — Before vs After Migration (Comparison Table):**  
   - Columns: `Legacy (Q1)` vs `Platform v2 (Q4)`  
   - Rows: `Deploy Frequency` (`2x / week` vs `18x / day`), `Mean Time to Recovery` (`47 min` vs `4.5 min`), `Cross-AZ Egress Cost` (`\$410k / qtr` vs `\$165k / qtr`), `Onboarding Time` (`3 weeks` vs `2 days`).
7. **Slide 7 — 2026 Execution Timeline (4 Milestones):**  
   - `Jan 2026` — `Multi-Region Active-Active` (`EU-Central & US-East automated DNS steering`)  
   - `Mar 2026` — `AI Copilot Internal Beta` (`Incident triage assistant in Slack & PagerDuty`)  
   - `May 2026` — `Zero-Trust Service Mesh` (`mTLS enforced across 100% of internal RPCs`)  
   - `Jul 2026` — `Enterprise AI GA` (`Customer-facing workflow automation launch`)
8. **Slide 8 — Section Divider:**  
   - Title: `Part II — AI Copilot & Developer Velocity`  
   - Subtitle: `From manual runbooks → autonomous root-cause drafts`
9. **Slide 9 — AI Copilot Pilot Results (Two-Column):**  
   - Left (`Engineering Impact`): 64% faster incident triage drafts, 410+ PR review summaries/week, 91% engineer satisfaction score, zero PII leaks in audit.  
   - Right (`Guardrails & Governance`): Read-only production telemetry scope, deterministic JSON schema validation, full audit trail per tool call, human approval gate for rollbacks.
10. **Slide 10 — Closing & Q1 Decisions:**  
   - Title: `Ready for Q1 Sign-Off`  
   - Subtitle: `Approve multi-region failover budget & 4 platform hires`  
   - CTA / Footer: `Questions? platform-eng@nimbussystems.example`
