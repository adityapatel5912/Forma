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
