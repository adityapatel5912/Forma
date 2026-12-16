#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { resolveDesktopEngineBinary } from "../core/shared/engine.js";
import { registryFromManifest } from "../core/shared/links.js";
import {
  createProjectManifest,
  findProjectManifestPath,
  loadProjectManifest,
  parseProjectManifest,
  saveProjectManifest,
  type ProjectManifest,
} from "../core/shared/project.js";
import { colIndexToLetter } from "../core/sheets/a1.js";
import { getSheetCombo, SHEET_COMBO_IDS } from "../core/sheets/combos.js";
import type { CellGrid } from "../core/sheets/formula.js";
import {
  createDefaultWorkbook,
  isNativeSheet,
  SheetComboIdSchema,
  WorkbookSpecSchema,
  type WorkbookSpec,
} from "../core/sheets/schema.js";
import {
  ARCHETYPE_DESCRIPTIONS,
  ArchetypeSchema,
  createDefaultDeck,
  DeckDocumentSchema,
  type DeckDocument,
} from "../core/slides/schema.js";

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

const VALUE_FLAGS = new Set([
  "-d",
  "-o",
  "-p",
  "-f",
  "--port",
  "--title",
  "--combo",
  "--save-combo",
  "--slides",
  "--slide",
  "--suite",
  "--type",
  "--in",
  "--locked-ranges",
  "-e",
]);

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  return undefined;
}

function getPositionalArgs(args: string[], startIndex = 1): string[] {
  const positional: string[] = [];
  for (let i = startIndex; i < args.length; i++) {
    const a = args[i];
    if (VALUE_FLAGS.has(a)) {
      i++;
      continue;
    }
    if (a.startsWith("-")) continue;
    positional.push(a);
  }
  return positional;
}

function getDeckPath(projectDir: string): string {
  const manifest = loadProjectManifest(projectDir);
  if (manifest?.artifacts.slides[0]) {
    const mPath = findProjectManifestPath(projectDir);
    const root = mPath ? path.dirname(mPath) : projectDir;
    return path.resolve(root, manifest.artifacts.slides[0].path);
  }
  return path.join(projectDir, "deck.forma.json");
}

function getBookPath(projectDir: string): string {
  const manifest = loadProjectManifest(projectDir);
  if (manifest?.artifacts.sheets[0]) {
    const mPath = findProjectManifestPath(projectDir);
    const root = mPath ? path.dirname(mPath) : projectDir;
    return path.resolve(root, manifest.artifacts.sheets[0].path);
  }
  return path.join(projectDir, "book.forma.json");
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

function resolveBookTarget(
  positionalArg: string | undefined,
  rawProjectFlag: string | undefined,
): { projectDir: string; bookPath: string } {
  if (positionalArg && !rawProjectFlag) {
    const abs = path.resolve(positionalArg);
    if (abs.endsWith(".json")) {
      return { projectDir: path.dirname(abs), bookPath: abs };
    }
    const manifest = loadProjectManifest(abs);
    if (manifest?.artifacts.sheets[0]) {
      const mPath = findProjectManifestPath(abs);
      const root = mPath ? path.dirname(mPath) : abs;
      return { projectDir: root, bookPath: path.resolve(root, manifest.artifacts.sheets[0].path) };
    }
    return { projectDir: abs, bookPath: getBookPath(abs) };
  }
  const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
  const manifest = loadProjectManifest(projectDir);
  if (manifest?.artifacts.sheets[0]) {
    const mPath = findProjectManifestPath(projectDir);
    const root = mPath ? path.dirname(mPath) : projectDir;
    return { projectDir: root, bookPath: path.resolve(root, manifest.artifacts.sheets[0].path) };
  }
  return { projectDir, bookPath: getBookPath(projectDir) };
}

function readDeckFile(deckPath: string): DeckDocument {
  if (!fs.existsSync(deckPath)) {
    throw new Error(`No deck file found at ${deckPath}. Run "forma init" first.`);
  }
  return DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
}

function readBookFile(bookPath: string): WorkbookSpec {
  if (!fs.existsSync(bookPath)) {
    throw new Error(`No workbook file found at ${bookPath}. Run "forma sheets init" first.`);
  }
  return WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(bookPath, "utf-8")));
}

