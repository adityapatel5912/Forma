import { getComboPreset, getSlideThemeForCombo, type ComboShapeLanguage } from "./combos/index.js";
import { resolveAccessibleTextColor, type ContrastAdjustment } from "./contrast.js";
import { compileBentoBlocks } from "./shapes/bento.js";
import { compileDiagramElements, type DiagramEdgeInput, type DiagramNodeInput } from "./shapes/diagrams.js";
import type {
  Archetype,
  DiagramType,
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
  morphKey?: string;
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
  morphKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke?: string;
  strokeWidthPt?: number;
  radiusIn?: number;
  shapePreset?: "rect" | "roundRect" | "chevron" | "trapezoid" | "ellipse";
}

export interface CompiledSvgElement {
  kind: "svg";
  name: string;
  targetGroup: string;
  morphKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  viewBox: number;
  paths: string[];
  color: string;
  strokeWidthPt?: number;
  iconName?: string;
}

export interface CompiledConnectorElement {
  kind: "connector";
  name: string;
  targetGroup: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fromShapeName: string;
  toShapeName: string;
  fromSite: number; // 0=top, 1=left, 2=bottom, 3=right
  toSite: number;
  flipH?: boolean;
  flipV?: boolean;
  route?: "straight" | "elbow";
  stroke: string;
  strokeWidthPt: number;
  arrowEnd?: boolean;
  label?: string;
}

export interface CompiledTableElement {
  kind: "table";
  name: string;
  targetGroup: string;
  slotPath: string;
  morphKey?: string;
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
  morphKey?: string;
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
  dataLink?: string;
  sourceSheet?: string;
  sourceRange?: string;
}

export type CompiledElement =
  | CompiledTextElement
  | CompiledRectElement
  | CompiledSvgElement
  | CompiledConnectorElement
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

function cardBorderColor(theme: ThemeTokens, shape?: ComboShapeLanguage): string {
  if (shape) return shape.borderColor;
  const bg = theme.colors.background.toLowerCase();
  return bg === "#0f172a" || bg === "#0e0e10" || bg === "#111214" ? "#334155" : "#E2E8F0";
}

function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const rgb = [0, 2, 4].map((o) => {
    const s = Number.parseInt(clean.slice(o, o + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function pickContrastOn(bgHex: string, preferred: string): string {
  const bgL = luminance(bgHex);
  const prefL = luminance(preferred);
  const ratio = (Math.max(bgL, prefL) + 0.05) / (Math.min(bgL, prefL) + 0.05);
  if (ratio >= 4.5) return preferred;
  return bgL > 0.35 ? "#0F172A" : "#FFFFFF";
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

function compileTwoColumnSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    left: { title?: string; body?: string; bullets?: string[] };
    right: { title?: string; body?: string; bullets?: string[] };
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);
  const totalW = 11.933;
  const gap = 0.4;
  const ratio = slide.layoutHints?.leftWidthRatio ?? 0.5;
  const leftW = Math.round((totalW - gap) * ratio * 1000) / 1000;
  const rightW = Math.round((totalW - gap - leftW) * 1000) / 1000;
  const padX = slide.layoutHints?.padTight ? 0.18 : 0.3;
  const bodyFontPt = slide.layoutHints?.fontPt ?? theme.typeScalePt.body;
  const lineSp = slide.layoutHints?.lineSpacing ?? 1.25;
  const radius = shape?.cardRadiusIn ?? 0.1;
  const strokeW = shape?.borderWidthPt ?? 0.75;
  const border = cardBorderColor(theme, shape);

  const cols: Array<{ key: "left" | "right"; x: number; w: number; data: typeof s.left }> = [
    { key: "left", x: 0.7, w: leftW, data: s.left },
    { key: "right", x: 0.7 + leftW + gap, w: rightW, data: s.right },
  ];

  for (const col of cols) {
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `${col.key}_bg`),
      targetGroup: col.key,
      x: col.x,
      y: 1.65,
      w: col.w,
      h: 5.2,
      fill: theme.colors.surface,
      stroke: border,
      strokeWidthPt: strokeW,
      radiusIn: radius,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `${col.key}_bar`),
      targetGroup: col.key,
      x: col.x,
      y: 1.65,
      w: col.w,
      h: shape?.accentBarHeightIn ?? 0.06,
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
        x: col.x + padX,
        y: 1.85,
        w: col.w - padX * 2,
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
        x: col.x + padX,
        y: 2.5,
        w: col.w - padX * 2,
        h: 0.015,
        fill: border,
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
      x: col.x + padX,
      y: bodyY,
      w: col.w - padX * 2,
      h: bodyH,
      fontFace: theme.fontFamily,
      fontSizePt: bodyFontPt,
      minFontSizePt: Math.min(bodyFontPt, theme.typeScalePt.bodyMin),
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "top",
      lineSpacingMultiple: lineSp,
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

  const maxValCols = Math.max(0, ...s.rows.map((r) => r.values.length));
  const columnsAlreadyIncludeLabel = s.columns.length > maxValCols && s.columns.length >= 2;
  const headers = columnsAlreadyIncludeLabel ? s.columns : ["Criteria", ...s.columns];
  const valueCount = Math.max(maxValCols, headers.length - 1);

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
    headerColor: pickContrastOn(theme.colors.primary, theme.colors.background),
    rowBg: theme.colors.surface,
    altRowBg: theme.colors.background,
    textColor: theme.colors.textPrimary,
    borderColor: theme.colors.textMuted,
    headers,
    rows: s.rows.map((r) => [r.label, ...r.values.slice(0, valueCount)]),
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
      dataLink?: string;
      sourceSheet?: string;
      sourceRange?: string;
    };
    takeaways: string[];
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme);

  const chartTitle = s.chart.title;
  if (chartTitle) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "chart_title"),
      targetGroup: "chart",
      slotPath: "chart.title",
      x: 0.7,
      y: 1.6,
      w: 7.2,
      h: 0.36,
      fontFace: theme.fontFamily,
      fontSizePt: 13,
      color: theme.colors.textMuted,
      bgColor: theme.colors.background,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: chartTitle }],
    });
  }

  elements.push({
    kind: "chart",
    name: shapeName(slide.id, "chart"),
    targetGroup: "chart",
    slotPath: "chart",
    x: 0.7,
    y: chartTitle ? 2.0 : 1.65,
    w: 7.2,
    h: chartTitle ? 4.85 : 5.2,
    chartType: s.chart.type,
    title: s.chart.title,
    labels: s.chart.labels,
    series: s.chart.series,
    colors: [theme.colors.primary, theme.colors.accent, theme.colors.textPrimary, theme.colors.textMuted],
    textColor: theme.colors.textPrimary,
    bgColor: theme.colors.surface,
    ...(s.chart.dataLink ? { dataLink: s.chart.dataLink } : {}),
    ...(s.chart.sourceSheet ? { sourceSheet: s.chart.sourceSheet } : {}),
    ...(s.chart.sourceRange ? { sourceRange: s.chart.sourceRange } : {}),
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

function compileBentoSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
): CompiledElement[] {
  const s = slide.slots as { heading: string };
  return [...buildHeader(slide.id, s.heading, theme), ...compileBentoBlocks(slide, theme, shape)];
}

function compileDiagramSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
): CompiledElement[] {
  const s = slide.slots as {
    heading: string;
    diagramType?: DiagramType;
    nodes: DiagramNodeInput[];
    edges?: DiagramEdgeInput[];
  };
  const header = buildHeader(slide.id, s.heading, theme);
  const diag = compileDiagramElements({
    slideId: slide.id,
    diagramType: s.diagramType ?? "flow",
    nodes: s.nodes,
    edges: s.edges ?? [],
    bounds: { x: 0.7, y: 1.65, w: 11.933, h: 5.25 },
    theme,
    shape,
  });
  return [...header, ...diag];
}

