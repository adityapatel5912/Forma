import { colIndexToLetter, parseCellRef, rectsOverlap, type SheetRect } from "./a1.js";
import type { SheetComboPreset } from "./combos.js";
import type { Block, NativeSheet } from "./schema.js";

/**
 * Occupied cell-grid bounding box solver for Forma Sheets.
 *
 * Ensures `kpi-banner`, `assumptions`, `table`, and `chart` blocks snap cleanly
 * with 1-row / 1-column visual gutters and zero overlapping objects.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type CellBox = SheetRect;

export interface PlacedKpiBlock {
  kind: "kpi-banner";
  blockIndex: number;
  rect: SheetRect;
  box: SheetRect;
  items: Array<{ col: number; labelRow: number; valueRow: number; deltaRow?: number }>;
}

export interface PlacedAssumptionsBlock {
  kind: "assumptions";
  blockIndex: number;
  rect: SheetRect;
  box: SheetRect;
  headerRow: number;
  rows: Array<{ key: string; row: number; labelCell: string; valueCell: string; unitCell: string }>;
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

const CHART_WIDTH_COLS = 6;
const CHART_HEIGHT_ROWS = 12;

export function boxesCollideWithGutter(a: SheetRect, b: SheetRect, gutter = 1): boolean {
  return rectsOverlap(a, b, gutter);
}

export function resolveSheetLayout(
  sheet: NativeSheet,
  _combo?: SheetComboPreset,
): SheetLayout {
  const occupied: SheetRect[] = [];
  const placed: PlacedBlock[] = [];
  const tableBoxes = new Map<string, SheetRect>();

  let cursorRow = 1;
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
      const c2 = Math.max(1, block.items.length);
      const rect: SheetRect = { r1, c1, r2, c2 };
      occupied.push(rect);
      maxContentCol = Math.max(maxContentCol, c2);

      placed.push({
        kind: "kpi-banner",
        blockIndex: index,
        rect,
        box: rect,
        items: block.items.map((_, i) => ({
          col: i + 1,
          labelRow: r1,
          valueRow: r1 + 1,
          deltaRow: hasDelta ? r1 + 2 : undefined,
        })),
      });
      cursorRow = r2 + 2; // 1-row visual gutter
    } else if (block.kind === "assumptions") {
      hasAssumptions = true;
      const r1 = cursorRow;
      const r2 = r1 + block.rows.length;
      const rect: SheetRect = { r1, c1: 1, r2, c2: 3 };
      occupied.push(rect);
      maxContentCol = Math.max(maxContentCol, 3);
      if (firstTableHeaderRow === undefined) {
        firstTableHeaderRow = r1;
        firstTableCols = 3;
      }

      placed.push({
        kind: "assumptions",
        blockIndex: index,
        rect,
        box: rect,
        headerRow: r1,
        rows: block.rows.map((row, idx) => {
          const r = r1 + 1 + idx;
          return {
            key: row.key,
            row: r,
            labelCell: `A${r}`,
            valueCell: `B${r}`,
            unitCell: `C${r}`,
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

    if (block.anchor) {
      const parsed = parseCellRef(block.anchor);
      if (parsed) {
        const candidate: SheetRect = {
          r1: parsed.row,
          c1: parsed.col,
          r2: parsed.row + CHART_HEIGHT_ROWS - 1,
          c2: parsed.col + CHART_WIDTH_COLS - 1,
        };
        if (isBoxFree(candidate)) {
          chosenBox = candidate;
        } else {
          movedFrom = block.anchor.toUpperCase();
          chartsAdjusted += 1;
        }
      }
    }

    if (!chosenBox) {
      const targetTableBox = block.table ? tableBoxes.get(block.table) : undefined;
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

  const maxRow = Math.max(1, occupied.reduce((m, b) => Math.max(m, b.r2), 1));
  const maxCol = Math.max(1, occupied.reduce((m, b) => Math.max(m, b.c2), 1));

  const freezeRow = (firstTableHeaderRow ?? 1) + 1;
  const freezeCol = firstTableCols >= 2 ? "B" : "A";
  const freezeCell = sheet.freeze ?? `${freezeCol}${freezeRow}`;
  const printArea = `A1:${colIndexToLetter(maxCol)}${maxRow}`;
  const isDashboard = hasKpiOrChart && !hasAssumptions;

  return {
    sheetName: sheet.name,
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
