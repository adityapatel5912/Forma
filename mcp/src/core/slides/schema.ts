import { z } from "zod";

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Must be a 6-digit hex color like #0E0E10");

export const FontFamilySchema = z.enum([
  "Carlito",
  "Arimo",
  "Inter",
  "Inter Tight",
  "IBM Plex Mono",
]);

export const TypeScaleSchema = z.object({
  display: z.number().min(20).max(140).default(36),
  heading: z.number().min(16).max(60).default(24),
  kpi: z.number().min(20).max(72).optional(),
  body: z.number().min(12).max(32).default(20),
  bodyMin: z.number().min(10).max(28).default(18),
  caption: z.number().min(9).max(20).default(14),
});

export const ThemeColorsSchema = z.object({
  background: HexColorSchema.default("#F8FAFC"),
  surface: HexColorSchema.default("#FFFFFF"),
  primary: HexColorSchema.default("#1E3A8A"),
  accent: HexColorSchema.default("#B45309"),
  accentText: HexColorSchema.optional(),
  textPrimary: HexColorSchema.default("#0F172A"),
  textMuted: HexColorSchema.default("#475569"),
  border: HexColorSchema.optional(),
});

export const ThemeTokensSchema = z.object({
  source: z.string().default("forma-default"),
  fontFamily: FontFamilySchema.default("Carlito"),
  fontFamilyDisplay: FontFamilySchema.optional(),
  fontFamilyMono: FontFamilySchema.optional(),
  colors: ThemeColorsSchema.default({}),
  typeScalePt: TypeScaleSchema.default({}),
});

export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;

export const ThemeOverridesSchema = z.object({
  source: z.string().optional(),
  fontFamily: FontFamilySchema.optional(),
  fontFamilyDisplay: FontFamilySchema.optional(),
  fontFamilyMono: FontFamilySchema.optional(),
  colors: ThemeColorsSchema.partial().optional(),
  typeScalePt: TypeScaleSchema.partial().optional(),
}).strict();

export type ThemeOverrides = z.infer<typeof ThemeOverridesSchema>;

export const SlideTransitionSchema = z.enum([
  "none",
  "fade",
  "wipe",
  "push",
  "split",
  "cover",
  "uncover",
  "zoom",
  "morph",
]);

export type SlideTransition = z.infer<typeof SlideTransitionSchema>;

export const AnimationPresetSchema = z.enum([
  "appear",
  "fade",
  "wipe",
  "fly_in",
  "zoom",
  "split",
  "float_in",
  "wheel",
  "bounce",
  "stagger_bullets",
  "pulse",
  "dim-others",
]);

export type AnimationPreset = z.infer<typeof AnimationPresetSchema>;

export const AnimationDirectionSchema = z.enum([
  "from-bottom",
  "from-left",
  "from-right",
  "from-top",
]);

export type AnimationDirection = z.infer<typeof AnimationDirectionSchema>;

export const AnimationTriggerSchema = z.enum([
  "on-click",
  "with-previous",
  "after-previous",
  "stagger",
]);

export const MotionStepSchema = z.object({
  target: z.string().min(1),
  preset: AnimationPresetSchema,
  trigger: AnimationTriggerSchema.default("with-previous"),
  direction: AnimationDirectionSchema.optional(),
  durationMs: z.number().int().min(1).max(5000).optional(),
  delayMs: z.number().int().min(0).max(5000).optional(),
  decel: z.number().int().min(0).max(100000).optional(),
  chartBuild: z.enum(["none", "byCategory", "bySeries"]).optional(),
});

export type MotionStep = z.infer<typeof MotionStepSchema>;

export const SlideMotionSchema = z.object({
  transition: SlideTransitionSchema.default("none"),
  profile: z.string().optional(),
  steps: z.array(MotionStepSchema).default([]),
});

export type SlideMotion = z.infer<typeof SlideMotionSchema>;

// --- 8 Strict Slide Archetype Slot Schemas ---

export const TitleSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  footer: z.string().optional(),
});

export const AgendaItemSchema = z.object({
  number: z.string().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
});

export const AgendaSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  items: z.array(AgendaItemSchema).min(2).max(6),
});

export const ColumnBlockSchema = z.object({
  title: z.string().optional(),
  body: z.string().optional(),
  bullets: z.array(z.string().min(1)).optional(),
}).refine(
  (val) => Boolean(val.body && val.body.trim().length > 0) || Boolean(val.bullets && val.bullets.length > 0),
  { message: "Column must provide either body text or at least one bullet" },
);

