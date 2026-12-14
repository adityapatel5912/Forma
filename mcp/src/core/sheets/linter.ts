import ExcelJS from "exceljs";
import { getFontForFace } from "../shared/fonts.js";
import { getSheetCombo, type SheetComboPreset } from "./combos.js";
import {
  colIndexToLetter,
  containsExcelErrorLiteral,
  evaluateGrid,
  isFormulaString,
  letterToColIndex,
  parseCellRef,
  type CellGrid,
} from "./formula.js";
import {
  boxesCollideWithGutter,
  resolveSheetLayout,
  type PlacedTableBlock,
  type SheetLayout,
} from "./layout.js";
import { auditXlsxChartData } from "./ooxml-charts.js";
import { lowerFormulaSemanticRefs, lowerWorkbookSemanticRefs, type WorkbookLayoutMap } from "./semantic-refs.js";
import type { SheetRect } from "./a1.js";
import {
  isNativeSheet,
  parseSummaryOp,
  TOTAL_LABEL_PATTERN,
  type CellValue,
  type ColumnType,
  type NativeSheet,
  type SummaryOp,
  type TableBlock,
  type TableColumn,
  type WorkbookSpec,
} from "./schema.js";

export { resolveSheetLayout, type SheetLayout };

/**
 * The 5 Deterministic Forma Sheets Guardrails (`core/sheets/linter.ts`):
 *   1. Zero formula errors (`#REF!`, `#DIV/0!`, `#NAME?`, `#VALUE!`, `#N/A`, `#CYCLE!`).
 *   2. Anti-hardcoded-total audit (no numeric literals on Total/Margin/Growth/YoY/Average rows/cols).
 *   3. Zero `###` column truncation via `core/shared/fonts.ts` `opentype.js` width + 18% buffer.
 *   4. Non-overlapping chart & block placement (`resolveSheetLayout`, 1-row/1-col gutters).
 *   5. Executive print & freeze polish (`freezePanes`, `fitToWidth`, dashboard gridlines).
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type SheetLintCode =
  | "FORMULA_ERROR"
  | "HARDCODED_TOTAL"
  | "TRUNCATION_RISK"
  | "CHART_OVERLAP"
  | "CHART_DATA_INVALID"
  | "SPEC_INVALID";

export type SheetWarnCode =
  | "AUTO_IFERROR"
  | "DIV_ZERO_GUARDED"
  | "HARDCODED_TOTAL_FIXED"
  | "CHART_MOVED"
  | "CHART_SOURCE_PRECEDENCE";

export interface SheetLintIssue {
  sheet: string;
  ref?: string;
  location: string;
  code: SheetLintCode | SheetWarnCode;
  message: string;
  reason: string;
  autoFixed?: boolean;
}

export interface SheetLintResult {
  ok: boolean;
  errors: SheetLintIssue[];
  warnings: SheetLintIssue[];
  formulaCount: number;
  hardcodedTotalsCount: number;
  columnWidths: Record<string, Record<string, number>>;
  requiredWidths: Record<string, Record<string, number>>;
  layouts: Record<string, SheetLayout>;
  evaluatedCells: Record<string, CellValue>;
  /** Pass 1 semantic layout map — returned to the agent so it never guesses A1. */
  layoutMap: WorkbookLayoutMap;
}

export interface AutoHealWorkbookResult {
  spec: WorkbookSpec;
  workbook: WorkbookSpec;
  autoHeals: number;
  healCount: number;
  warnings: SheetLintIssue[];
  columnWidths: Record<string, Record<string, number>>;
  layouts: Record<string, SheetLayout>;
  lint: SheetLintResult;
}

const NUMERIC_COL_TYPES = new Set<ColumnType>([
  "currency",
  "currency_k",
  "currency_m",
  "percent",
  "integer",
  "decimal",
  "multiple",
]);

export function isNumericColumnType(t: ColumnType | undefined): boolean {
  return t !== undefined && NUMERIC_COL_TYPES.has(t);
}

export function resolveTableFormulaTemplate(
  template: string,
  row: number,
  colLetter: string,
): string {
  return template.replaceAll("{row}", String(row)).replaceAll("{col}", colLetter);
}

/**
 * Resolves the summary op for one column, falling back to the semantic default
 * (`SUM` for additive types, `AVERAGE` for rates, `NONE` for text).
 */
export function resolveSummaryOpForColumn(block: TableBlock, col: TableColumn): SummaryOp {
  const raw = block.summaryRow?.ops?.[col.key];
  if (raw !== undefined) return parseSummaryOp(raw, col.key);
  if (!isNumericColumnType(col.type)) return "NONE";
  return col.type === "percent" || col.type === "multiple" ? "AVERAGE" : "SUM";
}

