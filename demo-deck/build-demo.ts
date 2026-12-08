forma.addSlide({
  archetype: "title",
  slots: {
    title: "Forma: AI-Native Presentations",
    subtitle: "Deterministic Layout Math + QuickJS Sandbox + PowerPoint Motion",
    footer: "Built for Microsoft PowerPoint & OpenCode Benchmarking"
  },
  motion: {
    transition: "fade",
    steps: [
      { target: "title", preset: "zoom", trigger: "with-previous" },
      { target: "subtitle", preset: "float_in", trigger: "after-previous" }
    ]
  }
});
forma.addSlide({
  archetype: "agenda",
  slots: {
    heading: "What Forma Delivers",
    items: [
      { title: "8 Semantic Archetypes", description: "Zero raw coordinates or XML from the AI" },
      { title: "Sub-50ms Overflow Linter", description: "opentype.js Carlito & Arimo glyph metrics" },
      { title: "32 MB QuickJS Sandbox", description: "Atomic rollback + host-side slide locks" },
      { title: "ECMA-376 Motion & Splicer", description: "Safe PowerPoint animations & passthrough merge" }
    ]
  },
  motion: {
    transition: "wipe",
    steps: [{ target: "items", preset: "fly_in", trigger: "stagger", direction: "from-left" }]
  }
});
forma.addSlide({
  archetype: "metric-cards",
  slots: {
    heading: "Performance & Safety Targets",
    cards: [
      { label: "Linter Latency", value: "< 50 ms", delta: "vs 12s Vision" },
      { label: "Sandbox Cap", value: "32 MB", delta: "Zero fs/net" },
      { label: "Clean Opens", value: "100%", delta: "Zero Repairs" }
    ]
  },
  motion: {
    transition: "split",
    steps: [{ target: "cards", preset: "bounce", trigger: "stagger" }]
  }
});
forma.addSlide({
  archetype: "two-column",
  slots: {
    heading: "Two-Layer Architecture",
    left: {
      title: "Forma Brain (TypeScript)",
      bullets: ["Single-tool execute(code) MCP", "3-tier auto-fit & WCAG checks", "OOXML timing & fflate splicer"]
    },
    right: {
      title: "Forma Engine (Rust)",
      bullets: ["Native Rust desktop editor", "Cloud Windows build via GH Actions", "Live Forma AI side panel"]
    }
  },
  motion: {
    transition: "push",
    steps: [
      { target: "left", preset: "stagger_bullets", trigger: "with-previous" },
      { target: "right", preset: "wipe", trigger: "after-previous" }
    ]
  }
});
forma.addSlide({
  archetype: "comparison",
  slots: {
    heading: "Forma vs Raw Script Generation",
    columns: ["Raw PptxGenJS", "Forma Platform"],
    rows: [
      { label: "Text Overflow", values: ["Frequent clipping", "Caught in < 50 ms"] },
      { label: "Shape ID Collisions", values: ["Manual", "Auto-deduped >= 2"] },
      { label: "Locked Slides", values: ["Overwritten", "Host-enforced 0 diff"] }
    ]
  },
  motion: {
    transition: "cover",
    steps: [{ target: "table", preset: "appear", trigger: "with-previous" }]
  }
});
forma.addSlide({
  archetype: "timeline",
  slots: {
    heading: "Execution Roadmap",
    milestones: [
      { date: "Phase 1", title: "TS Core & MCP", description: "8 archetypes, linter, studio, CLI" },
      { date: "Benchmark", title: "OpenCode Eval", description: "50-prompt moat verification" },
      { date: "Phase 2", title: "Rust Engine & AI UI", description: "Cloud Rust build & Forma AI panel" }
    ]
  },
  motion: {
    transition: "uncover",
    steps: [{ target: "milestones", preset: "wheel", trigger: "stagger" }]
  }
});
forma.addSlide({
  archetype: "chart-takeaway",
  slots: {
    heading: "Cumulative Edit Token Savings",
    chart: {
      type: "bar",
      title: "Tokens per 10-Turn Session (K)",
      labels: ["100-Tool MCP", "Vision Loop", "Forma"],
      series: [{ name: "Tokens (K)", values: [42, 68, 6] }]
    },
    takeaways: [
      "Single execute(code) tool cuts 85%+ prompt overhead",
      "Multi-slide edits complete in 1 atomic turn",
      "Zero wasted screenshot round-trips"
    ]
  },
  motion: {
    transition: "zoom",
    steps: [
      { target: "chart", preset: "split", trigger: "with-previous" },
      { target: "takeaways", preset: "stagger_bullets", trigger: "after-previous" }
    ]
  }
});
forma.addSlide({
  archetype: "quote",
  slots: {
    quote: "Deterministic math and atomic rollback turn AI slide generation from fragile demos into production software.",
    attribution: "Forma Engineering",
    role: "v0.1.0"
  },
  motion: {
    transition: "fade",
    steps: [{ target: "quote", preset: "fade", trigger: "with-previous" }]
  }
});
