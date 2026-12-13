import fs from "node:fs";
import path from "node:path";
import { PureTsPptxAdapter } from "../slides/adapter.js";
import { diffPptxBuffers } from "../slides/brand.js";
import { autoHealDeck } from "../slides/normalizer/index.js";
import { DeckDocumentSchema, type DeckDocument } from "../slides/schema.js";
import { createSheetEngineAdapter, type CliRunner } from "../sheets/adapter.js";
import { colIndexToLetter, expandCellRange, normalizeRangeRef, parseCellRef } from "../sheets/a1.js";
import { compileWorkbook } from "../sheets/compiler.js";
import { evaluateGrid, isFormulaString } from "../sheets/formula.js";
import { buildWorkbookCellGrid, formatCellForWidth } from "../sheets/linter.js";
import { isNativeSheet, WorkbookSpecSchema, type CellValue, type WorkbookSpec } from "../sheets/schema.js";
import { spliceWorkbookIntoXlsx } from "../sheets/splicer.js";
import {
  applyLinksToDeck,
  collectDeckLinkRefs,
  hashLinkEntry,
  type LinkResolutionReport,
  type StaleLockedConsumer,
} from "./links.js";
import {
  findProjectManifestPath,
  parseProjectManifest,
  saveProjectManifest,
  type FormatType,
  type LinkConsumer,
  type ProjectManifest,
  type ScalarLink,
  type SeriesLink,
} from "./project.js";

