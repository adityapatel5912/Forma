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

interface ResolvedChartSpan {
  sheet: string;
  c1: number;
  c2: number;
  dataR1: number;
  dataR2: number;
  headerRow?: number;
}

/**
 * Expands `[header:*]` (single header row) or strips headers from `[all]` / multi-row
 * refs against the enclosing table so chart `cat` and `val` ranges always plot data rows
 * (never the header row with zeroed caches) and preserve `headerRow` for `<c:tx>`.
 */
function resolveTableChartSpan(
  ref: string,
  defaultSheet: string,
  layouts: Record<string, SheetLayout>,
): ResolvedChartSpan | undefined {
  const { sheet, a1 } = splitQualified(ref, defaultSheet);
  const [fromStr, toStr] = a1.split(":");
  const sRef = parseCellRef(fromStr);
  const eRef = parseCellRef(toStr ?? fromStr);
  if (!sRef || !eRef) return undefined;

  const r1 = Math.min(sRef.row, eRef.row);
  const r2 = Math.max(sRef.row, eRef.row);
  const c1 = Math.min(sRef.col, eRef.col);
  const c2 = Math.max(sRef.col, eRef.col);

  const ownerLayout = layouts[sheet];
  const matchingTable = ownerLayout?.blocks.find(
    (b): b is Extract<SheetLayout["blocks"][number], { kind: "table" }> =>
      b.kind === "table" &&
      c1 >= b.rect.c1 &&
      c2 <= b.rect.c2 &&
      (r1 === b.headerRow || (r1 >= b.headerRow && r2 <= (b.summaryRow ?? b.lastDataRow))),
  );

  if (matchingTable && matchingTable.firstDataRow > 0 && matchingTable.lastDataRow >= matchingTable.firstDataRow) {
    if (r1 === matchingTable.headerRow) {
      const dataR2 = r2 === r1 ? matchingTable.lastDataRow : Math.min(r2, matchingTable.lastDataRow);
      return {
        sheet,
        c1,
        c2,
        dataR1: matchingTable.firstDataRow,
        dataR2: Math.max(matchingTable.firstDataRow, dataR2),
        headerRow: matchingTable.headerRow,
      };
    }
    return {
      sheet,
      c1,
      c2,
      dataR1: r1,
      dataR2: Math.min(r2, matchingTable.lastDataRow),
      headerRow: matchingTable.headerRow,
    };
  }

  return {
    sheet,
    c1,
    c2,
    dataR1: r1,
    dataR2: r2,
    headerRow: r1 > 1 ? r1 - 1 : undefined,
  };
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
      ...(cmd.fontName !== undefined ? { fontName: cmd.fontName } : {}),
      ...(cmd.fontSize !== undefined ? { fontSize: cmd.fontSize } : {}),
      ...(cmd.fillColor !== undefined ? { fillColor: cmd.fillColor } : {}),
      ...(cmd.fontColor !== undefined ? { fontColor: cmd.fontColor } : {}),
      ...(cmd.align !== undefined ? { align: cmd.align } : {}),
      ...(cmd.verticalAlign !== undefined ? { verticalAlign: cmd.verticalAlign } : {}),
      ...(cmd.indent !== undefined ? { indent: cmd.indent } : {}),
      ...(cmd.wrapText !== undefined ? { wrapText: cmd.wrapText } : {}),
      ...(cmd.borderBottom !== undefined ? { borderBottom: cmd.borderBottom } : {}),
      ...(cmd.borderTop !== undefined ? { borderTop: cmd.borderTop } : {}),
      ...(cmd.borderLeft !== undefined ? { borderLeft: cmd.borderLeft } : {}),
      ...(cmd.borderRight !== undefined ? { borderRight: cmd.borderRight } : {}),
      ...(cmd.borderColor !== undefined ? { borderColor: cmd.borderColor } : {}),
      ...(cmd.borderLeftColor !== undefined ? { borderLeftColor: cmd.borderLeftColor } : {}),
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

  // Index known formatted cells (`Sheet!A1 -> numFmt`) so linked KPI tiles and
  // cellOverrides inherit `$#,##0.0"M"` / `0.0%` instead of displaying `General`.
  const cellFormatIndex = new Map<string, string>();
  for (const s of spec.sheets) {
    if (!isNativeSheet(s)) continue;
    const lyt = layouts[s.name];
    for (const pl of lyt.blocks) {
      const rb = s.blocks[pl.blockIndex];
      if (pl.kind === "assumptions" && rb.kind === "assumptions") {
        pl.rows.forEach((pr, ri) => {
          const fmt = combo.numberFormats[rb.rows[ri].format ?? "decimal"];
          cellFormatIndex.set(`${s.name}!${pr.valueCell.toUpperCase()}`, fmt);
        });
      } else if (pl.kind === "table" && rb.kind === "table") {
        rb.rows.forEach((_, ri) => {
          const excelRow = pl.firstDataRow + ri;
          rb.columns.forEach((col, ci) => {
            cellFormatIndex.set(`${s.name}!${pl.colLetters[ci]}${excelRow}`, combo.numberFormats[col.type]);
          });
        });
        if (pl.summaryRow) {
          rb.columns.forEach((col, ci) => {
            if (ci > 0) {
              cellFormatIndex.set(`${s.name}!${pl.colLetters[ci]}${pl.summaryRow}`, combo.numberFormats[col.type]);
            }
          });
        }
      }
    }
  }
  const inferFormatFromFormula = (defaultSheet: string, expr: unknown): string | undefined => {
    if (typeof expr !== "string" || !expr.startsWith("=")) return undefined;
    const direct = /^=\s*(?:([A-Za-z0-9_]+)!)?\$?([A-Za-z]+)\$?(\d+)\s*$/.exec(expr);
    if (!direct) return undefined;
    const targetSheet = direct[1] ?? defaultSheet;
    const targetCell = `${direct[2].toUpperCase()}${direct[3]}`;
    return cellFormatIndex.get(`${targetSheet}!${targetCell}`);
  };
  const resolveExplicitFormat = (rawFmt: string | undefined): string | undefined => {
    if (!rawFmt) return undefined;
    if (rawFmt in combo.numberFormats) {
      return combo.numberFormats[rawFmt as keyof typeof combo.numberFormats];
    }
    return rawFmt;
  };

  const resolveNumFmt = (rawFmt: string, zeroDash?: boolean): string => {
    if (!zeroDash) return rawFmt;
    const parts = rawFmt.split(";");
    if (parts.length === 2) return `${parts[0]};${parts[1]};"-"`;
    if (parts.length === 1 && rawFmt !== "General") return `${rawFmt};(${rawFmt});"-"`;
    return rawFmt;
  };
  const workbookFont = spec.fontFamily ?? combo.fontFamily ?? "Inter";
  const monoFontName = "IBM Plex Mono";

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

    if (layout.bannerTitle && layout.bannerTitleRow) {
      const spanEndCol = colIndexToLetter(Math.max(2, layout.bannerSpanCols ?? 4));
      commands.push({
        op: "cell.set",
        sheet: sheet.name,
        cell: `A${layout.bannerTitleRow}`,
        value: layout.bannerTitle,
        bold: true,
        fontName: workbookFont,
        fontSize: 15,
        align: "left",
        verticalAlign: "middle",
        indent: 1,
        wrapText: false,
        fontColor: combo.palette.ink,
        borderBottom: "medium",
        borderColor: combo.palette.accent,
      });
      for (let bc = 2; bc <= (layout.bannerSpanCols ?? 4); bc += 1) {
        commands.push({
          op: "cell.set",
          sheet: sheet.name,
          cell: `${colIndexToLetter(bc)}${layout.bannerTitleRow}`,
          fontName: workbookFont,
          borderBottom: "medium",
          borderColor: combo.palette.accent,
        });
      }
      commands.push({
        op: "range.merge",
        sheet: sheet.name,
        range: `A${layout.bannerTitleRow}:${spanEndCol}${layout.bannerTitleRow}`,
      });
      commands.push({ op: "row.height", sheet: sheet.name, row: layout.bannerTitleRow, height: 32 });
      if (layout.bannerSubtitle && layout.bannerSubtitleRow) {
        commands.push({
          op: "cell.set",
          sheet: sheet.name,
          cell: `A${layout.bannerSubtitleRow}`,
          value: layout.bannerSubtitle,
          fontName: workbookFont,
          fontSize: 10,
          align: "left",
          verticalAlign: "middle",
          indent: 1,
          wrapText: false,
          fontColor: combo.palette.inkMuted,
        });
        commands.push({
          op: "range.merge",
          sheet: sheet.name,
          range: `A${layout.bannerSubtitleRow}:${spanEndCol}${layout.bannerSubtitleRow}`,
        });
        commands.push({ op: "row.height", sheet: sheet.name, row: layout.bannerSubtitleRow, height: 18 });
      }
    }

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
        let hasDeltaRow = false;
        const kpiFill = combo.id === "swiss-editorial-sheet" ? "#FAF9F6" : "#FFFFFF";
        placed.items.forEach((pos, idx) => {
          const item = rawBlock.items[idx];
          const colLetter = colIndexToLetter(pos.col);
          const endLetter = colIndexToLetter(pos.colEnd);
          const isMergedTile = pos.colEnd > pos.col;
          const labelCell = `${colLetter}${pos.labelRow}`;
          const valueCell = `${colLetter}${pos.valueRow}`;

          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: labelCell,
            value: item.label.toUpperCase(),
            bold: true,
            fontName: workbookFont,
            fontSize: 9,
            align: "center",
            verticalAlign: "middle",
            wrapText: false,
            fillColor: kpiFill,
            fontColor: combo.palette.inkMuted,
            borderTop: "thin",
            borderLeft: "thick",
            ...(!isMergedTile ? { borderRight: "thin" as const } : {}),
            borderColor: combo.palette.border,
            borderLeftColor: combo.palette.accent,
          });
          if (isMergedTile) {
            for (let tc = pos.col + 1; tc <= pos.colEnd; tc += 1) {
              commands.push({
                op: "cell.set",
                sheet: sheet.name,
                cell: `${colIndexToLetter(tc)}${pos.labelRow}`,
                fontName: workbookFont,
                fillColor: kpiFill,
                borderTop: "thin",
                ...(tc === pos.colEnd ? { borderRight: "thin" as const } : {}),
                borderColor: combo.palette.border,
              });
            }
            commands.push({
              op: "range.merge",
              sheet: sheet.name,
              range: `${colLetter}${pos.labelRow}:${endLetter}${pos.labelRow}`,
            });
          }

          const numFmt =
            (item.format ? combo.numberFormats[item.format] : undefined) ??
            inferFormatFromFormula(sheet.name, item.formula);
          const evalVal = evaluatedCells[`${sheet.name}!${valueCell}`] ?? item.value ?? 0;
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: valueCell,
            ...(item.formula ? { formula: item.formula, value: evalVal } : { value: evalVal }),
            ...(numFmt ? { numberFormat: numFmt } : {}),
            bold: true,
            fontName: workbookFont,
            fontSize: 16,
            align: "center",
            verticalAlign: "middle",
            wrapText: false,
            fillColor: kpiFill,
            fontColor: combo.palette.ink,
            borderLeft: "thick",
            ...(!isMergedTile ? { borderRight: "thin" as const } : {}),
            ...(!pos.deltaRow ? { borderBottom: "thin" as const } : {}),
            borderColor: combo.palette.border,
            borderLeftColor: combo.palette.accent,
          });
          if (isMergedTile) {
            for (let tc = pos.col + 1; tc <= pos.colEnd; tc += 1) {
              commands.push({
                op: "cell.set",
                sheet: sheet.name,
                cell: `${colIndexToLetter(tc)}${pos.valueRow}`,
                fontName: workbookFont,
                fillColor: kpiFill,
                ...(!pos.deltaRow ? { borderBottom: "thin" as const } : {}),
                ...(tc === pos.colEnd ? { borderRight: "thin" as const } : {}),
                borderColor: combo.palette.border,
              });
            }
            commands.push({
              op: "range.merge",
              sheet: sheet.name,
              range: `${colLetter}${pos.valueRow}:${endLetter}${pos.valueRow}`,
            });
          }

          if (pos.deltaRow) {
            hasDeltaRow = true;
            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: `${colLetter}${pos.deltaRow}`,
              value: item.delta ?? "",
              fontName: workbookFont,
              fontSize: 9,
              align: "center",
              verticalAlign: "middle",
              wrapText: false,
              fillColor: kpiFill,
              fontColor: combo.palette.inkMuted,
              borderBottom: "thin",
              borderLeft: "thick",
              ...(!isMergedTile ? { borderRight: "thin" as const } : {}),
              borderColor: combo.palette.border,
              borderLeftColor: combo.palette.accent,
            });
            if (isMergedTile) {
              for (let tc = pos.col + 1; tc <= pos.colEnd; tc += 1) {
                commands.push({
                  op: "cell.set",
                  sheet: sheet.name,
                  cell: `${colIndexToLetter(tc)}${pos.deltaRow}`,
                  fontName: workbookFont,
                  fillColor: kpiFill,
                  borderBottom: "thin",
                  ...(tc === pos.colEnd ? { borderRight: "thin" as const } : {}),
                  borderColor: combo.palette.border,
                });
              }
              commands.push({
                op: "range.merge",
                sheet: sheet.name,
                range: `${colLetter}${pos.deltaRow}:${endLetter}${pos.deltaRow}`,
              });
            }
          }
        });

        commands.push({ op: "row.height", sheet: sheet.name, row: placed.box.r1, height: 22 });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.box.r1 + 1, height: 30 });
        if (hasDeltaRow) {
          commands.push({ op: "row.height", sheet: sheet.name, row: placed.box.r1 + 2, height: 20 });
        }
      } else if (placed.kind === "assumptions" && rawBlock.kind === "assumptions") {
        placed.headers.forEach((h, ci) => {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[ci]}${placed.headerRow}`,
            value: h,
            bold: true,
            fontName: workbookFont,
            fontSize: 10,
            align: "center",
            verticalAlign: "middle",
            wrapText: false,
            fillColor: combo.palette.headerWash,
            fontColor: combo.palette.headerInk,
            borderTop: "thin",
            borderBottom: "medium",
            borderColor: combo.palette.totalRule,
          });
        });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.headerRow, height: 30 });

        placed.rows.forEach((pRow, idx) => {
          const row = rawBlock.rows[idx];
          const override = sheet.cellOverrides?.[pRow.valueCell];
          const rawVal = override !== undefined ? override : row.value;
          const evalVal = evaluatedCells[`${sheet.name}!${pRow.valueCell}`] ?? rawVal;
          const numFmt = resolveNumFmt(
            combo.numberFormats[row.format ?? "decimal"],
            sheet.showZerosAsDash ?? spec.showZerosAsDash,
          );
          const useZebra = combo.modeling.zebra && idx % 2 === 1;
          const rowFill = useZebra ? { fillColor: "#FAF9F6" } : {};

          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: pRow.labelCell,
            value: row.label,
            fontName: workbookFont,
            fontSize: 10,
            align: "left",
            verticalAlign: "middle",
            indent: 1,
            wrapText: false,
            fontColor: combo.palette.ink,
            borderBottom: "thin",
            borderColor: "#E5E1D8",
            ...rowFill,
          });
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: pRow.valueCell,
            ...(isFormulaString(rawVal)
              ? { formula: rawVal, value: evalVal }
              : { value: rawVal }),
            numberFormat: numFmt,
            fontName: workbookFont,
            fontSize: 10,
            align: "right",
            verticalAlign: "middle",
            indent: 1,
            wrapText: false,
            fontColor: isFormulaString(rawVal) ? combo.palette.formulaInk : combo.palette.inputInk,
            borderBottom: "thin",
            borderColor: "#E5E1D8",
            ...rowFill,
          });
          if (row.unit || useZebra) {
            commands.push({
              op: "cell.set",
              sheet: sheet.name,
              cell: pRow.unitCell,
              value: row.unit ?? "",
              fontName: workbookFont,
              fontSize: 10,
              align: "center",
              verticalAlign: "middle",
              wrapText: false,
              fontColor: combo.palette.inkMuted,
              borderBottom: "thin",
              borderColor: "#E5E1D8",
              ...rowFill,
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
              fontName: extraCol.key === "formulaName" ? monoFontName : workbookFont,
              fontSize: extraCol.key === "formulaName" ? 9.5 : 10,
              align: "left",
              verticalAlign: "middle",
              indent: 1,
              wrapText: false,
              fontColor: combo.palette.inkMuted,
              borderBottom: "thin",
              borderColor: "#E5E1D8",
              ...rowFill,
            });
          });
          commands.push({ op: "row.height", sheet: sheet.name, row: pRow.row, height: 21 });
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
        const zeroDash = rawBlock.showZerosAsDash ?? sheet.showZerosAsDash ?? spec.showZerosAsDash;
        rawBlock.columns.forEach((col, ci) => {
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[ci]}${placed.headerRow}`,
            value: col.label,
            bold: true,
            fontName: workbookFont,
            fontSize: 10,
            align: "center",
            verticalAlign: "middle",
            wrapText: false,
            fillColor: combo.palette.headerWash,
            fontColor: combo.palette.headerInk,
            borderTop: "thin",
            borderBottom: "medium",
            borderColor: combo.palette.totalRule,
          });
        });
        commands.push({ op: "row.height", sheet: sheet.name, row: placed.headerRow, height: 30 });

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
              numberFormat: resolveNumFmt(combo.numberFormats[col.type], zeroDash),
              fontName: workbookFont,
              fontSize: 10,
              align:
                ci === 0
                  ? "left"
                  : isNumericColumnType(col.type) || typeof effective === "number"
                    ? "right"
                    : "center",
              verticalAlign: "middle",
              indent: 1,
              wrapText: false,
              fontColor,
              borderBottom: "thin",
              borderColor: "#E5E1D8",
              ...(useZebra ? { fillColor: "#FAF9F6" } : {}),
            });
          });
          commands.push({ op: "row.height", sheet: sheet.name, row: excelRow, height: 21 });
        });

        if (placed.summaryRow && rawBlock.summaryRow) {
          let summaryLabel = rawBlock.summaryRow.label;
          if (summaryLabel.trim().toLowerCase() === "total") {
            const opStrs = Object.values(rawBlock.summaryRow.ops ?? {}).map((o) =>
              typeof o === "string"
                ? o.toUpperCase()
                : typeof o === "object" && o !== null && "op" in o
                  ? String((o as { op: unknown }).op).toUpperCase()
                  : "",
            );
            const hasSum = opStrs.includes("SUM");
            const hasAvg = opStrs.includes("AVERAGE");
            if (hasAvg && hasSum) summaryLabel = "Total / Avg";
            else if (hasAvg && !hasSum) summaryLabel = "Average";
          }
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: `${placed.colLetters[0]}${placed.summaryRow}`,
            value: summaryLabel,
            bold: true,
            fontName: workbookFont,
            fontSize: 10,
            align: "left",
            verticalAlign: "middle",
            indent: 1,
            wrapText: false,
            fillColor: combo.palette.accentSoft,
            fontColor: combo.palette.ink,
            borderTop: "thin",
            borderBottom: combo.modeling.accountingTotals ? "double" : "thin",
            borderColor: combo.palette.totalRule,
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
              numberFormat: resolveNumFmt(combo.numberFormats[col.type], zeroDash),
              bold: true,
              fontName: workbookFont,
              fontSize: 10,
              align: isNumericColumnType(col.type) ? "right" : "center",
              verticalAlign: "middle",
              indent: 1,
              wrapText: false,
              fillColor: combo.palette.accentSoft,
              fontColor: combo.palette.formulaInk,
              borderTop: "thin",
              borderBottom: combo.modeling.accountingTotals ? "double" : "thin",
              borderColor: combo.palette.totalRule,
            });
          });
          commands.push({ op: "row.height", sheet: sheet.name, row: placed.summaryRow, height: 26 });
        }

        const lastCol = placed.colLetters[placed.colLetters.length - 1];
        commands.push({
          op: "insert.table",
          sheet: sheet.name,
          range: `${placed.colLetters[0]}${placed.headerRow}:${lastCol}${placed.lastDataRow}`,
          name: rawBlock.name,
          headerRow: true,
        });
        rawBlock.columns.forEach((col, ci) => {
          if (
            col.dataBars ||
            (rawBlock.dataBars && /\b(delta|growth|variance)\b/i.test(col.label))
          ) {
            const colLetter = placed.colLetters[ci];
            commands.push({
              op: "home.conditionalFormat",
              sheet: sheet.name,
              range: `${colLetter}${placed.firstDataRow}:${colLetter}${placed.lastDataRow}`,
              rule: {
                type: "data-bars",
                color: combo.palette.accent,
              },
            });
          }
        });
      } else if (placed.kind === "chart" && rawBlock.kind === "chart") {
        let categories = rawBlock.categories ?? [];
        let series = rawBlock.series ?? [];
        let numberFormat: string | undefined;
        let categoriesRef: string | undefined;
        let seriesRefs: string[] | undefined;
        let seriesNameRefs: string[] | undefined;

        if (rawBlock.table && rawBlock.source) {
          audit.warnings.push({
            sheet: sheet.name,
            ref: placed.anchor,
            location: `${sheet.name}!${placed.anchor}`,
            code: "CHART_SOURCE_PRECEDENCE",
            message: `Chart "${rawBlock.title ?? "Chart"}" specified both "table" and "source"; using "source".`,
            reason: `Chart specified both "table" and "source".`,
          });
        }

        const boundName = rawBlock.source ?? rawBlock.table;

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
          const span = resolveTableChartSpan(boundName, sheet.name, layouts);
          const expandedRange =
            span && span.headerRow !== undefined
              ? `${span.sheet}!${colIndexToLetter(span.c1)}${span.headerRow}:${colIndexToLetter(span.c2)}${span.dataR2}`
              : boundName;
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
          const span = resolveTableChartSpan(rawBlock.categoriesRef, sheet.name, layouts);
          if (span) {
            const catCol = colIndexToLetter(span.c1);
            const catA1 = `${catCol}${span.dataR1}:${catCol}${span.dataR2}`;
            const read = readRangeCells(`${span.sheet}!${catA1}`, sheet.name, evaluatedCells);
            if (read) {
              categories = read.values.flat().map((v) => (v === null ? "" : String(v)));
              categoriesRef = absoluteRange(read.sheet, read.a1);
            }
          }
        }

        if (rawBlock.seriesRefs && rawBlock.seriesRefs.length > 0) {
          const nextSeries: Array<{ name: string; values: number[] }> = [];
          const nextRefs: string[] = [];
          const nextNameRefs: string[] = [];
          rawBlock.seriesRefs.forEach((ref) => {
            const span = resolveTableChartSpan(ref, sheet.name, layouts);
            if (!span) return;
            for (let c = span.c1; c <= span.c2 && nextSeries.length < 4; c += 1) {
              const letter = colIndexToLetter(c);
              const colA1 = `${letter}${span.dataR1}:${letter}${span.dataR2}`;
              const read = readRangeCells(`${span.sheet}!${colA1}`, sheet.name, evaluatedCells);
              if (!read) continue;
              const values = read.values
                .flat()
                .map((v) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v ?? 0)))
                .map((v) => (Number.isFinite(v) ? v : 0));
              const headerCell = span.headerRow !== undefined
                ? `${letter}${span.headerRow}`
                : headerCellAbove(read.a1);
              const headerVal = headerCell
                ? evaluatedCells[`${read.sheet}!${headerCell}`]
                : undefined;
              const serIdx = nextSeries.length;
              const name =
                headerVal !== undefined && headerVal !== null && String(headerVal).length > 0
                  ? String(headerVal)
                  : (series[serIdx]?.name ?? `Series ${serIdx + 1}`);
              nextSeries.push({ name, values });
              nextRefs.push(absoluteRange(read.sheet, read.a1));
              if (headerCell) nextNameRefs.push(absoluteRange(read.sheet, headerCell));
              if (!numberFormat) {
                const sampleCellFmt = cellFormatIndex.get(`${read.sheet}!${letter}${span.dataR1}`);
                if (sampleCellFmt) numberFormat = sampleCellFmt;
              }
            }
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
            widthCols: placed.box.c2 - placed.box.c1 + 1,
            heightRows: placed.box.r2 - placed.box.r1 + 1,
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
          const inferredFmt =
            resolveExplicitFormat(sheet.cellFormats?.[a1] ?? sheet.cellFormats?.[up]) ??
            inferFormatFromFormula(sheet.name, val);
          const isNumericOverride = typeof evalVal === "number" || Boolean(inferredFmt);
          commands.push({
            op: "cell.set",
            sheet: sheet.name,
            cell: up,
            ...(isFormulaString(val) ? { formula: val, value: evalVal } : { value: val }),
            ...(inferredFmt ? { numberFormat: inferredFmt } : {}),
            fontName: workbookFont,
            fontSize: inherited?.bold ? 10 : isNumericOverride ? 14 : 10,
            bold: inherited?.bold ?? isNumericOverride,
            align: inherited?.bold ? "center" : isNumericOverride ? "right" : "left",
            verticalAlign: "middle",
            indent: inherited?.bold ? 0 : 1,
            wrapText: false,
            ...(isNumericOverride && !inherited ? { fillColor: "#FFFFFF", borderTop: "thin", borderBottom: "thin", borderLeft: "thick", borderRight: "thin", borderColor: "#E5E1D8", borderLeftColor: combo.palette.accent } : {}),
            ...(inherited ?? {}),
          });
          if (isNumericOverride && !inherited) {
            const rowNumMatch = /\d+$/.exec(up);
            if (rowNumMatch) {
              commands.push({ op: "row.height", sheet: sheet.name, row: Number(rowNumMatch[0]), height: 30 });
            }
          }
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
    const fitToWidth =
      sheet.fitToWidth === undefined
        ? combo.modeling.fitToWidth
        : sheet.fitToWidth === false
          ? 0
          : sheet.fitToWidth === true
            ? 1
            : sheet.fitToWidth;
    const fitToHeight =
      sheet.fitToHeight === undefined
        ? 0
        : sheet.fitToHeight === false
          ? 0
          : sheet.fitToHeight === true
            ? 1
            : sheet.fitToHeight;

    commands.push({
      op: "page.setup",
      sheet: sheet.name,
      orientation: "landscape",
      fitToWidth,
      fitToHeight,
      printArea: layout.printArea,
      hideGridlines,
    });
  }

  for (const cmd of commands) {
    if (cmd.op !== "insert.chart") continue;
    if (cmd.categories.length === 0 || cmd.series.length === 0) {
      audit.errors.push({
        sheet: cmd.sheet,
        ref: cmd.anchor,
        location: `${cmd.sheet}!${cmd.anchor}`,
        code: "CHART_DATA_INVALID",
        message: `Chart "${cmd.title ?? cmd.anchor}" has empty categories or series.`,
        reason: `Chart "${cmd.title ?? cmd.anchor}" has empty categories or series.`,
      });
      continue;
    }
    cmd.series.forEach((s, si) => {
      if (s.values.length !== cmd.categories.length) {
        audit.errors.push({
          sheet: cmd.sheet,
          ref: cmd.anchor,
          location: `${cmd.sheet}!${cmd.anchor}`,
          code: "CHART_DATA_INVALID",
          message: `Chart "${cmd.title ?? cmd.anchor}" series[${si}] length (${s.values.length}) !== category length (${cmd.categories.length}).`,
          reason: `Chart series point count mismatch.`,
        });
      }
      const ref = cmd.seriesRefs?.[si];
      if (ref) {
        const read = readRangeCells(ref, cmd.sheet, evaluatedCells);
        if (!read || read.values.length === 0) {
          audit.errors.push({
            sheet: cmd.sheet,
            ref: cmd.anchor,
            location: `${cmd.sheet}!${cmd.anchor}`,
            code: "CHART_DATA_INVALID",
            message: `Chart "${cmd.title ?? cmd.anchor}" series[${si}] ref "${ref}" resolved to no cells.`,
            reason: `Chart series ref resolved to empty cells.`,
          });
        } else {
          const flat = read.values.flat();
          if (flat.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
            audit.errors.push({
              sheet: cmd.sheet,
              ref: cmd.anchor,
              location: `${cmd.sheet}!${cmd.anchor}`,
              code: "CHART_DATA_INVALID",
              message: `Chart "${cmd.title ?? cmd.anchor}" series[${si}] ref "${ref}" contains non-numeric cells (likely a header row).`,
              reason: `Chart series ref contains non-numeric cells.`,
            });
          }
        }
      }
    });
  }
  audit.ok = audit.errors.length === 0;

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