export function buildSummaryFormula(
  op: SummaryOp,
  colIdx: number,
  placed: PlacedTableBlock,
  block?: TableBlock,
): string | undefined {
  if (op === "NONE") return undefined;
  const col = placed.colLetters[colIdx];
  const range = `${col}${placed.firstDataRow}:${col}${placed.lastDataRow}`;
  if (op === "SUM") return `=SUM(${range})`;
  if (op === "AVERAGE") return `=AVERAGE(${range})`;

  // RATIO — explicit numerator/denominator columns, never positional.
  if (!block) {
    throw new Error(
      'A { op: "RATIO" } summary op requires the table block so its numerator/denominator columns can be resolved.',
    );
  }
  const validKeys = block.columns.map((c) => c.key).join(", ");
  const numIdx = block.columns.findIndex((c) => c.key === op.numerator);
  const denIdx = block.columns.findIndex((c) => c.key === op.denominator);
  if (numIdx === -1) {
    throw new Error(
      `RATIO numerator "${op.numerator}" is not a column of table "${block.name}". Valid keys: ${validKeys}.`,
    );
  }
  if (denIdx === -1) {
    throw new Error(
      `RATIO denominator "${op.denominator}" is not a column of table "${block.name}". Valid keys: ${validKeys}.`,
    );
  }
  const numLetter = placed.colLetters[numIdx];
  const denLetter = placed.colLetters[denIdx];
  const fallback = op.fallback ?? 0;
  return `=IFERROR(SUM(${numLetter}${placed.firstDataRow}:${numLetter}${placed.lastDataRow})/SUM(${denLetter}${placed.firstDataRow}:${denLetter}${placed.lastDataRow}),${fallback})`;
}

/**
 * Formats a value the way Excel renders it so `opentype.js` measures the actual
 * visible glyph width (including `$`, commas, negative parentheses, `%`, `M`, `K`, `x`).
 */
