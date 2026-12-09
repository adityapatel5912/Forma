#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import {
  FormaCliAdapter,
  PureTsPptxAdapter,
  resolveDesktopEngineBinary,
} from "../core/adapter.js";
import { runV02BenchmarkSuite } from "../core/bench.js";
import { cloneBrandToCombo, diffPptxBuffers, loadSavedCombos } from "../core/brand.js";
import { applyComboToDeck } from "../core/combos/index.js";
import { warmUpFormaRuntime } from "../core/daemon.js";
import { ingestSourceDocument, loadCachedSourcesSync } from "../core/ingest.js";
import { lintDeck } from "../core/linter.js";
import { autoHealDeck } from "../core/normalizer/index.js";
import {
  ARCHETYPE_DESCRIPTIONS,
  ArchetypeSchema,
  createDefaultDeck,
  DeckDocumentSchema,
  type DeckDocument,
} from "../core/schema.js";
import { importPptxToCache } from "../core/splicer.js";
import { executeFormaScript } from "../sandbox/executor.js";
import { startStudioServer } from "../studio/server.js";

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

function getPositionalArgs(args: string[]): string[] {
  const valueFlags = new Set([
    "-d",
    "-o",
    "-p",
    "--port",
    "--title",
    "--combo",
    "--save-combo",
    "--slides",
    "--slide",
    "--suite",
    "-e",
  ]);
  const positional: string[] = [];
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (valueFlags.has(a)) {
      i++;
      continue;
    }
    if (a.startsWith("-")) continue;
    positional.push(a);
  }
  return positional;
}

function getDeckPath(projectDir: string): string {
  return path.join(projectDir, "deck.forma.json");
}

function resolveDeckTarget(
  positionalArg: string | undefined,
  rawProjectFlag: string | undefined,
): { projectDir: string; deckPath: string } {
  if (positionalArg && !rawProjectFlag) {
    const abs = path.resolve(positionalArg);
    if (abs.endsWith(".json")) {
      return { projectDir: path.dirname(abs), deckPath: abs };
    }
    return { projectDir: abs, deckPath: getDeckPath(abs) };
  }
  const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
  return { projectDir, deckPath: getDeckPath(projectDir) };
}

function readDeckFile(deckPath: string): DeckDocument {
  if (!fs.existsSync(deckPath)) {
    throw new Error(`No deck file found at ${deckPath}. Run "forma init" first.`);
  }
  return DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
}

