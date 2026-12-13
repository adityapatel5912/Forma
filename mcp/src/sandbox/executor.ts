import { stripTypeScriptTypes } from "node:module";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten";
import { getWarmQuickJS } from "../daemon/index.js";
import { lintDeck, type ContrastAdjustment, type LintError, type LintResult, type LintWarning } from "../core/slides/linter.js";
import { autoHealDeck } from "../core/slides/normalizer/index.js";
import { DeckDocumentSchema, type DeckDocument } from "../core/slides/schema.js";
import { createHostSdk, type FormaSdk } from "../core/slides/sdk.js";
import { getFontSubstitutions, resetFontSubstitutions, type FontSubstitution } from "../core/shared/fonts.js";
import { resolveSheetsCliEngineBinary } from "../core/shared/engine.js";
import {
  applyLinksToDeck,
  detectStaleLockedConsumers,
  extractScalarLinkFromCells,
  extractSeriesLinkFromCells,
  syncRegistryConsumersFromDeck,
  type LinkRegistry,
  type LinkResolutionReport,
  type StaleLockedConsumer,
} from "../core/shared/links.js";
import { freezeLockedSlideBindings } from "../core/shared/sync.js";
import {
  createProjectManifest,
  type FormatType,
  type ProjectManifest,
} from "../core/shared/project.js";
import { colIndexToLetter, parseCellRef } from "../core/sheets/a1.js";
import { compileWorkbook, type CompiledWorkbook } from "../core/sheets/compiler.js";
import { lintWorkbook, type SheetLintResult } from "../core/sheets/linter.js";
import {
  buildWorkbookLayoutMap,
  lowerFormulaSemanticRefs,
  type WorkbookLayoutMap,
} from "../core/sheets/semantic-refs.js";
import {
  createDefaultWorkbook,
  isNativeSheet,
  WorkbookSpecSchema,
  type WorkbookSpec,
} from "../core/sheets/schema.js";
import { createSheetsHostSdk, type FormaSheetsSdk } from "../core/sheets/sdk.js";

const MEMORY_LIMIT_BYTES = 32 * 1024 * 1024; // 32 MB
const EXECUTION_TIMEOUT_MS = 2000;

/** One authoritative audit object returned by `execute`. */
export interface ExecuteAudit {
  verifiedBy: "forma-sheets-cli" | "static-fallback";
  oracleAvailable: boolean;
  sheets: {
    ok: boolean;
    formulaCount: number;
    formulaErrors: number;
    chartCount: number;
    /** Real native chart objects written by the engine (0 means degraded). */
    nativeCharts: number;
    chartDataValid: boolean;
    workbookFontFamily: string;
    lockedRangesEnforced: string[];
    errors: string[];
    warnings: string[];
  };
  slides: {
    ok: boolean;
    slideCount: number;
    autoHeals: number;
    autoFitDowngrades: LintWarning[];
    chartPartName?: string;
    connectorClearanceEMU: number[];
    lockedSlidesPreserved: string[];
    errors: string[];
    warnings: string[];
    contrastAdjustments: ContrastAdjustment[];
    fontSubstitutions: FontSubstitution[];
  };
  links: {
    resolved: number;
    unresolved: number;
    staleLockedConsumers: number;
  };
  errors: string[];
  warnings: string[];
}

export interface ExecuteOutputs {
  workbook?: string;
  deck?: string;
}

export interface ExecuteResult {
  ok: boolean;
  /** The blueprint to persist: link placeholders are preserved, not baked in. */
  deck: DeckDocument;
  /** The deck actually linted/exported, with every link resolved. */
  compileDeck: DeckDocument;
  linkReport?: LinkResolutionReport;
  workbook?: WorkbookSpec;
  workbookTouched?: boolean;
  manifest?: ProjectManifest;
  manifestTouched?: boolean;
  syncReport?: {
    ok: boolean;
    changedLinks: string[];
    unchangedLinks: string[];
    mutatedSlideIds: string[];
    staleLockedConsumers: StaleLockedConsumer[];
    sheetFormulaCount: number;
  };
  sheetLint?: SheetLintResult;
  sheetAudit?: SheetLintResult;
  compiledSheets?: CompiledWorkbook;
  /** Pass 1 semantic layout map — the agent never has to guess an A1 coordinate. */
  layoutMap?: WorkbookLayoutMap;
  /** Declarative export targets set through `forma.project.setOutputs()`. */
  outputs?: ExecuteOutputs;
  audit?: ExecuteAudit;
  logs: string[];
  returnValue?: unknown;
  lintErrors: LintError[];
  lintWarnings: LintWarning[];
  error?: string;
  durationMs: number;
}

