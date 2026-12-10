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
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

const fontCache = new Map<string, OpentypeFont>();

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

/**
 * Resolves a logical font face (with the v0.2 substitution ladder) to a parsed font.
 *
 * Throws when even the Carlito hard fallback is missing — identical to v0.2
 * behaviour, so a broken font bundle still fails loudly instead of silently
 * degrading text measurement.
 */
export function getFontForFace(fontFace: string, bold: boolean, fontsDir?: string): OpentypeFont {
  const dir = fontsDir ?? resolveFontsDir();
  const tryOrder =
    fontFace === "Inter"
      ? ["Inter", "Arimo", "Carlito"]
      : fontFace === "Arimo"
        ? ["Arimo", "Carlito"]
        : ["Carlito", "Arimo"];

  for (const face of tryOrder) {
    const font = loadFontFile(`${face}-${bold ? "Bold" : "Regular"}.ttf`, dir);
    if (font) return font;
  }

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
