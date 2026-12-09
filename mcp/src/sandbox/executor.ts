import { stripTypeScriptTypes } from "node:module";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten";
import { getWarmQuickJS } from "../core/daemon.js";
import { lintDeck, type LintError, type LintResult, type LintWarning } from "../core/linter.js";
import { autoHealDeck } from "../core/normalizer/index.js";
import { DeckDocumentSchema, type DeckDocument } from "../core/schema.js";
import { createHostSdk, type FormaSdk } from "../core/sdk.js";

const MEMORY_LIMIT_BYTES = 32 * 1024 * 1024; // 32 MB
const EXECUTION_TIMEOUT_MS = 2000;

export interface ExecuteResult {
  ok: boolean;
  deck: DeckDocument;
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

function bindHostBridge(
  vm: QuickJSContext,
  sdk: FormaSdk,
  logs: string[],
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
  options?: { fontsDir?: string; strict?: boolean },
): Promise<ExecuteResult> {
  const start = performance.now();
  const originalDeck = structuredClone(deck);
  const workingDeck = structuredClone(deck);
  const logs: string[] = [];

  if (/^\s*(import|export)\b/m.test(code)) {
    return {
      ok: false,
      deck: originalDeck,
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
  try {
    const sdk = createHostSdk(workingDeck, sources, {
      ...options,
      onCleanLint: (res) => {
        cachedCleanLint = res;
      },
    });
    jsonParseFn = bindHostBridge(vm, sdk, logs);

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
    const lint = options?.strict
      ? lintDeck(validatedDeck, { fontsDir: options?.fontsDir })
      : cachedCleanLint ?? autoHealDeck(validatedDeck, { fontsDir: options?.fontsDir }).lint;

    if (!lint.ok) {
      return {
        ok: false,
        deck: originalDeck,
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
