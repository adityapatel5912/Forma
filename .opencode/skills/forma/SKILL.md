---
name: forma
description: Build, lint, animate, lock, and export PowerPoint (.pptx) presentations in 1-2 tool calls using the Forma MCP `execute` tool. Use whenever asked to create or edit a presentation with Forma.
---

# Forma 1-Shot Presentation Skill

**Speed Rule:** Do **NOT** read `FORMA_SPEC.md`, do **NOT** run `forma schema`, and do **NOT** run `forma init` + `forma build` separately. Call the `forma` MCP **`execute`** tool directly on turn 1 with `projectDir` and `exportPptx: true` — `execute` automatically creates `deck.forma.json`, lints every slide with real font metrics, commits atomically, and exports `deck.pptx` in a single call.

## 1-Shot `execute(code)` Template

```ts
forma.setThemePreset("consulting-navy"); // or "executive-light" | "editorial-warm" | "slate-minimal" | "forest-sage"

const s1 = forma.addSlide({
  archetype: "title",
  slots: { title: "Deck Title", subtitle: "Subtitle · Org", footer: "Q1 2026" },
  motion: { transition: "fade", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});

const s2 = forma.addSlide({
  archetype: "agenda",
  slots: {
    heading: "Agenda",
    items: [
      { title: "Topic One", description: "Short summary" },
      { title: "Topic Two", description: "Short summary" },
    ],
  },
  motion: { transition: "wipe", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});

const s3 = forma.addSlide({
  archetype: "quote",
  slots: { quote: "Key insight.", attribution: "Name", role: "Title" },
  motion: { transition: "fade", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});

const s4 = forma.addSlide({
  archetype: "metric-cards",
  slots: {
    heading: "Key Metrics",
    cards: [
      { label: "Metric A", value: "99.9%", delta: "+0.2% QoQ" },
      { label: "Metric B", value: "$1.4M", delta: "-28% YoY" },
    ],
  },
  motion: { transition: "push", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});
forma.lockSlide(s4); // optional: lock human-approved slide

// Other archetypes:
// "two-column": { heading, left: { title?, body?, bullets? }, right: { title?, body?, bullets? } }
// "comparison": { heading, columns: string[], rows: Array<{ label, values: string[] }> }
// "timeline": { heading, milestones: Array<{ date, title, description? }> }
// "chart-takeaway": { heading, chart: { type: "bar"|"line", title?, labels, series: [{ name, values }] }, takeaways: string[] }

return { count: forma.getOutline().length, lint: forma.lint() };
```

## Rules
1. Synchronous erasable TypeScript only — no `import`/`export`, `enum`, `namespace`, or `async`/`await`.
2. Use `target: "all"` with `trigger: "stagger"` for clean, cohesive slide entrance animations across every card, column, and milestone.
3. `execute` returns `{ ok, slideCount, lintWarnings, lintErrors, motionMatchedSteps, motionMatchedShapes, pptxOut }` — no extra `forma lint` or `forma build` CLI calls needed unless explicitly requested.
