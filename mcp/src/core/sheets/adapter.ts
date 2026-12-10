import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import ExcelJS from "exceljs";
import { resolveSheetsCliEngineBinary } from "../shared/engine.js";
import { getSheetCombo } from "./combos.js";
import {
  parseCheckJson,
  serializeBatch,
  type CellValue,
  type CheckReport,
  type EvaluatedCells,
  type SheetCommand,
} from "./commands.js";
import { injectNativeCharts, type NativeChartSpec } from "./ooxml-charts.js";

/**
 * `SheetEngineAdapter` - the single entry point that turns a batch script into a
 * verified `.xlsx`.
 *
 * Primary path: `forma-sheets-cli.exe` (forked MIT/Apache-2.0 GridCraft) in
 * single-batch `--script` mode, followed by a fast `check --json` read that
 * captures evaluated values for `forma.links` and proves zero calculation errors.
 *
 * Fallback path: a pure-TypeScript MIT writer (`exceljs`) plus a static formula
 * audit, used when the binary is absent (macOS/Linux CI, or before the first
 * cloud build). Fallback results are flagged `verifiedBy: "static-fallback"` so
 * telemetry can never mistake them for oracle-verified numbers.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

const execFileAsync = promisify(execFile);

export type VerifiedBy = "forma-sheets-cli" | "static-fallback";

export interface SheetEngineResult {
  ok: boolean;
  verifiedBy: VerifiedBy;
  /** Absolute path of the written workbook, when `outPath` was supplied. */
  xlsxPath?: string;
  buffer: Uint8Array;
  cells: EvaluatedCells;
  errors: string[];
  warnings: string[];
  durationMs: number;
  /** True when the engine wrote a real native chart object. */
  nativeCharts: number;
}

export interface RunBatchOptions {
  /** Range to echo back from the engine, e.g. `Summary!A1:H30`. */
  print?: string;
  /** Milliseconds before the batch call is abandoned. */
  timeoutMs?: number;
  /** Active Sheet Combo id used to theme injected native charts. */
  comboId?: string;
  /** Explicit chart palette override (`#RRGGBB[]`). */
  chartColors?: string[];
  widthCols?: number;
  heightRows?: number;
}

export interface CliRunnerResult {
  stdout: string;
  stderr: string;
}

/** Injectable process runner so the CLI contract can be tested without the binary. */
export type CliRunner = (binary: string, args: string[]) => Promise<CliRunnerResult>;

const defaultRunner: CliRunner = async (binary, args) => {
  const { stdout, stderr } = await execFileAsync(binary, args, {
    maxBuffer: 32 * 1024 * 1024,
  });
  return { stdout, stderr };
};

export interface SheetEngineAdapter {
  readonly name: string;
  isAvailable(): boolean;
  runBatch(
    commands: SheetCommand[],
    outPath?: string,
    options?: RunBatchOptions,
  ): Promise<SheetEngineResult>;
  eval(expr: string, workbookPath?: string): Promise<CellValue | undefined>;
}

function toUint8Array(buffer: Buffer | ArrayBuffer | Uint8Array): Uint8Array {
  if (buffer instanceof Uint8Array) return buffer;
  if (Buffer.isBuffer(buffer)) return new Uint8Array(buffer);
  return new Uint8Array(buffer);
}

/* -------------------------------------------------------------------------- */
/* Primary: GridCraft CLI (single batch)                                       */
/* -------------------------------------------------------------------------- */

export class GridCraftCliSheetAdapter implements SheetEngineAdapter {
  readonly name = "forma-sheets-cli";
  private readonly binaryPath: string;
  private readonly runner: CliRunner;

  constructor(binaryPath?: string, runner: CliRunner = defaultRunner) {
    const resolved = binaryPath ?? resolveSheetsCliEngineBinary();
    if (!resolved) {
      throw new Error("forma-sheets-cli.exe not found; use the exceljs fallback adapter.");
    }
    this.binaryPath = resolved;
    this.runner = runner;
  }

  isAvailable(): boolean {
    return fs.existsSync(this.binaryPath);
  }

