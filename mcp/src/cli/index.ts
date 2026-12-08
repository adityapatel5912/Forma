#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PureTsPptxAdapter, resolveDesktopEngineBinary } from "../core/adapter.js";
import { ingestSourceDocument, loadCachedSourcesSync } from "../core/ingest.js";
import { lintDeck } from "../core/linter.js";
import {
  ARCHETYPE_DESCRIPTIONS,
  ArchetypeSchema,
  createDefaultDeck,
  DeckDocumentSchema,
} from "../core/schema.js";
import { importPptxToCache } from "../core/splicer.js";
import { executeFormaScript } from "../sandbox/executor.js";
import { startStudioServer } from "../studio/server.js";

// Suppress noisy Node ExperimentalWarning for stripTypeScriptTypes on CLI stdout/stderr
const origEmit = process.emit.bind(process);
process.emit = ((event: string | symbol, ...args: unknown[]) => {
  if (
    event === "warning" &&
    args[0] instanceof Error &&
    args[0].name === "ExperimentalWarning"
  ) {
    return false;
  }
  return (origEmit as (...a: unknown[]) => boolean)(event, ...args);
}) as typeof process.emit;

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function getDeckPath(projectDir: string): string {
  return path.join(projectDir, "deck.forma.json");
}

function readDeck(projectDir: string) {
  const deckPath = getDeckPath(projectDir);
  if (!fs.existsSync(deckPath)) {
    throw new Error(`No deck.forma.json found in ${projectDir}. Run "forma init" first.`);
  }
  return DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
}

function resolveOutPath(rawOut: string | undefined, rawProjectFlag: string | undefined, projectDir: string): string {
  if (!rawOut) return path.join(projectDir, "deck.pptx");
  if (path.isAbsolute(rawOut)) return rawOut;
  if (rawProjectFlag) {
    const cleanFlag = rawProjectFlag.replace(/^\.[\\/]/, "").replaceAll("\\", "/");
    const cleanOut = rawOut.replace(/^\.[\\/]/, "").replaceAll("\\", "/");
    if (cleanOut.startsWith(`${cleanFlag}/`)) {
      return path.resolve(rawOut);
    }
    return path.resolve(projectDir, rawOut);
  }
  return path.resolve(rawOut);
}

