import { colIndexToLetter, letterToColIndex } from "./a1.js";
import type { EvaluatedCells } from "./commands.js";
import { evaluateGrid, isFormulaString, type CellGrid } from "./formula.js";
import type { SheetComboId, WorkbookSpec } from "./schema.js";
import { compileWorkbook } from "./compiler.js";

/**
 * Pure-TypeScript MIT DAG Formula Evaluator wrapper for Studio live editing.
 *
 * Extends `core/sheets/formula.ts`'s `evaluateGrid()` with `evalStatus`
 * classification (`"ok" | "error" | "cached" | "cycle"`), fallback cached-value
 * preservation for unsupported functions, and normalized `dataBarPct` computation.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type EvalCellStatus = "ok" | "error" | "cached" | "cycle";

export interface EvaluatedCellMeta {
  readonly value: string | number | boolean | null;
  readonly evalStatus: EvalCellStatus;
  readonly errorCode?: string;
}

export interface WorkbookEvalResult {
  readonly cells: EvaluatedCells;
  readonly cellMeta: Record<string, EvaluatedCellMeta>;
  readonly errors: Array<{ ref: string; error: string; divByZero: boolean }>;
  readonly dataBars: Record<string, { pct: number; color: string }>;
}

const DEFAULT_DATABAR_COLOR = "#16A34A";

/**
 * Evaluates a `WorkbookDocument` via `compileWorkbook()` + `evaluateGrid()`,
 * preserving cached values when an unsupported Excel function returns `#NAME?`
 * and computing normalized `dataBarPct` values for conditional `data-bars` rules.
 */
export function evaluateWorkbookLive(
  workbook: WorkbookSpec,
  options?: {
    comboId?: SheetComboId;
    previousCached?: EvaluatedCells;
    accentColor?: string;
  },
): WorkbookEvalResult {
  const compiled = compileWorkbook(workbook, options?.comboId ? { comboOverride: options.comboId } : undefined);
  const grid: CellGrid = {
    cells: new Map<string, string | number | boolean | null>(),
    definedNames: new Map<string, string>(),
  };

  for (const cmd of compiled.commands) {
    if (cmd.op === "cell.set") {
      const key = `${cmd.sheet}!${cmd.cell.toUpperCase()}`;
      grid.cells.set(key, cmd.formula ?? cmd.value ?? null);
    } else if (cmd.op === "name.define") {
      grid.definedNames.set(cmd.name.toLowerCase(), `${cmd.sheet}!${cmd.cell.replace(/\$/g, "").toUpperCase()}`);
    }
  }

  const base = evaluateGrid(grid);
  const cellMeta: Record<string, EvaluatedCellMeta> = {};

  for (const [key, raw] of grid.cells.entries()) {
    const val = base.cells[key] ?? null;
    if (!isFormulaString(raw)) {
      cellMeta[key] = { value: val, evalStatus: "ok" };
      continue;
    }

    const errEntry = base.errors.find((e) => e.ref === key);
    if (!errEntry) {
      cellMeta[key] = { value: val, evalStatus: "ok" };
      continue;
    }

    const errCode = typeof val === "string" && val.startsWith("#") ? val : errEntry.error;
    if (errCode === "#CYCLE!" || errEntry.error.toLowerCase().includes("circular")) {
      cellMeta[key] = { value: "#CYCLE!", evalStatus: "cycle", errorCode: "#CYCLE!" };
      base.cells[key] = "#CYCLE!";
      continue;
    }

    // Unsupported Excel function (#NAME?) with prior cached numeric/string value -> keep cached
    if (errCode === "#NAME?" && options?.previousCached && key in options.previousCached) {
      const cachedVal = options.previousCached[key];
      base.cells[key] = cachedVal;
      cellMeta[key] = { value: cachedVal, evalStatus: "cached" };
    } else {
      cellMeta[key] = { value: val, evalStatus: "error", errorCode: errCode };
    }
  }

  // Compute normalized 0..100 dataBar percentages for conditional data-bars rules
  const dataBars: Record<string, { pct: number; color: string }> = {};
  const barColor = options?.accentColor ?? DEFAULT_DATABAR_COLOR;

  for (const cmd of compiled.commands) {
    if (cmd.op !== "home.conditionalFormat" || cmd.rule.type !== "data-bars") continue;
    const colon = cmd.range.indexOf(":");
    if (colon === -1) continue;
    const startMatch = /^([A-Z]+)(\d+)$/i.exec(cmd.range.slice(0, colon));
    const endMatch = /^([A-Z]+)(\d+)$/i.exec(cmd.range.slice(colon + 1));
    if (!startMatch || !endMatch) continue;
    const c1 = letterToColIndex(startMatch[1]);
    const c2 = letterToColIndex(endMatch[1]);
    const cStart = Math.min(c1, c2);
    const cEnd = Math.max(c1, c2);
    const r1 = Number(startMatch[2]);
    const r2 = Number(endMatch[2]);
    const rStart = Math.min(r1, r2);
    const rEnd = Math.max(r1, r2);
    const vals: Array<{ key: string; n: number }> = [];
    let maxAbs = 0;
    for (let c = cStart; c <= cEnd; c += 1) {
      const colLetter = colIndexToLetter(c);
      for (let r = rStart; r <= rEnd; r += 1) {
        const k = `${cmd.sheet}!${colLetter}${r}`;
        const v = base.cells[k];
        if (typeof v === "number" && Number.isFinite(v)) {
          const abs = Math.abs(v);
          if (abs > maxAbs) maxAbs = abs;
          vals.push({ key: k, n: abs });
        }
      }
    }
    for (const item of vals) {
      dataBars[item.key] = {
        pct: maxAbs > 0 ? Math.round((item.n / maxAbs) * 100) : 0,
        color: barColor,
      };
    }
  }

  return {
    cells: base.cells,
    cellMeta,
    errors: base.errors.filter((e) => cellMeta[e.ref]?.evalStatus !== "cached" && cellMeta[e.ref]?.evalStatus !== "ok"),
    dataBars,
  };
}
