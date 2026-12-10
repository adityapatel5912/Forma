# engine/slides — Pre-built Forma Slides binaries

Drop the **cloud-built** Forma Slides binaries here. This folder is intentionally
empty in Git (only `.gitignore`-excluded `.exe` files live here).

| File | Purpose |
| :--- | :--- |
| `forma-slides.exe` | Forma Slides desktop app (native Rust/Skia editor + viewer) |
| `forma-slides-cli.exe` | Headless CLI engine (`info`, `render`, `convert`) used for PNG previews |

## How they get here

> **8 GB RAM Rule:** never run `cargo build` locally. All Rust compilation happens in CI.

1. Run the **Build Forma Slides Engine** workflow (`.github/workflows/build-sheets-engine.yml`'s
   Slides sibling: `.github/workflows/build-slides-engine.yml`) on `windows-latest`.
2. Download the `forma-slides-windows-x86_64` artifact.
3. Copy `forma-slides.exe` and `forma-slides-cli.exe` into this folder.

## Resolution order

`mcp/src/core/shared/engine.ts` resolves binaries in this order, so older checkouts keep working:

```text
engine/slides/forma-slides.exe      <- canonical
engine/slides/forma.exe
engine/forma-slides.exe             <- legacy v0.2 locations
engine/forma.exe
engine/deckcraft.exe
forma-slides.exe / forma.exe        <- repo-root fallback
```

## Source

The forked Rust source lives in [`../slides-src/`](../slides-src/) and is compiled **only** in CI.
