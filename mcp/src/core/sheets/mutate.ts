import { cellInRange, colIndexToLetter, letterToColIndex, normalizeRangeRef, parseCellRef } from "./a1.js";
import type { PlacedTableBlock, SheetLayout } from "./layout.js";
import { isNativeSheet, type Block, type NativeSheet, type WorkbookSpec } from "./schema.js";

/**
 * Transactional workbook mutation engine (`shiftWorkbookCoordinates`).
 *
 * Handles cell edits, row/col insert & delete, and tab CRUD while enforcing:
 *   1. Anchor Redirection Invariant on merged cells (`mergeAnchor`)
 *   2. Locked-range protection (`lockedRanges`)
 *   3. Atomic A1 & semantic `@` reference shifting across tabs
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type WorkbookMutationOp =
  | { readonly kind: "set-cell"; readonly tabId: string; readonly row: number; readonly col: number; readonly rawInput: string }
  | { readonly kind: "insert-rows"; readonly tabId: string; readonly atRow: number; readonly count: number }
  | { readonly kind: "delete-rows"; readonly tabId: string; readonly atRow: number; readonly count: number }
  | { readonly kind: "insert-cols"; readonly tabId: string; readonly atCol: number; readonly count: number }
  | { readonly kind: "delete-cols"; readonly tabId: string; readonly atCol: number; readonly count: number }
  | { readonly kind: "add-tab"; readonly name: string; readonly preset?: "swiss-editorial-sheet" | "ib-navy-model" }
  | { readonly kind: "rename-tab"; readonly tabId: string; readonly newName: string }
  | { readonly kind: "delete-tab"; readonly tabId: string };

export interface WorkbookMutationOutcome {
  readonly ok: boolean;
  readonly workbook: WorkbookSpec;
  readonly errorCode?: "LOCKED_RANGE" | "MERGE_CONFLICT" | "LINK_INTEGRITY_ERROR";
  readonly message?: string;
  readonly impactedRefs: readonly string[];
}

export function resolveMergeAnchor(
  sheetLayout: SheetLayout | undefined,
  row1: number,
  col1: number,
): { row: number; col: number } {
  if (!sheetLayout) return { row: row1, col: col1 };
  // Title & subtitle banners span columns 1..bannerSpanCols
  if (sheetLayout.bannerTitleRow === row1 && sheetLayout.bannerSpanCols && col1 <= sheetLayout.bannerSpanCols) {
    return { row: row1, col: 1 };
  }
  if (sheetLayout.bannerSubtitleRow === row1 && sheetLayout.bannerSpanCols && col1 <= sheetLayout.bannerSpanCols) {
    return { row: row1, col: 1 };
  }
  for (const blk of sheetLayout.blocks) {
    if (blk.kind !== "kpi-banner") continue;
    for (const item of blk.items) {
      const inCol = col1 >= item.col && col1 <= item.colEnd;
      const inRow = row1 === item.labelRow || row1 === item.valueRow || row1 === item.deltaRow;
      if (inCol && inRow) {
        return { row: row1, col: item.col };
      }
    }
  }
  return { row: row1, col: col1 };
}

function shiftA1FormulaRefs(
  formula: string,
  targetSheet: string,
  currentSheet: string,
  axis: "row" | "col",
  at1Based: number,
  delta: number,
): string {
  return formula.replace(/(?:('[^']+'|[A-Za-z0-9_]+)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (full, sheetRaw, colPin, colStr, rowPin, rowStr) => {
    const refSheet = sheetRaw ? String(sheetRaw).replace(/^'|'$/g, "") : currentSheet;
    if (refSheet.toLowerCase() !== targetSheet.toLowerCase()) return full;
    const prefix = sheetRaw ? `${sheetRaw}!` : "";
    let colIdx = letterToColIndex(colStr);
    let rowIdx = Number.parseInt(rowStr, 10);
    if (axis === "row" && !rowPin && rowIdx >= at1Based) {
      rowIdx = Math.max(1, rowIdx + delta);
    } else if (axis === "col" && !colPin && colIdx >= at1Based) {
      colIdx = Math.max(1, colIdx + delta);
    }
    return `${prefix}${colPin}${colIndexToLetter(colIdx)}${rowPin}${rowIdx}`;
  });
}

function rewriteSheetNameInFormula(formula: string, oldName: string, newName: string): string {
  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quotedNew = /\s/.test(newName) ? `'${newName}'` : newName;
  return formula
    .replace(new RegExp(`'${escaped}'!`, "gi"), `${quotedNew}!`)
    .replace(new RegExp(`\\b${escaped}!`, "gi"), `${quotedNew}!`);
}

function coerceCellLiteral(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (trimmed.startsWith("=")) return trimmed;
  if (/^true$/i.test(trimmed)) return true;
  if (/^false$/i.test(trimmed)) return false;
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return raw;
}

function extractRangeOnSheet(lr: string, sheetName: string): string | null {
  const trimmed = lr.trim();
  if (!trimmed) return null;
  if (trimmed === "*") return "*";
  const bang = trimmed.indexOf("!");
  if (bang !== -1) {
    const refSheet = trimmed.slice(0, bang).replace(/^'|'$/g, "");
    if (refSheet.toLowerCase() !== sheetName.toLowerCase()) return null;
    return trimmed.slice(bang + 1).trim();
  }
  return trimmed;
}

function structuralShiftConflictsWithLocks(
  sheet: NativeSheet,
  axis: "row" | "col",
  at1Based: number,
): string | null {
  if (sheet.lockedByHuman) {
    return `Sheet "${sheet.name}" is locked by human.`;
  }
  for (const lr of sheet.lockedRanges ?? []) {
    const rangePart = extractRangeOnSheet(lr, sheet.name);
    if (!rangePart) continue;
    if (rangePart === "*") {
      return `Sheet "${sheet.name}" is locked (${lr}).`;
    }
    const norm = normalizeRangeRef(rangePart);
    const parts = norm.split(":");
    const p1 = parseCellRef(parts[0]);
    const p2 = parseCellRef(parts[1] ?? parts[0]);
    if (!p1 || !p2) continue;
    if (axis === "row" && at1Based <= Math.max(p1.row, p2.row)) {
      return `Row shift at ${at1Based} conflicts with locked range ${lr}.`;
    }
    if (axis === "col" && at1Based <= Math.max(p1.col, p2.col)) {
      return `Column shift at ${at1Based} conflicts with locked range ${lr}.`;
    }
  }
  return null;
}

function shiftWorkbookFormulas(
  book: WorkbookSpec,
  targetSheet: string,
  axis: "row" | "col",
  at1Based: number,
  delta: number,
): void {
  for (const s of book.sheets) {
    if (!isNativeSheet(s)) continue;
    for (const blk of s.blocks) {
      if (blk.kind === "table") {
        for (const col of blk.columns) {
          if (col.formula) {
            col.formula = shiftA1FormulaRefs(col.formula, targetSheet, s.name, axis, at1Based, delta);
          }
        }
        for (const row of blk.rows) {
          for (const [k, v] of Object.entries(row)) {
            if (typeof v === "string" && v.startsWith("=")) {
              row[k] = shiftA1FormulaRefs(v, targetSheet, s.name, axis, at1Based, delta);
            }
          }
        }
      } else if (blk.kind === "kpi-banner") {
        for (const item of blk.items) {
          if (item.formula) {
            item.formula = shiftA1FormulaRefs(item.formula, targetSheet, s.name, axis, at1Based, delta);
          }
        }
      }
    }
    if (s.cellOverrides) {
      for (const [a1, v] of Object.entries(s.cellOverrides)) {
        if (typeof v === "string" && v.startsWith("=")) {
          s.cellOverrides[a1] = shiftA1FormulaRefs(v, targetSheet, s.name, axis, at1Based, delta);
        }
      }
    }
  }
}

export function applyWorkbookMutation(
  sourceBook: WorkbookSpec,
  op: WorkbookMutationOp,
  options?: { sheetLayout?: SheetLayout; force?: boolean },
): WorkbookMutationOutcome {
  const book = structuredClone(sourceBook);
  const impactedRefs: string[] = [];

  if (op.kind === "add-tab") {
    const cleanName = op.name.trim().slice(0, 31) || `Sheet${book.sheets.length + 1}`;
    const uniqueName = book.sheets.some((s) => s.name.toLowerCase() === cleanName.toLowerCase())
      ? `${cleanName.slice(0, 27)}_${book.sheets.length + 1}`
      : cleanName;
    if (op.preset) book.combo = op.preset;
    const newSheet: NativeSheet = {
      name: uniqueName,
      mode: "native",
      lockedRanges: [],
      title: uniqueName.toUpperCase(),
      subtitle: "Interactive Studio Sheet",
      blocks: [
        {
          kind: "table",
          name: `${uniqueName.replace(/[^A-Za-z0-9_]/g, "_")}_Table`,
          columns: [
            { key: "item", label: "Item", type: "text", isRowKey: true },
            { key: "q1", label: "Q1", type: "currency_m" },
            { key: "q2", label: "Q2", type: "currency_m" },
          ],
          rows: [
            { item: "Revenue", q1: 1.0, q2: 1.25 },
            { item: "Margin", q1: 0.8, q2: 1.0 },
          ],
        },
      ],
    };
    book.sheets.push(newSheet);
    return { ok: true, workbook: book, impactedRefs: [uniqueName] };
  }

  const sheetIdx = book.sheets.findIndex((s) => s.name === op.tabId);
  if (sheetIdx === -1) {
    return { ok: false, workbook: sourceBook, errorCode: "LINK_INTEGRITY_ERROR", message: `Sheet "${op.tabId}" not found.`, impactedRefs: [] };
  }
  const sheet = book.sheets[sheetIdx];
  if (!isNativeSheet(sheet)) {
    return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Sheet "${op.tabId}" is passthrough-protected.`, impactedRefs: [] };
  }

  if (op.kind === "rename-tab") {
    const nextName = op.newName.trim().slice(0, 31);
    if (!nextName) {
      return { ok: false, workbook: sourceBook, errorCode: "LINK_INTEGRITY_ERROR", message: "Sheet name cannot be empty.", impactedRefs: [] };
    }
    const oldName = sheet.name;
    sheet.name = nextName;
    for (const s of book.sheets) {
      if (!isNativeSheet(s)) continue;
      for (const blk of s.blocks) {
        if (blk.kind === "table") {
          for (const col of blk.columns) {
            if (col.formula) col.formula = rewriteSheetNameInFormula(col.formula, oldName, nextName);
          }
          for (const row of blk.rows) {
            for (const [k, v] of Object.entries(row)) {
              if (typeof v === "string" && v.startsWith("=")) {
                row[k] = rewriteSheetNameInFormula(v, oldName, nextName);
              }
            }
          }
        } else if (blk.kind === "kpi-banner") {
          for (const item of blk.items) {
            if (item.formula) item.formula = rewriteSheetNameInFormula(item.formula, oldName, nextName);
          }
        }
      }
      if (s.lockedRanges) {
        s.lockedRanges = s.lockedRanges.map((lr) => rewriteSheetNameInFormula(lr, oldName, nextName));
      }
    }
    return { ok: true, workbook: book, impactedRefs: [`${oldName} -> ${nextName}`] };
  }

  if (op.kind === "delete-tab") {
    if (book.sheets.length <= 1) {
      return { ok: false, workbook: sourceBook, errorCode: "LINK_INTEGRITY_ERROR", message: "Cannot delete the last worksheet.", impactedRefs: [] };
    }
    for (const s of book.sheets) {
      if (s.name === sheet.name || !isNativeSheet(s)) continue;
      for (const blk of s.blocks) {
        if (blk.kind === "table") {
          for (const col of blk.columns) {
            if (col.formula?.toLowerCase().includes(`${sheet.name.toLowerCase()}!`)) {
              impactedRefs.push(`${s.name}:${col.key}`);
            }
          }
        }
      }
    }
    if (impactedRefs.length > 0 && !options?.force) {
      return {
        ok: false,
        workbook: sourceBook,
        errorCode: "LINK_INTEGRITY_ERROR",
        message: `Deleting "${sheet.name}" impacts cross-sheet formulas (${impactedRefs.join(", ")}).`,
        impactedRefs,
      };
    }
    book.sheets.splice(sheetIdx, 1);
    return { ok: true, workbook: book, impactedRefs };
  }

  if (op.kind === "set-cell") {
    const anchor = resolveMergeAnchor(options?.sheetLayout, op.row + 1, op.col + 1);
    const a1 = `${colIndexToLetter(anchor.col)}${anchor.row}`;
    if (sheet.lockedByHuman) {
      return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Sheet "${sheet.name}" is locked by human.`, impactedRefs: [a1] };
    }
    // Check lockedRanges (including sheet-qualified ranges like Sheet1!B2:B4)
    for (const lr of sheet.lockedRanges ?? []) {
      const rangePart = extractRangeOnSheet(lr, sheet.name);
      if (!rangePart) continue;
      if (rangePart === "*" || cellInRange(a1, normalizeRangeRef(rangePart))) {
        return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `${sheet.name}!${a1} is locked (${lr}).`, impactedRefs: [a1] };
      }
    }
    // Map to placed block if present
    if (options?.sheetLayout) {
      for (const pBlk of options.sheetLayout.blocks) {
        const blk = sheet.blocks[pBlk.blockIndex] as Block | undefined;
        if (!blk) continue;
        if (pBlk.kind === "assumptions" && blk.kind === "assumptions") {
          const rMatch = pBlk.rows.find((r) => r.row === anchor.row && r.valueCell.toUpperCase() === a1);
          if (rMatch) {
            const rowSpec = blk.rows.find((r) => r.key === rMatch.key);
            if (rowSpec) {
              if (rowSpec.lockedByHuman) {
                return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Assumption "${rowSpec.label}" is locked.`, impactedRefs: [a1] };
              }
              rowSpec.value = coerceCellLiteral(op.rawInput);
              return { ok: true, workbook: book, impactedRefs: [a1] };
            }
          }
        } else if (pBlk.kind === "table" && blk.kind === "table") {
          if (anchor.row >= pBlk.firstDataRow && anchor.row <= pBlk.lastDataRow) {
            const rIdx = anchor.row - pBlk.firstDataRow;
            const cIdx = pBlk.colLetters.findIndex((c) => c.toUpperCase() === colIndexToLetter(anchor.col));
            if (rIdx >= 0 && rIdx < blk.rows.length && cIdx >= 0 && cIdx < blk.columns.length) {
              if (blk.lockedByHuman) {
                return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Table "${blk.name}" is locked.`, impactedRefs: [a1] };
              }
              const colKey = blk.columns[cIdx].key;
              blk.rows[rIdx][colKey] = coerceCellLiteral(op.rawInput);
              return { ok: true, workbook: book, impactedRefs: [a1] };
            }
          }
        }
      }
    }
    sheet.cellOverrides = {
      ...(sheet.cellOverrides ?? {}),
      [a1]: coerceCellLiteral(op.rawInput),
    };
    return { ok: true, workbook: book, impactedRefs: [a1] };
  }

  // Row / Col structural shifts
  if (op.kind === "insert-rows" || op.kind === "delete-rows") {
    if (!Number.isInteger(op.count) || op.count <= 0) {
      return { ok: false, workbook: sourceBook, errorCode: "LINK_INTEGRITY_ERROR", message: "Row count must be a positive integer.", impactedRefs: [] };
    }
    const targetRow1 = op.atRow + 1;
    const lockMsg = structuralShiftConflictsWithLocks(sheet, "row", targetRow1);
    if (lockMsg) {
      return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: lockMsg, impactedRefs: [`row:${targetRow1}`] };
    }
    const delta = op.kind === "insert-rows" ? op.count : -op.count;
    const tableBlocks = sheet.blocks.map((blk, idx) => ({ blk, idx })).filter((x) => x.blk.kind === "table");
    for (const { blk, idx } of tableBlocks) {
      if (blk.kind !== "table") continue;
      if (blk.lockedByHuman) {
        return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Table "${blk.name}" is locked.`, impactedRefs: [`row:${targetRow1}`] };
      }
      const placed = options?.sheetLayout?.blocks.find(
        (b): b is PlacedTableBlock => b.kind === "table" && b.blockIndex === idx,
      );
      if (placed && tableBlocks.length > 1 && (targetRow1 < placed.firstDataRow || targetRow1 > placed.lastDataRow + 1)) {
        continue;
      }
      const rawIdx = placed ? targetRow1 - placed.firstDataRow : op.atRow;
      if (op.kind === "insert-rows") {
        const spliceIdx = Math.max(0, Math.min(blk.rows.length, rawIdx));
        const newRows: Array<Record<string, string | number | boolean | null>> = [];
        for (let k = 0; k < op.count; k += 1) {
          const blank: Record<string, string | number | boolean | null> = {};
          blk.columns.forEach((c, i) => {
            blank[c.key] = i === 0 ? `Row ${spliceIdx + k + 1}` : c.type === "text" ? "" : 0;
          });
          newRows.push(blank);
        }
        blk.rows.splice(spliceIdx, 0, ...newRows);
      } else if (blk.rows.length > 1) {
        const delIdx = Math.max(0, Math.min(blk.rows.length - 1, rawIdx));
        const maxDeletable = Math.max(0, blk.rows.length - 1);
        const delCount = Math.min(op.count, blk.rows.length - delIdx, maxDeletable);
        if (delCount > 0) {
          blk.rows.splice(delIdx, delCount);
        }
      }
    }
    shiftWorkbookFormulas(book, sheet.name, "row", targetRow1, delta);
    return { ok: true, workbook: book, impactedRefs: [`row:${targetRow1}`] };
  }

  if (op.kind === "insert-cols" || op.kind === "delete-cols") {
    if (!Number.isInteger(op.count) || op.count <= 0) {
      return { ok: false, workbook: sourceBook, errorCode: "LINK_INTEGRITY_ERROR", message: "Column count must be a positive integer.", impactedRefs: [] };
    }
    const targetCol1 = op.atCol + 1;
    const lockMsg = structuralShiftConflictsWithLocks(sheet, "col", targetCol1);
    if (lockMsg) {
      return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: lockMsg, impactedRefs: [`col:${targetCol1}`] };
    }
    const delta = op.kind === "insert-cols" ? op.count : -op.count;
    const tableBlocks = sheet.blocks.map((blk, idx) => ({ blk, idx })).filter((x) => x.blk.kind === "table");
    for (const { blk, idx } of tableBlocks) {
      if (blk.kind !== "table") continue;
      if (blk.lockedByHuman) {
        return { ok: false, workbook: sourceBook, errorCode: "LOCKED_RANGE", message: `Table "${blk.name}" is locked.`, impactedRefs: [`col:${targetCol1}`] };
      }
      const placed = options?.sheetLayout?.blocks.find(
        (b): b is PlacedTableBlock => b.kind === "table" && b.blockIndex === idx,
      );
      const firstCol1 = placed ? letterToColIndex(placed.colLetters[0] ?? "A") : 1;
      const lastCol1 = placed ? letterToColIndex(placed.colLetters[placed.colLetters.length - 1] ?? "A") : blk.columns.length;
      if (placed && tableBlocks.length > 1 && (targetCol1 < firstCol1 || targetCol1 > lastCol1 + 1)) {
        continue;
      }
      const rawIdx = placed ? targetCol1 - firstCol1 : op.atCol;
      if (op.kind === "insert-cols") {
        const spliceIdx = Math.max(0, Math.min(blk.columns.length, rawIdx));
        const existingKeys = new Set(blk.columns.map((c) => c.key));
        const newCols: Array<{ key: string; label: string; type: "decimal" }> = [];
        let seq = blk.columns.length + 1;
        for (let k = 0; k < op.count; k += 1) {
          while (existingKeys.has(`col_${seq}`)) seq += 1;
          const key = `col_${seq}`;
          existingKeys.add(key);
          newCols.push({ key, label: `Col ${seq}`, type: "decimal" });
          seq += 1;
        }
        blk.columns.splice(spliceIdx, 0, ...newCols);
        for (const r of blk.rows) {
          for (const nc of newCols) r[nc.key] = 0;
        }
      } else if (blk.columns.length > 2) {
        const delIdx = Math.max(0, Math.min(blk.columns.length - 1, rawIdx));
        const maxDeletable = Math.max(0, blk.columns.length - 2);
        const delCount = Math.min(op.count, blk.columns.length - delIdx, maxDeletable);
        if (delCount > 0) {
          const removed = blk.columns.splice(delIdx, delCount);
          for (const rem of removed) {
            for (const r of blk.rows) delete r[rem.key];
          }
        }
      }
    }
    shiftWorkbookFormulas(book, sheet.name, "col", targetCol1, delta);
    return { ok: true, workbook: book, impactedRefs: [`col:${targetCol1}`] };
  }

  return { ok: true, workbook: book, impactedRefs };
}
