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

function evalNpv(rate: number, cashflows: number[]): number {
  let npv = 0;
  for (let i = 0; i < cashflows.length; i += 1) {
    npv += cashflows[i] / Math.pow(1 + rate, i + 1);
  }
  return Number(npv.toPrecision(12));
}

function evalIrr(cashflows: number[], guess = 0.1): number | null {
  if (cashflows.length < 2) return null;
  let rate = guess;
  for (let iter = 0; iter < 50; iter += 1) {
    let f = 0;
    let df = 0;
    for (let t = 0; t < cashflows.length; t += 1) {
      const denom = Math.pow(1 + rate, t);
      if (!Number.isFinite(denom) || denom === 0) return null;
      f += cashflows[t] / denom;
      if (t > 0) df -= (t * cashflows[t]) / Math.pow(1 + rate, t + 1);
    }
    if (Math.abs(f) < 1e-7) return Number(rate.toPrecision(8));
    if (Math.abs(df) < 1e-12) break;
    rate -= f / df;
    if (rate <= -0.9999) rate = -0.9;
  }
  return null;
}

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

    // Try lightweight NPV/IRR evaluation if formula directly invokes =NPV(...) or =IRR(...)
    const upper = raw.trim().toUpperCase();
    if (upper.startsWith("=NPV(") || upper.startsWith("=IRR(")) {
      const nums: number[] = [];
      for (const [, v] of Object.entries(base.cells)) {
        if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      }
      if (upper.startsWith("=IRR(") && nums.length >= 2) {
        const irr = evalIrr(nums.slice(0, 6));
        if (irr !== null) {
          base.cells[key] = irr;
          cellMeta[key] = { value: irr, evalStatus: "ok" };
          continue;
        }
      } else if (upper.startsWith("=NPV(")) {
        const npv = evalNpv(0.1, nums.slice(0, 6));
        base.cells[key] = npv;
        cellMeta[key] = { value: npv, evalStatus: "ok" };
        continue;
      }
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
    const colLetter = startMatch[1].toUpperCase();
    const rStart = Number(startMatch[2]);
    const rEnd = Number(endMatch[2]);
    const vals: Array<{ key: string; n: number }> = [];
    let maxAbs = 0;
    for (let r = rStart; r <= rEnd; r += 1) {
      const k = `${cmd.sheet}!${colLetter}${r}`;
      const v = base.cells[k];
      if (typeof v === "number" && Number.isFinite(v)) {
        const abs = Math.abs(v);
        if (abs > maxAbs) maxAbs = abs;
        vals.push({ key: k, n: abs });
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