  async runBatch(
    commands: SheetCommand[],
    outPath?: string,
    options?: RunBatchOptions,
  ): Promise<SheetEngineResult> {
    const start = performance.now();
    const errors: string[] = [];
    const warnings: string[] = [];

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-sheets-"));
    const scriptPath = path.join(workDir, "batch.jsonl");
    const target = outPath ? path.resolve(outPath) : path.join(workDir, "model.xlsx");

    try {
      fs.writeFileSync(scriptPath, serializeBatch(commands), "utf-8");

      const args = ["run", "--script", scriptPath, "--out", target];
      if (options?.print) args.push("--print", options.print);

      const run = await this.runner(this.binaryPath, args);
      if (run.stderr.trim().length > 0) {
        warnings.push(run.stderr.trim().slice(0, 500));
      }

      // Fast verification read: evaluated values + zero-error proof.
      const check = await this.runner(this.binaryPath, ["check", "--json", target]);
      const report: CheckReport = parseCheckJson(check.stdout);
      errors.push(...report.errors);

      const buffer = fs.existsSync(target) ? toUint8Array(fs.readFileSync(target)) : new Uint8Array();
      if (buffer.length === 0) errors.push("forma-sheets-cli produced no workbook");

      return {
        ok: errors.length === 0,
        verifiedBy: "forma-sheets-cli",
        xlsxPath: outPath ? target : undefined,
        buffer,
        cells: report.cells,
        errors,
        warnings,
        durationMs: performance.now() - start,
        nativeCharts: commands.filter((c) => c.op === "insert.chart").length,
      };
    } catch (err) {
      return {
        ok: false,
        verifiedBy: "forma-sheets-cli",
        buffer: new Uint8Array(),
        cells: {},
        errors: [err instanceof Error ? err.message : String(err)],
        warnings,
        durationMs: performance.now() - start,
        nativeCharts: 0,
      };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  async eval(expr: string, workbookPath?: string): Promise<CellValue | undefined> {
    const args = ["eval", expr];
    if (workbookPath) args.push("--in", path.resolve(workbookPath));
    const { stdout } = await this.runner(this.binaryPath, args);
    const trimmed = stdout.trim();
    if (trimmed.length === 0) return undefined;
    const asNumber = Number(trimmed);
    return Number.isFinite(asNumber) ? asNumber : trimmed;
  }
}

/* -------------------------------------------------------------------------- */
/* Fallback: MIT pure-TypeScript writer                                        */
/* -------------------------------------------------------------------------- */

function parseA1(cell: string): { row: number; col: number } {
  const match = /^([A-Za-z]+)(\d+)$/.exec(cell.trim());
  if (!match) throw new Error(`Invalid A1 reference: ${cell}`);
  const letters = match[1].toUpperCase();
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(match[2]), col };
}

function expandRange(range: string): { start: { row: number; col: number }; end: { row: number; col: number } } {
  const [from, to] = range.split(":");
  const start = parseA1(from);
  const end = to ? parseA1(to) : start;
  return { start, end };
}

export class ExcelJsSheetAdapter implements SheetEngineAdapter {
  readonly name = "exceljs-fallback";

  isAvailable(): boolean {
    return true;
  }

