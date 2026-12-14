import type { Font as OpentypeFont } from "opentype.js";
import { getFontForFace, resetFontSubstitutions } from "../shared/fonts.js";
import {
  compileNativeSlide,
  type CompiledElement,
  type CompiledSlide,
  type CompiledTextElement,
} from "./archetypes.js";
import { contrastRatio, type ContrastAdjustment } from "./contrast.js";
import { ARCHETYPE_DESCRIPTIONS, type DeckDocument, type NativeSlide } from "./schema.js";

export { contrastRatio, type ContrastAdjustment };

export interface LintError {
  slideId: string;
  slot: string;
  reason: string;
  maxChars?: number;
  maxLines?: number;
  actualLines?: number;
}

export interface LintWarning {
  slideId: string;
  slot: string;
  message: string;
  fromPt?: number;
  toPt?: number;
  maxChars?: number;
  overBy?: number;
}

export interface LintResult {
  ok: boolean;
  errors: LintError[];
  warnings: LintWarning[];
  compiledSlides: Map<string, CompiledSlide>;
  /** Accent colours the unified WCAG guard stepped, per slide/slot. */
  contrastAdjustments: ContrastAdjustment[];
}

const PT_TO_IN = 1 / 72;
const CELL_PAD_H_IN = 0.2; // 0.1 in per side
const CELL_PAD_V_IN = 0.12;
const VERTICAL_SAFETY_BUFFER = 1.14; // 14% safety buffer

const wordWidthCache = new Map<string, number>();

function getWordWidthIn(font: OpentypeFont, fontKey: string, word: string, fontSizePt: number): number {
  const key = `${fontKey}:${fontSizePt}:${word}`;
  const cached = wordWidthCache.get(key);
  if (cached !== undefined) return cached;
  const w = font.getAdvanceWidth(word, fontSizePt) * PT_TO_IN;
  if (wordWidthCache.size > 8000) wordWidthCache.clear();
  wordWidthCache.set(key, w);
  return w;
}

export function preloadLinterFonts(fontsDir?: string): string[] {
  const loaded: string[] = [];
  for (const face of ["Carlito", "Arimo", "Inter"] as const) {
    for (const bold of [false, true]) {
      getFontForFace(face, bold, fontsDir);
      loaded.push(`${face}-${bold ? "Bold" : "Regular"}`);
    }
  }
  return loaded;
}

interface TextMeasurement {
  heightIn: number;
  totalChars: number;
  lineCount: number;
  maxLinesFit: number;
  firstOverflowLineText?: string;
}