function toQuickJsValue(
  vm: QuickJSContext,
  jsonParseFn: QuickJSHandle,
  val: unknown,
): QuickJSHandle {
  if (val === undefined) return vm.undefined;
  if (val === null) return vm.null;
  if (typeof val === "boolean") return val ? vm.true : vm.false;
  if (typeof val === "number") return vm.newNumber(val);
  if (typeof val === "string") return vm.newString(val);

  const jsonStr = JSON.stringify(val);
  if (jsonStr === undefined) return vm.undefined;
  const strHandle = vm.newString(jsonStr);
  const res = vm.callFunction(jsonParseFn, vm.undefined, strHandle);
  strHandle.dispose();
  if (res.error) {
    res.error.dispose();
    return vm.undefined;
  }
  return res.value;
}

export interface HostLinksBridge {
  list(): Array<Record<string, unknown>>;
  publishScalar(
    key: string,
    ref: { sheet: string; cell: string; formatType?: FormatType; artifactId?: string },
  ): void;
  publishSeries(
    key: string,
    ref: { sheet: string; range: string; artifactId?: string; numberFormat?: string },
  ): void;
  sync(): {
    ok: boolean;
    changedLinks: string[];
    unchangedLinks: string[];
    mutatedSlideIds: string[];
    staleLockedConsumers: StaleLockedConsumer[];
    sheetFormulaCount: number;
  };
}

export interface HostProjectBridge {
  get(): unknown;
  setOutputs(outputs: ExecuteOutputs): ExecuteOutputs;
  getOutputs(): ExecuteOutputs;
}

/** Host-side `@...` lowering for the sheets surface. */
export interface HostRefResolver {
  cell(sheet: string, ref: string): string;
  range(sheet: string, ref: string): string;
  patchKeys(sheet: string, updates: Record<string, unknown>): Record<string, unknown>;
}

