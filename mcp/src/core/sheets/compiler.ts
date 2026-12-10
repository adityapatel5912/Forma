import { getSheetCombo, type SheetComboPreset } from "./combos.js";
import type { CellValue, SheetCommand } from "./commands.js";
import { colIndexToLetter, evaluateGrid, isFormulaString } from "./formula.js";
import {
  autoHealWorkbook,
  buildSummaryFormula,
  buildWorkbookCellGrid,
  computeSheetColumnWidths,
  isNumericColumnType,
  lintWorkbook,
  resolveTableFormulaTemplate,
  type SheetLayout,
  type SheetLintResult,
} from "./linter.js";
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
  const spec = structuredClone(rawSpec);
  if (!options?.strict) {
    autoHealWorkbook(spec, { fontsDir: options?.fontsDir });
  }

  const combo = getSheetCombo(options?.comboOverride ?? spec.combo);
  const { grid, layouts, definedNamesRecord, formulaCount } = buildWorkbookCellGrid(spec);
  const evalOut = evaluateGrid(grid);
  const evaluatedCells = evalOut.cells;
  const { buffered: columnWidths } = computeSheetColumnWidths(
    spec,
    layouts,
    evaluatedCells,
    combo,
    options?.fontsDir,
  );
  const audit = lintWorkbook(spec, { fontsDir: options?.fontsDir });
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
        const headers = ["Assumption", "Value", "Unit"];
        headers.forEach((h, ci) => {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${colIndexToLetter(ci + 1)}${placed.headerRow}`,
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
          commands.push({
            op: "name.define",
            name: `Assump_${row.key}`,
            sheet: sheet.name,
            cell: pRow.valueCell,
          });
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
                ? resolveTableFormulaTemplate(col.formula, excelRow, placed.colLetters[ci])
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
            const op =
              rawBlock.summaryRow!.ops[col.key] ??
              (isNumericColumnType(col.type)
                ? col.type === "percent" || col.type === "multiple"
                  ? "AVERAGE"
                  : "SUM"
                : "NONE");
            const formula = buildSummaryFormula(op, ci, placed);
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

        if (rawBlock.table) {
          const bound = placedTablesByName.get(rawBlock.table);
          if (bound) {
            const { block: tBlock, placed: tPlaced } = bound;
            if (categories.length === 0 && tBlock.columns.length > 0) {
              const catCol = tPlaced.colLetters[0];
              categories = tBlock.rows.map((_, ri) =>
                String(evaluatedCells[`${sheet.name}!${catCol}${tPlaced.firstDataRow + ri}`] ?? ""),
              );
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
            }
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
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: up,
            ...(isFormulaString(val) ? { formula: val, value: evalVal } : { value: val }),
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
