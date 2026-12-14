import { colIndexToLetter, letterToColIndex, parseCellRef, rectsOverlap, type SheetRect } from "./a1.js";
import type { SheetComboPreset } from "./combos.js";
import type { Block, ChartAnchor, NativeSheet } from "./schema.js";

/**
 * Occupied cell-grid bounding box solver for Forma Sheets.
 *
 * Ensures `kpi-banner`, `assumptions`, `table`, and `chart` blocks snap cleanly
 * with 1-row / 1-column visual gutters and zero overlapping objects.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type CellBox = SheetRect;

export const DEFAULT_ASSUMPTION_HEADERS = ["Assumption", "Value", "Unit"];

export interface PlacedKpiBlock {
  kind: "kpi-banner";
  blockIndex: number;
  rect: SheetRect;
  box: SheetRect;
  items: Array<{ col: number; colEnd: number; labelRow: number; valueRow: number; deltaRow?: number }>;
}

export interface PlacedAssumptionsBlock {
  kind: "assumptions";
  blockIndex: number;
  rect: SheetRect;
  box: SheetRect;
  headerRow: number;
  /** Resolved header labels (defaults + `extraColumns`). */
  headers: string[];
  /** Column letters for every header cell, in order. */
  colLetters: string[];
  rows: Array<{
    key: string;
    row: number;
    labelCell: string;
    valueCell: string;
    unitCell: string;
    /** Cells for each `extraColumns` entry, aligned with `colLetters[3..]`. */
    extraCells: string[];
  }>;
}

export interface PlacedTableBlock {
  kind: "table";
  blockIndex: number;
  name: string;
  rect: SheetRect;
  box: SheetRect;
  headerRow: number;
  firstDataRow: number;
  lastDataRow: number;
  summaryRow?: number;
  colLetters: string[];
}

export interface PlacedChartBlock {
  kind: "chart";
  blockIndex: number;
  rect: SheetRect;
  box: SheetRect;
  anchor: string;
  movedFrom?: string;
}

export interface PlacedConditionalBlock {
  kind: "conditionalRules";
  blockIndex: number;
}

export type PlacedBlock =
  | PlacedKpiBlock
  | PlacedAssumptionsBlock
  | PlacedTableBlock
  | PlacedChartBlock
  | PlacedConditionalBlock;

export interface SheetLayout {
  sheetName: string;
  bannerTitle?: string;
  bannerSubtitle?: string;
  bannerTitleRow?: number;
  bannerSubtitleRow?: number;
  bannerSpanCols?: number;
  blocks: PlacedBlock[];
  freezeCell: string;
  printArea: string;
  maxRow: number;
  maxCol: number;
  isDashboard: boolean;
  chartsAdjusted: number;
  columnWidths: Record<string, number>;
  requiredWidths: Record<string, number>;
}

const CHART_WIDTH_COLS = 7;
const CHART_HEIGHT_ROWS = 14;

export function boxesCollideWithGutter(a: SheetRect, b: SheetRect, gutter = 1): boolean {
  return rectsOverlap(a, b, gutter);
}

/** Resolves a chart `anchor` (A1 string or `{ col, row, widthCols, heightRows }`). */
export function resolveChartAnchor(
  anchor: string | ChartAnchor | undefined,
): { col: number; row: number; widthCols: number; heightRows: number; label: string } | undefined {
  if (!anchor) return undefined;

  if (typeof anchor === "string") {
    const parsed = parseCellRef(anchor);
    if (!parsed) return undefined;
    return {
      col: parsed.col,
      row: parsed.row,
      widthCols: CHART_WIDTH_COLS,
      heightRows: CHART_HEIGHT_ROWS,
      label: `${parsed.colStr}${parsed.row}`,
    };
  }

  const col =
    typeof anchor.col === "string"
      ? /^[A-Za-z]+$/.test(anchor.col.trim())
        ? letterToColIndex(anchor.col.trim())
        : Number.parseInt(anchor.col, 10) + 1
      : anchor.col + 1; // numeric anchors are 0-based column indices
  if (!Number.isFinite(col) || col < 1) return undefined;

  return {
    col,
    row: anchor.row,
    widthCols: anchor.widthCols ?? CHART_WIDTH_COLS,
    heightRows: anchor.heightRows ?? CHART_HEIGHT_ROWS,
    label: `${colIndexToLetter(col)}${anchor.row}`,
  };
}

