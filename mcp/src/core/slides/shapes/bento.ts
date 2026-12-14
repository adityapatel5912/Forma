import type { ComboShapeLanguage } from "../combos/index.js";
import type { CompiledElement, TextRunSpec } from "../archetypes.js";
import {
  resolveAccentTextColor,
  resolveAccessibleGraphicColor,
  resolveChartSeriesPalette,
  resolveThemeBorderColor,
} from "../contrast.js";
import type { DiagramGroupSpec, DiagramType, NativeSlide, ThemeTokens, VectorLayerSpec } from "../schema.js";
import {
  compileDiagramElements,
  type DiagramEdgeInput,
  type DiagramNodeInput,
} from "./diagrams.js";
import { resolveLucideIcon } from "./lucide.js";
import { buildVectorBlockElements } from "./svg.js";

export interface BentoBoxRect {
  id: string;
  colSpan: number;
  rowSpan: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BentoBlockInput {
  id?: string;
  colSpan?: number;
  rowSpan?: number;
  kind?: string;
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
  imagePath?: string;
  icon?: string;
  svgPath?: string;
  paths?: string[];
  viewBox?: number;
  viewBoxW?: number;
  viewBoxH?: number;
  layers?: VectorLayerSpec[];
  attribution?: string;
  morphKey?: string;
  diagramType?: DiagramType;
  diagramVariant?: "flow" | "numbered-pillars" | "hub-and-spoke" | "layered-stack" | "swimlane" | "flywheel";
  nodes?: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
  groups?: DiagramGroupSpec[];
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

const GRID_STEP_IN = 8 / 72; // 8 pt grid

export function snapTo8PtGrid(inches: number): number {
  return Math.round(inches / GRID_STEP_IN) * GRID_STEP_IN;
}

function boxesOverlap(a: BentoBoxRect, b: BentoBoxRect): boolean {
  const eps = 0.01;
  return !(
    a.x + a.w - eps <= b.x ||
    b.x + b.w - eps <= a.x ||
    a.y + a.h - eps <= b.y ||
    b.y + b.h - eps <= a.y
  );
}

/**
 * Deterministically resolves any bounding-box collisions among Bento boxes
 * by packing onto a 12-column grid with dynamic row expansion and 8pt grid snapping.
 */
export function resolveCollisions(
  blocks: Array<{ id: string; colSpan: number; rowSpan: number }>,
  bounds = { x: 0.7, y: 1.65, w: 11.933, h: 5.25 },
  gap = 0.22,
): BentoBoxRect[] {
  const cols = 12;
  const colW = (bounds.w - gap * (cols - 1)) / cols;

  // Allocate occupancy grid dynamically across as many rows as needed
  const occupied: boolean[][] = [[], []].map(() => new Array<boolean>(cols).fill(false));
  const placements: Array<{ id: string; col: number; row: number; cs: number; rs: number }> = [];

  for (const blk of blocks) {
    const cs = ([3, 4, 6, 8, 12] as const).includes(blk.colSpan as 3 | 4 | 6 | 8 | 12)
      ? blk.colSpan
      : Math.min(12, Math.max(3, Math.round(blk.colSpan)));
    const rs = blk.rowSpan === 2 ? 2 : 1;

    let placed = false;
    let r = 0;
    while (!placed) {
      while (occupied.length < r + rs) {
        occupied.push(new Array<boolean>(cols).fill(false));
      }
      for (let c = 0; c <= cols - cs; c++) {
        let free = true;
        for (let rr = r; rr < r + rs; rr++) {
          for (let cc = c; cc < c + cs; cc++) {
            if (occupied[rr][cc]) {
              free = false;
              break;
            }
          }
          if (!free) break;
        }
        if (free) {
          for (let rr = r; rr < r + rs; rr++) {
            for (let cc = c; cc < c + cs; cc++) {
              occupied[rr][cc] = true;
            }
          }
          placements.push({ id: blk.id, col: c, row: r, cs, rs });
          placed = true;
          break;
        }
      }
      r++;
    }
  }

  const totalRows = Math.max(
    2,
    ...placements.map((p) => p.row + p.rs),
  );
  const rowH = (bounds.h - gap * (totalRows - 1)) / totalRows;

  const rects: BentoBoxRect[] = placements.map((p) => {
    const x = snapTo8PtGrid(bounds.x + p.col * (colW + gap));
    const y = snapTo8PtGrid(bounds.y + p.row * (rowH + gap));
    const right = snapTo8PtGrid(bounds.x + (p.col + p.cs) * colW + (p.col + p.cs - 1) * gap);
    const bottom = snapTo8PtGrid(bounds.y + (p.row + p.rs) * rowH + (p.row + p.rs - 1) * gap);
    return {
      id: p.id,
      colSpan: p.cs,
      rowSpan: p.rs,
      x,
      y,
      w: Math.max(0.5, right - x),
      h: Math.max(0.5, bottom - y),
    };
  });

  // Final safety pass: shrink overlapping edge by gap if rounding ever touched
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (boxesOverlap(rects[i], rects[j])) {
        if (rects[j].x > rects[i].x) {
          rects[i].w = Math.max(0.4, rects[j].x - rects[i].x - 0.04);
        } else if (rects[j].y > rects[i].y) {
          rects[i].h = Math.max(0.4, rects[j].y - rects[i].y - 0.04);
        }
      }
    }
  }

