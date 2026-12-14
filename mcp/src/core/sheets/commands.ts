/**
 * Forma Sheets batch command contract.
 *
 * `core/sheets/compiler.ts` compiles a whole `book.forma.json` into ONE
 * deterministic JSONL script using this grammar, and `SheetEngineAdapter`
 * executes it in a single `forma-sheets-cli.exe run --script` call. Driving the
 * CLI one cell per process spawn is explicitly not supported: a 40-formula model
 * must not cost 40 process launches.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type CellValue = string | number | boolean | null;

export interface CellSetCommand {
  op: "cell.set";
  sheet: string;
  /** A1 reference, e.g. `E12`. */
  cell: string;
  value?: CellValue;
  /** Live Excel formula, e.g. `=SUM(B12:D12)`. Never a hardcoded total. */
  formula?: string;
  numberFormat?: string;
  bold?: boolean;
  fontName?: string;
  fontSize?: number;
  fillColor?: string;
  fontColor?: string;
  align?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  indent?: number;
  wrapText?: boolean;
  borderTop?: "thin" | "medium";
  borderBottom?: "thin" | "medium" | "double";
  borderLeft?: "thin" | "medium" | "thick";
  borderRight?: "thin" | "medium";
  borderColor?: string;
  borderLeftColor?: string;
}

export interface RangeSetValuesCommand {
  op: "range.setValues";
  sheet: string;
  /** A1 range, e.g. `A1:E4`. */
  range: string;
  values: CellValue[][];
}

export interface RangeMergeCommand {
  op: "range.merge";
  sheet: string;
  /** A1 range, e.g. `A1:E1`. */
  range: string;
}

export interface RangeStyleCommand {
  op: "home.bold" | "home.fillColor" | "home.numberFormat";
  sheet: string;
  range: string;
  /** Colour commands only. */
  color?: string;
  /** numberFormat only. */
  format?: string;
}

export interface SheetAddCommand {
  op: "sheet.add";
  name: string;
}

export interface TableInsertCommand {
  op: "insert.table";
  sheet: string;
  range: string;
  name?: string;
  headerRow?: boolean;
}

export type SheetChartType = "bar" | "column" | "line" | "area" | "pie" | "combo";

export interface ChartInsertCommand {
  op: "insert.chart";
  sheet: string;
  type: SheetChartType;
  title?: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  /** Anchor cell of the chart's top-left corner, e.g. `G2`. */
  anchor: string;
  widthCols?: number;
  heightRows?: number;
  numberFormat?: string;
  /** Live category range (sheet-qualified), e.g. `ARR_Model!$A$2:$A$7`. */
  categoriesRef?: string;
  /** Live value ranges, one per series, aligned with `series`. */
  seriesRefs?: string[];
  /** Live series-name cells, aligned with `series`. */
  seriesNameRefs?: string[];
}

export interface FreezePanesCommand {
  op: "view.freezePanes";
  sheet: string;
  /** First cell of the scrollable pane, e.g. `B3`. */
  cell: string;
}

export interface ColumnWidthCommand {
  op: "column.width";
  sheet: string;
  column: string;
  width: number;
}

export interface RowHeightCommand {
  op: "row.height";
  sheet: string;
  row: number;
  height: number;
}

export interface PageSetupCommand {
  op: "page.setup";
  sheet: string;
  orientation?: "landscape" | "portrait";
  fitToWidth?: number;
  fitToHeight?: number;
  printArea?: string;
  hideGridlines?: boolean;
}

/** Registers an Excel Defined Name so downstream formulas stay human-readable. */
export interface DefineNameCommand {
  op: "name.define";
  name: string;
  sheet: string;
  cell: string;
}

export type ConditionalRuleType = "variance-rag" | "threshold" | "data-bars" | "top-n";

export interface ConditionalFormatCommand {
  op: "home.conditionalFormat";
  sheet: string;
  range: string;
  rule: {
    type: ConditionalRuleType;
    positiveColor?: string;
    negativeColor?: string;
    threshold?: number;
    direction?: "above" | "below";
    n?: number;
    color?: string;
  };
}

export type SheetCommand =
  | SheetAddCommand
  | RangeSetValuesCommand
  | RangeMergeCommand
  | CellSetCommand
  | RangeStyleCommand
  | TableInsertCommand
  | ChartInsertCommand
  | FreezePanesCommand
  | ColumnWidthCommand
  | RowHeightCommand
  | PageSetupCommand
  | DefineNameCommand
  | ConditionalFormatCommand;

/** Excel error literals that must never survive a build. */
export const EXCEL_ERRORS = [
  "#REF!",
  "#DIV/0!",
  "#NAME?",
  "#VALUE!",
  "#N/A",
  "#NUM!",
  "#NULL!",
] as const;

/** `Sheet!A1` -> value, as reported by `check --json`. */
export type EvaluatedCells = Record<string, CellValue>;

export interface CheckReport {
  errors: string[];
  cells: EvaluatedCells;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.keys(record)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeys(record[key]);
        return acc;
      }, {});
  }
  return value;
}

/**
 * Serialises commands to deterministic JSONL: one command per line, keys sorted,
 * so the same model always produces byte-identical `batch.jsonl`.
 */
export function serializeBatch(commands: SheetCommand[]): string {
  return commands.map((command) => JSON.stringify(sortKeys(command))).join("\n") + "\n";
}

/** Parses `check --json` output, tolerating both shapes GridCraft may emit. */
export function parseCheckJson(stdout: string): CheckReport {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) return { errors: [], cells: {} };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Non-JSON output is treated as a hard failure rather than silently passing.
    return { errors: [`check --json returned non-JSON output: ${trimmed.slice(0, 200)}`], cells: {} };
  }

  if (parsed === null || typeof parsed !== "object") {
    return { errors: ["check --json returned a non-object payload"], cells: {} };
  }

  const record = parsed as Record<string, unknown>;
  const rawErrors = Array.isArray(record.errors) ? record.errors : [];
  const errors = rawErrors.map((e) => String(e));

  const cells: EvaluatedCells = {};
  const source =
    record.cells && typeof record.cells === "object"
      ? (record.cells as Record<string, unknown>)
      : record;

  for (const [key, value] of Object.entries(source)) {
    if (key === "errors" || key === "cells") continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
      cells[key] = value;
    }
  }

  // Any evaluated cell holding an Excel error literal is a hard error.
  for (const [key, value] of Object.entries(cells)) {
    if (typeof value === "string" && (EXCEL_ERRORS as readonly string[]).includes(value)) {
      errors.push(`${key} evaluated to ${value}`);
    }
  }

  return { errors, cells };
}

/** True when any evaluated value is an Excel error literal. */
export function hasExcelErrors(cells: EvaluatedCells): boolean {
  return Object.values(cells).some(
    (value) => typeof value === "string" && (EXCEL_ERRORS as readonly string[]).includes(value),
  );
}
