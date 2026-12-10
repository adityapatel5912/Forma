import { stripTypeScriptTypes } from "node:module";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten";
import { getWarmQuickJS } from "../daemon/index.js";
import { lintDeck, type LintError, type LintResult, type LintWarning } from "../core/slides/linter.js";
import { autoHealDeck } from "../core/slides/normalizer/index.js";
import { DeckDocumentSchema, type DeckDocument } from "../core/slides/schema.js";
import { createHostSdk, type FormaSdk } from "../core/slides/sdk.js";
import {
  applyLinksToDeck,
  extractScalarLinkFromCells,
  extractSeriesLinkFromCells,
  syncRegistryConsumersFromDeck,
  type LinkRegistry,
  type LinkResolutionReport,
  type StaleLockedConsumer,
} from "../core/shared/links.js";
import {
  createProjectManifest,
  type FormatType,
  type ProjectManifest,
} from "../core/shared/project.js";
import { compileWorkbook, type CompiledWorkbook } from "../core/sheets/compiler.js";
import { lintWorkbook, type SheetLintResult } from "../core/sheets/linter.js";
import {
  createDefaultWorkbook,
  WorkbookSpecSchema,
  type WorkbookSpec,
} from "../core/sheets/schema.js";
import { createSheetsHostSdk, type FormaSheetsSdk } from "../core/sheets/sdk.js";

const MEMORY_LIMIT_BYTES = 32 * 1024 * 1024; // 32 MB
const EXECUTION_TIMEOUT_MS = 2000;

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

function bindHostBridge(
  vm: QuickJSContext,
  sdk: FormaSdk,
  sheetsSdk: FormaSheetsSdk,
  linksBridge: HostLinksBridge,
  logs: string[],
  manifest: ProjectManifest | undefined,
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
  wrapSync("lockSlide", (id: string) => sdk.lockSlide(id));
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
  const getFn = vm.newFunction("get", () =>
    toQuickJsValue(
      vm,
      jsonParseFn,
      manifest
        ? {
            name: manifest.meta.name,
            activeComboFamily: manifest.meta.activeComboFamily ?? null,
            sheets: manifest.artifacts.sheets.map((a) => a.id),
            slides: manifest.artifacts.slides.map((a) => a.id),
            linkKeys: Object.keys(manifest.links),
          }
        : null,
    ),
  );
  vm.setProp(projectObj, "get", getFn);
  getFn.dispose();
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
      sheetsSdk.patchCells(sheet, updates),
  );
  wrapSheetSync("addTable", (sheet: string, table: Parameters<FormaSheetsSdk["addTable"]>[1]) =>
    sheetsSdk.addTable(sheet, table),
  );
  wrapSheetSync("addChart", (sheet: string, chart: Parameters<FormaSheetsSdk["addChart"]>[1]) =>
    sheetsSdk.addChart(sheet, chart),
  );
  wrapSheetSync("lockRange", (sheet: string, range: string, locked?: boolean) =>
    sheetsSdk.lockRange(sheet, range, locked),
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
  let cachedCleanLint: LintResult | null = null;
  let sheetsMutated = false;
  let manifestTouched = false;
  const workingManifest: ProjectManifest = options?.manifest
    ? structuredClone(options.manifest)
    : createProjectManifest(deck.meta.title || "Forma Project");
  if (!options?.manifest && options?.links) {
    workingManifest.links = structuredClone(options.links);
  }
  let lastSyncReport: ExecuteResult["syncReport"];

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

  try {
    const sdk = createHostSdk(workingDeck, sources, {
      ...options,
      onCleanLint: (res) => {
        cachedCleanLint = res;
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
        const formula = formulaMap[`${ref.sheet}!${ref.cell.toUpperCase()}`];
        workingManifest.links[key] = extractScalarLinkFromCells({
          key,
          artifactId,
          sheet: ref.sheet,
          cell: ref.cell,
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
        workingManifest.links[key] = extractSeriesLinkFromCells({
          key,
          artifactId,
          sheet: ref.sheet,
          range: ref.range,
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
        manifestTouched = true;
        lastSyncReport = {
          ok: applied.report.unresolved.length === 0,
          changedLinks,
          unchangedLinks,
          mutatedSlideIds: applied.report.mutatedSlideIds,
          staleLockedConsumers: applied.report.staleLockedConsumers,
          sheetFormulaCount: compiled.formulaCount,
        };
        return lastSyncReport;
      },
    };
    jsonParseFn = bindHostBridge(
      vm,
      sdk,
      sheetsSdk,
      linksBridge,
      logs,
      options?.manifest ? workingManifest : undefined,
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
    const compileDeck = linkResult ? linkResult.deck : validatedDeck;
    if (manifestTouched || options?.manifest) {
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

    // A cached clean lint was measured against placeholder text, so it must not
    // be reused once any link actually substituted a value.
    const linksChangedText = (linkResult?.report.resolved.length ?? 0) > 0;
    const lint = options?.strict
      ? lintDeck(compileDeck, { fontsDir: options?.fontsDir })
      : linksChangedText
        ? autoHealDeck(compileDeck, { fontsDir: options?.fontsDir }).lint
        : cachedCleanLint ?? autoHealDeck(compileDeck, { fontsDir: options?.fontsDir }).lint;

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
      ...(compiledSheets ? { compiledSheets } : {}),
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
