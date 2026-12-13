import { getSheetCombo } from "./combos.js";
import { cellInRange, normalizeRangeRef } from "./formula.js";
import { resolveSheetLayout } from "./layout.js";
import {
  autoHealWorkbook,
  lintWorkbook,
  type SheetLintIssue,
} from "./linter.js";
import { normalizeSheetInput, normalizeWorkbookInput } from "./normalizer.js";
import {
  isNativeSheet,
  SheetComboIdSchema,
  validateWorkbookSpec,
  WorkbookSpecSchema,
  type CellValue,
  type NativeSheet,
  type SheetComboId,
  type WorkbookSpec,
} from "./schema.js";

/**
 * Synchronous host-side `forma.sheets.*` SDK exposed inside the QuickJS sandbox.
 *
 * All mutations execute strictly synchronously on the host's working `WorkbookSpec`
 * and enforce `lockedByHuman` (sheet, assumption, table, and range level) plus
 * `mode: "passthrough"` protection before any state changes.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface SheetBuildReport {
  ok: boolean;
  title: string;
  combo: SheetComboId;
  sheetCount: number;
  skippedLocked: number;
  formulaCount: number;
  chartCount: number;
  autoHeals: number;
  errors: SheetLintIssue[];
  warnings: SheetLintIssue[];
  durationMs: number;
}

export interface WorkbookSummary {
  title: string;
  combo: SheetComboId;
  sheets: Array<{
    name: string;
    mode: "native" | "passthrough";
    lockedByHuman: boolean;
    lockedRanges: string[];
    tables: string[];
    charts: number;
  }>;
  formulaCount: number;
  evaluatedCells: Record<string, CellValue>;
}

export interface SheetAuditReport {
  ok: boolean;
  formulaCount: number;
  errors: SheetLintIssue[];
  warnings: SheetLintIssue[];
}

export interface FormaSheetsSdk {
  createWorkbook(spec: Record<string, unknown>): SheetBuildReport;
  applyCombo(comboId: string): SheetBuildReport;
  getSummary(): WorkbookSummary;
  patchCells(sheet: string, updates: Record<string, CellValue>): void;
  addTable(sheet: string, table: Record<string, unknown>): void;
  addChart(sheet: string, chart: Record<string, unknown>): void;
  lockRange(sheet: string, range: string, locked?: boolean): void;
  audit(): SheetAuditReport;
}

function replaceWorkbookInPlace(target: WorkbookSpec, next: WorkbookSpec): void {
  target.title = next.title;
  target.combo = next.combo;
  target.sheets.splice(0, target.sheets.length, ...next.sheets);
}

export function createSheetsHostSdk(
  workbook: WorkbookSpec,
  options?: { fontsDir?: string; onTouched?: () => void },
): FormaSheetsSdk {
  const hostLockedSheets = new Set<string>();
  const hostLockedRanges = new Map<string, Set<string>>();
  for (const s of workbook.sheets) {
    if (s.lockedByHuman || !isNativeSheet(s)) {
      hostLockedSheets.add(s.name);
    }
    if (isNativeSheet(s) && s.lockedRanges.length > 0) {
      hostLockedRanges.set(s.name, new Set(s.lockedRanges.map((r) => normalizeRangeRef(r))));
    }
  }

  const markTouched = (): void => {
    options?.onTouched?.();
  };

  const findSheet = (sheetName: string): WorkbookSpec["sheets"][number] => {
    const found = workbook.sheets.find((s) => s.name === sheetName);
    if (!found) {
      throw new Error(`Sheet "${sheetName}" not found`);
    }
    return found;
  };

  const assertMutableNativeSheet = (sheetName: string): NativeSheet => {
    const found = findSheet(sheetName);
    if (!isNativeSheet(found)) {
      throw new Error(`Sheet "${sheetName}" is passthrough and cannot be mutated`);
    }
    if (found.lockedByHuman) {
      throw new Error(`Sheet "${sheetName}" is lockedByHuman and cannot be mutated`);
    }
    return found;
  };

  const countCharts = (spec: WorkbookSpec): number =>
    spec.sheets.reduce(
      (acc, s) =>
        acc + (isNativeSheet(s) ? s.blocks.filter((b) => b.kind === "chart").length : 0),
      0,
    );

  return {
    createWorkbook(rawSpec: Record<string, unknown>): SheetBuildReport {
      const t0 = performance.now();
      const { spec: normalized } = normalizeWorkbookInput(rawSpec);
      const crossErrors = validateWorkbookSpec(normalized);
      if (crossErrors.length > 0) {
        throw new Error(`Invalid workbook spec: ${crossErrors.join("; ")}`);
      }

      // Preserve existing passthrough & lockedByHuman sheets from the working workbook
      const protectedExisting = workbook.sheets.filter(
        (s) => !isNativeSheet(s) || Boolean(s.lockedByHuman),
      );
      let skippedLocked = 0;

      const mergedSheets = normalized.sheets.map((incoming) => {
        const prev = protectedExisting.find((p) => p.name === incoming.name);
        if (prev) {
          skippedLocked += 1;
          return structuredClone(prev);
        }
        return incoming;
      });

      for (const prev of protectedExisting) {
        if (!mergedSheets.some((s) => s.name === prev.name)) {
          mergedSheets.unshift(structuredClone(prev));
          skippedLocked += 1;
        }
      }

      const candidate = WorkbookSpecSchema.parse({
        title: normalized.title,
        combo: normalized.combo,
        ...(normalized.fontFamily ? { fontFamily: normalized.fontFamily } : {}),
        sheets: mergedSheets,
      });

      const healed = autoHealWorkbook(candidate, { fontsDir: options?.fontsDir });
      replaceWorkbookInPlace(workbook, healed.spec);
      markTouched();

      return {
        ok: healed.lint.ok,
        title: workbook.title,
        combo: workbook.combo,
        sheetCount: workbook.sheets.length,
        skippedLocked,
        formulaCount: healed.lint.formulaCount,
        chartCount: countCharts(workbook),
        autoHeals: healed.autoHeals,
        errors: healed.lint.errors,
        warnings: healed.warnings,
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    },

    applyCombo(comboId: string): SheetBuildReport {
      const t0 = performance.now();
      const parsed = SheetComboIdSchema.safeParse(comboId);
      const combo = parsed.success ? parsed.data : getSheetCombo(comboId).id;
      const skippedLocked = workbook.sheets.filter(
        (s) => !isNativeSheet(s) || Boolean(s.lockedByHuman),
      ).length;

      workbook.combo = combo;
      const lint = lintWorkbook(workbook, { fontsDir: options?.fontsDir });
      markTouched();

      return {
        ok: lint.ok,
        title: workbook.title,
        combo: workbook.combo,
        sheetCount: workbook.sheets.length,
        skippedLocked,
        formulaCount: lint.formulaCount,
        chartCount: countCharts(workbook),
        autoHeals: 0,
        errors: lint.errors,
        warnings: lint.warnings,
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    },

    getSummary(): WorkbookSummary {
      const lint = lintWorkbook(workbook, { fontsDir: options?.fontsDir });
      return {
        title: workbook.title,
        combo: workbook.combo,
        sheets: workbook.sheets.map((s) => {
          if (!isNativeSheet(s)) {
            return {
              name: s.name,
              mode: "passthrough",
              lockedByHuman: Boolean(s.lockedByHuman),
              lockedRanges: [],
              tables: [],
              charts: 0,
            };
          }
          return {
            name: s.name,
            mode: "native",
            lockedByHuman: Boolean(s.lockedByHuman),
            lockedRanges: [...s.lockedRanges],
            tables: s.blocks.filter((b) => b.kind === "table").map((b) => b.name),
            charts: s.blocks.filter((b) => b.kind === "chart").length,
          };
        }),
        formulaCount: lint.formulaCount,
        evaluatedCells: lint.evaluatedCells,
      };
    },

    patchCells(sheetName: string, updates: Record<string, CellValue>): void {
      const sheet = assertMutableNativeSheet(sheetName);
      const layout = resolveSheetLayout(sheet);

      // Phase 1: Validate every target cell before mutating any state (atomic host lock check)
      const normalizedEntries = Object.entries(updates).map(([rawRef, val]) => ({
        a1: normalizeRangeRef(rawRef).split(":")[0],
        val,
      }));

      for (const { a1 } of normalizedEntries) {
        if (sheet.lockedRanges.some((rng) => cellInRange(a1, normalizeRangeRef(rng)))) {
          throw new Error(
            `Host lock violation: cell ${sheetName}!${a1} is inside a lockedByHuman range`,
          );
        }

        for (const placed of layout.blocks) {
          if (placed.kind === "assumptions") {
            const block = sheet.blocks[placed.blockIndex];
            if (block.kind === "assumptions") {
              const rowIdx = placed.rows.findIndex((r) => r.valueCell === a1);
              if (rowIdx !== -1 && block.rows[rowIdx].lockedByHuman) {
                throw new Error(
                  `Host lock violation: assumption "${block.rows[rowIdx].key}" at ${sheetName}!${a1} is lockedByHuman`,
                );
              }
            }
          } else if (placed.kind === "table") {
            const block = sheet.blocks[placed.blockIndex];
            if (
              block.kind === "table" &&
              block.lockedByHuman &&
              cellInRange(
                a1,
                `${placed.colLetters[0]}${placed.firstDataRow}:${placed.colLetters[placed.colLetters.length - 1]}${placed.lastDataRow}`,
              )
            ) {
              throw new Error(
                `Host lock violation: table "${block.name}" on ${sheetName} is lockedByHuman`,
              );
            }
          }
        }
      }

      // Phase 2: Commit validated updates
      for (const { a1, val } of normalizedEntries) {
        let applied = false;

        for (const placed of layout.blocks) {
          if (placed.kind === "assumptions") {
            const block = sheet.blocks[placed.blockIndex];
            if (block.kind === "assumptions") {
              const rowIdx = placed.rows.findIndex((r) => r.valueCell === a1);
              if (rowIdx !== -1) {
                block.rows[rowIdx].value = val;
                applied = true;
                break;
              }
            }
          } else if (placed.kind === "table") {
            const block = sheet.blocks[placed.blockIndex];
            if (block.kind === "table") {
              for (let ri = 0; ri < block.rows.length; ri += 1) {
                const rowNum = placed.firstDataRow + ri;
                for (let ci = 0; ci < block.columns.length; ci += 1) {
                  if (`${placed.colLetters[ci]}${rowNum}` === a1) {
                    block.rows[ri][block.columns[ci].key] = val;
                    applied = true;
                    break;
                  }
                }
                if (applied) break;
              }
            }
          }
          if (applied) break;
        }

        if (!applied) {
          sheet.cellOverrides = { ...(sheet.cellOverrides ?? {}), [a1]: val };
        }
      }

      markTouched();
    },

    addTable(sheetName: string, rawTable: Record<string, unknown>): void {
      const sheet = assertMutableNativeSheet(sheetName);
      const norm = normalizeSheetInput({
        name: sheetName,
        mode: "native",
        blocks: [{ ...rawTable, kind: "table" }],
      }, 0);
      if (!isNativeSheet(norm) || norm.blocks.length === 0) {
        throw new Error("Invalid table block");
      }
      sheet.blocks.push(norm.blocks[0]);
      const healed = autoHealWorkbook(workbook, { fontsDir: options?.fontsDir });
      replaceWorkbookInPlace(workbook, healed.spec);
      markTouched();
    },

    addChart(sheetName: string, rawChart: Record<string, unknown>): void {
      const sheet = assertMutableNativeSheet(sheetName);
      const norm = normalizeSheetInput({
        name: sheetName,
        mode: "native",
        blocks: [{ ...rawChart, kind: "chart" }],
      }, 0);
      if (!isNativeSheet(norm) || norm.blocks.length === 0) {
        throw new Error("Invalid chart block");
      }
      sheet.blocks.push(norm.blocks[0]);
      const healed = autoHealWorkbook(workbook, { fontsDir: options?.fontsDir });
      replaceWorkbookInPlace(workbook, healed.spec);
      markTouched();
    },

    lockRange(sheetName: string, range: string, locked = true): void {
      const found = findSheet(sheetName);
      if (!isNativeSheet(found)) {
        if (!locked) {
          throw new Error(`Passthrough sheet "${sheetName}" cannot be unlocked via lockRange`);
        }
        return;
      }

      const trimmed = range.trim();
      if (trimmed === "*" || trimmed.toLowerCase() === "all") {
        if (!locked && hostLockedSheets.has(sheetName)) {
          throw new Error(
            `Host lock violation: sheet "${sheetName}" is lockedByHuman and cannot be unlocked from sandbox`,
          );
        }
        found.lockedByHuman = locked;
        markTouched();
        return;
      }

      const norm = normalizeRangeRef(trimmed);
      if (locked) {
        if (!found.lockedRanges.includes(norm)) {
          found.lockedRanges.push(norm);
        }
      } else {
        if (hostLockedRanges.get(sheetName)?.has(norm)) {
          throw new Error(
            `Host lock violation: range ${sheetName}!${norm} is lockedByHuman and cannot be unlocked from sandbox`,
          );
        }
        found.lockedRanges = found.lockedRanges.filter((r) => normalizeRangeRef(r) !== norm);
      }
      markTouched();
    },

    audit(): SheetAuditReport {
      const res = lintWorkbook(workbook, { fontsDir: options?.fontsDir });
      return {
        ok: res.ok,
        formulaCount: res.formulaCount,
        errors: res.errors,
        warnings: res.warnings,
      };
    },
  };
}
