import { getComboPreset, getSlideThemeForCombo, type ComboShapeLanguage } from "./combos/index.js";
import {
  resolveAccessibleGraphicColor,
  resolveAccessibleTextColor,
  resolveChartSeriesPalette,
  resolveThemeBorderColor,
  type ContrastAdjustment,
} from "./contrast.js";
import { compileBentoBlocks } from "./shapes/bento.js";
import { compileDiagramElements, type DiagramEdgeInput, type DiagramNodeInput } from "./shapes/diagrams.js";
import type {
  Archetype,
  DiagramType,
  NativeSlide,
  StyleVersion,
  ThemeTokens,
} from "./schema.js";

export interface EditorialCompileContext {
  editorial: boolean;
  slideIndex: number;
  totalSlides: number;
  deckTitle: string;
  shape?: ComboShapeLanguage;
}

export const SLIDE_WIDTH_IN = 13.333;
export const SLIDE_HEIGHT_IN = 7.5;

export interface TextRunSpec {
  text: string;
  bullet?: boolean;
  breakLine?: boolean;
  bold?: boolean;
  color?: string;
  fontSizePt?: number;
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
  /** Paragraph space before each bullet in points (emits `<a:spcBef>`). */
  paraSpaceBeforePt?: number;
  /** Internal text-frame margins `[top, right, bottom, left]` in inches. */
  marginIn?: [number, number, number, number];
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
  xEmu?: number;
  yEmu?: number;
  wEmu?: number;
  hEmu?: number;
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
  accentColor?: string;
  rowHeights?: number[];
  headers: string[];
  rows: string[][];
  highlightColIdx?: number;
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
  mutedColor?: string;
  bgColor: string;
  borderColor?: string;
  fontFace?: string;
  dataLink?: string;
  sourceSheet?: string;
  sourceRange?: string;
  editorialChart?: boolean;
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
  notesText?: string;
}

function shapeName(slideId: string, suffix: string): string {
  return `forma_${slideId}_${suffix}`;
}

