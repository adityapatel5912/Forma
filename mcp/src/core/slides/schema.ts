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
  "IBM Plex Serif",
  "IBM Plex Sans",
]);

export const CardStyleSchema = z.enum(["cards", "hairline", "borderless"]);
export type CardStyle = z.infer<typeof CardStyleSchema>;

export const SurfaceModeSchema = z.enum(["light", "dark"]);
export type SurfaceMode = z.infer<typeof SurfaceModeSchema>;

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

export const HeroStatSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  delta: z.string().optional(),
  accent: z.boolean().optional(),
});

export const HeroVisualSchema = z.object({
  kind: z.enum(["grid", "bars", "rings", "image"]),
  imagePath: z.string().optional(),
});

export const TitleVariantSchema = z.enum([
  "centered",
  "split-hero",
  "editorial-ledger",
  "dark-statement",
]);

export const TitleSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  footer: z.string().optional(),
  variant: TitleVariantSchema.optional(),
  heroStats: z.array(HeroStatSchema).min(1).max(4).optional(),
  heroVisual: HeroVisualSchema.optional(),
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

export const ColumnStatSchema = z.object({
  value: z.string().min(1),
  label: z.string().min(1),
});

export const ColumnBlockSchema = z.object({
  title: z.string().optional(),
  body: z.string().optional(),
  bullets: z.array(z.string().min(1)).optional(),
  stats: z.array(ColumnStatSchema).min(1).max(3).optional(),
}).refine(
  (val) =>
    Boolean(val.body && val.body.trim().length > 0) ||
    Boolean(val.bullets && val.bullets.length > 0) ||
    Boolean(val.stats && val.stats.length > 0),
  { message: "Column must provide body text, bullets, or stats" },
);

export const TwoColumnVariantSchema = z.enum([
  "split-cards",
  "before-after",
  "stat-led",
  "hairline-editorial",
]);

export const TwoColumnSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  variant: TwoColumnVariantSchema.optional(),
  left: ColumnBlockSchema,
  right: ColumnBlockSchema,
});

export const MetricCardSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  delta: z.string().optional(),
});

export const MetricCardsVariantSchema = z.enum([
  "grid",
  "hairline-strip",
  "hero-plus-two",
  "tiered-dark",
]);

export const MetricCardsSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  variant: MetricCardsVariantSchema.optional(),
  cards: z.array(MetricCardSchema).min(2).max(4),
});

export const ComparisonRowSchema = z.object({
  label: z.string().min(1),
  values: z.array(z.string()).min(2),
});

export const ComparisonVariantSchema = z.enum([
  "table",
  "split-kpi-table",
  "spotlight-column",
]);

export const ComparisonSlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  variant: ComparisonVariantSchema.optional(),
  heroMetrics: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).min(1).max(4).optional(),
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

export const ChartTakeawayVariantSchema = z.enum([
  "left-chart",
  "right-chart",
  "top-wide-chart",
  "headline-kpi-split",
]);

export const ChartTakeawaySlotsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().min(1),
  variant: ChartTakeawayVariantSchema.optional(),
  chart: z
    .object({
      type: z.enum(["bar", "line"]).default("bar"),
      title: z.string().optional(),
      labels: z.array(z.string().min(1)).min(2).optional(),
      series: z.array(ChartSeriesSchema).min(1).max(4).optional(),
      spotlightSeries: z.union([z.string().min(1), z.number().int().min(0)]).optional(),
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
  "swimlane",
  "flywheel",
]);

export type DiagramType = z.infer<typeof DiagramTypeSchema>;

export const VectorLayerSchema = z.object({
  kind: z.enum(["path", "rect", "circle", "line", "polygon", "polyline", "text"]).default("path"),
  d: z.string().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().optional(),
  h: z.number().optional(),
  rx: z.number().min(0).optional(),
  cx: z.number().optional(),
  cy: z.number().optional(),
  r: z.number().positive().optional(),
  x1: z.number().optional(),
  y1: z.number().optional(),
  x2: z.number().optional(),
  y2: z.number().optional(),
  points: z.union([z.string(), z.array(z.number())]).optional(),
  fill: z.string().optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  stroke: z.string().optional(),
  strokeWidthPt: z.number().min(0.25).max(12).optional(),
  strokeDash: z.enum(["solid", "dashed", "dotted"]).optional(),
  text: z.string().optional(),
  fontSizePt: z.number().min(6).max(72).optional(),
  bold: z.boolean().optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  color: z.string().optional(),
});

export type VectorLayerSpec = z.infer<typeof VectorLayerSchema>;

export const DiagramNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  sublabel: z.string().optional(),
  stepBadge: z.string().optional(),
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

export const DiagramGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  nodeIds: z.array(z.string().min(1)).min(1),
  style: z.enum(["subtle", "accent", "dark", "dashed"]).optional(),
});