function bindHostBridge(
  vm: QuickJSContext,
  sdk: FormaSdk,
  sheetsSdk: FormaSheetsSdk,
  linksBridge: HostLinksBridge,
  projectBridge: HostProjectBridge,
  refResolver: HostRefResolver,
  logs: string[],
  onAfterLockSlide?: (id: string) => void,
): QuickJSHandle {
  const jsonGlobal = vm.getProp(vm.global, "JSON");
  const jsonParseFn = vm.getProp(jsonGlobal, "parse");
  jsonGlobal.dispose();

  const formaObj = vm.newObject();

  const wrapSync = <Args extends unknown[]>(
    name: string,
    fn: (...args: Args) => unknown,
  ): void => {
    const handle = vm.newFunction(name, (...qjsArgs) => {
      const nativeArgs = qjsArgs.map((h) => vm.dump(h)) as Args;
      const res = fn(...nativeArgs);
      return toQuickJsValue(vm, jsonParseFn, res);
    });
    vm.setProp(formaObj, name, handle);
    handle.dispose();
  };

  wrapSync("createDeck", (spec: Parameters<FormaSdk["createDeck"]>[0]) => sdk.createDeck(spec));
  wrapSync("applyCombo", (comboId: string) => sdk.applyCombo(comboId));
  wrapSync("getOutline", () => sdk.getOutline());
  wrapSync("getTheme", () => sdk.getTheme());
  wrapSync("setTheme", (patch: Parameters<FormaSdk["setTheme"]>[0]) => sdk.setTheme(patch));
  wrapSync("setThemePreset", (preset: Parameters<FormaSdk["setThemePreset"]>[0]) =>
    sdk.setThemePreset(preset),
  );
  wrapSync("addSlide", (input: Parameters<FormaSdk["addSlide"]>[0]) => sdk.addSlide(input));
  wrapSync("updateSlide", (id: string, patch: Parameters<FormaSdk["updateSlide"]>[1]) =>
    sdk.updateSlide(id, patch),
  );
  wrapSync("patchSlide", (id: string, patch: Parameters<FormaSdk["patchSlide"]>[1]) =>
    sdk.patchSlide(id, patch),
  );
  wrapSync("morphFrom", (srcId: string, overrides: Parameters<FormaSdk["morphFrom"]>[1]) =>
    sdk.morphFrom(srcId, overrides),
  );
  wrapSync(
    "remasterSlide",
    (
      id: string,
      arch: Parameters<FormaSdk["remasterSlide"]>[1],
      slots: Parameters<FormaSdk["remasterSlide"]>[2],
      motion?: Parameters<FormaSdk["remasterSlide"]>[3],
    ) => sdk.remasterSlide(id, arch, slots, motion),
  );
  wrapSync("reorderSlides", (ids: string[]) => sdk.reorderSlides(ids));
  wrapSync("deleteSlide", (id: string) => sdk.deleteSlide(id));
  wrapSync("lockSlide", (id: string, locked?: boolean) => {
    sdk.lockSlide(id, locked);
    if (locked !== false) onAfterLockSlide?.(id);
  });
  wrapSync("icon", (name: string) => sdk.icon(name));
  wrapSync("getSourceMaterial", (docName?: string) => sdk.getSourceMaterial(docName));
  wrapSync("lint", () => sdk.lint());
  wrapSync("lintSlide", (input: Parameters<FormaSdk["lintSlide"]>[0]) => sdk.lintSlide(input));
  wrapSync("describeArchetype", (name?: Parameters<FormaSdk["describeArchetype"]>[0]) =>
    sdk.describeArchetype(name),
  );
  wrapSync("listTargets", (arch: Parameters<FormaSdk["listTargets"]>[0]) => sdk.listTargets(arch));
  wrapSync("describeSlide", (id: string) => sdk.describeSlide(id));

  vm.setProp(vm.global, "forma", formaObj);
  formaObj.dispose();

  // Progressive disclosure: the default slides contract stays tiny, so the
  // cross-app surfaces are attached as sub-namespaces and documented by
  // `describe("links")` / `describe("project")`.
  const linksObj = vm.newObject();
  const wrapLinkSync = <Args extends unknown[]>(
    name: string,
    fn: (...args: Args) => unknown,
  ): void => {
    const handle = vm.newFunction(name, (...qjsArgs) => {
      const nativeArgs = qjsArgs.map((h) => vm.dump(h)) as Args;
      const res = fn(...nativeArgs);
      return toQuickJsValue(vm, jsonParseFn, res);
    });
    vm.setProp(linksObj, name, handle);
    handle.dispose();
  };
  wrapLinkSync("list", () => linksBridge.list());
  wrapLinkSync(
    "publishScalar",
    (
      key: string,
      ref: { sheet: string; cell: string; formatType?: FormatType; artifactId?: string },
    ) => linksBridge.publishScalar(key, ref),
  );
  wrapLinkSync(
    "publishSeries",
    (
      key: string,
      ref: { sheet: string; range: string; artifactId?: string; numberFormat?: string },
    ) => linksBridge.publishSeries(key, ref),
  );
  wrapLinkSync("sync", () => linksBridge.sync());
  const formaLinks = vm.getProp(vm.global, "forma");
  vm.setProp(formaLinks, "links", linksObj);
  linksObj.dispose();
  formaLinks.dispose();

  const projectObj = vm.newObject();
  const wrapProjectSync = <Args extends unknown[]>(
    name: string,
    fn: (...args: Args) => unknown,
  ): void => {
    const handle = vm.newFunction(name, (...qjsArgs) => {
      const nativeArgs = qjsArgs.map((h) => vm.dump(h)) as Args;
      const res = fn(...nativeArgs);
      return toQuickJsValue(vm, jsonParseFn, res);
    });
    vm.setProp(projectObj, name, handle);
    handle.dispose();
  };
  wrapProjectSync("get", () => projectBridge.get());
  wrapProjectSync("setOutputs", (outputs: ExecuteOutputs) => projectBridge.setOutputs(outputs));
  wrapProjectSync("getOutputs", () => projectBridge.getOutputs());
  const formaProject = vm.getProp(vm.global, "forma");
  vm.setProp(formaProject, "project", projectObj);
  projectObj.dispose();
  formaProject.dispose();

  const sheetsObj = vm.newObject();
  const wrapSheetSync = <Args extends unknown[]>(
    name: string,
    fn: (...args: Args) => unknown,
  ): void => {
    const handle = vm.newFunction(name, (...qjsArgs) => {
      const nativeArgs = qjsArgs.map((h) => vm.dump(h)) as Args;
      const res = fn(...nativeArgs);
      return toQuickJsValue(vm, jsonParseFn, res);
    });
    vm.setProp(sheetsObj, name, handle);
    handle.dispose();
  };

  wrapSheetSync("createWorkbook", (spec: Parameters<FormaSheetsSdk["createWorkbook"]>[0]) =>
    sheetsSdk.createWorkbook(spec),
  );
  wrapSheetSync("applyCombo", (comboId: string) => sheetsSdk.applyCombo(comboId));
  wrapSheetSync("getSummary", () => sheetsSdk.getSummary());
  wrapSheetSync(
    "patchCells",
    (sheet: string, updates: Parameters<FormaSheetsSdk["patchCells"]>[1]) =>
      sheetsSdk.patchCells(
        sheet,
        refResolver.patchKeys(sheet, updates) as Parameters<FormaSheetsSdk["patchCells"]>[1],
      ),
  );
  wrapSheetSync("addTable", (sheet: string, table: Parameters<FormaSheetsSdk["addTable"]>[1]) =>
    sheetsSdk.addTable(sheet, table),
  );
  wrapSheetSync("addChart", (sheet: string, chart: Parameters<FormaSheetsSdk["addChart"]>[1]) =>
    sheetsSdk.addChart(sheet, chart),
  );
  wrapSheetSync("lockRange", (sheet: string, range: string, locked?: boolean) =>
    sheetsSdk.lockRange(sheet, refResolver.range(sheet, range), locked),
  );
  wrapSheetSync("audit", () => sheetsSdk.audit());

  const formaSheets = vm.getProp(vm.global, "forma");
  vm.setProp(formaSheets, "sheets", sheetsObj);
  sheetsObj.dispose();
  formaSheets.dispose();

  const consoleObj = vm.newObject();
  const logFn = vm.newFunction("log", (...args) => {
    const parts = args.map((a) => {
      const d = vm.dump(a);
      return typeof d === "string" ? d : JSON.stringify(d);
    });
    logs.push(parts.join(" "));
  });
  vm.setProp(consoleObj, "log", logFn);
  logFn.dispose();
  vm.setProp(vm.global, "console", consoleObj);
  consoleObj.dispose();

  return jsonParseFn;
}