export function formatCellForWidth(value: CellValue, colType: ColumnType | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return String(value);

  const neg = value < 0;
  const abs = Math.abs(value);
  const wrapNeg = (s: string): string => (neg ? `(${s})` : s);

  switch (colType) {
    case "currency":
      return wrapNeg(
        `$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      );
    case "currency_k":
      return wrapNeg(`$${Math.round(abs).toLocaleString("en-US")}K`);
    case "currency_m":
      return wrapNeg(
        `$${abs.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`,
      );
    case "percent":
      return wrapNeg(`${(abs * 100).toFixed(1)}%`);
    case "integer":
      return wrapNeg(Math.round(abs).toLocaleString("en-US"));
    case "decimal":
      return wrapNeg(
        abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      );
    case "multiple":
      return `${abs.toFixed(1)}x`;
    default:
      return String(value);
  }
}

export function buildWorkbookCellGrid(spec: WorkbookSpec): {
  grid: CellGrid;
  layouts: Record<string, SheetLayout>;
  definedNamesRecord: Record<string, string>;
  formulaCount: number;
  /** Pass 2 output: every `@...` ref already lowered to A1. */
  spec: WorkbookSpec;
  /** Pass 1 output: the semantic layout map every `@...` ref resolved against. */
  layoutMap: WorkbookLayoutMap;
} {
  const combo = getSheetCombo(spec.combo);
  // Pass 1 (layout map) + Pass 2 (semantic ref lowering) happen here, so every
  // downstream grid, audit and command pass only ever sees concrete A1 refs.
  const { spec: loweredSpec, layoutMap } = lowerWorkbookSemanticRefs(spec);
  const grid: CellGrid = {
    cells: new Map(),
    definedNames: new Map(),
  };
  const layouts: Record<string, SheetLayout> = {};
  const definedNamesRecord: Record<string, string> = {};
  let formulaCount = 0;

  for (const sheet of loweredSpec.sheets) {
    if (!isNativeSheet(sheet)) continue;
    const layout = resolveSheetLayout(sheet, combo);
    layouts[sheet.name] = layout;

    const overrides = sheet.cellOverrides ?? {};

    for (const placed of layout.blocks) {
      const rawBlock = sheet.blocks[placed.blockIndex];

      if (placed.kind === "assumptions" && rawBlock.kind === "assumptions") {
        placed.headers.forEach((header, ci) => {
          grid.cells.set(`${sheet.name}!${placed.colLetters[ci]}${placed.headerRow}`, header);
        });

        placed.rows.forEach((pRow, idx) => {
          const aRow = rawBlock.rows[idx];
          const overrideVal = overrides[pRow.valueCell];
          const val = overrideVal !== undefined ? overrideVal : aRow.value;
          grid.cells.set(`${sheet.name}!${pRow.labelCell}`, aRow.label);
          grid.cells.set(`${sheet.name}!${pRow.valueCell}`, val);
          grid.cells.set(`${sheet.name}!${pRow.unitCell}`, aRow.unit ?? "");
          (rawBlock.extraColumns ?? []).forEach((extraCol, ei) => {
            const cell = pRow.extraCells[ei];
            if (!cell) return;
            const extraVal =
              extraCol.key === "formulaName"
                ? (aRow.formulaName ?? "")
                : (aRow.extra?.[extraCol.key] ?? "");
            grid.cells.set(`${sheet.name}!${cell}`, extraVal);
          });
          const defName = `Assump_${aRow.key}`;
          const targetRef = `${sheet.name}!${pRow.valueCell}`;
          grid.definedNames.set(defName.toLowerCase(), targetRef);
          definedNamesRecord[defName] = targetRef;
          if (aRow.formulaName) {
            const altName = aRow.formulaName;
            grid.definedNames.set(altName.toLowerCase(), targetRef);
            definedNamesRecord[altName] = targetRef;
          }
          if (isFormulaString(val)) formulaCount += 1;
        });
      } else if (placed.kind === "table" && rawBlock.kind === "table") {
        rawBlock.columns.forEach((col, ci) => {
          grid.cells.set(`${sheet.name}!${placed.colLetters[ci]}${placed.headerRow}`, col.label);
        });

        rawBlock.rows.forEach((rowObj, ri) => {
          const excelRow = placed.firstDataRow + ri;
          rawBlock.columns.forEach((col, ci) => {
            const cellA1 = `${placed.colLetters[ci]}${excelRow}`;
            const rawVal = rowObj[col.key];
            const overrideVal = overrides[cellA1];
            let effective: CellValue = overrideVal !== undefined ? overrideVal : (rawVal ?? null);
            if (!isFormulaString(effective) && col.formula && overrideVal === undefined) {
              effective = lowerFormulaSemanticRefs(
                resolveTableFormulaTemplate(col.formula, excelRow, placed.colLetters[ci]),
                { layoutMap, sheet: sheet.name, blockId: rawBlock.name, row: excelRow },
              );
            }
            if (isFormulaString(effective)) formulaCount += 1;
            grid.cells.set(`${sheet.name}!${cellA1}`, effective);
          });
        });

        if (placed.summaryRow && rawBlock.summaryRow) {
          grid.cells.set(
            `${sheet.name}!${placed.colLetters[0]}${placed.summaryRow}`,
            rawBlock.summaryRow.label,
          );
          rawBlock.columns.forEach((col, ci) => {
            if (ci === 0) return;
            const op = resolveSummaryOpForColumn(rawBlock, col);
            const formula = buildSummaryFormula(op, ci, placed, rawBlock);
            if (formula) {
              formulaCount += 1;
              grid.cells.set(`${sheet.name}!${placed.colLetters[ci]}${placed.summaryRow}`, formula);
            }
          });
        }
      } else if (placed.kind === "kpi-banner" && rawBlock.kind === "kpi-banner") {
        placed.items.forEach((itemPos, idx) => {
          const item = rawBlock.items[idx];
          const colLetter = colIndexToLetter(itemPos.col);
          grid.cells.set(`${sheet.name}!${colLetter}${itemPos.labelRow}`, item.label);
          const expr = item.formula ?? item.value ?? null;
          if (isFormulaString(expr)) formulaCount += 1;
          grid.cells.set(`${sheet.name}!${colLetter}${itemPos.valueRow}`, expr);
          if (itemPos.deltaRow && item.delta) {
            grid.cells.set(`${sheet.name}!${colLetter}${itemPos.deltaRow}`, item.delta);
          }
        });
      }
    }

    for (const [a1, val] of Object.entries(overrides)) {
      const ref = `${sheet.name}!${a1.toUpperCase()}`;
      if (!grid.cells.has(ref)) {
        if (isFormulaString(val)) formulaCount += 1;
        grid.cells.set(ref, val);
      }
    }
  }

  return { grid, layouts, definedNamesRecord, formulaCount, spec: loweredSpec, layoutMap };
}

/**
 * Computes required Excel column widths using `core/shared/fonts.ts` (`opentype.js`)
 * with an 18% safety buffer (`* 1.18`) so `###` truncation never occurs.
 *
 * Measures **every** populated cell — block headers, AutoFilter arrow allowance,
 * assumption `extraColumns`, KPI banners, host `cellOverrides`, and the summary
 * row — not just block-owned data cells.
 */
export function computeSheetColumnWidths(
  spec: WorkbookSpec,
  layouts: Record<string, SheetLayout>,
  evaluatedCells: Record<string, CellValue>,
  _combo: SheetComboPreset,
  fontsDir?: string,
): { buffered: Record<string, Record<string, number>>; rawMin: Record<string, Record<string, number>> } {
  const regular = getFontForFace("Inter", false, fontsDir);
  const bold = getFontForFace("Inter", true, fontsDir);
  const zeroAdv = Math.max(1, regular.getAdvanceWidth("0", 11));

  const measureChars = (text: string, isBold: boolean): number => {
    if (!text) return 0;
    const font = isBold ? bold : regular;
    return font.getAdvanceWidth(text, 11) / zeroAdv;
  };

  const buffered: Record<string, Record<string, number>> = {};
  const rawMin: Record<string, Record<string, number>> = {};

  for (const sheet of spec.sheets) {
    if (!isNativeSheet(sheet)) continue;
    const layout = layouts[sheet.name];
    const maxCharsPerCol = new Map<string, number>();
    const explicitWidths = new Map<string, number>();

    const bump = (colLetter: string, chars: number): void => {
      const prev = maxCharsPerCol.get(colLetter) ?? 0;
      if (chars > prev) maxCharsPerCol.set(colLetter, chars);
    };

    for (const placed of layout.blocks) {
      const rawBlock = sheet.blocks[placed.blockIndex];

      if (placed.kind === "assumptions" && rawBlock.kind === "assumptions") {
        placed.headers.forEach((header, ci) => {
          bump(placed.colLetters[ci], measureChars(header, true));
        });
        for (const [letter, width] of Object.entries(rawBlock.columnWidths ?? {})) {
          explicitWidths.set(letter.toUpperCase(), width);
        }

        placed.rows.forEach((pRow, idx) => {
          const row = rawBlock.rows[idx];
          bump("A", measureChars(row.label, false));
          const evalVal = evaluatedCells[`${sheet.name}!${pRow.valueCell}`] ?? row.value;
          const formatted = formatCellForWidth(evalVal, row.format ?? "decimal");
          bump("B", measureChars(formatted, false));
          if (row.unit) bump("C", measureChars(row.unit, false));
          (rawBlock.extraColumns ?? []).forEach((extraCol, ei) => {
            const cell = pRow.extraCells[ei];
            if (!cell) return;
            const letter = placed.colLetters[3 + ei];
            const raw =
              extraCol.key === "formulaName"
                ? (row.formulaName ?? "")
                : (row.extra?.[extraCol.key] ?? "");
            const evalExtra = evaluatedCells[`${sheet.name}!${cell}`] ?? raw;
            const formattedExtra = formatCellForWidth(evalExtra, undefined);
            const charWidth =
              extraCol.key === "formulaName"
                ? Math.max(measureChars(formattedExtra, false) * 1.22, formattedExtra.length * 1.15)
                : measureChars(formattedExtra, false);
            bump(letter, charWidth);
          });
        });
      } else if (placed.kind === "table" && rawBlock.kind === "table") {
        rawBlock.columns.forEach((col, ci) => {
          const colLetter = placed.colLetters[ci];
          // +2.5 chars covers the Excel AutoFilter dropdown arrow.
          bump(colLetter, measureChars(col.label, true) + 2.5);
          if (typeof col.width === "number" && col.width > 0) {
            explicitWidths.set(colLetter, col.width);
          }

          for (let r = placed.firstDataRow; r <= placed.lastDataRow; r += 1) {
            const evalVal = evaluatedCells[`${sheet.name}!${colLetter}${r}`] ?? null;
            const formatted = formatCellForWidth(evalVal, col.type);
            bump(colLetter, measureChars(formatted, false));
          }

          if (placed.summaryRow) {
            const sumVal = evaluatedCells[`${sheet.name}!${colLetter}${placed.summaryRow}`] ?? null;
            const formatted =
              ci === 0 ? String(sumVal ?? "") : formatCellForWidth(sumVal, col.type);
            bump(colLetter, measureChars(formatted, true));
          }
        });
      } else if (placed.kind === "kpi-banner" && rawBlock.kind === "kpi-banner") {
        placed.items.forEach((itemPos, idx) => {
          const item = rawBlock.items[idx];
          const colLetter = colIndexToLetter(itemPos.col);
          const spanCols = Math.max(1, itemPos.colEnd - itemPos.col + 1);
          const evalVal =
            evaluatedCells[`${sheet.name}!${colLetter}${itemPos.valueRow}`] ?? item.value ?? null;
          const formatted = formatCellForWidth(evalVal, item.format);
          const perColLabel = Math.max(15 / spanCols, (measureChars(item.label, true) * 1.1) / spanCols);
          const perColVal = (measureChars(formatted, true) * 1.45) / spanCols;
          const perColDelta = item.delta ? (measureChars(item.delta, false) * 1.1) / spanCols : 0;
          for (let c = itemPos.col; c <= itemPos.colEnd; c += 1) {
            const letter = colIndexToLetter(c);
            bump(letter, Math.max(perColLabel, perColVal, perColDelta));
          }
        });
      }
    }

    // Host-managed overrides live outside every block but must never truncate.
    for (const [a1, val] of Object.entries(sheet.cellOverrides ?? {})) {
      const parsed = parseCellRef(a1);
      if (!parsed) continue;
      const evalVal = evaluatedCells[`${sheet.name}!${parsed.colStr}${parsed.row}`] ?? val;
      const explicitFmt = sheet.cellFormats?.[a1] ?? sheet.cellFormats?.[a1.toUpperCase()];
      const colTypeHint =
        explicitFmt && explicitFmt in _combo.numberFormats
          ? (explicitFmt as ColumnType)
          : typeof evalVal === "number" && typeof val === "string" && val.startsWith("=")
            ? "currency_m"
            : undefined;
      const scale = colTypeHint ? 1.4 : 1.0;
      bump(parsed.colStr, measureChars(formatCellForWidth(evalVal, colTypeHint), colTypeHint !== undefined) * scale);
    }

    const sheetBuf: Record<string, number> = {};
    const sheetRaw: Record<string, number> = {};
    for (const [col, chars] of maxCharsPerCol.entries()) {
      const base = Math.max(6, Math.ceil(chars));
      sheetRaw[col] = base;
      const withBuffer = Math.min(64, Math.max(col === "A" ? 16 : 14, Math.ceil(chars * 1.18 + 2)));
      sheetBuf[col] = withBuffer;
    }

    // An explicit width always wins, but never below the measured minimum.
    for (const [col, width] of explicitWidths.entries()) {
      sheetBuf[col] = Math.max(width, sheetRaw[col] ?? 0);
    }

    layout.columnWidths = sheetBuf;
    layout.requiredWidths = sheetRaw;
    buffered[sheet.name] = sheetBuf;
    rawMin[sheet.name] = sheetRaw;
  }

  return { buffered, rawMin };
}

function makeIssue(
  sheet: string,
  ref: string | undefined,
  code: SheetLintIssue["code"],
  message: string,
  autoFixed?: boolean,
): SheetLintIssue {
  return {
    sheet,
    ...(ref ? { ref } : {}),
    location: ref ?? sheet,
    code,
    message,
    reason: message,
    ...(autoFixed !== undefined ? { autoFixed } : {}),
  };
}

function scanHardcodedTotals(
  sheet: NativeSheet,
  layout: SheetLayout,
  errors: SheetLintIssue[],
): number {
  let count = 0;

  for (const placed of layout.blocks) {
    const rawBlock = sheet.blocks[placed.blockIndex];

    if (placed.kind === "table" && rawBlock.kind === "table") {
      const labelCol = rawBlock.columns[0];

      rawBlock.rows.forEach((rowObj, ri) => {
        const label = labelCol ? String(rowObj[labelCol.key] ?? "") : "";
        const excelRow = placed.firstDataRow + ri;
        const isTotalRow = TOTAL_LABEL_PATTERN.test(label);

        rawBlock.columns.forEach((col, ci) => {
          const cellVal = rowObj[col.key];
          const isNumericCol = isNumericColumnType(col.type) || typeof cellVal === "number";
          const hasFormula = isFormulaString(cellVal) || Boolean(col.formula);

          if (isTotalRow && ci > 0 && isNumericCol && typeof cellVal === "number" && !hasFormula) {
            count += 1;
            errors.push(
              makeIssue(
                sheet.name,
                `${placed.colLetters[ci]}${excelRow}`,
                "HARDCODED_TOTAL",
                `Hardcoded numeric literal (${cellVal}) in "${label}" row; use a live formula instead.`,
              ),
            );
          } else if (
            !isTotalRow &&
            ci > 0 &&
            TOTAL_LABEL_PATTERN.test(col.label) &&
            isNumericColumnType(col.type) &&
            typeof cellVal === "number" &&
            !hasFormula
          ) {
            count += 1;
            errors.push(
              makeIssue(
                sheet.name,
                `${placed.colLetters[ci]}${excelRow}`,
                "HARDCODED_TOTAL",
                `Hardcoded numeric literal (${cellVal}) in "${col.label}" column; use a live formula instead.`,
              ),
            );
          }
        });
      });
    } else if (placed.kind === "kpi-banner" && rawBlock.kind === "kpi-banner") {
      placed.items.forEach((itemPos, idx) => {
        const item = rawBlock.items[idx];
        if (
          TOTAL_LABEL_PATTERN.test(item.label) &&
          typeof item.value === "number" &&
          !isFormulaString(item.formula)
        ) {
          count += 1;
          errors.push(
            makeIssue(
              sheet.name,
              `${colIndexToLetter(itemPos.col)}${itemPos.valueRow}`,
              "HARDCODED_TOTAL",
              `KPI "${item.label}" has a hardcoded numeric value (${item.value}); bind a live formula reference.`,
            ),
          );
        }
      });
    }
  }

  return count;
}

export function lintWorkbook(
  spec: WorkbookSpec,
  options?: {
    strict?: boolean;
    fontsDir?: string;
    columnWidths?: Record<string, Record<string, number>>;
    columnWidthOverrides?: Record<string, Record<string, number>>;
    oracleCells?: Record<string, CellValue>;
    extraWarnings?: SheetLintIssue[];
  },
): SheetLintResult {
  const combo = getSheetCombo(spec.combo);
  const { grid, layouts, formulaCount, spec: lowered, layoutMap } = buildWorkbookCellGrid(spec);
  const evalResult = evaluateGrid(grid);
  const evaluatedCells: Record<string, CellValue> = {
    ...evalResult.cells,
    ...(options?.oracleCells ?? {}),
  };

  const errors: SheetLintIssue[] = [];
  const warnings: SheetLintIssue[] = [...(options?.extraWarnings ?? [])];

  // 1. Zero Formula Errors
  for (const err of evalResult.errors) {
    const bang = err.ref.indexOf("!");
    const sheet = bang !== -1 ? err.ref.slice(0, bang) : "Workbook";
    const ref = bang !== -1 ? err.ref.slice(bang + 1) : err.ref;
    errors.push(
      makeIssue(sheet, ref, "FORMULA_ERROR", `Formula error ${err.error} at ${err.ref}`),
    );
  }
  if (options?.oracleCells) {
    for (const [ref, val] of Object.entries(options.oracleCells)) {
      const errLit = containsExcelErrorLiteral(val);
      if (errLit) {
        const bang = ref.indexOf("!");
        const sheet = bang !== -1 ? ref.slice(0, bang) : "Workbook";
        const cellRef = bang !== -1 ? ref.slice(bang + 1) : ref;
        errors.push(
          makeIssue(sheet, cellRef, "FORMULA_ERROR", `Oracle reported ${errLit} at ${ref}`),
        );
      }
    }
  }

  // 2. Anti-hardcoded-total + 4. Chart overlap checks
  let hardcodedTotalsCount = 0;
  for (const sheet of lowered.sheets) {
    if (!isNativeSheet(sheet)) continue;
    const layout = layouts[sheet.name];
    hardcodedTotalsCount += scanHardcodedTotals(sheet, layout, errors);

    if (layout.chartsAdjusted > 0) {
      for (const placed of layout.blocks) {
        if (placed.kind === "chart" && placed.movedFrom) {
          errors.push(
            makeIssue(
              sheet.name,
              placed.movedFrom,
              "CHART_OVERLAP",
              `Chart anchor ${placed.movedFrom} overlaps existing cells/charts (must leave 1-row/1-col gutter).`,
            ),
          );
        }
      }
    }

    const chartBoxes: SheetRect[] = [];
    for (const placed of layout.blocks) {
      if (placed.kind === "chart") {
        for (const prev of chartBoxes) {
          if (boxesCollideWithGutter(placed.box, prev, 1)) {
            errors.push(
              makeIssue(
                sheet.name,
                placed.anchor,
                "CHART_OVERLAP",
                `Chart at ${placed.anchor} collides with another chart.`,
              ),
            );
          }
        }
        chartBoxes.push(placed.box);
      }
    }
  }

  // 3. Zero ### Column Truncation check
  const { buffered, rawMin } = computeSheetColumnWidths(
    lowered,
    layouts,
    evaluatedCells,
    combo,
    options?.fontsDir,
  );
  const widthOverrides = options?.columnWidthOverrides ?? options?.columnWidths;
  if (widthOverrides) {
    for (const [sheetName, mins] of Object.entries(rawMin)) {
      const actuals = widthOverrides[sheetName] ?? {};
      for (const [col, minWidth] of Object.entries(mins)) {
        const actual = actuals[col];
        if (actual !== undefined && actual < minWidth) {
          errors.push(
            makeIssue(
              sheetName,
              col,
              "TRUNCATION_RISK",
              `Column ${sheetName}!${col} width (${actual}) is narrower than formatted content width (${minWidth}) and risks ### truncation.`,
            ),
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    formulaCount,
    hardcodedTotalsCount,
    columnWidths: buffered,
    requiredWidths: rawMin,
    layouts,
    evaluatedCells,
    layoutMap,
  };
}

/**
 * Auto-heals a workbook in place:
 *   - Synthesizes live `=SUM(...)` / `=AVERAGE(...)` / growth formulas for hardcoded totals
 *   - Wraps dynamic zero-denominator formulas in `=IFERROR(..., 0)` (literal `/0` stays an error)
 *   - Relocates colliding chart anchors to collision-free coordinates with 1-row/1-col gutters
 *   - Computes `opentype.js` column widths with an 18% safety buffer
 */
export function autoHealWorkbook(
  spec: WorkbookSpec,
  options?: { fontsDir?: string },
): AutoHealWorkbookResult {
  const warnings: SheetLintIssue[] = [];
  let autoHeals = 0;

  for (const sheet of spec.sheets) {
    if (!isNativeSheet(sheet) || sheet.lockedByHuman) continue;
    const layout = resolveSheetLayout(sheet);

    // 1. Auto-fix colliding explicit chart anchors
    for (const placed of layout.blocks) {
      if (placed.kind === "chart" && placed.movedFrom) {
        const block = sheet.blocks[placed.blockIndex];
        if (block.kind === "chart") {
          block.anchor = placed.anchor;
          autoHeals += 1;
          warnings.push(
            makeIssue(
              sheet.name,
              placed.anchor,
              "CHART_MOVED",
              `Moved overlapping chart from ${placed.movedFrom} to ${placed.anchor} with 1-row/1-col gutter.`,
              true,
            ),
          );
        }
      }
    }

    // 2. Auto-synthesize live formulas for hardcoded totals
    for (const placed of layout.blocks) {
      if (placed.kind !== "table") continue;
      const block = sheet.blocks[placed.blockIndex] as TableBlock;
      const labelCol = block.columns[0];
      if (!labelCol) continue;

      // 2a. Total / Growth columns first (or per-row)
      block.columns.forEach((col, ci) => {
        if (ci === 0 || !TOTAL_LABEL_PATTERN.test(col.label) || col.formula) return;
        if (!isNumericColumnType(col.type)) return;

        const prevNumericCols = block.columns
          .slice(0, ci)
          .map((c, idx) => ({ col: c, letter: placed.colLetters[idx] }))
          .filter((entry) => isNumericColumnType(entry.col.type));

        let synthFormula: string | undefined;
        if (/\b(total|subtotal|net)\b/i.test(col.label) && prevNumericCols.length >= 1) {
          const first = prevNumericCols[0].letter;
          const last = prevNumericCols[prevNumericCols.length - 1].letter;
          synthFormula = `=SUM(${first}{row}:${last}{row})`;
        } else if (/\b(yoy|growth|variance)\b/i.test(col.label) && prevNumericCols.length >= 2) {
          const prev = prevNumericCols[prevNumericCols.length - 2].letter;
          const curr = prevNumericCols[prevNumericCols.length - 1].letter;
          synthFormula = `=IFERROR((${curr}{row}-${prev}{row})/${prev}{row},0)`;
        }
        if (!synthFormula) return;

        let fixedCells = 0;
        block.rows.forEach((r) => {
          if (typeof r[col.key] === "number") {
            delete r[col.key];
            fixedCells += 1;
          }
        });
        if (fixedCells > 0) {
          col.formula = synthFormula;
          autoHeals += fixedCells;
          warnings.push(
            makeIssue(
              sheet.name,
              placed.colLetters[ci],
              "HARDCODED_TOTAL_FIXED",
              `Synthesized column formula ${synthFormula} across ${fixedCells} rows for "${col.label}".`,
              true,
            ),
          );
        }
      });

      // 2b. Total / Average rows
      block.rows.forEach((rowObj, ri) => {
        const label = String(rowObj[labelCol.key] ?? "");
        if (!TOTAL_LABEL_PATTERN.test(label) || ri === 0) return;

        const isAvg = /\baverage\b/i.test(label);
        const isSumLike = /\b(total|subtotal|net)\b/i.test(label);
        if (!isAvg && !isSumLike) return;

        let startIdx = ri - 1;
        while (startIdx > 0) {
          const prevLabel = String(block.rows[startIdx - 1]?.[labelCol.key] ?? "");
          if (TOTAL_LABEL_PATTERN.test(prevLabel)) break;
          startIdx -= 1;
        }
        const startExcelRow = placed.firstDataRow + startIdx;
        const endExcelRow = placed.firstDataRow + ri - 1;
        if (endExcelRow < startExcelRow) return;

        block.columns.forEach((col, ci) => {
          if (ci === 0) return;
          const val = rowObj[col.key];
          if (typeof val === "number" && !col.formula) {
            const colLetter = placed.colLetters[ci];
            const fn = isAvg ? "AVERAGE" : "SUM";
            rowObj[col.key] = `=${fn}(${colLetter}${startExcelRow}:${colLetter}${endExcelRow})`;
            autoHeals += 1;
            warnings.push(
              makeIssue(
                sheet.name,
                `${colLetter}${placed.firstDataRow + ri}`,
                "HARDCODED_TOTAL_FIXED",
                `Replaced hardcoded literal (${val}) in "${label}" with ${rowObj[col.key]}.`,
                true,
              ),
            );
          }
        });
      });
    }
  }

  // 3. Auto-guard dynamic zero-denominator #DIV/0! formulas with =IFERROR(..., 0)
  // Literal `/0` (e.g. `=100/0`) is NOT auto-guarded so explicit bad arithmetic still fails.
  const initialGrid = buildWorkbookCellGrid(spec);
  const initialEval = evaluateGrid(initialGrid.grid);
  for (const err of initialEval.errors) {
    if (!err.divByZero) continue;
    const bang = err.ref.indexOf("!");
    if (bang === -1) continue;
    const sheetName = err.ref.slice(0, bang);
    const cellA1 = err.ref.slice(bang + 1);
    const sheet = spec.sheets.find((s) => isNativeSheet(s) && s.name === sheetName);
    if (!sheet || !isNativeSheet(sheet) || sheet.lockedByHuman) continue;

    const rawExpr = initialGrid.grid.cells.get(err.ref);
    if (!isFormulaString(rawExpr) || /^\s*=\s*IFERROR\s*\(/i.test(rawExpr)) continue;
    // Literal division by zero (`=100/0`) should stay a hard error
    if (/\/\s*0(?![.\d])/.test(rawExpr)) continue;

    const guarded = `=IFERROR(${rawExpr.trim().slice(1)},0)`;
    const layout = initialGrid.layouts[sheetName];
    let updated = false;

    for (const placed of layout.blocks) {
      if (placed.kind === "table") {
        const block = sheet.blocks[placed.blockIndex] as TableBlock;
        const parsed = parseCellRef(cellA1);
        if (
          parsed &&
          parsed.row >= placed.firstDataRow &&
          parsed.row <= placed.lastDataRow &&
          parsed.col >= 1 &&
          parsed.col <= block.columns.length
        ) {
          const col = block.columns[parsed.col - 1];
          const rowObj = block.rows[parsed.row - placed.firstDataRow];
          if (rowObj && isFormulaString(rowObj[col.key])) {
            rowObj[col.key] = guarded;
            updated = true;
          } else if (col.formula && !sheet.cellOverrides?.[cellA1]) {
            sheet.cellOverrides = { ...(sheet.cellOverrides ?? {}), [cellA1]: guarded };
            updated = true;
          }
        }
      } else if (placed.kind === "kpi-banner") {
        const block = sheet.blocks[placed.blockIndex];
        if (block.kind === "kpi-banner") {
          const parsed = parseCellRef(cellA1);
          const itemIdx = placed.items.findIndex(
            (it) => parsed && it.col === parsed.col && it.valueRow === parsed.row,
          );
          if (itemIdx !== -1) {
            block.items[itemIdx].formula = guarded;
            updated = true;
          }
        }
      }
    }

    if (!updated && sheet.cellOverrides && isFormulaString(sheet.cellOverrides[cellA1])) {
      sheet.cellOverrides[cellA1] = guarded;
      updated = true;
    }

    if (updated) {
      autoHeals += 1;
      warnings.push(
        makeIssue(
          sheetName,
          cellA1,
          "DIV_ZERO_GUARDED",
          `Guarded zero-denominator #DIV/0! formula at ${err.ref} with ${guarded}.`,
          true,
        ),
      );
    }
  }

  const lint = lintWorkbook(spec, {
    fontsDir: options?.fontsDir,
    extraWarnings: warnings,
  });

  return {
    spec,
    workbook: spec,
    autoHeals,
    healCount: autoHeals,
    warnings: lint.warnings,
    columnWidths: lint.columnWidths,
    layouts: lint.layouts,
    lint,
  };
}

/**
 * Audits an exported `.xlsx` buffer directly (used by `forma sheets audit` and
 * Gate verification): verifies zero Excel error literals, zero `###` column
 * truncation risk, and zero hardcoded totals in `TOTAL_LABEL_PATTERN` rows.
 */
function inferColumnTypeFromNumFmt(numFmt: string | undefined): ColumnType | undefined {
  if (!numFmt) return undefined;
  if (numFmt.includes('"M"')) return "currency_m";
  if (numFmt.includes('"K"')) return "currency_k";
  if (numFmt.includes("%")) return "percent";
  if (numFmt.includes('"x"')) return "multiple";
  if (numFmt.includes("$") && numFmt.includes(".00")) return "currency";
  if (numFmt.includes("$")) return "currency_k";
  if (numFmt.includes(".00")) return "decimal";
  if (numFmt.includes("#,##0")) return "integer";
  return undefined;
}

export async function auditXlsxBuffer(
  buffer: Uint8Array,
  options?: { fontsDir?: string },
): Promise<{
  ok: boolean;
  formulaCount: number;
  chartDataValid: boolean;
  errors: SheetLintIssue[];
  warnings: SheetLintIssue[];
}> {
  const wb = new ExcelJS.Workbook();
  const bytes = Buffer.from(buffer) as unknown as Parameters<typeof wb.xlsx.load>[0];
  await wb.xlsx.load(bytes);

  const regular = getFontForFace("Inter", false, options?.fontsDir);
  const zeroAdv = Math.max(1, regular.getAdvanceWidth("0", 11));
  const errors: SheetLintIssue[] = [];
  const warnings: SheetLintIssue[] = [];
  const extractedCells: Record<string, CellValue> = {};
  let formulaCount = 0;

  for (const sheet of wb.worksheets) {
    const colMaxChars = new Map<number, number>();
    const isAssumptionsSheet =
      sheet.name.toLowerCase() === "assumptions" ||
      (String(sheet.getRow(1).getCell(1).value ?? "") === "Assumption" &&
        String(sheet.getRow(1).getCell(2).value ?? "") === "Value");

    // Track horizontal merged cell spans so merged banners and KPI tiles measure across their full span
    const mergedHorizontalSpans = new Map<string, number>();
    for (const mergeRange of (sheet.model?.merges ?? []) as string[]) {
      const [fromStr, toStr] = mergeRange.split(":");
      const s = parseCellRef(fromStr);
      const e = parseCellRef(toStr ?? fromStr);
      if (s && e && e.col >= s.col) {
        mergedHorizontalSpans.set(`${s.row}:${s.col}`, e.col - s.col + 1);
      }
    }

    sheet.eachRow((row, rowNumber) => {
      const firstCellVal = String(row.getCell(1).value ?? "");
      const isTotalRow =
        !isAssumptionsSheet && rowNumber > 1 && TOTAL_LABEL_PATTERN.test(firstCellVal);

      row.eachCell((cell, colNumber) => {
        if (cell.isMerged && cell.master !== cell) return;
        const val = cell.value;
        let display = "";

        if (val !== null && typeof val === "object" && "formula" in val) {
          formulaCount += 1;
          const res = (val as { result?: CellValue }).result;
          if (res !== undefined) extractedCells[`${sheet.name}!${cell.address}`] = res;
          const errLit = containsExcelErrorLiteral(res);
          if (errLit) {
            errors.push(
              makeIssue(
                sheet.name,
                cell.address,
                "FORMULA_ERROR",
                `Cell ${sheet.name}!${cell.address} cached result is ${errLit}`,
              ),
            );
          }
          const colType = inferColumnTypeFromNumFmt(cell.numFmt);
          display =
            res !== undefined && res !== null
              ? typeof res === "number" && colType
                ? formatCellForWidth(res, colType)
                : String(res)
              : "";
        } else {
          if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
            extractedCells[`${sheet.name}!${cell.address}`] = val;
          }
          const errLit = containsExcelErrorLiteral(val);
          if (errLit) {
            errors.push(
              makeIssue(
                sheet.name,
                cell.address,
                "FORMULA_ERROR",
                `Cell ${sheet.name}!${cell.address} contains ${errLit}`,
              ),
            );
          }
          if (isTotalRow && colNumber > 1 && typeof val === "number") {
            errors.push(
              makeIssue(
                sheet.name,
                cell.address,
                "HARDCODED_TOTAL",
                `Hardcoded numeric literal (${val}) in total row "${firstCellVal}" at ${sheet.name}!${cell.address}`,
              ),
            );
          }
          const colType = inferColumnTypeFromNumFmt(cell.numFmt);
          display =
            val !== null && val !== undefined
              ? typeof val === "number" && colType
                ? formatCellForWidth(val, colType)
                : String(val)
              : "";
        }

        const spanCols = mergedHorizontalSpans.get(`${rowNumber}:${colNumber}`) ?? 1;
        const isOverflowBanner =
          colNumber === 1 &&
          rowNumber <= 2 &&
          typeof val === "string" &&
          (spanCols > 1 || row.getCell(2).value === null || row.getCell(2).value === undefined);
        if (!isOverflowBanner) {
          const chars = regular.getAdvanceWidth(display, 11) / zeroAdv / spanCols;
          const prev = colMaxChars.get(colNumber) ?? 0;
          if (chars > prev) colMaxChars.set(colNumber, chars);
        }
      });
    });

    for (const [colNum, maxChars] of colMaxChars.entries()) {
      const col = sheet.getColumn(colNum);
      const actualWidth = col.width;
      const minNeeded = Math.ceil(maxChars);
      if (actualWidth !== undefined && actualWidth < minNeeded) {
        const colLetter = colIndexToLetter(colNum);
        errors.push(
          makeIssue(
            sheet.name,
            colLetter,
            "TRUNCATION_RISK",
            `Column ${sheet.name}!${colLetter} width (${actualWidth}) is smaller than needed (${minNeeded})`,
          ),
        );
      }
    }
  }

  const chartAudit = auditXlsxChartData(buffer, extractedCells);
  for (const cerr of chartAudit.errors) {
    errors.push(makeIssue("Charts", undefined, "CHART_DATA_INVALID", cerr));
  }

  void letterToColIndex;
  return {
    ok: errors.length === 0,
    formulaCount,
    chartDataValid: chartAudit.chartDataValid,
    errors,
    warnings,
  };
}
