import { getSheetCombo, type SheetComboPreset } from "./combos.js";
import type { CellValue, SheetCommand } from "./commands.js";
import { colIndexToLetter, evaluateGrid, isFormulaString, parseCellRef } from "./formula.js";
import {
  autoHealWorkbook,
  buildSummaryFormula,
  buildWorkbookCellGrid,
  computeSheetColumnWidths,
  isNumericColumnType,
  lintWorkbook,
  resolveSummaryOpForColumn,
  resolveTableFormulaTemplate,
  type SheetLayout,
  type SheetLintResult,
} from "./linter.js";
import { lowerFormulaSemanticRefs, type WorkbookLayoutMap } from "./semantic-refs.js";
import { isNativeSheet, type TableBlock, type WorkbookSpec } from "./schema.js";

/**
 * Compiles `book.forma.json` into ONE deterministic `SheetCommand[]` batch for
 * `SheetEngineAdapter` (`forma-sheets-cli.exe run --script` or MIT `exceljs` fallback).
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface CompiledWorkbook {
  ok: boolean;
  commands: SheetCommand[];
  combo: SheetComboPreset;
  layouts: Record<string, SheetLayout>;
  /** Pass 1 semantic layout map, echoed back to the agent in the `execute` response. */
  layoutMap: WorkbookLayoutMap;
  columnWidths: Record<string, Record<string, number>>;
  evaluatedCells: Record<string, CellValue>;
  definedNames: Record<string, string>;
  formulaCount: number;
  chartCount: number;
  passthroughSheets: string[];
  skippedLockedSheets: string[];
  audit: SheetLintResult;
  durationMs: number;
}

interface RangeRead {
  sheet: string;
  /** Normalized `A1:B2`. */
  a1: string;
  values: CellValue[][];
}

function splitQualified(ref: string, defaultSheet: string): { sheet: string; a1: string } {
  const bang = ref.lastIndexOf("!");
  if (bang === -1) return { sheet: defaultSheet, a1: ref.trim() };
  const sheet = ref
    .slice(0, bang)
    .trim()
    .replace(/^'/, "")
    .replace(/'$/, "");
  return { sheet, a1: ref.slice(bang + 1).trim() };
}

function readRangeCells(
  ref: string,
  defaultSheet: string,
  evaluatedCells: Record<string, CellValue>,
): RangeRead | undefined {
  const { sheet, a1 } = splitQualified(ref, defaultSheet);
  const [fromStr, toStr] = a1.split(":");
  const start = parseCellRef(fromStr);
  const end = parseCellRef(toStr ?? fromStr);
  if (!start || !end) return undefined;

  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);

  const values: CellValue[][] = [];
  for (let r = r1; r <= r2; r += 1) {
    const row: CellValue[] = [];
    for (let c = c1; c <= c2; c += 1) {
      row.push(evaluatedCells[`${sheet}!${colIndexToLetter(c)}${r}`] ?? null);
    }
    values.push(row);
  }
  return { sheet, a1: `${colIndexToLetter(c1)}${r1}:${colIndexToLetter(c2)}${r2}`, values };
}

/** `Sheet!A2:A7` -> `Sheet!$A$2:$A$7` (the form ECMA-376 `<c:f>` expects). */
function absoluteRange(sheet: string, a1: string): string {
  return `${sheet}!${a1.replace(/([A-Za-z]+)(\d+)/g, (_m, col: string, row: string) => `$${col}$${row}`)}`;
}

function headerCellAbove(a1: string): string | undefined {
  const parsed = parseCellRef(a1.split(":")[0]);
  if (!parsed || parsed.row <= 1) return undefined;
  return `${parsed.colStr}${parsed.row - 1}`;
}

function toNumber(v: CellValue): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Derives categories/series from a header-row range such as `@<TableId>[all]`. */
function deriveChartFromRange(
  range: string,
  defaultSheet: string,
  evaluatedCells: Record<string, CellValue>,
): {
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  categoriesRef: string;
  seriesRefs: string[];
  seriesNameRefs: string[];
} | undefined {
  const read = readRangeCells(range, defaultSheet, evaluatedCells);
  if (!read || read.values.length < 2 || read.values[0].length < 2) return undefined;

  const [fromStr, toStr] = read.a1.split(":");
  const start = parseCellRef(fromStr);
  const end = parseCellRef(toStr ?? fromStr);
  if (!start || !end) return undefined;
  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);

  const header = read.values[0];
  const dataRows = read.values.slice(1);
  const categories = dataRows.map((row) => (row[0] === null ? "" : String(row[0])));

  const series: Array<{ name: string; values: number[] }> = [];
  const seriesRefs: string[] = [];
  const seriesNameRefs: string[] = [];
  const seriesCols = Math.min(header.length - 1, 4);

  for (let c = 1; c <= seriesCols; c += 1) {
    const letter = colIndexToLetter(c1 + c);
    series.push({
      name: header[c] === null || header[c] === undefined ? `Series ${c}` : String(header[c]),
      values: dataRows.map((row) => toNumber(row[c] ?? null)),
    });
    seriesRefs.push(absoluteRange(read.sheet, `${letter}${r1 + 1}:${letter}${r2}`));
    seriesNameRefs.push(absoluteRange(read.sheet, `${letter}${r1}`));
  }

  return {
    categories,
    series,
    categoriesRef: absoluteRange(read.sheet, `${colIndexToLetter(c1)}${r1 + 1}:${colIndexToLetter(c1)}${r2}`),
    seriesRefs,
    seriesNameRefs,
  };
}