function cardBorderColor(theme: ThemeTokens, shape?: ComboShapeLanguage, _editorial?: boolean): string {
  return resolveThemeBorderColor(theme.colors, shape?.borderColor);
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

function displayFont(theme: ThemeTokens): string {
  return theme.fontFamilyDisplay ?? theme.fontFamily;
}

function monoFont(theme: ThemeTokens): string {
  return theme.fontFamilyMono ?? theme.fontFamily;
}

function buildHeader(
  slideId: string,
  heading: string,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
  eyebrowText?: string,
  defaultTag = "OVERVIEW",
): CompiledElement[] {
  if (ctx?.editorial) {
    const num = String(ctx.slideIndex + 1).padStart(2, "0");
    const rawEyebrow = eyebrowText?.trim() || `${num}  /  ${defaultTag}`;
    const headingPt = Math.max(36, theme.typeScalePt.heading >= 36 ? theme.typeScalePt.heading : 38);
    return [
      {
        kind: "text",
        name: shapeName(slideId, "eyebrow"),
        targetGroup: "chrome",
        slotPath: "eyebrow",
        x: 0.7,
        y: 0.24,
        w: 11.933,
        h: 0.32,
        fontFace: monoFont(theme),
        fontSizePt: 12,
        minFontSizePt: 11,
        color: "#6E6E73",
        bgColor: theme.colors.background,
        bold: true,
        align: "left",
        valign: "bottom",
        runs: [{ text: rawEyebrow.toUpperCase(), bold: true }],
      },
      {
        kind: "text",
        name: shapeName(slideId, "heading"),
        targetGroup: "heading",
        slotPath: "heading",
        x: 0.7,
        y: 0.54,
        w: 11.933,
        h: 0.9,
        fontFace: displayFont(theme),
        fontSizePt: headingPt,
        minFontSizePt: 36,
        color: theme.colors.textPrimary,
        bgColor: theme.colors.background,
        bold: true,
        align: "left",
        valign: "middle",
        lineSpacingMultiple: 1.05,
        runs: [{ text: heading, bold: true }],
      },
      {
        kind: "rect",
        name: shapeName(slideId, "heading_rule_track"),
        targetGroup: "chrome",
        x: 0.7,
        y: 1.47,
        w: 11.933,
        h: 0.014,
        fill: cardBorderColor(theme, ctx.shape, true),
      },
      {
        kind: "rect",
        name: shapeName(slideId, "heading_rule"),
        targetGroup: "chrome",
        x: 0.7,
        y: 1.455,
        w: 0.85,
        h: 0.045,
        fill: theme.colors.accent,
      },
    ];
  }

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
      fontFace: displayFont(theme),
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

function appendEditorialFooter(
  elements: CompiledElement[],
  slideId: string,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): void {
  if (!ctx?.editorial) return;
  const pageLabel = `${String(ctx.slideIndex + 1).padStart(2, "0")} / ${String(Math.max(1, ctx.totalSlides)).padStart(2, "0")}`;
  elements.push(
    {
      kind: "rect",
      name: shapeName(slideId, "footer_track"),
      targetGroup: "chrome",
      x: 0.7,
      y: 6.98,
      w: 11.933,
      h: 0.01,
      fill: cardBorderColor(theme, ctx.shape, true),
    },
    {
      kind: "text",
      name: shapeName(slideId, "footer_title"),
      targetGroup: "chrome",
      slotPath: "footer.title",
      x: 0.7,
      y: 7.02,
      w: 8.8,
      h: 0.34,
      fontFace: theme.fontFamily,
      fontSizePt: 10,
      minFontSizePt: 9,
      color: "#6E6E73",
      bgColor: theme.colors.background,
      align: "left",
      valign: "middle",
      runs: [{ text: (ctx.deckTitle || "Forma Presentation").toUpperCase() }],
    },
    {
      kind: "text",
      name: shapeName(slideId, "footer_page"),
      targetGroup: "chrome",
      slotPath: "footer.page",
      x: 9.6,
      y: 7.02,
      w: 3.033,
      h: 0.34,
      fontFace: theme.fontFamily,
      fontSizePt: 10,
      minFontSizePt: 9,
      color: "#6E6E73",
      bgColor: theme.colors.background,
      bold: true,
      align: "right",
      valign: "middle",
      runs: [{ text: pageLabel, bold: true }],
    },
  );
}

function compileTitleSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as { eyebrow?: string; title: string; subtitle?: string; footer?: string };
  if (ctx?.editorial) {
    const coverPt = theme.fontFamilyDisplay
      ? Math.max(112, theme.typeScalePt.display)
      : Math.max(88, theme.typeScalePt.display >= 80 ? theme.typeScalePt.display : 88);
    const elements: CompiledElement[] = [
      {
        kind: "rect",
        name: shapeName(slide.id, "cover_top_rule"),
        targetGroup: "chrome",
        x: 0.9,
        y: 0.62,
        w: 11.533,
        h: 0.014,
        fill: cardBorderColor(theme, ctx.shape, true),
      },
      {
        kind: "text",
        name: shapeName(slide.id, "cover_eyebrow"),
        targetGroup: "chrome",
        slotPath: "eyebrow",
        x: 0.9,
        y: 0.72,
        w: 11.533,
        h: 0.34,
        fontFace: monoFont(theme),
        fontSizePt: 12,
        minFontSizePt: 11,
        color: "#6E6E73",
        bgColor: theme.colors.background,
        bold: true,
        align: "left",
        valign: "top",
        runs: [{ text: (s.eyebrow?.trim() || "01 / COVER").toUpperCase(), bold: true }],
      },
      {
        kind: "rect",
        name: shapeName(slide.id, "accent_bar"),
        targetGroup: "chrome",
        x: 0.9,
        y: 1.38,
        w: 0.08,
        h: 3.35,
        fill: theme.colors.accent,
      },
      {
        kind: "text",
        name: shapeName(slide.id, "title"),
        targetGroup: "title",
        slotPath: "title",
        x: 1.18,
        y: 1.15,
        w: 11.253,
        h: 3.92,
        fontFace: displayFont(theme),
        fontSizePt: coverPt,
        minFontSizePt: Math.min(80, coverPt),
        color: theme.colors.textPrimary,
        bgColor: theme.colors.background,
        bold: true,
        align: "left",
        valign: "middle",
        lineSpacingMultiple: 1.05,
        runs: [{ text: s.title, bold: true }],
      },
    ];

    if (s.subtitle) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "subtitle"),
        targetGroup: "subtitle",
        slotPath: "subtitle",
        x: 1.18,
        y: 5.15,
        w: 11.253,
        h: 0.95,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(18, theme.typeScalePt.body),
        minFontSizePt: theme.typeScalePt.bodyMin,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        align: "left",
        valign: "top",
        lineSpacingMultiple: 1.25,
        runs: [{ text: s.subtitle }],
      });
    }

    if (s.footer) {
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, "footer_rule"),
        targetGroup: "chrome",
        x: 0.9,
        y: 6.28,
        w: 11.533,
        h: 0.014,
        fill: cardBorderColor(theme, ctx.shape, true),
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "footer"),
        targetGroup: "footer",
        slotPath: "footer",
        x: 0.9,
        y: 6.42,
        w: 11.533,
        h: 0.45,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(11, theme.typeScalePt.caption),
        minFontSizePt: 10,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        align: "left",
        valign: "middle",
        runs: [{ text: s.footer }],
      });
    }
    return elements;
  }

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
      fontFace: displayFont(theme),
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

function compileAgendaSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    items: Array<{ number?: string; title: string; description?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "AGENDA");
  const count = s.items.length;
  const startY = ctx?.editorial ? 1.54 : 1.65;
  const availH = ctx?.editorial ? 5.2 : 5.25;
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
      stroke: cardBorderColor(theme, ctx?.shape),
      strokeWidthPt: ctx?.editorial ? 0.5 : 0.75,
      radiusIn: 0.08,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `item_bar_${idx + 1}`),
      targetGroup: "items",
      x: 0.7,
      y,
      w: ctx?.editorial ? 0.05 : 0.08,
      h: rowH,
      fill:
        idx % 2 === 0
          ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0)
          : theme.colors.accent,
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
      fontFace: displayFont(theme),
      fontSizePt: theme.typeScalePt.heading,
      color: resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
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

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileTwoColumnSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    left: { title?: string; body?: string; bullets?: string[] };
    right: { title?: string; body?: string; bullets?: string[] };
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "ANALYSIS");
  const totalW = 11.933;
  const gap = 0.4;
  const ratio = slide.layoutHints?.leftWidthRatio ?? 0.5;
  const leftW = Math.round((totalW - gap) * ratio * 1000) / 1000;
  const rightW = Math.round((totalW - gap - leftW) * 1000) / 1000;
  const padX = slide.layoutHints?.padTight ? 0.18 : ctx?.editorial ? 0.34 : 0.3;
  const bodyFontPt = slide.layoutHints?.fontPt ?? theme.typeScalePt.body;
  const lineSp = slide.layoutHints?.lineSpacing ?? (ctx?.editorial ? 1.28 : 1.25);
  const radius = shape?.cardRadiusIn ?? 0.1;
  const strokeW = ctx?.editorial ? 0.5 : (shape?.borderWidthPt ?? 0.75);
  const border = cardBorderColor(theme, shape);
  const cardY = ctx?.editorial ? 1.54 : 1.65;
  const cardH = ctx?.editorial ? 5.2 : 5.2;
  const barH = ctx?.editorial ? 0.028 : (shape?.accentBarHeightIn ?? 0.06);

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
      y: cardY,
      w: col.w,
      h: cardH,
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
      y: cardY,
      w: col.w,
      h: barH,
      fill:
        col.key === "left"
          ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0)
          : theme.colors.accent,
    });

    let bodyY = cardY + 0.25;
    let bodyH = cardH - 0.5;

    if (col.data.title) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `${col.key}_title`),
        targetGroup: col.key,
        slotPath: `${col.key}.title`,
        x: col.x + padX,
        y: cardY + 0.2,
        w: col.w - padX * 2,
        h: 0.62,
        fontFace: displayFont(theme),
        fontSizePt: ctx?.editorial ? 22 : theme.typeScalePt.heading,
        minFontSizePt: 18,
        color: resolveAccessibleTextColor(theme.colors.primary, theme.colors.surface, { minRatio: 4.5 }).color,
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
        y: cardY + 0.85,
        w: col.w - padX * 2,
        h: 0.015,
        fill: border,
      });
      bodyY = cardY + 1.01;
      bodyH = cardH - 1.25;
    }

    const runs: TextRunSpec[] = [];
    if (col.data.bullets && col.data.bullets.length > 0) {
      col.data.bullets.forEach((b, idx) => {
        runs.push({ text: b, bullet: true, breakLine: idx < col.data.bullets!.length - 1 });
      });
    } else if (col.data.body) {
      runs.push({ text: col.data.body });
    }

    const hasBullets = Boolean(col.data.bullets && col.data.bullets.length > 0);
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
      ...(hasBullets ? { paraSpaceBeforePt: 7 } : {}),
      runs,
    });
  }

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileMetricCardsSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    cards: Array<{ label: string; value: string; delta?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "KEY METRICS");
  const count = s.cards.length;
  const totalW = 11.933;
  const gap = ctx?.editorial ? 0.28 : 0.32;
  const cardW = (totalW - gap * (count - 1)) / count;
  const padX = ctx?.editorial ? 0.22 : 0.24;
  const kpiPt = ctx?.editorial
    ? theme.fontFamilyDisplay
      ? Math.max(44, theme.typeScalePt.kpi ?? 44)
      : Math.max(36, theme.typeScalePt.kpi ?? 40)
    : theme.typeScalePt.display;
  const accentTextOnSurface = theme.colors.accentText ?? theme.colors.accent;
  const safePrimaryOnSurface = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0);
  const hasDelta = s.cards.some((c) => Boolean(c.delta && c.delta.trim().length > 0));
  const maxValLines = Math.max(1, ...s.cards.map((c) => Math.ceil(c.value.length / Math.max(6, Math.floor((cardW - padX * 2) * 2.2)))));
  const measuredCardH = Math.min(3.5, Math.max(2.35, 0.78 + maxValLines * (kpiPt / 72) * 1.35 + (hasDelta ? 0.85 : 0.35)));
  const cardH = ctx?.editorial ? measuredCardH : 4.45;
  const cardY = ctx?.editorial ? 1.66 + Math.max(0, (4.85 - cardH) * 0.35) : 1.95;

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
      stroke: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
      strokeWidthPt: ctx?.editorial ? 1.0 : 0.75,
      radiusIn: 0.12,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `card_bar_${idx + 1}`),
      targetGroup: "cards",
      x,
      y: cardY,
      w: cardW,
      h: ctx?.editorial ? 0.06 : 0.06,
      fill: idx % 2 === 0 ? safePrimaryOnSurface : theme.colors.accent,
    });

    elements.push({
      kind: "text",
      name: shapeName(slide.id, `card_label_${idx + 1}`),
      targetGroup: "cards",
      slotPath: `cards[${idx}].label`,
      x: x + padX,
      y: cardY + 0.22,
      w: cardW - padX * 2,
      h: ctx?.editorial ? 0.52 : 0.75,
      fontFace: theme.fontFamily,
      fontSizePt: ctx?.editorial ? 12 : 14,
      minFontSizePt: 10.5,
      color: ctx?.editorial ? "#6E6E73" : theme.colors.textMuted,
      bgColor: theme.colors.surface,
      bold: ctx?.editorial ? true : undefined,
      align: "left",
      valign: "top",
      ...(ctx?.editorial ? { marginIn: [0.14, 0.18, 0.14, 0.18] as [number, number, number, number] } : {}),
      runs: [{ text: ctx?.editorial ? card.label.toUpperCase() : card.label, bold: ctx?.editorial }],
    });

    const valY = ctx?.editorial ? cardY + 0.76 : cardY + 1.28;
    const valH = ctx?.editorial ? Math.max(0.9, cardH - (hasDelta ? 1.48 : 0.98)) : 1.55;
    elements.push({
      kind: "text",
      name: shapeName(slide.id, `card_value_${idx + 1}`),
      targetGroup: "cards",
      slotPath: `cards[${idx}].value`,
      x: x + padX,
      y: valY,
      w: cardW - padX * 2,
      h: valH,
      fontFace: displayFont(theme),
      fontSizePt: kpiPt,
      minFontSizePt: 26,
      color: idx === 0 && ctx?.editorial ? accentTextOnSurface : theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      bold: true,
      align: "left",
      valign: "middle",
      ...(ctx?.editorial ? { marginIn: [0.14, 0.18, 0.14, 0.18] as [number, number, number, number] } : {}),
      runs: [{ text: card.value, bold: true }],
    });

    if (card.delta) {
      const ruleY = ctx?.editorial ? cardY + cardH - 0.68 : cardY + 3.06;
      const deltaY = ctx?.editorial ? cardY + cardH - 0.58 : cardY + 3.22;
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, `card_rule_${idx + 1}`),
        targetGroup: "cards",
        x: x + padX,
        y: ruleY,
        w: cardW - padX * 2,
        h: 0.012,
        fill: cardBorderColor(theme, ctx?.shape),
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `card_delta_${idx + 1}`),
        targetGroup: "cards",
        slotPath: `cards[${idx}].delta`,
        x: x + padX,
        y: deltaY,
        w: cardW - padX * 2,
        h: ctx?.editorial ? 0.44 : 0.72,
        fontFace: theme.fontFamily,
        fontSizePt: 13,
        minFontSizePt: 11,
        color: accentTextOnSurface,
        bgColor: theme.colors.surface,
        bold: true,
        align: "left",
        valign: "middle",
        runs: [{ text: card.delta, bold: true }],
      });
    }
  });

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileComparisonSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
    highlightColumn?: string | number;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "COMPARISON");

  const maxValCols = Math.max(0, ...s.rows.map((r) => r.values.length));
  const columnsAlreadyIncludeLabel = s.columns.length > maxValCols && s.columns.length >= 2;
  const headers = columnsAlreadyIncludeLabel ? s.columns : ["Criteria", ...s.columns];
  const valueCount = Math.max(maxValCols, headers.length - 1);

  let highlightColIdx: number | undefined;
  if (typeof s.highlightColumn === "number" && s.highlightColumn >= 0 && s.highlightColumn < headers.length) {
    highlightColIdx = s.highlightColumn;
  } else if (typeof s.highlightColumn === "string" && s.highlightColumn.trim().length > 0) {
    const target = s.highlightColumn.trim().toLowerCase();
    const idx = headers.findIndex((h) => h.trim().toLowerCase().includes(target));
    if (idx >= 0) highlightColIdx = idx;
  }

  const headerH = 0.56;
  const rowH = Math.max(0.52, Math.min(0.84, (5.16 - headerH) / Math.max(1, s.rows.length)));
  const measuredTableH = ctx?.editorial ? Math.min(5.16, headerH + s.rows.length * rowH) : 5.2;
  const tableY = ctx?.editorial ? 1.62 + Math.max(0, (4.9 - measuredTableH) * 0.22) : 1.65;

  elements.push({
    kind: "table",
    name: shapeName(slide.id, "table"),
    targetGroup: "table",
    slotPath: "rows",
    x: 0.7,
    y: tableY,
    w: 11.933,
    h: measuredTableH,
    fontFace: theme.fontFamily,
    fontSizePt: theme.typeScalePt.bodyMin,
    headerBg: resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
    headerColor: pickContrastOn(
      resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
      theme.colors.background,
    ),
    rowBg: theme.colors.surface,
    altRowBg: theme.colors.background,
    textColor: theme.colors.textPrimary,
    borderColor: ctx?.editorial ? cardBorderColor(theme, ctx.shape, true) : theme.colors.textMuted,
    accentColor: theme.colors.accent,
    ...(ctx?.editorial ? { rowHeights: [headerH, ...s.rows.map(() => rowH)] } : {}),
    headers,
    rows: s.rows.map((r) => [r.label, ...r.values.slice(0, valueCount)]),
    ...(highlightColIdx !== undefined ? { highlightColIdx } : {}),
  });

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileTimelineSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    milestones: Array<{ date: string; title: string; description?: string }>;
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "ROADMAP");
  const count = s.milestones.length;
  const totalW = 11.933;
  const gap = 0.25;
  const colW = (totalW - gap * (count - 1)) / count;
  const dateY = ctx?.editorial ? 1.64 : 1.75;
  const axisY = ctx?.editorial ? 2.42 : 2.55;
  const dotY = ctx?.editorial ? 2.34 : 2.47;
  const cardY = ctx?.editorial ? 2.74 : 2.9;
  const cardH = ctx?.editorial ? 3.96 : 3.8;

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "timeline_axis"),
    targetGroup: "chrome",
    x: 0.7,
    y: axisY,
    w: totalW,
    h: ctx?.editorial ? 0.03 : 0.06,
    fill: resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.background, 3.0),
  });

  s.milestones.forEach((m, idx) => {
    const x = 0.7 + idx * (colW + gap);
    elements.push({
      kind: "text",
      name: shapeName(slide.id, `milestone_date_${idx + 1}`),
      targetGroup: "milestones",
      slotPath: `milestones[${idx}].date`,
      x,
      y: dateY,
      w: colW,
      h: 0.55,
      fontFace: displayFont(theme),
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.accentText ?? theme.colors.accent,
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
      y: dotY,
      w: 0.22,
      h: 0.22,
      fill:
        idx % 2 === 0
          ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.background, 3.0)
          : theme.colors.accent,
      radiusIn: 0.5,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `milestone_card_${idx + 1}`),
      targetGroup: "milestones",
      x,
      y: cardY,
      w: colW,
      h: cardH,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme, ctx?.shape),
      strokeWidthPt: ctx?.editorial ? 0.5 : 0.75,
      radiusIn: 0.1,
    });

    elements.push({
      kind: "rect",
      name: shapeName(slide.id, `milestone_bar_${idx + 1}`),
      targetGroup: "milestones",
      x,
      y: cardY,
      w: colW,
      h: ctx?.editorial ? 0.028 : 0.055,
      fill:
        idx % 2 === 0
          ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0)
          : theme.colors.accent,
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
      y: cardY + 0.22,
      w: colW - 0.4,
      h: cardH - 0.4,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      align: "left",
      valign: "top",
      lineSpacingMultiple: ctx?.editorial ? 1.25 : undefined,
      runs,
    });
  });

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileChartTakeawaySlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    chart: {
      type: "bar" | "line";
      title?: string;
      labels?: string[];
      series?: Array<{ name: string; values: number[] }>;
      dataLink?: string;
      sourceSheet?: string;
      sourceRange?: string;
    };
    takeaways: string[];
  };
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "PERFORMANCE");

  const cardY = ctx?.editorial ? 1.54 : 1.65;
  const cardH = 5.2;
  const chartTitle = s.chart.title;

  if (ctx?.editorial) {
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "chart_card"),
      targetGroup: "chart",
      x: 0.7,
      y: cardY,
      w: 7.2,
      h: cardH,
      fill: theme.colors.surface,
      stroke: cardBorderColor(theme, ctx.shape),
      strokeWidthPt: 0.5,
      radiusIn: 0.1,
    });
  }

  if (chartTitle) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "chart_title"),
      targetGroup: "chart",
      slotPath: "chart.title",
      x: ctx?.editorial ? 0.94 : 0.7,
      y: ctx?.editorial ? cardY + 0.14 : 1.6,
      w: ctx?.editorial ? 6.72 : 7.2,
      h: 0.36,
      fontFace: theme.fontFamily,
      fontSizePt: ctx?.editorial ? 12 : 13,
      color: theme.colors.textMuted,
      bgColor: ctx?.editorial ? theme.colors.surface : theme.colors.background,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: chartTitle, bold: true }],
    });
  }

  elements.push({
    kind: "chart",
    name: shapeName(slide.id, "chart"),
    targetGroup: "chart",
    slotPath: "chart",
    x: ctx?.editorial ? 0.9 : 0.7,
    y: ctx?.editorial ? (chartTitle ? cardY + 0.58 : cardY + 0.2) : chartTitle ? 2.0 : 1.65,
    w: ctx?.editorial ? 6.8 : 7.2,
    h: ctx?.editorial ? (chartTitle ? cardH - 0.76 : cardH - 0.4) : chartTitle ? 4.85 : 5.2,
    chartType: s.chart.type,
    title: s.chart.title,
    labels: s.chart.labels ?? [],
    series: s.chart.series ?? [],
    colors: resolveChartSeriesPalette(theme.colors),
    textColor: theme.colors.textPrimary,
    mutedColor: theme.colors.textMuted,
    bgColor: theme.colors.surface,
    borderColor: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
    fontFace: theme.fontFamily,
    ...(s.chart.dataLink ? { dataLink: s.chart.dataLink } : {}),
    ...(s.chart.sourceSheet ? { sourceSheet: s.chart.sourceSheet } : {}),
    ...(s.chart.sourceRange ? { sourceRange: s.chart.sourceRange } : {}),
    ...(ctx?.editorial ? { editorialChart: true } : {}),
  });

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "takeaways_bg"),
    targetGroup: "takeaways",
    x: 8.2,
    y: cardY,
    w: 4.433,
    h: cardH,
    fill: theme.colors.surface,
    stroke: cardBorderColor(theme, ctx?.shape),
    strokeWidthPt: ctx?.editorial ? 0.5 : 0.75,
    radiusIn: 0.1,
  });

  elements.push({
    kind: "rect",
    name: shapeName(slide.id, "takeaways_bar"),
    targetGroup: "takeaways",
    x: 8.2,
    y: cardY,
    w: 4.433,
    h: ctx?.editorial ? 0.028 : 0.06,
    fill: theme.colors.accent,
  });

  let takeawayY = cardY + 0.25;
  let takeawayH = 4.7;
  if (ctx?.editorial) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "takeaways_label"),
      targetGroup: "takeaways",
      slotPath: "takeaways.label",
      x: 8.48,
      y: cardY + 0.18,
      w: 3.88,
      h: 0.3,
      fontFace: theme.fontFamily,
      fontSizePt: 10.5,
      minFontSizePt: 9.5,
      color: theme.colors.textMuted,
      bgColor: theme.colors.surface,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: "KEY TAKEAWAYS", bold: true }],
    });
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "takeaways_rule"),
      targetGroup: "takeaways",
      x: 8.48,
      y: cardY + 0.54,
      w: 3.88,
      h: 0.012,
      fill: cardBorderColor(theme, ctx.shape),
    });
    takeawayY = cardY + 0.7;
    takeawayH = cardH - 0.92;
  }

  elements.push({
    kind: "text",
    name: shapeName(slide.id, "takeaways"),
    targetGroup: "takeaways",
    slotPath: "takeaways",
    x: ctx?.editorial ? 8.48 : 8.45,
    y: takeawayY,
    w: ctx?.editorial ? 3.88 : 3.933,
    h: takeawayH,
    fontFace: theme.fontFamily,
    fontSizePt: theme.typeScalePt.body,
    minFontSizePt: theme.typeScalePt.bodyMin,
    color: theme.colors.textPrimary,
    bgColor: theme.colors.surface,
    align: "left",
    valign: "top",
    lineSpacingMultiple: ctx?.editorial ? 1.28 : 1.25,
    paraSpaceBeforePt: 7,
    runs: s.takeaways.map((t, idx) => ({
      text: t,
      bullet: true,
      breakLine: idx < s.takeaways.length - 1,
    })),
  });

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileQuoteSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as { quote: string; attribution: string; role?: string };
  const elements: CompiledElement[] = [
    {
      kind: "rect",
      name: shapeName(slide.id, "quote_bar"),
      targetGroup: "chrome",
      x: ctx?.editorial ? 1.1 : 1.2,
      y: ctx?.editorial ? 1.78 : 1.85,
      w: ctx?.editorial ? 0.08 : 0.14,
      h: 3.6,
      fill: theme.colors.accent,
    },
    {
      kind: "text",
      name: shapeName(slide.id, "quote"),
      targetGroup: "quote",
      slotPath: "quote",
      x: ctx?.editorial ? 1.48 : 1.65,
      y: ctx?.editorial ? 1.78 : 1.85,
      w: ctx?.editorial ? 10.6 : 10.4,
      h: 3.1,
      fontFace: displayFont(theme),
      fontSizePt: ctx?.editorial ? theme.typeScalePt.heading + 6 : theme.typeScalePt.heading + 4,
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
      x: ctx?.editorial ? 1.48 : 1.65,
      y: 5.15,
      w: ctx?.editorial ? 10.6 : 10.4,
      h: 0.8,
      fontFace: theme.fontFamily,
      fontSizePt: theme.typeScalePt.body,
      minFontSizePt: theme.typeScalePt.bodyMin,
      color: resolveAccessibleTextColor(theme.colors.primary, theme.colors.background, { minRatio: 4.5 }).color,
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

  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileBentoSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as { eyebrow?: string; heading: string };
  const elements = [
    ...buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "DASHBOARD"),
    ...compileBentoBlocks(slide, theme, shape, { editorial: ctx?.editorial }),
  ];
  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

function compileDiagramSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading: string;
    diagramType?: DiagramType;
    nodes: DiagramNodeInput[];
    edges?: DiagramEdgeInput[];
  };
  const header = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "ARCHITECTURE");
  const diag = compileDiagramElements({
    slideId: slide.id,
    diagramType: s.diagramType ?? "flow",
    nodes: s.nodes,
    edges: s.edges ?? [],
    bounds: ctx?.editorial ? { x: 0.7, y: 1.54, w: 11.933, h: 5.2 } : { x: 0.7, y: 1.65, w: 11.933, h: 5.25 },
    theme,
    shape,
  });
  const elements = [...header, ...diag];
  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