export type DiagramGroupSpec = z.infer<typeof DiagramGroupSchema>;

export const DiagramVariantSchema = z.enum([
  "flow",
  "numbered-pillars",
  "hub-and-spoke",
  "layered-stack",
  "swimlane",
  "flywheel",
]);

export const DiagramSlotsSchema = z
  .object({
    eyebrow: z.string().optional(),
    heading: z.string().min(1),
    variant: DiagramVariantSchema.optional(),
    diagramType: DiagramTypeSchema.default("flow"),
    flowSpec: z.string().min(1).optional(),
    nodes: z.array(DiagramNodeSchema).min(2).max(12).optional(),
    edges: z.array(DiagramEdgeSchema).default([]),
    groups: z.array(DiagramGroupSchema).max(6).optional(),
    caption: z.string().optional(),
  })
  .superRefine((d, ctx) => {
    if ((!d.nodes || d.nodes.length < 2) && !d.flowSpec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Diagram requires either `nodes` (min 2) or `flowSpec` shorthand.",
      });
    }
  });

export const BentoBlockKindSchema = z.enum([
  "metric",
  "bullets",
  "chart",
  "diagram",
  "callout",
  "quote",
  "svg",
  "vector",
  "sparkline",
  "progress-bar",
  "stat-row",
  "divider",
  "pill",
  "image",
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
  values: z.array(z.number()).optional(),
  progress: z.number().optional(),
  max: z.number().positive().optional(),
  stats: z.array(HeroStatSchema).optional(),
  imagePath: z.string().optional(),
  icon: z.string().optional(),
  svgPath: z.string().optional(),
  paths: z.array(z.string()).optional(),
  viewBox: z.number().positive().optional(),
  viewBoxW: z.number().positive().optional(),
  viewBoxH: z.number().positive().optional(),
  layers: z.array(VectorLayerSchema).max(32).optional(),
  attribution: z.string().optional(),
  morphKey: z.string().optional(),
  diagramType: DiagramTypeSchema.optional(),
  diagramVariant: DiagramVariantSchema.optional(),
  flowSpec: z.string().min(1).optional(),
  nodes: z.array(DiagramNodeSchema).optional(),
  edges: z.array(DiagramEdgeSchema).optional(),
  groups: z.array(DiagramGroupSchema).max(6).optional(),
  chart: z
    .object({
      type: z.enum(["bar", "line"]).default("bar"),
      title: z.string().optional(),
      labels: z.array(z.string().min(1)).min(2).optional(),
      series: z.array(ChartSeriesSchema).min(1).max(4).optional(),
      spotlightSeries: z.union([z.string().min(1), z.number().int().min(0)]).optional(),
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

export const CanvasBlockKindSchema = z.enum([
  "headline",
  "metric",
  "bullets",
  "callout",
  "chart",
  "diagram",
  "table",
  "sparkline",
  "progress-bar",
  "divider",
  "pill",
  "stat-row",
  "vector",
  "svg",
]);

export const CanvasBlockStyleSchema = z.enum([
  "card",
  "hairline",
  "dark",
  "accent",
  "plain",
]);

export const CanvasBlockSchema = z
  .object({
    id: z.string().optional(),
    col: z.number().int().min(1).max(12),
    row: z.number().int().min(1).max(6),
    colSpan: z.number().int().min(1).max(12),
    rowSpan: z.number().int().min(1).max(6),
    kind: CanvasBlockKindSchema,
    style: CanvasBlockStyleSchema.optional(),
    morphKey: z.string().optional(),
    title: z.string().optional(),
    label: z.string().optional(),
    value: z.string().optional(),
    delta: z.string().optional(),
    body: z.string().optional(),
    items: z.array(z.string()).optional(),
    values: z.array(z.number()).optional(),
    progress: z.number().optional(),
    max: z.number().positive().optional(),
    stats: z.array(HeroStatSchema).optional(),
    icon: z.string().optional(),
    svgPath: z.string().optional(),
    paths: z.array(z.string()).optional(),
    viewBox: z.number().positive().optional(),
    viewBoxW: z.number().positive().optional(),
    viewBoxH: z.number().positive().optional(),
    layers: z.array(VectorLayerSchema).max(32).optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    fontSizePt: z.number().min(9).max(96).optional(),
    diagramType: DiagramTypeSchema.optional(),
    diagramVariant: DiagramVariantSchema.optional(),
    flowSpec: z.string().min(1).optional(),
    nodes: z.array(DiagramNodeSchema).optional(),
    edges: z.array(DiagramEdgeSchema).optional(),
    groups: z.array(DiagramGroupSchema).max(6).optional(),
    columns: z.array(z.string().min(1)).optional(),
    rows: z.array(ComparisonRowSchema).optional(),
    highlightColumn: z.union([z.string().min(1), z.number().int().min(0)]).optional(),
    chart: z
      .object({
        type: z.enum(["bar", "line"]).default("bar"),
        title: z.string().optional(),
        labels: z.array(z.string().min(1)).min(2).optional(),
        series: z.array(ChartSeriesSchema).min(1).max(4).optional(),
        spotlightSeries: z.union([z.string().min(1), z.number().int().min(0)]).optional(),
        dataLink: z.string().min(1).optional(),
        numberFormat: z.string().optional(),
        sourceSheet: z.string().min(1).optional(),
        sourceRange: z.string().min(1).optional(),
      })
      .superRefine((c, ctx) => {
        if (!c.dataLink && (!c.labels || c.labels.length < 2 || !c.series || c.series.length < 1)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Canvas chart requires either `dataLink` or both `labels` (min 2) and `series` (min 1).",
          });
        }
      })
      .optional(),
  })
  .superRefine((b, ctx) => {
    if (b.col + b.colSpan - 1 > 12) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Canvas block "${b.id ?? b.kind}" exceeds 12 columns (col=${b.col}, colSpan=${b.colSpan}).`,
      });
    }
    if (b.row + b.rowSpan - 1 > 6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Canvas block "${b.id ?? b.kind}" exceeds 6 rows (row=${b.row}, rowSpan=${b.rowSpan}).`,
      });
    }
  });

