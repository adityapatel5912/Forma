# Benchmark 03 · Arm B — WITHOUT Forma (raw baseline)

**Deck:** `deck.pptx` — 10 slides, 16:9 (13.333 × 7.5 in), 54,388 bytes
**SHA-256:** `2afa8b99d8cdb2ea8d87709bde74c8d9f2d43dd36746dbd5bb0674167909deb2`

## Total time

| | |
|---|---|
| Started | 2026-12-08T17:57:26.473+05:30 |
| Finished | 2026-12-08T18:17:18.777+05:30 |
| Wall clock | **19 min 52 s (1192.3 s)** |

## Approach

Built entirely from scratch in `without-forma/` with no Forma MCP tools, no Forma CLI and no `@forma/sdk`:

- `build_deck.py` — python-pptx for all 10 slides, a small in-house design system (navy ink, slate body, cobalt accent, off-white canvas, white cards, hairline rules), and hand-authored OOXML for motion.
- `validate_deck.py` — integrity, content and layout checks plus optional PowerPoint COM rendering.
- `preview/slide01.png … slide10.png` — real PowerPoint exports used for visual inspection.

Theme: clean light executive (no dark/neon), Segoe UI for text, Georgia italic for the section-divider quote.

## Packages / dependencies

**Nothing needed to be installed** (`packagesInstalled: []`). The machine already had:

- Python 3.14.6 with **python-pptx 1.0.2** (deck generation)
- **lxml** (bundled with python-pptx; XML inspection)
- **Pillow 12.3.0** (text-fit heuristics)
- **pywin32** + installed **Microsoft PowerPoint 16.0** (real open/export validation)
- Node 26 / pnpm 12 were available but not used.

## Errors / retries

`retriesOrErrors: 2`

1. **UnicodeEncodeError** while printing the special-character check to a cp1252 console (the check itself passed). Fixed by reconfiguring the validator's stdout to UTF-8.
2. **PowerPoint COM open failed** once at final re-verification because a headless POWERPNT instance from an earlier automation run had been left behind. The orphan (no window, started by my own script) was stopped and the open succeeded on retry.

Layout was also iterated twice after automated checks flagged (a) ghost-numeral text boxes overlapping the divider titles by bounding box and (b) the closing slide's email/tail text boxes overlapping; both were repositioned and re-verified. These were caught by the checks rather than runtime errors.

## Verification

- **OOXML / ZIP:** `zipfile.testzip()` clean; all 54 XML parts parse; 56 parts total; `[Content_Types].xml` and `ppt/presentation.xml` present.
- **Reopen:** python-pptx reopens the final file with 10 slides at 13.333 × 7.5 in.
- **Brief completeness:** **74/74** required strings from `brief.md` present (titles, KPIs, table rows, timeline entries, dividers, closing CTA).
- **Special characters:** `—`, `·`, `“…”`, `→` all preserved.
- **Real PowerPoint:** opens cleanly with no repair prompt; every slide reports a transition; **123 entrance effects** total (per slide: 10, 12, 4, 16, 26, 2, 19, 4, 24, 6).
- **Overflow / overlap:** PIL font-metric height estimate reports no overflow; text-box overlap check is clean; all 10 PowerPoint-rendered PNGs were inspected visually for clipping and collisions.

## Limitations

- python-pptx has no animation API, so the `p:timing` trees were written by hand (fade entrance, one click group per content block). They are validated empirically by PowerPoint opening and enumerating the effects, not against the ECMA-376 schema directly.
- Fade transitions are the PowerPoint built-in `<p:fade/>`; no fancier transition variety was added to keep it executive-subtle.
- Typography assumes Segoe UI/Georgia (present on Windows/Office); other systems may substitute fonts.
- The overflow heuristic is an estimate, not a full layout engine; the authoritative check was the rendered PNG inspection.
- No speaker notes were added (not requested by the brief).
