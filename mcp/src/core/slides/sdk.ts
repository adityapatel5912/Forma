import { compileNativeSlide, type CompiledSlide } from "./archetypes.js";
import {
  applyComboToDeck,
  buildComboMotionForSlide,
  enforceDeckVariety,
  getComboPreset,
} from "./combos/index.js";
import { lintDeck, lintSlide, type LintError, type LintResult, type LintWarning } from "./linter.js";
import { autoHealDeck, normalizeSlideInput } from "./normalizer/index.js";
import {
  ARCHETYPE_DESCRIPTIONS,
  ArchetypeSchema,
  SlideMotionSchema,
  THEME_PRESETS,
  ThemePresetNameSchema,
  ThemeTokensSchema,
  validateArchetypeSlots,
  type Archetype,
  type ArchetypeDescriptor,
  type DeckDocument,
  type NativeSlide,
  type SlideMotion,
  type ThemePresetName,
  type ThemeTokens,
} from "./schema.js";
import { resolveLucideIcon } from "./shapes/lucide.js";

export interface OutlineItem {
  id: string;
  mode: "passthrough" | "native";
  lockedByHuman: boolean;
  archetype?: string;
  heading?: string;
  morphFrom?: string;
}

export interface AddSlideInput {
  id?: string;
  afterSlideId?: string;
  archetype?: Archetype | string;
  layout?: string;
  slots?: Record<string, unknown>;
  subheadline?: string;
  sourceFootnote?: string;
  cardStyle?: "cards" | "hairline" | "borderless";
  surfaceMode?: "light" | "dark";
  variant?: string;
  motion?: SlideMotion;
  morphFrom?: string;
  dryRun?: boolean;
  [key: string]: unknown;
}

export interface DeckBuildReport {
  ok: boolean;
  combo: string;
  slideCount: number;
  skippedLocked: number;
  varietyUpgrades: Array<{ slideId: string; from: string; to: string }>;
  autoHeals: number;
  warnings: LintWarning[];
  errors: LintError[];
  slideIds: string[];
  durationMs: number;
}

export interface CreateDeckSpec {
  title?: string;
  combo?: string;
  /** `"editorial"` enables v0.3.2 typography scale, eyebrows, and footers (default). */
  styleVersion?: "classic" | "editorial";
  autoDarkPacing?: boolean;
  themeOverrides?: Partial<ThemeTokens>;
  slides: AddSlideInput[];
}

export interface SlideLintOutcome {
  ok: boolean;
  errors: LintError[];
  warnings: LintWarning[];
}

export interface FormaSdk {
  createDeck(spec: CreateDeckSpec): DeckBuildReport;
  applyCombo(comboId: string): DeckBuildReport;
  getOutline(): OutlineItem[];
  getTheme(): ThemeTokens;
  setTheme(patch: Partial<ThemeTokens>): void;
  setThemePreset(preset: ThemePresetName): ThemeTokens;
  addSlide(input: AddSlideInput): string;
  updateSlide(
    slideId: string,
    patch: { slots?: Record<string, unknown>; motion?: SlideMotion },
  ): void;
  patchSlide(slideId: string, patch: Partial<AddSlideInput>): void;
  morphFrom(sourceSlideId: string, overrides: AddSlideInput): string;
  remasterSlide(
    passthroughSlideId: string,
    targetArchetype: Archetype,
    slots: Record<string, unknown>,
    motion?: SlideMotion,
  ): void;
  reorderSlides(orderedIds: string[]): void;
  deleteSlide(slideId: string): void;
  lockSlide(slideId: string, locked?: boolean): void;
  icon(name: string): { kind: "svg"; name: string; paths: string[] };
  getSourceMaterial(docName?: string): string;
  lint(): { ok: boolean; errors: LintError[]; warnings: LintWarning[] };
  lintSlide(input: {
    id?: string;
    archetype: Archetype;
    slots: Record<string, unknown>;
    motion?: SlideMotion;
  }): SlideLintOutcome;
  describeArchetype(name?: Archetype): ArchetypeDescriptor | Record<Archetype, ArchetypeDescriptor>;
  listTargets(archetype: Archetype): string[];
  describeSlide(slideId: string): CompiledSlide;
}

function extractHeading(slide: NativeSlide): string | undefined {
  const slots = slide.slots as Record<string, unknown>;
  if (typeof slots.heading === "string") return slots.heading;
  if (typeof slots.title === "string") return slots.title;
  if (typeof slots.quote === "string") return slots.quote.slice(0, 60);
  return undefined;
}