const ARCHETYPE_COMPILERS: Record<
  Archetype,
  (slide: NativeSlide, theme: ThemeTokens, shape?: ComboShapeLanguage) => CompiledElement[]
> = {
  "title": compileTitleSlide,
  "agenda": compileAgendaSlide,
  "two-column": compileTwoColumnSlide,
  "metric-cards": compileMetricCardsSlide,
  "comparison": compileComparisonSlide,
  "timeline": compileTimelineSlide,
  "chart-takeaway": compileChartTakeawaySlide,
  "quote": compileQuoteSlide,
  "bento": compileBentoSlide,
  "diagram": compileDiagramSlide,
};

export function compileNativeSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  options?: {
    comboId?: string;
    slideIndex?: number;
    contrastLog?: ContrastAdjustment[];
    /** Step below-threshold text colours instead of letting the linter fail. */
    autoHealContrast?: boolean;
  },
): CompiledSlide {
  const effectiveComboId = slide.combo ?? options?.comboId;
  const combo = effectiveComboId ? getComboPreset(effectiveComboId) : undefined;
  // `deck.theme` is the single source of truth. The combo theme is only
  // substituted while the deck theme is still the untouched combo theme; a deck
  // that merged `themeOverrides` (`source: "combo:<id>+custom"`) keeps its own
  // palette instead of being silently overwritten.
  const lockedComboPreserved = Boolean(
    slide.lockedByHuman && slide.combo && !theme.source.endsWith("+custom"),
  );
  const isComboOwnedTheme =
    combo !== undefined &&
    (lockedComboPreserved ||
      theme.source === combo.theme.source ||
      theme.source === combo.altDarkTheme?.source);
  const resolvedTheme = isComboOwnedTheme
    ? getSlideThemeForCombo(combo, options?.slideIndex ?? 0, slide.archetype === "title")
    : theme;

  const compiler = ARCHETYPE_COMPILERS[slide.archetype];
  const elements = compiler(slide, resolvedTheme, combo?.shapeLanguage);

  // Unified contrast policy: every text element (including `metric-cards`
  // deltas and `timeline` badges) goes through the same WCAG guard. Auto-heal
  // is opt-in so `forma lint` still reports genuine violations.
  const contrastLog = options?.contrastLog;
  const healContrast = options?.autoHealContrast === true;
  for (const el of elements) {
    if (el.kind !== "text" || !healContrast) continue;
    const required = el.fontSizePt >= 24 ? 3.0 : 4.5;

    const base = resolveAccessibleTextColor(el.color, el.bgColor, { minRatio: required });
    if (base.adjusted) {
      contrastLog?.push({
        slideId: slide.id,
        slotPath: el.slotPath,
        from: el.color,
        to: base.color,
        ratio: Math.round(base.ratio * 100) / 100,
        required,
      });
      el.color = base.color;
    }

    for (const run of el.runs) {
      if (!run.color) continue;
      const res = resolveAccessibleTextColor(run.color, el.bgColor, { minRatio: required });
      if (res.adjusted) {
        contrastLog?.push({
          slideId: slide.id,
          slotPath: el.slotPath,
          from: run.color,
          to: res.color,
          ratio: Math.round(res.ratio * 100) / 100,
          required,
        });
        run.color = res.color;
      }
    }
  }

  return {
    slideId: slide.id,
    archetype: slide.archetype,
    background: resolvedTheme.colors.background,
    elements,
  };
}