export const TwoColumnSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  left: ColumnBlockSchema,
  right: ColumnBlockSchema,
});

export const MetricCardSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  delta: z.string().optional(),
});

export const MetricCardsSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  cards: z.array(MetricCardSchema).min(2).max(4),
});

export const ComparisonRowSchema = z.object({
  label: z.string().min(1),
  values: z.array(z.string()).min(2),
});

export const ComparisonSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  columns: z.array(z.string().min(1)).min(2).max(5),
  rows: z.array(ComparisonRowSchema).min(1).max(8),
  highlightColumn: z.union([z.string().min(1), z.number().int().min(0)]).optional(),
});

export const TimelineMilestoneSchema = z.object({
  date: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
});

export const TimelineSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  milestones: z.array(TimelineMilestoneSchema).min(3).max(5),
});

export const ChartSeriesSchema = z.object({
  name: z.string().min(1),
  values: z.array(z.number()).min(1),
});

export const ChartTakeawaySlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  chart: z
    .object({
      type: z.enum(["bar", "line"]).default("bar"),
      title: z.string().optional(),
      labels: z.array(z.string().min(1)).min(2).optional(),
      series: z.array(ChartSeriesSchema).min(1).max(4).optional(),
      /** Binds this chart to a `forma.links` series key; resolved at compile time. */
      dataLink: z.string().min(1).optional(),
      /** Excel number format for the value axis, injected from the link. */
      numberFormat: z.string().optional(),
      /** Populated by forma.links: backing workbook sheet name & range for OOXML provenance. */
      sourceSheet: z.string().min(1).optional(),
      sourceRange: z.string().min(1).optional(),
    })
    .superRefine((c, ctx) => {
      if (!c.dataLink && (!c.labels || c.labels.length < 2 || !c.series || c.series.length < 1)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Chart requires either `dataLink` or both `labels` (min 2) and `series` (min 1).",
        });
      }
    }),
  takeaways: z.array(z.string().min(1)).min(1).max(5),
});

export const QuoteSlotsSchema = z.object({
  quote: z.string().min(1),
  attribution: z.string().min(1),
  role: z.string().optional(),
});

export const DiagramTypeSchema = z.enum([
  "flow",
  "architecture",
  "cycle",
  "funnel",
  "hub-spoke",
  "matrix2x2",
  "chevron-process",
  "layered-stack",
]);

export type DiagramType = z.infer<typeof DiagramTypeSchema>;

export const DiagramNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  sublabel: z.string().optional(),
  icon: z.string().optional(),
  layer: z.number().int().min(0).max(5).optional(),
  quadrant: z.enum(["tl", "tr", "bl", "br"]).optional(),
  highlight: z.boolean().optional(),
  morphKey: z.string().optional(),
});

export const DiagramEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});

export const DiagramSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  diagramType: DiagramTypeSchema.default("flow"),
  nodes: z.array(DiagramNodeSchema).min(2).max(12),
  edges: z.array(DiagramEdgeSchema).default([]),
  caption: z.string().optional(),
});

export const BentoBlockKindSchema = z.enum([
  "metric",
  "bullets",
  "chart",
  "diagram",
  "callout",
  "quote",
  "svg",
]);

export const BentoBlockSchema = z.object({
  id: z.string().optional(),
  colSpan: z.union([z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)]).default(6),
  rowSpan: z.union([z.literal(1), z.literal(2)]).default(1),
  kind: BentoBlockKindSchema.default("callout"),
  title: z.string().optional(),
  label: z.string().optional(),
  value: z.string().optional(),
  delta: z.string().optional(),
  body: z.string().optional(),
  items: z.array(z.string()).optional(),
  icon: z.string().optional(),
  svgPath: z.string().optional(),
  attribution: z.string().optional(),
  morphKey: z.string().optional(),
  diagramType: DiagramTypeSchema.optional(),
  nodes: z.array(DiagramNodeSchema).optional(),
  edges: z.array(DiagramEdgeSchema).optional(),
  chart: z
    .object({
      type: z.enum(["bar", "line"]).default("bar"),
      title: z.string().optional(),
      labels: z.array(z.string().min(1)).min(2).optional(),
      series: z.array(ChartSeriesSchema).min(1).max(4).optional(),
      /** Binds this chart to a `forma.links` series key; resolved at compile time. */
      dataLink: z.string().min(1).optional(),
      /** Excel number format for the value axis, injected from the link. */
      numberFormat: z.string().optional(),
      /** Populated by forma.links: backing workbook sheet name & range for OOXML provenance. */
      sourceSheet: z.string().min(1).optional(),
      sourceRange: z.string().min(1).optional(),
    })
    .superRefine((c, ctx) => {
      if (!c.dataLink && (!c.labels || c.labels.length < 2 || !c.series || c.series.length < 1)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Bento chart requires either `dataLink` or both `labels` (min 2) and `series` (min 1).",
        });
      }
    })
    .optional(),
});

