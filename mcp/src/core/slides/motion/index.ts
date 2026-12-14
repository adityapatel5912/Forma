import type { CompiledElement } from "../archetypes.js";
import { getComboPreset } from "../combos/index.js";
import type { DeckDocument, NativeSlide } from "../schema.js";

function isStaticChromeElement(el: CompiledElement, slideId: string): boolean {
  if (el.targetGroup === "chrome") return true;
  const suffix = el.name.startsWith(`forma_${slideId}_`) ? el.name.slice(`forma_${slideId}_`.length) : el.name;
  return /^(eyebrow|cover_eyebrow|footer|footer_title|footer_page|footer_track|footer_rule|heading_rule|heading_rule_track|source_footnote|cover_top_rule)$/.test(
    suffix,
  );
}

function collectMorphKeys(slide: DeckDocument["slides"][number]): Set<string> {
  const keys = new Set<string>();
  if (slide.mode !== "native") return keys;
  const blocks = (slide.slots as { blocks?: Array<{ morphKey?: string }> })?.blocks;
  if (Array.isArray(blocks)) {
    for (const b of blocks) if (typeof b.morphKey === "string" && b.morphKey) keys.add(b.morphKey);
  }
  const nodes = (slide.slots as { nodes?: Array<{ morphKey?: string }> })?.nodes;
  if (Array.isArray(nodes)) {
    for (const n of nodes) if (typeof n.morphKey === "string" && n.morphKey) keys.add(n.morphKey);
  }
  return keys;
}

/**
 * Returns true if `slide` shares any explicit `morphKey` with an adjacent native slide.
 */
export function hasAdjacentMorphPair(slide: NativeSlide, deck?: DeckDocument): boolean {
  if (!deck) return false;
  const idx = deck.slides.findIndex((s) => s.id === slide.id);
  if (idx <= 0) return false;
  const prev = deck.slides[idx - 1];
  const myKeys = collectMorphKeys(slide);
  if (myKeys.size === 0) return false;
  const prevKeys = collectMorphKeys(prev);
  for (const k of myKeys) {
    if (prevKeys.has(k)) return true;
  }
  return false;
}

/**
 * Computes which shape names on `slide` should receive `!!forma_<key>` naming
 * for PowerPoint Morph (`p159:morph`) matching.
 * Static chrome (`eyebrow`, `footer`, `pageNumber`, rules) is strictly excluded (`no-morph`).
 */
export function resolveMorphNameMap(
  slide: NativeSlide,
  elements: CompiledElement[],
  deck?: DeckDocument,
): Map<string, string> {
  const map = new Map<string, string>();
  const isMorphSource =
    deck?.slides.some((s) => s.mode === "native" && s.morphFrom === slide.id) ?? false;
  const isMorphTarget = Boolean(slide.morphFrom) || hasAdjacentMorphPair(slide, deck);

  if (!isMorphSource && !isMorphTarget) {
    // Still honor explicit morphKeys if present
    for (const el of elements) {
      if (isStaticChromeElement(el, slide.id)) continue;
      if ("morphKey" in el && el.morphKey) {
        map.set(el.name, `!!forma_${el.morphKey}`);
      }
    }
    return map;
  }

  for (const el of elements) {
    if (isStaticChromeElement(el, slide.id)) continue;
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