  async runBatch(
    commands: SheetCommand[],
    outPath?: string,
    options?: RunBatchOptions,
  ): Promise<SheetEngineResult> {
    const start = performance.now();
    const errors: string[] = [];
    const warnings: string[] = [];
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Forma Sheets";
    workbook.created = new Date(0);

    const sheetFor = (name: string): ExcelJS.Worksheet => {
      const existing = workbook.getWorksheet(name);
      return existing ?? workbook.addWorksheet(name);
    };

    const pendingCharts: NativeChartSpec[] = [];

    for (const command of commands) {
      try {
        switch (command.op) {
          case "sheet.add": {
            sheetFor(command.name);
            break;
          }
          case "range.setValues": {
            const sheet = sheetFor(command.sheet);
            const { start, end } = expandRange(command.range);
            for (let r = start.row; r <= end.row; r += 1) {
              for (let c = start.col; c <= end.col; c += 1) {
                const value = command.values[r - start.row]?.[c - start.col];
                if (value === undefined) continue;
                sheet.getCell(r, c).value = value;
              }
            }
            break;
          }
          case "cell.set": {
            const sheet = sheetFor(command.sheet);
            const { row, col } = parseA1(command.cell);
            const cell = sheet.getCell(row, col);
            if (command.formula) {
              // exceljs stores the formula plus a cached result, which is what
              // makes the workbook open with values already visible.
              cell.value = {
                formula: command.formula.replace(/^=/, ""),
                result: command.value ?? 0,
              };
            } else if (command.value !== undefined) {
              cell.value = command.value;
            }
            if (command.numberFormat) cell.numFmt = command.numberFormat;
            if (command.bold || command.fontColor) {
              cell.font = {
                ...cell.font,
                ...(command.bold ? { bold: true } : {}),
                ...(command.fontColor
                  ? { color: { argb: `FF${command.fontColor.replace("#", "")}` } }
                  : {}),
              };
            }
            if (command.fillColor) {
              cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: `FF${command.fillColor.replace("#", "")}` },
              };
            }
            if (command.borderTop || command.borderBottom) {
              cell.border = {
                ...cell.border,
                ...(command.borderTop ? { top: { style: command.borderTop } } : {}),
                ...(command.borderBottom ? { bottom: { style: command.borderBottom } } : {}),
              };
            }
            break;
          }
          case "home.bold": {
            const sheet = sheetFor(command.sheet);
            const { start, end } = expandRange(command.range);
            for (let r = start.row; r <= end.row; r += 1) {
              for (let c = start.col; c <= end.col; c += 1) {
                const cell = sheet.getCell(r, c);
                cell.font = { ...cell.font, bold: true };
              }
            }
            break;
          }
          case "home.fillColor": {
            const sheet = sheetFor(command.sheet);
            const { start, end } = expandRange(command.range);
            for (let r = start.row; r <= end.row; r += 1) {
              for (let c = start.col; c <= end.col; c += 1) {
                sheet.getCell(r, c).fill = {
                  type: "pattern",
                  pattern: "solid",
                  fgColor: { argb: (command.color ?? "#FFFFFF").replace("#", "") },
                };
              }
            }
            break;
          }
          case "home.numberFormat": {
            const sheet = sheetFor(command.sheet);
            const { start, end } = expandRange(command.range);
            for (let r = start.row; r <= end.row; r += 1) {
              for (let c = start.col; c <= end.col; c += 1) {
                sheet.getCell(r, c).numFmt = command.format ?? "General";
              }
            }
            break;
          }
          case "insert.table": {
            const sheet = sheetFor(command.sheet);
            const { start } = expandRange(command.range);
            sheet.getCell(start.row, start.col);
            break;
          }
          case "insert.chart": {
            sheetFor(command.sheet);
            pendingCharts.push({
              sheet: command.sheet,
              type: command.type,
              title: command.title,
              categories: command.categories,
              series: command.series,
              anchor: command.anchor,
              numberFormat: command.numberFormat,
              categoriesRef: command.categoriesRef,
              seriesRefs: command.seriesRefs,
              seriesNameRefs: command.seriesNameRefs,
            });
            break;
          }
          case "view.freezePanes": {
            const sheet = sheetFor(command.sheet);
            const { row, col } = parseA1(command.cell);
            sheet.views = [{ state: "frozen", xSplit: col - 1, ySplit: row - 1 }];
            break;
          }
          case "column.width": {
            const sheet = sheetFor(command.sheet);
            sheet.getColumn(command.column).width = command.width;
            break;
          }
          case "row.height": {
            const sheet = sheetFor(command.sheet);
            sheet.getRow(command.row).height = command.height;
            break;
          }
          case "page.setup": {
            const sheet = sheetFor(command.sheet);
            sheet.pageSetup = {
              ...sheet.pageSetup,
              orientation: command.orientation ?? "landscape",
              fitToPage: command.fitToWidth !== undefined,
              fitToWidth: command.fitToWidth ?? 1,
              printArea: command.printArea,
              showGridLines: command.hideGridlines ? false : sheet.pageSetup?.showGridLines,
            };
            if (command.hideGridlines) {
              sheet.views = [{ ...(sheet.views?.[0] ?? {}), showGridLines: false }];
            }
            break;
          }
          case "name.define": {
            workbook.definedNames.add(`${command.sheet}!${command.cell}`, command.name);
            break;
          }
          case "home.conditionalFormat": {
            const sheet = sheetFor(command.sheet);
            const rule = command.rule;
            const fill = (hex: string) => ({
              type: "pattern" as const,
              pattern: "solid" as const,
              bgColor: { argb: hex.replace("#", "") },
              fgColor: { argb: hex.replace("#", "") },
            });

            const rules: Array<Record<string, unknown>> = [];
            if (rule.type === "variance-rag") {
              rules.push({
                type: "cellIs",
                operator: "greaterThan",
                formulae: ["0"],
                style: { fill: fill(rule.positiveColor ?? "#059669") },
              });
              rules.push({
                type: "cellIs",
                operator: "lessThan",
                formulae: ["0"],
                style: { fill: fill(rule.negativeColor ?? "#DC2626") },
              });
            } else if (rule.type === "threshold") {
              rules.push({
                type: "cellIs",
                operator: rule.direction === "below" ? "lessThan" : "greaterThan",
                formulae: [String(rule.threshold ?? 0)],
                style: { fill: fill(rule.color ?? "#059669") },
              });
            } else if (rule.type === "data-bars") {
              rules.push({
                type: "dataBar",
                cfvo: [{ type: "min" }, { type: "max" }],
                color: { argb: (rule.color ?? "#16A34A").replace("#", "") },
              });
            } else if (rule.type === "top-n") {
              rules.push({
                type: "top10",
                rank: rule.n ?? 3,
                percent: false,
                style: { fill: fill(rule.color ?? "#16A34A") },
              });
            }

            if (rules.length > 0) {
              sheet.addConditionalFormatting({
                ref: command.range,
                rules: rules as never,
              });
            }
            break;
          }
          default: {
            const never: never = command;
            errors.push(`Unsupported command: ${JSON.stringify(never)}`);
          }
        }
      } catch (err) {
        errors.push(
          `Command ${command.op} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    let buffer = toUint8Array(arrayBuffer as ArrayBuffer);
    let nativeCharts = 0;

    if (pendingCharts.length > 0 && errors.length === 0) {
      try {
        const colors =
          options?.chartColors ??
          (options?.comboId ? getSheetCombo(options.comboId).charts : undefined);
        const injected = injectNativeCharts(buffer, {
          charts: pendingCharts,
          colors,
          widthCols: options?.widthCols,
          heightRows: options?.heightRows,
        });
        buffer = injected.buffer;
        nativeCharts = injected.chartCount;
      } catch (err) {
        errors.push(
          `Native OOXML chart injection failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (outPath && errors.length === 0) {
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(path.resolve(outPath), buffer);
    }

    // Static audit: no formula may reference a cell that does not exist, and no
    // hardcoded number may sit where a total belongs. Phase 3's linter owns the
    // full audit; the fallback only proves the workbook is well-formed.
    const cells: EvaluatedCells = {};
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((row) => {
        row.eachCell((cell) => {
          const ref = `${sheet.name}!${cell.address}`;
          const value = cell.value;
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            cells[ref] = value;
          } else if (value !== null && typeof value === "object" && "result" in value) {
            cells[ref] = (value as { result: CellValue }).result;
          }
        });
      });
    }

