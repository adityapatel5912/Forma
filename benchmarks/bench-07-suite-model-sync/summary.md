# Benchmark 07 — Cross-App SaaS Model & Investor Deck Reactive Sync (`v0.3.0`)

Proves Forma Suite's shared-spine moat across **Forma Sheets** (3-tab SaaS financial model, 40+ live formulas, 2 native charts) and **Forma Slides** (6-slide linked investor deck) connected by `project.forma.json` `forma.links`.

## Scenario
- **Turn 1 (1-Turn QuickJS Create):** Build `Assumptions`, `ARR_Model`, and `Executive_Summary` + 6-slide investor deck (`s01`–`s06`) in a single synchronous `execute()` call.
- **Turn 2 (Locked Update + `forma sync`):** Lock `Assumptions!B2:B5` and Slide `s01`, increase growth driver `Assumptions!B6` (`25% -> 50%`), and run `forma sync`.

## Measured Results

| Metric | Result | Target |
| :--- | :--- | :--- |
| Total Tool Calls | `2` (`1` create + `1` sync) | Minimize turns |
| Total Wall Clock | `1611.69 ms` (T1 `1159.74 ms`, T2 `451.95 ms`) | Fast local iteration |
| Workbook Scope | `3` tabs · `68` live formulas · `2` native charts | `>= 40` formulas, `>= 2` charts |
| Deck Scope | `6` slides · `0` overflows · `0` overlaps | `6` clean slides |
| Formula Errors | `0` | `0` |
| Hardcoded Totals | `0` | `0` |
| `###` Truncations | `0` | `0` |
| Cross-App Mismatches | `0` | `0` |
| Locked Range Diffs (`Assumptions!B2:B5`) | `0 B` (host lock enforced: `true`) | `0 B` |
| Locked Slide Diffs (`s01`) | `0 B` (`2` stale consumer alert(s)) | `0 B` |
| Oracle Verification Mode | `static-fallback` | Deterministic audit |

### Links Propagated in Turn 2
- `q4_arr: $11.7M -> $24.3M`
- `q4_opinc: $4.3M -> $9.0M`
- `target_arr_2027: $18.3M -> $54.7M`
- `arr_by_quarter: 2026 Q1,2026 Q2,2026 Q3,2026 Q4,2027 Q1,2027 Q2 -> Begin ARR:[4.8,6,7.5,9.38,11.73,14.66] | Net New ARR:[1.2,1.5,1.88,2.35,2.93,3.67] | Ending ARR:[6,7.5,9.38,11.73,14.66,18.33] -> 2026 Q1,2026 Q2,2026 Q3,2026 Q4,2027 Q1,2027 Q2 -> Begin ARR:[4.8,7.2,10.8,16.2,24.3,36.45] | Net New ARR:[2.4,3.6,5.4,8.1,12.15,18.23] | Ending ARR:[7.2,10.8,16.2,24.3,36.45,54.68]`

### Updated Slides
- Unlocked & re-compiled cleanly: `s02, s03, s05, s06`
- Protected & stale-flagged: `s01 (q4_arr), s01 (nrr)`
