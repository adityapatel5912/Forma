# Benchmark 05 (v0.2) — Enterprise AI Platform Launch & Technical Architecture Deck

Create a **10-slide 16:9 widescreen executive & technical presentation** titled **"ApexCloud v3.0: Autonomous Inference Platform"** for a Board & VP Engineering review.

## Required Design & Structural Elements
- **Aesthetic & Palette:** Light editorial "Swiss Keynote" aesthetic (`#FAF9F6` warm alabaster background, `#FFFFFF` cards with subtle `#E7E5DF` hairline borders, `#111214` primary ink, `#B93220`/`#E84D37` coral accent, clean sans-serif `Inter` / `Carlito`).
- **Slide 1 — Cover:** Title *"ApexCloud v3.0"*, subtitle *"Sub-40ms Distributed Inference & Deterministic Governance"*, footer *"Board & VP Engineering Review · Dec 2026"*.
- **Slide 2 — Asymmetric Bento Grid:** 3-card top row of KPI metrics (`P99 Latency: 38ms / -64% YoY`, `GPU Utilization: 86% / +29 pts`, `Annualized ARR: $14.8M / +112% YoY` with vector icons) + bottom wide bar chart (`Inference Volume (B tokens)` across `Q1: 1.8`, `Q2: 3.4`, `Q3: 6.1`, `Q4: 11.4`).
- **Slide 3 — System Architecture Diagram (Native Glued Connectors):** 4-node layered architecture (`Edge Router` → `Warm Scheduler` [highlighted] → `Tensor Engine` & `Telemetry Store`) with glued connector arrows and vector icons.
- **Slide 4 — Morph Focus Slide (MUST BE LOCKED):** Linked via Morph transition from Slide 3, zooming into `Edge Router` & `Warm Scheduler` ("Zero-Cold-Start Routing") with subtitle detail. Lock Slide 4 (`lockedByHuman = true`).
- **Slide 5 — 4-Stage Request Pipeline (Chevron Process):** `Ingest` → `Batch` → `Execute` → `Verify` horizontal chevron process with crisp icons.
- **Slide 6 — Hub-and-Spoke Ecosystem:** Central hub `ApexCloud Core` connected to 4 spokes (`PyTorch`, `vLLM`, `Kubernetes`, `OpenTelemetry`).
- **Slide 7 — Dense Operational Risks (Auto-Fit / Overflow Safe):** Two-column comparison ("Legacy Inference Stack" vs "ApexCloud v3.0") with 5 concise bullets per side and zero text clipping or overlap.
- **Slide 8 — Security & Compliance Matrix:** Comparison table (`Criteria`, `Legacy Cluster`, `ApexCloud v3.0`) across 4 rows (`Cold Start`, `Tenant Isolation`, `Audit Trail`, `Cost / 1M Tok`).
- **Slide 9 — Adoption Chart + Takeaways:** Line chart (`Enterprise Tenants` across `Q1: 18`, `Q2: 42`, `Q3: 89`, `Q4: 164`) paired with 3 executive takeaways.
- **Slide 10 — Closing Quote:** *"Latency is a feature; determinism is the moat."* — *"Elena Vance, CTO"*.

## Motion & OOXML Quality Requirements
- Include slide transitions (`fade`, `wipe`, `morph` on Slide 4) and staggered entrance animations with smooth deceleration easing.
- Preserve special characters (`—`, `·`, `“…”`, `→`) with zero encoding corruption.
- Export a clean `.pptx` that opens in Microsoft PowerPoint with zero repair dialogs, zero overlapping shapes, and zero text overflow.
