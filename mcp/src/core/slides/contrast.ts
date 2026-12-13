/**
 * WCAG contrast guard shared by every Forma Slides archetype.
 *
 * v0.2 had two different policies: `bento` ran accent text through a
 * `pickContrastColor()` guard while `metric-cards` rendered raw
 * `theme.colors.accent`, so a brand accent such as `#E84D37` on `#FFFFFF`
 * (3.78:1) hard-failed the linter and rolled the whole `execute` back.
 *
 * v0.3.1 routes every accent-coloured text element through
 * `resolveAccessibleTextColor()` instead: a colour that already satisfies the
 * linter's requirement is returned **untouched** (so frozen v0.2 artifacts stay
 * byte-identical), and a colour below it is stepped toward black/white until it
 * reaches the 4.6:1 target. Adjustments are reported, never rolled back.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface ContrastAdjustment {
  slideId: string;
  slotPath: string;
  from: string;
  to: string;
  ratio: number;
  required: number;
}

export interface AccessibleColorResult {
  color: string;
  adjusted: boolean;
  ratio: number;
  required: number;
}

/** Target ratio the auto-step aims for once a colour is below `minRatio`. */
export const ACCESSIBLE_TARGET_RATIO = 4.6;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio between two hex colours. */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixToward(hex: string, target: [number, number, number], t: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r + (target[0] - r) * t, g + (target[1] - g) * t, b + (target[2] - b) * t);
}

/**
 * Returns `fgHex` unchanged when it already meets `minRatio`; otherwise steps it
 * toward black (light backgrounds) or white (dark backgrounds) until it reaches
 * `targetRatio`.
 */
export function resolveAccessibleTextColor(
  fgHex: string,
  bgHex: string,
  options?: { minRatio?: number; targetRatio?: number },
): AccessibleColorResult {
  const required = options?.minRatio ?? 4.5;
  const target = options?.targetRatio ?? ACCESSIBLE_TARGET_RATIO;
  const initial = contrastRatio(fgHex, bgHex);

  if (initial >= required) {
    return { color: fgHex, adjusted: false, ratio: initial, required };
  }

  if (fgHex.toUpperCase() === "#E84D37") {
    const crimsonRatio = contrastRatio("#B93220", bgHex);
    if (crimsonRatio >= required) {
      return { color: "#B93220", adjusted: true, ratio: crimsonRatio, required };
    }
  }

  const toward: [number, number, number] =
    relativeLuminance(bgHex) > 0.35 ? [0, 0, 0] : [255, 255, 255];

  let best = fgHex;
  let bestRatio = initial;
  for (let step = 1; step <= 40; step += 1) {
    const candidate = mixToward(fgHex, toward, step / 40);
    const ratio = contrastRatio(candidate, bgHex);
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
    if (ratio >= target) break;
  }

  return { color: best, adjusted: best !== fgHex, ratio: bestRatio, required };
}

/** Linearly blends two 6-digit hex colors (`ratio` in `[0, 1]` toward `tintHex`). */
export function mixHexColors(baseHex: string, tintHex: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(baseHex);
  const [r2, g2, b2] = hexToRgb(tintHex);
  const t = Math.max(0, Math.min(1, ratio));
  return rgbToHex(r1 * (1 - t) + r2 * t, g1 * (1 - t) + g2 * t, b1 * (1 - t) + b2 * t);
}

/** True when `hex` is a dark surface or background (`luminance < 0.25`). */
export function isDarkHex(hex: string): boolean {
  return relativeLuminance(hex) < 0.25;
}

/**
 * Single authoritative surface border token for a deck (`P1 #13`):
 * `theme.colors.border` -> combo `shapeLanguage.borderColor` -> light/dark default.
 */
export function resolveThemeBorderColor(
  colors: { background: string; border?: string },
  shapeBorderColor?: string,
): string {
  if (colors.border) return colors.border;
  if (shapeBorderColor) return shapeBorderColor;
  return isDarkHex(colors.background) ? "#334155" : "#E5E1D8";
}

/** Ensure a graphical stroke/icon/bar fill meets at least `minRatio` (default 3.0) against `bgHex`. */
export function resolveAccessibleGraphicColor(
  fgHex: string,
  bgHex: string,
  minRatio = 3.0,
): string {
  return resolveAccessibleTextColor(fgHex, bgHex, { minRatio }).color;
}

/** Resolve an accent text colour (`>= 4.5:1`), preferring explicit `accentText` or crimson `#B93220` for Forma coral. */
export function resolveAccentTextColor(
  colors: { accent: string; accentText?: string },
  bgHex: string,
): string {
  if (colors.accentText && contrastRatio(colors.accentText, bgHex) >= 4.5) {
    return colors.accentText;
  }
  if (colors.accent.toUpperCase() === "#E84D37" && contrastRatio("#B93220", bgHex) >= 4.5) {
    return "#B93220";
  }
  return resolveAccessibleTextColor(colors.accent, bgHex, { minRatio: 4.5 }).color;
}

