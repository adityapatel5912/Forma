import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import {
  COMBO_PRESETS,
  registerCustomCombo,
  type ComboId,
  type ComboPreset,
} from "./combos/index.js";
import { validateSlideXml } from "./ooxml-motion.js";
import type { DeckDocument } from "./schema.js";
import { extractThemeFromPptx } from "./splicer.js";

export interface SlideDiffEntry {
  slidePath: string;
  slideId?: string;
  protected: boolean;
  oldBytes: number;
  newBytes: number;
  byteDiff: boolean;
  xmlValid: boolean;
  xmlErrors: string[];
}

export interface PptxDiffReport {
  ok: boolean;
  totalSlides: number;
  protectedSlides: number;
  protectedViolations: string[];
  xmlErrors: string[];
  slides: SlideDiffEntry[];
}

/**
 * Extracts brand theme tokens and layout metadata from a corporate `.pptx`,
 * builds a reusable 4D Combo Preset, saves it under `.forma/combos/<name>.json`,
 * and registers it in the active Combo registry.
 */
export function cloneBrandToCombo(
  pptxBuffer: Uint8Array,
  comboName: string,
  projectDir: string,
): { combo: ComboPreset; savedPath: string; blankLayoutFound: boolean } {
  const cleanId = comboName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-");
  if (!cleanId) {
    throw new Error("Combo name must contain alphanumeric characters");
  }

  const theme = extractThemeFromPptx(pptxBuffer);
  const files = unzipSync(pptxBuffer);
  const blankLayoutFound = Object.keys(files).some(
    (k) => k.startsWith("ppt/slideLayouts/") && k.endsWith(".xml"),
  );

  const base = COMBO_PRESETS["swiss-keynote"];
  const combo: ComboPreset = {
    ...structuredClone(base),
    id: cleanId as ComboId,
    name: comboName.trim(),
    tagline: `Cloned corporate brand (${theme.colors.primary} / ${theme.fontFamily})`,
    bestFor: "Corporate branded presentations",
    theme: {
      ...theme,
      source: `cloned:${cleanId}`,
    },
  };

  registerCustomCombo(combo);
  const combosDir = path.join(projectDir, ".forma", "combos");
  fs.mkdirSync(combosDir, { recursive: true });
  const savedPath = path.join(combosDir, `${cleanId}.json`);
  fs.writeFileSync(savedPath, JSON.stringify(combo, null, 2), "utf-8");

  return { combo, savedPath, blankLayoutFound };
}

/**
 * Loads persisted custom combos from `<projectDir>/.forma/combos/` and `cwd/.forma/combos/`.
 */
export function loadSavedCombos(projectDir: string): string[] {
  const loaded: string[] = [];
  const dirs = new Set([
    path.join(projectDir, ".forma", "combos"),
    path.join(process.cwd(), ".forma", "combos"),
  ]);
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8")) as ComboPreset;
        if (parsed && parsed.id && parsed.theme) {
          registerCustomCombo(parsed);
          loaded.push(parsed.id);
        }
      } catch {
        // Ignore malformed custom combo files
      }
    }
  }
  return loaded;
}

/**
 * Compares two `.pptx` archives slide-by-slide and verifies 0 byte-diff on
 * `lockedByHuman` and `passthrough` slides plus strict XML namespace validity.
 */
export function diffPptxBuffers(
  oldBuf: Uint8Array,
  newBuf: Uint8Array,
  deck?: DeckDocument,
): PptxDiffReport {
  const oldFiles = unzipSync(oldBuf);
  const newFiles = unzipSync(newBuf);

  const slideKeys = [
    ...new Set([
      ...Object.keys(oldFiles).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)),
      ...Object.keys(newFiles).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)),
    ]),
  ].sort((a, b) => {
    const na = Number.parseInt(a.replace(/\D+/g, ""), 10);
    const nb = Number.parseInt(b.replace(/\D+/g, ""), 10);
    return na - nb;
  });

  const slides: SlideDiffEntry[] = [];
  const protectedViolations: string[] = [];
  const xmlErrors: string[] = [];
  let protectedSlides = 0;

  slideKeys.forEach((slidePath, idx) => {
    const oldBytes = oldFiles[slidePath];
    const newBytes = newFiles[slidePath];
    const deckSlide = deck?.slides[idx];
    const isProtected = Boolean(
      deckSlide && (deckSlide.lockedByHuman || deckSlide.mode === "passthrough"),
    );
    if (isProtected) protectedSlides++;

    let byteDiff = false;
    if (!oldBytes || !newBytes || oldBytes.byteLength !== newBytes.byteLength) {
      byteDiff = true;
    } else {
      for (let i = 0; i < oldBytes.byteLength; i++) {
        if (oldBytes[i] !== newBytes[i]) {
          byteDiff = true;
          break;
        }
      }
    }

    let xmlValid = true;
    let slideXmlErrors: string[] = [];
    if (newBytes) {
      const xml = new TextDecoder("utf-8").decode(newBytes);
      const val = validateSlideXml(xml);
      xmlValid = val.ok;
      slideXmlErrors = val.errors;
      if (!val.ok) {
        xmlErrors.push(...val.errors.map((e) => `${slidePath}: ${e}`));
      }
    } else {
      xmlValid = false;
      slideXmlErrors = ["Missing slide in new .pptx"];
      xmlErrors.push(`${slidePath}: Missing slide in new .pptx`);
    }

    if (isProtected && byteDiff) {
      protectedViolations.push(
        `${deckSlide?.id ?? slidePath} (${deckSlide?.lockedByHuman ? "lockedByHuman" : "passthrough"}) was modified`,
      );
    }

    slides.push({
      slidePath,
      slideId: deckSlide?.id,
      protected: isProtected,
      oldBytes: oldBytes?.byteLength ?? 0,
      newBytes: newBytes?.byteLength ?? 0,
      byteDiff,
      xmlValid,
      xmlErrors: slideXmlErrors,
    });
  });

  return {
    ok: protectedViolations.length === 0 && xmlErrors.length === 0,
    totalSlides: slides.length,
    protectedSlides,
    protectedViolations,
    xmlErrors,
    slides,
  };
}
