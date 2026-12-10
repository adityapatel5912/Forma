# Forma Slides v0.2 Desktop App Patch (Option B — Pure Rust `egui`)

Per `AGENTS.md` (8 GB RAM Windows Constraint), Rust compilation NEVER runs locally. All Desktop v0.2 changes are applied cleanly to `engine/slides-src/crates/ui-egui/src/` and mirrored here for cloud compilation via `.github/workflows/build-slides-engine.yml` (`windows-latest`).

## Modified Rust Files
1. `engine/slides-src/crates/ui-egui/src/theme.rs` — Unified `spec/forma-tokens.json` Warm Paper & Ink (`#FAF9F6` chrome, `#F3F1EC` canvas, `#E7E5DF` hairline borders, `#111214` ink, `#E84D37` coral accent, `#C9A961` gold lock/guide) and Obsidian Studio dark tokens, `CornerRadius::same(6)` buttons, `CornerRadius::same(10)` windows.
2. `engine/slides-src/crates/ui-egui/src/canvas.rs` — `16px` dot-grid editorial stage backdrop (`#E2DFD7` light / `#1F1F23` dark).
3. `engine/slides-src/crates/ui-egui/src/panels/ai_chat.rs` — Editorial AI Director side-panel (zero chat bubbles: `2.5px` `#E84D37` prompt bar, structured Execution Cards with `[✓] <ms>` + `Revert` undo button, 8-Combo Switcher pills, `Create`/`Surgical` mode toggle, and `http://127.0.0.1:4173/api/ai-chat` warm daemon bridge).

## Applying the patch

Paths in `desktop-v02.patch` are repo-root relative (`a/engine/slides-src/...`), so from the repository root:

```bash
git apply -p1 apps/desktop-patch/desktop-v02.patch
```

## Cloud Build Trigger
Run `Build Forma Slides Engine (Cloud Rust Build)` in GitHub Actions (`.github/workflows/build-slides-engine.yml`) to produce `forma-slides.exe`, `forma-slides-cli.exe` (plus the legacy `forma.exe` / `forma-cli.exe` aliases) on `windows-latest`. Drop the artifacts into `engine/slides/`.
