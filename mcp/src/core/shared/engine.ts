import fs from "node:fs";
import path from "node:path";

/**
 * Suite-wide engine binary resolution.
 *
 * Each Forma app owns a folder under `engine/` holding its cloud-built,
 * pre-built binaries:
 *
 *   engine/slides/forma-slides.exe       + forma-slides-cli.exe
 *   engine/sheets/forma-sheets.exe       + forma-sheets-cli.exe
 *
 * Lookups fall back through the legacy v0.2 locations (`engine/*.exe`, the
 * pre-rename `deckcraft*.exe` names, and repo-root binaries) so existing
 * checkouts, benchmarks and scripts keep working unchanged.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type FormaApp = "slides" | "sheets";
export type EngineBinaryKind = "desktop" | "cli";

/**
 * Candidate relative paths per app, in priority order.
 * `engine/<app>/` is canonical; everything after it is backward compatibility.
 */
const CANDIDATES: Record<FormaApp, Record<EngineBinaryKind, string[]>> = {
  slides: {
    desktop: [
      "engine/slides/forma-slides.exe",
      "engine/slides/forma.exe",
      "engine/forma-slides.exe",
      "engine/forma.exe",
      "engine/deckcraft.exe",
      "forma-slides.exe",
      "forma.exe",
    ],
    cli: [
      "engine/slides/forma-slides-cli.exe",
      "engine/slides/forma-cli.exe",
      "engine/forma-cli.exe",
      "engine/deckcraft-cli.exe",
      "forma-cli.exe",
    ],
  },
  sheets: {
    desktop: [
      "engine/sheets/forma-sheets.exe",
      "engine/sheets/forma.exe",
      "engine/gridcraft.exe",
      "forma-sheets.exe",
    ],
    cli: [
      "engine/sheets/forma-sheets-cli.exe",
      "engine/sheets/forma-cli.exe",
      "engine/gridcraft-cli.exe",
      "forma-sheets-cli.exe",
    ],
  },
};

/**
 * Resolves an engine binary for a given app.
 *
 * Both the given `repoRoot` and its parent are probed, because the CLI, MCP
 * server and vitest all run with `process.cwd()` set to `mcp/` rather than the
 * repository root.
 */
export function resolveEngineBinary(
  app: FormaApp,
  kind: EngineBinaryKind,
  repoRoot = process.cwd(),
): string | undefined {
  const candidates: string[] = [];
  for (const rel of CANDIDATES[app][kind]) {
    candidates.push(path.resolve(repoRoot, rel));
    candidates.push(path.resolve(repoRoot, "..", rel));
  }
  return candidates.find((p) => fs.existsSync(p));
}

/** Resolves the pre-built Forma Slides desktop binary (`engine/slides/forma-slides.exe`). */
export function resolveDesktopEngineBinary(repoRoot = process.cwd()): string | undefined {
  return resolveEngineBinary("slides", "desktop", repoRoot);
}

/** Resolves the pre-built Forma Slides headless CLI binary (`engine/slides/forma-slides-cli.exe`). */
export function resolveCliEngineBinary(repoRoot = process.cwd()): string | undefined {
  return resolveEngineBinary("slides", "cli", repoRoot);
}

/** Resolves the pre-built Forma Sheets desktop binary (`engine/sheets/forma-sheets.exe`). */
export function resolveSheetsDesktopEngineBinary(repoRoot = process.cwd()): string | undefined {
  return resolveEngineBinary("sheets", "desktop", repoRoot);
}

/** Resolves the pre-built Forma Sheets headless CLI binary (`engine/sheets/forma-sheets-cli.exe`). */
export function resolveSheetsCliEngineBinary(repoRoot = process.cwd()): string | undefined {
  return resolveEngineBinary("sheets", "cli", repoRoot);
}