export function resolveSheetLayout(
  sheet: NativeSheet,
  _combo?: SheetComboPreset,
): SheetLayout {
  const occupied: SheetRect[] = [];
  const placed: PlacedBlock[] = [];
  const tableBoxes = new Map<string, SheetRect>();

  // Pre-scan table & assumptions widths so banners and KPI grids balance across the sheet's true width.
  let maxTableCol = 0;
  for (const block of sheet.blocks) {
    if (block.kind === "assumptions") {
      maxTableCol = Math.max(maxTableCol, 3 + (block.extraColumns?.length ?? 0));
    } else if (block.kind === "table") {
      maxTableCol = Math.max(maxTableCol, block.columns.length);
    }
  }

  let cursorRow = 1;
  let bannerTitleRow: number | undefined;
  let bannerSubtitleRow: number | undefined;
  const bannerTitle = sheet.title?.trim();
  const bannerSubtitle = sheet.subtitle?.trim();
  if (bannerTitle) {
    bannerTitleRow = cursorRow;
    cursorRow += 1;
    if (bannerSubtitle) {
      bannerSubtitleRow = cursorRow;
      cursorRow += 1;
    }
    occupied.push({ r1: 1, c1: 1, r2: cursorRow - 1, c2: Math.max(2, maxTableCol) });
    cursorRow += 1; // visual spacer row between title banner and first block
  }
  let maxContentCol = 1;
  let firstTableHeaderRow: number | undefined;
  let firstTableCols = 0;
  let hasKpiOrChart = false;
  let hasAssumptions = false;

  const chartEntries: Array<{ block: Extract<Block, { kind: "chart" }>; index: number }> = [];

  sheet.blocks.forEach((block, index) => {
    if (block.kind === "kpi-banner") {
      hasKpiOrChart = true;
      const hasDelta = block.items.some((item) => Boolean(item.delta));
      // 4-row executive KPI card band (label, value, delta/spacer, bottom margin) + 1-row gutter
      const r1 = cursorRow;
      const r2 = r1 + 3;
      const c1 = 1;
      const n = block.items.length;
      const hasExplicitSpan =
        typeof block.spanCols === "number" || block.items.some((it) => typeof it.spanCols === "number");

      const itemSpans: Array<{ col: number; colEnd: number }> = [];
      if (hasExplicitSpan) {
        let cur = 1;
        for (const it of block.items) {
          const span = Math.max(1, it.spanCols ?? block.spanCols ?? 1);
          itemSpans.push({ col: cur, colEnd: cur + span - 1 });
          cur += span;
        }
      } else if (maxTableCol > n && n > 0) {
        if (maxTableCol >= n * 2 + (n - 1)) {
          // 2-col tiles separated by 1-col gutters when wide enough
          for (let i = 0; i < n; i += 1) {
            const col = 1 + i * 3;
            itemSpans.push({ col, colEnd: col + 1 });
          }
        } else if (maxTableCol >= n * 2) {
          for (let i = 0; i < n; i += 1) {
            const col = 1 + i * 2;
            itemSpans.push({ col, colEnd: col + 1 });
          }
        } else {
          // Distribute exact table width across tiles (e.g. 5 cols across 3 KPIs -> [2, 2, 1])
          const base = Math.floor(maxTableCol / n);
          const rem = maxTableCol % n;
          let cur = 1;
          for (let i = 0; i < n; i += 1) {
            const span = base + (i < rem ? 1 : 0);
            itemSpans.push({ col: cur, colEnd: cur + span - 1 });
            cur += span;
          }
        }
      } else {
        for (let i = 0; i < n; i += 1) {
          itemSpans.push({ col: i + 1, colEnd: i + 1 });
        }
      }

      const c2 = Math.max(1, ...itemSpans.map((s) => s.colEnd));
      const rect: SheetRect = { r1, c1, r2, c2 };
      occupied.push(rect);
      maxContentCol = Math.max(maxContentCol, c2);

      placed.push({
        kind: "kpi-banner",
        blockIndex: index,
        rect,
        box: rect,
        items: block.items.map((_, i) => ({
          col: itemSpans[i].col,
          colEnd: itemSpans[i].colEnd,
          labelRow: r1,
          valueRow: r1 + 1,
          deltaRow: hasDelta ? r1 + 2 : undefined,
        })),
      });
      cursorRow = r2 + 2; // 1-row visual gutter
    } else if (block.kind === "assumptions") {
      hasAssumptions = true;
      const extraCols = block.extraColumns ?? [];
      const colCount = 3 + extraCols.length;
      const r1 = cursorRow;
      const r2 = r1 + block.rows.length;
      const rect: SheetRect = { r1, c1: 1, r2, c2: colCount };
      occupied.push(rect);
      maxContentCol = Math.max(maxContentCol, colCount);
      if (firstTableHeaderRow === undefined) {
        firstTableHeaderRow = r1;
        firstTableCols = colCount;
      }

      const colLetters = Array.from({ length: colCount }, (_, i) => colIndexToLetter(i + 1));
      const headers = [
        ...(block.headers && block.headers.length > 0
          ? block.headers.slice(0, 3)
          : DEFAULT_ASSUMPTION_HEADERS),
      ];
      while (headers.length < 3) headers.push(DEFAULT_ASSUMPTION_HEADERS[headers.length]);
      headers.push(...extraCols.map((c) => c.header));

      placed.push({
        kind: "assumptions",
        blockIndex: index,
        rect,
        box: rect,
        headerRow: r1,
        headers,
        colLetters,
        rows: block.rows.map((row, idx) => {
          const r = r1 + 1 + idx;
          return {
            key: row.key,
            row: r,
            labelCell: `A${r}`,
            valueCell: `B${r}`,
            unitCell: `C${r}`,
            extraCells: extraCols.map((_, ei) => `${colLetters[3 + ei]}${r}`),
          };
        }),
      });
      cursorRow = r2 + 2;
    } else if (block.kind === "table") {
      const r1 = cursorRow;
      const firstDataRow = r1 + 1;
      const lastDataRow = r1 + block.rows.length;
      const summaryRow = block.summaryRow ? lastDataRow + 1 : undefined;
      const r2 = summaryRow ?? lastDataRow;
      const c2 = Math.max(1, block.columns.length);
      const rect: SheetRect = { r1, c1: 1, r2, c2 };
      occupied.push(rect);
      tableBoxes.set(block.name, rect);
      maxContentCol = Math.max(maxContentCol, c2);
      if (firstTableHeaderRow === undefined) {
        firstTableHeaderRow = r1;
        firstTableCols = c2;
      }

      const colLetters = block.columns.map((_, ci) => colIndexToLetter(ci + 1));
      placed.push({
        kind: "table",
        blockIndex: index,
        name: block.name,
        rect,
        box: rect,
        headerRow: r1,
        firstDataRow,
        lastDataRow,
        summaryRow,
        colLetters,
      });
      cursorRow = r2 + 2;
    } else if (block.kind === "chart") {
      hasKpiOrChart = true;
      chartEntries.push({ block, index });
    } else if (block.kind === "conditionalRules") {
      placed.push({ kind: "conditionalRules", blockIndex: index });
    }
  });

  let chartsAdjusted = 0;

  const isBoxFree = (candidate: SheetRect): boolean =>
    occupied.every((existing) => !boxesCollideWithGutter(candidate, existing, 1));

  for (const { block, index } of chartEntries) {
    let chosenBox: SheetRect | null = null;
    let movedFrom: string | undefined;

    const explicit = resolveChartAnchor(block.anchor);
    if (explicit) {
      const candidate: SheetRect = {
        r1: explicit.row,
        c1: explicit.col,
        r2: explicit.row + explicit.heightRows - 1,
        c2: explicit.col + explicit.widthCols - 1,
      };
      if (isBoxFree(candidate)) {
        chosenBox = candidate;
      } else {
        movedFrom = explicit.label;
        chartsAdjusted += 1;
      }
    }

    if (!chosenBox) {
      const boundTable = block.table ?? block.source;
      const targetTableBox = boundTable ? tableBoxes.get(boundTable) : undefined;
      const rightStartCol = (targetTableBox ? targetTableBox.c2 : maxContentCol) + 2;
      const preferredStartRow = targetTableBox ? targetTableBox.r1 : 1;

      for (let attemptRow = preferredStartRow; attemptRow <= 200; attemptRow += 2) {
        const candidate: SheetRect = {
          r1: attemptRow,
          c1: rightStartCol,
          r2: attemptRow + CHART_HEIGHT_ROWS - 1,
          c2: rightStartCol + CHART_WIDTH_COLS - 1,
        };
        if (isBoxFree(candidate)) {
          chosenBox = candidate;
          break;
        }
      }

      if (!chosenBox) {
        const maxR = occupied.reduce((m, b) => Math.max(m, b.r2), 0);
        const startR = maxR === 0 ? 1 : maxR + 2;
        chosenBox = {
          r1: startR,
          c1: 1,
          r2: startR + CHART_HEIGHT_ROWS - 1,
          c2: CHART_WIDTH_COLS,
        };
      }
    }

    occupied.push(chosenBox);
    const anchor = `${colIndexToLetter(chosenBox.c1)}${chosenBox.r1}`;
    placed.push({
      kind: "chart",
      blockIndex: index,
      rect: chosenBox,
      box: chosenBox,
      anchor,
      movedFrom,
    });
  }

  placed.sort((a, b) => a.blockIndex - b.blockIndex);

  // Host-managed cell overrides live outside structured blocks but must still be
  // inside the print area and must never be clipped by a column-width pass.
  for (const a1 of Object.keys(sheet.cellOverrides ?? {})) {
    const parsed = parseCellRef(a1);
    if (!parsed) continue;
    occupied.push({ r1: parsed.row, c1: parsed.col, r2: parsed.row, c2: parsed.col });
  }

  const maxRow = Math.max(1, occupied.reduce((m, b) => Math.max(m, b.r2), 1));
  const maxCol = Math.max(1, occupied.reduce((m, b) => Math.max(m, b.c2), 1));

  const freezeRow = (firstTableHeaderRow ?? 1) + 1;
  const freezeCol = firstTableCols >= 2 ? "B" : "A";
  const freezeCell = sheet.freeze ?? `${freezeCol}${freezeRow}`;
  const printArea = sheet.printArea ?? `A1:${colIndexToLetter(maxCol)}${maxRow}`;
  const isDashboard = hasKpiOrChart && !hasAssumptions;

  const bannerSpanCols = bannerTitle ? Math.max(2, maxContentCol) : undefined;

  return {
    sheetName: sheet.name,
    ...(bannerTitle ? { bannerTitle, bannerTitleRow, bannerSpanCols } : {}),
    ...(bannerSubtitle ? { bannerSubtitle, bannerSubtitleRow } : {}),
    blocks: placed,
    freezeCell,
    printArea,
    maxRow,
    maxCol,
    isDashboard,
    chartsAdjusted,
    columnWidths: {},
    requiredWidths: {},
  };
}