function measureTextHeightIn(
  el: CompiledTextElement,
  fontSizePt: number,
  lineSpacing: number,
  availH: number,
  fontsDir?: string,
): TextMeasurement {
  const fontFace =
    el.fontFace === "Arimo" ||
    el.fontFace === "Inter" ||
    el.fontFace === "Inter Tight" ||
    el.fontFace === "IBM Plex Mono" ||
    el.fontFace === "IBM Plex Serif" ||
    el.fontFace === "IBM Plex Sans"
      ? el.fontFace
      : "Carlito";
  const padH = el.marginIn ? el.marginIn[1] + el.marginIn[3] : CELL_PAD_H_IN;
  const availW = Math.max(0.4, el.w - padH);

  const lines: string[] = [];
  let lineHeights: number[] = [];
  let totalChars = 0;

  for (const run of el.runs) {
    totalChars += run.text.length;
    const isBold = Boolean(run.bold ?? el.bold);
    const activePt = run.fontSizePt ?? fontSizePt;
    const runLineH = activePt * PT_TO_IN * lineSpacing * VERTICAL_SAFETY_BUFFER;
    const font = getFontForFace(fontFace, isBold, fontsDir);
    const fontKey = `${fontFace}-${isBold ? "B" : "R"}`;
    const spaceWidthIn = getWordWidthIn(font, fontKey, " ", activePt);
    const paragraphs = run.text.split("\n");

    for (const para of paragraphs) {
      const prefixW = run.bullet ? 0.25 : 0;
      const maxLineW = Math.max(0.3, availW - prefixW);
      const words = para.split(/\s+/).filter(Boolean);

      if (words.length === 0) {
        lines.push("");
        lineHeights.push(runLineH);
        continue;
      }

      let currentW = 0;
      let currentLineWords: string[] = [];

      for (const word of words) {
        const wordW = getWordWidthIn(font, fontKey, word, activePt);
        if (currentW === 0) {
          if (wordW > maxLineW) {
            const extraLines = Math.floor(wordW / maxLineW);
            for (let k = 0; k < extraLines; k++) {
              lines.push(word);
              lineHeights.push(runLineH);
            }
            currentW = wordW - extraLines * maxLineW;
            currentLineWords = [word];
          } else {
            currentW = wordW;
            currentLineWords = [word];
          }
        } else if (currentW + spaceWidthIn + wordW <= maxLineW) {
          currentW += spaceWidthIn + wordW;
          currentLineWords.push(word);
        } else {
          lines.push(currentLineWords.join(" "));
          lineHeights.push(runLineH);
          currentW = wordW;
          currentLineWords = [word];
        }
      }
      if (currentLineWords.length > 0) {
        lines.push(currentLineWords.join(" "));
        lineHeights.push(runLineH);
      }
    }
  }

  const lineCount = lines.length;
  const heightIn = lineHeights.reduce((acc, h) => acc + h, 0);
  const nominalLineH = fontSizePt * PT_TO_IN * lineSpacing * VERTICAL_SAFETY_BUFFER;
  const maxLinesFit = Math.max(1, Math.floor(availH / Math.max(0.01, nominalLineH)));
  const firstOverflowLineText = lineCount > maxLinesFit ? lines[maxLinesFit] : undefined;
  return { heightIn, totalChars, lineCount, maxLinesFit, firstOverflowLineText };
}

function boxesOverlap(a: CompiledElement, b: CompiledElement): boolean {
  const eps = 0.02;
  return !(
    a.x + a.w - eps <= b.x ||
    b.x + b.w - eps <= a.x ||
    a.y + a.h - eps <= b.y ||
    b.y + b.h - eps <= a.y
  );
}

function countMatchingElements(compiled: CompiledSlide, target: string): number {
  const slideId = compiled.slideId;
  const exactPrefix = `forma_${slideId}_${target}`;
  return compiled.elements.filter((el) => {
    if (target === "all") return true;
    if (el.name === target || el.name === exactPrefix || el.targetGroup === target) return true;
    if (target === "cards" && el.name.startsWith(`forma_${slideId}_card`)) return true;
    if (target === "items" && el.name.startsWith(`forma_${slideId}_item_`)) return true;
    if (target === "milestones" && el.name.startsWith(`forma_${slideId}_milestone_`)) return true;
    if (target === "left" && el.name.startsWith(`forma_${slideId}_left`)) return true;
    if (target === "right" && el.name.startsWith(`forma_${slideId}_right`)) return true;
    if (target === "takeaways" && el.name.startsWith(`forma_${slideId}_takeaways`)) return true;
    if (target === "blocks" && (el.name.startsWith(`forma_${slideId}_bento_`) || el.name.startsWith(`forma_${slideId}_canvas_`))) return true;
    if (target === "nodes" && (el.name.startsWith(`forma_${slideId}_node_`) || el.targetGroup === "nodes")) return true;
    if (target === "edges" && (el.name.startsWith(`forma_${slideId}_edge_`) || el.targetGroup === "edges")) return true;
    return false;
  }).length;
}

