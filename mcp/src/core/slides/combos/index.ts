import type {
  AnimationPreset,
  DeckDocument,
  NativeSlide,
  SlideMotion,
  SlideTransition,
  ThemeTokens,
} from "../schema.js";

export type ComboId =
  | "swiss-keynote"
  | "obsidian-architect"
  | "boardroom-editorial"
  | "venture-pitch"
  | "academic-clarity"
  | "blueprint-spec"
  | "minimal-story"
  | "data-warroom"
  | "editorial-serif";

export interface ComboShapeLanguage {
  cardRadiusIn: number;
  borderWidthPt: number;
  borderColor: string;
  accentBarHeightIn: number;
  connectorStrokePt: number;
  shadowStyle: "none" | "subtle" | "crisp";
  badgeFont: string;
}

export interface ComboMotionProfile {
  name: string;
  defaultTransition: SlideTransition;
  titleTransition: SlideTransition;
  headingPreset: AnimationPreset;
  bodyPreset: AnimationPreset;
  durationMs: number;
  decel: number;
  staggerMs: number;
  preferMorph: boolean;
  chartBuild: "byCategory" | "bySeries" | "none";
  dimOthers: boolean;
}

export interface ComboPacingRules {
  forbidConsecutiveSameLayout: boolean;
  diagramOrBentoEveryN: number;
  preferredUpgradeSequence: Array<"chevron-process" | "bento" | "architecture" | "flow">;
  alternatingDarkLight: boolean;
}

export interface ComboPreset {
  id: ComboId;
  name: string;
  tagline: string;
  bestFor: string;
  theme: ThemeTokens;
  altDarkTheme?: ThemeTokens;
  shapeLanguage: ComboShapeLanguage;
  motionProfile: ComboMotionProfile;
  pacingRules: ComboPacingRules;
}

export const COMBO_PRESETS: Record<
  Exclude<ComboId, "editorial-serif">,
  ComboPreset
