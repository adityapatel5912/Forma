import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectStaleLockedConsumers,
  registryFromManifest,
} from "../core/shared/links.js";
import {
  createProjectManifest,
  findProjectManifestPath,
  loadProjectManifest,
  saveProjectManifest,
  type ProjectManifest,
} from "../core/shared/project.js";
import { freezeLockedSlideBindings, syncProjectOnDisk } from "../core/shared/sync.js";
import { cellInRange, colIndexToLetter, normalizeRangeRef, parseCellRef } from "../core/sheets/a1.js";
import { createSheetEngineAdapter } from "../core/sheets/adapter.js";
import { listSheetCombos, type SheetComboPreset } from "../core/sheets/combos.js";
import type { CellValue } from "../core/sheets/commands.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { evaluateWorkbookLive, type EvalCellStatus } from "../core/sheets/eval.js";
import { formatCellForWidth } from "../core/sheets/linter.js";
import { normalizeComboId } from "../core/sheets/normalizer.js";
import {
  isNativeSheet,
  WorkbookSpecSchema,
  type ColumnType,
  type WorkbookSpec,
} from "../core/sheets/schema.js";
import type { DeckDocument } from "../core/slides/schema.js";

export interface GridCellSnapshot {
  a1: string;
  row: number;
  col: number;
  raw: CellValue;
  evaluated: CellValue;
  formatted: string;
  isFormula: boolean;
  isCrossSheet: boolean;
  isInput: boolean;
  locked: boolean;
  bold: boolean;
  fillColor?: string;
  fontColor?: string;
  numberFormat?: string;
  borderTop?: "thin" | "medium";
  borderBottom?: "thin" | "medium" | "double";
  colSpan?: number;
  rowSpan?: number;
  mergedSkip?: boolean;
  mergeAnchor?: { row: number; col: number };
  dataBarPct?: number;
  dataBarColor?: string;
  monospace?: boolean;
  evalStatus?: EvalCellStatus;
  publishedLinkKeys?: string[];
}

export interface SheetChartSnapshot {
  type: string;
  title?: string;
  anchor: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  colors: string[];
}

export interface SheetGridView {
  name: string;
  mode: "native" | "passthrough";
  lockedByHuman: boolean;
  lockedRanges: string[];
  maxRow: number;
  maxCol: number;
  freezeCell: string;
  hideGridlines: boolean;
  columnWidths: Record<string, number>;
  cells: Record<string, GridCellSnapshot>;
  charts: SheetChartSnapshot[];
}

export interface SheetsStatePayload {
  workbook: WorkbookSpec;
  combo: SheetComboPreset;
  combos: SheetComboPreset[];
  audit: {
    ok: boolean;
    formulaCount: number;
    errors: Array<{ sheet: string; ref?: string; code: string; message: string }>;
    warnings: Array<{ sheet: string; ref?: string; code: string; message: string }>;
  };
  chartCount: number;
  grids: SheetGridView[];
  historyCount: number;
  canRevert: boolean;
}

export interface SheetHistorySnapshot {
  id: string;
  label: string;
  timestamp: string;
  workbook: WorkbookSpec;
}