const ARCHETYPE_COMPILERS: Record<
  Archetype,
  (
    slide: NativeSlide,
    theme: ThemeTokens,
    shape?: ComboShapeLanguage,
    ctx?: EditorialCompileContext,
  ) => CompiledElement[]
> = {
  "title": (slide, theme, _shape, ctx) => compileTitleSlide(slide, theme, ctx),
  "agenda": (slide, theme, _shape, ctx) => compileAgendaSlide(slide, theme, ctx),
  "two-column": compileTwoColumnSlide,
  "metric-cards": (slide, theme, _shape, ctx) => compileMetricCardsSlide(slide, theme, ctx),
  "comparison": (slide, theme, _shape, ctx) => compileComparisonSlide(slide, theme, ctx),
  "timeline": (slide, theme, _shape, ctx) => compileTimelineSlide(slide, theme, ctx),
  "chart-takeaway": (slide, theme, _shape, ctx) => compileChartTakeawaySlide(slide, theme, ctx),
  "quote": (slide, theme, _shape, ctx) => compileQuoteSlide(slide, theme, ctx),
  "bento": compileBentoSlide,
  "diagram": compileDiagramSlide,
};

export function compileNativeSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  options?: {
    comboId?: string;
    slideIndex?: number;
    totalSlides?: number;
    deckTitle?: string;
    styleVersion?: StyleVersion;
    contrastLog?: ContrastAdjustment[];
    /** Step below-threshold text colours instead of letting the linter fail. */
    autoHealContrast?: boolean;
  },
): CompiledSlide {
  const effectiveComboId = slide.combo ?? options?.comboId;
  const combo = effectiveComboId ? getComboPreset(effectiveComboId) : undefined;
  // Locked slides keep their snapshotted resolved theme (including any
  // `themeOverrides`) so combo changes on later turns leave them byte-identical.
  const lockedComboPreserved = Boolean(
    slide.lockedByHuman && slide.combo && !theme.source.endsWith("+custom"),
  );
  const isComboOwnedTheme =
    combo !== undefined &&
    (lockedComboPreserved ||
      theme.source === combo.theme.source ||
      theme.source === combo.altDarkTheme?.source);
  const resolvedTheme =
    slide.lockedByHuman && slide.lockedTheme
      ? slide.lockedTheme
      : isComboOwnedTheme
        ? getSlideThemeForCombo(combo, options?.slideIndex ?? 0, slide.archetype === "title")
        : theme;
  const resolvedStyleVersion =
    slide.lockedByHuman && slide.lockedStyleVersion
      ? slide.lockedStyleVersion
      : options?.styleVersion;

  const ctx: EditorialCompileContext = {
    editorial: resolvedStyleVersion === "editorial",
    slideIndex: options?.slideIndex ?? 0,
    totalSlides: options?.totalSlides ?? 1,
    deckTitle: options?.deckTitle ?? "",
    shape: combo?.shapeLanguage,
  };

  const compiler = ARCHETYPE_COMPILERS[slide.archetype];
  const elements = compiler(slide, resolvedTheme, combo?.shapeLanguage, ctx);

  // Unified contrast policy: every text element (including `metric-cards`
  // deltas and `timeline` badges) goes through the same WCAG guard. Auto-heal
  // is opt-in so `forma lint` still reports genuine violations.
  const contrastLog = options?.contrastLog;
  const healContrast = options?.autoHealContrast === true;
  for (const el of elements) {
    if (el.kind !== "text" || !healContrast) continue;
    const required = ctx.editorial ? 4.5 : el.fontSizePt >= 24 ? 3.0 : 4.5;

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
    notesText: buildSpeakerNotes(slide),
  };
}

