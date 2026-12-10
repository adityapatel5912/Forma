import { getQuickJS, type QuickJSWASMModule } from "quickjs-emscripten";
import { listAllCombos } from "../core/slides/combos/index.js";
import { preloadLinterFonts } from "../core/slides/linter.js";
import { preloadDiagramMeasureFont } from "../core/slides/shapes/diagrams.js";
import { getLucideIconCount, LUCIDE_ICONS } from "../core/slides/shapes/lucide.js";

export interface WarmRuntimeStats {
  warm: boolean;
  bootMs: number;
  fontsLoaded: string[];
  lucideIconsCount: number;
  combosCount: number;
  quickJsReady: boolean;
}

let cachedQuickJS: QuickJSWASMModule | null = null;
let quickJsInitPromise: Promise<QuickJSWASMModule> | null = null;
let cachedStats: WarmRuntimeStats = {
  warm: false,
  bootMs: 0,
  fontsLoaded: [],
  lucideIconsCount: 0,
  combosCount: 0,
  quickJsReady: false,
};

/**
 * Returns the singleton pre-warmed `quickjs-emscripten` WASM module.
 * Each execution creates/disposes only a lightweight VM context, eliminating WASM cold-start lag.
 */
export async function getWarmQuickJS(): Promise<QuickJSWASMModule> {
  if (cachedQuickJS) return cachedQuickJS;
  if (!quickJsInitPromise) {
    quickJsInitPromise = getQuickJS().then((mod) => {
      cachedQuickJS = mod;
      return mod;
    });
  }
  return quickJsInitPromise;
}

/**
 * Pre-warms fonts (`Carlito`, `Arimo`, `Inter`), 150+ Lucide SVG path index,
 * all Combo Presets, and the QuickJS WASM module once at daemon/MCP boot.
 */
export async function warmUpFormaRuntime(options?: {
  fontsDir?: string;
}): Promise<WarmRuntimeStats> {
  if (cachedStats.warm) return cachedStats;
  const t0 = performance.now();

  const fontsLoaded = preloadLinterFonts(options?.fontsDir);
  preloadDiagramMeasureFont();
  const lucideIconsCount = getLucideIconCount();
  const combosCount = listAllCombos().length;
  // Touch icon map so V8 internalizes the lookup tables
  if (LUCIDE_ICONS.size === 0) {
    throw new Error("Lucide icon index failed to load");
  }
  const mod = await getWarmQuickJS();
  // Warm QuickJS WASM JIT path once at daemon boot
  const rt = mod.newRuntime();
  const vm = rt.newContext();
  const res = vm.evalCode("1+1");
  if (!res.error) res.value.dispose();
  else res.error.dispose();
  vm.dispose();
  rt.dispose();

  cachedStats = {
    warm: true,
    bootMs: Math.round((performance.now() - t0) * 100) / 100,
    fontsLoaded,
    lucideIconsCount,
    combosCount,
    quickJsReady: cachedQuickJS !== null,
  };
  return cachedStats;
}

export function getWarmRuntimeStats(): WarmRuntimeStats {
  return cachedStats;
}