/**
 * End-to-end reactive sync between Forma Sheets, `project.forma.json` links,
 * and Forma Slides.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface ChangedLinkInfo {
  key: string;
  kind: "scalar" | "series";
  oldHash: string;
  newHash: string;
  previousValue?: string;
  currentValue: string;
}

export interface SyncReport {
  ok: boolean;
  verifiedBy: "forma-sheets-cli" | "static-fallback";
  changedLinks: ChangedLinkInfo[];
  updatedSlides: string[];
  staleLockedConsumers: StaleLockedConsumer[];
  formulaCount: number;
  errors: string[];
  durationMs: number;
}

export interface ProjectSyncReport extends SyncReport {
  manifestPath: string;
  xlsxPaths: string[];
  pptxPaths: string[];
  protectedByteDiffs: number;
  xmlErrors: string[];
}

export function formatScalarLinkValue(raw: CellValue, formatType?: FormatType): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw !== "number") return String(raw);
  if (!Number.isFinite(raw)) return String(raw);

  if (formatType === "currency_m") {
    const scaled = Math.abs(raw) >= 100_000 ? raw / 1_000_000 : raw;
    return formatCellForWidth(scaled, "currency_m");
  }
  if (formatType === "currency_k") {
    const scaled = Math.abs(raw) >= 100_000 ? raw / 1_000 : raw;
    return formatCellForWidth(scaled, "currency_k");
  }
  return formatCellForWidth(raw, formatType ?? "decimal");
}

function resolveWorksheetCellMap(
  workbook: WorkbookSpec,
  oracleCells?: Record<string, CellValue>,
): {
  evaluatedCells: Record<string, CellValue>;
  rawFormulas: Map<string, string>;
  formulaCount: number;
  errors: string[];
} {
  const { grid, formulaCount } = buildWorkbookCellGrid(workbook);
  const evalOut = evaluateGrid(grid);
  const evaluatedCells: Record<string, CellValue> = {
    ...evalOut.cells,
    ...(oracleCells ?? {}),
  };

  const rawFormulas = new Map<string, string>();
  for (const [key, val] of grid.cells.entries()) {
    if (isFormulaString(val)) {
      rawFormulas.set(key, val);
    }
  }

  const errors = evalOut.errors.map((e) => `Formula error ${e.error} at ${e.ref}`);
  return { evaluatedCells, rawFormulas, formulaCount, errors };
}

export function extractScalarLinkFromWorkbook(
  workbook: WorkbookSpec,
  ref: { sheet: string; cell: string; formatType?: FormatType; artifactId?: string },
  options?: {
    evaluatedCells?: Record<string, CellValue>;
    rawFormulas?: Map<string, string>;
    verifiedBy?: string;
    consumers?: LinkConsumer[];
  },
): ScalarLink {
  const cleanCell = normalizeRangeRef(ref.cell).split(":")[0];
  const qualified = `${ref.sheet}!${cleanCell}`;

  let evaluatedCells = options?.evaluatedCells;
  let rawFormulas = options?.rawFormulas;
  if (!evaluatedCells || !rawFormulas) {
    const resolved = resolveWorksheetCellMap(workbook);
    evaluatedCells = resolved.evaluatedCells;
    rawFormulas = resolved.rawFormulas;
    if (resolved.errors.length > 0) {
      throw new Error(`Cannot publish scalar link from ${qualified}: ${resolved.errors[0]}`);
    }
  }

  if (!(qualified in evaluatedCells)) {
    throw new Error(`Cell ${qualified} not found in workbook`);
  }

  const rawVal = evaluatedCells[qualified];
  const raw =
    typeof rawVal === "number" || typeof rawVal === "string" || typeof rawVal === "boolean"
      ? rawVal
      : undefined;
  const formatted = formatScalarLinkValue(rawVal, ref.formatType);
  const formula = rawFormulas.get(qualified);

  const draft: ScalarLink = {
    kind: "scalar",
    source: {
      artifactId: ref.artifactId ?? "model",
      sheet: ref.sheet,
      ref: cleanCell,
    },
    ...(formula ? { formula } : {}),
    ...(raw !== undefined ? { raw } : {}),
    formatted,
    ...(ref.formatType ? { formatType: ref.formatType } : {}),
    hash: "sha256:pending",
    verifiedBy: options?.verifiedBy ?? "static-fallback",
    consumers: options?.consumers ?? [],
  };
  draft.hash = hashLinkEntry(draft);
  return draft;
}

export function extractSeriesLinkFromWorkbook(
  workbook: WorkbookSpec,
  ref: { sheet: string; range: string; artifactId?: string; numberFormat?: string },
  options?: {
    evaluatedCells?: Record<string, CellValue>;
    verifiedBy?: string;
    consumers?: LinkConsumer[];
  },
): SeriesLink {
  const normRange = normalizeRangeRef(ref.range);
  const [startStr, endStr] = normRange.split(":");
  const start = parseCellRef(startStr);
  const end = parseCellRef(endStr ?? startStr);
  if (!start || !end) {
    throw new Error(`Invalid range "${ref.range}" for series link`);
  }

  let evaluatedCells = options?.evaluatedCells;
  if (!evaluatedCells) {
    const resolved = resolveWorksheetCellMap(workbook);
    evaluatedCells = resolved.evaluatedCells;
    if (resolved.errors.length > 0) {
      throw new Error(`Cannot publish series link from ${ref.sheet}!${normRange}: ${resolved.errors[0]}`);
    }
  }

  const readVal = (r: number, c: number): CellValue =>
    evaluatedCells![`${ref.sheet}!${colIndexToLetter(c)}${r}`] ?? null;

  const numRows = end.row - start.row + 1;
  const numCols = end.col - start.col + 1;
  if (numRows < 2 || numCols < 2) {
    throw new Error(`Series range ${ref.sheet}!${normRange} must have at least 2 rows and 2 columns`);
  }

  // Detect column-oriented table (e.g. col 1 = categories, row 1 = headers, cols 2..N = series)
  // vs row-oriented model range (row 1 cols 2..M = categories, rows 2..N = series).
  const sheetSpec = workbook.sheets.find((s) => isNativeSheet(s) && s.name === ref.sheet);
  const { layouts } = buildWorkbookCellGrid(workbook);
  const sheetLayout = layouts[ref.sheet];
  const matchesTableColumns =
    sheetSpec &&
    isNativeSheet(sheetSpec) &&
    sheetLayout?.blocks.some(
      (b) =>
        b.kind === "table" &&
        start.row >= b.headerRow &&
        end.row <= (b.summaryRow ?? b.lastDataRow) &&
        start.col === b.rect.c1,
    );

  let categories: string[] = [];
  let series: Array<{ name: string; values: number[] }> = [];

  if (matchesTableColumns) {
    // Column-oriented table: row `start.row` = headers, col `start.col` = categories
    for (let r = start.row + 1; r <= end.row; r += 1) {
      const cat = String(readVal(r, start.col) ?? "");
      if (cat) categories.push(cat);
    }
    const maxSeriesCols = Math.min(end.col, start.col + 4);
    for (let c = start.col + 1; c <= maxSeriesCols; c += 1) {
      const name = String(readVal(start.row, c) ?? `Series ${c - start.col}`);
      const values: number[] = [];
      for (let r = start.row + 1; r <= start.row + categories.length; r += 1) {
        const v = readVal(r, c);
        values.push(typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e10) / 1e10 : 0);
      }
      if (values.some((v) => typeof v === "number")) {
        series.push({ name, values });
      }
    }
  } else {
    // Check if row 1 cols 2..M look like period labels & col 1 rows 2..N are series names
    for (let c = start.col + 1; c <= end.col; c += 1) {
      categories.push(String(readVal(start.row, c) ?? `P${c - start.col}`));
    }
    const maxSeriesRows = Math.min(end.row, start.row + 4);
    for (let r = start.row + 1; r <= maxSeriesRows; r += 1) {
      const name = String(readVal(r, start.col) ?? `Series ${r - start.row}`);
      const values: number[] = [];
      for (let c = start.col + 1; c <= end.col; c += 1) {
        const v = readVal(r, c);
        values.push(typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e10) / 1e10 : 0);
      }
      series.push({ name, values });
    }
  }

  if (categories.length < 2 || series.length === 0) {
    throw new Error(`Series range ${ref.sheet}!${normRange} did not yield >= 2 categories and >= 1 series`);
  }

  const draft: SeriesLink = {
    kind: "series",
    source: {
      artifactId: ref.artifactId ?? "model",
      sheet: ref.sheet,
      range: normRange,
    },
    categories,
    series,
    ...(ref.numberFormat ? { numberFormat: ref.numberFormat } : {}),
    hash: "sha256:pending",
    verifiedBy: options?.verifiedBy ?? "static-fallback",
    consumers: options?.consumers ?? [],
  };
  draft.hash = hashLinkEntry(draft);
  return draft;
}

function describeLinkSummaryValue(entry: ScalarLink | SeriesLink): string {
  if (entry.kind === "scalar") {
    return entry.formatted ?? (entry.raw !== undefined ? String(entry.raw) : "");
  }
  return `${entry.categories.join(",")} -> ${entry.series
    .map((s) => `${s.name}:[${s.values.join(",")}]`)
    .join(" | ")}`;
}

/**
 * Synchronous in-memory sync used inside QuickJS (`forma.links.sync()`).
 * Recalculates workbook formulas, refreshes every published link's value + hash,
 * and propagates updated values to unlocked Slides (leaving `lockedByHuman` and
 * `passthrough` slides untouched with stale alerts).
 */