function resolveOutPath(
  rawOut: string | undefined,
  rawProjectFlag: string | undefined,
  projectDir: string,
  defaultName = "deck.pptx",
): string {
  if (!rawOut) return path.join(projectDir, defaultName);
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

function readPackageVersion(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(here, "../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as { version?: string };
    return pkg.version ?? "0.5.2";
  } catch {
    return "0.5.2";
  }
}

const PACKAGE_VERSION = readPackageVersion();

function printUsage(cmd?: string): void {
  const helpMap: Record<string, string> = {
    init: 'forma init [name] [--type project] [--combo <id>] [--title "Title"] [--json]',
    sync: "forma sync [project.forma.json|dir] [--json]",
    build: "forma build [file|dir] [--combo <id>] [-o out.pptx] [-d dir] [--strict] [--open] [--json]",
    restyle: "forma restyle <file|dir> --combo <id> [-o out.pptx] [--json]",
    preview: "forma preview <out.pptx> [--slides 1,3] [--png] [-o outDir] [--json]",
    "clone-brand": "forma clone-brand <corp.pptx> --save-combo <name> [-d dir] [--json]",
    diff: "forma diff <old.pptx> <new.pptx> [-d dir] [--json]",
    serve: "forma serve [-p project.forma.json | -d dir] [--port 4173]",
    bench: "forma bench [--suite benchmarks/] [--json]",
    import: "forma import <file.pptx|xlsx|pdf|docx|md|txt> [-d dir] [--json]",
    exec: 'forma exec <script.ts | -e "code"> [-d dir] [--json]',
    lint: "forma lint [-d dir] [--slide id] [--strict] [--json]",
    open: "forma open [deck.pptx] [-d dir]",
    schema: "forma schema [archetype] [--json]",
    sheets: "forma sheets <init|build|restyle|audit|eval|diff|import> ...",
    slides: "forma slides <init|build|restyle|preview|clone-brand|diff|lint|open|import|lock|unlock> ...",
  };
  if (cmd && helpMap[cmd]) {
    console.log(`Usage: ${helpMap[cmd]}`);
    return;
  }
  console.log(`Forma CLI v${PACKAGE_VERSION} (Suite + Slides v0.2 + Sheets v0.1)
Suite Commands:
  forma init [name] --type project [--combo emerald-executive] [--json]
  forma sync [project.forma.json|dir] [--json]
  forma serve [-p project.forma.json | -d dir] [--port 4173]
  forma exec <script.ts | -e "code"> [-d dir] [--json]
  forma bench [--suite benchmarks/] [--json]

Forma Sheets Commands:
  forma sheets init [name] [--combo <id>] [--title "Title"] [--json]
  forma sheets build <model.forma.json|dir> [--combo <id>] [-o out.xlsx] [--strict] [--json]
  forma sheets restyle <model.forma.json|dir> --combo <id> [-o out.xlsx] [--json]
  forma sheets audit <model.xlsx|model.forma.json> [--json]
  forma sheets eval <expr> [--in model.xlsx|model.forma.json] [--json]
  forma sheets diff <old.xlsx> <new.xlsx> [--locked-ranges Sheet!B2:B5] [-f model.forma.json | -d dir] [--json]
  forma sheets import <file.xlsx> [-d dir] [--json]

Forma Slides Commands (also aliased at root):
  forma slides init | build | restyle | preview | clone-brand | diff | lint | open | import
  forma diff --xlsx <old.xlsx> <new.xlsx> [--locked-ranges Sheet!B2:B5] [--json]`);
}

async function buildGridFromXlsx(xlsxPath: string): Promise<{ grid: CellGrid; defaultSheet: string }> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const buf = fs.readFileSync(xlsxPath);
  await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const grid: CellGrid = { cells: new Map(), definedNames: new Map() };
  let defaultSheet = "Sheet1";

  wb.worksheets.forEach((ws, idx) => {
    if (idx === 0) defaultSheet = ws.name;
    ws.eachRow((row, rNum) => {
      row.eachCell((cell, cNum) => {
        const ref = `${ws.name}!${colIndexToLetter(cNum)}${rNum}`;
        const v = cell.value;
        if (v !== null && typeof v === "object" && "formula" in v) {
          const rec = v as { formula?: string; result?: unknown };
          const res = rec.result;
          if (typeof res === "number" || typeof res === "string" || typeof res === "boolean") {
            grid.cells.set(ref, res);
          } else if (rec.formula) {
            grid.cells.set(ref, `=${rec.formula}`);
          }
        } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) {
          grid.cells.set(ref, v);
        }
      });
    });
  });

  return { grid, defaultSheet };
}

