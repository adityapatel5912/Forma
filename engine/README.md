# Forma Engine (Rust)

Native Rust desktop editor, slide renderer, and OOXML/PPTX engine for **Forma**.

## Workspace Layout

- `apps/deckcraft` — Forma Desktop binary (`forma.exe`) with the **Forma AI** side panel
- `apps/deckcraft-cli` — Headless CLI engine (`forma-cli.exe`) for slide rendering, inspection, and conversion
- `crates/` — Core rendering, DrawingML/PresentationML, typography, layout, animation, PDF, and UI (`egui`) crates
- `xtask/` — Asset, icon, and build automation helpers

## Building

> **Note:** On 8 GB machines, do not compile Rust locally. Use the GitHub Actions workflow `.github/workflows/build-engine.yml` (`Build Forma Engine (Cloud Rust Build)`) to compile Windows release binaries in the cloud and download them into `engine/`.
