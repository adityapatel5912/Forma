import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import opentype, { type Font as OpentypeFont } from "opentype.js";

/**
 * Suite-wide `opentype.js` font cache.
 *
 * Shared by Forma Slides (typography linter, diagram measurement) and Forma
 * Sheets (zero-`###` column auto-width), so both apps measure glyphs against
 * exactly the same metrics from a single warm cache.
 *
 * v0.3.1 adds two things:
 *   - **Font substitution telemetry.** A deck that asks for `Inter` while the
 *     bundle only has `Arimo` used to substitute silently; the mismatch between
 *     measured and rendered metrics is now reported in
 *     `audit.slides.fontSubstitutions[]`.
 *   - **`fontFallbackMode`.** `"legacy-arimo"` (default) reproduces the exact
 *     v0.2 measurement ladder so all 17/17 frozen regression hashes stay
 *     identical; `"bundled-inter"` prefers the bundled SIL OFL `Inter` faces.
 *     Set `FORMA_FONT_MODE=bundled-inter` to opt in.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

const fontCache = new Map<string, OpentypeFont>();

export type FontFallbackMode = "legacy-arimo" | "bundled-inter";

export interface FontSubstitution {
  requested: string;
  resolved: string;
  bold: boolean;
  reason: string;
}

const substitutionRegistry = new Map<string, FontSubstitution>();

export function resolveFontFallbackMode(): FontFallbackMode {
  const raw = (process.env.FORMA_FONT_MODE ?? "").trim().toLowerCase();
  return raw === "bundled-inter" || raw === "inter" ? "bundled-inter" : "legacy-arimo";
}

/** Every substitution observed since the last `resetFontSubstitutions()`. */
export function getFontSubstitutions(): FontSubstitution[] {
  return [...substitutionRegistry.values()].sort((a, b) =>
    `${a.requested}:${a.bold}`.localeCompare(`${b.requested}:${b.bold}`),
  );
}

export function resetFontSubstitutions(): void {
  substitutionRegistry.clear();
}

/**
 * Resolves the bundled `assets/fonts` directory.
 *
 * Deliberately depth-independent: the previous per-module `../../../assets/fonts`
 * constants silently broke whenever a file moved between `core/` and
 * `core/<app>/`. This walks up from the compiled module location instead, then
 * falls back to `process.cwd()` candidates so CLI, MCP, stdio and test runs all
 * resolve identically.
 */
export function resolveFontsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates: string[] = [];

  // Walk up from this module (works for both src/ and dist/ layouts).
  let dir = here;
  for (let i = 0; i < 8; i += 1) {
    candidates.push(path.join(dir, "assets", "fonts"));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  candidates.push(path.resolve(process.cwd(), "assets/fonts"));
  candidates.push(path.resolve(process.cwd(), "../assets/fonts"));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function parseFontFile(fullPath: string): OpentypeFont {
  const buf = fs.readFileSync(fullPath);
  const arrayBuf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const font = opentype.parse(arrayBuf);
  fontCache.set(fullPath, font);
  return font;
}

/**
 * Loads a single font file by name, returning `null` when it is absent.
 * Results are cached by resolved absolute path.
 */
export function loadFontFile(fileName: string, fontsDir?: string): OpentypeFont | null {
  const dir = fontsDir ?? resolveFontsDir();
  const fullPath = path.join(dir, fileName);
  const cached = fontCache.get(fullPath);
  if (cached) return cached;
  if (!fs.existsSync(fullPath)) return null;
  return parseFontFile(fullPath);
}

function recordSubstitution(
  requested: string,
  resolved: string,
  bold: boolean,
  reason: string,
): void {
  if (requested === resolved) return;
  const key = `${requested}:${bold ? "B" : "R"}`;
  if (substitutionRegistry.has(key)) return;
  substitutionRegistry.set(key, { requested, resolved, bold, reason });
}

/**
 * Resolves a logical font face to a parsed font and reports every substitution.
 *
 * Throws when even the Carlito hard fallback is missing — identical to v0.2
 * behaviour, so a broken font bundle still fails loudly instead of silently
 * degrading text measurement.
 */
export function getFontForFace(fontFace: string, bold: boolean, fontsDir?: string): OpentypeFont {
  const dir = fontsDir ?? resolveFontsDir();
  const mode = resolveFontFallbackMode();

  const interFirst = mode === "bundled-inter";
  const fontFileStem = (face: string, isBold: boolean): string => {
    const weight = isBold ? "Bold" : "Regular";
    if (face === "Inter Tight") return `InterTight-${weight}.ttf`;
    if (face === "IBM Plex Mono") return `IBMPlexMono-${weight}.ttf`;
    if (face === "IBM Plex Serif") return `IBMPlexSerif-${weight}.ttf`;
    if (face === "IBM Plex Sans") return `IBMPlexSans-${weight}.ttf`;
    return `${face}-${weight}.ttf`;
  };
  const tryOrder =
    fontFace === "Inter Tight"
      ? interFirst
        ? ["Inter Tight", "Inter", "Arimo", "Carlito"]
        : ["Arimo", "Carlito"]
      : fontFace === "IBM Plex Mono"
        ? interFirst
          ? ["IBM Plex Mono", "Arimo", "Carlito"]
          : ["Arimo", "Carlito"]
        : fontFace === "IBM Plex Serif"
          ? interFirst
            ? ["IBM Plex Serif", "Inter", "Arimo", "Carlito"]
            : ["Arimo", "Carlito"]
          : fontFace === "IBM Plex Sans"
            ? interFirst
              ? ["IBM Plex Sans", "Inter", "Arimo", "Carlito"]
              : ["Arimo", "Carlito"]
            : fontFace === "Inter"
              ? interFirst
                ? ["Inter", "Arimo", "Carlito"]
                : ["Arimo", "Carlito"]
              : fontFace === "Arimo"
                ? ["Arimo", "Carlito"]
                : ["Carlito", "Arimo"];

  for (const face of tryOrder) {
    const font = loadFontFile(fontFileStem(face, bold), dir);
    if (font) {
      recordSubstitution(
        fontFace,
        face,
        bold,
        face === fontFace
          ? ""
          : (fontFace === "Inter" ||
              fontFace === "Inter Tight" ||
              fontFace === "IBM Plex Mono" ||
              fontFace === "IBM Plex Serif" ||
              fontFace === "IBM Plex Sans") &&
              !interFirst
            ? 'fontFallbackMode is "legacy-arimo" (set FORMA_FONT_MODE=bundled-inter to measure with the bundled Inter/Plex faces)'
            : `${fontFileStem(fontFace, bold)} is not bundled in assets/fonts`,
      );
      return font;
    }
  }

  recordSubstitution(fontFace, "Carlito", bold, "hard fallback: no bundled face matched");
  return parseFontFile(path.join(dir, `Carlito-${bold ? "Bold" : "Regular"}.ttf`));
}

/**
 * Diagram/label measurement font (Carlito Bold), or `null` when unavailable so
 * callers can fall back to a character-width heuristic.
 */
export function getMeasureFont(fontsDir?: string): OpentypeFont | null {
  return loadFontFile("Carlito-Bold.ttf", fontsDir);
}

/** Number of fonts currently held in the warm cache (telemetry / tests). */
export function getFontCacheSize(): number {
  return fontCache.size;
}
