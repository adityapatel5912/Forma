# engine/sheets-patch — Forma Sheets rebrand applied in CI

This folder holds the surgical brand/theme patch applied to the forked GridCraft
source **during the cloud build** — never locally.

> **8 GB RAM Rule:** no `cargo build` on a dev machine. Everything here runs on
> `windows-latest` via [`.github/workflows/build-sheets-engine.yml`](../../.github/workflows/build-sheets-engine.yml).

## Files

| File | Purpose |
| :--- | :--- |
| `rebrand.ps1` | Injects the Forma Sheets icon and applies display-only brand token replacement. |
| `rebrand-targets.txt` | Glob list of files the text rebrand may touch. **Empty by default.** |
| `*.patch` | Optional unified diffs applied with `git apply` before the build. |

## Why the target list starts empty

A blind search-and-replace across a Rust workspace is how builds break: crate
names, `use` paths, the native file extension, MCP resource URIs and env vars all
contain the upstream brand token. `rebrand.ps1` therefore refuses to touch
anything that is not explicitly listed.

The **binary names and the shipped artifact are already Forma Sheets** regardless
of this list — the workflow builds the upstream packages and copies the outputs
to `forma-sheets.exe` / `forma-sheets-cli.exe`. Filling in `rebrand-targets.txt`
only affects strings *inside* the app (window title, About dialog, Backstage).

## Fill it in after inspecting your fork

1. Check out the GridCraft fork locally (no build needed — just read).
2. Grep for user-visible strings: window title, About, Backstage, AI panel.
3. Add one glob per file to `rebrand-targets.txt`.
4. Optionally drop `*.patch` files here for theme/token changes
   (`spec/forma-tokens.json` Warm Paper & Ink + Emerald `#16A34A` accent).
5. Re-run **Build Forma Sheets Engine**.

## Brand assets

The desktop icon comes from
[`assets/brand/sheets/icon.png`](../../assets/brand/sheets/icon.png) and is
converted to a multi-size `.ico` plus resized PNGs by
[`.github/scripts/png-to-ico.ps1`](../../.github/scripts/png-to-ico.ps1).
