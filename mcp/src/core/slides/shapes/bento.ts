import type { ComboShapeLanguage } from "../combos/index.js";
import type { CompiledElement, TextRunSpec } from "../archetypes.js";
import {
  resolveAccentTextColor,
  resolveAccessibleGraphicColor,
  resolveChartSeriesPalette,
  resolveThemeBorderColor,
} from "../contrast.js";
import type { DiagramType, NativeSlide, ThemeTokens } from "../schema.js";
import {
  compileDiagramElements,
  type DiagramEdgeInput,
  type DiagramNodeInput,
} from "./diagrams.js";
import { resolveLucideIcon } from "./lucide.js";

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
  icon?: string;
  svgPath?: string;
  attribution?: string;
  morphKey?: string;
  diagramType?: DiagramType;
  nodes?: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
  chart?: {
    type: "bar" | "line";
    title?: string;
    labels?: string[];
    series?: Array<{ name: string; values: number[] }>;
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
  options?: { editorial?: boolean },
): CompiledElement[] {
  const s = slide.slots as { heading: string; blocks: BentoBlockInput[] };
  const elements: CompiledElement[] = [];
  const editorial = options?.editorial === true;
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

  const rects = resolveCollisions(
    s.blocks.map((b, idx) => ({
      id: b.id ?? `b${idx + 1}`,
      colSpan: b.colSpan ?? 6,
      rowSpan: b.rowSpan ?? 1,
    })),
    editorial ? { x: 0.7, y: 1.6, w: 11.933, h: 5.18 } : undefined,
  );

  s.blocks.forEach((blk, idx) => {
    const box = rects[idx];
    const { x, y, w, h } = box;
    const mKey = blk.morphKey;
    const cardName = `forma_${slide.id}_bento_card_${idx + 1}`;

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
      fill: idx % 2 === 0 ? safePrimaryOnSurface : theme.colors.accent,
    });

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
          bgColor: theme.colors.surface,
          bold: true,
          runs: [{ text: blk.title, bold: true }],
        });
      }
      const diagEls = compileDiagramElements({
        slideId: slide.id,
        prefix: `forma_${slide.id}_bento_d${idx + 1}_`,
        diagramType: blk.diagramType ?? "flow",
        nodes: blk.nodes,
        edges: blk.edges ?? [],
        bounds: { x: x + 0.16, y: y + titleH, w: w - 0.32, h: Math.max(0.8, h - titleH - 0.14) },
        theme,
        shape,
        targetGroup: "blocks",
      });
      elements.push(...diagEls);
      return;
    }

    if (blk.kind === "svg") {
      if (blk.svgPath) {
        elements.push({
          kind: "svg",
          name: `forma_${slide.id}_bento_svg_${idx + 1}`,
          targetGroup: "blocks",
          morphKey: mKey ? `${mKey}_svg` : undefined,
          x: x + w / 2 - Math.min(1.4, w - 0.5) / 2,
          y: y + h / 2 - Math.min(1.4, h - 0.5) / 2,
          w: Math.min(1.4, w - 0.5),
          h: Math.min(1.4, h - 0.5),
          viewBox: 24,
          paths: [blk.svgPath],
          color: resolveAccessibleGraphicColor(theme.colors.primary, theme.colors.surface, 3.0),
        });
        return;
      }
      const ico = resolveLucideIcon(blk.icon ?? blk.title ?? "sparkles");
      const sz = Math.min(1.1, w - 0.5, h - 0.6);
      elements.push({
        kind: "svg",
        name: `forma_${slide.id}_bento_icon_${idx + 1}`,
        targetGroup: "blocks",
        morphKey: mKey ? `${mKey}_icon` : undefined,
        x: x + w / 2 - sz / 2,
        y: y + 0.3,
        w: sz,
        h: sz,
        viewBox: 24,
        paths: ico.paths,
        color: theme.colors.primary,
        iconName: ico.name,
      });
      if (blk.title) {
        elements.push({
          kind: "text",
          name: `forma_${slide.id}_bento_svg_lbl_${idx + 1}`,
          targetGroup: "blocks",
          slotPath: `blocks[${idx}].title`,
          x: x + padX,
          y: y + h - 0.45,
          w: w - padX * 2,
          h: 0.36,
          fontFace: theme.fontFamily,
          fontSizePt: 13,
          color: theme.colors.textPrimary,
          bgColor: theme.colors.surface,
          align: "center",
          runs: [{ text: blk.title, bold: true }],
        });
      }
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
          bgColor: theme.colors.surface,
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
        ...(blk.chart.dataLink ? { dataLink: blk.chart.dataLink } : {}),
        ...(blk.chart.sourceSheet ? { sourceSheet: blk.chart.sourceSheet } : {}),
        ...(blk.chart.sourceRange ? { sourceRange: blk.chart.sourceRange } : {}),
        ...(editorial ? { editorialChart: true } : {}),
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
          bgColor: theme.colors.surface,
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
