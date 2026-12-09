# Benchmark 04 — Arm B: WITHOUT Forma (Raw Baseline)

## Result

- **Deliverable:** `without-forma/deck.pptx` (58,640 bytes, 10 slides, 16:9)
- **Start:** 2026-12-08T19:07:17+05:30
- **End:** 2026-12-08T19:19:08+05:30
- **Total time:** 711 s (11 min 51 s)
- **Tool calls:** 26
- **Retries / errors:** 0

## Approach

Built the deck from scratch with **python-pptx 1.0.2**, already present in the
environment. No packages were installed, and no Forma MCP tool, Forma CLI or
`@forma/sdk` was used.

- Design system: light `#F7F8FA` canvas, consulting-navy `#12304F` primary,
  steel-blue `#4C6E96` and restrained amber `#C08A2E` accents; Calibri body,
  Georgia for the executive quote.
- All 10 required slides with the brief's exact copy, including
  `—` `·` `“…”` `→`.
- Slide 6 uses a **native PowerPoint chart** (`COLUMN_CLUSTERED`, two series,
  embedded `ppt/charts/chart1.xml` + workbook), styled with navy/amber series,
  data labels and light gridlines.
- Slide 7 uses a native PowerPoint table with per-cell fills.
- Motion: python-pptx has no transition/animation API, so `p:transition`
  (fade / wipe / push, varied per slide) and `p:timing` entrance animations
  (fade-in, staggered after-previous) were generated as raw OOXML and injected
  in schema order: `p:cSld` → `p:clrMapOvr` → `p:transition` → `p:timing`.

## Verification

1. **ZIP / OOXML integrity:** `zipfile.testzip()` clean; all 56 XML/RELS parts
   parse with lxml; 10 slide parts, 1 chart part; every slide's child order
   validated; reopened successfully with `python-pptx`.
2. **PowerPoint round-trip:** opened the file with PowerPoint 2016+ via COM
   (`ReadOnly`, no window) and exported all 10 slides to PNG at 1600×900.
   No repair prompt. PowerPoint reported a transition and animations on every
   slide:
   `animations = 3, 4, 3, 4, 2, 4, 1, 4, 2, 3` (slides 1–10).
3. **Visual pass:** inspected all 10 rendered slides for overlap and clipping;
   none found. Chart, table, timeline, KPI cards and two-column layouts render
   as designed.

## Packages needed

- `python-pptx` 1.0.2 (preinstalled) + Python 3.14.6 standard library.
- Nothing installed during the run.

## Limitations

- Entrance animations are fade-based (PowerPoint `presetID=10`) with staggered
  delays; richer effects (fly-in, zoom, chart-by-series builds) would require
  more hand-written timing XML.
- Transitions/animations could only be validated through PowerPoint COM
  metadata and the exported stills; actual slideshow playback was not recorded.
- The bar chart is a vertical column chart (PowerPoint `barChart` with
  `barDir="col"`), chosen for readability of the four quarter categories.