export const BentoSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  blocks: z.array(BentoBlockSchema).min(1).max(8),
});

export const ArchetypeSchema = z.enum([
  "title",
  "agenda",
  "two-column",
  "metric-cards",
  "comparison",
  "timeline",
  "chart-takeaway",
  "quote",
  "bento",
  "diagram",
]);

export type Archetype = z.infer<typeof ArchetypeSchema>;

export const ArchetypeSlotsMap = {
  "title": TitleSlotsSchema,
  "agenda": AgendaSlotsSchema,
  "two-column": TwoColumnSlotsSchema,
  "metric-cards": MetricCardsSlotsSchema,
  "comparison": ComparisonSlotsSchema,
  "timeline": TimelineSlotsSchema,
  "chart-takeaway": ChartTakeawaySlotsSchema,
  "quote": QuoteSlotsSchema,
  "bento": BentoSlotsSchema,
  "diagram": DiagramSlotsSchema,
} as const;

export const TextOverrideSchema = z.object({
  match: z.string().min(1),
  replace: z.string(),
});

export const PassthroughSlideSchema = z.object({
  id: z.string().min(1),
  mode: z.literal("passthrough"),
  lockedByHuman: z.boolean().default(false),
  sourceSlidePath: z.string().min(1),
  textOverrides: z.array(TextOverrideSchema).default([]),
});

export type PassthroughSlide = z.infer<typeof PassthroughSlideSchema>;

export const LayoutHintsSchema = z.object({
  padTight: z.boolean().optional(),
  leftWidthRatio: z.number().min(0.3).max(0.75).optional(),
  fontPt: z.number().min(10).max(28).optional(),
  lineSpacing: z.number().min(0.95).max(1.5).optional(),
});

export type LayoutHints = z.infer<typeof LayoutHintsSchema>;

export const StyleVersionSchema = z.enum(["classic", "editorial"]).default("classic");
export type StyleVersion = z.infer<typeof StyleVersionSchema>;

export const NativeSlideSchema = z.object({
  id: z.string().min(1),
  mode: z.literal("native"),
  lockedByHuman: z.boolean().default(false),
  archetype: ArchetypeSchema,
  slots: z.record(z.unknown()),
  motion: SlideMotionSchema.optional(),
  morphFrom: z.string().optional(),
  combo: z.string().optional(),
  lockedTheme: ThemeTokensSchema.optional(),
  lockedStyleVersion: StyleVersionSchema.optional(),
  autoHealedFrom: z.string().optional(),
  layoutHints: LayoutHintsSchema.optional(),
});

export type NativeSlide = z.infer<typeof NativeSlideSchema>;

export const SlideSchema = z.discriminatedUnion("mode", [
  PassthroughSlideSchema,
  NativeSlideSchema,
]);

export type Slide = z.infer<typeof SlideSchema>;

export const DeckMetaSchema = z.object({
  title: z.string().min(1).default("Untitled Forma Deck"),
  aspectRatio: z.literal("16:9").default("16:9"),
  sourcePptxCache: z.string().optional(),
});

export const DeckDocumentSchema = z.object({
  version: z.union([z.literal("1.0"), z.literal("2.0")]).default("1.0"),
  styleVersion: StyleVersionSchema,
  combo: z.string().optional(),
  themeOverrides: ThemeOverridesSchema.optional(),
  meta: DeckMetaSchema.default({}),
  theme: ThemeTokensSchema.default({}),
  slides: z.array(SlideSchema).default([]),
});

export type DeckDocument = z.infer<typeof DeckDocumentSchema>;

/**
 * Validates that a native slide's `slots` object conforms to its declared archetype schema.
 */
export function validateArchetypeSlots(
  archetype: Archetype,
  slots: Record<string, unknown>,
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const validator = ArchetypeSlotsMap[archetype];
  const parsed = validator.safeParse(slots);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".") || "slots";
    return { ok: false, error: `${path}: ${issue?.message ?? "Invalid slots"}` };
  }
  return { ok: true, data: parsed.data as Record<string, unknown> };
}

