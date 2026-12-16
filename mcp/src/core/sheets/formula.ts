import {
  colIndexToLetter,
  expandCellRange,
  letterToColIndex,
  normalizeRangeRef,
  parseCellRef,
  cellInRange,
} from "./a1.js";
import { EXCEL_ERRORS, type CellValue, type EvaluatedCells } from "./commands.js";

export {
  colIndexToLetter,
  expandCellRange,
  letterToColIndex,
  normalizeRangeRef,
  parseCellRef,
  cellInRange,
};

/**
 * Pure-TypeScript Excel formula parser, static AST auditor, and evaluator.
 *
 * Used by:
 *   1. `core/sheets/linter.ts` to catch `#REF!`, `#DIV/0!`, `#NAME?`, `#VALUE!`,
 *      circular dependencies, and syntax errors statically.
 *   2. `core/sheets/compiler.ts` & `ExcelJsSheetAdapter` to compute cached formula
 *      values (`verifiedBy: "static-fallback"`) when `forma-sheets-cli.exe` is
 *      not on disk.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface CellGrid {
  /** Keyed by `${sheet}!${col}${row}` with uppercase column & sheet name preserved. */
  cells: Map<string, CellValue | string>;
  /** Defined names (case-insensitive) -> `${sheet}!${cell}`. */
  definedNames: Map<string, string>;
}

export interface FormulaEvalOutcome {
  value: CellValue;
  error?: string;
  /** True when division by zero occurred (candidate for IFERROR guard). */
  divByZero?: boolean;
  references: string[];
}

export function rangesOverlap(a: string, b: string): boolean {
  const cellsA = expandCellRange(a);
  return cellsA.some((c) => cellInRange(c.a1, b));
}

export function isFormulaString(val: unknown): val is string {
  return typeof val === "string" && val.trim().startsWith("=");
}

export function containsExcelErrorLiteral(val: unknown): string | null {
  if (typeof val !== "string") return null;
  for (const err of EXCEL_ERRORS) {
    if (val.includes(err)) return err;
  }
  return null;
}

type Token =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "err"; value: string }
  | { kind: "ident"; value: string }
  | { kind: "op"; value: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "comma" }
  | { kind: "colon" };

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  const src = expr.trim().replace(/^=/, "");
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma" });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ kind: "colon" });
      i += 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let str = "";
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') {
          str += '"';
          j += 2;
        } else if (src[j] === '"') {
          j += 1;
          break;
        } else {
          str += src[j];
          j += 1;
        }
      }
      tokens.push({ kind: "str", value: str });
      i = j;
      continue;
    }
    if (ch === "#") {
      const rest = src.slice(i);
      const errMatch = /^#(REF!|DIV\/0!|NAME\?|VALUE!|N\/A|NUM!|NULL!)/.exec(rest);
      if (errMatch) {
        tokens.push({ kind: "err", value: errMatch[0] });
        i += errMatch[0].length;
        continue;
      }
    }
    if (ch === "'" || /[A-Za-z_$]/.test(ch)) {
      // Identifier, sheet-qualified ref `'My Sheet'!B2`, `Summary!B2`, `$B$2`, or function name
      let raw = "";
      if (ch === "'") {
        let j = i + 1;
        while (j < src.length && src[j] !== "'") {
          raw += src[j];
          j += 1;
        }
        if (src[j] === "'") j += 1;
        if (src[j] === "!") {
          raw += "!";
          j += 1;
          while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) {
            raw += src[j];
            j += 1;
          }
        }
        i = j;
      } else {
        let j = i;
        while (j < src.length && /[A-Za-z0-9_$.!]/.test(src[j])) {
          raw += src[j];
          j += 1;
        }
        i = j;
      }
      const upper = raw.toUpperCase();
      if (upper === "TRUE") tokens.push({ kind: "bool", value: true });
      else if (upper === "FALSE") tokens.push({ kind: "bool", value: false });
      else tokens.push({ kind: "ident", value: raw });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j += 1;
      if (src[j] === "%" ) {
        const val = Number(src.slice(i, j)) / 100;
        tokens.push({ kind: "num", value: val });
        i = j + 1;
      } else {
        tokens.push({ kind: "num", value: Number(src.slice(i, j)) });
        i = j;
      }
      continue;
    }
    // Two-char comparison operators
    const two = src.slice(i, i + 2);
    if (two === "<>" || two === "<=" || two === ">=") {
      tokens.push({ kind: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/^&=<>".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unexpected token "${ch}" in formula`);
  }

  return tokens;
}

class EvalRuntimeError extends Error {
  readonly excelError: string;
  readonly divByZero: boolean;

  constructor(excelError: string, divByZero = false) {
    super(excelError);
    this.excelError = excelError;
    this.divByZero = divByZero;
  }
}

function toNum(v: CellValue): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return 0;
  const n = Number(v);
  if (Number.isFinite(n)) return n;
  throw new EvalRuntimeError("#VALUE!");
}