function generateSlideId(deck: DeckDocument): string {
  const existing = new Set(deck.slides.map((s) => s.id));
  let n = deck.slides.length + 1;
  while (existing.has(`s${String(n).padStart(2, "0")}`)) {
    n++;
  }
  return `s${String(n).padStart(2, "0")}`;
}

/**
 * Creates a strictly synchronous host-enforced `@forma/sdk` instance operating on `deck`.
 * Enforces `lockedByHuman` and `mode === "passthrough"` protection on the host side.
 */
export function createHostSdk(
  deck: DeckDocument,
  sources: Record<string, string>,
  options?: {
    fontsDir?: string;
    onCleanLint?: (res: LintResult | null) => void;
    /** Suppress fit warnings on unresolved `{{links.*}}` placeholders. */
    suppressLinkPlaceholders?: boolean;
  },
): FormaSdk {
  const markDirty = (): void => {
    options?.onCleanLint?.(null);
  };
  const findSlideIndex = (slideId: string): number => {
    const idx = deck.slides.findIndex((s) => s.id === slideId);
    if (idx === -1) {
      throw new Error(`Slide "${slideId}" not found`);
    }
    return idx;
  };

  const addNormalizedSlide = (rawInput: AddSlideInput): string => {
    const norm = normalizeSlideInput(rawInput as Record<string, unknown>);
    const slotCheck = validateArchetypeSlots(norm.archetype, norm.slots);
    if (!slotCheck.ok) {
      const desc = ARCHETYPE_DESCRIPTIONS[norm.archetype];
      throw new Error(
        `Invalid slots for archetype "${norm.archetype}": ${slotCheck.error}. Contract: ${desc.slotContract} (${desc.constraints.join("; ")})`,
      );
    }

    const id = norm.id ?? generateSlideId(deck);
    if (!norm.dryRun && deck.slides.some((s) => s.id === id)) {
      throw new Error(`Slide id "${id}" already exists`);
    }

    const activeCombo = deck.combo ? getComboPreset(deck.combo) : undefined;
    const motion = norm.motion ? SlideMotionSchema.parse(norm.motion) : undefined;
    const newSlide: NativeSlide = {
      id,
      mode: "native",
      lockedByHuman: false,
      archetype: norm.archetype,
      slots: slotCheck.data,
      ...(norm.subheadline !== undefined ? { subheadline: norm.subheadline } : {}),
      ...(norm.sourceFootnote !== undefined ? { sourceFootnote: norm.sourceFootnote } : {}),
      ...(norm.cardStyle !== undefined ? { cardStyle: norm.cardStyle } : {}),
      ...(norm.surfaceMode !== undefined ? { surfaceMode: norm.surfaceMode } : {}),
      ...(norm.variant !== undefined ? { variant: norm.variant } : {}),
      ...(norm.morphFrom ? { morphFrom: norm.morphFrom } : {}),
      ...(activeCombo ? { combo: activeCombo.id } : {}),
      ...(motion ? { motion } : {}),
    };

    if (!newSlide.motion && activeCombo) {
      newSlide.motion = buildComboMotionForSlide(newSlide, activeCombo);
    }

    if (norm.dryRun) {
      const res = lintSlide(newSlide, deck, { fontsDir: options?.fontsDir });
      if (res.errors.length > 0) {
        throw new Error(
          `Dry-run lint failed for "${id}": ${res.errors.map((e) => e.reason).join("; ")}`,
        );
      }
      return id;
    }

    if (norm.afterSlideId) {
      const idx = findSlideIndex(norm.afterSlideId);
      deck.slides.splice(idx + 1, 0, newSlide);
    } else {
      deck.slides.push(newSlide);
    }
    markDirty();
    return id;
  };

  return {
    createDeck(spec: CreateDeckSpec): DeckBuildReport {
      const t0 = performance.now();
      const combo = getComboPreset(spec.combo ?? "swiss-keynote");
      deck.version = "2.0";
      deck.styleVersion = spec.styleVersion ?? "editorial";
      deck.combo = combo.id;
      if (spec.autoDarkPacing !== undefined) {
        deck.autoDarkPacing = spec.autoDarkPacing;
      } else {
        delete deck.autoDarkPacing;
      }
      if (spec.title) {
        deck.meta.title = spec.title;
      }

      const protectedSlides = deck.slides.filter((s) => s.lockedByHuman || s.mode === "passthrough");
      deck.slides = [...protectedSlides];

      applyComboToDeck(deck, combo.id, { themeOverrides: spec.themeOverrides });

      for (const slideInput of spec.slides) {
        addNormalizedSlide(slideInput);
      }

      for (const slide of deck.slides) {
        if (slide.mode === "native" && slide.lockedByHuman && !slide.lockedTheme) {
          slide.lockedTheme = structuredClone(deck.theme);
          slide.lockedStyleVersion = deck.styleVersion;
        }
      }

      const varietyUpgrades = enforceDeckVariety(deck, combo);
      const healRes = autoHealDeck(deck, options);
      const lintRes = healRes.lint;
      options?.onCleanLint?.(lintRes);

      return {
        ok: lintRes.ok,
        combo: combo.id,
        slideCount: deck.slides.length,
        skippedLocked: protectedSlides.length,
        varietyUpgrades,
        autoHeals: healRes.healCount,
        warnings: lintRes.warnings,
        errors: lintRes.errors,
        slideIds: deck.slides.map((s) => s.id),
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    },

    applyCombo(comboId: string): DeckBuildReport {
      const t0 = performance.now();
      const { updatedSlides, skippedLocked, combo } = applyComboToDeck(deck, comboId);
      const healRes = autoHealDeck(deck, options);
      const lintRes = healRes.lint;
      options?.onCleanLint?.(lintRes);

      return {
        ok: lintRes.ok,
        combo: combo.id,
        slideCount: deck.slides.length,
        skippedLocked,
        varietyUpgrades: [],
        autoHeals: healRes.healCount,
        warnings: [
          ...lintRes.warnings,
          ...(updatedSlides > 0
            ? [{ slideId: "deck", slot: "combo", message: `Applied combo "${combo.id}" to ${updatedSlides} unlocked native slide(s)` }]
            : []),
        ],
        errors: lintRes.errors,
        slideIds: deck.slides.map((s) => s.id),
        durationMs: Math.round((performance.now() - t0) * 100) / 100,
      };
    },

    getOutline(): OutlineItem[] {
      return deck.slides.map((s) =>
        s.mode === "passthrough"
          ? {
              id: s.id,
              mode: s.mode,
              lockedByHuman: s.lockedByHuman,
            }
          : {
              id: s.id,
              mode: s.mode,
              lockedByHuman: s.lockedByHuman,
              archetype: s.archetype,
              heading: extractHeading(s),
              ...(s.morphFrom ? { morphFrom: s.morphFrom } : {}),
            },
      );
    },

    getTheme(): ThemeTokens {
      return structuredClone(deck.theme);
    },

    setTheme(patch: Partial<ThemeTokens>): void {
      const merged = ThemeTokensSchema.parse({
        ...deck.theme,
        ...patch,
        colors: { ...deck.theme.colors, ...(patch.colors ?? {}) },
        typeScalePt: { ...deck.theme.typeScalePt, ...(patch.typeScalePt ?? {}) },
      });
      deck.theme = merged;
      markDirty();
    },

    setThemePreset(preset: ThemePresetName): ThemeTokens {
      const parsed = ThemePresetNameSchema.parse(preset);
      deck.theme = structuredClone(THEME_PRESETS[parsed]);
      markDirty();
      return structuredClone(deck.theme);
    },

    addSlide(input: AddSlideInput): string {
      return addNormalizedSlide(input);
    },

    updateSlide(
      slideId: string,
      patch: { slots?: Record<string, unknown>; motion?: SlideMotion },
    ): void {
      const idx = findSlideIndex(slideId);
      const target = deck.slides[idx];

      if (target.lockedByHuman) {
        throw new Error(`Slide "${slideId}" is lockedByHuman and cannot be modified`);
      }
      if (target.mode === "passthrough") {
        throw new Error(
          `Slide "${slideId}" is in passthrough mode; use remasterSlide() to convert it`,
        );
      }

      if (patch.slots) {
        const mergedSlots = { ...target.slots, ...patch.slots };
        const norm = normalizeSlideInput({ archetype: target.archetype, slots: mergedSlots });
        const slotCheck = validateArchetypeSlots(target.archetype, norm.slots);
        if (!slotCheck.ok) {
          throw new Error(`Invalid slots for slide "${slideId}": ${slotCheck.error}`);
        }
        target.slots = slotCheck.data;
      }

      if (patch.motion) {
        target.motion = SlideMotionSchema.parse(patch.motion);
      }
      markDirty();
    },

    patchSlide(slideId: string, patch: Partial<AddSlideInput>): void {
      const idx = findSlideIndex(slideId);
      const target = deck.slides[idx];

      if (target.lockedByHuman) {
        throw new Error(`Slide "${slideId}" is lockedByHuman and cannot be patched`);
      }
      if (target.mode === "passthrough") {
        throw new Error(
          `Slide "${slideId}" is in passthrough mode; use remasterSlide() to convert it`,
        );
      }

      const mergedRaw: Record<string, unknown> = {
        archetype: patch.archetype ?? patch.layout ?? target.archetype,
        slots: { ...target.slots, ...(patch.slots ?? {}) },
      };
      for (const [k, v] of Object.entries(patch)) {
        if (k !== "archetype" && k !== "layout" && k !== "slots" && k !== "motion" && k !== "morphFrom") {
          (mergedRaw.slots as Record<string, unknown>)[k] = v;
        }
      }
      if (patch.motion) mergedRaw.motion = patch.motion;
      if (patch.morphFrom) mergedRaw.morphFrom = patch.morphFrom;
      if (patch.subheadline !== undefined) mergedRaw.subheadline = patch.subheadline;
      if (patch.sourceFootnote !== undefined) mergedRaw.sourceFootnote = patch.sourceFootnote;
      if (patch.cardStyle !== undefined) mergedRaw.cardStyle = patch.cardStyle;
      if (patch.surfaceMode !== undefined) mergedRaw.surfaceMode = patch.surfaceMode;
      if (patch.variant !== undefined) mergedRaw.variant = patch.variant;

      const norm = normalizeSlideInput(mergedRaw);
      const slotCheck = validateArchetypeSlots(norm.archetype, norm.slots);
      if (!slotCheck.ok) {
        throw new Error(`Invalid patch for slide "${slideId}": ${slotCheck.error}`);
      }
      const prevArchetype = target.archetype;
      target.archetype = norm.archetype;
      target.slots = slotCheck.data;
      if (norm.subheadline !== undefined) target.subheadline = norm.subheadline;
      if (norm.sourceFootnote !== undefined) target.sourceFootnote = norm.sourceFootnote;
      if (norm.cardStyle !== undefined) target.cardStyle = norm.cardStyle;
      if (norm.surfaceMode !== undefined) target.surfaceMode = norm.surfaceMode;
      if (norm.variant !== undefined) target.variant = norm.variant;
      if (norm.motion) {
        target.motion = SlideMotionSchema.parse(norm.motion);
      } else if (norm.archetype !== prevArchetype && target.motion) {
        target.motion = buildComboMotionForSlide(target, getComboPreset(target.combo ?? deck.combo));
      }
      if (norm.morphFrom) {
        target.morphFrom = norm.morphFrom;
      }
      markDirty();
    },

    morphFrom(sourceSlideId: string, overrides: AddSlideInput): string {
      const srcIdx = findSlideIndex(sourceSlideId);
      const srcSlide = deck.slides[srcIdx];
      const baseSlots = srcSlide.mode === "native" ? structuredClone(srcSlide.slots) : {};
      const mergedSlots = {
        ...baseSlots,
        ...(overrides.slots ?? {}),
      };
      const nextInput: AddSlideInput = {
        ...overrides,
        archetype: overrides.archetype ?? overrides.layout ?? (srcSlide.mode === "native" ? srcSlide.archetype : "bento"),
        slots: mergedSlots,
        morphFrom: sourceSlideId,
        afterSlideId: overrides.afterSlideId ?? sourceSlideId,
        motion: overrides.motion ?? {
          transition: "morph",
          steps: [],
        },
      };
      if (nextInput.motion && nextInput.motion.transition === "none") {
        nextInput.motion.transition = "morph";
      }
      return addNormalizedSlide(nextInput);
    },

    lockSlide(slideId: string, locked = true): void {
      const idx = findSlideIndex(slideId);
      const slide = deck.slides[idx];
      slide.lockedByHuman = locked;
      if (slide.mode === "native") {
        if (locked) {
          if (!slide.lockedTheme) {
            slide.lockedTheme = structuredClone(deck.theme);
            slide.lockedStyleVersion = deck.styleVersion;
          }
        } else {
          delete slide.lockedTheme;
          delete slide.lockedStyleVersion;
        }
      }
      markDirty();
    },

    remasterSlide(
      passthroughSlideId: string,
      targetArchetype: Archetype,
      slots: Record<string, unknown>,
      motion?: SlideMotion,
    ): void {
      const idx = findSlideIndex(passthroughSlideId);
      const target = deck.slides[idx];

      if (target.lockedByHuman) {
        throw new Error(`Slide "${passthroughSlideId}" is lockedByHuman and cannot be remastered`);
      }

      const norm = normalizeSlideInput({ archetype: targetArchetype, slots });
      const slotCheck = validateArchetypeSlots(norm.archetype, norm.slots);
      if (!slotCheck.ok) {
        throw new Error(`Invalid slots for remasterSlide: ${slotCheck.error}`);
      }

      const parsedMotion = motion ? SlideMotionSchema.parse(motion) : undefined;
      deck.slides[idx] = {
        id: target.id,
        mode: "native",
        lockedByHuman: false,
        archetype: norm.archetype,
        slots: slotCheck.data,
        ...(deck.combo ? { combo: deck.combo } : {}),
        ...(parsedMotion ? { motion: parsedMotion } : {}),
      };
      markDirty();
    },

    reorderSlides(orderedIds: string[]): void {
      if (orderedIds.length !== deck.slides.length) {
        throw new Error("reorderSlides must include every existing slide ID");
      }
      const byId = new Map(deck.slides.map((s) => [s.id, s]));
      const reordered = orderedIds.map((id) => {
        const s = byId.get(id);
        if (!s) throw new Error(`Unknown slide id "${id}" in reorderSlides`);
        return s;
      });
      deck.slides = reordered;
      markDirty();
    },

    deleteSlide(slideId: string): void {
      const idx = findSlideIndex(slideId);
      const target = deck.slides[idx];
      if (target.lockedByHuman) {
        throw new Error(`Slide "${slideId}" is lockedByHuman and cannot be deleted`);
      }
      deck.slides.splice(idx, 1);
      markDirty();
    },

    icon(name: string) {
      const ico = resolveLucideIcon(name);
      return { kind: "svg" as const, name: ico.name, paths: ico.paths };
    },

    getSourceMaterial(docName?: string): string {
      if (docName) {
        return sources[docName] ?? "";
      }
      return Object.entries(sources)
        .map(([name, text]) => `=== ${name} ===\n${text}`)
        .join("\n\n");
    },

    lint() {
      const res = lintDeck(deck, { fontsDir: options?.fontsDir });
      return { ok: res.ok, errors: res.errors, warnings: res.warnings };
    },

    lintSlide(input) {
      const norm = normalizeSlideInput(input as Record<string, unknown>);
      const slotCheck = validateArchetypeSlots(norm.archetype, norm.slots);
      if (!slotCheck.ok) {
        return {
          ok: false,
          errors: [{ slideId: input.id ?? "dry-run", slot: "slots", reason: slotCheck.error }],
          warnings: [],
        };
      }
      const motion = input.motion ? SlideMotionSchema.parse(input.motion) : undefined;
      const candidate: NativeSlide = {
        id: input.id ?? "dry-run",
        mode: "native",
        lockedByHuman: false,
        archetype: norm.archetype,
        slots: slotCheck.data,
        ...(motion ? { motion } : {}),
      };
      const res = lintSlide(candidate, deck, { fontsDir: options?.fontsDir });
      return { ok: res.errors.length === 0, errors: res.errors, warnings: res.warnings };
    },

    describeArchetype(name?: Archetype) {
      if (name) {
        const parsed = ArchetypeSchema.parse(name);
        return ARCHETYPE_DESCRIPTIONS[parsed];
      }
      return ARCHETYPE_DESCRIPTIONS;
    },

    listTargets(archetype: Archetype): string[] {
      const parsed = ArchetypeSchema.parse(archetype);
      return [...ARCHETYPE_DESCRIPTIONS[parsed].validTargets];
    },

    describeSlide(slideId: string): CompiledSlide {
      const idx = findSlideIndex(slideId);
      const slide = deck.slides[idx];
      if (slide.mode === "passthrough") {
        throw new Error(`Slide "${slideId}" is in passthrough mode and has no native layout IR`);
      }
      return compileNativeSlide(slide, deck.theme, { comboId: slide.combo ?? deck.combo, slideIndex: idx });
    },
  };
}
