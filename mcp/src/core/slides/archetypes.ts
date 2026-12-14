import { getComboPreset, getSlideThemeForCombo, type ComboShapeLanguage } from "./combos/index.js";
import {
  contrastRatio,
  isDarkHex,
  mixHexColors,
  resolveAccessibleGraphicColor,
  resolveAccessibleTextColor,
  resolveChartSeriesPalette,
  resolveThemeBorderColor,
  type ContrastAdjustment,
} from "./contrast.js";
import { compileBentoBlocks, snapTo8PtGrid } from "./shapes/bento.js";
import { compileDiagramElements, type DiagramEdgeInput, type DiagramNodeInput } from "./shapes/diagrams.js";
import { resolveLucideIcon } from "./shapes/lucide.js";
import { buildVectorBlockElements } from "./shapes/svg.js";
import type {
  Archetype,
  CardStyle,
  DiagramGroupSpec,
  DiagramType,
  NativeSlide,
  StyleVersion,
  ThemeTokens,
  VectorLayerSpec,
} from "./schema.js";

export interface EditorialCompileContext {
  editorial: boolean;
  slideIndex: number;
  totalSlides: number;
  deckTitle: string;
  shape?: ComboShapeLanguage;
  subheadline?: string;
  sourceFootnote?: string;
  cardStyle?: CardStyle;
  contentTopY?: number;
  contentBottomY?: number;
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
  shapePreset?: "rect" | "roundRect" | "chevron" | "trapezoid" | "ellipse" | "line";
  gradient?: { start: string; end: string; angleDeg?: number };
  shadow?: "subtle" | "card";
}

export interface CompiledSvgLayer {
  kind: "path" | "rect" | "circle" | "line" | "polygon" | "polyline" | "text";
  d?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rx?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: string | number[];
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidthPt?: number;
  strokeDash?: "solid" | "dashed" | "dotted";
  text?: string;
  fontSizePt?: number;
  bold?: boolean;
  align?: "left" | "center" | "right";
  color?: string;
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
  viewBoxW?: number;
  viewBoxH?: number;
  paths: string[];
  layers?: CompiledSvgLayer[];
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
  rot90?: boolean;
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

export interface CompiledImageElement {
  kind: "image";
  name: string;
  targetGroup: string;
  morphKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  imagePath: string;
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
  spotlightSeries?: string | number;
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
  | CompiledChartElement
  | CompiledImageElement;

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

function mutedChromeColor(theme: ThemeTokens, bgHex: string): string {
  return isDarkHex(bgHex) ? theme.colors.textMuted : "#6E6E73";
}

function appendCardContainer(
  elements: CompiledElement[],
  opts: {
    slideId: string;
    cardName: string;
    barName: string;
    targetGroup: string;
    morphKey?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    theme: ThemeTokens;
    border: string;
    strokeW: number;
    radiusIn: number;
    barColor: string;
    barSide?: "top" | "left";
    barSizeIn: number;
    cardStyle?: CardStyle;
    shadow?: "subtle" | "card";
  },
): string {
  const mode = opts.cardStyle ?? "cards";
  if (mode === "hairline") {
    elements.push({
      kind: "rect",
      name: opts.barName,
      targetGroup: opts.targetGroup,
      x: opts.x,
      y: opts.y,
      w: opts.w,
      h: 0,
      fill: opts.barColor,
      stroke: opts.barColor,
      strokeWidthPt: 1.25,
      shapePreset: "line",
    });
    elements.push({
      kind: "rect",
      name: opts.cardName,
      targetGroup: opts.targetGroup,
      morphKey: opts.morphKey,
      x: opts.x,
      y: opts.y + opts.h,
      w: opts.w,
      h: 0,
      fill: opts.border,
      stroke: opts.border,
      strokeWidthPt: 0.75,
      shapePreset: "line",
    });
    return opts.theme.colors.background;
  }
  if (mode === "borderless") {
    elements.push({
      kind: "rect",
      name: opts.barName,
      targetGroup: opts.targetGroup,
      x: opts.x,
      y: opts.y,
      w: opts.barSide === "left" ? opts.barSizeIn : Math.min(opts.w, 0.75),
      h: opts.barSide === "left" ? opts.h : opts.barSizeIn,
      fill: opts.barColor,
    });
    return opts.theme.colors.background;
  }
  elements.push({
    kind: "rect",
    name: opts.cardName,
    targetGroup: opts.targetGroup,
    morphKey: opts.morphKey,
    x: opts.x,
    y: opts.y,
    w: opts.w,
    h: opts.h,
    fill: opts.theme.colors.surface,
    stroke: opts.border,
    strokeWidthPt: opts.strokeW,
    radiusIn: opts.radiusIn,
    ...(opts.shadow ? { shadow: opts.shadow } : {}),
  });
  elements.push({
    kind: "rect",
    name: opts.barName,
    targetGroup: opts.targetGroup,
    x: opts.x,
    y: opts.y,
    w: opts.barSide === "left" ? opts.barSizeIn : opts.w,
    h: opts.barSide === "left" ? opts.h : opts.barSizeIn,
    fill: opts.barColor,
  });
  return opts.theme.colors.surface;
}

function buildHeader(
  slideId: string,
  heading: string,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
  eyebrowText?: string,
  defaultTag = "OVERVIEW",
): CompiledElement[] {
  const sub = ctx?.subheadline?.trim();
  const chromeMuted = mutedChromeColor(theme, theme.colors.background);
  if (ctx?.editorial) {
    const num = String(ctx.slideIndex + 1).padStart(2, "0");
    const rawEyebrow = eyebrowText?.trim() || `${num}  /  ${defaultTag}`;
    const headingPt = Math.max(36, theme.typeScalePt.heading >= 36 ? theme.typeScalePt.heading : 38);
    if (sub) {
      return [
        {
          kind: "text",
          name: shapeName(slideId, "eyebrow"),
          targetGroup: "chrome",
          slotPath: "eyebrow",
          x: 0.7,
          y: 0.14,
          w: 11.933,
          h: 0.25,
          fontFace: monoFont(theme),
          fontSizePt: 12,
          minFontSizePt: 11,
          color: chromeMuted,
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
          y: 0.4,
          w: 11.933,
          h: 0.79,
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
          kind: "text",
          name: shapeName(slideId, "subheadline"),
          targetGroup: "chrome",
          slotPath: "subheadline",
          x: 0.7,
          y: 1.2,
          w: 11.933,
          h: 0.38,
          fontFace: theme.fontFamily,
          fontSizePt: 13.5,
          minFontSizePt: 11,
          color: theme.colors.textMuted,
          bgColor: theme.colors.background,
          align: "left",
          valign: "middle",
          lineSpacingMultiple: 1.05,
          runs: [{ text: sub }],
        },
        {
          kind: "rect",
          name: shapeName(slideId, "heading_rule_track"),
          targetGroup: "chrome",
          x: 0.7,
          y: 1.59,
          w: 11.933,
          h: 0.014,
          fill: cardBorderColor(theme, ctx.shape, true),
        },
        {
          kind: "rect",
          name: shapeName(slideId, "heading_rule"),
          targetGroup: "chrome",
          x: 0.7,
          y: 1.575,
          w: 0.85,
          h: 0.045,
          fill: theme.colors.accent,
        },
      ];
    }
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
        color: chromeMuted,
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

  const classicEls: CompiledElement[] = [
    {
      kind: "text",
      name: shapeName(slideId, "heading"),
      targetGroup: "heading",
      slotPath: "heading",
      x: 0.7,
      y: 0.45,
      w: 11.933,
      h: sub ? 0.58 : 0.72,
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
    ...(sub
      ? [
          {
            kind: "text" as const,
            name: shapeName(slideId, "subheadline"),
            targetGroup: "chrome",
            slotPath: "subheadline",
            x: 0.7,
            y: 1.03,
            w: 11.933,
            h: 0.3,
            fontFace: theme.fontFamily,
            fontSizePt: 13,
            minFontSizePt: 11,
            color: theme.colors.textMuted,
            bgColor: theme.colors.background,
            align: "left" as const,
            valign: "middle" as const,
            runs: [{ text: sub }],
          },
        ]
      : []),
    {
      kind: "rect",
      name: shapeName(slideId, "heading_rule"),
      targetGroup: "chrome",
      x: 0.7,
      y: sub ? 1.38 : 1.24,
      w: 0.85,
      h: 0.045,
      fill: theme.colors.accent,
    },
  ];
  return classicEls;
}

function appendEditorialFooter(
  elements: CompiledElement[],
  slideId: string,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): void {
  const footnote = ctx?.sourceFootnote?.trim();
  const chromeMuted = mutedChromeColor(theme, theme.colors.background);
  if (footnote) {
    elements.push({
      kind: "text",
      name: shapeName(slideId, "source_footnote"),
      targetGroup: "chrome",
      slotPath: "sourceFootnote",
      x: 0.7,
      y: 6.72,
      w: 11.933,
      h: 0.24,
      fontFace: theme.fontFamily,
      fontSizePt: 9.5,
      minFontSizePt: 8.5,
      color: chromeMuted,
      bgColor: theme.colors.background,
      italic: true,
      align: "left",
      valign: "middle",
      runs: [{ text: footnote }],
    });
  }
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
      color: chromeMuted,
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
      color: chromeMuted,
      bgColor: theme.colors.background,
      bold: true,
      align: "right",
      valign: "middle",
      runs: [{ text: pageLabel, bold: true }],
    },
  );
}

function appendHeroVisualGeometry(
  elements: CompiledElement[],
  slideId: string,
  visual: { kind: "grid" | "bars" | "rings" | "image"; imagePath?: string },
  box: { x: number; y: number; w: number; h: number },
  theme: ThemeTokens,
  border: string,
): void {
  if (visual.kind === "image" && visual.imagePath) {
    elements.push({
      kind: "image",
      name: shapeName(slideId, "hero_image"),
      targetGroup: "chrome",
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      imagePath: visual.imagePath,
    });
    return;
  }
  const primary = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.background, 3.0);
  if (visual.kind === "bars") {
    const heights = [0.35, 0.52, 0.68, 0.84, 1.0];
    const gap = 0.14;
    const bw = (box.w - gap * (heights.length - 1)) / heights.length;
    heights.forEach((ratio, idx) => {
      const bh = Math.max(0.35, box.h * ratio);
      elements.push({
        kind: "rect",
        name: shapeName(slideId, `hero_vis_bar_${idx + 1}`),
        targetGroup: "chrome",
        x: box.x + idx * (bw + gap),
        y: box.y + (box.h - bh),
        w: bw,
        h: bh,
        fill: idx === heights.length - 1 ? theme.colors.accent : primary,
        radiusIn: 0.05,
      });
    });
    return;
  }
  if (visual.kind === "rings") {
    const sizes = [1.0, 0.68, 0.38];
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const base = Math.min(box.w, box.h);
    sizes.forEach((ratio, idx) => {
      const d = base * ratio;
      elements.push({
        kind: "rect",
        name: shapeName(slideId, `hero_vis_ring_${idx + 1}`),
        targetGroup: "chrome",
        x: cx - d / 2,
        y: cy - d / 2,
        w: d,
        h: d,
        fill: idx === 2 ? theme.colors.accent : theme.colors.surface,
        stroke: idx === 2 ? theme.colors.accent : border,
        strokeWidthPt: 1.25,
        shapePreset: "ellipse",
      });
    });
    return;
  }
  // "grid" default geometric motif
  const cols = 3;
  const rows = 3;
  const gap = 0.12;
  const cw = (box.w - gap * (cols - 1)) / cols;
  const ch = (box.h - gap * (rows - 1)) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isAccent = r === 0 && c === cols - 1;
      const isPrimary = (r + c) % 2 === 0;
      elements.push({
        kind: "rect",
        name: shapeName(slideId, `hero_vis_cell_${r}_${c}`),
        targetGroup: "chrome",
        x: box.x + c * (cw + gap),
        y: box.y + r * (ch + gap),
        w: cw,
        h: ch,
        fill: isAccent ? theme.colors.accent : isPrimary ? theme.colors.surface : border,
        stroke: border,
        strokeWidthPt: 0.5,
        radiusIn: 0.06,
      });
    }
  }
}

function compileTitleSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    title: string;
    subtitle?: string;
    footer?: string;
    variant?: "centered" | "split-hero" | "editorial-ledger" | "dark-statement";
    heroStats?: Array<{ label: string; value: string; delta?: string; accent?: boolean }>;
    heroVisual?: { kind: "grid" | "bars" | "rings" | "image"; imagePath?: string };
  };
  const variant = slide.variant ?? s.variant;
  const border = cardBorderColor(theme, ctx?.shape, ctx?.editorial);
  const chromeMuted = mutedChromeColor(theme, theme.colors.background);
  const accentText = theme.colors.accentText ?? theme.colors.accent;

  if (variant === "split-hero" || (!variant && s.heroStats && s.heroStats.length > 0)) {
    const coverPt = Math.min(84, Math.max(56, theme.typeScalePt.display >= 88 ? 72 : theme.typeScalePt.display));
    const elements: CompiledElement[] = [
      {
        kind: "rect",
        name: shapeName(slide.id, "cover_top_rule"),
        targetGroup: "chrome",
        x: 0.85,
        y: 0.58,
        w: 11.633,
        h: 0,
        fill: border,
        stroke: border,
        strokeWidthPt: 0.75,
        shapePreset: "line",
      },
      {
        kind: "text",
        name: shapeName(slide.id, "cover_eyebrow"),
        targetGroup: "chrome",
        slotPath: "eyebrow",
        x: 0.85,
        y: 0.7,
        w: 7.1,
        h: 0.34,
        fontFace: monoFont(theme),
        fontSizePt: 12,
        minFontSizePt: 11,
        color: chromeMuted,
        bgColor: theme.colors.background,
        bold: true,
        runs: [{ text: (s.eyebrow?.trim() || "01 / COVER").toUpperCase(), bold: true }],
      },
      {
        kind: "rect",
        name: shapeName(slide.id, "accent_bar"),
        targetGroup: "chrome",
        x: 0.85,
        y: 1.32,
        w: 0.08,
        h: 3.35,
        fill: theme.colors.accent,
      },
      {
        kind: "text",
        name: shapeName(slide.id, "title"),
        targetGroup: "title",
        slotPath: "title",
        x: 1.12,
        y: 1.18,
        w: 6.85,
        h: 3.65,
        fontFace: displayFont(theme),
        fontSizePt: coverPt,
        minFontSizePt: 40,
        color: theme.colors.textPrimary,
        bgColor: theme.colors.background,
        bold: true,
        valign: "middle",
        lineSpacingMultiple: 1.04,
        runs: [{ text: s.title, bold: true }],
      },
    ];
    if (s.subtitle) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "subtitle"),
        targetGroup: "subtitle",
        slotPath: "subtitle",
        x: 1.12,
        y: 5.02,
        w: 6.85,
        h: 0.95,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(16, theme.typeScalePt.body),
        minFontSizePt: 14,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        lineSpacingMultiple: 1.25,
        runs: [{ text: s.subtitle }],
      });
    }
    const rightX = 8.45;
    const rightW = 4.033;
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "hero_divider"),
      targetGroup: "chrome",
      x: rightX - 0.25,
      y: 1.18,
      w: 0,
      h: 4.9,
      fill: border,
      stroke: border,
      strokeWidthPt: 0.75,
      shapePreset: "line",
    });
    if (s.heroStats && s.heroStats.length > 0) {
      const stats = s.heroStats.slice(0, 4);
      const slotH = 4.9 / stats.length;
      stats.forEach((st, idx) => {
        const sy = 1.18 + idx * slotH;
        elements.push({
          kind: "rect",
          name: shapeName(slide.id, `hero_stat_rule_${idx + 1}`),
          targetGroup: "chrome",
          x: rightX,
          y: sy,
          w: rightW,
          h: 0,
          fill: st.accent || idx === 0 ? theme.colors.accent : border,
          stroke: st.accent || idx === 0 ? theme.colors.accent : border,
          strokeWidthPt: st.accent || idx === 0 ? 1.5 : 0.75,
          shapePreset: "line",
        });
        elements.push({
          kind: "text",
          name: shapeName(slide.id, `hero_stat_lbl_${idx + 1}`),
          targetGroup: "chrome",
          slotPath: `heroStats[${idx}].label`,
          x: rightX,
          y: sy + 0.08,
          w: rightW,
          h: 0.3,
          fontFace: monoFont(theme),
          fontSizePt: 10.5,
          minFontSizePt: 9.5,
          color: chromeMuted,
          bgColor: theme.colors.background,
          bold: true,
          runs: [{ text: st.label.toUpperCase(), bold: true }],
        });
        elements.push({
          kind: "text",
          name: shapeName(slide.id, `hero_stat_val_${idx + 1}`),
          targetGroup: "chrome",
          slotPath: `heroStats[${idx}].value`,
          x: rightX,
          y: sy + 0.36,
          w: rightW,
          h: Math.max(0.45, slotH - (st.delta ? 0.68 : 0.42)),
          fontFace: displayFont(theme),
          fontSizePt: stats.length <= 3 ? 34 : 26,
          minFontSizePt: 18,
          color: st.accent || idx === 0 ? accentText : theme.colors.textPrimary,
          bgColor: theme.colors.background,
          bold: true,
          valign: "middle",
          runs: [{ text: st.value, bold: true }],
        });
        if (st.delta) {
          elements.push({
            kind: "text",
            name: shapeName(slide.id, `hero_stat_delta_${idx + 1}`),
            targetGroup: "chrome",
            slotPath: `heroStats[${idx}].delta`,
            x: rightX,
            y: sy + slotH - 0.34,
            w: rightW,
            h: 0.26,
            fontFace: theme.fontFamily,
            fontSizePt: 11,
            minFontSizePt: 9.5,
            color: accentText,
            bgColor: theme.colors.background,
            bold: true,
            runs: [{ text: st.delta, bold: true }],
          });
        }
      });
    } else {
      appendHeroVisualGeometry(
        elements,
        slide.id,
        s.heroVisual ?? { kind: "bars" },
        { x: rightX, y: 1.35, w: rightW, h: 4.5 },
        theme,
        border,
      );
    }
    if (s.footer) {
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, "footer_rule"),
        targetGroup: "chrome",
        x: 0.85,
        y: 6.32,
        w: 11.633,
        h: 0,
        fill: border,
        stroke: border,
        strokeWidthPt: 0.75,
        shapePreset: "line",
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "footer"),
        targetGroup: "footer",
        slotPath: "footer",
        x: 0.85,
        y: 6.44,
        w: 11.633,
        h: 0.44,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(11, theme.typeScalePt.caption),
        minFontSizePt: 10,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        valign: "middle",
        runs: [{ text: s.footer }],
      });
    }
    return elements;
  }

  if (variant === "editorial-ledger") {
    const coverPt = Math.min(92, Math.max(64, theme.typeScalePt.display >= 88 ? 78 : theme.typeScalePt.display));
    const elements: CompiledElement[] = [
      {
        kind: "text",
        name: shapeName(slide.id, "cover_eyebrow"),
        targetGroup: "chrome",
        slotPath: "eyebrow",
        x: 0.85,
        y: 0.65,
        w: 8.1,
        h: 0.34,
        fontFace: monoFont(theme),
        fontSizePt: 12,
        minFontSizePt: 11,
        color: accentText,
        bgColor: theme.colors.background,
        bold: true,
        runs: [{ text: (s.eyebrow?.trim() || "01 / EDITORIAL LEDGER").toUpperCase(), bold: true }],
      },
      {
        kind: "text",
        name: shapeName(slide.id, "title"),
        targetGroup: "title",
        slotPath: "title",
        x: 0.85,
        y: 1.12,
        w: 8.1,
        h: 3.3,
        fontFace: displayFont(theme),
        fontSizePt: coverPt,
        minFontSizePt: 44,
        color: theme.colors.textPrimary,
        bgColor: theme.colors.background,
        bold: true,
        valign: "middle",
        lineSpacingMultiple: 1.04,
        runs: [{ text: s.title, bold: true }],
      },
    ];
    appendHeroVisualGeometry(
      elements,
      slide.id,
      s.heroVisual ?? { kind: "grid" },
      { x: 9.25, y: 1.15, w: 3.23, h: 3.23 },
      theme,
      border,
    );
    if (s.subtitle) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "subtitle"),
        targetGroup: "subtitle",
        slotPath: "subtitle",
        x: 0.85,
        y: 4.55,
        w: 11.633,
        h: 0.72,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(17, theme.typeScalePt.body),
        minFontSizePt: 14,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        runs: [{ text: s.subtitle }],
      });
    }
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "ledger_strip_rule"),
      targetGroup: "chrome",
      x: 0.85,
      y: 5.48,
      w: 11.633,
      h: 0,
      fill: theme.colors.accent,
      stroke: theme.colors.accent,
      strokeWidthPt: 1.5,
      shapePreset: "line",
    });
    if (s.heroStats && s.heroStats.length > 0) {
      const stats = s.heroStats.slice(0, 4);
      const sw = 11.633 / stats.length;
      stats.forEach((st, idx) => {
        elements.push({
          kind: "text",
          name: shapeName(slide.id, `ledger_stat_${idx + 1}`),
          targetGroup: "chrome",
          slotPath: `heroStats[${idx}].value`,
          x: 0.85 + idx * sw,
          y: 5.6,
          w: sw - 0.16,
          h: 1.1,
          fontFace: displayFont(theme),
          fontSizePt: 26,
          minFontSizePt: 16,
          color: theme.colors.textPrimary,
          bgColor: theme.colors.background,
          bold: true,
          runs: [
            { text: st.label.toUpperCase(), bold: true, breakLine: true, fontSizePt: 10, color: chromeMuted },
            { text: st.value, bold: true, color: idx === 0 || st.accent ? accentText : theme.colors.textPrimary },
          ],
        });
      });
    } else if (s.footer) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "footer"),
        targetGroup: "footer",
        slotPath: "footer",
        x: 0.85,
        y: 5.72,
        w: 11.633,
        h: 0.55,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(12, theme.typeScalePt.caption),
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        runs: [{ text: s.footer }],
      });
    }
    return elements;
  }

  if (variant === "centered") {
    const coverPt = Math.min(84, Math.max(48, theme.typeScalePt.display >= 80 ? 72 : theme.typeScalePt.display));
    const elements: CompiledElement[] = [
      {
        kind: "rect",
        name: shapeName(slide.id, "accent_bar"),
        targetGroup: "chrome",
        x: SLIDE_WIDTH_IN / 2 - 0.55,
        y: 1.45,
        w: 1.1,
        h: 0.055,
        fill: theme.colors.accent,
      },
      {
        kind: "text",
        name: shapeName(slide.id, "title"),
        targetGroup: "title",
        slotPath: "title",
        x: 1.2,
        y: 1.85,
        w: 10.933,
        h: 2.55,
        fontFace: displayFont(theme),
        fontSizePt: coverPt,
        minFontSizePt: 36,
        color: theme.colors.textPrimary,
        bgColor: theme.colors.background,
        bold: true,
        align: "center",
        valign: "middle",
        runs: [{ text: s.title, bold: true }],
      },
    ];
    if (s.subtitle) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "subtitle"),
        targetGroup: "subtitle",
        slotPath: "subtitle",
        x: 1.8,
        y: 4.55,
        w: 9.733,
        h: 0.9,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(18, theme.typeScalePt.body),
        minFontSizePt: 14,
        color: theme.colors.textMuted,
        bgColor: theme.colors.background,
        align: "center",
        valign: "top",
        runs: [{ text: s.subtitle }],
      });
    }
    if (s.footer) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "footer"),
        targetGroup: "footer",
        slotPath: "footer",
        x: 1.8,
        y: 6.3,
        w: 9.733,
        h: 0.45,
        fontFace: monoFont(theme),
        fontSizePt: 11.5,
        color: chromeMuted,
        bgColor: theme.colors.background,
        align: "center",
        valign: "middle",
        runs: [{ text: s.footer.toUpperCase() }],
      });
    }
    return elements;
  }

  if (variant === "dark-statement") {
    const darkBg = "#111214";
    const darkEnd = "#1E222B";
    const coverPt = Math.min(92, Math.max(58, theme.typeScalePt.display >= 80 ? 78 : theme.typeScalePt.display));
    const elements: CompiledElement[] = [
      {
        kind: "rect",
        name: shapeName(slide.id, "statement_backdrop"),
        targetGroup: "chrome",
        x: 0.55,
        y: 0.5,
        w: 12.233,
        h: 6.5,
        fill: darkBg,
        radiusIn: 0.14,
        gradient: { start: darkBg, end: darkEnd, angleDeg: 135 },
        shadow: "card",
      },
      {
        kind: "rect",
        name: shapeName(slide.id, "accent_bar"),
        targetGroup: "chrome",
        x: 1.05,
        y: 1.25,
        w: 1.0,
        h: 0.06,
        fill: theme.colors.accent,
      },
      {
        kind: "text",
        name: shapeName(slide.id, "title"),
        targetGroup: "title",
        slotPath: "title",
        x: 1.05,
        y: 1.65,
        w: 11.2,
        h: 3.4,
        fontFace: displayFont(theme),
        fontSizePt: coverPt,
        minFontSizePt: 40,
        color: "#FAF9F6",
        bgColor: darkBg,
        bold: true,
        valign: "middle",
        runs: [{ text: s.title, bold: true }],
      },
    ];
    if (s.subtitle) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "subtitle"),
        targetGroup: "subtitle",
        slotPath: "subtitle",
        x: 1.05,
        y: 5.2,
        w: 11.2,
        h: 0.85,
        fontFace: theme.fontFamily,
        fontSizePt: Math.max(17, theme.typeScalePt.body),
        minFontSizePt: 14,
        color: "#CBD5E1",
        bgColor: darkBg,
        runs: [{ text: s.subtitle }],
      });
    }
    return elements;
  }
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
        color: mutedChromeColor(theme, theme.colors.background),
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
  const topY = ctx?.contentTopY ?? (ctx?.editorial ? 1.54 : 1.65);
  const availH = ctx?.contentBottomY ? Math.max(3.6, ctx.contentBottomY - topY) : (ctx?.editorial ? 5.2 : 5.25);
  const gap = 0.18;
  const rowH = (availH - gap * (count - 1)) / count;

  s.items.forEach((item, idx) => {
    const y = topY + idx * (rowH + gap);
    const numLabel = item.number ?? String(idx + 1).padStart(2, "0");
    const barColor =
      idx % 2 === 0
        ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0)
        : theme.colors.accent;

    const itemBg = appendCardContainer(elements, {
      slideId: slide.id,
      cardName: shapeName(slide.id, `item_card_${idx + 1}`),
      barName: shapeName(slide.id, `item_bar_${idx + 1}`),
      targetGroup: "items",
      x: 0.7,
      y,
      w: 11.933,
      h: rowH,
      theme,
      border: cardBorderColor(theme, ctx?.shape),
      strokeW: ctx?.editorial ? 0.5 : 0.75,
      radiusIn: 0.08,
      barColor,
      barSide: "left",
      barSizeIn: ctx?.editorial ? 0.05 : 0.08,
      cardStyle: ctx?.cardStyle,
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
      color: resolveAccessibleGraphicColor(theme.colors.primary, itemBg, 3.0),
      bgColor: itemBg,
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
      bgColor: itemBg,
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
    variant?: "split-cards" | "before-after" | "stat-led" | "hairline-editorial";
    left: { title?: string; body?: string; bullets?: string[]; stats?: Array<{ value: string; label: string }> };
    right: { title?: string; body?: string; bullets?: string[]; stats?: Array<{ value: string; label: string }> };
  };
  const variant = slide.variant ?? s.variant;
  const effectiveCardStyle: CardStyle | undefined =
    ctx?.cardStyle ?? (variant === "hairline-editorial" ? "hairline" : undefined);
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
  const cardY = ctx?.contentTopY ?? (ctx?.editorial ? 1.54 : 1.65);
  const cardH = ctx?.contentBottomY ? Math.max(3.6, ctx.contentBottomY - cardY) : (ctx?.editorial ? 5.2 : 5.2);
  const barH = ctx?.editorial ? 0.028 : (shape?.accentBarHeightIn ?? 0.06);

  if (variant === "hairline-editorial") {
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "cols_center_rule"),
      targetGroup: "chrome",
      x: 0.7 + leftW + gap / 2,
      y: cardY,
      w: 0,
      h: cardH,
      fill: border,
      stroke: border,
      strokeWidthPt: 0.75,
      shapePreset: "line",
    });
  }

  const cols: Array<{ key: "left" | "right"; x: number; w: number; data: typeof s.left }> = [
    { key: "left", x: 0.7, w: leftW, data: s.left },
    { key: "right", x: 0.7 + leftW + gap, w: rightW, data: s.right },
  ];

  for (const col of cols) {
    const barColor =
      variant === "before-after"
        ? col.key === "left"
          ? theme.colors.textMuted
          : theme.colors.accent
        : col.key === "left"
          ? resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0)
          : theme.colors.accent;
    const colBg = appendCardContainer(elements, {
      slideId: slide.id,
      cardName: shapeName(slide.id, `${col.key}_bg`),
      barName: shapeName(slide.id, `${col.key}_bar`),
      targetGroup: col.key,
      x: col.x,
      y: cardY,
      w: col.w,
      h: cardH,
      theme,
      border,
      strokeW,
      radiusIn: radius,
      barColor,
      barSide: "top",
      barSizeIn: variant === "before-after" && col.key === "right" ? 0.055 : barH,
      cardStyle: effectiveCardStyle,
      ...(variant === "before-after" && col.key === "right" ? { shadow: "subtle" as const } : {}),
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
        color:
          variant === "before-after" && col.key === "right"
            ? (theme.colors.accentText ?? theme.colors.accent)
            : resolveAccessibleTextColor(theme.colors.primary, colBg, { minRatio: 4.5 }).color,
        bgColor: colBg,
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

    if (col.data.stats && col.data.stats.length > 0) {
      const stats = col.data.stats.slice(0, 3);
      const sw = (col.w - padX * 2) / stats.length;
      stats.forEach((st, si) => {
        elements.push({
          kind: "text",
          name: shapeName(slide.id, `${col.key}_stat_${si + 1}`),
          targetGroup: col.key,
          slotPath: `${col.key}.stats[${si}].value`,
          x: col.x + padX + si * sw,
          y: bodyY,
          w: Math.max(0.8, sw - 0.1),
          h: 1.32,
          fontFace: displayFont(theme),
          fontSizePt: stats.length === 1 ? 46 : 32,
          minFontSizePt: 22,
          color: col.key === "right" ? (theme.colors.accentText ?? theme.colors.accent) : theme.colors.textPrimary,
          bgColor: colBg,
          bold: true,
          lineSpacingMultiple: 1.04,
          runs: [
            { text: st.value, bold: true, breakLine: true },
            { text: st.label, bold: false, fontSizePt: 11.5, color: theme.colors.textMuted },
          ],
        });
      });
      bodyY += 1.36;
      bodyH = Math.max(0.8, bodyH - 1.36);
    }

    const runs: TextRunSpec[] = [];
    if (col.data.bullets && col.data.bullets.length > 0) {
      col.data.bullets.forEach((b, idx) => {
        runs.push({ text: b, bullet: true, breakLine: idx < col.data.bullets!.length - 1 });
      });
    } else if (col.data.body) {
      runs.push({ text: col.data.body });
    }

    if (runs.length > 0) {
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
        bgColor: colBg,
        align: "left",
        valign: "top",
        lineSpacingMultiple: lineSp,
        ...(hasBullets ? { paraSpaceBeforePt: 7 } : {}),
        runs,
      });
    }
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
    variant?: "grid" | "hairline-strip" | "hero-plus-two" | "tiered-dark";
    cards: Array<{ label: string; value: string; delta?: string }>;
  };
  const variant = slide.variant ?? s.variant;
  const effectiveCardStyle: CardStyle | undefined =
    ctx?.cardStyle ?? (variant === "hairline-strip" ? "hairline" : undefined);
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "KEY METRICS");
  const count = s.cards.length;
  const totalW = 11.933;
  const gap = ctx?.editorial ? 0.28 : 0.32;
  const padX = ctx?.editorial ? 0.22 : 0.24;
  const kpiPt = ctx?.editorial
    ? theme.fontFamilyDisplay
      ? Math.max(44, theme.typeScalePt.kpi ?? 44)
      : Math.max(36, theme.typeScalePt.kpi ?? 40)
    : theme.typeScalePt.display;
  const accentTextOnSurface = theme.colors.accentText ?? theme.colors.accent;
  const safePrimaryOnSurface = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0);

  if (variant === "hero-plus-two" && count >= 3) {
    const topY = ctx?.contentTopY ?? 1.62;
    const totalH = (ctx?.contentBottomY ?? 6.76) - topY;
    const heroW = 5.85;
    const rightW = totalW - heroW - gap;
    const hero = s.cards[0];
    const heroBg = appendCardContainer(elements, {
      slideId: slide.id,
      cardName: shapeName(slide.id, "card_1"),
      barName: shapeName(slide.id, "card_bar_1"),
      targetGroup: "cards",
      x: 0.7,
      y: topY,
      w: heroW,
      h: totalH,
      theme,
      border: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
      strokeW: 1.0,
      radiusIn: 0.12,
      barColor: theme.colors.accent,
      barSide: "top",
      barSizeIn: 0.065,
      cardStyle: effectiveCardStyle,
      shadow: "subtle",
    });
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "card_label_1"),
      targetGroup: "cards",
      slotPath: "cards[0].label",
      x: 0.7 + padX,
      y: topY + 0.28,
      w: heroW - padX * 2,
      h: 0.44,
      fontFace: monoFont(theme),
      fontSizePt: 12,
      minFontSizePt: 10,
      color: mutedChromeColor(theme, heroBg),
      bgColor: heroBg,
      bold: true,
      runs: [{ text: hero.label.toUpperCase(), bold: true }],
    });
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "card_value_1"),
      targetGroup: "cards",
      slotPath: "cards[0].value",
      x: 0.7 + padX,
      y: topY + 0.88,
      w: heroW - padX * 2,
      h: Math.max(1.4, totalH - (hero.delta ? 1.8 : 1.1)),
      fontFace: displayFont(theme),
      fontSizePt: Math.min(64, Math.max(56, kpiPt + 12)),
      minFontSizePt: 34,
      color: accentTextOnSurface,
      bgColor: heroBg,
      bold: true,
      valign: "middle",
      runs: [{ text: hero.value, bold: true }],
    });
    if (hero.delta) {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, "card_delta_1"),
        targetGroup: "cards",
        slotPath: "cards[0].delta",
        x: 0.7 + padX,
        y: topY + totalH - 0.72,
        w: heroW - padX * 2,
        h: 0.45,
        fontFace: theme.fontFamily,
        fontSizePt: 14,
        minFontSizePt: 11,
        color: accentTextOnSurface,
        bgColor: heroBg,
        bold: true,
        runs: [{ text: hero.delta, bold: true }],
      });
    }
    const rest = s.cards.slice(1);
    const rGap = 0.24;
    const subH = (totalH - rGap * (rest.length - 1)) / rest.length;
    rest.forEach((card, rIdx) => {
      const idx = rIdx + 1;
      const ry = topY + rIdx * (subH + rGap);
      const rx = 0.7 + heroW + gap;
      const rBg = appendCardContainer(elements, {
        slideId: slide.id,
        cardName: shapeName(slide.id, `card_${idx + 1}`),
        barName: shapeName(slide.id, `card_bar_${idx + 1}`),
        targetGroup: "cards",
        x: rx,
        y: ry,
        w: rightW,
        h: subH,
        theme,
        border: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
        strokeW: 1.0,
        radiusIn: 0.12,
        barColor: safePrimaryOnSurface,
        barSide: "left",
        barSizeIn: 0.06,
        cardStyle: effectiveCardStyle,
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `card_label_${idx + 1}`),
        targetGroup: "cards",
        slotPath: `cards[${idx}].label`,
        x: rx + padX + 0.08,
        y: ry + 0.16,
        w: rightW - padX * 2 - 0.08,
        h: 0.34,
        fontFace: monoFont(theme),
        fontSizePt: 11,
        minFontSizePt: 9.5,
        color: mutedChromeColor(theme, rBg),
        bgColor: rBg,
        bold: true,
        runs: [{ text: card.label.toUpperCase(), bold: true }],
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `card_value_${idx + 1}`),
        targetGroup: "cards",
        slotPath: `cards[${idx}].value`,
        x: rx + padX + 0.08,
        y: ry + 0.5,
        w: rightW - padX * 2 - 0.08,
        h: Math.max(0.6, subH - (card.delta ? 0.96 : 0.62)),
        fontFace: displayFont(theme),
        fontSizePt: Math.min(40, kpiPt),
        minFontSizePt: 22,
        color: theme.colors.textPrimary,
        bgColor: rBg,
        bold: true,
        valign: "middle",
        runs: [{ text: card.value, bold: true }],
      });
      if (card.delta) {
        elements.push({
          kind: "text",
          name: shapeName(slide.id, `card_delta_${idx + 1}`),
          targetGroup: "cards",
          slotPath: `cards[${idx}].delta`,
          x: rx + padX + 0.08,
          y: ry + subH - 0.42,
          w: rightW - padX * 2 - 0.08,
          h: 0.32,
          fontFace: theme.fontFamily,
          fontSizePt: 12,
          minFontSizePt: 10,
          color: accentTextOnSurface,
          bgColor: rBg,
          bold: true,
          runs: [{ text: card.delta, bold: true }],
        });
      }
    });
    appendEditorialFooter(elements, slide.id, theme, ctx);
    return elements;
  }

  const cardW = (totalW - gap * (count - 1)) / count;
  const hasDelta = s.cards.some((c) => Boolean(c.delta && c.delta.trim().length > 0));
  const maxValLines = Math.max(1, ...s.cards.map((c) => Math.ceil(c.value.length / Math.max(6, Math.floor((cardW - padX * 2) * 2.2)))));
  const measuredCardH = Math.min(3.5, Math.max(2.35, 0.78 + maxValLines * (kpiPt / 72) * 1.35 + (hasDelta ? 0.85 : 0.35)));
  const cardH = ctx?.editorial ? measuredCardH : 4.45;
  const baseTop = ctx?.contentTopY ?? (ctx?.editorial ? 1.66 : 1.95);
  const availSpan = (ctx?.contentBottomY ?? 6.85) - baseTop;
  const cardY = ctx?.editorial ? baseTop + Math.max(0, (availSpan - cardH) * 0.35) : baseTop;

  s.cards.forEach((card, idx) => {
    const x = 0.7 + idx * (cardW + gap);
    const barColor = idx % 2 === 0 ? safePrimaryOnSurface : theme.colors.accent;
    const isTieredDark = variant === "tiered-dark" && idx === 0;
    let cardBg: string;
    if (isTieredDark) {
      const darkFill = "#111214";
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, `card_${idx + 1}`),
        targetGroup: "cards",
        x,
        y: cardY,
        w: cardW,
        h: cardH,
        fill: darkFill,
        radiusIn: 0.12,
        gradient: { start: "#111214", end: "#1F2430", angleDeg: 135 },
        shadow: "card",
      });
      elements.push({
        kind: "rect",
        name: shapeName(slide.id, `card_bar_${idx + 1}`),
        targetGroup: "cards",
        x,
        y: cardY,
        w: cardW,
        h: 0.06,
        fill: theme.colors.accent,
      });
      cardBg = darkFill;
    } else {
      cardBg = appendCardContainer(elements, {
        slideId: slide.id,
        cardName: shapeName(slide.id, `card_${idx + 1}`),
        barName: shapeName(slide.id, `card_bar_${idx + 1}`),
        targetGroup: "cards",
        x,
        y: cardY,
        w: cardW,
        h: cardH,
        theme,
        border: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
        strokeW: ctx?.editorial ? 1.0 : 0.75,
        radiusIn: 0.12,
        barColor,
        barSide: "top",
        barSizeIn: 0.06,
        cardStyle: effectiveCardStyle,
      });
    }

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
      color: isTieredDark ? "#CBD5E1" : (ctx?.editorial ? mutedChromeColor(theme, cardBg) : theme.colors.textMuted),
      bgColor: cardBg,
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
      color: isTieredDark ? "#FAF9F6" : idx === 0 && ctx?.editorial ? accentTextOnSurface : theme.colors.textPrimary,
      bgColor: cardBg,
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
        fill: isTieredDark ? "#2E3038" : cardBorderColor(theme, ctx?.shape),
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
        color: isTieredDark ? "#F87171" : accentTextOnSurface,
        bgColor: cardBg,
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
    variant?: "table" | "split-kpi-table" | "spotlight-column";
    heroMetrics?: Array<{ label: string; value: string }>;
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
    highlightColumn?: string | number;
  };
  const variant = slide.variant ?? s.variant;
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

  let baseTop = ctx?.contentTopY ?? (ctx?.editorial ? 1.62 : 1.65);
  let tableX = 0.7;
  let tableW = 11.933;
  const maxBottom = ctx?.contentBottomY ?? 6.8;
  const metrics = s.heroMetrics ?? [];

  const headerH = 0.56;
  const preliminaryMaxH = Math.max(2.6, maxBottom - baseTop);
  const preliminaryRowH = Math.max(0.46, Math.min(0.84, (preliminaryMaxH - headerH) / Math.max(1, s.rows.length)));
  const preliminaryTableH = ctx?.editorial ? Math.min(preliminaryMaxH, headerH + s.rows.length * preliminaryRowH) : Math.min(5.2, preliminaryMaxH);
  const preliminaryTableY = ctx?.editorial ? baseTop + Math.max(0, (preliminaryMaxH - 0.2 - preliminaryTableH) * 0.16) : baseTop;

  if (variant === "split-kpi-table" && metrics.length > 0) {
    const kpiStripH = 1.25;
    const kGap = 0.25;
    const kw = (11.933 - kGap * (metrics.length - 1)) / metrics.length;
    metrics.forEach((m, idx) => {
      const mx = 0.7 + idx * (kw + kGap);
      const mBg = appendCardContainer(elements, {
        slideId: slide.id,
        cardName: shapeName(slide.id, `comp_kpi_${idx + 1}`),
        barName: shapeName(slide.id, `comp_kpi_bar_${idx + 1}`),
        targetGroup: "table",
        x: mx,
        y: baseTop,
        w: kw,
        h: kpiStripH,
        theme,
        border: cardBorderColor(theme, ctx?.shape, true),
        strokeW: 0.75,
        radiusIn: 0.08,
        barColor: idx === 0 ? theme.colors.accent : resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
        barSide: "top",
        barSizeIn: 0.04,
        cardStyle: ctx?.cardStyle ?? "hairline",
      });
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `comp_kpi_txt_${idx + 1}`),
        targetGroup: "table",
        slotPath: `heroMetrics[${idx}].value`,
        x: mx + 0.14,
        y: baseTop + 0.12,
        w: kw - 0.28,
        h: kpiStripH - 0.2,
        fontFace: displayFont(theme),
        fontSizePt: 26,
        minFontSizePt: 16,
        color: idx === 0 ? (theme.colors.accentText ?? theme.colors.accent) : theme.colors.textPrimary,
        bgColor: mBg,
        bold: true,
        runs: [
          { text: m.label.toUpperCase(), bold: true, breakLine: true, fontSizePt: 10, color: mutedChromeColor(theme, mBg) },
          { text: m.value, bold: true },
        ],
      });
    });
    baseTop += kpiStripH + 0.24;
  } else if (variant === "spotlight-column") {
    const sideW = 3.55;
    const sideGap = 0.35;
    tableX = 0.7 + sideW + sideGap;
    tableW = 11.933 - sideW - sideGap;
    const spotItems =
      metrics.length > 0
        ? metrics
        : s.rows.slice(0, 3).map((r) => ({
            label: r.label,
            value: r.values[Math.max(0, (highlightColIdx ?? 1) - 1)] ?? r.values[0] ?? "—",
          }));
    const sideH = Math.min(preliminaryMaxH, Math.max(preliminaryTableH, spotItems.length * 1.18 + 0.42));
    const sideBg = appendCardContainer(elements, {
      slideId: slide.id,
      cardName: shapeName(slide.id, "comp_spotlight_card"),
      barName: shapeName(slide.id, "comp_spotlight_bar"),
      targetGroup: "table",
      x: 0.7,
      y: preliminaryTableY,
      w: sideW,
      h: sideH,
      theme,
      border: cardBorderColor(theme, ctx?.shape, true),
      strokeW: 0.75,
      radiusIn: 0.1,
      barColor: theme.colors.accent,
      barSide: "top",
      barSizeIn: 0.05,
      cardStyle: ctx?.cardStyle,
    });
    const itemH = (sideH - 0.32) / Math.max(1, spotItems.length);
    spotItems.forEach((it, idx) => {
      elements.push({
        kind: "text",
        name: shapeName(slide.id, `comp_spot_${idx + 1}`),
        targetGroup: "table",
        slotPath: `heroMetrics[${idx}].value`,
        x: 0.9,
        y: preliminaryTableY + 0.16 + idx * itemH,
        w: sideW - 0.4,
        h: Math.max(0.7, itemH - 0.08),
        fontFace: displayFont(theme),
        fontSizePt: 26,
        minFontSizePt: 16,
        color: idx === 0 ? (theme.colors.accentText ?? theme.colors.accent) : theme.colors.textPrimary,
        bgColor: sideBg,
        bold: true,
        valign: "middle",
        runs: [
          { text: it.label.toUpperCase(), bold: true, breakLine: true, fontSizePt: 10.5, color: mutedChromeColor(theme, sideBg) },
          { text: it.value, bold: true },
        ],
      });
    });
  }

  const maxTableH = Math.max(2.6, maxBottom - baseTop);
  const rowH = Math.max(0.46, Math.min(0.84, (maxTableH - headerH) / Math.max(1, s.rows.length)));
  const measuredTableH = ctx?.editorial ? Math.min(maxTableH, headerH + s.rows.length * rowH) : Math.min(5.2, maxTableH);
  const tableY = variant === "spotlight-column"
    ? preliminaryTableY
    : ctx?.editorial
      ? baseTop + Math.max(0, (maxTableH - 0.2 - measuredTableH) * 0.22)
      : baseTop;

  const primaryHeaderBase = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0);
  const resolvedHeaderBg =
    highlightColIdx !== undefined && contrastRatio(primaryHeaderBase, theme.colors.accent) < 1.8
      ? (isDarkHex(theme.colors.surface) ? "#272A34" : "#1E293B")
      : primaryHeaderBase;

  elements.push({
    kind: "table",
    name: shapeName(slide.id, "table"),
    targetGroup: "table",
    slotPath: "rows",
    x: tableX,
    y: tableY,
    w: tableW,
    h: measuredTableH,
    fontFace: theme.fontFamily,
    fontSizePt: theme.typeScalePt.bodyMin,
    headerBg: resolvedHeaderBg,
    headerColor: pickContrastOn(resolvedHeaderBg, theme.colors.background),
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
    variant?: "left-chart" | "right-chart" | "top-wide-chart" | "headline-kpi-split";
    chart: {
      type: "bar" | "line";
      title?: string;
      labels?: string[];
      series?: Array<{ name: string; values: number[] }>;
      spotlightSeries?: string | number;
      dataLink?: string;
      sourceSheet?: string;
      sourceRange?: string;
    };
    takeaways: string[];
  };
  const variant = slide.variant ?? s.variant;
  const elements: CompiledElement[] = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "PERFORMANCE");

  const cardY = ctx?.contentTopY ?? (ctx?.editorial ? 1.54 : 1.65);
  const cardH = ctx?.contentBottomY ? Math.max(3.6, ctx.contentBottomY - cardY) : 5.2;
  const chartTitle = s.chart.title;

  let chartBox = { x: 0.7, y: cardY, w: 7.2, h: cardH };
  let takeBox = { x: 8.2, y: cardY, w: 4.433, h: cardH };
  if (variant === "right-chart") {
    takeBox = { x: 0.7, y: cardY, w: 4.433, h: cardH };
    chartBox = { x: 5.433, y: cardY, w: 7.2, h: cardH };
  } else if (variant === "top-wide-chart") {
    const chH = Math.max(2.6, cardH * 0.64);
    const tkH = Math.max(1.1, cardH - chH - 0.2);
    chartBox = { x: 0.7, y: cardY, w: 11.933, h: chH };
    takeBox = { x: 0.7, y: cardY + chH + 0.2, w: 11.933, h: tkH };
  }

  const chartCardBg = ctx?.editorial
    ? appendCardContainer(elements, {
        slideId: slide.id,
        cardName: shapeName(slide.id, "chart_card"),
        barName: shapeName(slide.id, "chart_card_bar"),
        targetGroup: "chart",
        x: chartBox.x,
        y: chartBox.y,
        w: chartBox.w,
        h: chartBox.h,
        theme,
        border: cardBorderColor(theme, ctx.shape),
        strokeW: 0.5,
        radiusIn: 0.1,
        barColor: resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
        barSide: "top",
        barSizeIn: 0.028,
        cardStyle: ctx.cardStyle,
      })
    : theme.colors.background;

  if (chartTitle) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "chart_title"),
      targetGroup: "chart",
      slotPath: "chart.title",
      x: ctx?.editorial ? chartBox.x + 0.24 : chartBox.x,
      y: ctx?.editorial ? chartBox.y + 0.14 : chartBox.y - 0.05,
      w: ctx?.editorial ? chartBox.w - 0.48 : chartBox.w,
      h: 0.36,
      fontFace: theme.fontFamily,
      fontSizePt: ctx?.editorial ? 12 : 13,
      color: theme.colors.textMuted,
      bgColor: ctx?.editorial ? chartCardBg : theme.colors.background,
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
    x: ctx?.editorial ? chartBox.x + 0.2 : chartBox.x,
    y: ctx?.editorial ? (chartTitle ? chartBox.y + 0.58 : chartBox.y + 0.2) : chartTitle ? chartBox.y + 0.35 : chartBox.y,
    w: ctx?.editorial ? chartBox.w - 0.4 : chartBox.w,
    h: ctx?.editorial ? (chartTitle ? chartBox.h - 0.76 : chartBox.h - 0.4) : chartTitle ? chartBox.h - 0.35 : chartBox.h,
    chartType: s.chart.type,
    title: s.chart.title,
    labels: s.chart.labels ?? [],
    series: s.chart.series ?? [],
    ...(s.chart.spotlightSeries !== undefined ? { spotlightSeries: s.chart.spotlightSeries } : {}),
    colors: resolveChartSeriesPalette(theme.colors),
    textColor: theme.colors.textPrimary,
    mutedColor: theme.colors.textMuted,
    bgColor: chartCardBg,
    borderColor: cardBorderColor(theme, ctx?.shape, ctx?.editorial),
    fontFace: theme.fontFamily,
    ...(s.chart.dataLink ? { dataLink: s.chart.dataLink } : {}),
    ...(s.chart.sourceSheet ? { sourceSheet: s.chart.sourceSheet } : {}),
    ...(s.chart.sourceRange ? { sourceRange: s.chart.sourceRange } : {}),
    ...(ctx?.editorial ? { editorialChart: true } : {}),
  });

  const tkBg = appendCardContainer(elements, {
    slideId: slide.id,
    cardName: shapeName(slide.id, "takeaways_bg"),
    barName: shapeName(slide.id, "takeaways_bar"),
    targetGroup: "takeaways",
    x: takeBox.x,
    y: takeBox.y,
    w: takeBox.w,
    h: takeBox.h,
    theme,
    border: cardBorderColor(theme, ctx?.shape),
    strokeW: ctx?.editorial ? 0.5 : 0.75,
    radiusIn: 0.1,
    barColor: theme.colors.accent,
    barSide: "top",
    barSizeIn: ctx?.editorial ? 0.028 : 0.06,
    cardStyle: ctx?.cardStyle,
  });

  let takeawayY = takeBox.y + 0.25;
  let takeawayH = takeBox.h - 0.45;
  if (variant === "headline-kpi-split" && s.takeaways.length > 0) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "takeaways_headline"),
      targetGroup: "takeaways",
      slotPath: "takeaways[0]",
      x: takeBox.x + 0.26,
      y: takeBox.y + 0.18,
      w: takeBox.w - 0.52,
      h: 1.05,
      fontFace: displayFont(theme),
      fontSizePt: 24,
      minFontSizePt: 16,
      color: theme.colors.accentText ?? theme.colors.accent,
      bgColor: tkBg,
      bold: true,
      valign: "middle",
      runs: [{ text: s.takeaways[0], bold: true }],
    });
    takeawayY = takeBox.y + 1.32;
    takeawayH = Math.max(1.2, takeBox.h - 1.54);
  } else if (ctx?.editorial && variant !== "top-wide-chart") {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "takeaways_label"),
      targetGroup: "takeaways",
      slotPath: "takeaways.label",
      x: takeBox.x + 0.28,
      y: takeBox.y + 0.18,
      w: takeBox.w - 0.55,
      h: 0.3,
      fontFace: theme.fontFamily,
      fontSizePt: 10.5,
      minFontSizePt: 9.5,
      color: theme.colors.textMuted,
      bgColor: tkBg,
      bold: true,
      align: "left",
      valign: "middle",
      runs: [{ text: "KEY TAKEAWAYS", bold: true }],
    });
    elements.push({
      kind: "rect",
      name: shapeName(slide.id, "takeaways_rule"),
      targetGroup: "takeaways",
      x: takeBox.x + 0.28,
      y: takeBox.y + 0.54,
      w: takeBox.w - 0.55,
      h: 0.012,
      fill: cardBorderColor(theme, ctx.shape),
    });
    takeawayY = takeBox.y + 0.7;
    takeawayH = takeBox.h - 0.92;
  }

  const bulletItems = variant === "headline-kpi-split" && s.takeaways.length > 1 ? s.takeaways.slice(1) : s.takeaways;
  elements.push({
    kind: "text",
    name: shapeName(slide.id, "takeaways"),
    targetGroup: "takeaways",
    slotPath: "takeaways",
    x: takeBox.x + (ctx?.editorial ? 0.28 : 0.25),
    y: takeawayY,
    w: takeBox.w - (ctx?.editorial ? 0.55 : 0.5),
    h: takeawayH,
    fontFace: theme.fontFamily,
    fontSizePt: variant === "top-wide-chart" ? Math.min(16, theme.typeScalePt.body) : theme.typeScalePt.body,
    minFontSizePt: theme.typeScalePt.bodyMin,
    color: theme.colors.textPrimary,
    bgColor: tkBg,
    align: "left",
    valign: "top",
    lineSpacingMultiple: ctx?.editorial ? 1.24 : 1.25,
    paraSpaceBeforePt: variant === "top-wide-chart" ? 4 : 7,
    runs: bulletItems.map((t, idx) => ({
      text: t,
      bullet: true,
      breakLine: idx < bulletItems.length - 1,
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
    ...compileBentoBlocks(slide, theme, shape, {
      editorial: ctx?.editorial,
      cardStyle: ctx?.cardStyle,
      topY: ctx?.contentTopY,
      bottomY: ctx?.contentBottomY,
    }),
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
    variant?: "flow" | "numbered-pillars" | "hub-and-spoke" | "layered-stack" | "swimlane" | "flywheel";
    diagramType?: DiagramType;
    nodes: DiagramNodeInput[];
    edges?: DiagramEdgeInput[];
    groups?: DiagramGroupSpec[];
  };
  const header = buildHeader(slide.id, s.heading, theme, ctx, s.eyebrow, "ARCHITECTURE");
  const topY = ctx?.contentTopY ?? (ctx?.editorial ? 1.54 : 1.65);
  const availH = ctx?.contentBottomY ? Math.max(3.6, ctx.contentBottomY - topY) : (ctx?.editorial ? 5.2 : 5.25);
  const diag = compileDiagramElements({
    slideId: slide.id,
    diagramType: s.diagramType ?? "flow",
    variant: (slide.variant ?? s.variant) as
      | "flow"
      | "numbered-pillars"
      | "hub-and-spoke"
      | "layered-stack"
      | "swimlane"
      | "flywheel"
      | undefined,
    nodes: s.nodes,
    edges: s.edges ?? [],
    groups: s.groups,
    bounds: { x: 0.7, y: topY, w: 11.933, h: availH },
    theme,
    shape,
  });
  const elements = [...header, ...diag];
  appendEditorialFooter(elements, slide.id, theme, ctx);
  return elements;
}

interface CanvasBlockInput {
  id?: string;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
  kind:
    | "headline"
    | "metric"
    | "bullets"
    | "callout"
    | "chart"
    | "diagram"
    | "table"
    | "sparkline"
    | "progress-bar"
    | "divider"
    | "pill"
    | "stat-row"
    | "vector"
    | "svg";
  style?: "card" | "hairline" | "dark" | "accent" | "plain";
  morphKey?: string;
  title?: string;
  label?: string;
  value?: string;
  delta?: string;
  body?: string;
  items?: string[];
  values?: number[];
  progress?: number;
  max?: number;
  stats?: Array<{ label: string; value: string; delta?: string; accent?: boolean }>;
  icon?: string;
  svgPath?: string;
  paths?: string[];
  viewBox?: number;
  viewBoxW?: number;
  viewBoxH?: number;
  layers?: VectorLayerSpec[];
  align?: "left" | "center" | "right";
  fontSizePt?: number;
  diagramType?: DiagramType;
  diagramVariant?: "flow" | "numbered-pillars" | "hub-and-spoke" | "layered-stack" | "swimlane" | "flywheel";
  nodes?: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
  groups?: DiagramGroupSpec[];
  columns?: string[];
  rows?: Array<{ label: string; values: string[] }>;
  highlightColumn?: string | number;
  chart?: {
    type: "bar" | "line";
    title?: string;
    labels?: string[];
    series?: Array<{ name: string; values: number[] }>;
    spotlightSeries?: string | number;
    dataLink?: string;
    sourceSheet?: string;
    sourceRange?: string;
  };
}

function compileCanvasSlide(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  ctx?: EditorialCompileContext,
): CompiledElement[] {
  const s = slide.slots as {
    eyebrow?: string;
    heading?: string;
    blocks: CanvasBlockInput[];
  };
  const elements: CompiledElement[] = [];
  const hasHeading = Boolean(s.heading && s.heading.trim().length > 0);
  if (hasHeading) {
    elements.push(...buildHeader(slide.id, s.heading!, theme, ctx, s.eyebrow, "CANVAS"));
  } else if (s.eyebrow && ctx?.editorial) {
    elements.push({
      kind: "text",
      name: shapeName(slide.id, "eyebrow"),
      targetGroup: "chrome",
      slotPath: "eyebrow",
      x: 0.7,
      y: 0.24,
      w: 11.933,
      h: 0.3,
      fontFace: monoFont(theme),
      fontSizePt: 12,
      minFontSizePt: 11,
      color: mutedChromeColor(theme, theme.colors.background),
      bgColor: theme.colors.background,
      bold: true,
      runs: [{ text: s.eyebrow.toUpperCase(), bold: true }],
    });
  }

  const topY = hasHeading
    ? (ctx?.contentTopY ?? (ctx?.editorial ? 1.56 : 1.65))
    : (s.eyebrow && ctx?.editorial ? 0.62 : 0.48);
  const bottomY = ctx?.contentBottomY ?? (ctx?.editorial ? 6.8 : 6.9);
  const bounds = { x: 0.7, y: topY, w: 11.933, h: Math.max(3.6, bottomY - topY) };
  const gapX = 0.18;
  const gapY = 0.16;
  const colW = (bounds.w - gapX * 11) / 12;
  const rowH = (bounds.h - gapY * 5) / 6;

  const border = cardBorderColor(theme, shape, ctx?.editorial);
  const radius = shape?.cardRadiusIn ?? 0.083;
  const strokeW = ctx?.editorial ? 0.75 : (shape?.borderWidthPt ?? 0.75);
  const safePrimary = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0);

  s.blocks.forEach((blk, idx) => {
    const c1 = Math.max(1, Math.min(12, blk.col));
    const r1 = Math.max(1, Math.min(6, blk.row));
    const cs = Math.max(1, Math.min(13 - c1, blk.colSpan));
    const rs = Math.max(1, Math.min(7 - r1, blk.rowSpan));

    const x = snapTo8PtGrid(bounds.x + (c1 - 1) * (colW + gapX));
    const y = snapTo8PtGrid(bounds.y + (r1 - 1) * (rowH + gapY));
    const right = snapTo8PtGrid(bounds.x + (c1 - 1 + cs) * colW + (c1 - 1 + cs - 1) * gapX);
    const bottom = snapTo8PtGrid(bounds.y + (r1 - 1 + rs) * rowH + (r1 - 1 + rs - 1) * gapY);
    const w = Math.max(0.5, right - x);
    const h = Math.max(0.35, bottom - y);
    const mKey = blk.morphKey;
    const style = blk.style ?? (blk.kind === "headline" || blk.kind === "divider" || blk.kind === "pill" ? "plain" : "card");

    let bg = theme.colors.background;
    let fg = theme.colors.textPrimary;
    let muted = theme.colors.textMuted;
    let accentClr = theme.colors.accentText ?? theme.colors.accent;

    if (style === "card") {
      bg = theme.colors.surface;
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_card_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_card` : undefined,
        x,
        y,
        w,
        h,
        fill: bg,
        stroke: border,
        strokeWidthPt: strokeW,
        radiusIn: radius,
        shadow: "subtle",
      });
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_bar_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y,
        w,
        h: 0.045,
        fill: idx % 2 === 0 ? safePrimary : theme.colors.accent,
      });
    } else if (style === "hairline" && blk.kind !== "divider") {
      bg = theme.colors.background;
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_bar_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y,
        w,
        h: 0,
        fill: theme.colors.accent,
        stroke: idx === 0 ? theme.colors.accent : border,
        strokeWidthPt: idx === 0 ? 1.25 : 0.75,
        shapePreset: "line",
      });
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_card_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_card` : undefined,
        x,
        y: y + h,
        w,
        h: 0,
        fill: border,
        stroke: border,
        strokeWidthPt: 0.75,
        shapePreset: "line",
      });
    } else if (style === "dark") {
      bg = "#111214";
      fg = "#FAF9F6";
      muted = "#CBD5E1";
      accentClr = "#F87171";
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_card_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_card` : undefined,
        x,
        y,
        w,
        h,
        fill: bg,
        radiusIn: radius,
        gradient: { start: "#111214", end: "#1F2430", angleDeg: 135 },
        shadow: "card",
      });
    } else if (style === "accent") {
      bg = mixHexColors(theme.colors.surface, theme.colors.accent, 0.14);
      fg = resolveAccessibleTextColor(theme.colors.textPrimary, bg, { minRatio: 4.5 }).color;
      muted = resolveAccessibleTextColor(theme.colors.textMuted, bg, { minRatio: 4.5 }).color;
      accentClr = resolveAccessibleTextColor(theme.colors.accent, bg, { minRatio: 4.5 }).color;
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_card_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_card` : undefined,
        x,
        y,
        w,
        h,
        fill: bg,
        stroke: theme.colors.accent,
        strokeWidthPt: 1.0,
        radiusIn: radius,
      });
    }

    const padX = 0.18;
    if (blk.kind === "divider") {
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_divider_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y: y + h / 2,
        w,
        h: 0,
        fill: border,
        stroke: border,
        strokeWidthPt: 0.75,
        shapePreset: "line",
      });
      if (blk.title || blk.label) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_divlbl_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x,
          y,
          w,
          h: Math.max(0.24, h / 2),
          fontFace: monoFont(theme),
          fontSizePt: 10.5,
          minFontSizePt: 9,
          color: muted,
          bgColor: bg,
          bold: true,
          runs: [{ text: (blk.title ?? blk.label ?? "").toUpperCase(), bold: true }],
        });
      }
      return;
    }

    if (blk.kind === "pill") {
      const pillFill = resolveAccessibleGraphicColor(theme.colors.accent, theme.colors.background, 3.0);
      const pillText = pickContrastOn(pillFill, "#FFFFFF");
      const ph = Math.min(0.46, h);
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_pill_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_pill` : undefined,
        x,
        y: y + (h - ph) / 2,
        w,
        h: ph,
        fill: pillFill,
        radiusIn: 0.22,
      });
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_canvas_pilltxt_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: x + 0.08,
        y: y + (h - ph) / 2,
        w: Math.max(0.3, w - 0.16),
        h: ph,
        fontFace: monoFont(theme),
        fontSizePt: 11,
        minFontSizePt: 9,
        color: pillText,
        bgColor: pillFill,
        bold: true,
        align: "center",
        valign: "middle",
        runs: [{ text: (blk.label ?? blk.title ?? blk.value ?? "TAG").toUpperCase(), bold: true }],
      });
      return;
    }

    if (blk.kind === "headline") {
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_canvas_head_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].title`,
        morphKey: mKey ? `${mKey}_head` : undefined,
        x: x + (style === "plain" ? 0 : padX),
        y: y + 0.04,
        w: w - (style === "plain" ? 0 : padX * 2),
        h: Math.max(0.32, h - 0.08),
        fontFace: displayFont(theme),
        fontSizePt: blk.fontSizePt ?? (rs >= 2 ? 32 : 24),
        minFontSizePt: 16,
        color: fg,
        bgColor: bg,
        bold: true,
        align: blk.align ?? "left",
        valign: "middle",
        runs: [
          {
            text: blk.title ?? blk.body ?? blk.label ?? "Headline",
            bold: true,
            breakLine: Boolean(blk.body && blk.title),
          },
          ...(blk.body && blk.title ? [{ text: blk.body, bold: false, fontSizePt: 13, color: muted }] : []),
        ],
      });
      return;
    }

    if (blk.kind === "chart" && blk.chart) {
      const cTitle = blk.chart.title ?? blk.title;
      if (cTitle) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_ctitle_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x: x + padX,
          y: y + 0.12,
          w: w - padX * 2,
          h: 0.32,
          fontFace: theme.fontFamily,
          fontSizePt: 12.5,
          minFontSizePt: 10,
          color: muted,
          bgColor: bg,
          bold: true,
          runs: [{ text: cTitle, bold: true }],
        });
      }
      elements.push({
        kind: "chart",
        name: `forma_${slide.id}_canvas_chart_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].chart`,
        morphKey: mKey ? `${mKey}_chart` : undefined,
        x: x + 0.12,
        y: cTitle ? y + 0.48 : y + 0.12,
        w: Math.max(1.0, w - 0.24),
        h: cTitle ? Math.max(0.9, h - 0.58) : Math.max(0.9, h - 0.24),
        chartType: blk.chart.type,
        title: cTitle,
        labels: blk.chart.labels ?? [],
        series: blk.chart.series ?? [],
        ...(blk.chart.spotlightSeries !== undefined ? { spotlightSeries: blk.chart.spotlightSeries } : {}),
        colors: resolveChartSeriesPalette(theme.colors),
        textColor: fg,
        mutedColor: muted,
        bgColor: bg,
        borderColor: border,
        fontFace: theme.fontFamily,
        ...(blk.chart.dataLink ? { dataLink: blk.chart.dataLink } : {}),
        ...(blk.chart.sourceSheet ? { sourceSheet: blk.chart.sourceSheet } : {}),
        ...(blk.chart.sourceRange ? { sourceRange: blk.chart.sourceRange } : {}),
        ...(ctx?.editorial ? { editorialChart: true } : {}),
      });
      return;
    }

    if (blk.kind === "diagram" && blk.nodes && blk.nodes.length >= 2) {
      const titleH = blk.title ? 0.42 : 0.1;
      if (blk.title) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_dtitle_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x: x + padX,
          y: y + 0.1,
          w: w - padX * 2,
          h: 0.3,
          fontFace: theme.fontFamily,
          fontSizePt: 13,
          color: fg,
          bgColor: bg,
          bold: true,
          runs: [{ text: blk.title, bold: true }],
        });
      }
      elements.push(
        ...compileDiagramElements({
          slideId: slide.id,
          prefix: `forma_${slide.id}_canvas_d${idx + 1}_`,
          diagramType: blk.diagramType ?? "flow",
          variant: blk.diagramVariant,
          nodes: blk.nodes,
          edges: blk.edges ?? [],
          groups: blk.groups,
          bounds: { x: x + 0.12, y: y + titleH, w: w - 0.24, h: Math.max(0.8, h - titleH - 0.12) },
          theme: { ...theme, colors: { ...theme.colors, surface: bg, textPrimary: fg, textMuted: muted } },
          shape,
          targetGroup: "blocks",
        }),
      );
      return;
    }

    if (blk.kind === "vector" || blk.kind === "svg") {
      const defaultVecStroke = resolveAccessibleGraphicColor(
        style === "dark" ? theme.colors.accent : theme.colors.primary,
        bg,
        3.0,
      );
      elements.push(
        ...buildVectorBlockElements({
          slideId: slide.id,
          namePrefix: `forma_${slide.id}_canvas_vec_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}]`,
          morphKey: mKey,
          x,
          y,
          w,
          h,
          title: blk.title,
          icon: blk.icon,
          svgPath: blk.svgPath,
          paths: blk.paths,
          viewBox: blk.viewBox,
          viewBoxW: blk.viewBoxW,
          viewBoxH: blk.viewBoxH,
          layers: blk.layers,
          theme,
          bgColor: bg,
          fgColor: fg,
          defaultStrokeColor: defaultVecStroke,
        }),
      );
      return;
    }

    if (blk.kind === "table" && blk.columns && blk.rows) {
      let hiIdx: number | undefined;
      if (typeof blk.highlightColumn === "number") hiIdx = blk.highlightColumn;
      else if (typeof blk.highlightColumn === "string") {
        const found = blk.columns.findIndex((c) => c.toLowerCase().includes(blk.highlightColumn!.toString().toLowerCase()));
        if (found >= 0) hiIdx = found;
      }
      elements.push({
        kind: "table",
        name: `forma_${slide.id}_canvas_tbl_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].rows`,
        morphKey: mKey ? `${mKey}_tbl` : undefined,
        x: x + 0.1,
        y: y + 0.1,
        w: Math.max(1.2, w - 0.2),
        h: Math.max(0.8, h - 0.2),
        fontFace: theme.fontFamily,
        fontSizePt: Math.min(13, theme.typeScalePt.bodyMin),
        headerBg: safePrimary,
        headerColor: pickContrastOn(safePrimary, "#FFFFFF"),
        rowBg: theme.colors.surface,
        altRowBg: theme.colors.background,
        textColor: theme.colors.textPrimary,
        borderColor: border,
        accentColor: theme.colors.accent,
        headers: blk.columns,
        rows: blk.rows.map((r) => [r.label, ...r.values]),
        ...(hiIdx !== undefined ? { highlightColIdx: hiIdx } : {}),
      });
      return;
    }

    if (blk.kind === "metric") {
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_canvas_mlbl_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: x + padX,
        y: y + 0.14,
        w: w - padX * 2,
        h: 0.34,
        fontFace: monoFont(theme),
        fontSizePt: 11,
        minFontSizePt: 9.5,
        color: muted,
        bgColor: bg,
        bold: true,
        runs: [{ text: (blk.label ?? blk.title ?? "METRIC").toUpperCase(), bold: true }],
      });
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_canvas_mval_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].value`,
        morphKey: mKey ? `${mKey}_val` : undefined,
        x: x + padX,
        y: y + 0.48,
        w: w - padX * 2,
        h: Math.max(0.55, h - (blk.delta ? 0.92 : 0.58)),
        fontFace: displayFont(theme),
        fontSizePt: blk.fontSizePt ?? (rs >= 3 ? 48 : 34),
        minFontSizePt: 20,
        color: style === "dark" ? "#FAF9F6" : idx === 0 ? accentClr : fg,
        bgColor: bg,
        bold: true,
        valign: "middle",
        runs: [{ text: blk.value ?? "—", bold: true }],
      });
      if (blk.delta) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_mdelta_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].delta`,
          x: x + padX,
          y: y + h - 0.4,
          w: w - padX * 2,
          h: 0.3,
          fontFace: theme.fontFamily,
          fontSizePt: 11.5,
          minFontSizePt: 9.5,
          color: accentClr,
          bgColor: bg,
          bold: true,
          runs: [{ text: blk.delta, bold: true }],
        });
      }
      return;
    }

    if (blk.kind === "sparkline") {
      const vals = blk.values && blk.values.length >= 2 ? blk.values : [2, 3.2, 4.1, 5.4, 6.8];
      if (blk.title || blk.label) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_spklbl_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x: x + padX,
          y: y + 0.12,
          w: w - padX * 2,
          h: 0.3,
          fontFace: monoFont(theme),
          fontSizePt: 10.5,
          minFontSizePt: 9,
          color: muted,
          bgColor: bg,
          bold: true,
          runs: [{ text: (blk.title ?? blk.label ?? "").toUpperCase(), bold: true }],
        });
      }
      const barY = y + 0.48;
      const barH = Math.max(0.4, h - 0.62);
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals);
      const span = Math.max(1e-6, maxV - minV);
      const bGap = 0.05;
      const bw = Math.max(0.06, (w - padX * 2 - bGap * (vals.length - 1)) / vals.length);
      vals.forEach((v, bi) => {
        const bh = Math.max(0.1, barH * (0.25 + 0.75 * ((v - minV) / span)));
        elements.push({
          kind: "rect",
          name: `forma_${slide.id}_canvas_spkb_${idx + 1}_${bi + 1}`,
          targetGroup: "blocks",
          x: x + padX + bi * (bw + bGap),
          y: barY + (barH - bh),
          w: bw,
          h: bh,
          fill: bi === vals.length - 1 ? theme.colors.accent : safePrimary,
          radiusIn: 0.03,
        });
      });
      return;
    }

    if (blk.kind === "progress-bar") {
      const pct = Math.max(0, Math.min(1, (blk.progress ?? 0.75) / (blk.max ?? 1)));
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_canvas_prglbl_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: x + padX,
        y: y + 0.14,
        w: w - padX * 2,
        h: 0.34,
        fontFace: theme.fontFamily,
        fontSizePt: 12.5,
        minFontSizePt: 10,
        color: fg,
        bgColor: bg,
        bold: true,
        runs: [{ text: `${blk.label ?? blk.title ?? "Progress"}  ·  ${blk.value ?? `${Math.round(pct * 100)}%`}`, bold: true }],
      });
      const tw = Math.max(0.6, w - padX * 2);
      const ty = y + Math.max(0.54, h * 0.55);
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_prgtrk_${idx + 1}`,
        targetGroup: "blocks",
        x: x + padX,
        y: ty,
        w: tw,
        h: 0.18,
        fill: border,
        radiusIn: 0.09,
      });
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_canvas_prgfil_${idx + 1}`,
        targetGroup: "blocks",
        x: x + padX,
        y: ty,
        w: Math.max(0.14, tw * pct),
        h: 0.18,
        fill: theme.colors.accent,
        radiusIn: 0.09,
      });
      return;
    }

    if (blk.kind === "stat-row") {
      const stats = blk.stats && blk.stats.length > 0 ? blk.stats : [{ label: blk.label ?? "Metric", value: blk.value ?? "—" }];
      const sw = (w - padX * 2) / stats.length;
      stats.forEach((st, si) => {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_canvas_sr_${idx + 1}_${si}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].stats[${si}].value`,
          x: x + padX + si * sw,
          y: y + 0.12,
          w: Math.max(0.4, sw - 0.1),
          h: Math.max(0.45, h - 0.24),
          fontFace: displayFont(theme),
          fontSizePt: 26,
          minFontSizePt: 16,
          color: st.accent ? accentClr : fg,
          bgColor: bg,
          bold: true,
          valign: "middle",
          runs: [
            { text: st.label.toUpperCase(), bold: true, breakLine: true, fontSizePt: 10, color: muted },
            { text: st.value, bold: true },
          ],
        });
      });
      return;
    }

    // Default: bullets / callout
    const runs: TextRunSpec[] = [];
    if (blk.title) {
      runs.push({
        text: blk.title,
        bold: true,
        breakLine: Boolean(blk.body || (blk.items && blk.items.length > 0)),
        color: fg,
        fontSizePt: 14,
      });
    }
    if (blk.items && blk.items.length > 0) {
      blk.items.forEach((it, ii) => {
        runs.push({ text: it, bullet: true, breakLine: ii < blk.items!.length - 1, color: fg });
      });
    } else if (blk.body) {
      runs.push({ text: blk.body, color: fg });
    }
    if (runs.length === 0) runs.push({ text: blk.label ?? "Block", color: fg });

    let iconOffsetX = 0;
    if (blk.icon) {
      const ico = resolveLucideIcon(blk.icon);
      elements.push({
        kind: "svg",
        name: `forma_${slide.id}_canvas_ico_${idx + 1}`,
        targetGroup: "blocks",
        x: x + padX,
        y: y + 0.16,
        w: 0.28,
        h: 0.28,
        viewBox: 24,
        paths: ico.paths,
        color: style === "dark" ? "#F87171" : safePrimary,
        iconName: ico.name,
      });
      iconOffsetX = 0.36;
    }
    elements.push({
      kind: "text",
      name: `forma_${slide.id}_canvas_body_${idx + 1}`,
      targetGroup: "blocks",
      slotPath: `blocks[${idx}]`,
      morphKey: mKey ? `${mKey}_body` : undefined,
      x: x + padX + iconOffsetX,
      y: y + 0.14,
      w: Math.max(0.5, w - padX * 2 - iconOffsetX),
      h: Math.max(0.35, h - 0.28),
      fontFace: theme.fontFamily,
      fontSizePt: blk.fontSizePt ?? Math.min(16, theme.typeScalePt.body),
      minFontSizePt: 10.5,
      color: fg,
      bgColor: bg,
      valign: "top",
      lineSpacingMultiple: 1.18,
      ...(blk.items && blk.items.length > 0 ? { paraSpaceBeforePt: 5 } : {}),
      runs,
    });
  });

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
  "canvas": compileCanvasSlide,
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
    autoDarkPacing?: boolean;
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
  const surfaceMode = slide.surfaceMode;
  const wantPacedDark = Boolean(options?.autoDarkPacing || combo?.pacingRules.alternatingDarkLight);
  let resolvedTheme: ThemeTokens;
  if (slide.lockedByHuman && slide.lockedTheme) {
    resolvedTheme = slide.lockedTheme;
  } else if (isComboOwnedTheme && combo) {
    resolvedTheme = getSlideThemeForCombo(combo, options?.slideIndex ?? 0, slide.archetype === "title", {
      surfaceMode,
      autoDarkPacing: options?.autoDarkPacing,
      archetype: slide.archetype,
    });
  } else if ((surfaceMode === "dark" || (surfaceMode !== "light" && wantPacedDark)) && combo) {
    const comboBase = getSlideThemeForCombo(combo, options?.slideIndex ?? 0, slide.archetype === "title", {
      surfaceMode,
      autoDarkPacing: options?.autoDarkPacing,
      archetype: slide.archetype,
    });
    const switchedDark = isDarkHex(comboBase.colors.background) && !isDarkHex(theme.colors.background);
    if (switchedDark) {
      resolvedTheme = {
        ...comboBase,
        fontFamily: theme.fontFamily,
        fontFamilyDisplay: theme.fontFamilyDisplay ?? comboBase.fontFamilyDisplay,
        fontFamilyMono: theme.fontFamilyMono ?? comboBase.fontFamilyMono,
        typeScalePt: { ...comboBase.typeScalePt, ...theme.typeScalePt },
        colors: {
          ...comboBase.colors,
          accent: theme.colors.accent,
        },
      };
    } else {
      resolvedTheme = theme;
    }
  } else if (surfaceMode === "dark" && !isDarkHex(theme.colors.background)) {
    resolvedTheme = {
      ...theme,
      colors: {
        ...theme.colors,
        background: "#111214",
        surface: "#1B1C20",
        textPrimary: "#FAF9F6",
        textMuted: "#A1A1AA",
        border: "#2E3038",
      },
    };
  } else {
    resolvedTheme = theme;
  }
  const resolvedStyleVersion =
    slide.lockedByHuman && slide.lockedStyleVersion
      ? slide.lockedStyleVersion
      : options?.styleVersion;

  const isEditorial = resolvedStyleVersion === "editorial";
  const hasSub = Boolean(slide.subheadline && slide.subheadline.trim().length > 0);
  const hasFootnote = Boolean(slide.sourceFootnote && slide.sourceFootnote.trim().length > 0);
  const ctx: EditorialCompileContext = {
    editorial: isEditorial,
    slideIndex: options?.slideIndex ?? 0,
    totalSlides: options?.totalSlides ?? 1,
    deckTitle: options?.deckTitle ?? "",
    shape: combo?.shapeLanguage,
    subheadline: slide.subheadline,
    sourceFootnote: slide.sourceFootnote,
    cardStyle: slide.cardStyle,
    ...(hasSub ? { contentTopY: isEditorial ? 1.66 : 1.52 } : {}),
    ...(hasFootnote ? { contentBottomY: 6.66 } : {}),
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