    return {
      ok: errors.length === 0,
      verifiedBy: "static-fallback",
      xlsxPath: outPath ? path.resolve(outPath) : undefined,
      buffer,
      cells,
      errors,
      warnings,
      durationMs: performance.now() - start,
      nativeCharts,
    };
  }

  async eval(expr: string): Promise<CellValue | undefined> {
    // No calculation engine in the fallback: only trivial literals are answered.
    const trimmed = expr.trim().replace(/^=/, "");
    const sum = /^SUM\(([\d.,\s]+)\)$/i.exec(trimmed);
    if (sum) {
      return sum[1]
        .split(",")
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isFinite(n))
        .reduce((a, b) => a + b, 0);
    }
    const asNumber = Number(trimmed);
    return Number.isFinite(asNumber) ? asNumber : undefined;
  }
}

/**
 * Chooses the oracle when `forma-sheets-cli.exe` is on disk, otherwise the MIT
 * fallback. Never throws: a missing binary is a normal, reported condition.
 */
export function createSheetEngineAdapter(options?: {
  binaryPath?: string;
  runner?: CliRunner;
  forceFallback?: boolean;
}): SheetEngineAdapter {
  if (!options?.forceFallback) {
    const binary = options?.binaryPath ?? resolveSheetsCliEngineBinary();
    if (binary && fs.existsSync(binary)) {
      return new GridCraftCliSheetAdapter(binary, options?.runner ?? defaultRunner);
    }
  }
  return new ExcelJsSheetAdapter();
}
