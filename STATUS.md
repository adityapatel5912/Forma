# Status

Rolling log of completed milestones and active blockers. Update this file at the end of every milestone.

## Current phase

Forma v0.2 Release Ready — Core v0.2 (`6/6` Vitest suites, `20/20` tests), Cloud-Built Windows Binaries (`48248085427`), Visual Diagram/Motion Polish (`7d7cf31`, `1764760`), 3-Way Flagship Benchmark (`bench-06-investor-3way`), MIT `LICENSE`, and v0.2 `README.md` all complete and verified.

## Completed

- [x] v0.2 Phase 0: Audited repo (`ui-egui` Option B), locked `golden-v01.test.ts`, captured `benchmarks/baseline-v0.1.json`.
- [x] v0.2 Phase 1: Warm `daemon.ts` runtime, 8 4D Combo Presets + Variety Enforcer, 150+ Lucide icons + fuzzy matcher, normalizer + 4-stage Auto-Heal, slim MCP (`~759` tokens) & `skills/forma-slides/SKILL.md` (`~307` tokens).
- [x] v0.2 Phase 2: 8 glued `<p:cxnSp>` diagram solvers (`diagrams.ts`), native SVG-to-DrawingML `<a:custGeom>` compiler (`svg.ts`), 12-col collision-resolved Bento (`bento.ts`), Keynote motion (`p159:morph` + `!!forma_`, `decel="80000"`, `byCategory`/`bySeries`, `dim-others`).
- [x] v0.2 Phase 3: Forma CLI v0.2 (`init`, `build`, `restyle`, `preview`, `clone-brand`, `diff`, `serve`, `bench`).
- [x] v0.2 Phase 4: Locked `spec/forma-tokens.json`, built 3-pane Browser Studio + Editorial AI Director (`apps/browser/`), verified UI flows via Vitest + live Playwright MCP screenshots.
- [x] v0.2 Phase 5 & Visual Polish:
  - Fixed diagram arrows (`flipH`/`flipV` outward spokes, zero-drop straight connectors, topological BFS DAG + `bentConnector3` elbows, flush stage cards, hub sizing + highlight surface tint), comparison column dedup, and non-overlapping chart titles.
  - Upgraded multi-beat Keynote motion choreography & eased `float_in`/`fly_in`/`zoom`/`stagger_bullets`.
  - Applied Desktop `ui-egui` AI Director cards (`2×4` Combo swatch grid, Quick-Start tiles, bordered composer), Backstage Info/Appearance cards, and Coral Forma SVG mark (`48248085427` compiled cleanly on `windows-latest` in `12m 00s`).
- [x] Benchmark 06 (3-Way Series Seed Pitch + Turn 2 Surgical Edit):
  - **OpenCode + Forma v0.2:** `118.79 s` total (`65.81 s` Turn 1 + `52.98 s` Turn 2, `2.13 s` Forma compile, `2` MCP calls, `0` retries, `12/12` glued connectors, `22` vector icons, `10/10` animated slides + `p159:morph`, byte-identical `s01`/`s05` locks).
  - **Manus 2.0:** `13m 43s` (`823 s`) active (`8m 21s` Turn 1 excluding pause + `5m 22s` Turn 2), `0` animations/transitions, `0` glued connectors, inward Slide 8 hub arrows, unreadable black bar-chart labels on Dark Slide 2.
  - **Gemini (`gslides`):** `~26m` (`~1,563 s`, `~10m` Turn 1 + `16m 03s` Turn 2), `0` native charts, `0` glued connectors, `0` animations/transitions, opaque box covering Slide 2 KPIs.
  - Generated comparison charts in `assets/benchmarks/bench06-comparison.png` and summary/report in `benchmarks/bench-06-investor-3way/`.
- [x] Added MIT `LICENSE`, root `NOTICE` (DeckCraft/craft-libs, Lucide, Inter/Carlito/Arimo attributions), normalized `spec/v0.2-upgrade.md`, synced `pnpm-lock.yaml` (`--frozen-lockfile`), generated `assets/showcase/` visuals (`bench06-visual-compare.png`, `browser-studio.png`), and launched v0.2 Suite `README.md`.

## Next

- [ ] Smoke-test updated `forma.exe` desktop window & Microsoft PowerPoint playback locally before hackathon demo recording.
- [ ] Record 60–90s Hackathon Demo Video & Short Reels using `bench-06` comparison charts + live Browser Studio / PowerPoint showcase.

## Blockers

- None.