export const CanvasSlotsSchema = z
  .object({
    eyebrow: z.string().optional(),
    heading: z.string().optional(),
    blocks: z.array(CanvasBlockSchema).min(1).max(16),
  })
  .superRefine((s, ctx) => {
    for (let i = 0; i < s.blocks.length; i++) {
      const a = s.blocks[i];
      for (let j = i + 1; j < s.blocks.length; j++) {
        const b = s.blocks[j];
        const overlapX = a.col <= b.col + b.colSpan - 1 && b.col <= a.col + a.colSpan - 1;
        const overlapY = a.row <= b.row + b.rowSpan - 1 && b.row <= a.row + a.rowSpan - 1;
        if (overlapX && overlapY) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Canvas blocks "${a.id ?? `#${i + 1}`}" (col ${a.col}..${a.col + a.colSpan - 1}, row ${a.row}..${a.row + a.rowSpan - 1}) and "${b.id ?? `#${j + 1}`}" (col ${b.col}..${b.col + b.colSpan - 1}, row ${b.row}..${b.row + b.rowSpan - 1}) overlap.`,
          });
        }
      }
    }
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
  "canvas",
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
  "canvas": CanvasSlotsSchema,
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
  subheadline: z.string().optional(),
  sourceFootnote: z.string().optional(),
  cardStyle: CardStyleSchema.optional(),
  surfaceMode: SurfaceModeSchema.optional(),
  variant: z.string().optional(),
  motion: SlideMotionSchema.optional(),
  morphFrom: z.string().optional(),
  combo: z.string().optional(),
  lockedTheme: ThemeTokensSchema.optional(),
  lockedStyleVersion: StyleVersionSchema.optional(),
  autoHealedFrom: z.string().optional(),
  layoutHints: LayoutHintsSchema.optional(),
});

export type NativeSlide = z.infer<typeof NativeSlideSchema>;

export const SlideSchema = z
  .discriminatedUnion("mode", [
    PassthroughSlideSchema,
    NativeSlideSchema,
  ])
  .superRefine((slide, ctx) => {
    if (slide.mode === "native" && slide.archetype === "canvas") {
      const parsed = CanvasSlotsSchema.safeParse(slide.slots);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            ...issue,
            path: ["slots", ...issue.path],
          });
        }
      }
    }
  });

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
  autoDarkPacing: z.boolean().optional(),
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
  "canvas": {
    archetype: "canvas",
    description: "Declarative 12-column x 6-row grid composition with non-overlapping blocks.",
    slotContract: "{ eyebrow?: string; heading?: string; blocks: Array<{ col: 1..12; row: 1..6; colSpan: 1..12; rowSpan: 1..6; kind: string; style?: string; morphKey?: string }> }",
    constraints: ["blocks: 1 to 16 entries", "non-overlapping grid cells within 12 cols x 6 rows"],
    validTargets: ["heading", "blocks", "chrome"],
    exampleSlots: {
      heading: "Bespoke Summary",
      blocks: [
        { col: 1, row: 1, colSpan: 4, rowSpan: 3, kind: "metric", style: "dark", label: "ARR", value: "$11.7M" },
        { col: 5, row: 1, colSpan: 8, rowSpan: 6, kind: "chart", style: "hairline", chart: { type: "bar", labels: ["Q1", "Q2"], series: [{ name: "ARR", values: [4.8, 6.0] }] } },
      ],
    },
  },
};
