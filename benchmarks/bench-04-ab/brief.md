# Benchmark 04: 10-Slide A/B Evaluation Brief

**Deck Topic:** 2026 Enterprise AI Security & FinOps Strategy — Meridian Bank  
**Target Length:** 10 slides (16:9 widescreen)  
**Theme Direction:** Clean light executive theme (`consulting-navy` or crisp white/slate canvas, deep navy primary, restrained steel-blue/amber accent — **no** dark/neon theme).  
**Typography & Special Characters:** Preserve em-dashes (`—`), middle dots (`·`), curly quotes (`“…”`), and arrows (`→`) cleanly with zero garbled characters.  
**Motion:** Smooth PowerPoint slide transitions (`fade` / `wipe` / `push`) and clean entrance animations (staggered cards, bullets, chart, timeline) on every slide without flicker.

## Required 10 Slides

1. **Slide 1 — Title:**  
   - Title: `2026 Enterprise AI Security & FinOps Strategy`  
   - Subtitle: `Meridian Bank · Global Infrastructure & Risk Engineering`  
   - Footer: `Board Technology Committee · Q1 2026`
2. **Slide 2 — Agenda:**  
   1. `Baseline Audit & Spend` — `\$4.8M annual GPU spend and 14 shadow AI tools`  
   2. `Zero-Trust AI Gateway` — `Centralized PII redaction and token rate-limiting`  
   3. `FinOps Model Routing` — `Routing 68% of simple prompts → compact models`  
   4. `2026 Rollout & Sign-Off` — `Quarterly compliance milestones and budget lock`
3. **Slide 3 — Executive Quote:**  
   - Quote: `“AI velocity without FinOps and zero-trust guardrails is just unpriced operational risk.”`  
   - Attribution: `Elena Rostova`  
   - Role: `Chief Information Security Officer · Meridian Bank`
4. **Slide 4 — Baseline Metrics (4 KPI Cards — lock this slide after creation):**  
   - `\$4.80M` — `Annualized AI Inference Spend` (`+62% YoY growth`)  
   - `14` — `Unsanctioned Shadow AI Apps` (`Found in Q4 audit`)  
   - `118 ms` — `Gateway Policy Overhead` (`Target: < 25 ms`)  
   - `99.95%` — `Audit Log Completeness` (`SOC2 & PCI-DSS`)
5. **Slide 5 — Gateway Architecture (Two-Column):**  
   - Left (`Legacy Direct API Calls`): Unaudited team API keys, zero prompt PII scrubbing, duplicate model subscriptions, no per-desk cost attribution.  
   - Right (`Meridian Zero-Trust Gateway`): Short-lived OIDC workload tokens, real-time regex + NER redaction, unified chargeback per cost center, deterministic failover across regions.
6. **Slide 6 — Model Tiering Economics (Bar Chart + Takeaways):**  
   - Chart (`bar`, title: `Monthly Inference Cost (\$k) by Routing Tier`):  
     - Labels: `["Q1 Baseline", "Q2 Gateway", "Q3 Tiered", "Q4 Target"]`  
     - Series 1 (`Frontier Models`): `[410, 340, 195, 140]`  
     - Series 2 (`Compact Models`): `[35, 85, 130, 145]`  
   - Takeaways:  
     - `68% of classification & summary traffic shifts to compact models`  
     - `Net monthly inference bill drops from \$445k → \$285k (-36%)`  
     - `Zero degradation on internal accuracy evals (97.4% pass rate)`
7. **Slide 7 — Vendor & Control Comparison (Comparison Table):**  
   - Columns: `Uncontrolled SaaS` vs `Meridian AI Gateway`  
   - Rows: `Data Residency` (`US Multi-Tenant` vs `EU/US Dedicated VPC`), `PII Redaction` (`Manual / None` vs `Inline < 15 ms`), `Cost Attribution` (`Monthly Invoice` vs `Real-Time Per-Team`), `Model Lock-In` (`Single Vendor` vs `Multi-Provider Failover`).
8. **Slide 8 — 2026 Rollout Timeline (4 Milestones):**  
   - `Feb 2026` — `Gateway Shadow Mode` (`Observe 100% of egress LLM traffic`)  
   - `Apr 2026` — `PII Redaction Enforced` (`Block raw PAN/SSN payloads at proxy`)  
   - `Jul 2026` — `FinOps Auto-Routing` (`Tiered compact model routing live`)  
   - `Oct 2026` — `Full Regulatory Audit` (`SOC2 Type II & DORA attestation`)
9. **Slide 9 — Governance & Developer Experience (Two-Column):**  
   - Left (`Security Guardrails`): Automated prompt-injection scoring, immutable WORM audit logs, strict allowlist for external MCP tools, instant kill-switch per API key.  
   - Right (`Developer Productivity`): Drop-in OpenAI-compatible base URL, sub-25 ms P95 proxy latency, self-serve sandbox quota dashboard, zero ticket wait for approved models.
10. **Slide 10 — Closing & Q1 Sign-Off:**  
   - Title: `Approve Phase 1 Gateway Rollout`  
   - Subtitle: `\$620k capex request · Projected \$1.92M annual FinOps savings`  
   - Footer: `Contact: ai-platform@meridianbank.example · Board Packet v1.0`