export function syncInMemory(options: {
  manifest: ProjectManifest;
  workbook: WorkbookSpec;
  deck: DeckDocument;
  slideArtifactId?: string;
  fontsDir?: string;
}): {
  report: SyncReport;
  compileDeck: DeckDocument;
  linkReport: LinkResolutionReport;
} {
  const t0 = performance.now();
  const { manifest, workbook, deck } = options;

  const compiled = compileWorkbook(workbook, { fontsDir: options.fontsDir });
  if (!compiled.ok) {
    return {
      report: {
        ok: false,
        verifiedBy: "static-fallback",
        changedLinks: [],
        updatedSlides: [],
        staleLockedConsumers: [],
        formulaCount: compiled.formulaCount,
        errors: compiled.audit.errors.map((e) => `${e.sheet}${e.ref ? `!${e.ref}` : ""}: ${e.message}`),
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      },
      compileDeck: deck,
      linkReport: { resolved: [], unresolved: [], staleLockedConsumers: [], mutatedSlideIds: [] },
    };
  }

  const deckRefs = collectDeckLinkRefs(deck);
  const slideArtifactId = options.slideArtifactId ?? manifest.artifacts.slides[0]?.id ?? "deck";

  const changedLinks: ChangedLinkInfo[] = [];
  for (const [key, prev] of Object.entries(manifest.links)) {
    const oldHash = prev.hash;
    const prevVal = describeLinkSummaryValue(prev);

    const refConsumers: LinkConsumer[] = deckRefs
      .filter((r) => r.key === key)
      .map((r) => {
        const slide = deck.slides.find((s) => s.id === r.slideId);
        return {
          artifactId: slideArtifactId,
          slideId: r.slideId,
          slot: r.slot || "chart",
          ...(slide?.lockedByHuman ? { locked: true } : {}),
        };
      });

    // Keep any pre-existing consumers (e.g. post-resolution locked slides) and merge new ones
    const mergedConsumers = [...prev.consumers];
    for (const rc of refConsumers) {
      if (
        !mergedConsumers.some(
          (c) => c.artifactId === rc.artifactId && c.slideId === rc.slideId && c.slot === rc.slot,
        )
      ) {
        mergedConsumers.push(rc);
      } else {
        const idx = mergedConsumers.findIndex(
          (c) => c.artifactId === rc.artifactId && c.slideId === rc.slideId && c.slot === rc.slot,
        );
        if (idx !== -1 && rc.locked !== undefined) {
          mergedConsumers[idx] = { ...mergedConsumers[idx], locked: rc.locked };
        }
      }
    }

    const updated =
      prev.kind === "scalar"
        ? extractScalarLinkFromWorkbook(
            workbook,
            {
              sheet: prev.source.sheet,
              cell: prev.source.ref ?? "A1",
              formatType: prev.formatType,
              artifactId: prev.source.artifactId,
            },
            {
              evaluatedCells: compiled.evaluatedCells,
              verifiedBy: "static-fallback",
              consumers: mergedConsumers,
            },
          )
        : extractSeriesLinkFromWorkbook(
            workbook,
            {
              sheet: prev.source.sheet,
              range: prev.source.range ?? "A1:B2",
              artifactId: prev.source.artifactId,
              numberFormat: prev.numberFormat,
            },
            {
              evaluatedCells: compiled.evaluatedCells,
              verifiedBy: "static-fallback",
              consumers: mergedConsumers,
            },
          );

    manifest.links[key] = updated;
    if (updated.hash !== oldHash) {
      changedLinks.push({
        key,
        kind: updated.kind,
        oldHash,
        newHash: updated.hash,
        previousValue: prevVal,
        currentValue: describeLinkSummaryValue(updated),
      });
    }
  }

  const linkRes = applyLinksToDeck(deck, manifest.links);
  const compileDeck = linkRes.deck;
  if (linkRes.report.unresolved.length > 0) {
    return {
      report: {
        ok: false,
        verifiedBy: "static-fallback",
        changedLinks,
        updatedSlides: [],
        staleLockedConsumers: linkRes.report.staleLockedConsumers,
        formulaCount: compiled.formulaCount,
        errors: linkRes.report.unresolved.map(
          (u) => `Unresolved link "${u.key}" at ${u.slideId}.${u.slot}: ${u.reason}`,
        ),
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      },
      compileDeck,
      linkReport: linkRes.report,
    };
  }

  autoHealDeck(compileDeck, { fontsDir: options.fontsDir });

  return {
    report: {
      ok: true,
      verifiedBy: "static-fallback",
      changedLinks,
      updatedSlides: linkRes.report.mutatedSlideIds,
      staleLockedConsumers: linkRes.report.staleLockedConsumers,
      formulaCount: compiled.formulaCount,
      errors: [],
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
    },
    compileDeck,
    linkReport: linkRes.report,
  };
}

