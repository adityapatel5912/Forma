# Benchmark 06 — 3-Way Series Seed Investor Pitch Comparison

**Arms Compared:** **OpenCode + Forma v0.2** vs **Manus 2.0 (Standalone)** vs **Gemini (`gslides`)**  
**Task:** Build a 10-slide Series Seed Investment Pitch (`v1`) from an identical content brief, then execute a surgical Turn 2 revision (`v2`): lock Slide 1 (`Hero`) & Slide 5 (`Traction`), restyle unlocked slides to dark/investor theme, update Slide 9 Q4 ARR (`6.4 → 7.2`), and update Takeaway 3 verbatim.

> **Fair Timing Methodology:** During Turn 1, Manus paused mid-run due to a user clarification delay (`17m 18s` raw wall-clock). To keep the benchmark strictly fair, Manus is measured on its actual active runtime reported in its own run cards: **8m 21s** (`501s`) for Turn 1 + **5m 22s** (`322s`) for Turn 2 = **13m 43s (`823s`) total active time**.

---

## 1. Speed & Agent Efficiency

| Metric | **Gemini (`gslides`)** | **Manus 2.0** | **OpenCode + Forma v0.2** |
| :--- | :--- | :--- | :--- |
| **Turn 1 Active Time (Deck Ready)** | ~10m (`~600 s`) | **8m 21s** (`501 s`) | **65.81 s (`1.91 s` Forma compile)** |
| **Turn 2 Active Time (Edit Ready)** | 16m 03s (`963 s`, `15` tool calls) | 5m 22s active (`322 s` / `345 s` turn) | **52.98 s (`0.22 s` Forma compile)** |
| **Total Time to Deck Ready (T1 + T2)** | **~26m 03s (`1,563 s`)** | **13m 43s (`823 s`)** | **118.79 s (`~1.98 min`, `6.9×` vs Manus, `13.2×` vs Gemini)** |
| **Forma / Tool Calls & Retries** | Many sequential API edits (`15` calls in T2) | Multi-script + render-fix loops | **2 MCP calls total (`1` T1 + `1` T2), `0` retries** |

---

## 2. OOXML Structure, Native Craft & Lock Integrity Audit

All 6 exported `.pptx` files (`v1` & `v2`) were unzipped, validated with strict ECMA-376 checks, and rendered headless via `engine/forma-cli.exe`:

| Structural / Visual Capability | **Gemini (`gslides`)** | **Manus 2.0** | **OpenCode + Forma v0.2** |
| :--- | :--- | :--- | :--- |
| **File Size (`v2.pptx`)** | `1,790,783 B` (`1.79 MB`) | `886,411 B` (`886 KB`) | **`69,536 B` (`69.5 KB`)** |
| **Glued Connectors (`<a:stCxn>`/`<a:endCxn>`)** | `0 / 47` lines glued | `0` glued connectors (`0 <p:cxnSp>`) | **`12 / 12` (`100%` truly glued `<p:cxnSp>`)** |
| **Native Editable Excel Charts** | **`0`** *(PNGs in v1, grouped boxes in v2)* | `2` native *(chart text unreadable on dark Slide 2)* | **`2` native Excel charts (`6.4 → 7.2` verified in XML + xlsx)** |
| **Vector Icons (`<a:custGeom>`)** | `0` Lucide vectors (`9` raster PNGs) | `0` vectors (`4` raster `<p:pic>` PNGs) | **`22` native `<a:custGeom>` vectors (`0` PNGs)** |
| **Slide Animations (`<p:timing>`)** | `0 / 10` slides | `0 / 10` slides | **`10 / 10` slides (`24` steps / `121` shapes)** |
| **Transitions + Keynote Morph (`p159:morph`)** | `0` transitions · `0` Morph | `0` transitions · `0` Morph | **`10 / 10` transitions + `1` `p159:morph` (`s03 → s11`)** |
| **Locked Slides (`s01`, `s05`) Preserved** | Visually unchanged | PNG pixel-identical | **Byte-identical (`7,331 B` & `43,814 B`, host-enforced)** |

---

## 3. Visual Findings & Failure Modes

- **Gemini (`gslides`) — Weakest Overall:** Hit severe Google Slides API limits (no Sheets-linked charts, no transitions/animations, unglued lines, boxes faking a table). On Turn 2 `.pptx` export, Slide 2 rendered an oversized dark rectangle covering all 3 KPI cards, and Slide 8 arrows pointed inconsistently.
- **Manus 2.0 — Strong Static Layout, Structural Gaps:** Strong dark/editorial hierarchy and card alignment, but **0 animations, 0 transitions, 0 glued connectors, and rasterized icons**. On Turn 2 dark mode, bar chart text on Slide 2 remained `#000000` on `#111214` (unreadable), and Slide 8 hub-spoke top/left arrows pointed inward instead of outward.
- **OpenCode + Forma v0.2 — Strongest Overall (`~6.9×` faster than Manus, `~13.2×` faster than Gemini):** Completed Turn 1 (`65.81 s`) and Turn 2 (`52.98 s`) in a single `execute()` call each with zero retries, zero overlaps, crisp outward hub-spoke & orthogonal `bentConnector3` elbows, native editable charts, native `<a:custGeom>` Lucide icons, Keynote transitions + `p159:morph`, and byte-identical protection on `s01` and `s05`.

---

## Artifacts in This Directory

- `opencode-forma/`: [deck-v1.pptx](opencode-forma/deck-v1.pptx), [deck-v2.pptx](opencode-forma/deck-v2.pptx), [deck.forma.json](opencode-forma/deck.forma.json), [metrics-turn1.json](opencode-forma/metrics-turn1.json), [metrics.json](opencode-forma/metrics.json), [report.md](opencode-forma/report.md)
- `Manus/`: [deck-v1.pptx](Manus/deck-v1.pptx), [deck-v2.pptx](Manus/deck-v2.pptx)
- `Gemini/`: [Forma — Series Seed Investor Pitch Deck.pptx](Gemini/Forma%20%E2%80%94%20Series%20Seed%20Investor%20Pitch%20Deck.pptx), [Forma — Series Seed Pitch (v2).pptx](Gemini/Forma%20%E2%80%94%20Series%20Seed%20Pitch%20(v2).pptx)