export function createDefaultDeck(title = "Untitled Forma Deck"): DeckDocument {
  return DeckDocumentSchema.parse({
    version: "1.0",
    meta: { title, aspectRatio: "16:9" },
    theme: {},
    slides: [],
  });
}

export const ThemePresetNameSchema = z.enum([
  "executive-light",
  "consulting-navy",
  "editorial-warm",
  "slate-minimal",
  "forest-sage",
]);

export type ThemePresetName = z.infer<typeof ThemePresetNameSchema>;

export const THEME_PRESETS: Record<ThemePresetName, ThemeTokens> = {
  "executive-light": ThemeTokensSchema.parse({
    source: "preset:executive-light",
    fontFamily: "Carlito",
    colors: {
      background: "#F8FAFC",
      surface: "#FFFFFF",
      primary: "#1E3A8A",
      accent: "#B45309",
      textPrimary: "#0F172A",
      textMuted: "#475569",
    },
  }),
  "consulting-navy": ThemeTokensSchema.parse({
    source: "preset:consulting-navy",
    fontFamily: "Carlito",
    colors: {
      background: "#0F172A",
      surface: "#1E293B",
      primary: "#38BDF8",
      accent: "#FBBF24",
      textPrimary: "#F8FAFC",
      textMuted: "#CBD5E1",
    },
  }),
  "editorial-warm": ThemeTokensSchema.parse({
    source: "preset:editorial-warm",
    fontFamily: "Carlito",
    colors: {
      background: "#FAF7F2",
      surface: "#FFFFFF",
      primary: "#7C2D12",
      accent: "#B45309",
      textPrimary: "#1C1917",
      textMuted: "#57534E",
    },
  }),
  "slate-minimal": ThemeTokensSchema.parse({
    source: "preset:slate-minimal",
    fontFamily: "Arimo",
    colors: {
      background: "#FFFFFF",
      surface: "#F1F5F9",
      primary: "#0F172A",
      accent: "#0369A1",
      textPrimary: "#0F172A",
      textMuted: "#475569",
    },
  }),
  "forest-sage": ThemeTokensSchema.parse({
    source: "preset:forest-sage",
    fontFamily: "Carlito",
    colors: {
      background: "#F6F8F5",
      surface: "#FFFFFF",
      primary: "#14532D",
      accent: "#A16207",
      textPrimary: "#14221B",
      textMuted: "#4B5E52",
    },
  }),
};

export interface ArchetypeDescriptor {
  archetype: Archetype;
  description: string;
  slotContract: string;
  constraints: string[];
  validTargets: string[];
  exampleSlots: Record<string, unknown>;
}