/**
 * Full on-disk reactive sync for `forma sync [project.forma.json]`:
 *   1. Compiles + recalculates all Sheets artifacts (`forma-sheets-cli.exe` or MIT fallback).
 *   2. Aborts atomically on any Excel formula error.
 *   3. Re-extracts + hashes all published links into `project.forma.json`.
 *   4. Resolves unlocked Slides, runs `opentype.js` Auto-Heal, exports `.pptx`,
 *      and verifies strict 0-byte-diff on `lockedByHuman` / `passthrough` slides.
 */
export function freezeLockedSlideBindings(
  deck: DeckDocument,
  manifest: ProjectManifest,
): DeckDocument {
  const cloned = structuredClone(deck);
  for (const slide of cloned.slides) {
    if (slide.mode !== "native" || !slide.lockedByHuman) continue;
    const singleDeck: DeckDocument = {
      ...cloned,
      slides: [{ ...slide, lockedByHuman: false }],
    };
    const { deck: resolvedSingle } = applyLinksToDeck(singleDeck, manifest.links);
    const resolvedSlide = resolvedSingle.slides[0];
    if (resolvedSlide && resolvedSlide.mode === "native") {
      slide.slots = resolvedSlide.slots;
    }
  }
  return cloned;
}

export const syncProject = syncProjectOnDisk;