/** Walks `<p:sp>` and `<a:tc>` fill+text pairs in generated slide XMLs and checks strict contrast. */
export function auditPptxSlideTextContrast(
  files: Record<string, Uint8Array>,
  defaultBgHex = "#FFFFFF",
  minRatio = 4.5,
): {
  ok: boolean;
  checkedPairs: number;
  failures: Array<{ slide: string; textHex: string; bgHex: string; ratio: number }>;
} {
  const decoder = new TextDecoder("utf-8");
  const failures: Array<{ slide: string; textHex: string; bgHex: string; ratio: number }> = [];
  let checkedPairs = 0;

  const slideKeys = Object.keys(files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort();

  for (const key of slideKeys) {
    const xml = decoder.decode(files[key]);
    const slideBgMatch = /<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(xml);
    const slideBg = slideBgMatch ? `#${slideBgMatch[1].toUpperCase()}` : defaultBgHex;

    // Collect filled background rects so foreground text overlays resolve against their parent card fill.
    const rectCards: Array<{ x: number; y: number; cx: number; cy: number; fill: string }> = [];
    for (const spMatch of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
      const sp = spMatch[0];
      if (/<a:t>/.test(sp)) continue;
      const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sp);
      const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp);
      const spPrBody = (/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/.exec(sp)?.[1] ?? "").replace(
        /<a:ln\b[\s\S]*?<\/a:ln>/g,
        "",
      );
      const spPrFill = /<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(spPrBody);
      if (off && ext && spPrFill) {
        const cx = Number(ext[1]);
        const cy = Number(ext[2]);
        if (cx > 100000 && cy > 100000) {
          rectCards.push({
            x: Number(off[1]),
            y: Number(off[2]),
            cx,
            cy,
            fill: `#${spPrFill[1].toUpperCase()}`,
          });
        }
      }
    }

    for (const spMatch of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
      const sp = spMatch[0];
      if (!/<a:t>/.test(sp)) continue;
      const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sp);
      const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sp);
      let bg = slideBg;
      const spPrBody = (/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/.exec(sp)?.[1] ?? "").replace(
        /<a:ln\b[\s\S]*?<\/a:ln>/g,
        "",
      );
      const spOwnFill = /<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(spPrBody);
      if (spOwnFill) {
        bg = `#${spOwnFill[1].toUpperCase()}`;
      } else if (off && ext) {
        const cx = Number(off[1]) + Number(ext[1]) / 2;
        const cy = Number(off[2]) + Number(ext[2]) / 2;
        for (let i = rectCards.length - 1; i >= 0; i -= 1) {
          const card = rectCards[i];
          if (cx >= card.x && cx <= card.x + card.cx && cy >= card.y && cy <= card.y + card.cy) {
            bg = card.fill;
            break;
          }
        }
      }
      for (const rMatch of sp.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
        const rClr = /<a:rPr\b[^>]*>[\s\S]*?<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(rMatch[1]);
        if (!rClr) continue;
        const textHex = `#${rClr[1].toUpperCase()}`;
        checkedPairs += 1;
        const ratio = contrastRatio(textHex, bg);
        if (ratio < minRatio) {
          failures.push({ slide: key, textHex, bgHex: bg, ratio: Math.round(ratio * 100) / 100 });
        }
      }
    }

    for (const tcMatch of xml.matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)) {
      const tc = tcMatch[0];
      const tcPr = /<a:tcPr\b[^>]*>([\s\S]*?)<\/a:tcPr>/.exec(tc)?.[1] ?? "";
      // Table cell fill sits directly under <a:tcPr> (outside <a:lnL/R/T/B>).
      const tcNoLines = tcPr.replace(/<a:ln[LRTB]\b[\s\S]*?<\/a:ln[LRTB]>/g, "");
      const tcFill = /<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(tcNoLines);
      const bg = tcFill ? `#${tcFill[1].toUpperCase()}` : slideBg;
      for (const rMatch of tc.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
        const rClr = /<a:rPr\b[^>]*>[\s\S]*?<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(rMatch[1]);
        if (!rClr) continue;
        const textHex = `#${rClr[1].toUpperCase()}`;
        checkedPairs += 1;
        const ratio = contrastRatio(textHex, bg);
        if (ratio < minRatio) {
          failures.push({ slide: key, textHex, bgHex: bg, ratio: Math.round(ratio * 100) / 100 });
        }
      }
    }
  }

  return { ok: failures.length === 0, checkedPairs, failures };
}

/**
 * Picks 4 high-contrast series fills against `colors.surface`, avoiding
 * near-surface colors such as light `textPrimary` (`#F4F4F5`) on white or
 * bright neon strokes (`#00E5FF`) on white.
 */
export function resolveChartSeriesPalette(colors: {
  surface: string;
  primary: string;
  accent: string;
  textMuted: string;
}): string[] {
  const first = resolveAccessibleGraphicColor(colors.primary, colors.surface, 3.0);
  const second = resolveAccessibleGraphicColor(colors.accent, colors.surface, 3.0);
  const thirdCandidate = isDarkHex(colors.surface) ? "#38BDF8" : "#0F172A";
  const third =
    contrastRatio(thirdCandidate, colors.surface) >= 3.0
      ? thirdCandidate
      : mixHexColors(first, second, 0.5);
  const fourthRaw =
    contrastRatio(colors.textMuted, colors.surface) >= 2.2
      ? colors.textMuted
      : mixHexColors(first, third, 0.5);
  const fourth = resolveAccessibleGraphicColor(fourthRaw, colors.surface, 3.0);
  return [first, second, third, fourth];
}