function printUsage(cmd?: string): void {
  const helpMap: Record<string, string> = {
    init: "forma init [dir] [--title \"Title\"] [--json]",
    import: "forma import <file.pptx|pdf|docx|md|txt> [-d dir] [--json]",
    exec: "forma exec <script.ts | -e \"code\"> [-d dir] [--json]",
    lint: "forma lint [-d dir] [--slide id] [--strict] [--json]",
    build: "forma build [-d dir] [-o out.pptx] [--open] [--json]",
    open: "forma open [deck.pptx] [-d dir]",
    schema: "forma schema [archetype] [--json]",
    studio: "forma studio [-d dir] [-p 4173]",
  };
  if (cmd && helpMap[cmd]) {
    console.log(`Usage: ${helpMap[cmd]}`);
    return;
  }
  console.log(`Forma CLI v0.2.0
Commands:
  forma init [dir] [--title "Title"] [--json]
  forma import <file.pptx|pdf|docx|md|txt> [-d dir] [--json]
  forma exec <script.ts | -e "code"> [-d dir] [--json]
  forma lint [-d dir] [--slide id] [--strict] [--json]
  forma build [-d dir] [-o out.pptx] [--open] [--json]
  forma open [deck.pptx] [-d dir]
  forma schema [archetype] [--json]
  forma studio [-d dir] [-p 4173]`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "help";
  const jsonMode = args.includes("--json");
  const rawProjectFlag = parseFlag(args, "-d");
  const projectDir = path.resolve(rawProjectFlag ?? process.cwd());

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printUsage();
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    printUsage(cmd);
    return;
  }

  if (cmd === "schema") {
    const target = args[1] && !args[1].startsWith("-") ? args[1] : undefined;
    const payload = target
      ? ARCHETYPE_DESCRIPTIONS[ArchetypeSchema.parse(target)]
      : ARCHETYPE_DESCRIPTIONS;
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (cmd === "init") {
    const targetDir = path.resolve(args[1] && !args[1].startsWith("-") ? args[1] : projectDir);
    fs.mkdirSync(targetDir, { recursive: true });
    const deckPath = getDeckPath(targetDir);
    const created = !fs.existsSync(deckPath);
    if (created) {
      const title = parseFlag(args, "--title") ?? "Forma Presentation";
      fs.writeFileSync(deckPath, JSON.stringify(createDefaultDeck(title), null, 2), "utf-8");
    }
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, created, deckPath }, null, 2));
    } else {
      console.log(`Initialized Forma project at ${deckPath}`);
    }
    return;
  }

  if (cmd === "import") {
    const fileArg = args[1];
    if (!fileArg) {
      throw new Error("Usage: forma import <file.pptx|pdf|docx|md|txt> [-d dir] [--json]");
    }
    const absFile = path.resolve(fileArg);
    const ext = path.extname(absFile).toLowerCase();

    if (ext === ".pptx") {
      const cacheDir = path.join(projectDir, ".forma-cache", "base-deck");
      const buf = new Uint8Array(fs.readFileSync(absFile));
      const { theme, slides } = importPptxToCache(buf, cacheDir);
      const deck = DeckDocumentSchema.parse({
        version: "1.0",
        meta: {
          title: path.basename(absFile, ".pptx"),
          aspectRatio: "16:9",
          sourcePptxCache: ".forma-cache/base-deck",
        },
        theme,
        slides,
      });
      fs.mkdirSync(projectDir, { recursive: true });
      const deckPath = getDeckPath(projectDir);
      fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
      if (jsonMode) {
        console.log(JSON.stringify({ ok: true, importedSlides: slides.length, deckPath }, null, 2));
      } else {
        console.log(`Imported ${slides.length} passthrough slides into ${deckPath}`);
      }
      return;
    }

    const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
    const res = await ingestSourceDocument(absFile, sourcesDir);
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    } else {
      console.log(`Ingested ${res.docName} (${res.chars} chars) -> ${res.outPath}`);
    }
    return;
  }

  if (cmd === "exec") {
    const inlineCode = parseFlag(args, "-e");
    const scriptFile = !inlineCode && args[1] && !args[1].startsWith("-") ? args[1] : undefined;
    const code = inlineCode ?? (scriptFile ? fs.readFileSync(path.resolve(scriptFile), "utf-8") : "");
    if (!code.trim()) {
      throw new Error('Usage: forma exec <script.ts> [-d dir] [--json]  OR  forma exec -e "..." [-d dir] [--json]');
    }
    const deckPath = getDeckPath(projectDir);
    const deck = fs.existsSync(deckPath)
      ? readDeck(projectDir)
      : createDefaultDeck("Forma Presentation");
    const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));

    const result = await executeFormaScript(code, deck, sources);
    if (!result.ok) {
      if (jsonMode) {
        console.log(
          JSON.stringify(
            {
              ok: false,
              error: result.error,
              lintErrors: result.lintErrors,
              lintWarnings: result.lintWarnings,
              logs: result.logs,
              returnValue: result.returnValue,
              durationMs: Math.round(result.durationMs * 100) / 100,
            },
            null,
            2,
          ),
        );
      } else {
        console.error("Execution failed:", result.error);
        if (result.logs.length > 0) console.error("Logs:\n" + result.logs.join("\n"));
        if (result.lintErrors.length > 0) console.error(JSON.stringify(result.lintErrors, null, 2));
      }
      process.exit(1);
    }

    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            slideCount: result.deck.slides.length,
            lintWarnings: result.lintWarnings,
            logs: result.logs,
            returnValue: result.returnValue,
            durationMs: Math.round(result.durationMs * 100) / 100,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Committed ${result.deck.slides.length} slides in ${result.durationMs.toFixed(1)} ms (${result.lintWarnings.length} warnings)`,
      );
      if (result.logs.length > 0) {
        console.log("Logs:\n" + result.logs.join("\n"));
      }
      if (result.returnValue !== undefined) {
        console.log("Return:", JSON.stringify(result.returnValue));
      }
    }
    return;
  }

  if (cmd === "lint") {
    const t0 = performance.now();
    const deck = readDeck(projectDir);
    const slideFilter = parseFlag(args, "--slide");
    const strict = args.includes("--strict");
    if (slideFilter) {
      deck.slides = deck.slides.filter((s) => s.id === slideFilter);
      if (deck.slides.length === 0) {
        throw new Error(`Slide "${slideFilter}" not found`);
      }
    }
    const res = lintDeck(deck);
    const elapsed = performance.now() - t0;
    const failed = !res.ok || (strict && res.warnings.length > 0);
    console.log(
      JSON.stringify(
        {
          ok: !failed,
          strict,
          elapsedMs: Math.round(elapsed * 100) / 100,
          errors: res.errors,
          warnings: res.warnings,
        },
        null,
        2,
      ),
    );
    if (failed) process.exit(1);
    return;
  }

  if (cmd === "build") {
    const deck = readDeck(projectDir);
    const outFile = resolveOutPath(parseFlag(args, "-o"), rawProjectFlag, projectDir);
    const adapter = new PureTsPptxAdapter();
    const res = await adapter.exportPptx(deck, { projectDir });
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, res.buffer);

    if (args.includes("--open")) {
      const bin = resolveDesktopEngineBinary();
      if (!bin) {
        throw new Error("Desktop engine binary not found in engine/forma.exe");
      }
      const child = spawn(bin, [outFile], { detached: true, stdio: "ignore" });
      child.unref();
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            outFile,
            validatedSlides: res.validatedSlides,
            motionMatchedSteps: res.motionMatchedSteps,
            motionMatchedShapes: res.motionMatchedShapes,
            warnings: res.lint.warnings,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Exported ${outFile} (${res.validatedSlides} native slides XML-validated, ${res.motionMatchedSteps} motion steps -> ${res.motionMatchedShapes} shapes)`,
      );
    }
    return;
  }

  if (cmd === "open") {
    const targetArg = args[1] && !args[1].startsWith("-") ? args[1] : undefined;
    const targetFile = resolveOutPath(targetArg, rawProjectFlag, projectDir);
    const bin = resolveDesktopEngineBinary();
    if (!bin) {
      throw new Error("Desktop engine binary not found in engine/forma.exe");
    }
    const child = spawn(bin, [targetFile], { detached: true, stdio: "ignore" });
    child.unref();
    console.log(`Opened ${targetFile} in ${path.basename(bin)}`);
    return;
  }

  if (cmd === "lock" || cmd === "unlock") {
    const slideId = args[1] && !args[1].startsWith("-") ? args[1] : undefined;
    if (!slideId) {
      throw new Error(`Usage: forma ${cmd} <slideId> [-d dir] [--json]`);
    }
    const unlocked = cmd === "unlock" || args.includes("--unlock");
    const deck = readDeck(projectDir);
    const slide = deck.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`Slide "${slideId}" not found.`);
    }
    slide.lockedByHuman = !unlocked;
    fs.writeFileSync(getDeckPath(projectDir), JSON.stringify(deck, null, 2));
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, slideId, lockedByHuman: slide.lockedByHuman }, null, 2));
    } else {
      console.log(`Slide "${slideId}" lockedByHuman=${slide.lockedByHuman}`);
    }
    return;
  }

  if (cmd === "studio") {
    const port = Number.parseInt(parseFlag(args, "-p") ?? "4173", 10);
    await startStudioServer(projectDir, port);
    return;
  }

  printUsage();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