async function handleSheetsCommand(args: string[], jsonMode: boolean, rawProjectFlag?: string): Promise<void> {
  const sub = args[1] ?? "help";
  const positional = getPositionalArgs(args, 2);

  if (sub === "help" || sub === "--help" || sub === "-h") {
    console.log(`Forma Sheets Commands:
  forma sheets init [name] [--combo <id>] [--title "Title"] [--json]
  forma sheets build <model.forma.json|dir> [--combo <id>] [-o out.xlsx] [--strict] [--json]
  forma sheets restyle <model.forma.json|dir> --combo <id> [-o out.xlsx] [--json]
  forma sheets audit <model.xlsx|model.forma.json> [--json]
  forma sheets eval <expr> [--in model.xlsx|model.forma.json] [--json]
  forma sheets diff <old.xlsx> <new.xlsx> [-f model.forma.json | -d dir] [--json]
  forma sheets import <file.xlsx> [-d dir] [--json]`);
    return;
  }

  if (sub === "init") {
    const rawTarget = positional[0] ?? rawProjectFlag ?? process.cwd();
    const abs = path.resolve(rawTarget);
    const bookPath = abs.endsWith(".json") ? abs : getBookPath(abs);
    fs.mkdirSync(path.dirname(bookPath), { recursive: true });
    const rawCombo = parseFlag(args, "--combo") ?? "emerald-executive";
    const comboParsed = SheetComboIdSchema.safeParse(rawCombo);
    const combo = comboParsed.success ? comboParsed.data : getSheetCombo(rawCombo).id;
    const title = parseFlag(args, "--title") ?? (positional[0] ? path.basename(abs, ".json") : "Forma Workbook");
    const created = !fs.existsSync(bookPath);
    if (created) {
      const wb = createDefaultWorkbook(title, combo);
      fs.writeFileSync(bookPath, `${JSON.stringify(wb, null, 2)}\n`, "utf-8");
    }
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, created, combo, bookPath }, null, 2));
    } else {
      console.log(`Initialized Forma Sheets (${combo}) at ${bookPath}`);
    }
    return;
  }

  if (sub === "build") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { compileWorkbook } = await import("../core/sheets/compiler.js");
    const { createSheetEngineAdapter } = await import("../core/sheets/adapter.js");
    const { spliceWorkbookIntoXlsx } = await import("../core/sheets/splicer.js");
    await warmUpFormaRuntime();
    const t0 = performance.now();
    const { projectDir, bookPath } = resolveBookTarget(positional[0], rawProjectFlag);
    const spec = readBookFile(bookPath);
    const comboFlag = parseFlag(args, "--combo");
    if (comboFlag) {
      spec.combo = SheetComboIdSchema.parse(comboFlag);
    }
    const strict = args.includes("--strict");
    const compiled = compileWorkbook(spec, { strict });
    if (!compiled.ok) {
      if (jsonMode) {
        console.log(JSON.stringify({ ok: false, errors: compiled.audit.errors, warnings: compiled.audit.warnings }, null, 2));
      } else {
        console.error("Sheets build failed:", compiled.audit.errors.map((e) => e.message).join("; "));
      }
      process.exit(1);
    }

    const defaultOut = path.join(path.dirname(bookPath), `${path.basename(bookPath, ".forma.json")}.xlsx`);
    const outFile = parseFlag(args, "-o")
      ? resolveOutPath(parseFlag(args, "-o"), rawProjectFlag, projectDir, "book.xlsx")
      : defaultOut;
    const prevBytes = fs.existsSync(outFile) ? new Uint8Array(fs.readFileSync(outFile)) : undefined;

    const adapter = createSheetEngineAdapter();
    const res = await adapter.runBatch(compiled.commands, outFile, {
      comboId: spec.combo,
      fontFamily: spec.fontFamily,
    });
    if (!res.ok) {
      if (jsonMode) {
        console.log(JSON.stringify({ ok: false, errors: res.errors, verifiedBy: res.verifiedBy }, null, 2));
      } else {
        console.error("Sheets engine failed:", res.errors.join("; "));
      }
      process.exit(1);
    }

    if (
      prevBytes &&
      spec.sheets.some((s) => !isNativeSheet(s) || s.lockedByHuman || s.lockedRanges.length > 0)
    ) {
      const spliced = spliceWorkbookIntoXlsx(prevBytes, res.buffer, spec);
      fs.writeFileSync(outFile, spliced);
    }

    const compileMs = Math.round((performance.now() - t0) * 100) / 100;
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            outFile,
            combo: compiled.combo.id,
            sheetCount: spec.sheets.length,
            formulaCount: compiled.formulaCount,
            chartCount: compiled.chartCount,
            verifiedBy: res.verifiedBy,
            compileMs,
            warnings: [...compiled.audit.warnings, ...res.warnings],
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `${spec.sheets.length} tabs · ${compiled.formulaCount} formulas · ${compiled.chartCount} charts · ${Math.round(compileMs)}ms (${res.verifiedBy}) -> ${outFile}`,
      );
    }
    return;
  }

  if (sub === "restyle") {
    const { compileWorkbook } = await import("../core/sheets/compiler.js");
    const { createSheetEngineAdapter } = await import("../core/sheets/adapter.js");
    const { spliceWorkbookIntoXlsx } = await import("../core/sheets/splicer.js");
    const t0 = performance.now();
    const comboId = parseFlag(args, "--combo");
    if (!comboId || !SHEET_COMBO_IDS.includes(comboId as typeof SHEET_COMBO_IDS[number])) {
      throw new Error(`Usage: forma sheets restyle <file|dir> --combo <${SHEET_COMBO_IDS.join("|")}> [-o out.xlsx] [--json]`);
    }
    const { projectDir, bookPath } = resolveBookTarget(positional[0], rawProjectFlag);
    const spec = readBookFile(bookPath);
    spec.combo = SheetComboIdSchema.parse(comboId);
    const defaultOut = path.join(path.dirname(bookPath), `${path.basename(bookPath, ".forma.json")}.xlsx`);
    const outFile = parseFlag(args, "-o")
      ? resolveOutPath(parseFlag(args, "-o"), rawProjectFlag, projectDir, "book.xlsx")
      : defaultOut;
    const prevBytes = fs.existsSync(outFile) ? new Uint8Array(fs.readFileSync(outFile)) : undefined;

    const compiled = compileWorkbook(spec, { skipLockedSheets: !prevBytes });
    if (!compiled.ok) {
      if (jsonMode) {
        console.log(JSON.stringify({ ok: false, errors: compiled.audit.errors }, null, 2));
      } else {
        console.error("Restyle failed:", compiled.audit.errors.map((e) => e.message).join("; "));
      }
      process.exit(1);
    }

    fs.writeFileSync(bookPath, `${JSON.stringify(spec, null, 2)}\n`, "utf-8");

    const adapter = createSheetEngineAdapter();
    const res = await adapter.runBatch(compiled.commands, outFile, {
      comboId: spec.combo,
      fontFamily: spec.fontFamily,
    });
    if (!res.ok) {
      throw new Error(res.errors.join("; "));
    }
    if (prevBytes) {
      const spliced = spliceWorkbookIntoXlsx(prevBytes, res.buffer, spec);
      fs.writeFileSync(outFile, spliced);
    }

    const compileMs = Math.round((performance.now() - t0) * 100) / 100;
    const protectedCount = spec.sheets.filter((s) => !isNativeSheet(s) || Boolean(s.lockedByHuman)).length;
    const updatedTabs = spec.sheets.length - protectedCount;
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            combo: spec.combo,
            updatedTabs,
            skippedLocked: protectedCount,
            verifiedBy: res.verifiedBy,
            compileMs,
            outFile,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `Restyled ${updatedTabs} tabs to "${spec.combo}" (skipped ${protectedCount} protected) in ${Math.round(compileMs)}ms -> ${outFile}`,
      );
    }
    return;
  }

  if (sub === "audit") {
    const { auditXlsxBuffer, autoHealWorkbook, lintWorkbook } = await import("../core/sheets/linter.js");
    const target = positional[0];
    if (!target) {
      throw new Error("Usage: forma sheets audit <model.xlsx|model.forma.json> [--json]");
    }
    const abs = path.resolve(target);
    if (!fs.existsSync(abs)) {
      throw new Error(`Target not found: ${abs}`);
    }
    if (abs.endsWith(".xlsx")) {
      const buf = new Uint8Array(fs.readFileSync(abs));
      const audit = await auditXlsxBuffer(buf);
      if (jsonMode) {
        console.log(JSON.stringify(audit, null, 2));
      } else {
        console.log(
          `Audit ${path.basename(abs)}: ${audit.ok ? "PASS" : "FAIL"} · ${audit.formulaCount} formulas · ${audit.errors.length} errors · ${audit.warnings.length} warnings`,
        );
      }
      if (!audit.ok) process.exit(1);
      return;
    }

    const { bookPath } = resolveBookTarget(abs, rawProjectFlag);
    const spec = readBookFile(bookPath);
    const strict = args.includes("--strict");
    const lint = strict ? lintWorkbook(spec) : autoHealWorkbook(spec).lint;
    if (jsonMode) {
      console.log(JSON.stringify(lint, null, 2));
    } else {
      console.log(
        `Audit ${path.basename(bookPath)}: ${lint.ok ? "PASS" : "FAIL"} · ${lint.formulaCount} formulas · ${lint.errors.length} errors`,
      );
    }
    if (!lint.ok) process.exit(1);
    return;
  }

  if (sub === "eval") {
    const expr = positional[0];
    if (!expr) {
      throw new Error('Usage: forma sheets eval "<formula>" [--in model.xlsx|model.forma.json] [--json]');
    }
    const inArg = parseFlag(args, "--in");
    const { createSheetEngineAdapter } = await import("../core/sheets/adapter.js");
    const { evaluateFormula } = await import("../core/sheets/formula.js");
    const { buildWorkbookCellGrid } = await import("../core/sheets/linter.js");
    const adapter = createSheetEngineAdapter();

    if (adapter.name === "forma-sheets-cli") {
      const value = await adapter.eval(expr, inArg ? path.resolve(inArg) : undefined);
      if (jsonMode) {
        console.log(JSON.stringify({ ok: true, expr, value, verifiedBy: "forma-sheets-cli" }, null, 2));
      } else {
        console.log(String(value ?? ""));
      }
      return;
    }

    let grid: CellGrid = { cells: new Map(), definedNames: new Map() };
    let defaultSheet = "Sheet1";
    if (inArg) {
      const absIn = path.resolve(inArg);
      if (absIn.endsWith(".xlsx")) {
        const loaded = await buildGridFromXlsx(absIn);
        grid = loaded.grid;
        defaultSheet = loaded.defaultSheet;
      } else {
        const spec = readBookFile(absIn);
        const built = buildWorkbookCellGrid(spec);
        grid = built.grid;
        defaultSheet = spec.sheets[0]?.name ?? "Sheet1";
      }
    }

    const outcome = evaluateFormula(
      expr.startsWith("=") ? expr : `=${expr}`,
      defaultSheet,
      grid,
      new Set(),
      new Map(),
    );
    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: !outcome.error,
            expr,
            value: outcome.value,
            error: outcome.error,
            verifiedBy: "static-fallback",
          },
          null,
          2,
        ),
      );
    } else {
      console.log(String(outcome.value ?? ""));
    }
    if (outcome.error) process.exit(1);
    return;
  }

  if (sub === "diff") {
    const oldArg = positional[0];
    const newArg = positional[1];
    if (!oldArg || !newArg) {
      throw new Error(
        "Usage: forma sheets diff <old.xlsx> <new.xlsx> [--locked-ranges Sheet!B2:B5] [-f model.forma.json | -d dir] [--json]",
      );
    }
    await runXlsxDiffCommand(oldArg, newArg, args, jsonMode, rawProjectFlag);
    return;
  }

  if (sub === "import") {
    const fileArg = positional[0];
    if (!fileArg) {
      throw new Error("Usage: forma sheets import <file.xlsx> [-d dir] [--json]");
    }
    const absFile = path.resolve(fileArg);
    const projectDir = path.resolve(rawProjectFlag ?? path.dirname(absFile));
    const buf = new Uint8Array(fs.readFileSync(absFile));
    const { importXlsxAsPassthrough } = await import("../core/sheets/splicer.js");
    const imported = importXlsxAsPassthrough(buf, path.basename(absFile));
    const wb = WorkbookSpecSchema.parse({
      title: path.basename(absFile, ".xlsx"),
      combo: "emerald-executive",
      sheets: imported.sheets,
    });
    const bookPath = getBookPath(projectDir);
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(bookPath, `${JSON.stringify(wb, null, 2)}\n`, "utf-8");
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, importedTabs: imported.sheetNames, bookPath }, null, 2));
    } else {
      console.log(`Imported ${imported.sheetNames.length} passthrough tabs into ${bookPath}`);
    }
    return;
  }

  throw new Error(`Unknown sheets subcommand "${sub}". Run "forma sheets --help".`);
}