export function lintSlide(
  slide: NativeSlide,
  deck: DeckDocument,
  options?: {
    fontsDir?: string;
    slideIndex?: number;
    /** Skip text-fit measurement on unresolved `{{links.*}}` placeholders. */
    suppressLinkPlaceholders?: boolean;
    /** Step below-threshold text colours and report them instead of failing. */
    autoHealContrast?: boolean;
  },
): {
  errors: LintError[];
  warnings: LintWarning[];
  compiled: CompiledSlide;
  contrastAdjustments: ContrastAdjustment[];
} {
  const contrastAdjustments: ContrastAdjustment[] = [];
  const compiled = compileNativeSlide(slide, deck.theme, {
    comboId: slide.combo ?? deck.combo,
    slideIndex: options?.slideIndex,
    totalSlides: deck.slides.length,
    deckTitle: deck.meta.title,
    styleVersion: deck.styleVersion,
    autoDarkPacing: deck.autoDarkPacing,
    contrastLog: contrastAdjustments,
    autoHealContrast: options?.autoHealContrast === true,
  });
  const errors: LintError[] = [];
  const warnings: LintWarning[] = [];

  // 0. Reject overlapping 12-col canvas blocks before element checks
  if (slide.archetype === "canvas") {
    const blocks = (slide.slots as { blocks?: Array<{ id?: string; col: number; row: number; colSpan: number; rowSpan: number }> }).blocks ?? [];
    for (let i = 0; i < blocks.length; i++) {
      const a = blocks[i];
      if (a.col < 1 || a.col + a.colSpan - 1 > 12 || a.row < 1 || a.row + a.rowSpan - 1 > 6) {
        errors.push({
          slideId: slide.id,
          slot: `blocks[${i}]`,
          reason: `Canvas block "${a.id ?? `#${i + 1}`}" out of 12x6 grid bounds (col=${a.col}+${a.colSpan}, row=${a.row}+${a.rowSpan})`,
        });
      }
      for (let j = i + 1; j < blocks.length; j++) {
        const b = blocks[j];
        const overlapX = a.col <= b.col + b.colSpan - 1 && b.col <= a.col + a.colSpan - 1;
        const overlapY = a.row <= b.row + b.rowSpan - 1 && b.row <= a.row + a.rowSpan - 1;
        if (overlapX && overlapY) {
          errors.push({
            slideId: slide.id,
            slot: `blocks[${i}]`,
            reason: `Canvas block "${a.id ?? `#${i + 1}`}" overlaps "${b.id ?? `#${j + 1}`}" on 12x6 grid`,
          });
        }
      }
    }
  }

  for (const el of compiled.elements) {
    if (el.kind !== "text") continue;

    // 1. WCAG contrast check (strict >=4.5:1 across all text sizes in editorial mode)
    const minRatio = deck.styleVersion === "editorial" ? 4.5 : el.fontSizePt >= 24 ? 3.0 : 4.5;
    const ratio = contrastRatio(el.color, el.bgColor);
    if (ratio < minRatio) {
      errors.push({
        slideId: slide.id,
        slot: el.slotPath,
        reason: `WCAG contrast ratio ${ratio.toFixed(2)}:1 between ${el.color} and ${el.bgColor} is below required ${minRatio}:1`,
      });
    }

    // 2. 3-tier text fit measurement
    // An unresolved `{{links.*}}` placeholder is not the text that ships: the
    // authoritative lint runs once, on the link-resolved deck. Measuring it here
    // only produced a false-positive warning stream.
    if (
      options?.suppressLinkPlaceholders &&
      el.runs.some((run) => run.text.includes("{{links."))
    ) {
      continue;
    }

    const padV = slide.layoutHints?.padTight ? 0.06 : CELL_PAD_V_IN;
    const availH = Math.max(0.25, el.h - padV);
    const baseSpacing = slide.layoutHints?.lineSpacing ?? el.lineSpacingMultiple ?? 1.18;
    const tier1 = measureTextHeightIn(el, el.fontSizePt, baseSpacing, availH, options?.fontsDir);

    if (tier1.heightIn <= availH) {
      continue;
    }

    const tier2Font = el.minFontSizePt ?? deck.theme.typeScalePt.bodyMin;
    const tier2Spacing = Math.min(baseSpacing, 1.08);

    if (tier2Font < el.fontSizePt) {
      const tier2 = measureTextHeightIn(el, tier2Font, tier2Spacing, availH, options?.fontsDir);
      if (tier2.heightIn <= availH) {
        const fromPt = el.fontSizePt;
        const approxBudget = Math.max(12, Math.floor(tier1.totalChars * (availH / Math.max(tier1.heightIn, 0.01)) * 0.92));
        el.fontSizePt = tier2Font;
        el.lineSpacingMultiple = tier2Spacing;
        warnings.push({
          slideId: slide.id,
          slot: el.slotPath,
          message: `Auto-fitted from ${fromPt}pt to ${tier2Font}pt (Tier 2)`,
          fromPt,
          toPt: tier2Font,
          maxChars: approxBudget,
          overBy: Math.max(0, tier1.totalChars - approxBudget),
        });
        continue;
      }
    }

    // Tier 3: reject with exact line + character budget and offending line preview
    const refMeasure =
      tier2Font < el.fontSizePt
        ? measureTextHeightIn(el, tier2Font, tier2Spacing, availH, options?.fontsDir)
        : tier1;
    const fitRatio = availH / Math.max(refMeasure.heightIn, 0.01);
    const maxChars = Math.max(12, Math.floor(refMeasure.totalChars * fitRatio * 0.92));
    const overBy = Math.max(1, refMeasure.totalChars - maxChars);
    const overflowPreview = refMeasure.firstOverflowLineText
      ? `; overflows at line ${refMeasure.maxLinesFit + 1}: "${refMeasure.firstOverflowLineText.slice(0, 48)}"`
      : "";

    errors.push({
      slideId: slide.id,
      slot: el.slotPath,
      reason: `Slide ${slide.id} slot "${el.slotPath}" uses ${refMeasure.lineCount} lines at ${tier2Font}pt (max ${refMeasure.maxLinesFit} lines, ~${maxChars} chars; over by ~${overBy} chars)${overflowPreview}`,
      maxChars,
      maxLines: refMeasure.maxLinesFit,
      actualLines: refMeasure.lineCount,
    });
  }

  // 3. Check sibling foreground element overlaps (text/table/chart/svg)
  const fgElements = compiled.elements.filter((e) => e.kind !== "rect" && e.kind !== "connector");
  const isOwnVectorLabel = (a: { kind: string; name: string }, b: { kind: string; name: string }): boolean =>
    (a.kind === "svg" && b.kind === "text" && b.name.startsWith(a.name.replace(/_svg$/, "_txt_"))) ||
    (b.kind === "svg" && a.kind === "text" && a.name.startsWith(b.name.replace(/_svg$/, "_txt_")));
  for (let i = 0; i < fgElements.length; i++) {
    for (let j = i + 1; j < fgElements.length; j++) {
      if (isOwnVectorLabel(fgElements[i], fgElements[j])) continue;
      if (boxesOverlap(fgElements[i], fgElements[j])) {
        errors.push({
          slideId: slide.id,
          slot: fgElements[i].name,
          reason: `Bounding box collision between ${fgElements[i].name} and ${fgElements[j].name}`,
        });
      }
    }
  }

  // 4. Validate motion targets so typos fail loudly instead of producing silent no-op animations
  if (slide.motion && slide.motion.steps.length > 0) {
    const validTargets = ARCHETYPE_DESCRIPTIONS[slide.archetype].validTargets;
    for (const step of slide.motion.steps) {
      const matched = countMatchingElements(compiled, step.target);
      if (matched === 0) {
        errors.push({
          slideId: slide.id,
          slot: `motion.steps(${step.target})`,
          reason: `Motion target "${step.target}" matched 0 shapes on "${slide.archetype}"; valid targets: ${validTargets.join(", ")}`,
        });
      }
    }
  }

  return { errors, warnings, compiled, contrastAdjustments };
}

export function lintDeck(
  deck: DeckDocument,
  options?: { fontsDir?: string; suppressLinkPlaceholders?: boolean; autoHealContrast?: boolean },
): LintResult {
  resetFontSubstitutions();
  const errors: LintError[] = [];
  const warnings: LintWarning[] = [];
  const contrastAdjustments: ContrastAdjustment[] = [];
  const compiledSlides = new Map<string, CompiledSlide>();

  for (let i = 0; i < deck.slides.length; i++) {
    const slide = deck.slides[i];
    if (slide.mode === "passthrough") continue;
    const res = lintSlide(slide, deck, { ...options, slideIndex: i });
    errors.push(...res.errors);
    warnings.push(...res.warnings);
    contrastAdjustments.push(...res.contrastAdjustments);
    compiledSlides.set(slide.id, res.compiled);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    compiledSlides,
    contrastAdjustments,
  };
}