export function evaluateFormula(
  formula: string,
  currentSheet: string,
  grid: CellGrid,
  visiting: Set<string>,
  cache: Map<string, FormulaEvalOutcome>,
): FormulaEvalOutcome {
  const references: string[] = [];

  // Check explicit error literal in formula first
  const litErr = containsExcelErrorLiteral(formula);
  if (litErr) {
    return { value: litErr, error: litErr, divByZero: litErr === "#DIV/0!", references };
  }

  // Check balanced parens
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < formula.length; i += 1) {
    const ch = formula[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === "(") depth += 1;
    else if (!inQuotes && ch === ")") {
      depth -= 1;
      if (depth < 0) return { value: "#VALUE!", error: "Unbalanced parentheses in formula", references };
    }
  }
  if (depth !== 0) {
    return { value: "#VALUE!", error: "Unbalanced parentheses in formula", references };
  }

  let tokens: Token[];
  try {
    tokens = tokenizeFormula(formula);
  } catch (err) {
    return {
      value: "#VALUE!",
      error: err instanceof Error ? err.message : String(err),
      references,
    };
  }

  if (tokens.length === 0) {
    return { value: "#VALUE!", error: "Empty formula", references };
  }

  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  const resolveQualifiedRef = (rawIdent: string): { sheet: string; cell: string } | null => {
    const bangIdx = rawIdent.indexOf("!");
    if (bangIdx !== -1) {
      const sheetPart = rawIdent.slice(0, bangIdx).replace(/^'/, "").replace(/'$/, "");
      const cellPart = rawIdent.slice(bangIdx + 1).replaceAll("$", "").toUpperCase();
      return { sheet: sheetPart, cell: cellPart };
    }
    const defined = grid.definedNames.get(rawIdent.toLowerCase());
    if (defined) {
      const dBang = defined.indexOf("!");
      if (dBang !== -1) {
        return {
          sheet: defined.slice(0, dBang),
          cell: defined.slice(dBang + 1).replaceAll("$", "").toUpperCase(),
        };
      }
    }
    if (parseCellRef(rawIdent)) {
      return { sheet: currentSheet, cell: rawIdent.replaceAll("$", "").toUpperCase() };
    }
    return null;
  };

  const readCell = (sheet: string, cellA1: string): CellValue => {
    const key = `${sheet}!${cellA1}`;
    references.push(key);
    if (cache.has(key)) {
      const cached = cache.get(key)!;
      if (cached.error) throw new EvalRuntimeError(cached.error, Boolean(cached.divByZero));
      return cached.value;
    }
    if (visiting.has(key)) {
      throw new EvalRuntimeError("#CYCLE!");
    }
    const raw = grid.cells.get(key);
    if (raw === undefined) return null;
    if (isFormulaString(raw)) {
      visiting.add(key);
      const outcome = evaluateFormula(raw, sheet, grid, visiting, cache);
      visiting.delete(key);
      cache.set(key, outcome);
      if (outcome.error) throw new EvalRuntimeError(outcome.error, Boolean(outcome.divByZero));
      return outcome.value;
    }
    const errLit = containsExcelErrorLiteral(raw);
    if (errLit) throw new EvalRuntimeError(errLit, errLit === "#DIV/0!");
    return raw;
  };

  const readRangeValues = (leftIdent: string, rightIdent: string): CellValue[] => {
    const left = resolveQualifiedRef(leftIdent);
    if (!left) throw new EvalRuntimeError("#NAME?");
    const rightCell = rightIdent.includes("!")
      ? rightIdent.slice(rightIdent.indexOf("!") + 1)
      : rightIdent;
    const coords = expandCellRange(`${left.cell}:${rightCell}`);
    if (coords.length === 0) throw new EvalRuntimeError("#REF!");
    return coords.map((c) => readCell(left.sheet, c.a1));
  };

  const evalArgValues = (): CellValue[] => {
    // Handles range arguments like `B2:B5` as flattened lists
    const t0 = peek();
    const t1 = tokens[pos + 1];
    if (t0?.kind === "ident" && t1?.kind === "colon") {
      consume();
      consume();
      const t2 = consume();
      if (t2.kind !== "ident") throw new EvalRuntimeError("#REF!");
      return readRangeValues(t0.value, t2.value);
    }
    return [parseComparison()];
  };

  const callFunction = (name: string): CellValue => {
    const fn = name.toUpperCase();
    const rawArgs: CellValue[][] = [];
    if (peek()?.kind !== "rparen") {
      while (true) {
        if (fn === "IFERROR" && rawArgs.length === 0) {
          // Evaluate first arg in isolated try so IFERROR catches runtime errors
          const savedPos = pos;
          try {
            rawArgs.push(evalArgValues());
          } catch (err) {
            // Skip remaining tokens of first arg up to top-level comma/rparen
            pos = savedPos;
            let paren = 0;
            while (pos < tokens.length) {
              const tk = tokens[pos];
              if (tk.kind === "lparen") paren += 1;
              else if (tk.kind === "rparen") {
                if (paren === 0) break;
                paren -= 1;
              } else if (tk.kind === "comma" && paren === 0) break;
              pos += 1;
            }
            if (err instanceof EvalRuntimeError && err.excelError === "#CYCLE!") throw err;
            rawArgs.push(["__IFERROR_CAUGHT__"]);
          }
        } else {
          rawArgs.push(evalArgValues());
        }
        if (peek()?.kind === "comma") {
          consume();
          continue;
        }
        break;
      }
    }
    if (peek()?.kind !== "rparen") throw new EvalRuntimeError("#VALUE!");
    consume();

    const flat = rawArgs.flat();
    const nums = flat.filter((v): v is number => typeof v === "number" && Number.isFinite(v));

    switch (fn) {
      case "SUM":
        return nums.reduce((a, b) => a + b, 0);
      case "AVERAGE":
        if (nums.length === 0) throw new EvalRuntimeError("#DIV/0!", true);
        return nums.reduce((a, b) => a + b, 0) / nums.length;
      case "MIN":
        return nums.length === 0 ? 0 : Math.min(...nums);
      case "MAX":
        return nums.length === 0 ? 0 : Math.max(...nums);
      case "COUNT":
        return nums.length;
      case "COUNTA":
        return flat.filter((v) => v !== null && v !== "").length;
      case "ABS":
        return Math.abs(toNum(flat[0] ?? 0));
      case "ROUND": {
        const val = toNum(flat[0] ?? 0);
        const digits = toNum(flat[1] ?? 0);
        const factor = 10 ** digits;
        return Math.round(val * factor) / factor;
      }
      case "IF": {
        const cond = Boolean(flat[0]);
        return cond ? (flat[1] ?? true) : (flat[2] ?? false);
      }
      case "IFERROR": {
        if (flat[0] === "__IFERROR_CAUGHT__") return rawArgs[1]?.[0] ?? 0;
        const err = containsExcelErrorLiteral(flat[0]);
        return err ? (rawArgs[1]?.[0] ?? 0) : (flat[0] ?? 0);
      }
      case "NPV": {
        if (flat.length < 2) throw new EvalRuntimeError("#VALUE!");
        const rate = toNum(flat[0]);
        if (!Number.isFinite(rate) || rate <= -1) throw new EvalRuntimeError("#DIV/0!", true);
        let acc = 0;
        for (let i = 1; i < flat.length; i += 1) {
          acc += toNum(flat[i]) / (1 + rate) ** i;
        }
        return acc;
      }
      case "IRR": {
        const cfRaw = rawArgs[0] ?? [];
        const cashflows = cfRaw
          .filter(
            (v): v is number | string =>
              (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== ""),
          )
          .map((v) => toNum(v));
        if (cashflows.length < 2) throw new EvalRuntimeError("#NUM!");
        const hasPos = cashflows.some((c) => c > 0);
        const hasNeg = cashflows.some((c) => c < 0);
        if (!hasPos || !hasNeg) throw new EvalRuntimeError("#NUM!");
        let rate = rawArgs[1]?.[0] !== undefined ? toNum(rawArgs[1][0]) : 0.1;
        if (!Number.isFinite(rate) || rate <= -1) throw new EvalRuntimeError("#NUM!");
        for (let iter = 0; iter < 100; iter += 1) {
          let f = 0;
          let df = 0;
          for (let t = 0; t < cashflows.length; t += 1) {
            const denom = (1 + rate) ** t;
            if (!Number.isFinite(denom) || denom === 0) throw new EvalRuntimeError("#NUM!");
            f += cashflows[t] / denom;
            if (t > 0) {
              df -= (t * cashflows[t]) / (1 + rate) ** (t + 1);
            }
          }
          if (Math.abs(f) < 1e-7) {
            return rate;
          }
          if (Math.abs(df) < 1e-12) throw new EvalRuntimeError("#NUM!");
          const nextRate = rate - f / df;
          if (!Number.isFinite(nextRate)) throw new EvalRuntimeError("#NUM!");
          rate = nextRate <= -1 ? -0.99 : nextRate;
        }
        throw new EvalRuntimeError("#NUM!");
      }
      case "XLOOKUP": {
        const needle = rawArgs[0]?.[0];
        const lookupArr = rawArgs[1] ?? [];
        const returnArr = rawArgs[2] ?? [];
        const idx = lookupArr.findIndex((v) => v === needle);
        if (idx === -1) return rawArgs[3]?.[0] ?? "#N/A";
        return returnArr[idx] ?? null;
      }
      default:
        throw new EvalRuntimeError("#NAME?");
    }
  };

  const parsePrimary = (): CellValue => {
    const tk = peek();
    if (!tk) throw new EvalRuntimeError("#VALUE!");
    if (tk.kind === "num") {
      consume();
      return tk.value;
    }
    if (tk.kind === "str") {
      consume();
      return tk.value;
    }
    if (tk.kind === "bool") {
      consume();
      return tk.value;
    }
    if (tk.kind === "err") {
      consume();
      throw new EvalRuntimeError(tk.value, tk.value === "#DIV/0!");
    }
    if (tk.kind === "lparen") {
      consume();
      const v = parseComparison();
      if (peek()?.kind !== "rparen") throw new EvalRuntimeError("#VALUE!");
      consume();
      return v;
    }
    if (tk.kind === "ident") {
      consume();
      if (peek()?.kind === "lparen") {
        consume();
        return callFunction(tk.value);
      }
      const ref = resolveQualifiedRef(tk.value);
      if (!ref) throw new EvalRuntimeError("#NAME?");
      return readCell(ref.sheet, ref.cell);
    }
    throw new EvalRuntimeError("#VALUE!");
  };

  const parseUnary = (): CellValue => {
    const tk = peek();
    if (tk?.kind === "op" && (tk.value === "-" || tk.value === "+")) {
      consume();
      const val = toNum(parseUnary());
      return tk.value === "-" ? -val : val;
    }
    return parsePrimary();
  };

  const parsePower = (): CellValue => {
    let left = parseUnary();
    while (peek()?.kind === "op" && (peek() as { value: string }).value === "^") {
      consume();
      const right = parseUnary();
      left = toNum(left) ** toNum(right);
    }
    return left;
  };

  const parseMulDiv = (): CellValue => {
    let left = parsePower();
    while (
      peek()?.kind === "op" &&
      ((peek() as { value: string }).value === "*" || (peek() as { value: string }).value === "/")
    ) {
      const op = (consume() as { value: string }).value;
      const right = parsePower();
      if (op === "*") {
        left = Number((toNum(left) * toNum(right)).toPrecision(12));
      } else {
        const denom = toNum(right);
        if (denom === 0) throw new EvalRuntimeError("#DIV/0!", true);
        left = Number((toNum(left) / denom).toPrecision(12));
      }
    }
    return left;
  };

  const parseAddSub = (): CellValue => {
    let left = parseMulDiv();
    while (
      peek()?.kind === "op" &&
      ((peek() as { value: string }).value === "+" ||
        (peek() as { value: string }).value === "-" ||
        (peek() as { value: string }).value === "&")
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseMulDiv();
      if (op === "&") left = `${left ?? ""}${right ?? ""}`;
      else if (op === "+") left = Number((toNum(left) + toNum(right)).toPrecision(12));
      else left = Number((toNum(left) - toNum(right)).toPrecision(12));
    }
    return left;
  };

  const parseComparison = (): CellValue => {
    const left = parseAddSub();
    const tk = peek();
    if (tk?.kind === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(tk.value)) {
      consume();
      const right = parseAddSub();
      switch (tk.value) {
        case "=":
          return left === right;
        case "<>":
          return left !== right;
        case "<":
          return toNum(left) < toNum(right);
        case ">":
          return toNum(left) > toNum(right);
        case "<=":
          return toNum(left) <= toNum(right);
        case ">=":
          return toNum(left) >= toNum(right);
      }
    }
    return left;
  };

  try {
    const value = parseComparison();
    if (pos < tokens.length) {
      return { value: "#VALUE!", error: "Trailing tokens in formula", references };
    }
    return { value, references };
  } catch (err) {
    if (err instanceof EvalRuntimeError) {
      return {
        value: err.excelError,
        error: err.excelError,
        divByZero: err.divByZero,
        references,
      };
    }
    return {
      value: "#VALUE!",
      error: err instanceof Error ? err.message : String(err),
      references,
    };
  }
}

export function evaluateGrid(grid: CellGrid): {
  cells: EvaluatedCells;
  errors: Array<{ ref: string; error: string; divByZero: boolean }>;
} {
  const cells: EvaluatedCells = {};
  const errors: Array<{ ref: string; error: string; divByZero: boolean }> = [];
  const cache = new Map<string, FormulaEvalOutcome>();

  for (const [key, raw] of grid.cells.entries()) {
    const bang = key.indexOf("!");
    const sheet = key.slice(0, bang);
    if (isFormulaString(raw)) {
      const visiting = new Set<string>([key]);
      const outcome = cache.get(key) ?? evaluateFormula(raw, sheet, grid, visiting, cache);
      cache.set(key, outcome);
      cells[key] = outcome.value;
      if (outcome.error) {
        errors.push({ ref: key, error: outcome.error, divByZero: Boolean(outcome.divByZero) });
      }
    } else {
      cells[key] = raw;
      const errLit = containsExcelErrorLiteral(raw);
      if (errLit) {
        errors.push({ ref: key, error: errLit, divByZero: errLit === "#DIV/0!" });
      }
    }
  }

  return { cells, errors };
}
