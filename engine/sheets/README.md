# engine/sheets — Pre-built Forma Sheets binaries

Drop the **cloud-built** Forma Sheets binaries here. This folder is intentionally
empty in Git.

| File | Purpose |
| :--- | :--- |
| `forma-sheets.exe` | Forma Sheets desktop app (rebranded GridCraft) |
| `forma-sheets-cli.exe` | Headless CLI formula oracle used by `SheetEngineAdapter` |

## How they get here

> **8 GB RAM Rule:** never run `cargo build` locally. All Rust compilation happens in CI.

1. Run the **Build Forma Sheets Engine** workflow (`.github/workflows/build-sheets-engine.yml`).
2. Download the `forma-sheets-windows-x86_64` artifact.
3. Copy `forma-sheets.exe` and `forma-sheets-cli.exe` into this folder.

## Fallback

When `forma-sheets-cli.exe` is absent (macOS/Linux CI, or before the first cloud
build), `core/sheets/adapter.ts` falls back to the MIT pure-TypeScript `.xlsx`
writer and flags telemetry with `verifiedBy: "static-fallback"`.

## Brand assets

The desktop window icon is generated in CI from
[`../../assets/brand/sheets/icon.png`](../../assets/brand/sheets/icon.png).