  return rects;
}

function bentoBorderColor(theme: ThemeTokens, shape?: ComboShapeLanguage): string {
  return resolveThemeBorderColor(theme.colors, shape?.borderColor);
}

function pickContrastColor(bgHex: string, preferred: string): string {
  const lum = (hex: string): number => {
    const clean = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((o) => {
      const s = Number.parseInt(clean.slice(o, o + 2), 16) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(bgHex);
  const l2 = lum(preferred);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  if (ratio >= 4.5) return preferred;
  return l1 > 0.35 ? "#0F172A" : "#FFFFFF";
}

export function compileBentoBlocks(
  slide: NativeSlide,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  options?: {
    editorial?: boolean;
    cardStyle?: "cards" | "hairline" | "borderless";
    topY?: number;
    bottomY?: number;
  },
): CompiledElement[] {
  const s = slide.slots as { heading: string; blocks: BentoBlockInput[] };
  const elements: CompiledElement[] = [];
  const editorial = options?.editorial === true;
  const cardStyle = options?.cardStyle ?? "cards";
  const radius = shape?.cardRadiusIn ?? 0.083;
  const border = resolveThemeBorderColor(theme.colors, shape?.borderColor);
  const strokeW = editorial ? 1.0 : (shape?.borderWidthPt ?? 0.75);
  const bodyFontPt = slide.layoutHints?.fontPt ?? Math.min(16, theme.typeScalePt.body);
  const padX = slide.layoutHints?.padTight ? 0.16 : editorial ? 0.2 : 0.24;
  const kpiPt = editorial
    ? theme.fontFamilyDisplay
      ? Math.max(44, theme.typeScalePt.kpi ?? 44)
      : Math.max(36, theme.typeScalePt.kpi ?? 40)
    : Math.min(34, theme.typeScalePt.display);
  const displayFont = theme.fontFamilyDisplay ?? theme.fontFamily;
  const accentTextOnSurface = theme.colors.accentText ?? theme.colors.accent;
  const safePrimaryOnSurface = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0);

  const boundsTop = options?.topY ?? (editorial ? 1.6 : 1.65);
  const boundsH = options?.bottomY ? Math.max(3.6, options.bottomY - boundsTop) : (editorial ? 5.18 : 5.25);
  const rects = resolveCollisions(
    s.blocks.map((b, idx) => ({
      id: b.id ?? `b${idx + 1}`,
      colSpan: b.colSpan ?? 6,
      rowSpan: b.rowSpan ?? 1,
    })),
    editorial || options?.topY || options?.bottomY ? { x: 0.7, y: boundsTop, w: 11.933, h: boundsH } : undefined,
  );

  const cardSurface = cardStyle === "cards" ? theme.colors.surface : theme.colors.background;

  s.blocks.forEach((blk, idx) => {
    const box = rects[idx];
    const { x, y, w, h } = box;
    const mKey = blk.morphKey;
    const cardName = `forma_${slide.id}_bento_card_${idx + 1}`;
    const barColor = idx % 2 === 0 ? safePrimaryOnSurface : theme.colors.accent;

    if (cardStyle === "hairline") {
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_bar_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y,
        w,
        h: 0,
        fill: barColor,
        stroke: barColor,
        strokeWidthPt: 1.25,
        shapePreset: "line",
      });
      elements.push({
        kind: "rect",
        name: cardName,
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
    } else if (cardStyle === "borderless") {
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_bar_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y,
        w: Math.min(w, 0.75),
        h: editorial ? 0.045 : (shape?.accentBarHeightIn ?? 0.045),
        fill: barColor,
      });
    } else {
      elements.push({
        kind: "rect",
        name: cardName,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_card` : undefined,
        x,
        y,
        w,
        h,
        fill: theme.colors.surface,
        stroke: border,
        strokeWidthPt: strokeW,
        radiusIn: radius,
      });

      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_bar_${idx + 1}`,
        targetGroup: "blocks",
        x,
        y,
        w,
        h: editorial ? 0.06 : (shape?.accentBarHeightIn ?? 0.045),
        fill: barColor,
      });
    }

    if (blk.kind === "diagram" && blk.nodes && blk.nodes.length >= 2) {
      const titleH = blk.title ? 0.48 : 0.14;
      if (blk.title) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_diag_title_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x: x + padX,
          y: y + 0.14,
          w: w - padX * 2,
          h: 0.34,
          fontFace: theme.fontFamily,
          fontSizePt: 14,
          minFontSizePt: 11,
          color: pickContrastColor(theme.colors.surface, theme.colors.primary),
          bgColor: cardSurface,
          bold: true,
          runs: [{ text: blk.title, bold: true }],
        });
      }
      const diagEls = compileDiagramElements({
        slideId: slide.id,
        prefix: `forma_${slide.id}_bento_d${idx + 1}_`,
        diagramType: blk.diagramType ?? "flow",
        variant: blk.diagramVariant,
        nodes: blk.nodes,
        edges: blk.edges ?? [],
        groups: blk.groups,
        bounds: { x: x + 0.16, y: y + titleH, w: w - 0.32, h: Math.max(0.8, h - titleH - 0.14) },
        theme,
        shape,
        targetGroup: "blocks",
      });
      elements.push(...diagEls);
      return;
    }

    if (blk.kind === "svg" || blk.kind === "vector") {
      elements.push(
        ...buildVectorBlockElements({
          slideId: slide.id,
          namePrefix: `forma_${slide.id}_bento_vec_${idx + 1}`,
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
          bgColor: cardSurface,
          fgColor: theme.colors.textPrimary,
          defaultStrokeColor: safePrimaryOnSurface,
        }),
      );
      return;
    }

    if (blk.kind === "chart" && blk.chart) {
      const cTitle = blk.chart.title ?? blk.title;
      if (cTitle) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_title_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          morphKey: mKey ? `${mKey}_title` : undefined,
          x: x + 0.2,
          y: y + 0.14,
          w: w - 0.4,
          h: 0.34,
          fontFace: theme.fontFamily,
          fontSizePt: 13,
          color: theme.colors.textMuted,
          bgColor: cardSurface,
          bold: true,
          align: "left",
          valign: "middle",
          runs: [{ text: cTitle }],
        });
      }
      elements.push({
        kind: "chart",
        name: `forma_${slide.id}_bento_chart_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].chart`,
        morphKey: mKey ? `${mKey}_chart` : undefined,
        x: x + 0.16,
        y: cTitle ? y + 0.56 : y + 0.14,
        w: w - 0.32,
        h: cTitle ? Math.max(1.0, h - 0.68) : h - 0.28,
        chartType: blk.chart.type,
        title: cTitle,
        labels: blk.chart.labels ?? [],
        series: blk.chart.series ?? [],
        colors: resolveChartSeriesPalette(theme.colors),
        textColor: theme.colors.textPrimary,
        mutedColor: theme.colors.textMuted,
        bgColor: theme.colors.surface,
        borderColor: border,
        fontFace: theme.fontFamily,
        ...(blk.chart.spotlightSeries !== undefined ? { spotlightSeries: blk.chart.spotlightSeries } : {}),
        ...(blk.chart.dataLink ? { dataLink: blk.chart.dataLink } : {}),
        ...(blk.chart.sourceSheet ? { sourceSheet: blk.chart.sourceSheet } : {}),
        ...(blk.chart.sourceRange ? { sourceRange: blk.chart.sourceRange } : {}),
        ...(editorial ? { editorialChart: true } : {}),
      });
      return;
    }

    if (blk.kind === "divider") {
      // Remove default card box if cardStyle was "cards" — replace with clean full-width hairline divider
      elements.splice(elements.length - (cardStyle === "cards" ? 2 : cardStyle === "hairline" ? 2 : 1));
      const divColor = resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.background, 3.0);
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_divider_${idx + 1}`,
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
          name: `forma_${slide.id}_bento_divider_lbl_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x,
          y: y + 0.08,
          w,
          h: Math.max(0.32, h / 2 - 0.1),
          fontFace: theme.fontFamilyMono ?? theme.fontFamily,
          fontSizePt: 11,
          minFontSizePt: 9.5,
          color: divColor,
          bgColor: theme.colors.background,
          bold: true,
          align: "left",
          valign: "bottom",
          runs: [{ text: (blk.title ?? blk.label ?? "").toUpperCase(), bold: true }],
        });
      }
      return;
    }

    if (blk.kind === "pill") {
      elements.splice(elements.length - (cardStyle === "cards" ? 2 : cardStyle === "hairline" ? 2 : 1));
      const pillFill = resolveAccessibleGraphicColor(theme.colors.accent, theme.colors.background, 3.0);
      const pillText = pickContrastColor(pillFill, "#FFFFFF");
      const pillH = Math.min(0.56, Math.max(0.36, h * 0.48));
      const pillY = y + (h - pillH) / 2;
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_pill_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_pill` : undefined,
        x,
        y: pillY,
        w,
        h: pillH,
        fill: pillFill,
        radiusIn: 0.25,
      });
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_pill_txt_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: x + 0.12,
        y: pillY,
        w: Math.max(0.4, w - 0.24),
        h: pillH,
        fontFace: theme.fontFamilyMono ?? theme.fontFamily,
        fontSizePt: 11.5,
        minFontSizePt: 9.5,
        color: pillText,
        bgColor: pillFill,
        bold: true,
        align: "center",
        valign: "middle",
        runs: [{ text: (blk.label ?? blk.title ?? blk.value ?? "TAG").toUpperCase(), bold: true }],
      });
      return;
    }

    if (blk.kind === "image" && blk.imagePath) {
      elements.push({
        kind: "image",
        name: `forma_${slide.id}_bento_img_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_img` : undefined,
        x: x + 0.12,
        y: y + 0.14,
        w: Math.max(0.5, w - 0.24),
        h: Math.max(0.5, h - 0.28),
        imagePath: blk.imagePath,
      });
      return;
    }

    if (blk.kind === "sparkline") {
      const vals = blk.values && blk.values.length >= 2 ? blk.values : [2, 3.1, 2.8, 4.2, 5.1, 6.4];
      const titleText = blk.title ?? blk.label ?? "Trend";
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_spark_lbl_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].title`,
        x: x + padX,
        y: y + 0.16,
        w: w - padX * 2,
        h: 0.34,
        fontFace: theme.fontFamily,
        fontSizePt: 12,
        minFontSizePt: 10,
        color: theme.colors.textMuted,
        bgColor: cardSurface,
        bold: true,
        runs: [{ text: titleText.toUpperCase(), bold: true }],
      });
      if (blk.value) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_spark_val_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].value`,
          x: x + padX,
          y: y + 0.48,
          w: w - padX * 2,
          h: 0.56,
          fontFace: displayFont,
          fontSizePt: Math.min(32, kpiPt),
          minFontSizePt: 18,
          color: theme.colors.textPrimary,
          bgColor: cardSurface,
          bold: true,
          runs: [{ text: blk.value, bold: true }],
        });
      }
      const barZoneY = blk.value ? y + 1.12 : y + 0.6;
      const barZoneH = Math.max(0.45, y + h - barZoneY - 0.2);
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals);
      const span = Math.max(1e-6, maxV - minV);
      const barGap = 0.06;
      const barW = Math.max(0.08, (w - padX * 2 - barGap * (vals.length - 1)) / vals.length);
      vals.forEach((v, bi) => {
        const norm = (v - minV) / span;
        const bh = Math.max(0.12, barZoneH * (0.25 + 0.75 * norm));
        const isLast = bi === vals.length - 1;
        elements.push({
          kind: "rect",
          name: `forma_${slide.id}_bento_spark_b_${idx + 1}_${bi + 1}`,
          targetGroup: "blocks",
          x: x + padX + bi * (barW + barGap),
          y: barZoneY + (barZoneH - bh),
          w: barW,
          h: bh,
          fill: isLast ? theme.colors.accent : safePrimaryOnSurface,
          radiusIn: 0.03,
        });
      });
      return;
    }

    if (blk.kind === "progress-bar") {
      const pct = Math.max(0, Math.min(1, (blk.progress ?? 0.75) / (blk.max ?? 1)));
      const label = blk.label ?? blk.title ?? "Completion";
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_prog_lbl_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: x + padX,
        y: y + 0.2,
        w: Math.max(0.8, (w - padX * 2) * 0.68),
        h: 0.4,
        fontFace: theme.fontFamily,
        fontSizePt: 13,
        minFontSizePt: 10.5,
        color: theme.colors.textPrimary,
        bgColor: cardSurface,
        bold: true,
        runs: [{ text: label, bold: true }],
      });
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_prog_val_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].value`,
        x: x + padX + (w - padX * 2) * 0.68,
        y: y + 0.2,
        w: (w - padX * 2) * 0.32,
        h: 0.4,
        fontFace: displayFont,
        fontSizePt: 18,
        minFontSizePt: 12,
        color: accentTextOnSurface,
        bgColor: cardSurface,
        bold: true,
        align: "right",
        runs: [{ text: blk.value ?? `${Math.round(pct * 100)}%`, bold: true }],
      });
      const trackY = y + Math.max(0.75, h * 0.56);
      const trackW = Math.max(0.8, w - padX * 2);
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_prog_track_${idx + 1}`,
        targetGroup: "blocks",
        x: x + padX,
        y: trackY,
        w: trackW,
        h: 0.22,
        fill: border,
        radiusIn: 0.1,
      });
      elements.push({
        kind: "rect",
        name: `forma_${slide.id}_bento_prog_fill_${idx + 1}`,
        targetGroup: "blocks",
        x: x + padX,
        y: trackY,
        w: Math.max(0.18, trackW * pct),
        h: 0.22,
        fill: theme.colors.accent,
        radiusIn: 0.1,
      });
      return;
    }

    if (blk.kind === "stat-row") {
      const stats = blk.stats && blk.stats.length > 0
        ? blk.stats
        : [{ label: blk.label ?? "Metric", value: blk.value ?? "—", delta: blk.delta }];
      const segW = (w - padX * 2) / stats.length;
      stats.forEach((st, si) => {
        const sx = x + padX + si * segW;
        if (si > 0) {
          elements.push({
            kind: "rect",
            name: `forma_${slide.id}_bento_sr_div_${idx + 1}_${si}`,
            targetGroup: "blocks",
            x: sx - 0.08,
            y: y + 0.22,
            w: 0,
            h: Math.max(0.4, h - 0.44),
            fill: border,
            stroke: border,
            strokeWidthPt: 0.75,
            shapePreset: "line",
          });
        }
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_sr_lbl_${idx + 1}_${si}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].stats[${si}].label`,
          x: sx + 0.04,
          y: y + 0.2,
          w: Math.max(0.5, segW - 0.16),
          h: 0.34,
          fontFace: theme.fontFamily,
          fontSizePt: 11,
          minFontSizePt: 9.5,
          color: theme.colors.textMuted,
          bgColor: cardSurface,
          bold: true,
          runs: [{ text: st.label.toUpperCase(), bold: true }],
        });
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_sr_val_${idx + 1}_${si}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].stats[${si}].value`,
          x: sx + 0.04,
          y: y + 0.56,
          w: Math.max(0.5, segW - 0.16),
          h: Math.max(0.55, h - 0.78),
          fontFace: displayFont,
          fontSizePt: Math.min(34, kpiPt),
          minFontSizePt: 18,
          color: st.accent ? accentTextOnSurface : theme.colors.textPrimary,
          bgColor: cardSurface,
          bold: true,
          valign: "middle",
          runs: [{ text: st.value, bold: true }],
        });
      });
      return;
    }

    let contentX = x + padX;
    let contentW = w - padX * 2;
    if (blk.icon) {
      const ico = resolveLucideIcon(blk.icon);
      elements.push({
        kind: "svg",
        name: `forma_${slide.id}_bento_icon_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_icon` : undefined,
        x: x + padX,
        y: y + 0.2,
        w: 0.32,
        h: 0.32,
        viewBox: 24,
        paths: ico.paths,
        color: idx % 2 === 0 ? safePrimaryOnSurface : theme.colors.accent,
        iconName: ico.name,
      });
      contentX = x + padX + 0.42;
      contentW = Math.max(0.8, w - padX * 2 - 0.42);
    }

    if (blk.kind === "metric") {
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_label_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].label`,
        x: contentX,
        y: y + 0.18,
        w: contentW,
        h: editorial ? 0.42 : 0.4,
        fontFace: theme.fontFamily,
        fontSizePt: editorial ? 12 : 13,
        minFontSizePt: 10,
        color: editorial ? "#6E6E73" : theme.colors.textMuted,
        bgColor: theme.colors.surface,
        bold: editorial ? true : undefined,
        ...(editorial ? { marginIn: [0.14, 0.18, 0.14, 0.18] as [number, number, number, number] } : {}),
        runs: [{ text: editorial ? (blk.label ?? blk.title ?? "Metric").toUpperCase() : (blk.label ?? blk.title ?? "Metric"), bold: editorial }],
      });
      elements.push({
        kind: "text",
        name: `forma_${slide.id}_bento_value_${idx + 1}`,
        targetGroup: "blocks",
        slotPath: `blocks[${idx}].value`,
        morphKey: mKey ? `${mKey}_val` : undefined,
        x: x + padX,
        y: editorial ? y + 0.64 : y + 0.65,
        w: w - padX * 2,
        h: Math.max(0.75, h - (editorial ? 1.18 : 1.25)),
        fontFace: displayFont,
        fontSizePt: kpiPt,
        minFontSizePt: 20,
        color: idx === 0 && editorial ? accentTextOnSurface : theme.colors.textPrimary,
        bgColor: theme.colors.surface,
        bold: true,
        valign: "middle",
        ...(editorial ? { marginIn: [0.14, 0.18, 0.14, 0.18] as [number, number, number, number] } : {}),
        runs: [{ text: blk.value ?? "—", bold: true }],
      });
      if (blk.delta) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_delta_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].delta`,
          x: x + padX,
          y: y + h - 0.52,
          w: w - padX * 2,
          h: 0.38,
          fontFace: theme.fontFamily,
          fontSizePt: 12,
          minFontSizePt: 10,
          color: accentTextOnSurface,
          bgColor: cardSurface,
          bold: true,
          runs: [{ text: blk.delta, bold: true }],
        });
      }
      return;
    }

    const runs: TextRunSpec[] = [];
    const looksLikeKpiBody =
      editorial &&
      blk.kind === "callout" &&
      typeof blk.body === "string" &&
      !blk.items &&
      (/^\s*(\$[\d.,]+|\d+(\.\d+)?[%x])/.test(blk.body) || blk.body.trim().length <= 16);
    if (blk.title) {
      runs.push({
        text: editorial ? blk.title.toUpperCase() : blk.title,
        bold: true,
        breakLine: Boolean(blk.body || (blk.items && blk.items.length > 0)),
        color: editorial
          ? "#6E6E73"
          : pickContrastColor(theme.colors.surface, theme.colors.primary),
        ...(editorial ? { fontSizePt: 12 } : {}),
      });
    }
    if (blk.items && blk.items.length > 0) {
      blk.items.forEach((item, iIdx) => {
        runs.push({
          text: item,
          bullet: true,
          breakLine: iIdx < blk.items!.length - 1,
          color: theme.colors.textPrimary,
        });
      });
    } else if (blk.body) {
      runs.push({
        text: blk.kind === "quote" ? `“${blk.body}”` : blk.body,
        color: idx === 0 && looksLikeKpiBody ? accentTextOnSurface : theme.colors.textPrimary,
        ...(looksLikeKpiBody ? { bold: true, fontSizePt: Math.min(44, kpiPt) } : {}),
      });
    }
    if (blk.attribution) {
      runs.push({ text: `— ${blk.attribution}`, bold: true, color: theme.colors.textMuted });
    }
    if (runs.length === 0) runs.push({ text: blk.label ?? "Block" });

    elements.push({
      kind: "text",
      name: `forma_${slide.id}_bento_body_${idx + 1}`,
      targetGroup: "blocks",
      slotPath: `blocks[${idx}]`,
      morphKey: mKey ? `${mKey}_body` : undefined,
      x: x + padX,
      y: blk.icon ? y + 0.6 : y + 0.18,
      w: w - padX * 2,
      h: Math.max(0.45, h - (blk.icon ? 0.76 : 0.34)),
      fontFace: theme.fontFamily,
      fontSizePt: bodyFontPt,
      minFontSizePt: 11,
      color: theme.colors.textPrimary,
      bgColor: theme.colors.surface,
      italic: blk.kind === "quote",
      valign: looksLikeKpiBody ? "middle" : "top",
      ...(editorial ? { marginIn: [0.14, 0.18, 0.14, 0.18] as [number, number, number, number] } : {}),
      lineSpacingMultiple: slide.layoutHints?.lineSpacing ?? 1.15,
      ...(blk.items && blk.items.length > 0 ? { paraSpaceBeforePt: 7 } : {}),
      runs,
    });
  });

  return elements;
}