export async function syncProjectOnDisk(
  targetPath: string,
  options?: {
    fontsDir?: string;
    cliRunner?: CliRunner;
    forceFallback?: boolean;
  },
): Promise<ProjectSyncReport> {
  const t0 = performance.now();
  const abs = path.resolve(targetPath);
  const manifestPath = abs.endsWith(".json")
    ? abs
    : findProjectManifestPath(abs);

  if (!manifestPath || !fs.existsSync(manifestPath)) {
    throw new Error(`No project.forma.json found from "${targetPath}"`);
  }

  const projectDir = path.dirname(manifestPath);
  const manifest = parseProjectManifest(fs.readFileSync(manifestPath, "utf-8"));

  const sheetEvaluatedByArtifact = new Map<string, Record<string, CellValue>>();
  const sheetWorkbooks = new Map<string, WorkbookSpec>();
  const sheetExports: Array<{
    artifactId: string;
    xlsxPath: string;
    buffer: Uint8Array;
    spec: WorkbookSpec;
    prevBytes?: Uint8Array;
  }> = [];

  let verifiedBy: "forma-sheets-cli" | "static-fallback" = "static-fallback";
  let totalFormulas = 0;
  let mergedLayoutMap: Record<string, unknown> = {};

  const adapter = createSheetEngineAdapter({
    runner: options?.cliRunner,
    forceFallback: options?.forceFallback,
  });

  let primaryDeckFontFamily: string | undefined;
  const firstSlideArt = manifest.artifacts.slides[0];
  if (firstSlideArt) {
    const deckPath = path.resolve(projectDir, firstSlideArt.path);
    if (fs.existsSync(deckPath)) {
      try {
        const deckJson = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
        primaryDeckFontFamily = deckJson.theme.fontFamily;
      } catch {
        // Ignore invalid deck JSON here; slide phase below reports it accurately
      }
    }
  }

  // 1. Compile & verify all Sheets artifacts BEFORE writing any outputs
  for (const sheetArt of manifest.artifacts.sheets) {
    const bookPath = path.resolve(projectDir, sheetArt.path);
    if (!fs.existsSync(bookPath)) {
      throw new Error(`Sheet artifact "${sheetArt.id}" not found at ${bookPath}`);
    }
    const workbook = WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(bookPath, "utf-8")));
    const compiled = compileWorkbook(workbook, { fontsDir: options?.fontsDir });
    if (!compiled.ok) {
      return {
        ok: false,
        manifestPath,
        verifiedBy,
        changedLinks: [],
        updatedSlides: [],
        staleLockedConsumers: [],
        formulaCount: compiled.formulaCount,
        errors: compiled.audit.errors.map(
          (e) => `${sheetArt.id}:${e.sheet}${e.ref ? `!${e.ref}` : ""}: ${e.message}`,
        ),
        xlsxPaths: [],
        pptxPaths: [],
        protectedByteDiffs: 0,
        xmlErrors: [],
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    }

    const xlsxRel = sheetArt.exportPath ?? `${path.basename(sheetArt.path, ".forma.json")}.xlsx`;
    const xlsxPath = path.resolve(projectDir, xlsxRel);
    const prevBytes = fs.existsSync(xlsxPath)
      ? new Uint8Array(fs.readFileSync(xlsxPath))
      : undefined;

    const batchRes = await adapter.runBatch(compiled.commands, xlsxPath, {
      comboId: workbook.combo,
      fontFamily: workbook.fontFamily ?? primaryDeckFontFamily,
    });
    if (!batchRes.ok) {
      return {
        ok: false,
        manifestPath,
        verifiedBy: batchRes.verifiedBy,
        changedLinks: [],
        updatedSlides: [],
        staleLockedConsumers: [],
        formulaCount: compiled.formulaCount,
        errors: batchRes.errors,
        xlsxPaths: [],
        pptxPaths: [],
        protectedByteDiffs: 0,
        xmlErrors: [],
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    }

    verifiedBy = batchRes.verifiedBy;
    totalFormulas += compiled.formulaCount;
    mergedLayoutMap = { ...mergedLayoutMap, ...compiled.layoutMap };
    const mergedCells: Record<string, CellValue> = {
      ...compiled.evaluatedCells,
      ...batchRes.cells,
    };

    const finalBuf =
      prevBytes && workbook.sheets.some((s) => !isNativeSheet(s) || s.lockedByHuman || s.lockedRanges.length > 0)
        ? spliceWorkbookIntoXlsx(prevBytes, batchRes.buffer, workbook)
        : batchRes.buffer;

    sheetEvaluatedByArtifact.set(sheetArt.id, mergedCells);
    sheetWorkbooks.set(sheetArt.id, workbook);
    sheetExports.push({
      artifactId: sheetArt.id,
      xlsxPath,
      buffer: finalBuf,
      spec: workbook,
      prevBytes,
    });
  }

  // Persist verified .xlsx files
  const xlsxPaths: string[] = [];
  for (const exp of sheetExports) {
    fs.mkdirSync(path.dirname(exp.xlsxPath), { recursive: true });
    fs.writeFileSync(exp.xlsxPath, exp.buffer);
    xlsxPaths.push(exp.xlsxPath);
  }

  // 2. Re-extract & hash links in project.forma.json
  const changedLinks: ChangedLinkInfo[] = [];
  for (const [key, prev] of Object.entries(manifest.links)) {
    const oldHash = prev.hash;
    const prevVal = describeLinkSummaryValue(prev);
    const workbook = sheetWorkbooks.get(prev.source.artifactId);
    const evalCells = sheetEvaluatedByArtifact.get(prev.source.artifactId);
    if (!workbook || !evalCells) continue;

    const updated =
      prev.kind === "scalar"
        ? extractScalarLinkFromWorkbook(
            workbook,
            {
              sheet: prev.source.sheet,
              cell: prev.source.ref ?? "A1",
              formatType: prev.formatType,
              artifactId: prev.source.artifactId,
            },
            {
              evaluatedCells: evalCells,
              verifiedBy,
              consumers: prev.consumers,
            },
          )
        : extractSeriesLinkFromWorkbook(
            workbook,
            {
              sheet: prev.source.sheet,
              range: prev.source.range ?? "A1:B2",
              artifactId: prev.source.artifactId,
              numberFormat: prev.numberFormat,
            },
            {
              evaluatedCells: evalCells,
              verifiedBy,
              consumers: prev.consumers,
            },
          );

    manifest.links[key] = updated;
    if (updated.hash !== oldHash) {
      changedLinks.push({
        key,
        kind: updated.kind,
        oldHash,
        newHash: updated.hash,
        previousValue: prevVal,
        currentValue: describeLinkSummaryValue(updated),
      });
    }
  }

  if (Object.keys(mergedLayoutMap).length > 0) {
    manifest.lastLayoutMap = mergedLayoutMap;
  }
  saveProjectManifest(projectDir, manifest);

  // 3. Propagate links to all Slides artifacts
  const pptxPaths: string[] = [];
  const updatedSlidesSet = new Set<string>();
  const staleLockedConsumers: StaleLockedConsumer[] = [];
  const xmlErrors: string[] = [];
  let protectedByteDiffs = 0;

  for (const slideArt of manifest.artifacts.slides) {
    const deckPath = path.resolve(projectDir, slideArt.path);
    if (!fs.existsSync(deckPath)) {
      throw new Error(`Slides artifact "${slideArt.id}" not found at ${deckPath}`);
    }
    const deck = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
    const linkRes = applyLinksToDeck(deck, manifest.links);
    if (linkRes.report.unresolved.length > 0) {
      return {
        ok: false,
        manifestPath,
        verifiedBy,
        changedLinks,
        updatedSlides: [...updatedSlidesSet],
        staleLockedConsumers: linkRes.report.staleLockedConsumers,
        formulaCount: totalFormulas,
        errors: linkRes.report.unresolved.map(
          (u) => `${slideArt.id}:${u.slideId}.${u.slot} -> ${u.key} (${u.reason})`,
        ),
        xlsxPaths,
        pptxPaths,
        protectedByteDiffs,
        xmlErrors,
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    }

    for (const id of linkRes.report.mutatedSlideIds) updatedSlidesSet.add(id);
    staleLockedConsumers.push(...linkRes.report.staleLockedConsumers);

    const compileDeck = linkRes.deck;
    autoHealDeck(compileDeck, { fontsDir: options?.fontsDir });

    const pptxRel = slideArt.exportPath ?? `${path.basename(slideArt.path, ".forma.json")}.pptx`;
    const pptxPath = path.resolve(projectDir, pptxRel);
    const prevPptx = fs.existsSync(pptxPath)
      ? new Uint8Array(fs.readFileSync(pptxPath))
      : undefined;

    const pptxAdapter = new PureTsPptxAdapter();
    const exported = await pptxAdapter.exportPptx(compileDeck, {
      projectDir: path.dirname(deckPath),
    });

    if (prevPptx) {
      const diff = diffPptxBuffers(prevPptx, exported.buffer, compileDeck);
      protectedByteDiffs += diff.protectedViolations.length;
      xmlErrors.push(...diff.xmlErrors);
    }

    fs.mkdirSync(path.dirname(pptxPath), { recursive: true });
    fs.writeFileSync(pptxPath, exported.buffer);
    pptxPaths.push(pptxPath);
  }

  void expandCellRange;
  return {
    ok: xmlErrors.length === 0 && protectedByteDiffs === 0,
    manifestPath,
    verifiedBy,
    changedLinks,
    updatedSlides: [...updatedSlidesSet],
    staleLockedConsumers,
    formulaCount: totalFormulas,
    errors: [],
    xlsxPaths,
    pptxPaths,
    protectedByteDiffs,
    xmlErrors,
    durationMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}
