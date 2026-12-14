---
name: forma-suite
description: Cross-app Forma Suite workflow connecting Sheets -> Links -> Slides in one atomic execute() transaction.
---

# Forma Suite Rules

1. **Sheets First:** Build or update the financial/data model in `forma.sheets` first (`0` `#REF!`/`#DIV/0!`, `0` hardcoded totals, merged banners, balanced KPIs).
2. **Publish Links:** Publish verified outputs via `forma.links.publishScalar` and `forma.links.publishSeries`.
3. **Bind Bespoke Slides:** Reference `{{links.<key>}}` / `{{links.<key>.raw}}` and `dataLink: "<seriesKey>"` across `canvas` (including `kind: "vector"` multi-layer `<a:custGeom>` diagrams & `flowSpec` shorthand), `bento`, `diagram` (`flow`, `numbered-pillars`, `swimlane`, `flywheel`, `groups`), and variant layouts (`split-hero`, `hairline`, `spotlightSeries`, `editorial-serif`)—never copy numbers by hand.
4. **Sync Atomically:** Call `forma.links.sync()` in the same `execute()` turn (or run `forma sync`) to recalculate Sheets, refresh hashes, Auto-Heal unlocked Slides, and protect `lockedByHuman` slides with 0-byte-diff stale alerts.