function buildSpeakerNotes(slide: NativeSlide): string {
  const slots = slide.slots as Record<string, unknown>;
  if (typeof slots.notes === "string" && slots.notes.trim().length > 0) {
    return slots.notes.trim();
  }
  const lines: string[] = [];
  const head = slots.title ?? slots.heading ?? slots.quote;
  if (typeof head === "string" && head.trim()) lines.push(head.trim());
  if (typeof slots.subtitle === "string" && slots.subtitle.trim()) lines.push(slots.subtitle.trim());
  if (Array.isArray(slots.cards)) {
    for (const c of slots.cards as Array<{ label?: string; value?: string }>) {
      if (c.label || c.value) lines.push(`- ${c.label ?? ""}: ${c.value ?? ""}`.trim());
    }
  }
  if (Array.isArray(slots.blocks)) {
    for (const b of slots.blocks as Array<{ label?: string; value?: string; title?: string; body?: string }>) {
      if (b.label && b.value) lines.push(`- ${b.label}: ${b.value}`);
      else if (b.title && b.body) lines.push(`- ${b.title}: ${b.body}`);
    }
  }
  if (Array.isArray(slots.nodes)) {
    lines.push(`Flow: ${(slots.nodes as Array<{ label?: string }>).map((n) => n.label).filter(Boolean).join(" -> ")}`);
  }
  if (Array.isArray(slots.takeaways)) {
    for (const t of slots.takeaways as string[]) lines.push(`- ${t}`);
  }
  if (Array.isArray(slots.rows)) {
    for (const r of slots.rows as Array<{ label?: string; values?: string[] }>) {
      if (r.label) lines.push(`- ${r.label}: ${(r.values ?? []).join(" | ")}`);
    }
  }
  const left = slots.left as { title?: string; body?: string; bullets?: string[] } | undefined;
  const right = slots.right as { title?: string; body?: string; bullets?: string[] } | undefined;
  if (left?.title || left?.body) lines.push(`${left.title ?? "Left"}: ${left.body ?? ""}`.trim());
  if (right?.title || right?.bullets) lines.push(`${right.title ?? "Right"}: ${(right.bullets ?? []).join("; ")}`.trim());
  return lines.join("\n") || `Slide ${slide.id}`;
}
