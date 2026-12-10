import type { CompiledElement } from "../archetypes.js";
import { getComboPreset } from "../combos/index.js";
import type { DeckDocument, NativeSlide } from "../schema.js";

/**
 * Computes which shape names on `slide` should receive `!!forma_<key>` naming
 * for PowerPoint Morph (`p159:morph`) matching.
 */
export function resolveMorphNameMap(
  slide: NativeSlide,
  elements: CompiledElement[],
  deck?: DeckDocument,
): Map<string, string> {
  const map = new Map<string, string>();
  const isMorphSource =
    deck?.slides.some((s) => s.mode === "native" && s.morphFrom === slide.id) ?? false;
  const isMorphTarget = Boolean(slide.morphFrom);

  if (!isMorphSource && !isMorphTarget) {
    // Still honor explicit morphKeys if present
    for (const el of elements) {
      if ("morphKey" in el && el.morphKey) {
        map.set(el.name, `!!forma_${el.morphKey}`);
      }
    }
    return map;
  }

  for (const el of elements) {
    if ("morphKey" in el && el.morphKey) {
      map.set(el.name, `!!forma_${el.morphKey}`);
      continue;
    }
    // Derive deterministic role suffix after `forma_<slideId>_`
    const prefix = `forma_${slide.id}_`;
    if (el.name.startsWith(prefix)) {
      const role = el.name.slice(prefix.length);
      map.set(el.name, `!!forma_${role}`);
    }
  }

  return map;
}

export function resolveSlideMotionDefaults(slide: NativeSlide, deck?: DeckDocument): {
  decel: number;
  chartBuild: "byCategory" | "bySeries" | "none";
} {
  const comboId = slide.combo ?? deck?.combo;
  if (!comboId) {
    return { decel: 80000, chartBuild: "none" };
  }
  const combo = getComboPreset(comboId);
  return {
    decel: combo.motionProfile.decel,
    chartBuild: combo.motionProfile.chartBuild,
  };
}