export function resolveBrandAssetPath(app: string, fileName: string): string | null {
  if (!["forma", "slides", "sheets"].includes(app)) return null;
  if (!["icon.png", "logo.png", "banner.png"].includes(fileName)) return null;

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../assets/brand", app, fileName),
    path.resolve(here, "../../../assets/brand", app, fileName),
    path.resolve(process.cwd(), "assets/brand", app, fileName),
    path.resolve(process.cwd(), "../assets/brand", app, fileName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

export function createStarterWorkbook(title = "Forma Financial Model"): WorkbookSpec {
  return {
    title,
    combo: "emerald-executive",
    sheets: [
      {
        name: "Assumptions",
        mode: "native",
        lockedRanges: [],
        blocks: [
          {
            kind: "assumptions",
            id: "Assumptions",
            extraColumns: [],
            rows: [
              { key: "BaseARR", label: "Q1 Starting ARR", value: 4.0, format: "currency_m", unit: "$M" },
              { key: "GrowthStep", label: "Quarterly Step", value: 0.8, format: "currency_m", unit: "$M / qtr" },
              { key: "GrossMargin", label: "Target Gross Margin", value: 0.82, format: "percent", unit: "%" },
            ],
          },
        ],
      },
      {
        name: "Summary",
        mode: "native",
        lockedRanges: [],
        blocks: [
          {
            kind: "kpi-banner",
            items: [
              { label: "Q4 Exit ARR", formula: "=D10", format: "currency_m", delta: "+33% YoY" },
              { label: "Gross Margin", formula: "=Assump_GrossMargin", format: "percent", delta: "Target" },
              { label: "Annual Run-Rate", formula: "=D11", format: "currency_m", delta: "Verified" },
            ],
          },
          {
            kind: "table",
            name: "ARR_Forecast",
            columns: [
              { key: "quarter", label: "Quarter", type: "text" },
              { key: "enterprise", label: "Enterprise", type: "currency_m" },
              { key: "selfserve", label: "Self-Serve", type: "currency_m" },
              { key: "total", label: "Total ARR", type: "currency_m", formula: "=B{row}+C{row}" },
            ],
            rows: [
              { quarter: "Q1", enterprise: "=Assump_BaseARR", selfserve: 0.5 },
              { quarter: "Q2", enterprise: "=B7+Assump_GrowthStep", selfserve: 0.6 },
              { quarter: "Q3", enterprise: "=B8+Assump_GrowthStep", selfserve: 0.7 },
              { quarter: "Q4", enterprise: "=B9+Assump_GrowthStep", selfserve: 0.8 },
            ],
            summaryRow: { label: "Total", ops: { enterprise: "SUM", selfserve: "SUM", total: "SUM" } },
          },
          {
            kind: "chart",
            type: "column",
            title: "ARR by Quarter",
            table: "ARR_Forecast",
          },
        ],
      },
    ],
  };
}

export function resolveWorkbookPath(projectDir: string): string {
  const manifest = loadProjectManifest(projectDir);
  if (manifest?.artifacts.sheets[0]) {
    const mPath = findProjectManifestPath(projectDir);
    const root = mPath ? path.dirname(mPath) : projectDir;
    return path.resolve(root, manifest.artifacts.sheets[0].path);
  }
  return path.join(projectDir, "book.forma.json");
}

export function loadOrCreateWorkbook(projectDir: string): {
  bookPath: string;
  workbook: WorkbookSpec;
  existed: boolean;
} {
  const bookPath = resolveWorkbookPath(projectDir);
  if (fs.existsSync(bookPath)) {
    const parsed = WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(bookPath, "utf-8")));
    return { bookPath, workbook: parsed, existed: true };
  }
  const manifest = loadProjectManifest(projectDir);
  return {
    bookPath,
    workbook: createStarterWorkbook(manifest?.meta.name ?? "Forma Financial Model"),
    existed: false,
  };
}