async function runXlsxDiffCommand(
  oldArg: string,
  newArg: string,
  args: string[],
  jsonMode: boolean,
  rawProjectFlag?: string,
): Promise<void> {
  const fileFlag = parseFlag(args, "-f");
  const lockedFlag = parseFlag(args, "--locked-ranges");
  const oldBuf = new Uint8Array(fs.readFileSync(path.resolve(oldArg)));
  const newBuf = new Uint8Array(fs.readFileSync(path.resolve(newArg)));
  const { diffWorkbooks, extractRangeCellXml } = await import("../core/sheets/splicer.js");

  let spec: WorkbookSpec | undefined;
  try {
    const { bookPath } = resolveBookTarget(
      fileFlag,
      rawProjectFlag ?? path.dirname(path.resolve(newArg)),
    );
    if (fs.existsSync(bookPath)) {
      spec = readBookFile(bookPath);
    }
  } catch {
    spec = undefined;
  }

  const baseReport = spec
    ? await diffWorkbooks(oldBuf, newBuf, spec)
    : {
        ok: true,
        protectedTabs: [] as string[],
        protectedRanges: [] as Array<{ sheet: string; range: string }>,
        xmlByteIdenticalTabs: [] as string[],
        violations: [] as Array<{
          sheet: string;
          scope: "passthrough" | "lockedSheet" | "lockedRange";
          ref: string;
          before: string;
          after: string;
        }>,
      };

  const extraProtectedRanges: Array<{ sheet: string; range: string }> = [];
  if (lockedFlag) {
    for (const token of lockedFlag
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)) {
      const bang = token.indexOf("!");
      const sheetName =
        bang !== -1
          ? token.slice(0, bang).replace(/^'|'$/g, "")
          : spec?.sheets[0]?.name ?? "Assumptions";
      const rangeRef = bang !== -1 ? token.slice(bang + 1) : token;
      extraProtectedRanges.push({ sheet: sheetName, range: rangeRef });
      const oldXmlMap = extractRangeCellXml(oldBuf, sheetName, rangeRef);
      const newXmlMap = extractRangeCellXml(newBuf, sheetName, rangeRef);
      for (const [cellA1, oldCellXml] of oldXmlMap.entries()) {
        const newCellXml = newXmlMap.get(cellA1) ?? "";
        if (newCellXml !== oldCellXml) {
          baseReport.violations.push({
            sheet: sheetName,
            scope: "lockedRange",
            ref: cellA1,
            before: oldCellXml,
            after: newCellXml,
          });
        }
      }
    }
  }

  const report = {
    ...baseReport,
    protectedRanges: [...baseReport.protectedRanges, ...extraProtectedRanges],
    ok: baseReport.violations.length === 0,
  };

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `Sheets Diff: ${report.protectedTabs.length} protected tabs · ${report.protectedRanges.length} protected ranges · ${report.violations.length} violations`,
    );
  }
  if (!report.ok) process.exit(1);
}