/** Copies bold/fill/border from the neighbouring header cell of the same row. */
function inheritHeaderStyle(
  commands: SheetCommand[],
  sheetName: string,
  cellA1: string,
): Partial<Extract<SheetCommand, { op: "cell.set" }>> | undefined {
  const parsed = parseCellRef(cellA1);
  if (!parsed) return undefined;

  for (const delta of [-1, 1]) {
    const neighbour = `${colIndexToLetter(parsed.col + delta)}${parsed.row}`;
    const cmd = commands.find(
      (c): c is Extract<SheetCommand, { op: "cell.set" }> =>
        c.op === "cell.set" && c.sheet === sheetName && c.cell === neighbour && Boolean(c.bold),
    );
    if (!cmd) continue;
    return {
      ...(cmd.bold !== undefined ? { bold: cmd.bold } : {}),
      ...(cmd.fillColor !== undefined ? { fillColor: cmd.fillColor } : {}),
      ...(cmd.fontColor !== undefined ? { fontColor: cmd.fontColor } : {}),
      ...(cmd.borderBottom !== undefined ? { borderBottom: cmd.borderBottom } : {}),
      ...(cmd.borderTop !== undefined ? { borderTop: cmd.borderTop } : {}),
    };
  }
  return undefined;
}

export function compileWorkbook(
  rawSpec: WorkbookSpec,
  options?: {
    fontsDir?: string;
    comboOverride?: string;
    skipLockedSheets?: boolean;
    strict?: boolean;
  },
): CompiledWorkbook {
  const t0 = performance.now();
  const healed = structuredClone(rawSpec);
  if (!options?.strict) {
    autoHealWorkbook(healed, { fontsDir: options?.fontsDir });
  }

  const combo = getSheetCombo(options?.comboOverride ?? healed.combo);
  // Pass 1 (layout map) + Pass 2 (semantic lowering) happen inside the grid build.
  const built = buildWorkbookCellGrid(healed);
  const spec = built.spec;
  const layouts = built.layouts;
  const layoutMap = built.layoutMap;
  const definedNamesRecord = built.definedNamesRecord;
  const formulaCount = built.formulaCount;
  const evalOut = evaluateGrid(built.grid);
  const evaluatedCells = evalOut.cells;
  const { buffered: columnWidths } = computeSheetColumnWidths(
    spec,
    layouts,
    evaluatedCells,
    combo,
    options?.fontsDir,
  );
  const audit = lintWorkbook(healed, { fontsDir: options?.fontsDir });
  // Ensure layouts carry the buffered/required widths from computeSheetColumnWidths
  for (const [name, layout] of Object.entries(layouts)) {
    if (audit.layouts[name]) {
      layout.columnWidths = audit.layouts[name].columnWidths;
      layout.requiredWidths = audit.layouts[name].requiredWidths;
    }
  }

  const commands: SheetCommand[] = [];
  const passthroughSheets: string[] = [];
  const skippedLockedSheets: string[] = [];
  let chartCount = 0;

  for (const sheet of spec.sheets) {
    if (!isNativeSheet(sheet)) {
      passthroughSheets.push(sheet.name);
      continue;
    }
    if (options?.skipLockedSheets && sheet.lockedByHuman) {
      skippedLockedSheets.push(sheet.name);
      continue;
    }

    const layout = layouts[sheet.name];
    commands.push({ op: "sheet.add", name: sheet.name });

    const placedTablesByName = new Map<
      string,
      { block: TableBlock; placed: Extract<SheetLayout["blocks"][number], { kind: "table" }> }
    >();
    for (const placed of layout.blocks) {
      if (placed.kind === "table") {
        const block = sheet.blocks[placed.blockIndex] as TableBlock;
        placedTablesByName.set(block.name, { block, placed });
      }
    }

    for (const placed of layout.blocks) {
      const rawBlock = sheet.blocks[placed.blockIndex];

      if (placed.kind === "kpi-banner" && rawBlock.kind === "kpi-banner") {
        placed.items.forEach((pos, idx) => {
          const item = rawBlock.items[idx];
          const colLetter = colIndexToLetter(pos.col);
          const labelCell = `${colLetter}${pos.labelRow}`;
          const valueCell = `${colLetter}${pos.valueRow}`;

          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: labelCell,
            value: item.label,
            bold: true,
            fillColor: combo.palette.headerWash,
            fontColor: combo.palette.inkMuted,
          });

          const numFmt = item.format ? combo.numberFormats[item.format] : undefined;
          const evalVal = evaluatedCells[`${sheet.name}!${valueCell}`] ?? item.value ?? 0;
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: valueCell,
            ...(item.formula ? { formula: item.formula, value: evalVal } : { value: evalVal }),
            ...(numFmt ? { numberFormat: numFmt } : {}),
            bold: true,
            fillColor: combo.palette.accentSoft,
            fontColor: combo.palette.accent,
          });

          if (pos.deltaRow && item.delta) {
            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: `${colLetter}${pos.deltaRow}`,
              value: item.delta,
              fontColor: combo.palette.inkMuted,
            });
          }
        });

        commands.push({ op: "row.height", sheet: sheet.name, row: placed.box.r1, height: 18 });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.box.r1 + 1, height: 26 });
      } else if (placed.kind === "assumptions" && rawBlock.kind === "assumptions") {
        placed.headers.forEach((h, ci) => {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[ci]}${placed.headerRow}`,
            value: h,
            bold: true,
            fillColor: combo.palette.headerWash,
            fontColor: combo.palette.headerInk,
          });
        });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.headerRow, height: 24 });

        placed.rows.forEach((pRow, idx) => {
          const row = rawBlock.rows[idx];
          const override = sheet.cellOverrides?.[pRow.valueCell];
          const rawVal = override !== undefined ? override : row.value;
          const evalVal = evaluatedCells[`${sheet.name}!${pRow.valueCell}`] ?? rawVal;
          const numFmt = combo.numberFormats[row.format ?? "decimal"];

          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: pRow.labelCell,
            value: row.label,
            fontColor: combo.palette.ink,
          });
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: pRow.valueCell,
            ...(isFormulaString(rawVal)
              ? { formula: rawVal, value: evalVal }
              : { value: rawVal }),
            numberFormat: numFmt,
            fontColor: isFormulaString(rawVal) ? combo.palette.formulaInk : combo.palette.inputInk,
          });
          if (row.unit) {
            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: pRow.unitCell,
              value: row.unit,
              fontColor: combo.palette.inkMuted,
            });
          }
          (rawBlock.extraColumns ?? []).forEach((extraCol, ei) => {
            const cell = pRow.extraCells[ei];
            if (!cell) return;
            const rawExtra =
              extraCol.key === "formulaName"
                ? (row.formulaName ?? "")
                : (row.extra?.[extraCol.key] ?? "");
            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell,
              value: rawExtra as CellValue,
              fontColor: combo.palette.inkMuted,
            });
          });
          commands.push({
            op: "name.define",
            name: `Assump_${row.key}`,
            sheet: sheet.name,
            cell: pRow.valueCell,
          });
          if (row.formulaName) {
            commands.push({
              op: "name.define",
              name: row.formulaName,
              sheet: sheet.name,
              cell: pRow.valueCell,
            });
          }
        });
      } else if (placed.kind === "table" && rawBlock.kind === "table") {
        rawBlock.columns.forEach((col, ci) => {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[ci]}${placed.headerRow}`,
            value: col.label,
            bold: true,
            fillColor: combo.palette.headerWash,
            fontColor: combo.palette.headerInk,
            borderBottom: "thin",
          });
        });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.headerRow, height: 24 });

        rawBlock.rows.forEach((rowObj, ri) => {
          const excelRow = placed.firstDataRow + ri;
          const useZebra = combo.modeling.zebra && ri % 2 === 1;
          rawBlock.columns.forEach((col, ci) => {
            const cellA1 = `${placed.colLetters[ci]}${excelRow}`;
            const override = sheet.cellOverrides?.[cellA1];
            const rawVal = override !== undefined ? override : (rowObj[col.key] ?? null);
            const effective =
              !isFormulaString(rawVal) && col.formula && override === undefined
                ? lowerFormulaSemanticRefs(
                    resolveTableFormulaTemplate(col.formula, excelRow, placed.colLetters[ci]),
                    { layoutMap, sheet: sheet.name, blockId: rawBlock.name, row: excelRow },
                  )
                : rawVal;
            const evalVal = evaluatedCells[`${sheet.name}!${cellA1}`] ?? effective;
            const isFormula = isFormulaString(effective);
            const isCrossSheet = isFormula && effective.includes("!");
            const fontColor = isCrossSheet
              ? combo.palette.linkInk
              : isFormula
                ? combo.palette.formulaInk
                : typeof effective === "number"
                  ? combo.palette.inputInk
                  : combo.palette.ink;

            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: cellA1,
              ...(isFormula ? { formula: effective, value: evalVal } : { value: effective }),
              numberFormat: combo.numberFormats[col.type],
              fontColor,
              ...(useZebra ? { fillColor: combo.palette.zebra } : {}),
            });
          });
        });

        if (placed.summaryRow && rawBlock.summaryRow) {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[0]}${placed.summaryRow}`,
            value: rawBlock.summaryRow.label,
            bold: true,
            fillColor: combo.palette.accentSoft,
            fontColor: combo.palette.ink,
            borderTop: "thin",
            borderBottom: combo.modeling.accountingTotals ? "double" : "thin",
          });

          rawBlock.columns.forEach((col, ci) => {
            if (ci === 0) return;
            const cellA1 = `${placed.colLetters[ci]}${placed.summaryRow}`;
            const op = resolveSummaryOpForColumn(rawBlock, col);
            const formula = buildSummaryFormula(op, ci, placed, rawBlock);
            const evalVal = evaluatedCells[`${sheet.name}!${cellA1}`] ?? 0;

            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: cellA1,
              ...(formula ? { formula, value: evalVal } : { value: "" }),
              numberFormat: combo.numberFormats[col.type],
              bold: true,
              fillColor: combo.palette.accentSoft,
              fontColor: combo.palette.formulaInk,
              borderTop: "thin",
              borderBottom: combo.modeling.accountingTotals ? "double" : "thin",
            });
          });
          commands.push({ op: "row.height", sheet: sheet.name, row: placed.summaryRow, height: 22 });
        }

        const lastCol = placed.colLetters[placed.colLetters.length - 1];
        commands.push({
          op: "insert.table",
          sheet: sheet.name,
          range: `${placed.colLetters[0]}${placed.headerRow}:${lastCol}${placed.lastDataRow}`,
          name: rawBlock.name,
          headerRow: true,
        });
      } else if (placed.kind === "chart" && rawBlock.kind === "chart") {
        let categories = rawBlock.categories ?? [];
        let series = rawBlock.series ?? [];
        let numberFormat: string | undefined;
        let categoriesRef: string | undefined;
        let seriesRefs: string[] | undefined;
        let seriesNameRefs: string[] | undefined;

        const boundName = rawBlock.table ?? rawBlock.source;

        if (boundName && !boundName.includes(":")) {
          const bound = placedTablesByName.get(boundName);
          if (bound) {
            const { block: tBlock, placed: tPlaced } = bound;
            if (categories.length === 0 && tBlock.columns.length > 0) {
              const catCol = tPlaced.colLetters[0];
              categories = tBlock.rows.map((_, ri) =>
                String(evaluatedCells[`${sheet.name}!${catCol}${tPlaced.firstDataRow + ri}`] ?? ""),
              );
              categoriesRef = `${sheet.name}!$${catCol}$${tPlaced.firstDataRow}:$${catCol}$${tPlaced.lastDataRow}`;
            }
            if (series.length === 0) {
              const numericCols = tBlock.columns
                .map((c, idx) => ({ col: c, letter: tPlaced.colLetters[idx] }))
                .filter((entry, idx) => idx > 0 && isNumericColumnType(entry.col.type))
                .slice(0, 4);

              if (numericCols.length > 0) {
                numberFormat = combo.numberFormats[numericCols[0].col.type];
              }
              series = numericCols.map((entry) => ({
                name: entry.col.label,
                values: tBlock.rows.map((_, ri) => {
                  const v =
                    evaluatedCells[`${sheet.name}!${entry.letter}${tPlaced.firstDataRow + ri}`];
                  return typeof v === "number" && Number.isFinite(v) ? v : 0;
                }),
              }));
              seriesRefs = numericCols.map(
                (entry) =>
                  `${sheet.name}!$${entry.letter}$${tPlaced.firstDataRow}:$${entry.letter}$${tPlaced.lastDataRow}`,
              );
              seriesNameRefs = numericCols.map(
                (entry) => `${sheet.name}!$${entry.letter}$${tPlaced.headerRow}`,
              );
            }
          }
        } else if (boundName && boundName.includes(":")) {
          // If a chart source used `@Table.(c1,c2)[header:*]` (single header row) or `[*]` (data rows),
          // expand to cover both header + data rows before reading series.
          let expandedRange = boundName;
          const [rawLeft, rawRight] = boundName.split("!");
          const localRange = rawRight ?? rawLeft;
          const [sStr, eStr] = localRange.split(":");
          const sRef = parseCellRef(sStr);
          const eRef = parseCellRef(eStr ?? sStr);
          if (sRef && eRef) {
            const ownerSheet = rawRight ? rawLeft : sheet.name;
            const ownerLayout = layouts[ownerSheet];
            const matchingTable = ownerLayout?.blocks.find(
              (b): b is Extract<SheetLayout["blocks"][number], { kind: "table" }> =>
                b.kind === "table" && sRef.col >= b.rect.c1 && eRef.col <= b.rect.c2,
            );
            if (matchingTable) {
              const prefix = rawRight ? `${ownerSheet}!` : "";
              if (sRef.row === eRef.row && sRef.row === matchingTable.headerRow) {
                expandedRange = `${prefix}${colIndexToLetter(sRef.col)}${matchingTable.headerRow}:${colIndexToLetter(eRef.col)}${matchingTable.lastDataRow}`;
              } else if (sRef.row === matchingTable.firstDataRow && matchingTable.headerRow > 0) {
                expandedRange = `${prefix}${colIndexToLetter(sRef.col)}${matchingTable.headerRow}:${colIndexToLetter(eRef.col)}${eRef.row}`;
              }
            }
          }
          const derived = deriveChartFromRange(expandedRange, sheet.name, evaluatedCells);
          if (derived) {
            if (categories.length === 0) categories = derived.categories;
            if (series.length === 0) series = derived.series;
            categoriesRef = derived.categoriesRef;
            seriesRefs = derived.seriesRefs;
            seriesNameRefs = derived.seriesNameRefs;
          }
        }

        if (rawBlock.categoriesRef) {
          const read = readRangeCells(rawBlock.categoriesRef, sheet.name, evaluatedCells);
          if (read) {
            categories = read.values.flat().map((v) => (v === null ? "" : String(v)));
            categoriesRef = absoluteRange(read.sheet, read.a1);
          }
        }

        if (rawBlock.seriesRefs && rawBlock.seriesRefs.length > 0) {
          const nextSeries: Array<{ name: string; values: number[] }> = [];
          const nextRefs: string[] = [];
          const nextNameRefs: string[] = [];
          rawBlock.seriesRefs.forEach((ref, i) => {
            const read = readRangeCells(ref, sheet.name, evaluatedCells);
            if (!read) return;
            const values = read.values
              .flat()
              .map((v) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0)))
              .map((v) => (Number.isFinite(v) ? v : 0));
            const headerCell = headerCellAbove(read.a1);
            const headerVal = headerCell
              ? evaluatedCells[`${read.sheet}!${headerCell}`]
              : undefined;
            const name =
              headerVal !== undefined && headerVal !== null && String(headerVal).length > 0
                ? String(headerVal)
                : (series[i]?.name ?? `Series ${i + 1}`);
            nextSeries.push({ name, values });
            nextRefs.push(absoluteRange(read.sheet, read.a1));
            if (headerCell) nextNameRefs.push(absoluteRange(read.sheet, headerCell));
          });
          if (nextSeries.length > 0) {
            series = nextSeries;
            seriesRefs = nextRefs;
            seriesNameRefs = nextNameRefs;
          }
        }

        if (categories.length > 0 && series.length > 0) {
          chartCount += 1;
          commands.push({
            op: "insert.chart",
            sheet: sheet.name,
            type: rawBlock.type,
            ...(rawBlock.title ? { title: rawBlock.title } : {}),
            categories,
            series,
            anchor: placed.anchor,
            ...(numberFormat ? { numberFormat } : {}),
            ...(categoriesRef ? { categoriesRef } : {}),
            ...(seriesRefs ? { seriesRefs } : {}),
            ...(seriesNameRefs ? { seriesNameRefs } : {}),
          });
        }
      }
    }

    for (const rawBlock of sheet.blocks) {
      if (rawBlock.kind !== "conditionalRules") continue;
      for (const rule of rawBlock.rules) {
        commands.push({
          op: "home.conditionalFormat",
          sheet: sheet.name,
          range: rule.range,
          rule: {
            type: rule.type,
            ...(rule.positiveColor ? { positiveColor: rule.positiveColor } : {}),
            ...(rule.negativeColor ? { negativeColor: rule.negativeColor } : {}),
            ...(rule.threshold !== undefined ? { threshold: rule.threshold } : {}),
            ...(rule.direction ? { direction: rule.direction } : {}),
            ...(rule.n !== undefined ? { n: rule.n } : {}),
            ...(rule.color ? { color: rule.color } : {}),
          },
        });
      }
    }

    if (sheet.cellOverrides) {
      for (const [a1, val] of Object.entries(sheet.cellOverrides)) {
        const up = a1.toUpperCase();
        const alreadyPlaced = commands.some(
          (c) => c.op === "cell.set" && c.sheet === sheet.name && c.cell === up,
        );
        if (!alreadyPlaced) {
          const evalVal = evaluatedCells[`${sheet.name}!${up}`] ?? val;
          // An override that lands on a header row inherits the neighbouring
          // header cell's fill/font/border so it never reads as a stray cell.
          const inherited = inheritHeaderStyle(commands, sheet.name, up);
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: up,
            ...(isFormulaString(val) ? { formula: val, value: evalVal } : { value: val }),
            ...(inherited ?? {}),
          });
        }
      }
    }

    const sheetWidths = columnWidths[sheet.name] ?? {};
    for (const col of Object.keys(sheetWidths).sort()) {
      commands.push({
        op: "column.width",
        sheet: sheet.name,
        column: col,
        width: sheetWidths[col],
      });
    }

    if (combo.modeling.freezeBelowHeader) {
      commands.push({
        op: "view.freezePanes",
        sheet: sheet.name,
        cell: layout.freezeCell,
      });
    }

    const hideGridlines =
      sheet.hideGridlines ??
      (layout.isDashboard ? combo.modeling.hideDashboardGridlines : false);

    commands.push({
      op: "page.setup",
      sheet: sheet.name,
      orientation: "landscape",
      fitToWidth: combo.modeling.fitToWidth,
      printArea: layout.printArea,
      hideGridlines,
    });
  }

  return {
    ok: audit.ok,
    commands,
    combo,
    layouts,
    layoutMap,
    columnWidths,
    evaluatedCells,
    definedNames: definedNamesRecord,
    formulaCount,
    chartCount,
    passthroughSheets,
    skippedLockedSheets,
    audit,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}