> = {
  "swiss-keynote": {
    id: "swiss-keynote",
    name: "Swiss Keynote",
    tagline: "Alabaster paper, sharp ink & Forma coral",
    bestFor: "Product launches, demos, founder decks",
    theme: {
      source: "combo:swiss-keynote",
      fontFamily: "Inter",
      colors: {
        background: "#FAF9F6",
        surface: "#FFFFFF",
        primary: "#B93220",
        accent: "#C83622",
        textPrimary: "#111214",
        textMuted: "#52555E",
      },
      typeScalePt: { display: 36, heading: 24, body: 18, bodyMin: 14, caption: 12 },
    },
    altDarkTheme: {
      source: "combo:swiss-keynote-dark",
      fontFamily: "Inter",
      colors: {
        background: "#111214",
        surface: "#1C1D22",
        primary: "#F87171",
        accent: "#E84D37",
        textPrimary: "#FAF9F6",
        textMuted: "#A1A1AA",
      },
      typeScalePt: { display: 36, heading: 24, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.083, // ~6px
      borderWidthPt: 0.75,
      borderColor: "#E7E5DF",
      accentBarHeightIn: 0.045,
      connectorStrokePt: 1.5,
      shadowStyle: "subtle",
      badgeFont: "JetBrains Mono",
    },
    motionProfile: {
      name: "executive-snappy",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "float_in",
      bodyPreset: "float_in",
      durationMs: 300,
      decel: 80000,
      staggerMs: 85,
      preferMorph: true,
      chartBuild: "byCategory",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: false,
    },
  },

  "obsidian-architect": {
    id: "obsidian-architect",
    name: "Obsidian Architect",
    tagline: "Matte black, cyan telemetry & brass accents",
    bestFor: "Technical RFCs, AI/system architecture, hackathons",
    theme: {
      source: "combo:obsidian-architect",
      fontFamily: "Inter",
      colors: {
        background: "#0E0E10",
        surface: "#18181B",
        primary: "#00E5FF",
        accent: "#C9A961",
        textPrimary: "#F4F4F5",
        textMuted: "#A1A1AA",
      },
      typeScalePt: { display: 36, heading: 24, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.055, // ~4px
      borderWidthPt: 0.75,
      borderColor: "#27272A",
      accentBarHeightIn: 0.04,
      connectorStrokePt: 1.5,
      shadowStyle: "none",
      badgeFont: "JetBrains Mono",
    },
    motionProfile: {
      name: "cinematic",
      defaultTransition: "fade",
      titleTransition: "zoom",
      headingPreset: "fade",
      bodyPreset: "fade",
      durationMs: 250,
      decel: 80000,
      staggerMs: 120,
      preferMorph: true,
      chartBuild: "bySeries",
      dimOthers: true,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 2,
      preferredUpgradeSequence: ["architecture", "bento"],
      alternatingDarkLight: false,
    },
  },

  "boardroom-editorial": {
    id: "boardroom-editorial",
    name: "Boardroom Editorial",
    tagline: "Crisp white, deep navy & muted brass",
    bestFor: "Investor updates, QBRs, executive briefings",
    theme: {
      source: "combo:boardroom-editorial",
      fontFamily: "Inter",
      colors: {
        background: "#FFFFFF",
        surface: "#F8FAFC",
        primary: "#0F172A",
        accent: "#8A621E",
        textPrimary: "#0F172A",
        textMuted: "#475569",
      },
      typeScalePt: { display: 34, heading: 24, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.055,
      borderWidthPt: 0.75,
      borderColor: "#E2E8F0",
      accentBarHeightIn: 0.035,
      connectorStrokePt: 1.25,
      shadowStyle: "none",
      badgeFont: "Inter",
    },
    motionProfile: {
      name: "data-reveal",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "appear",
      bodyPreset: "fade",
      durationMs: 220,
      decel: 80000,
      staggerMs: 100,
      preferMorph: false,
      chartBuild: "byCategory",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: false,
    },
  },

  "venture-pitch": {
    id: "venture-pitch",
    name: "Venture Pitch",
    tagline: "Alternating dark hero & crisp indigo highlights",
    bestFor: "Seed / Series A pitch decks",
    theme: {
      source: "combo:venture-pitch",
      fontFamily: "Inter",
      colors: {
        background: "#FAFAFA",
        surface: "#FFFFFF",
        primary: "#4338CA",
        accent: "#4F46E5",
        textPrimary: "#111214",
        textMuted: "#4B5563",
      },
      typeScalePt: { display: 40, heading: 26, body: 18, bodyMin: 14, caption: 12 },
    },
    altDarkTheme: {
      source: "combo:venture-pitch-dark",
      fontFamily: "Inter",
      colors: {
        background: "#111214",
        surface: "#1C1D22",
        primary: "#818CF8",
        accent: "#A5B4FC",
        textPrimary: "#FAFAFA",
        textMuted: "#A1A1AA",
      },
      typeScalePt: { display: 40, heading: 26, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.1,
      borderWidthPt: 0.75,
      borderColor: "#E4E4E7",
      accentBarHeightIn: 0.055,
      connectorStrokePt: 1.75,
      shadowStyle: "crisp",
      badgeFont: "Inter",
    },
    motionProfile: {
      name: "venture-momentum",
      defaultTransition: "zoom",
      titleTransition: "zoom",
      headingPreset: "fade",
      bodyPreset: "fly_in",
      durationMs: 220,
      decel: 80000,
      staggerMs: 120,
      preferMorph: true,
      chartBuild: "bySeries",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: true,
    },
  },

  "academic-clarity": {
    id: "academic-clarity",
    name: "Academic Clarity",
    tagline: "Warm paper, slate ink, cobalt & emerald focus",
    bestFor: "Teaching, research talks, technical explainers",
    theme: {
      source: "combo:academic-clarity",
      fontFamily: "Carlito",
      colors: {
        background: "#FCFCFA",
        surface: "#FFFFFF",
        primary: "#1D4ED8",
        accent: "#15803D",
        textPrimary: "#1E293B",
        textMuted: "#475569",
      },
      typeScalePt: { display: 34, heading: 24, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.083,
      borderWidthPt: 0.75,
      borderColor: "#CBD5E1",
      accentBarHeightIn: 0.045,
      connectorStrokePt: 1.5,
      shadowStyle: "none",
      badgeFont: "Carlito",
    },
    motionProfile: {
      name: "guided-focus",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "appear",
      bodyPreset: "stagger_bullets",
      durationMs: 220,
      decel: 80000,
      staggerMs: 140,
      preferMorph: false,
      chartBuild: "byCategory",
      dimOthers: true,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["flow", "bento"],
      alternatingDarkLight: false,
    },
  },

  "blueprint-spec": {
    id: "blueprint-spec",
    name: "Blueprint Spec",
    tagline: "Drafting paper, technical lines & cobalt ink",
    bestFor: "Engineering reviews, hardware/spec walkthroughs",
    theme: {
      source: "combo:blueprint-spec",
      fontFamily: "Arimo",
      colors: {
        background: "#F4F6F8",
        surface: "#FFFFFF",
        primary: "#1D4ED8",
        accent: "#0B132B",
        textPrimary: "#0B132B",
        textMuted: "#475569",
      },
      typeScalePt: { display: 34, heading: 22, body: 17, bodyMin: 13, caption: 11 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.028, // ~2px sharp frames
      borderWidthPt: 1.0,
      borderColor: "#CBD5E1",
      accentBarHeightIn: 0.03,
      connectorStrokePt: 1.5,
      shadowStyle: "none",
      badgeFont: "JetBrains Mono",
    },
    motionProfile: {
      name: "mechanical-wipe",
      defaultTransition: "wipe",
      titleTransition: "wipe",
      headingPreset: "wipe",
      bodyPreset: "wipe",
      durationMs: 200,
      decel: 65000,
      staggerMs: 90,
      preferMorph: false,
      chartBuild: "byCategory",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 2,
      preferredUpgradeSequence: ["architecture", "bento"],
      alternatingDarkLight: false,
    },
  },

  "minimal-story": {
    id: "minimal-story",
    name: "Minimal Story",
    tagline: "Warm sand, deep espresso & terracotta quietude",
    bestFor: "Keynotes, storytelling, brand narratives",
    theme: {
      source: "combo:minimal-story",
      fontFamily: "Inter",
      colors: {
        background: "#F7F4EF",
        surface: "#FFFFFF",
        primary: "#9A3412",
        accent: "#C2410C",
        textPrimary: "#1C1917",
        textMuted: "#57534E",
      },
      typeScalePt: { display: 38, heading: 24, body: 19, bodyMin: 15, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.083,
      borderWidthPt: 0.5,
      borderColor: "#E7E0D6",
      accentBarHeightIn: 0.035,
      connectorStrokePt: 1.25,
      shadowStyle: "subtle",
      badgeFont: "Inter",
    },
    motionProfile: {
      name: "editorial-glide",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "fade",
      bodyPreset: "fade",
      durationMs: 400,
      decel: 80000,
      staggerMs: 160,
      preferMorph: true,
      chartBuild: "byCategory",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: false,
    },
  },

  "data-warroom": {
    id: "data-warroom",
    name: "Data Warroom",
    tagline: "Cool slate, crisp graphite & live variance pills",
    bestFor: "Growth analytics, financial models, ops reviews",
    theme: {
      source: "combo:data-warroom",
      fontFamily: "Inter",
      colors: {
        background: "#F8FAFC",
        surface: "#FFFFFF",
        primary: "#0F172A",
        accent: "#047857",
        textPrimary: "#0F172A",
        textMuted: "#475569",
      },
      typeScalePt: { display: 34, heading: 22, body: 17, bodyMin: 13, caption: 11 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.055,
      borderWidthPt: 0.75,
      borderColor: "#E2E8F0",
      accentBarHeightIn: 0.04,
      connectorStrokePt: 1.5,
      shadowStyle: "none",
      badgeFont: "JetBrains Mono",
    },
    motionProfile: {
      name: "data-reveal",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "appear",
      bodyPreset: "fade",
      durationMs: 180,
      decel: 80000,
      staggerMs: 90,
      preferMorph: false,
      chartBuild: "bySeries",
      dimOthers: true,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 2,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: false,
    },
  },
};

const EXTENDED_COMBO_PRESETS: Record<"editorial-serif", ComboPreset> = {
  "editorial-serif": {
    id: "editorial-serif",
    name: "Editorial Serif",
    tagline: "Warm alabaster, IBM Plex Serif headlines & IBM Plex Sans body",
    bestFor: "Executive board narratives, editorial briefings, investor letters",
    theme: {
      source: "combo:editorial-serif",
      fontFamily: "IBM Plex Sans",
      fontFamilyDisplay: "IBM Plex Serif",
      fontFamilyMono: "IBM Plex Mono",
      colors: {
        background: "#FAF9F6",
        surface: "#FFFFFF",
        primary: "#B93220",
        accent: "#C83622",
        accentText: "#B93220",
        textPrimary: "#111214",
        textMuted: "#52555E",
        border: "#E5E1D8",
      },
      typeScalePt: { display: 96, heading: 40, kpi: 48, body: 18, bodyMin: 14, caption: 12 },
    },
    altDarkTheme: {
      source: "combo:editorial-serif-dark",
      fontFamily: "IBM Plex Sans",
      fontFamilyDisplay: "IBM Plex Serif",
      fontFamilyMono: "IBM Plex Mono",
      colors: {
        background: "#111214",
        surface: "#1B1C20",
        primary: "#E84D37",
        accent: "#E84D37",
        accentText: "#F87171",
        textPrimary: "#FAF9F6",
        textMuted: "#A1A1AA",
        border: "#2E3038",
      },
      typeScalePt: { display: 96, heading: 40, kpi: 48, body: 18, bodyMin: 14, caption: 12 },
    },
    shapeLanguage: {
      cardRadiusIn: 0.055,
      borderWidthPt: 0.75,
      borderColor: "#E5E1D8",
      accentBarHeightIn: 0.045,
      connectorStrokePt: 1.5,
      shadowStyle: "subtle",
      badgeFont: "IBM Plex Mono",
    },
    motionProfile: {
      name: "editorial-glide",
      defaultTransition: "fade",
      titleTransition: "fade",
      headingPreset: "float_in",
      bodyPreset: "float_in",
      durationMs: 300,
      decel: 80000,
      staggerMs: 85,
      preferMorph: true,
      chartBuild: "byCategory",
      dimOthers: false,
    },
    pacingRules: {
      forbidConsecutiveSameLayout: true,
      diagramOrBentoEveryN: 3,
      preferredUpgradeSequence: ["bento", "chevron-process"],
      alternatingDarkLight: true,
    },
  },
};

const customComboRegistry = new Map<string, ComboPreset>();

export function registerCustomCombo(preset: ComboPreset): void {
  customComboRegistry.set(preset.id, preset);
}

/** Returns the 8 core v0.2 presets (+ any registered custom combos). */
export function listAllCombos(): ComboPreset[] {
  return [...Object.values(COMBO_PRESETS), ...customComboRegistry.values()];
}

/** Returns all v0.2 + v0.4 extended combo presets. */
export function listExtendedCombos(): ComboPreset[] {
  return [
    ...Object.values(COMBO_PRESETS),
    ...Object.values(EXTENDED_COMBO_PRESETS),
    ...customComboRegistry.values(),
  ];
}

export function getComboPreset(comboId?: string): ComboPreset {
  if (!comboId) return COMBO_PRESETS["swiss-keynote"];
  const key = comboId.trim().toLowerCase();
  if (key in COMBO_PRESETS) {
    return COMBO_PRESETS[key as Exclude<ComboId, "editorial-serif">];
  }
  if (key in EXTENDED_COMBO_PRESETS) {
    return EXTENDED_COMBO_PRESETS[key as "editorial-serif"];
  }
  const custom = customComboRegistry.get(key);
  if (custom) return custom;

  // Fuzzy alias match so slight variations never throw unnecessarily
  const byPartial = listExtendedCombos().find(
    (c) => c.id.includes(key) || c.name.toLowerCase().includes(key),
  );
  return byPartial ?? COMBO_PRESETS["swiss-keynote"];
}

export function getSlideThemeForCombo(
  combo: ComboPreset,
  slideIndex: number,
  isHero = false,
  options?: { surfaceMode?: "light" | "dark"; autoDarkPacing?: boolean; archetype?: string },
): ThemeTokens {
  if (options?.surfaceMode === "light") {
    return combo.theme;
  }
  if (options?.surfaceMode === "dark") {
    if (combo.altDarkTheme) return combo.altDarkTheme;
    return {
      ...combo.theme,
      source: `${combo.theme.source}-dark`,
      colors: {
        ...combo.theme.colors,
        background: "#111214",
        surface: "#1B1C20",
        textPrimary: "#FAF9F6",
        textMuted: "#A1A1AA",
        border: "#2E3038",
      },
    };
  }
  const useAutoDark = options?.autoDarkPacing ?? combo.pacingRules.alternatingDarkLight;
  if (useAutoDark && combo.altDarkTheme) {
    const isPacedDark =
      isHero ||
      slideIndex === 0 ||
      options?.archetype === "quote" ||
      (slideIndex > 0 && slideIndex % 3 === 0);
    if (isPacedDark) {
      return combo.altDarkTheme;
    }
  }
  return combo.theme;
}

function defaultTargetForSlide(slide: NativeSlide): string {
  switch (slide.archetype) {
    case "title":
      return "title";
    case "quote":
      return "quote";
    case "agenda":
      return "items";
    case "metric-cards":
      return "cards";
    case "comparison":
      return "table";
    case "timeline":
      return "milestones";
    case "chart-takeaway":
      return "chart";
    case "two-column":
      return "left";
    case "bento":
    case "canvas":
      return "blocks";
    case "diagram":
      return "nodes";
  }
}

export function buildComboMotionForSlide(slide: NativeSlide, combo: ComboPreset): SlideMotion {
  const mp = combo.motionProfile;
  const transition: SlideTransition =
    slide.morphFrom && mp.preferMorph
      ? "morph"
      : slide.archetype === "title"
        ? mp.titleTransition
        : mp.defaultTransition;

  if (slide.archetype === "title") {
    return {
      transition,
      steps: [
        {
          target: "title",
          preset: mp.headingPreset,
          trigger: "with-previous",
          durationMs: mp.durationMs,
        },
        ...(typeof slide.slots.subtitle === "string" && slide.slots.subtitle
          ? [
              {
                target: "subtitle",
                preset: mp.bodyPreset,
                trigger: "after-previous" as const,
                durationMs: mp.durationMs,
              },
            ]
          : []),
      ],
    };
  }

  if (slide.archetype === "quote") {
    return {
      transition,
      steps: [
        {
          target: "quote",
          preset: mp.headingPreset,
          trigger: "with-previous",
          durationMs: mp.durationMs,
        },
        {
          target: "attribution",
          preset: "fade",
          trigger: "after-previous",
          durationMs: 260,
          delayMs: 80,
        },
      ],
    };
  }

  const bodyTarget = defaultTargetForSlide(slide);
  const steps: SlideMotion["steps"] = [
    {
      target: "heading",
      preset: mp.headingPreset,
      trigger: "with-previous",
      durationMs: mp.durationMs,
    },
    {
      target: bodyTarget,
      preset: mp.bodyPreset,
      trigger: "stagger",
      durationMs: mp.durationMs,
      delayMs: mp.staggerMs,
    },
  ];

  if (slide.archetype === "diagram") {
    steps.push({
      target: "edges",
      preset: "wipe",
      trigger: "after-previous",
      durationMs: 220,
      delayMs: 40,
    });
  }

  return {
    transition,
    steps,
  };
}

/**
 * Non-destructively applies a Combo Preset across all unlocked `native` slides,
 * preserving `lockedByHuman` and `passthrough` slides 100% intact.
 */
function normalizeThemeOverrides(
  overrides?: Partial<ThemeTokens> & Record<string, unknown>,
): Partial<ThemeTokens> | undefined {
  if (!overrides) return undefined;
  const rawColors = (overrides.colors ?? {}) as Record<string, unknown>;
  const colors: Record<string, unknown> = { ...rawColors };
  if (typeof colors.ink === "string" && !colors.textPrimary) colors.textPrimary = colors.ink;
  if (typeof colors.muted === "string" && !colors.textMuted) colors.textMuted = colors.muted;
  if (typeof colors.card === "string" && !colors.surface) colors.surface = colors.card;
  delete colors.ink;
  delete colors.muted;
  delete colors.card;

  const rawScale = (overrides.typeScalePt ?? {}) as Record<string, unknown>;
  const typeScalePt: Record<string, unknown> = { ...rawScale };
  if (typeof typeScalePt.hero === "number" && typeScalePt.display === undefined) {
    typeScalePt.display = typeScalePt.hero;
  }
  if (typeof typeScalePt.cover === "number" && typeScalePt.display === undefined) {
    typeScalePt.display = typeScalePt.cover;
  }
  if (typeof typeScalePt.title === "number" && typeScalePt.heading === undefined) {
    typeScalePt.heading = typeScalePt.title;
  }
  if (typeof typeScalePt.metric === "number" && typeScalePt.kpi === undefined) {
    typeScalePt.kpi = typeScalePt.metric;
  }
  if (typeof typeScalePt.eyebrow === "number" && typeScalePt.caption === undefined) {
    typeScalePt.caption = typeScalePt.eyebrow;
  }
  delete typeScalePt.hero;
  delete typeScalePt.cover;
  delete typeScalePt.title;
  delete typeScalePt.metric;
  delete typeScalePt.eyebrow;

  return {
    ...overrides,
    colors: colors as ThemeTokens["colors"],
    typeScalePt: typeScalePt as ThemeTokens["typeScalePt"],
  };
}

export function applyComboToDeck(
  deck: DeckDocument,
  comboId: string,
  options?: { themeOverrides?: Partial<ThemeTokens> },
): { updatedSlides: number; skippedLocked: number; combo: ComboPreset } {
  const combo = getComboPreset(comboId);
  const previousTheme = structuredClone(deck.theme);
  const previousStyleVersion = deck.styleVersion;

  // Snapshot resolved visual tokens on any locked native slide BEFORE altering deck.theme
  // so subsequent combo changes never mutate locked slides' resolved palette or typography.
  for (const slide of deck.slides) {
    if (slide.mode === "native" && slide.lockedByHuman && !slide.lockedTheme) {
      slide.lockedTheme = structuredClone(previousTheme);
      slide.lockedStyleVersion = previousStyleVersion;
    }
  }

  const rawOverrideInput =
    options?.themeOverrides !== undefined
      ? options.themeOverrides
      : deck.themeOverrides;
  const normOverrides = normalizeThemeOverrides(
    rawOverrideInput as (Partial<ThemeTokens> & Record<string, unknown>) | undefined,
  );
  const hasOverrides = Boolean(normOverrides) && Object.keys(normOverrides ?? {}).length > 0;
  if (hasOverrides) {
    deck.themeOverrides = structuredClone(normOverrides);
  } else if (options && "themeOverrides" in options) {
    delete deck.themeOverrides;
  }

  const { colors: overrideColors, typeScalePt: overrideScale, ...restOverrides } = normOverrides ?? {};
  const mergedColors: ThemeTokens["colors"] = {
    ...combo.theme.colors,
    ...(overrideColors ?? {}),
  };
  deck.combo = combo.id;
  deck.theme = structuredClone({
    ...combo.theme,
    ...restOverrides,
    colors: mergedColors,
    typeScalePt: {
      ...combo.theme.typeScalePt,
      ...(overrideScale ?? {}),
    },
    // An overridden deck owns its theme: `compileNativeSlide` must not swap it
    // back to the combo preset (v0.2 silently discarded `themeOverrides`).
    ...(hasOverrides ? { source: `combo:${combo.id}+custom` } : {}),
  });

  let updatedSlides = 0;
  let skippedLocked = 0;

  for (const slide of deck.slides) {
    if (slide.lockedByHuman || slide.mode === "passthrough") {
      skippedLocked++;
      continue;
    }
    slide.combo = combo.id;
    slide.motion = buildComboMotionForSlide(slide, combo);
    updatedSlides++;
  }

  return { updatedSlides, skippedLocked, combo };
}

/**
 * Deck-Level Variety Enforcer:
 * Prevents consecutive identical layouts (for unlocked native slides) and upgrades
 * flat 2-column / agenda streaks into structured `chevron-process` diagram or `bento`
 * layouts matching the active Combo's pacing grammar.
 */
export function enforceDeckVariety(
  deck: DeckDocument,
  combo: ComboPreset,
): Array<{ slideId: string; from: string; to: string }> {
  const upgrades: Array<{ slideId: string; from: string; to: string }> = [];
  if (!combo.pacingRules.forbidConsecutiveSameLayout) return upgrades;

  const slides = deck.slides;
  let consecutiveTwoColOrAgenda = 0;

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    if (s.mode !== "native" || s.lockedByHuman) {
      consecutiveTwoColOrAgenda = 0;
      continue;
    }

    const prev = i > 0 ? slides[i - 1] : undefined;
    const sameAsPrev =
      prev && prev.mode === "native" && prev.archetype === s.archetype && s.archetype !== "bento" && s.archetype !== "diagram";

    if (s.archetype === "two-column" || s.archetype === "agenda") {
      consecutiveTwoColOrAgenda++;
    } else {
      consecutiveTwoColOrAgenda = 0;
    }

    if (sameAsPrev || consecutiveTwoColOrAgenda >= 3) {
      if (s.archetype === "agenda") {
        const slots = s.slots as {
          heading: string;
          items: Array<{ title: string; description?: string }>;
        };
        if (slots.items.length >= 2 && slots.items.length <= 5) {
          s.archetype = "diagram";
          s.slots = {
            heading: slots.heading,
            diagramType: "chevron-process",
            nodes: slots.items.map((it, idx) => ({
              id: `n${idx + 1}`,
              label: it.title,
              sublabel: it.description,
            })),
            edges: slots.items.slice(0, -1).map((_, idx) => ({
              from: `n${idx + 1}`,
              to: `n${idx + 2}`,
            })),
          };
          s.motion = buildComboMotionForSlide(s, combo);
          upgrades.push({ slideId: s.id, from: "agenda", to: "diagram:chevron-process" });
          consecutiveTwoColOrAgenda = 0;
          continue;
        }
      }

      if (s.archetype === "two-column") {
        const slots = s.slots as {
          heading: string;
          left: { title?: string; body?: string; bullets?: string[] };
          right: { title?: string; body?: string; bullets?: string[] };
        };
        s.archetype = "bento";
        s.slots = {
          heading: slots.heading,
          blocks: [
            {
              colSpan: 6,
              rowSpan: 2,
              kind: "bullets",
              title: slots.left.title ?? "Overview",
              items: slots.left.bullets ?? (slots.left.body ? [slots.left.body] : []),
            },
            {
              colSpan: 6,
              rowSpan: 2,
              kind: "callout",
              title: slots.right.title ?? "Highlights",
              items: slots.right.bullets ?? (slots.right.body ? [slots.right.body] : []),
            },
          ],
        };
        s.motion = buildComboMotionForSlide(s, combo);
        upgrades.push({ slideId: s.id, from: "two-column", to: "bento" });
        consecutiveTwoColOrAgenda = 0;
      }
    }
  }

  return upgrades;
}