async function runSlidesCommand(
  cmd: string,
  args: string[],
  positional: string[],
  jsonMode: boolean,
  rawProjectFlag?: string,
): Promise<boolean> {
  if (cmd === "schema") {
    const target = positional[0];
    const payload = target
      ? ARCHETYPE_DESCRIPTIONS[ArchetypeSchema.parse(target)]
      : ARCHETYPE_DESCRIPTIONS;
    console.log(JSON.stringify(payload, null, 2));
    return true;
  }

  if (cmd === "init") {
    const targetDir = path.resolve(positional[0] ?? rawProjectFlag ?? process.cwd());
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    loadSavedCombos(targetDir);
    fs.mkdirSync(targetDir, { recursive: true });
    const deckPath = getDeckPath(targetDir);
    const comboId = parseFlag(args, "--combo") ?? "swiss-keynote";
    const title = parseFlag(args, "--title") ?? (positional[0] ? path.basename(targetDir) : "Forma Presentation");
    const created = !fs.existsSync(deckPath);
    if (created) {
      const { applyComboToDeck } = await import("../core/slides/combos/index.js");
      const deck = createDefaultDeck(title);
      deck.version = "2.0";
      applyComboToDeck(deck, comboId);
      fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
    }
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, created, combo: comboId, deckPath }, null, 2));
    } else {
      console.log(`Initialized Forma Slides (${comboId}) at ${deckPath}`);
    }
    return true;
  }

  if (cmd === "import") {
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const fileArg = positional[0];
    if (!fileArg) {
      throw new Error("Usage: forma import <file.pptx|xlsx|pdf|docx|md|txt> [-d dir] [--json]");
    }
    const absFile = path.resolve(fileArg);
    const ext = path.extname(absFile).toLowerCase();

    if (ext === ".xlsx") {
      await handleSheetsCommand(["forma", "sheets", "import", absFile, ...(jsonMode ? ["--json"] : [])], jsonMode, projectDir);
      return true;
    }

    if (ext === ".pptx") {
      const { importPptxToCache } = await import("../core/slides/splicer.js");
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
      return true;
    }

    const { ingestSourceDocument } = await import("../core/shared/ingest.js");
    const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
    const res = await ingestSourceDocument(absFile, sourcesDir);
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    } else {
      console.log(`Ingested ${res.docName} (${res.chars} chars) -> ${res.outPath}`);
    }
    return true;
  }

  if (cmd === "lint") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    const { lintDeck } = await import("../core/slides/linter.js");
    const { autoHealDeck } = await import("../core/slides/normalizer/index.js");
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
    return true;
  }

  if (cmd === "build") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { PureTsPptxAdapter } = await import("../core/slides/adapter.js");
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    const { applyComboToDeck } = await import("../core/slides/combos/index.js");
    const { autoHealDeck } = await import("../core/slides/normalizer/index.js");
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
      if (!bin) throw new Error("Desktop engine binary not found in engine/slides/forma-slides.exe");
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
    return true;
  }

  if (cmd === "restyle") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { PureTsPptxAdapter } = await import("../core/slides/adapter.js");
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    const { applyComboToDeck } = await import("../core/slides/combos/index.js");
    const { autoHealDeck } = await import("../core/slides/normalizer/index.js");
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
    return true;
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

    const { FormaCliAdapter } = await import("../core/slides/adapter.js");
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
      return true;
    }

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
    return true;
  }

  if (cmd === "clone-brand") {
    const pptxArg = positional[0];
    const saveCombo = parseFlag(args, "--save-combo");
    if (!pptxArg || !saveCombo) {
      throw new Error("Usage: forma clone-brand <corp.pptx> --save-combo <name> [-d dir] [--json]");
    }
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const buf = new Uint8Array(fs.readFileSync(path.resolve(pptxArg)));
    const { cloneBrandToCombo } = await import("../core/slides/brand.js");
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
    return true;
  }

  if (cmd === "diff") {
    const oldArg = positional[0];
    const newArg = positional[1];
    if (!oldArg || !newArg) {
      throw new Error("Usage: forma diff <old.pptx|old.xlsx> <new.pptx|new.xlsx> [--locked-ranges Sheet!B2:B5] [-d dir] [--json]");
    }
    if (args.includes("--xlsx") || (oldArg.toLowerCase().endsWith(".xlsx") && newArg.toLowerCase().endsWith(".xlsx"))) {
      await runXlsxDiffCommand(oldArg, newArg, args, jsonMode, rawProjectFlag);
      return true;
    }
    const projectDir = path.resolve(rawProjectFlag ?? path.dirname(path.resolve(newArg)));
    const deckPath = getDeckPath(projectDir);
    const deck = fs.existsSync(deckPath) ? readDeckFile(deckPath) : undefined;
    const oldBuf = new Uint8Array(fs.readFileSync(path.resolve(oldArg)));
    const newBuf = new Uint8Array(fs.readFileSync(path.resolve(newArg)));
    const { diffPptxBuffers } = await import("../core/slides/brand.js");
    const report = diffPptxBuffers(oldBuf, newBuf, deck);

    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Diff: ${report.totalSlides} slides · ${report.protectedSlides} protected · ${report.protectedViolations.length} violations · ${report.xmlErrors.length} XML errors`,
      );
    }
    if (!report.ok) process.exit(1);
    return true;
  }

  if (cmd === "open") {
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const targetFile = resolveOutPath(positional[0], rawProjectFlag, projectDir);
    const bin = resolveDesktopEngineBinary();
    if (!bin) {
      throw new Error("Desktop engine binary not found in engine/slides/forma-slides.exe");
    }
    const child = spawn(bin, [targetFile], { detached: true, stdio: "ignore" });
    child.unref();
    console.log(`Opened ${targetFile} in ${path.basename(bin)}`);
    return true;
  }

  if (cmd === "lock" || cmd === "unlock") {
    const projectDir = path.resolve(rawProjectFlag ?? process.cwd());
    const slideId = positional[0];
    if (!slideId) {
      throw new Error(`Usage: forma ${cmd} <slideId> [-d dir] [--json]`);
    }
    const unlocked = cmd === "unlock" || args.includes("--unlock");
    const deckPath = getDeckPath(projectDir);
    let deck = readDeckFile(deckPath);
    const slide = deck.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`Slide "${slideId}" not found.`);
    }
    slide.lockedByHuman = !unlocked;
    const manifest = loadProjectManifest(projectDir);
    if (!unlocked && manifest) {
      const { freezeLockedSlideBindings } = await import("../core/shared/sync.js");
      deck = freezeLockedSlideBindings(deck, manifest);
    }
    fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2));
    if (jsonMode) {
      console.log(JSON.stringify({ ok: true, slideId, lockedByHuman: slide.lockedByHuman }, null, 2));
    } else {
      console.log(`Slide "${slideId}" lockedByHuman=${slide.lockedByHuman}`);
    }
    return true;
  }

  return false;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "help";
  const jsonMode = args.includes("--json");
  const rawProjectFlag = parseFlag(args, "-d");
  const positional = getPositionalArgs(args);

  if (cmd === "--version" || cmd === "-v" || cmd === "version") {
    console.log(`forma ${PACKAGE_VERSION}`);
    return;
  }

  if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    printUsage();
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    printUsage(cmd);
    return;
  }

  if (cmd === "sheets") {
    await handleSheetsCommand(args, jsonMode, rawProjectFlag);
    return;
  }

  if (cmd === "slides") {
    const sub = args[1] ?? "help";
    if (sub === "help" || sub === "--help" || sub === "-h") {
      printUsage("slides");
      return;
    }
    const subPos = getPositionalArgs(args, 2);
    const handled = await runSlidesCommand(sub, args, subPos, jsonMode, rawProjectFlag);
    if (!handled) {
      throw new Error(`Unknown slides subcommand "${sub}". Run "forma slides --help".`);
    }
    return;
  }

  // Suite `forma init --type project`
  if (cmd === "init" && parseFlag(args, "--type") === "project") {
    const targetDir = path.resolve(positional[0] ?? rawProjectFlag ?? process.cwd());
    const rawCombo = parseFlag(args, "--combo") ?? "emerald-executive";
    const sheetCombo = getSheetCombo(rawCombo);
    const title = parseFlag(args, "--title") ?? (positional[0] ? path.basename(targetDir) : "Forma Project");

    fs.mkdirSync(path.join(targetDir, "sheets"), { recursive: true });
    fs.mkdirSync(path.join(targetDir, "slides"), { recursive: true });
    fs.mkdirSync(path.join(targetDir, "exports"), { recursive: true });

    const sheetRel = "sheets/model.forma.json";
    const slideRel = "slides/deck.forma.json";
    const sheetPath = path.join(targetDir, sheetRel);
    const slidePath = path.join(targetDir, slideRel);

    if (!fs.existsSync(sheetPath)) {
      const wb = createDefaultWorkbook(title, sheetCombo.id);
      fs.writeFileSync(sheetPath, `${JSON.stringify(wb, null, 2)}\n`, "utf-8");
    }
    if (!fs.existsSync(slidePath)) {
      const { applyComboToDeck } = await import("../core/slides/combos/index.js");
      const deck = createDefaultDeck(title);
      deck.version = "2.0";
      applyComboToDeck(deck, sheetCombo.pairedSlidesCombo);
      fs.writeFileSync(slidePath, `${JSON.stringify(deck, null, 2)}\n`, "utf-8");
    }

    const manifestPath = path.join(targetDir, "project.forma.json");
    let manifest: ProjectManifest;
    if (fs.existsSync(manifestPath)) {
      manifest = parseProjectManifest(fs.readFileSync(manifestPath, "utf-8"));
    } else {
      manifest = createProjectManifest(title, { activeComboFamily: sheetCombo.id });
      manifest.artifacts.sheets.push({
        id: "model",
        path: sheetRel,
        exportPath: "exports/model.xlsx",
      });
      manifest.artifacts.slides.push({
        id: "deck",
        path: slideRel,
        exportPath: "exports/deck.pptx",
      });
      saveProjectManifest(targetDir, manifest);
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            type: "project",
            combo: sheetCombo.id,
            pairedSlidesCombo: sheetCombo.pairedSlidesCombo,
            manifestPath,
            sheetPath,
            slidePath,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Initialized Forma Suite project (${sheetCombo.id} + ${sheetCombo.pairedSlidesCombo}) at ${manifestPath}`);
    }
    return;
  }

  if (cmd === "sync") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { syncProjectOnDisk } = await import("../core/shared/sync.js");
    await warmUpFormaRuntime();
    const target = positional[0] ?? rawProjectFlag ?? process.cwd();
    const report = await syncProjectOnDisk(target);
    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Sync ${report.ok ? "PASS" : "FAIL"} · ${report.changedLinks.length} links changed · ${report.updatedSlides.length} slides updated · ${report.staleLockedConsumers.length} stale locked · ${report.protectedByteDiffs} protected byte-diffs · ${report.durationMs}ms`,
      );
      for (const stale of report.staleLockedConsumers) {
        console.log(`  [STALE] ${stale.message}`);
      }
    }
    if (!report.ok) process.exit(1);
    return;
  }

  if (cmd === "exec") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { loadCachedSourcesSync } = await import("../core/shared/ingest.js");
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    const { executeFormaScript } = await import("../sandbox/executor.js");
    await warmUpFormaRuntime();
    const rawDir = path.resolve(rawProjectFlag ?? process.cwd());
    const manifestPath = findProjectManifestPath(rawDir);
    const projectRoot = manifestPath ? path.dirname(manifestPath) : rawDir;
    const manifest = manifestPath ? parseProjectManifest(fs.readFileSync(manifestPath, "utf-8")) : undefined;

    loadSavedCombos(projectRoot);
    const inlineCode = parseFlag(args, "-e");
    const scriptFile = !inlineCode ? positional[0] : undefined;
    const code = inlineCode ?? (scriptFile ? fs.readFileSync(path.resolve(scriptFile), "utf-8") : "");
    if (!code.trim()) {
      throw new Error('Usage: forma exec <script.ts> [-d dir] [--json]  OR  forma exec -e "..." [-d dir] [--json]');
    }

    const deckRel = manifest?.artifacts.slides[0]?.path ?? "deck.forma.json";
    const deckPath = path.resolve(projectRoot, deckRel);
    const deck = fs.existsSync(deckPath)
      ? readDeckFile(deckPath)
      : createDefaultDeck(manifest?.meta.name ?? "Forma Presentation");

    const bookRel = manifest?.artifacts.sheets[0]?.path ?? "book.forma.json";
    const bookPath = path.resolve(projectRoot, bookRel);
    const workbook = fs.existsSync(bookPath)
      ? readBookFile(bookPath)
      : createDefaultWorkbook(manifest?.meta.name ?? "Forma Workbook");

    const sources = loadCachedSourcesSync(path.join(projectRoot, ".forma-cache", "sources"));
    const links = registryFromManifest(manifest);

    const result = await executeFormaScript(code, deck, sources, {
      links,
      manifest,
      workbook,
    });
    if (!result.ok) {
      if (jsonMode) {
        console.log(
          JSON.stringify(
            {
              ok: false,
              error: result.error,
              lintErrors: result.lintErrors,
              lintWarnings: result.lintWarnings,
              sheetErrors: result.sheetLint?.errors,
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

    fs.mkdirSync(projectRoot, { recursive: true });
    if (result.deck.slides.length > 0 || fs.existsSync(deckPath) || !result.workbookTouched) {
      fs.mkdirSync(path.dirname(deckPath), { recursive: true });
      fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");
    }
    if (result.workbookTouched && result.workbook) {
      fs.mkdirSync(path.dirname(bookPath), { recursive: true });
      fs.writeFileSync(bookPath, JSON.stringify(result.workbook, null, 2), "utf-8");
    }
    const manifestToSave = result.manifest ?? manifest;
    if (manifestToSave && (result.manifestTouched || result.layoutMap)) {
      const nextManifest = structuredClone(manifestToSave);
      if (result.layoutMap) {
        nextManifest.lastLayoutMap = result.layoutMap;
      }
      saveProjectManifest(projectRoot, nextManifest);
    }

    let xlsxOut: string | undefined;
    let pptxOut: string | undefined;
    if (manifest || args.includes("--export") || result.outputs) {
      if (result.workbookTouched && result.workbook && result.compiledSheets) {
        const { createSheetEngineAdapter } = await import("../core/sheets/adapter.js");
        const { spliceWorkbookIntoXlsx } = await import("../core/sheets/splicer.js");
        const xlsxRel = result.outputs?.workbook ?? manifest?.artifacts.sheets[0]?.exportPath ?? "exports/model.xlsx";
        xlsxOut = path.resolve(projectRoot, xlsxRel);
        const prevBytes = fs.existsSync(xlsxOut) ? new Uint8Array(fs.readFileSync(xlsxOut)) : undefined;
        const adapter = createSheetEngineAdapter();
        const batchOut = await adapter.runBatch(result.compiledSheets.commands, xlsxOut, {
          comboId: result.workbook.combo,
          fontFamily: result.workbook.fontFamily ?? result.compileDeck.theme.fontFamily,
        });
        if (!batchOut.ok) {
          throw new Error(`Sheets export failed: ${batchOut.errors.join("; ")}`);
        }
        if (
          prevBytes &&
          result.workbook.sheets.some((s) => !isNativeSheet(s) || s.lockedByHuman || s.lockedRanges.length > 0)
        ) {
          const spliced = spliceWorkbookIntoXlsx(prevBytes, batchOut.buffer, result.workbook);
          fs.writeFileSync(xlsxOut, spliced);
        }
      }
      if (result.compileDeck.slides.length > 0 && (manifest || args.includes("--export") || result.outputs?.deck)) {
        const { PureTsPptxAdapter } = await import("../core/slides/adapter.js");
        const pptxRel = result.outputs?.deck ?? manifest?.artifacts.slides[0]?.exportPath ?? "exports/deck.pptx";
        pptxOut = path.resolve(projectRoot, pptxRel);
        fs.mkdirSync(path.dirname(pptxOut), { recursive: true });
        const exported = await new PureTsPptxAdapter().exportPptx(result.compileDeck, {
          projectDir: path.dirname(deckPath),
        });
        fs.writeFileSync(pptxOut, exported.buffer);
      }
    }

    if (jsonMode) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            slideCount: result.deck.slides.length,
            lintWarnings: result.lintWarnings,
            ...(result.workbookTouched ? { bookPath, sheetFormulaCount: result.sheetLint?.formulaCount } : {}),
            ...(result.syncReport ? { syncReport: result.syncReport } : {}),
            ...(xlsxOut ? { xlsxPath: xlsxOut } : {}),
            ...(pptxOut ? { pptxPath: pptxOut } : {}),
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

  if (cmd === "serve" || cmd === "studio") {
    const { warmUpFormaRuntime } = await import("../daemon/index.js");
    const { loadSavedCombos } = await import("../core/slides/brand.js");
    const { startStudioServer } = await import("../studio/server.js");
    await warmUpFormaRuntime();
    const projectArg = parseFlag(args, "-p");
    const resolvedTarget = projectArg
      ? projectArg.endsWith(".json")
        ? path.dirname(path.resolve(projectArg))
        : path.resolve(projectArg)
      : path.resolve(rawProjectFlag ?? process.cwd());
    loadSavedCombos(resolvedTarget);
    const port = Number.parseInt(parseFlag(args, "--port") ?? "4173", 10);
    await startStudioServer(resolvedTarget, port);
    return;
  }

  if (cmd === "bench") {
    const suiteDir = path.resolve(parseFlag(args, "--suite") ?? "benchmarks");
    const isSuiteBench07 =
      path.basename(suiteDir) === "bench-07-suite-model-sync" ||
      fs.existsSync(path.join(suiteDir, "bench-suite.json"));
    if (isSuiteBench07) {
      const { runV03SuiteBenchmark } = await import("../core/shared/bench-suite.js");
      const strictOracle = args.includes("--strict-oracle");
      const report = await runV03SuiteBenchmark(suiteDir, {
        writeReport: !args.includes("--no-write"),
        strictOracle,
      });
      if (jsonMode) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `=== Forma v0.3 Suite Benchmark 07 (warmBoot=${report.warmBootMs}ms) ===`,
        );
        console.log(
          `Turn 1: calls=${report.turn1.toolCalls} | compile=${report.turn1.compileMs}ms | wall=${report.turn1.wallClockMs}ms | ${report.turn1.sheetCount} tabs · ${report.turn1.formulaCount} formulas · ${report.turn1.sheetChartCount} charts | ${report.turn1.slideCount} slides | errs=${report.turn1.formulaErrors}`,
        );
        console.log(
          `Turn 2: calls=${report.turn2.toolCalls} | sync=${report.turn2.syncMs}ms | wall=${report.turn2.wallClockMs}ms | updated=${report.turn2.updatedSlides.join(",")} | stale=${report.turn2.staleLockedConsumers.length} | rangeDiff=${report.turn2.lockedRangeByteDiffs}B | slideDiff=${report.turn2.lockedSlideByteDiffs}B | mismatches=${report.turn2.crossAppMismatches}`,
        );
        console.log(
          `${report.totals.passed ? "[PASS]" : "[FAIL]"} totalCalls=${report.totals.totalToolCalls} | wall=${report.totals.totalWallClockMs}ms | formulas=${report.totals.formulaCount} | errs=${report.totals.formulaErrors} | hardcodedTotals=${report.totals.hardcodedTotals} | ###=${report.totals.truncationViolations} | verifiedBy=${report.verifiedBy}`,
        );
      }
      if (!report.totals.passed) process.exit(1);
      return;
    }

    const { runV02BenchmarkSuite } = await import("../core/slides/bench.js");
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

  const handledRoot = await runSlidesCommand(cmd, args, positional, jsonMode, rawProjectFlag);
  if (handledRoot) return;

  printUsage();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