export const ARCHETYPE_DESCRIPTIONS: Record<Archetype, ArchetypeDescriptor> = {
  "title": {
    archetype: "title",
    description: "Cover slide with title, optional subtitle, and optional footer.",
    slotContract: "{ title: string; subtitle?: string; footer?: string }",
    constraints: ["title: non-empty string"],
    validTargets: ["title", "subtitle", "footer", "chrome"],
    exampleSlots: {
      title: "Q4 2026 Board Review",
      subtitle: "Growth & Operating Leverage",
      footer: "Confidential · Dec 2026",
    },
  },
  "agenda": {
    archetype: "agenda",
    description: "Numbered vertical roadmap of 2–6 agenda items.",
    slotContract: "{ heading: string; items: Array<{ number?: string; title: string; description?: string }> }",
    constraints: ["items: 2 to 6 entries"],
    validTargets: ["heading", "items", "chrome"],
    exampleSlots: {
      heading: "Agenda",
      items: [
        { title: "Growth", description: "ARR & pipeline" },
        { title: "Retention", description: "NRR & churn" },
      ],
    },
  },
  "two-column": {
    archetype: "two-column",
    description: "Side-by-side comparison or narrative + bullets.",
    slotContract:
      "{ heading: string; left: { title?: string; body?: string; bullets?: string[] }; right: { title?: string; body?: string; bullets?: string[] } }",
    constraints: ["left and right each require either non-empty body OR >= 1 bullet"],
    validTargets: ["heading", "left", "right", "chrome"],
    exampleSlots: {
      heading: "Strategy Split",
      left: { title: "Before", bullets: ["Manual layouts", "Slow reviews"] },
      right: { title: "After", bullets: ["8 archetypes", "<50ms linter"] },
    },
  },
  "metric-cards": {
    archetype: "metric-cards",
    description: "2–4 KPI callout cards with large figures and optional delta badges.",
    slotContract: "{ heading: string; cards: Array<{ label: string; value: string; delta?: string }> }",
    constraints: ["cards: 2 to 4 entries"],
    validTargets: ["heading", "cards", "chrome"],
    exampleSlots: {
      heading: "Q4 KPIs",
      cards: [
        { label: "ARR", value: "$4.2M", delta: "+38% YoY" },
        { label: "NRR", value: "124%", delta: "+6 pts" },
      ],
    },
  },
  "comparison": {
    archetype: "comparison",
    description: "Structured criteria vs options comparison table.",
    slotContract: "{ heading: string; columns: string[]; rows: Array<{ label: string; values: string[] }> }",
    constraints: ["columns: 2 to 5", "rows: 1 to 8", "each row.values: >= 2 items"],
    validTargets: ["heading", "table", "chrome"],
    exampleSlots: {
      heading: "Option Matrix",
      columns: ["Plan A", "Plan B"],
      rows: [{ label: "Cost", values: ["$10", "$25"] }],
    },
  },
  "timeline": {
    archetype: "timeline",
    description: "3–5 horizontal chronological milestones.",
    slotContract: "{ heading: string; milestones: Array<{ date: string; title: string; description?: string }> }",
    constraints: ["milestones: 3 to 5 entries"],
    validTargets: ["heading", "milestones", "chrome"],
    exampleSlots: {
      heading: "Roadmap",
      milestones: [
        { date: "Q1", title: "Alpha", description: "Internal launch" },
        { date: "Q2", title: "Beta", description: "Design partners" },
        { date: "Q3", title: "GA", description: "Public release" },
      ],
    },
  },
  "chart-takeaway": {
    archetype: "chart-takeaway",
    description: "Bar or line chart paired with 1–5 executive takeaway bullets.",
    slotContract:
      '{ heading: string; chart: { type: "bar" | "line"; title?: string; labels: string[]; series: Array<{ name: string; values: number[] }> }; takeaways: string[] }',
    constraints: ["chart.labels: >= 2", "chart.series: 1 to 4", "takeaways: 1 to 5"],
    validTargets: ["heading", "chart", "takeaways", "chrome"],
    exampleSlots: {
      heading: "ARR Growth",
      chart: { type: "bar", title: "ARR ($M)", labels: ["Q1", "Q2"], series: [{ name: "ARR", values: [2.4, 4.2] }] },
      takeaways: ["75% growth across half", "Zero top-account churn"],
    },
  },
  "quote": {
    archetype: "quote",
    description: "Pull quote with attribution and optional role.",
    slotContract: "{ quote: string; attribution: string; role?: string }",
    constraints: ["quote and attribution: non-empty strings"],
    validTargets: ["quote", "attribution", "chrome"],
    exampleSlots: {
      quote: "Deterministic math beats slow screenshot loops.",
      attribution: "Forma Engineering",
      role: "v1.0",
    },
  },
  "bento": {
    archetype: "bento",
    description: "12-column auto-layout Bento grid with composable blocks (metric, bullets, chart, diagram, callout, quote, svg).",
    slotContract: "{ heading: string; blocks: Array<{ colSpan: 3|4|6|8|12; rowSpan?: 1|2; kind: string; title?: string; ... }> }",
    constraints: ["blocks: 1 to 8 entries", "colSpan: 3 | 4 | 6 | 8 | 12"],
    validTargets: ["heading", "blocks", "chrome"],
    exampleSlots: {
      heading: "Platform Overview",
      blocks: [
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "Latency", value: "18ms", delta: "Warm" },
        { colSpan: 8, rowSpan: 1, kind: "bullets", title: "Capabilities", items: ["Glued diagrams", "Native SVG icons"] },
      ],
    },
  },
  "diagram": {
    archetype: "diagram",
    description: "Glued-connector diagram (flow, architecture, cycle, funnel, hub-spoke, matrix2x2, chevron-process, layered-stack).",
    slotContract: "{ heading: string; diagramType: string; nodes: Array<{ id: string; label: string; sublabel?: string; icon?: string }>; edges: Array<{ from: string; to: string; label?: string }> }",
    constraints: ["nodes: 2 to 12 entries"],
    validTargets: ["heading", "nodes", "edges", "chrome"],
    exampleSlots: {
      heading: "System Flow",
      diagramType: "flow",
      nodes: [
        { id: "n1", label: "Input", icon: "file-text" },
        { id: "n2", label: "Compile", icon: "cpu" },
        { id: "n3", label: "Export", icon: "check-circle" },
      ],
      edges: [
        { from: "n1", to: "n2" },
        { from: "n2", to: "n3" },
      ],
    },
  },
};
