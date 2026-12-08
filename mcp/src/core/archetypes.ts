import type {
  Archetype,
  NativeSlide,
  ThemeTokens,
} from "./schema.js";

export const SLIDE_WIDTH_IN = 13.333;
export const SLIDE_HEIGHT_IN = 7.5;

export interface TextRunSpec {
  text: string;
  bullet?: boolean;
  breakLine?: boolean;
  bold?: boolean;
  color?: string;
}

export interface CompiledTextElement {
  kind: "text";
  name: string;
  targetGroup: string;
  slotPath: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontFace: string;
  fontSizePt: number;
  minFontSizePt?: number;
  color: string;
  bgColor: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  lineSpacingMultiple?: number;
  runs: TextRunSpec[];
}

export interface CompiledRectElement {
  kind: "rect";
  name: string;
  targetGroup: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke?: string;
  strokeWidthPt?: number;
  radiusIn?: number;
}

export interface CompiledTableElement {
  kind: "table";
  name: string;
  targetGroup: string;
  slotPath: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontFace: string;
  fontSizePt: number;
  headerBg: string;
  headerColor: string;
  rowBg: string;
  altRowBg: string;
  textColor: string;
  borderColor: string;
  headers: string[];
  rows: string[][];
}

export interface CompiledChartElement {
  kind: "chart";
  name: string;
  targetGroup: string;
  slotPath: string;
  x: number;
  y: number;
  w: number;
  h: number;
  chartType: "bar" | "line";
  title?: string;
  labels: string[];
  series: Array<{ name: string; values: number[] }>;
  colors: string[];
  textColor: string;
  bgColor: string;
}

export type CompiledElement =
  | CompiledTextElement
  | CompiledRectElement
  | CompiledTableElement
  | CompiledChartElement;

export interface CompiledSlide {
  slideId: string;
  archetype: Archetype;
  background: string;
  elements: CompiledElement[];
}

function shapeName(slideId: string, suffix: string): string {
  return `forma_${slideId}_${suffix}`;
}

function cardBorderColor(theme: ThemeTokens): string {
  const bg = theme.colors.background.toLowerCase();
  return bg === "#0f172a" || bg === "#0e0e10" ? "#334155" : "#E2E8F0";
}

function buildHeader(
  slideId: string,
  heading: string,
  theme: ThemeTokens,
): CompiledElement[] {
  return [
    {
      kind: "text",
      name: shapeName(slideId, "heading"),
      targetGroup: "heading",
      slotPath: "heading",
      x: 0.7,
      y: 0.45,
      w: 11.933,
      h: 0.72,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.heading,
      minFontSizePt: Math.max(18, theme.typeScalePt.heading - 4),
      color: theme.colors.textPrimary,
      bgColor: theme.colors.background,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: heading, bold: true }],
    },
    {
      kind: "rect",
      name: shapeName(slideId, "heading_rule"),
      targetGroup: "chrome",
      x: 0.7,
      y: 1.24,
      w: 0.85,
      h: 0.045,
      fill: theme.colors.accent,
    },
  ];
}

function compileTitleSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as { title: string; subtitle?: string; footer?: string };
  const elements: CompiledElement[] = [
    {
      kind: "rect",
      name: shapeName(slide.id, "cover_kicker_rule"),
      targetGroup: "chrome",
      x: 1.25,
      y: 1.15,
      w: 0.9,
      h: 0.05,
      fill: theme.colors.accent,
    },
    {
      kind: "rect",
      name: shapeName(slide.id, "accent_bar"),
      targetGroup: "chrome",
      x: 0.9,
      y: 2.0,
      w: 0.12,
      h: 2.5,
      fill: theme.colors.primary,
    },
    {
      kind: "text",
      name: shapeName(slide.id, "title"),
      targetGroup: "title",
      slotPath: "title",
      x: 1.25,
      y: 1.95,
      w: 11.1,
      h: 1.75,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.display,
      minFontSizePt: 26,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.background,
      bold: true,
      align: "left",
      valign: "bottom",
      runs: [{ text: s.title, bold: true }],
    },
  ];

  if (s.subtitle) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "subtitle"),
      targetGroup: "subtitle",
      slotPath: "subtitle",
      x: 1.25,
      y: 3.85,
      w: 10.6,
      h: 1.0,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.textMuted,
      bgColor: theme.colors.background,
      align: "left",
      valign: "top",
      runs: [{ text: s.subtitle }],
    });
  }

  if (s.footer) {
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "footer_rule"),
      targetGroup: "chrome",
      x: 1.25,
      y: 6.28,
      w: 10.6,
      h: 0.015,
      fill: cardBorderColor(theme),
    });
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "footer"),
      targetGroup: "footer",
      slotPath: "footer",
      x: 1.25,
      y: 6.45,
      w: 10.6,
      h: 0.45,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.caption,
      color: theme.colors.textMuted,
      bgColor: theme.colors.background,
      align: "left",
      valign: "middle",
      runs: [{ text: s.footer }],
    });
  }

  return elements;
}

function compileAgendaSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    items: Array<{ number?: string; title: string; description?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);
  const count = s.items.length;
  const startY = 1.65;
  const availH = 5.25;
  const gap = 0.18;
  const rowH = (availH - gap * (count - 1)) / count;

  s.items.forEach((item, idx) => {
    const y = startY + idx * (rowH + gap);
    const numLabel = item.number ?? String(idx + 1).padStart(2, "0");

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `item_card_${idx + 1}`),
      targetGroup: "items",
      x: 0.7,
      y,
      w: 11.933,
      h: rowH,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme),
      strokeWidthPt: 0.75,
      radiusIn: 0.08,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `item_bar_${idx + 1}`),
      targetGroup: "items",
      x: 0.7,
      y,
      w: 0.08,
      h: rowH,
      fill: idx % 2 === 0 ? theme.colors.primary : theme.colors.accent,
    });

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `item_num_${idx + 1}`),
      targetGroup: "items",
      slotPath: `items[${idx}].number`,
      x: 0.9,
      y,
      w: 0.85,
      h: rowH,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.heading,
      color: theme.colors.primary,
      bgColor: theme.colors.surface,
      bold: true,
      align: "center",
      valign: "middle",
      runs: [{ text: numLabel, bold: true }],
    });

    const runs: TextRunSpec[] = [
      { text: item.title, bold: true, breakLine: Boolean(item.description), color: theme.colors.textPrimary },
    ];
    if (item.description) {
      runs.push({ text: item.description, bold: false, color: theme.colors.textMuted });
    }

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `item_text_${idx + 1}`),
      targetGroup: "items",
      slotPath: `items[${idx}].title`,
      x: 1.85,
      y: y + 0.08,
      w: 10.55,
      h: Math.max(0.4, rowH - 0.16),
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "middle",
      runs,
    });
  });

  return elements;
}

function compileTwoColumnSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    left: { title?: string; body?: string; bullets?: string[] };
    right: { title?: string; body?: string; bullets?: string[] };
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);

  const cols: Array<{ key: "left" | "right"; x: number; data: typeof s.left }> = [
    { key: "left", x: 0.7, data: s.left },
    { key: "right", x: 6.866, data: s.right },
  ];

  for (const col of cols) {
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `${col.key}_bg`),
      targetGroup: col.key,
      x: col.x,
      y: 1.65,
      w: 5.766,
      h: 5.2,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme),
      strokeWidthPt: 0.75,
      radiusIn: 0.1,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `${col.key}_bar`),
      targetGroup: col.key,
      x: col.x,
      y: 1.65,
      w: 5.766,
      h: 0.06,
      fill: col.key === "left" ? theme.colors.primary : theme.colors.accent,
    });

    let bodyY = 1.9;
    let bodyH = 4.7;

    if (col.data.title) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `${col.key}_title`),
        targetGroup: col.key,
        slotPath: `${col.key}.title`,
        x: col.x + 0.3,
        y: 1.85,
        w: 5.166,
        h: 0.62,
        fontFace: theme.fontFamily,
        fontSizePt: theme.typeScalePt.heading,
        minFontSizePt: 18,
        color: theme.colors.primary,
        bgColor: theme.colors.surface,
        bold: true,
        align: "left",
        valign: "top",
        runs: [{ text: col.data.title, bold: true }],
      });
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, `${col.key}_rule`),
        targetGroup: col.key,
        x: col.x + 0.3,
        y: 2.5,
        w: 5.166,
        h: 0.015,
        fill: cardBorderColor(theme),
      });
      bodyY = 2.66;
      bodyH = 3.95;
    }

    const runs: TextRunSpec[] = [];
    if (col.data.bullets && col.data.bullets.length > 0) {
      col.data.bullets.forEach((b, idx) => {
        runs.push({ text: b, bullet: true, breakLine: idx < col.data.bullets!.length - 1 });
      });
    } else if (col.data.body) {
      runs.push({ text: col.data.body });
    }

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `${col.key}_body`),
      targetGroup: col.key,
      slotPath: `${col.key}.body`,
      x: col.x + 0.3,
      y: bodyY,
      w: 5.166,
      h: bodyH,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "top",
      lineSpacingMultiple: 1.25,
      runs,
    });
  }

  return elements;
}

function compileMetricCardsSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    cards: Array<{ label: string; value: string; delta?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);
  const count = s.cards.length;
  const totalW = 11.933;
  const gap = 0.32;
  const cardW = (totalW - gap * (count - 1)) / count;
  const cardY = 1.95;
  const cardH = 4.45;

  s.cards.forEach((card, idx) => {
    const x = 0.7 + idx * (cardW + gap);
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `card_${idx + 1}`),
      targetGroup: "cards",
      x,
      y: cardY,
      w: cardW,
      h: cardH,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme),
      strokeWidthPt: 0.75,
      radiusIn: 0.12,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `card_bar_${idx + 1}`),
      targetGroup: "cards",
      x,
      y: cardY,
      w: cardW,
      h: 0.06,
      fill: idx % 2 === 0 ? theme.colors.primary : theme.colors.accent,
    });

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `card_label_${idx + 1}`),
      targetGroup: "cards",
      slotPath: `cards[${idx}].label`,
      x: x + 0.24,
      y: cardY + 0.34,
      w: cardW - 0.48,
      h: 0.85,
      fontFace: theme.fontFamily,
      fontSizePt: 14,
      minFontSizePt: 11,
      color: theme.colors.textMuted,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "top",
      runs: [{ text: card.label }],
    });

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `card_value_${idx + 1}`),
      targetGroup: "cards",
      slotPath: `cards[${idx}].value`,
      x: x + 0.24,
      y: cardY + 1.28,
      w: cardW - 0.48,
      h: 1.55,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.display,
      minFontSizePt: 26,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: card.value, bold: true }],
    });

    if (card.delta) {
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, `card_rule_${idx + 1}`),
        targetGroup: "cards",
        x: x + 0.24,
        y: cardY + 3.06,
        w: cardW - 0.48,
        h: 0.012,
        fill: cardBorderColor(theme),
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `card_delta_${idx + 1}`),
        targetGroup: "cards",
        slotPath: `cards[${idx}].delta`,
        x: x + 0.24,
        y: cardY + 3.22,
        w: cardW - 0.48,
        h: 0.72,
        fontFace: theme.fontFamily,
        fontSizePt: 13,
        minFontSizePt: 11,
        color: theme.colors.accent,
        bgColor: theme.colors.surface,
        bold: true,
        align: "left",
        valign: "bottom",
        runs: [{ text: card.delta, bold: true }],
      });
    }
  });

  return elements;
}

function compileComparisonSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);

  elements.push({
    kind: "table",
    name: shapeName(slide.id, "table"),
    targetGroup: "table",
    slotPath: "rows",
    x: 0.7,
    y: 1.65,
    w: 11.933,
    h: 5.2,
    fontFace: theme.fontFamily,
    fontSizePt: theme.typeScalePt.bodyMin,
    headerBg: theme.colors.primary,
    headerColor: theme.colors.background,
    rowBg: theme.colors.surface,
    altRowBg: theme.colors.background,
    textColor: theme.colors.textPrimary,
    borderColor: theme.colors.textMuted,
    headers: ["Criteria", ...s.columns],
    rows: s.rows.map((r) => [r.label, ...r.values.slice(0, s.columns.length)]),
  });

  return elements;
}

function compileTimelineSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    milestones: Array<{ date: string; title: string; description?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);
  const count = s.milestones.length;
  const totalW = 11.933;
  const gap = 0.25;
  const colW = (totalW - gap * (count - 1)) / count;

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "timeline_axis"),
    targetGroup: "chrome",
    x: 0.7,
    y: 2.55,
    w: totalW,
    h: 0.06,
    fill: theme.colors.primary,
  });

  s.milestones.forEach((m, idx) => {
    const x = 0.7 + idx * (colW + gap);
    elements.push({
      kind: "text",
      name: shapeName(slide.id, `milestone_date_${idx + 1}`),
      targetGroup: "milestones",
      slotPath: `milestones[${idx}].date`,
      x,
      y: 1.75,
      w: colW,
      h: 0.55,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.accent,
      bgColor: theme.colors.background,
      bold: true,
      align: "left",
      valign: "bottom",
      runs: [{ text: m.date, bold: true }],
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `milestone_dot_${idx + 1}`),
      targetGroup: "milestones",
      x,
      y: 2.47,
      w: 0.22,
      h: 0.22,
      fill: idx % 2 === 0 ? theme.colors.primary : theme.colors.accent,
      radiusIn: 0.5,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `milestone_card_${idx + 1}`),
      targetGroup: "milestones",
      x,
      y: 2.9,
      w: colW,
      h: 3.8,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme),
      strokeWidthPt: 0.75,
      radiusIn: 0.1,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `milestone_bar_${idx + 1}`),
      targetGroup: "milestones",
      x,
      y: 2.9,
      w: colW,
      h: 0.055,
      fill: idx % 2 === 0 ? theme.colors.primary : theme.colors.accent,
    });

    const runs: TextRunSpec[] = [
      { text: m.title, bold: true, breakLine: Boolean(m.description), color: theme.colors.textPrimary },
    ];
    if (m.description) {
      runs.push({ text: m.description, bold: false, color: theme.colors.textMuted });
    }

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `milestone_body_${idx + 1}`),
      targetGroup: "milestones",
      slotPath: `milestones[${idx}].title`,
      x: x + 0.2,
      y: 3.1,
      w: colW - 0.4,
      h: 3.4,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "top",
      runs,
    });
  });

  return elements;
}

function compileChartTakeawaySlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    chart: {
      type: "bar" | "line";
      title?: string;
      labels: string[];
      series: Array<{ name: string; values: number[] }>;
    };
    takeaways: string[];
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);

  elements.push({
    kind: "chart",
    name: shapeName(slide.id, "chart"),
    targetGroup: "chart",
    slotPath: "chart",
    x: 0.7,
    y: 1.65,
    w: 7.2,
    h: 5.2,
    chartType: s.chart.type,
    title: s.chart.title,
    labels: s.chart.labels,
    series: s.chart.series,
    colors: [theme.colors.primary, theme.colors.accent, theme.colors.textPrimary, theme.colors.textMuted],
    textColor: theme.colors.textPrimary,
    bgColor: theme.colors.surface,
  });

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "takeaways_bg"),
    targetGroup: "takeaways",
    x: 8.2,
    y: 1.65,
    w: 4.433,
    h: 5.2,
    fill: theme.colors.surface,
    stroke: cardBorderColor(theme),
    strokeWidthPt: 0.75,
    radiusIn: 0.1,
  });

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "takeaways_bar"),
    targetGroup: "takeaways",
    x: 8.2,
    y: 1.65,
    w: 4.433,
    h: 0.06,
    fill: theme.colors.accent,
  });

  elements.push({
    kind: "text",
    name: shapeName(slide.id, "takeaways"),
    targetGroup: "takeaways",
    slotPath: "takeaways",
    x: 8.45,
    y: 1.9,
    w: 3.933,
    h: 4.7,
    fontFace: theme.fontFamily,
    fontSizePt: theme.typeScalePt.body,
    minFontSizePt: theme.typeScalePt.bodyMin,
    color: theme.colors.textPrimary,
    bgColor: theme.colors.surface,
    align: "left",
    valign: "top",
    lineSpacingMultiple: 1.25,
    runs: s.takeaways.map((t, idx) => ({
      text: t,
      bullet: true,
      breakLine: idx < s.takeaways.length - 1,
    })),
  });

  return elements;
}

function compileQuoteSlide(slide: NativeSlide, theme: ThemeTokens): CompiledElement[] {
  const s = slide.slots as { quote: string; attribution: string; role?: string };
  const elements: CompiledElement[] = [
    {
      kind: "rect",
      name: shapeName(slide.id, "quote_bar"),
      targetGroup: "chrome",
      x: 1.2,
      y: 1.85,
      w: 0.14,
      h: 3.6,
      fill: theme.colors.accent,
    },
    {
      kind: "text",
      name: shapeName(slide.id, "quote"),
      targetGroup: "quote",
      slotPath: "quote",
      x: 1.65,
      y: 1.85,
      w: 10.4,
      h: 3.1,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.heading + 4,
      minFontSizePt: 20,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.background,
      italic: true,
      align: "left",
      valign: "middle",
      runs: [{ text: `“${s.quote}”` }],
    },
    {
      kind: "text",
      name: shapeName(slide.id, "attribution"),
      targetGroup: "attribution",
      slotPath: "attribution",
      x: 1.65,
      y: 5.15,
      w: 10.4,
      h: 0.8,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.primary,
      bgColor: theme.colors.background,
      bold: true,
      align: "left",
      valign: "top",
      runs: [
        {
          text: s.role ? `— ${s.attribution}, ${s.role}` : `— ${s.attribution}`,
          bold: true,
        },
      ],
    },
  ];

  return elements;
}

const ARCHETYPE_COMPILERS: Record<
  Archetype,
  (slide: NativeSlide, theme: ThemeTokens) => CompiledElement[]
> = {
  "title": compileTitleSlide,
  "agenda": compileAgendaSlide,
  "two-column": compileTwoColumnSlide,
  "metric-cards": compileMetricCardsSlide,
  "comparison": compileComparisonSlide,
  "timeline": compileTimelineSlide,
  "chart-takeaway": compileChartTakeawaySlide,
  "quote": compileQuoteSlide,
};

export function compileNativeSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
): CompiledSlide {
  const compiler = ARCHETYPE_COMPILERS[slide.archetype];
  return {
    slideId: slide.id,
    archetype: slide.archetype,
    background: theme.colors.background,
    elements: compiler(slide, theme),
  };
}
