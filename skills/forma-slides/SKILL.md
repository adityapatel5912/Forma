---
name: forma-slides
description: Build, restyle, animate, and export .pptx decks in 1 turn via Forma MCP execute().
---

# Forma v0.2 Rules

1. **One Turn, One `createDeck()` Call:** Build new decks in a single `forma.createDeck({ title, combo, slides })` call inside MCP `execute()` with `projectDir` and `exportPptx: true`. Never run CLI `init`/`build` or probe schemas first.
2. **Pick a 4D Combo Preset:** Always select a `combo` (`swiss-keynote`, `obsidian-architect`, `boardroom-editorial`, `venture-pitch`, `academic-clarity`, `blueprint-spec`, `minimal-story`, `data-warroom`) instead of manual hex colors.
3. **40%+ Visual Variety:** Mix `bento` grids and glued `diagram` slides (`flow`, `architecture`, `cycle`, `funnel`, `hub-spoke`, `matrix2x2`, `chevron-process`, `layered-stack`) across >= 40% of slides with semantic `icon` names.
4. **Chain Beats with `morphFrom`:** Link evolving slides with `morphFrom` and matching `morphKey` values for Morph motion.
5. **Never Invent Coordinates:** Supply structured slots only; Forma computes geometry, auto-heal, glued connectors, and motion.
