# Forma Brand Assets — Drop-In Slots

This folder holds the **official, user-supplied** brand artwork for the Forma Office Suite.

**No placeholder rasters are committed here on purpose.** Every slot below is intentionally empty
(only a `.gitkeep` keeps the folder in Git). Drop your finalized artwork in at the exact path and
filename listed, and both the Browser Studio and the CI engine builds pick it up automatically —
no code change required.

---

## 1. Exact Filenames & Pixel Sizes

| Path | Required | Format | Canvas | Used By |
| :--- | :--- | :--- | :--- | :--- |
| `forma/logo.png` | Recommended | PNG, transparent | `512 × 512` | Suite logo — `README.md` hero, Forma Hub rail (rendered at `44px`/`84px`), MCP server banner |
| `forma/banner.png` | Recommended | PNG (or JPG), opaque | `2400 × 630` | `README.md` hero banner, social/OG card |
| `slides/icon.png` | Recommended | PNG | `1024 × 1024` | Forma Slides app icon — Studio rail, `engine/slides/forma-slides.exe` window icon (CI converts to multi-size `.ico`) |
| `slides/banner.png` | Optional | PNG, opaque | `1600 × 900` | Forma Slides Studio header card, release notes card |
| `sheets/icon.png` | **Supplied** | PNG | `1254 × 1254` (as delivered) | Forma Sheets app icon — Studio rail, `engine/sheets/forma-sheets.exe` window icon (CI converts to multi-size `.ico`) |
| `sheets/banner.png` | Optional | PNG, opaque | `1600 × 900` | Forma Sheets Studio header card, release notes card |

### Currently supplied

| Slot | Status | Details |
| :--- | :--- | :--- |
| `sheets/icon.png` | **Present — user-supplied** | `1254 × 1254`, 24-bit RGB (opaque — the Warm Alabaster field is baked into the artwork). Emerald `#16A34A` accent. Wired into `build-sheets-engine.yml` and the Browser Studio rail. |
| `slides/icon.png` | **Present — derived** | `1254 × 1254`, same geometry as the Sheets icon with the accent layer remapped to Coral `#E84D37` by `.github/scripts/derive-app-icon-variant.ps1`. **Replace freely** — it is a drop-in slot, and re-running the Slides engine workflow picks up whatever is here. |

> To regenerate the Slides icon after changing the Sheets icon:
> ```bash
> pwsh .github/scripts/derive-app-icon-variant.ps1 \
>   -Source assets/brand/sheets/icon.png \
>   -Destination assets/brand/slides/icon.png \
>   -Accent '#E84D37'
> ```

### Rules of thumb

- **Icons** must be square, at least `1024 × 1024`, and safe-padded (`~12%` inset) so the mark
  survives the Windows taskbar/titlebar downscale to `16 × 16`.
- A **transparent background is recommended**, but an opaque icon with the rounded-square
  background baked in (like the supplied Sheets icon) is fully supported — the `.ico` converter
  preserves 32-bit alpha either way.
- **Banners** must be opaque (no alpha), `2×` the largest display size, and keep all text at least
  `5%` inside the canvas edge so nothing clips on narrow viewports.
- Keep the source artwork **lossless** — CI rasterizes and downsamples; do not pre-compress.

---

## 2. Brand Accent Tokens (per app)

Accent colors are **not** baked into these files by convention — they come from
[`spec/forma-tokens.json`](../../spec/forma-tokens.json) so the Studio UI and the native desktop
engines stay in sync with a single source of truth:

| Entity | Accent | Token |
| :--- | :--- | :--- |
| **Forma (Suite)** | Warm Alabaster `#FAF9F6` / Ink `#111214` / Gold Lock `#C9A961` | `suite` |
| **Forma Slides** | Coral-Red `#E84D37` | `slides` |
| **Forma Sheets** | Emerald `#16A34A` | `sheets` |
| **Forma Docs** *(reserved v0.4)* | Cobalt `#2563EB` | `docs` |

---

## 3. How These Files Are Consumed

### a. Browser Studio (`apps/browser/`)

The Studio resolves brand assets through a single manifest, `apps/browser/src/brand.ts`, which reads
the files below and **falls back to a token-colored vector glyph** when a file is absent — so the UI
never renders a broken image:

```text
assets/brand/forma/logo.png      -> Suite rail / Hub header
assets/brand/slides/icon.png     -> Slides Studio rail indicator (Coral)
assets/brand/sheets/icon.png     -> Sheets Studio rail indicator (Emerald)
assets/brand/*/banner.png        -> Studio header cards
```

### b. Cloud Engine Builds (`.github/workflows/`)

- `build-slides-engine.yml` -> `assets/brand/slides/icon.png` -> `.ico` -> embedded window icon
- `build-sheets-engine.yml` -> `assets/brand/sheets/icon.png` -> `.ico` -> embedded window icon

Both workflows **fail fast with a clear message** if a required icon is missing, and both upload the
generated `.ico` alongside the binaries so you can inspect the result without a local Rust build.

> **8 GB RAM Rule:** these conversions happen in CI only. Never run `cargo build` locally.

---

## 4. Drop-In Checklist

1. Export `sheets/icon.png` at `1024 × 1024` (or larger, square) PNG.
2. Export `sheets/banner.png` at `1600 × 900` opaque (optional).
3. Drop both into `assets/brand/sheets/`.
4. `git add assets/brand/sheets && git commit`.
5. Re-run the **Build Forma Sheets Engine** workflow — the new icon is embedded automatically.
6. Rebuild the Browser Studio — the Sheets rail icon updates automatically.

### Backward compatibility

The legacy root-level `assets/logo.png` and `assets/banner.png` remain in place and are still
referenced by the current `README.md`. `assets/brand/forma/` is the canonical forward path;
once `assets/brand/forma/logo.png` is supplied, the root files are treated as a fallback and are
retired in a later phase.