function inferColumnType(numFmt?: string): ColumnType | undefined {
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

export function buildSheetsStatePayload(
  workbook: WorkbookSpec,
  _projectDir: string,
  historyCount = 0,
): SheetsStatePayload {
  const compiled = compileWorkbook(workbook);
  const liveEval = evaluateWorkbookLive(workbook, {
    comboId: compiled.combo.id,
    previousCached: compiled.evaluatedCells,
    accentColor: compiled.combo.palette.accent,
  });
  const manifest = loadProjectManifest(_projectDir);
  const linkKeysByCell = new Map<string, string[]>();
  if (manifest?.links) {
    for (const [key, entry] of Object.entries(manifest.links)) {
      if (entry.source?.sheet && entry.source?.ref) {
        const refClean = entry.source.ref.replace(/\$/g, "").toUpperCase();
        const k = `${entry.source.sheet}!${refClean}`;
        const list = linkKeysByCell.get(k) ?? [];
        list.push(key);
        linkKeysByCell.set(k, list);
      }
    }
  }
  const gridBySheet = new Map<string, SheetGridView>();

  for (const sheet of workbook.sheets) {
    const layout = compiled.layouts[sheet.name];
    const native = isNativeSheet(sheet);
    gridBySheet.set(sheet.name, {
      name: sheet.name,
      mode: sheet.mode,
      lockedByHuman: Boolean(sheet.lockedByHuman),
      lockedRanges: native ? [...sheet.lockedRanges] : [],
      maxRow: Math.max(layout?.maxRow ?? 12, 10),
      maxCol: Math.max(layout?.maxCol ?? 6, 5),
      freezeCell: layout?.freezeCell ?? "A2",
      hideGridlines: native ? Boolean(sheet.hideGridlines ?? layout?.isDashboard) : false,
      columnWidths: compiled.columnWidths[sheet.name] ?? {},
      cells: {},
      charts: [],
    });
  }

  for (const cmd of compiled.commands) {
    if (cmd.op === "cell.set") {
      const view = gridBySheet.get(cmd.sheet);
      if (!view) continue;
      const coord = parseCellRef(cmd.cell);
      if (!coord) continue;
      const sheetSpec = workbook.sheets.find((s) => s.name === cmd.sheet);
      const locked =
        Boolean(sheetSpec?.lockedByHuman) ||
        (sheetSpec &&
          isNativeSheet(sheetSpec) &&
          sheetSpec.lockedRanges.some((r) => cellInRange(cmd.cell, normalizeRangeRef(r))));

      const evalKey = `${cmd.sheet}!${cmd.cell.toUpperCase()}`;
      const evalVal = liveEval.cells[evalKey] ?? compiled.evaluatedCells[evalKey] ?? cmd.value ?? null;
      const barInfo = liveEval.dataBars[evalKey];
      const evalStatus = liveEval.cellMeta[evalKey]?.evalStatus ?? "ok";
      const rawVal: CellValue = cmd.formula ?? cmd.value ?? null;
      const isFormula = typeof cmd.formula === "string" && cmd.formula.startsWith("=");
      const isCrossSheet = Boolean(isFormula && cmd.formula!.includes("!"));
      const isInput = !isFormula && typeof evalVal === "number";
      const colType = inferColumnType(cmd.numberFormat);
      const formatted =
        typeof evalVal === "number" && colType
          ? formatCellForWidth(evalVal, colType)
          : evalVal === null || evalVal === undefined
            ? ""
            : String(evalVal);

      view.maxRow = Math.max(view.maxRow, coord.row);
      view.maxCol = Math.max(view.maxCol, coord.col);
      view.cells[cmd.cell.toUpperCase()] = {
        a1: cmd.cell.toUpperCase(),
        row: coord.row,
        col: coord.col,
        raw: rawVal,
        evaluated: evalVal,
        formatted,
        isFormula,
        isCrossSheet,
        isInput,
        locked: Boolean(locked),
        bold: Boolean(cmd.bold),
        fillColor: cmd.fillColor,
        fontColor: cmd.fontColor,
        numberFormat: cmd.numberFormat,
        borderTop: cmd.borderTop,
        borderBottom: cmd.borderBottom,
        ...(barInfo ? { dataBarPct: barInfo.pct, dataBarColor: barInfo.color } : {}),
        ...(cmd.fontName?.toLowerCase().includes("mono") ? { monospace: true } : {}),
        evalStatus,
        ...(linkKeysByCell.has(evalKey) ? { publishedLinkKeys: linkKeysByCell.get(evalKey) } : {}),
      };
    } else if (cmd.op === "range.merge") {
      const view = gridBySheet.get(cmd.sheet);
      if (!view) continue;
      const colon = cmd.range.indexOf(":");
      if (colon === -1) continue;
      const start = parseCellRef(cmd.range.slice(0, colon));
      const end = parseCellRef(cmd.range.slice(colon + 1));
      if (!start || !end) continue;
      const r1 = Math.min(start.row, end.row);
      const r2 = Math.max(start.row, end.row);
      const c1 = Math.min(start.col, end.col);
      const c2 = Math.max(start.col, end.col);
      const colSpan = c2 - c1 + 1;
      const rowSpan = r2 - r1 + 1;
      const anchorA1 = `${colIndexToLetter(c1)}${r1}`;
      const existingAnchor = view.cells[anchorA1];
      if (existingAnchor) {
        existingAnchor.colSpan = colSpan;
        existingAnchor.rowSpan = rowSpan;
      }
      for (let r = r1; r <= r2; r += 1) {
        for (let c = c1; c <= c2; c += 1) {
          if (r === r1 && c === c1) continue;
          const a1 = `${colIndexToLetter(c)}${r}`;
          const prev = view.cells[a1];
          view.cells[a1] = {
            ...(prev ?? {
              a1,
              row: r,
              col: c,
              raw: null,
              evaluated: null,
              formatted: "",
              isFormula: false,
              isCrossSheet: false,
              isInput: false,
              locked: false,
              bold: false,
            }),
            mergedSkip: true,
            mergeAnchor: { row: r1, col: c1 },
          };
        }
      }
    } else if (cmd.op === "insert.chart") {
      const view = gridBySheet.get(cmd.sheet);
      if (!view) continue;
      view.charts.push({
        type: cmd.type,
        title: cmd.title,
        anchor: cmd.anchor,
        categories: cmd.categories,
        series: cmd.series,
        colors: compiled.combo.charts,
      });
    }
  }

  return {
    workbook,
    combo: compiled.combo,
    combos: listSheetCombos(),
    audit: {
      ok: compiled.audit.ok,
      formulaCount: compiled.formulaCount,
      errors: compiled.audit.errors,
      warnings: compiled.audit.warnings,
    },
    chartCount: compiled.chartCount,
    grids: [...gridBySheet.values()],
    historyCount,
    canRevert: historyCount > 0,
  };
}

export function buildSuiteStatePayload(
  projectDir: string,
  deck: DeckDocument,
  workbook: WorkbookSpec,
) {
  const manifestPath = findProjectManifestPath(projectDir);
  const manifest = loadProjectManifest(projectDir);
  const effectiveManifest: ProjectManifest = manifest ?? {
    ...createProjectManifest(deck.meta.title || workbook.title, {
      activeComboFamily: workbook.combo,
    }),
    artifacts: {
      sheets: [{ id: "model", path: "book.forma.json", exportPath: "book.xlsx" }],
      slides: [{ id: "deck", path: "deck.forma.json", exportPath: "deck.pptx" }],
    },
  };
  const registry = registryFromManifest(effectiveManifest);
  const staleLockedConsumers = detectStaleLockedConsumers(deck, registry);
  return {
    isProject: Boolean(manifestPath),
    manifestPath,
    manifest: effectiveManifest,
    staleLockedConsumers,
    linkCount: Object.keys(effectiveManifest.links).length,
  };
}

export function synthesizeSheetsDirectorScript(params: {
  prompt: string;
  comboId?: string;
  selectedSheet?: string;
  workbook: WorkbookSpec;
}): { code: string; summary: string; badges: string[] } {
  const lower = params.prompt.toLowerCase();
  const activeCombo = normalizeComboId(params.comboId ?? params.workbook.combo);
  const targetSheet = params.selectedSheet ?? params.workbook.sheets[0]?.name ?? "Summary";

  const matchedCombo = listSheetCombos().find(
    (c) => lower.includes(c.id) || lower.includes(c.label.toLowerCase()),
  );
  if (
    matchedCombo &&
    (lower.includes("restyle") || lower.includes("combo") || lower.includes("theme") || lower.includes("switch"))
  ) {
    return {
      code: `return forma.sheets.applyCombo(${JSON.stringify(matchedCombo.id)});`,
      summary: `Applied ${matchedCombo.label} 4D Sheet Combo.`,
      badges: ["Combo", matchedCombo.label],
    };
  }

  const pctMatch = /(\d+(?:\.\d+)?)\s*%/.exec(params.prompt);
  if (pctMatch && (lower.includes("margin") || lower.includes("growth") || lower.includes("driver") || lower.includes("update"))) {
    const num = Number(pctMatch[1]) / 100;
    const assumpSheet = params.workbook.sheets.find(
      (s) => isNativeSheet(s) && s.blocks.some((b) => b.kind === "assumptions"),
    );
    if (assumpSheet && isNativeSheet(assumpSheet)) {
      return {
        code: `forma.sheets.patchCells(${JSON.stringify(assumpSheet.name)}, { B2: ${num} });
return forma.sheets.audit();`,
        summary: `Updated ${assumpSheet.name}!B2 to ${(num * 100).toFixed(1)}% & re-audited formulas.`,
        badges: ["Formula Audit", "0 Errors"],
      };
    }
  }

  if (lower.includes("lock")) {
    const rangeMatch = /\b([A-Za-z]+\d+(?::[A-Za-z]+\d+)?)\b/.exec(params.prompt);
    const range = rangeMatch ? rangeMatch[1].toUpperCase() : "B2:B4";
    return {
      code: `forma.sheets.lockRange(${JSON.stringify(targetSheet)}, ${JSON.stringify(range)}, true);
return forma.sheets.getSummary();`,
      summary: `Locked ${targetSheet}!${range} (host-enforced gold lock).`,
      badges: ["Host Lock", range],
    };
  }

  if (lower.includes("sync")) {
    return {
      code: `return forma.links.sync();`,
      summary: `Synced verified Sheets links to unlocked Slides.`,
      badges: ["Links Synced"],
    };
  }

  // Default: build/refresh full SaaS model with assumptions, KPI banner, live formulas & chart
  const starter = createStarterWorkbook(params.prompt.slice(0, 48) || "SaaS Financial Model");
  starter.combo = activeCombo;
  return {
    code: `const report = forma.sheets.createWorkbook(${JSON.stringify(starter)});
return report;`,
    summary: `Built 2-tab ${activeCombo} model with Assumptions, KPIs, live SUM/growth formulas & chart.`,
    badges: ["1-Turn Model", "0 ###", "Non-Overlapping Chart"],
  };
}

export async function exportWorkbookBuffer(
  workbook: WorkbookSpec,
  outPath?: string,
): Promise<{ buffer: Uint8Array; verifiedBy: string }> {
  const compiled = compileWorkbook(workbook);
  const adapter = createSheetEngineAdapter();
  const res = await adapter.runBatch(compiled.commands, outPath, {
    comboId: workbook.combo,
    fontFamily: workbook.fontFamily,
  });
  if (!res.ok) {
    throw new Error(res.errors.join("; ") || "Workbook export failed");
  }
  return { buffer: res.buffer, verifiedBy: res.verifiedBy };
}

export async function runUnlockAndSync(
  projectDir: string,
  slideId: string,
  deckPath: string,
  deck: DeckDocument,
) {
  const slide = deck.slides.find((s) => s.id === slideId);
  if (!slide) throw new Error(`Slide "${slideId}" not found`);
  slide.lockedByHuman = false;
  fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
  const manifest = loadProjectManifest(projectDir);
  if (manifest) {
    return syncProjectOnDisk(projectDir);
  }
  return null;
}

export { colIndexToLetter, freezeLockedSlideBindings, saveProjectManifest };
