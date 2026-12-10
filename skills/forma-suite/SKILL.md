---
name: forma-suite
description: Cross-app Forma Suite workflow connecting Sheets -> Links -> Slides in one atomic execute() transaction.
---

# Forma Suite Rules

1. **Sheets First:** Build or update the financial/data model in `forma.sheets` first so every KPI and series is formula-verified (`0` `#REF!`/`#DIV/0!`, `0` hardcoded totals).
2. **Publish Links:** Publish verified outputs via `forma.links.publishScalar` and `forma.links.publishSeries`.
3. **Bind Slides Declaratively:** Reference `{{links.<key>}}` / `{{links.<key>.raw}}` in Slide text slots and `dataLink: "<seriesKey>"` in Slide charts—never duplicate model numbers by hand.
4. **Sync Atomically:** Call `forma.links.sync()` in the same `execute()` turn (or run `forma sync`) to recalculate Sheets, refresh hashes, Auto-Heal unlocked Slides, and protect `lockedByHuman` slides with 0-byte-diff stale alerts.
