import { compileNativeSlide, type CompiledSlide } from "./archetypes.js";
import { lintDeck, lintSlide, type LintError, type LintWarning } from "./linter.js";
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

export interface OutlineItem {
  id: string;
  mode: "passthrough" | "native";
  lockedByHuman: boolean;
  archetype?: string;
  heading?: string;
}

export interface AddSlideInput {
  id?: string;
  afterSlideId?: string;
  archetype: Archetype;
  slots: Record<string, unknown>;
  motion?: SlideMotion;
  dryRun?: boolean;
}

export interface SlideLintOutcome {
  ok: boolean;
  errors: LintError[];
  warnings: LintWarning[];
}

export interface FormaSdk {
  getOutline(): OutlineItem[];
  getTheme(): ThemeTokens;
  setTheme(patch: Partial<ThemeTokens>): void;
  setThemePreset(preset: ThemePresetName): ThemeTokens;
  addSlide(input: AddSlideInput): string;
  updateSlide(
    slideId: string,
    patch: { slots?: Record<string, unknown>; motion?: SlideMotion },
  ): void;
  remasterSlide(
    passthroughSlideId: string,
    targetArchetype: Archetype,
    slots: Record<string, unknown>,
    motion?: SlideMotion,
  ): void;
  reorderSlides(orderedIds: string[]): void;
  deleteSlide(slideId: string): void;
  lockSlide(slideId: string): void;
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
  options?: { fontsDir?: string },
): FormaSdk {
  const findSlideIndex = (slideId: string): number => {
    const idx = deck.slides.findIndex((s) => s.id === slideId);
    if (idx === -1) {
      throw new Error(`Slide "${slideId}" not found`);
    }
    return idx;
  };

  return {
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
    },

    setThemePreset(preset: ThemePresetName): ThemeTokens {
      const parsed = ThemePresetNameSchema.parse(preset);
      deck.theme = structuredClone(THEME_PRESETS[parsed]);
      return structuredClone(deck.theme);
    },

    addSlide(input: AddSlideInput): string {
      const archetype = ArchetypeSchema.parse(input.archetype);
      const slotCheck = validateArchetypeSlots(archetype, input.slots);
      if (!slotCheck.ok) {
        throw new Error(`Invalid slots for archetype "${archetype}": ${slotCheck.error}`);
      }

      const id = input.id ?? generateSlideId(deck);
      if (!input.dryRun && deck.slides.some((s) => s.id === id)) {
        throw new Error(`Slide id "${id}" already exists`);
      }

      const motion = input.motion ? SlideMotionSchema.parse(input.motion) : undefined;
      const newSlide: NativeSlide = {
        id,
        mode: "native",
        lockedByHuman: false,
        archetype,
        slots: slotCheck.data,
        ...(motion ? { motion } : {}),
      };

      if (input.dryRun) {
        const res = lintSlide(newSlide, deck, { fontsDir: options?.fontsDir });
        if (res.errors.length > 0) {
          throw new Error(
            `Dry-run lint failed for "${id}": ${res.errors.map((e) => e.reason).join("; ")}`,
          );
        }
        return id;
      }

      if (input.afterSlideId) {
        const idx = findSlideIndex(input.afterSlideId);
        deck.slides.splice(idx + 1, 0, newSlide);
      } else {
        deck.slides.push(newSlide);
      }
      return id;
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
        const slotCheck = validateArchetypeSlots(target.archetype, mergedSlots);
        if (!slotCheck.ok) {
          throw new Error(`Invalid slots for slide "${slideId}": ${slotCheck.error}`);
        }
        target.slots = slotCheck.data;
      }

      if (patch.motion) {
        target.motion = SlideMotionSchema.parse(patch.motion);
      }
    },

    lockSlide(slideId: string): void {
      const idx = findSlideIndex(slideId);
      deck.slides[idx].lockedByHuman = true;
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

      const archetype = ArchetypeSchema.parse(targetArchetype);
      const slotCheck = validateArchetypeSlots(archetype, slots);
      if (!slotCheck.ok) {
        throw new Error(`Invalid slots for remasterSlide: ${slotCheck.error}`);
      }

      const parsedMotion = motion ? SlideMotionSchema.parse(motion) : undefined;
      deck.slides[idx] = {
        id: target.id,
        mode: "native",
        lockedByHuman: false,
        archetype,
        slots: slotCheck.data,
        ...(parsedMotion ? { motion: parsedMotion } : {}),
      };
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
    },

    deleteSlide(slideId: string): void {
      const idx = findSlideIndex(slideId);
      const target = deck.slides[idx];
      if (target.lockedByHuman) {
        throw new Error(`Slide "${slideId}" is lockedByHuman and cannot be deleted`);
      }
      deck.slides.splice(idx, 1);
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
      const archetype = ArchetypeSchema.parse(input.archetype);
      const slotCheck = validateArchetypeSlots(archetype, input.slots);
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
        archetype,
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
      return compileNativeSlide(slide, deck.theme);
    },
  };
}