function classifyStripError(code: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/\b(enum|namespace)\b/.test(code) || /UnsupportedSyntax/i.test(msg)) {
    return `Non-erasable TypeScript syntax (enum, namespace, parameter properties, or import/export are disallowed): ${msg}`;
  }
  return `TypeScript/JS syntax error: ${msg}`;
}

function splitQualified(ref: string, defaultSheet: string): { sheet: string; ref: string } {
  const bang = ref.lastIndexOf("!");
  if (bang === -1) return { sheet: defaultSheet, ref };
  return {
    sheet: ref
      .slice(0, bang)
      .replace(/^'/, "")
      .replace(/'$/, ""),
    ref: ref.slice(bang + 1),
  };
}

/**
 * Wraps the script in a function before `module.stripTypeScriptTypes()` so top-level `return`
 * is legal and populates `returnValue`, then runs it inside a 32 MB QuickJS WASM sandbox.
 */
export async function executeFormaScript(
  code: string,
  deck: DeckDocument,
  sources: Record<string, string> = {},
  options?: {
    fontsDir?: string;
    strict?: boolean;
    links?: LinkRegistry;
    manifest?: ProjectManifest;
    workbook?: WorkbookSpec;
    strictCapabilities?: boolean;
  },
): Promise<ExecuteResult> {
  const start = performance.now();
  const originalDeck = structuredClone(deck);
  const workingDeck = structuredClone(deck);
  const originalWorkbook = options?.workbook
    ? structuredClone(options.workbook)
    : createDefaultWorkbook(deck.meta.title || "Forma Workbook");
  const workingWorkbook = structuredClone(originalWorkbook);
  const logs: string[] = [];
  resetFontSubstitutions();

  if (/^\s*(import|export)\b/m.test(code)) {
    return {
      ok: false,
      deck: originalDeck,
      compileDeck: originalDeck,
      logs,
      lintErrors: [],
      lintWarnings: [],
      error: "Top-level import/export statements are not allowed in the Forma sandbox; use global `forma` directly.",
      durationMs: performance.now() - start,
    };
  }
  let strippedJs: string;
  try {
    const wrappedTs = `function __formaMain() {\n${code}\n}`;
    strippedJs = stripTypeScriptTypes(wrappedTs, { mode: "strip" });
  } catch (err) {
    return {
      ok: false,
      deck: originalDeck,
      compileDeck: originalDeck,
      logs,
      lintErrors: [],
      lintWarnings: [],
      error: classifyStripError(code, err),
      durationMs: performance.now() - start,
    };
  }

  const QuickJS = await getWarmQuickJS();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);

  const deadline = Date.now() + EXECUTION_TIMEOUT_MS;
  runtime.setInterruptHandler(() => Date.now() > deadline);

  const vm = runtime.newContext();
  let jsonParseFn: QuickJSHandle | undefined;
  let sheetsMutated = false;
  let manifestTouched = false;
  const workingManifest: ProjectManifest = options?.manifest
    ? structuredClone(options.manifest)
    : createProjectManifest(deck.meta.title || "Forma Project");
  if (!options?.manifest && options?.links) {
    workingManifest.links = structuredClone(options.links);
  }
  let lastSyncReport: ExecuteResult["syncReport"];
  let declaredOutputs: ExecuteOutputs = {};

  const compileAndCollectCells = () => {
    const compiled = compileWorkbook(workingWorkbook, { fontsDir: options?.fontsDir });
    const formulaMap: Record<string, string> = {};
    for (const cmd of compiled.commands) {
      if (cmd.op === "cell.set" && cmd.formula) {
        formulaMap[`${cmd.sheet}!${cmd.cell.toUpperCase()}`] = cmd.formula;
      }
    }
    return { compiled, formulaMap };
  };

  /** Lowers `@...` refs against the live working workbook. */
  const lowerRef = (sheet: string, ref: string): string => {
    if (!ref.includes("@")) return ref;
    return lowerFormulaSemanticRefs(ref, {
      layoutMap: buildWorkbookLayoutMap(workingWorkbook),
      sheet,
    });
  };

  /**
   * A header-only semantic range (e.g. `@T.(a,b)[header:*]`) is expanded down to
   * the table's last data row so `publishSeries` still sees a header + data block.
   */
  const lowerSeriesRange = (sheet: string, range: string): string => {
    const lowered = lowerRef(sheet, range);
    if (!range.includes("@")) return lowered;

    const { sheet: targetSheet, ref } = splitQualified(lowered, sheet);
    const [fromStr, toStr] = ref.split(":");
    const startCell = parseCellRef(fromStr);
    const endCell = parseCellRef(toStr ?? fromStr);
    if (!startCell || !endCell || startCell.row !== endCell.row) return lowered;

    const map = buildWorkbookLayoutMap(workingWorkbook)[targetSheet];
    const block = map?.blocks.find(
      (b) =>
        b.headerRow === startCell.row &&
        startCell.col >= b.rect.c1 &&
        endCell.col <= b.rect.c2 &&
        b.lastDataRow !== undefined,
    );
    if (!block || block.lastDataRow === undefined) return lowered;
    return `${targetSheet}!${fromStr}:${colIndexToLetter(endCell.col)}${block.lastDataRow}`;
  };

  try {
    const sdk = createHostSdk(workingDeck, sources, {
      ...options,
      suppressLinkPlaceholders: true,
      onCleanLint: () => {
        // The pre-resolution lint is deliberately discarded: the authoritative
        // lint runs once, on the link-resolved deck.
      },
    });
    const sheetsSdk = createSheetsHostSdk(workingWorkbook, {
      fontsDir: options?.fontsDir,
      onTouched: () => {
        sheetsMutated = true;
      },
    });
    const defaultSheetArtifactId = workingManifest.artifacts.sheets[0]?.id ?? "model";
    const defaultSlideArtifactId = workingManifest.artifacts.slides[0]?.id ?? "deck";
    const linksBridge: HostLinksBridge = {
      list: () =>
        Object.entries(workingManifest.links).map(([key, entry]) =>
          entry.kind === "scalar"
            ? {
                key,
                kind: entry.kind,
                raw: entry.raw ?? null,
                formatted: entry.formatted ?? null,
                formatType: entry.formatType ?? null,
                hash: entry.hash,
                consumers: entry.consumers.length,
              }
            : {
                key,
                kind: entry.kind,
                categories: entry.categories,
                series: entry.series,
                numberFormat: entry.numberFormat ?? null,
                hash: entry.hash,
                consumers: entry.consumers.length,
              },
        ),
      publishScalar: (key, ref) => {
        const { compiled, formulaMap } = compileAndCollectCells();
        const artifactId = ref.artifactId ?? defaultSheetArtifactId;
        const resolved = splitQualified(lowerRef(ref.sheet, ref.cell), ref.sheet);
        const formula = formulaMap[`${resolved.sheet}!${resolved.ref.toUpperCase()}`];
        workingManifest.links[key] = extractScalarLinkFromCells({
          key,
          artifactId,
          sheet: resolved.sheet,
          cell: resolved.ref,
          formatType: ref.formatType,
          evaluatedCells: compiled.evaluatedCells,
          formula,
          verifiedBy: "static-fallback",
          existingConsumers: workingManifest.links[key]?.consumers,
        });
        manifestTouched = true;
      },
      publishSeries: (key, ref) => {
        const { compiled } = compileAndCollectCells();
        const artifactId = ref.artifactId ?? defaultSheetArtifactId;
        const resolved = splitQualified(lowerSeriesRange(ref.sheet, ref.range), ref.sheet);
        workingManifest.links[key] = extractSeriesLinkFromCells({
          key,
          artifactId,
          sheet: resolved.sheet,
          range: resolved.ref,
          numberFormat: ref.numberFormat,
          evaluatedCells: compiled.evaluatedCells,
          verifiedBy: "static-fallback",
          existingConsumers: workingManifest.links[key]?.consumers,
        });
        manifestTouched = true;
      },
      sync: () => {
        const { compiled, formulaMap } = compileAndCollectCells();
        const changedLinks: string[] = [];
        const unchangedLinks: string[] = [];

        for (const [key, entry] of Object.entries(workingManifest.links)) {
          const prevHash = entry.hash;
          if (entry.kind === "scalar") {
            const cellRef = entry.source.ref ?? "A1";
            const formula = formulaMap[`${entry.source.sheet}!${cellRef.toUpperCase()}`] ?? entry.formula;
            const updated = extractScalarLinkFromCells({
              key,
              artifactId: entry.source.artifactId,
              sheet: entry.source.sheet,
              cell: cellRef,
              formatType: entry.formatType,
              evaluatedCells: compiled.evaluatedCells,
              formula,
              verifiedBy: "static-fallback",
              existingConsumers: entry.consumers,
            });
            workingManifest.links[key] = updated;
            if (updated.hash !== prevHash) changedLinks.push(key);
            else unchangedLinks.push(key);
          } else {
            const updated = extractSeriesLinkFromCells({
              key,
              artifactId: entry.source.artifactId,
              sheet: entry.source.sheet,
              range: entry.source.range ?? "A1:B2",
              numberFormat: entry.numberFormat,
              evaluatedCells: compiled.evaluatedCells,
              verifiedBy: "static-fallback",
              existingConsumers: entry.consumers,
            });
            workingManifest.links[key] = updated;
            if (updated.hash !== prevHash) changedLinks.push(key);
            else unchangedLinks.push(key);
          }
        }

        syncRegistryConsumersFromDeck(workingManifest, workingDeck, defaultSlideArtifactId);
        const applied = applyLinksToDeck(workingDeck, workingManifest.links);
        const postFreezeStale = detectStaleLockedConsumers(workingDeck, workingManifest.links);
        const unchangedSet = new Set(unchangedLinks);
        const staleMerged: StaleLockedConsumer[] = [];
        const addStale = (st: StaleLockedConsumer): void => {
          if (
            unchangedSet.has(st.linkKey) &&
            st.displayedValue !== undefined &&
            !st.displayedValue.includes("{{links.") &&
            (st.displayedValue === st.currentValue || st.displayedValue.includes(st.currentValue))
          ) {
            return;
          }
          if (
            !staleMerged.some(
              (x) => x.slideId === st.slideId && x.slot === st.slot && x.linkKey === st.linkKey,
            )
          ) {
            staleMerged.push(st);
          }
        };
        applied.report.staleLockedConsumers.forEach(addStale);
        postFreezeStale.forEach(addStale);
        manifestTouched = true;
        lastSyncReport = {
          ok: applied.report.unresolved.length === 0,
          changedLinks,
          unchangedLinks,
          mutatedSlideIds: applied.report.mutatedSlideIds,
          staleLockedConsumers: staleMerged,
          sheetFormulaCount: compiled.formulaCount,
        };
        return lastSyncReport;
      },
    };

    const projectBridge: HostProjectBridge = {
      get: () =>
        options?.manifest
          ? {
              name: workingManifest.meta.name,
              activeComboFamily: workingManifest.meta.activeComboFamily ?? null,
              sheets: workingManifest.artifacts.sheets.map((a) => a.id),
              slides: workingManifest.artifacts.slides.map((a) => a.id),
              linkKeys: Object.keys(workingManifest.links),
            }
          : null,
      setOutputs: (outputs) => {
        declaredOutputs = {
          ...(typeof outputs?.workbook === "string" ? { workbook: outputs.workbook } : {}),
          ...(typeof outputs?.deck === "string" ? { deck: outputs.deck } : {}),
        };
        return declaredOutputs;
      },
      getOutputs: () => ({ ...declaredOutputs }),
    };

    jsonParseFn = bindHostBridge(
      vm,
      sdk,
      sheetsSdk,
      linksBridge,
      projectBridge,
      {
        cell: lowerRef,
        range: lowerRef,
        patchKeys: (sheet, updates) => {
          if (!Object.keys(updates ?? {}).some((k) => k.includes("@"))) return updates;
          const next: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(updates ?? {})) {
            const resolved = splitQualified(lowerRef(sheet, key), sheet);
            next[resolved.ref] = value;
          }
          return next;
        },
      },
      logs,
      (lockedId) => {
        if (Object.keys(workingManifest.links).length === 0) return;
        syncRegistryConsumersFromDeck(workingManifest, workingDeck, defaultSlideArtifactId);
        manifestTouched = true;
        const targetSlide = workingDeck.slides.find((s) => s.id === lockedId);
        if (targetSlide && targetSlide.mode === "native") {
          const singleDeck: DeckDocument = { ...workingDeck, slides: [targetSlide] };
          const frozenSingle = freezeLockedSlideBindings(singleDeck, workingManifest);
          const frozenSlide = frozenSingle.slides[0];
          if (frozenSlide && frozenSlide.mode === "native") {
            targetSlide.slots = frozenSlide.slots;
          }
        }
      },
    );

    const evalResult = vm.evalCode(`${strippedJs}\n__formaMain();`, "forma-script.js");

    if (evalResult.error) {
      const errDump = vm.dump(evalResult.error);
      evalResult.error.dispose();
      let msg = String(errDump);
      if (typeof errDump === "object" && errDump !== null && "message" in errDump) {
        const rec = errDump as { message: unknown; stack?: unknown };
        msg = rec.stack ? `${String(rec.message)}\n${String(rec.stack)}` : String(rec.message);
      }
      return {
        ok: false,
        deck: originalDeck,
        compileDeck: originalDeck,
        ...(options?.workbook ? { workbook: originalWorkbook } : {}),
        logs,
        lintErrors: [],
        lintWarnings: [],
        error: `Sandbox runtime error: ${msg}`,
        durationMs: performance.now() - start,
      };
    }

    const returnValue = vm.dump(evalResult.value);
    evalResult.value.dispose();

    const validatedDeck = DeckDocumentSchema.parse(workingDeck);

    let finalWorkbook: WorkbookSpec | undefined = options?.workbook ? originalWorkbook : undefined;
    let compiledSheets: CompiledWorkbook | undefined;
    let sheetLint: SheetLintResult | undefined;

    if (sheetsMutated) {
      const validatedWorkbook = WorkbookSpecSchema.parse(workingWorkbook);
      sheetLint = lintWorkbook(validatedWorkbook, { fontsDir: options?.fontsDir });
      if (!sheetLint.ok) {
        return {
          ok: false,
          deck: originalDeck,
          compileDeck: originalDeck,
          ...(options?.workbook ? { workbook: originalWorkbook } : {}),
          workbookTouched: false,
          sheetLint,
          sheetAudit: sheetLint,
          logs,
          returnValue,
          lintErrors: [],
          lintWarnings: [],
          error: `Workbook failed audit() after script execution; changes rolled back: ${sheetLint.errors
            .map((e) => `${e.sheet}${e.ref ? `!${e.ref}` : ""}: ${e.message}`)
            .join("; ")}`,
          durationMs: performance.now() - start,
        };
      }
      compiledSheets = compileWorkbook(validatedWorkbook, {
        fontsDir: options?.fontsDir,
      });
      finalWorkbook = validatedWorkbook;
    }

    // Links resolve AFTER the script (so script-authored bindings are covered)
    // and BEFORE lint (so the opentype Auto-Heal measures the real text, not a
    // short placeholder).
    const registry = workingManifest.links;
    const hasLinks = Object.keys(registry).length > 0;
    const linkResult = hasLinks ? applyLinksToDeck(validatedDeck, registry) : undefined;
    if (linkResult && lastSyncReport) {
      linkResult.report.staleLockedConsumers = [...lastSyncReport.staleLockedConsumers];
    }
    const compileDeck = linkResult ? linkResult.deck : validatedDeck;
    if (sheetsMutated && workingManifest.artifacts.sheets.length === 0) {
      workingManifest.artifacts.sheets.push({
        id: "model",
        path: "book.forma.json",
        ...(declaredOutputs.workbook ? { exportPath: declaredOutputs.workbook } : {}),
      });
      manifestTouched = true;
    } else if (declaredOutputs.workbook && workingManifest.artifacts.sheets[0]) {
      workingManifest.artifacts.sheets[0].exportPath = declaredOutputs.workbook;
      manifestTouched = true;
    }
    if (validatedDeck.slides.length > 0 && workingManifest.artifacts.slides.length === 0) {
      workingManifest.artifacts.slides.push({
        id: "deck",
        path: "deck.forma.json",
        ...(declaredOutputs.deck ? { exportPath: declaredOutputs.deck } : {}),
      });
      manifestTouched = true;
    } else if (declaredOutputs.deck && workingManifest.artifacts.slides[0]) {
      workingManifest.artifacts.slides[0].exportPath = declaredOutputs.deck;
      manifestTouched = true;
    }
    if (manifestTouched || options?.manifest) {
      const nextTitle =
        finalWorkbook && finalWorkbook.title && finalWorkbook.title !== "Forma Workbook"
          ? finalWorkbook.title
          : validatedDeck.meta.title && validatedDeck.meta.title !== "Untitled Forma Deck"
            ? validatedDeck.meta.title
            : undefined;
      if (nextTitle && nextTitle.toLowerCase() !== "diag") {
        workingManifest.meta.name = nextTitle;
      }
      syncRegistryConsumersFromDeck(
        workingManifest,
        validatedDeck,
        workingManifest.artifacts.slides[0]?.id ?? "deck",
      );
    }

    if (linkResult && linkResult.report.unresolved.length > 0) {
      return {
        ok: false,
        deck: originalDeck,
        compileDeck: originalDeck,
        linkReport: linkResult.report,
        logs,
        returnValue,
        lintErrors: [],
        lintWarnings: [],
        error: `Unresolved forma.links bindings: ${linkResult.report.unresolved
          .map((u) => `${u.slideId}.${u.slot} -> ${u.key} (${u.reason})`)
          .join("; ")}`,
        durationMs: performance.now() - start,
      };
    }

    // Exactly ONE authoritative Slides lint, measured on the resolved deck.
    let lint: LintResult;
    let autoHeals = 0;
    if (options?.strict) {
      lint = lintDeck(compileDeck, { fontsDir: options?.fontsDir });
    } else {
      const healed = autoHealDeck(compileDeck, { fontsDir: options?.fontsDir });
      lint = healed.lint;
      autoHeals = healed.healCount;
    }

    const sheetErrors = sheetLint?.errors.map((e) => `${e.sheet}${e.ref ? `!${e.ref}` : ""}: ${e.message}`) ?? [];
    const sheetFormulaErrors = sheetLint?.errors.filter((e) => e.code === "FORMULA_ERROR").length ?? 0;
    const sheetChartDataValid = (sheetLint?.errors.filter((e) => e.code === "CHART_DATA_INVALID").length ?? 0) === 0;
    const sheetWarnings = sheetLint?.warnings.map((w) => `${w.sheet}${w.ref ? `!${w.ref}` : ""}: ${w.message}`) ?? [];
    const lockedRangesEnforced: string[] = [];
    if (finalWorkbook) {
      for (const s of finalWorkbook.sheets) {
        if (!isNativeSheet(s)) continue;
        if (s.lockedByHuman) lockedRangesEnforced.push(`${s.name}!ALL`);
        for (const r of s.lockedRanges) {
          lockedRangesEnforced.push(r.includes("!") ? r : `${s.name}!${r}`);
        }
      }
    }
    const lockedSlidesPreserved = compileDeck.slides
      .filter((s) => s.lockedByHuman || s.mode === "passthrough")
      .map((s) => s.id);
    const connectorClearanceEMU: number[] = [];
    for (const compiledSlide of lint.compiledSlides.values()) {
      const boxByName = new Map(
        compiledSlide.elements
          .filter((el) => el.kind !== "connector")
          .map((el) => [el.name, el]),
      );
      for (const el of compiledSlide.elements) {
        if (el.kind !== "connector") continue;
        const fromBox = boxByName.get(el.fromShapeName);
        const toBox = boxByName.get(el.toShapeName);
        if (!fromBox || !toBox || el.xEmu === undefined || el.wEmu === undefined) continue;
        if (el.fromSite === 3 && el.toSite === 1) {
          const fromRightEmu = Math.round((fromBox.x + fromBox.w) * 914400);
          const toLeftEmu = Math.round(toBox.x * 914400);
          connectorClearanceEMU.push(el.xEmu - fromRightEmu, toLeftEmu - (el.xEmu + el.wEmu));
        }
      }
    }
    const autoFitDowngrades = lint.warnings.filter(
      (w) => w.fromPt !== undefined && w.toPt !== undefined,
    );
    const hasNativeChartsInDeck = compileDeck.slides.some(
      (s) =>
        s.mode === "native" &&
        ((s.archetype === "chart-takeaway") ||
          (s.archetype === "bento" &&
            Array.isArray((s.slots as { blocks?: Array<{ kind?: string }> }).blocks) &&
            (s.slots as { blocks?: Array<{ kind?: string }> }).blocks!.some((b) => b.kind === "chart"))),
    );
    const oracleAvailable = resolveSheetsCliEngineBinary() !== undefined;
    const audit: ExecuteAudit = {
      verifiedBy: "static-fallback",
      oracleAvailable,
      sheets: {
        ok: sheetLint ? sheetLint.ok : true,
        formulaCount: sheetLint?.formulaCount ?? 0,
        formulaErrors: sheetFormulaErrors,
        chartCount: compiledSheets?.chartCount ?? 0,
        nativeCharts: 0,
        chartDataValid: sheetChartDataValid,
        workbookFontFamily: finalWorkbook?.fontFamily ?? compileDeck.theme.fontFamily,
        lockedRangesEnforced,
        errors: sheetErrors,
        warnings: sheetWarnings,
      },
      slides: {
        ok: lint.ok,
        slideCount: compileDeck.slides.length,
        autoHeals,
        autoFitDowngrades,
        ...(hasNativeChartsInDeck ? { chartPartName: "ppt/charts/chart1.xml" } : {}),
        connectorClearanceEMU,
        lockedSlidesPreserved,
        errors: lint.errors.map((e) => `${e.slideId}.${e.slot}: ${e.reason}`),
        warnings: lint.warnings.map((w) => `${w.slideId}.${w.slot}: ${w.message}`),
        contrastAdjustments: lint.contrastAdjustments,
        fontSubstitutions: getFontSubstitutions(),
      },
      links: {
        resolved: linkResult?.report.resolved.length ?? 0,
        unresolved: linkResult?.report.unresolved.length ?? 0,
        staleLockedConsumers: linkResult?.report.staleLockedConsumers.length ?? 0,
      },
      errors: [...new Set(sheetErrors)],
      warnings: [...new Set([...sheetWarnings, ...lint.warnings.map((w) => `${w.slideId}.${w.slot}: ${w.message}`)])],
    };

    if (!lint.ok) {
      return {
        ok: false,
        deck: originalDeck,
        compileDeck: originalDeck,
        linkReport: linkResult?.report,
        logs,
        returnValue,
        lintErrors: lint.errors,
        lintWarnings: lint.warnings,
        audit,
        error: "Deck failed lint() after script execution; changes rolled back.",
        durationMs: performance.now() - start,
      };
    }

    return {
      ok: true,
      deck: validatedDeck,
      compileDeck,
      linkReport: linkResult?.report,
      ...(finalWorkbook ? { workbook: finalWorkbook } : {}),
      workbookTouched: sheetsMutated,
      ...(manifestTouched || options?.manifest ? { manifest: workingManifest } : {}),
      manifestTouched,
      ...(lastSyncReport ? { syncReport: lastSyncReport } : {}),
      ...(sheetLint ? { sheetLint, sheetAudit: sheetLint } : {}),
      ...(compiledSheets ? { compiledSheets, layoutMap: compiledSheets.layoutMap } : {}),
      ...(Object.keys(declaredOutputs).length > 0 ? { outputs: declaredOutputs } : {}),
      audit,
      logs,
      returnValue,
      lintErrors: [],
      lintWarnings: lint.warnings,
      durationMs: performance.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      deck: originalDeck,
      compileDeck: originalDeck,
      ...(options?.workbook ? { workbook: originalWorkbook } : {}),
      logs,
      lintErrors: [],
      lintWarnings: [],
      error: err instanceof Error ? err.message : String(err),
      durationMs: performance.now() - start,
    };
  } finally {
    jsonParseFn?.dispose();
    vm.dispose();
    runtime.dispose();
  }
}