function resolveOutPath(
  rawOut: string | undefined,
  rawProjectFlag: string | undefined,
  projectDir: string,
): string {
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
    init: "forma init [name] [--combo <id>] [--title \"Title\"] [--json]",
    build: "forma build [file|dir] [--combo <id>] [-o out.pptx] [-d dir] [--strict] [--open] [--json]",
    restyle: "forma restyle <file|dir> --combo <id> [-o out.pptx] [--json]",
    preview: "forma preview <out.pptx> [--slides 1,3] [--png] [-o outDir] [--json]",
    "clone-brand": "forma clone-brand <corp.pptx> --save-combo <name> [-d dir] [--json]",
    diff: "forma diff <old.pptx> <new.pptx> [-d dir] [--json]",
    serve: "forma serve [--port 4173] [-d dir]",
    bench: "forma bench [--suite benchmarks/] [--json]",
    import: "forma import <file.pptx|pdf|docx|md|txt> [-d dir] [--json]",
    exec: "forma exec <script.ts | -e \"code\"> [-d dir] [--json]",
    lint: "forma lint [-d dir] [--slide id] [--strict] [--json]",
    open: "forma open [deck.pptx] [-d dir]",
    schema: "forma schema [archetype] [--json]",
  };
  if (cmd && helpMap[cmd]) {
    console.log(`Usage: ${helpMap[cmd]}`);
    return;
  }
  console.log(`Forma CLI v0.2.0
Commands:
  forma init [name] [--combo <id>] [--title "Title"] [--json]
  forma build [file|dir] [--combo <id>] [-o out.pptx] [-d dir] [--strict] [--open] [--json]
  forma restyle <file|dir> --combo <id> [-o out.pptx] [--json]
  forma preview <out.pptx> [--slides 1,3] [--png] [-o outDir] [--json]
  forma clone-brand <corp.pptx> --save-combo <name> [-d dir] [--json]
  forma diff <old.pptx> <new.pptx> [-d dir] [--json]
  forma serve [--port 4173] [-d dir]
  forma bench [--suite benchmarks/] [--json]
  forma import <file.pptx|pdf|docx|md|txt> [-d dir] [--json]
  forma exec <script.ts | -e "code"> [-d dir] [--json]
  forma lint [-d dir] [--slide id] [--strict] [--json]
  forma open [deck.pptx] [-d dir]
  forma schema [archetype] [--json]`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "help";
  const jsonMode = args.includes("--json");
  const rawProjectFlag = parseFlag(args, "-d");
  const positional = getPositionalArgs(args);

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printUsage();
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    printUsage(cmd);
    return;
  }

  if (cmd === "schema") {
    const target = positional[0];
    const payload = target
      ? ARCHETYPE_DESCRIPTIONS[ArchetypeSchema.parse(target)]
      : ARCHETYPE_DESCRIPTIONS;
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (cmd === "init") {
    const targetDir = path.resolve(positional[0] ?? rawProjectFlag ?? process.cwd());
    loadSavedCombos(targetDir);
    fs.mkdirSync(targetDir, { recursive: true });
    const deckPath = getDeckPath(targetDir);
    const comboId = parseFlag(args, "--combo") ?? "swiss-keynote";
    const title = parseFlag(args, "--title") ?? (positional[0] ? path.basename(targetDir) : "Forma Presentation");
    const created = !fs.existsSync(deckPath);
    if (created) {
      const deck = createDefaultDeck(title);
      deck.version = "2.0";
      applyComboToDeck(deck, comboId);
      fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
    }
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, created, combo: comboId, deckPath }, null, 2));
    } else {
      console.log(`Initialized Forma v0.2 project (${comboId}) at ${deckPath}`);
    }
    return;
  }

  if (cmd === "import") {
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const fileArg = positional[0];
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
        version: "2.0",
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
    await warmUpFormaRuntime();
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    loadSavedCombos(projectDir);
    const inlineCode = parseFlag(args, "-e");
    const scriptFile = !inlineCode ? positional[0] : undefined;
    const code = inlineCode ?? (scriptFile ? fs.readFileSync(path.resolve(scriptFile), "utf-8") : "");
    if (!code.trim()) {
      throw new Error('Usage: forma exec <script.ts> [-d dir] [--json]  OR  forma exec -e "..." [-d dir] [--json]');
    }
    const deckPath = getDeckPath(projectDir);
    const deck = fs.existsSync(deckPath)
      ? readDeckFile(deckPath)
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
      if (result.logs.length > 0) console.log("Logs:\n" + result.logs.join("\n"));
      if (result.returnValue !== undefined) console.log("Return:", JSON.stringify(result.returnValue));
    }
    return;
  }

  if (cmd === "lint") {
    await warmUpFormaRuntime();
    const t0 = performance.now();
    const { projectDir, deckPath } = resolveDeckTarget(positional[0], rawProjectFlag);
    loadSavedCombos(projectDir);
    const deck = readDeckFile(deckPath);
    const slideFilter = parseFlag(args, "--slide");
    const strict = args.includes("--strict");
    if (slideFilter) {
      deck.slides = deck.slides.filter((s) => s.id === slideFilter);
      if (deck.slides.length === 0) {
        throw new Error(`Slide "${slideFilter}" not found`);
      }
    }
    const res = strict ? lintDeck(deck) : autoHealDeck(deck).lint;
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
    await warmUpFormaRuntime();
    const t0 = performance.now();
    const { projectDir, deckPath } = resolveDeckTarget(positional[0], rawProjectFlag);
    loadSavedCombos(projectDir);
    const deck = readDeckFile(deckPath);
    const comboFlag = parseFlag(args, "--combo");
    if (comboFlag) {
      applyComboToDeck(deck, comboFlag);
    }
    const strict = args.includes("--strict");
    const healRes = strict ? { healCount: 0, warnings: [] } : autoHealDeck(deck);
    const outFile = resolveOutPath(parseFlag(args, "-o"), rawProjectFlag, projectDir);
    const adapter = new PureTsPptxAdapter();
    const res = await adapter.exportPptx(deck, { projectDir });
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, res.buffer);
    const compileMs = Math.round((performance.now() - t0) * 100) / 100;
    const overflows = res.lint.errors.filter((e) => e.maxLines !== undefined).length;

    if (args.includes("--open")) {
      const bin = resolveDesktopEngineBinary();
      if (!bin) throw new Error("Desktop engine binary not found in engine/forma.exe");
      const child = spawn(bin, [outFile], { detached: true, stdio: "ignore" });
      child.unref();
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            outFile,
            combo: deck.combo ?? "default",
            slideCount: deck.slides.length,
            compileMs,
            overflows,
            autoHeals: healRes.healCount,
            validatedSlides: res.validatedSlides,
            motionMatchedSteps: res.motionMatchedSteps,
            motionMatchedShapes: res.motionMatchedShapes,
            warnings: [...healRes.warnings, ...res.lint.warnings],
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `${deck.slides.length} slides · ${Math.round(compileMs)}ms · ${overflows} overflows · ${healRes.healCount} auto-heals -> ${outFile}`,
      );
    }
    return;
  }

  if (cmd === "restyle") {
    await warmUpFormaRuntime();
    const t0 = performance.now();
    const comboId = parseFlag(args, "--combo");
    if (!comboId) {
      throw new Error("Usage: forma restyle <file|dir> --combo <id> [-o out.pptx] [--json]");
    }
    const { projectDir, deckPath } = resolveDeckTarget(positional[0], rawProjectFlag);
    loadSavedCombos(projectDir);
    const deck = readDeckFile(deckPath);
    const restyleRes = applyComboToDeck(deck, comboId);
    const healRes = autoHealDeck(deck);
    fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");

    const outFile = resolveOutPath(parseFlag(args, "-o"), rawProjectFlag, projectDir);
    const adapter = new PureTsPptxAdapter();
    const res = await adapter.exportPptx(deck, { projectDir });
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, res.buffer);
    const compileMs = Math.round((performance.now() - t0) * 100) / 100;

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            combo: restyleRes.combo.id,
            updatedSlides: restyleRes.updatedSlides,
            skippedLocked: restyleRes.skippedLocked,
            autoHeals: healRes.healCount,
            compileMs,
            outFile,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Restyled ${restyleRes.updatedSlides} slides to "${restyleRes.combo.id}" (skipped ${restyleRes.skippedLocked} locked/passthrough) in ${Math.round(compileMs)}ms -> ${outFile}`,
      );
    }
    return;
  }

  if (cmd === "preview") {
    const pptxArg = positional[0];
    if (!pptxArg) {
      throw new Error("Usage: forma preview <out.pptx> [--slides 1,3] [--png] [-o outDir] [--json]");
    }
    const absPptx = path.resolve(pptxArg);
    if (!fs.existsSync(absPptx)) {
      throw new Error(`Presentation not found: ${absPptx}`);
    }
    const slidesFlag = parseFlag(args, "--slides");
    const slideNumbers = slidesFlag
      ? slidesFlag
          .split(",")
          .map((s) => Number.parseInt(s.trim(), 10))
          .filter((n) => Number.isFinite(n) && n > 0)
      : undefined;
    const outDir = path.resolve(parseFlag(args, "-o") ?? path.join(path.dirname(absPptx), ".forma-preview"));
    fs.mkdirSync(outDir, { recursive: true });

    const cliAdapter = new FormaCliAdapter();
    if (cliAdapter.isAvailable()) {
      const files = await cliAdapter.renderAllSlides(absPptx, outDir, 2);
      const selected = slideNumbers
        ? files.filter((_, idx) => slideNumbers.includes(idx + 1))
        : files;
      if (jsonMode) {
        console.log(JSON.stringify({ ok: true, mode: "engine-cli", outDir, files: selected }, null, 2));
      } else {
        console.log(`Rendered ${selected.length} slide(s) via headless engine -> ${outDir}`);
      }
      return;
    }

    // Headless pure-TS SVG preview fallback when forma-cli.exe is absent
    const zipFiles = unzipSync(new Uint8Array(fs.readFileSync(absPptx)));
    const allSlideKeys = Object.keys(zipFiles)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));

    const targetKeys = slideNumbers
      ? allSlideKeys.filter((k) => slideNumbers.includes(Number.parseInt(k.replace(/\D+/g, ""), 10)))
      : allSlideKeys;

    const outFiles: string[] = [];
    for (const key of targetKeys) {
      const num = Number.parseInt(key.replace(/\D+/g, ""), 10);
      const xml = new TextDecoder("utf-8").decode(zipFiles[key]);
      const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).slice(0, 6);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#FAF9F6" stroke="#E7E5DF"/><text x="48" y="64" font-family="Inter,sans-serif" font-size="24" font-weight="700" fill="#111214">Slide ${num}</text>${texts
        .map(
          (t, idx) =>
            `<text x="48" y="${120 + idx * 36}" font-family="Inter,sans-serif" font-size="16" fill="#52555E">${t.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</text>`,
        )
        .join("")}</svg>`;
      const svgPath = path.join(outDir, `slide-${String(num).padStart(2, "0")}.svg`);
      fs.writeFileSync(svgPath, svg, "utf-8");
      outFiles.push(svgPath);
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: "svg-fallback",
            engineCliAvailable: false,
            outDir,
            files: outFiles,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Generated ${outFiles.length} SVG preview(s) (forma-cli.exe not present) -> ${outDir}`);
    }
    return;
  }

  if (cmd === "clone-brand") {
    const pptxArg = positional[0];
    const saveCombo = parseFlag(args, "--save-combo");
    if (!pptxArg || !saveCombo) {
      throw new Error("Usage: forma clone-brand <corp.pptx> --save-combo <name> [-d dir] [--json]");
    }
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const buf = new Uint8Array(fs.readFileSync(path.resolve(pptxArg)));
    const cloned = cloneBrandToCombo(buf, saveCombo, projectDir);
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            comboId: cloned.combo.id,
            savedPath: cloned.savedPath,
            blankLayoutFound: cloned.blankLayoutFound,
            theme: cloned.combo.theme,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Cloned brand "${cloned.combo.id}" (${cloned.combo.theme.colors.primary}, ${cloned.combo.theme.fontFamily}) -> ${cloned.savedPath}`,
      );
    }
    return;
  }

  if (cmd === "diff") {
    const oldArg = positional[0];
    const newArg = positional[1];
    if (!oldArg || !newArg) {
      throw new Error("Usage: forma diff <old.pptx> <new.pptx> [-d dir] [--json]");
    }
    const projectDir = path.resolve(rawProjectFlag ?? path.dirname(path.resolve(newArg)));
    const deckPath = getDeckPath(projectDir);
    const deck = fs.existsSync(deckPath) ? readDeckFile(deckPath) : undefined;
    const oldBuf = new Uint8Array(fs.readFileSync(path.resolve(oldArg)));
    const newBuf = new Uint8Array(fs.readFileSync(path.resolve(newArg)));
    const report = diffPptxBuffers(oldBuf, newBuf, deck);

    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Diff: ${report.totalSlides} slides · ${report.protectedSlides} protected · ${report.protectedViolations.length} violations · ${report.xmlErrors.length} XML errors`,
      );
    }
    if (!report.ok) process.exit(1);
    return;
  }

  if (cmd === "open") {
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const targetFile = resolveOutPath(positional[0], rawProjectFlag, projectDir);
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
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const slideId = positional[0];
    if (!slideId) {
      throw new Error(`Usage: forma ${cmd} <slideId> [-d dir] [--json]`);
    }
    const unlocked = cmd === "unlock" || args.includes("--unlock");
    const deckPath = getDeckPath(projectDir);
    const deck = readDeckFile(deckPath);
    const slide = deck.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`Slide "${slideId}" not found.`);
    }
    slide.lockedByHuman = !unlocked;
    fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2));
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, slideId, lockedByHuman: slide.lockedByHuman }, null, 2));
    } else {
      console.log(`Slide "${slideId}" lockedByHuman=${slide.lockedByHuman}`);
    }
    return;
  }

  if (cmd === "serve" || cmd === "studio") {
    await warmUpFormaRuntime();
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    loadSavedCombos(projectDir);
    const port = Number.parseInt(parseFlag(args, "--port") ?? parseFlag(args, "-p") ?? "4173", 10);
    await startStudioServer(projectDir, port);
    return;
  }

  if (cmd === "bench") {
    const suiteDir = path.resolve(parseFlag(args, "--suite") ?? "benchmarks");
    const report = await runV02BenchmarkSuite(suiteDir);
    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`=== Forma v0.2 3-Track Benchmark (warmBoot=${report.warmBootMs}ms) ===`);
      for (const tr of report.tracks) {
        console.log(
          `${tr.passed ? "[PASS]" : "[FAIL]"} ${tr.track} | turns=${tr.formaTurns} (vs ${tr.baselineTurns}) | compile=${tr.localCompileMs}ms | wall=${tr.wallClockMs}ms | heals=${tr.autoHeals} | overlaps=${tr.overlaps} | overflows=${tr.overflows} | lockDiff=${tr.protectedByteDiffs} | xml=${tr.xmlCleanOpenRatePct}%`,
        );
      }
      if (report.prompts50) {
        console.log(
          `50-Prompt Regression: ${report.prompts50.visualPass}/${report.prompts50.total} visual pass, ${report.prompts50.xmlClean}/${report.prompts50.total} XML clean, avg ${report.prompts50.avgCompileMs}ms`,
        );
      }
    }
    if (!report.passed) process.exit(1);
    return;
  }

  printUsage();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
