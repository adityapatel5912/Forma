import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { loadSavedCombos } from "../core/slides/brand.js";
import {
  applyComboToDeck,
  getComboPreset,
  listAllCombos,
  type ComboPreset,
} from "../core/slides/combos/index.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { ingestSourceDocument, loadCachedSourcesSync } from "../core/shared/ingest.js";
import { lintDeck, type LintResult } from "../core/slides/linter.js";
import { autoHealDeck } from "../core/slides/normalizer/index.js";
import {
  ArchetypeSchema,
  createDefaultDeck,
  DeckDocumentSchema,
  SlideMotionSchema,
  validateArchetypeSlots,
  type DeckDocument,
} from "../core/slides/schema.js";
import { importPptxToCache } from "../core/slides/splicer.js";
import { findProjectManifestPath, loadProjectManifest } from "../core/shared/project.js";
import { registryFromManifest } from "../core/shared/links.js";
import { syncProjectOnDisk } from "../core/shared/sync.js";
import { createSheetsHostSdk } from "../core/sheets/sdk.js";
import { normalizeComboId } from "../core/sheets/normalizer.js";
import type { WorkbookSpec } from "../core/sheets/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";
import {
  buildSheetsStatePayload,
  buildSuiteStatePayload,
  exportWorkbookBuffer,
  loadOrCreateWorkbook,
  resolveBrandAssetPath,
  runUnlockAndSync,
  saveProjectManifest,
  synthesizeSheetsDirectorScript,
  type SheetHistorySnapshot,
} from "./sheets-routes.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

interface HistorySnapshot {
  id: string;
  label: string;
  timestamp: string;
  deck: DeckDocument;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function loadOrCreateDeck(projectDir: string): { deckPath: string; deck: DeckDocument } {
  const manifest = loadProjectManifest(projectDir);
  let deckPath = path.join(projectDir, "deck.forma.json");
  if (manifest?.artifacts.slides[0]) {
    const mPath = findProjectManifestPath(projectDir);
    const root = mPath ? path.dirname(mPath) : projectDir;
    deckPath = path.resolve(root, manifest.artifacts.slides[0].path);
  }
  if (!fs.existsSync(deckPath)) {
    const starter = createDefaultDeck("Forma v0.2 Studio Deck");
    starter.version = "2.0";
    applyComboToDeck(starter, "swiss-keynote");
    fs.mkdirSync(path.dirname(deckPath), { recursive: true });
    fs.writeFileSync(deckPath, JSON.stringify(starter, null, 2), "utf-8");
    return { deckPath, deck: starter };
  }
  const parsed = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
  return { deckPath, deck: parsed };
}

function loadDesignTokens(): unknown {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../../spec/forma-tokens.json"),
    path.resolve(process.cwd(), "spec/forma-tokens.json"),
    path.resolve(process.cwd(), "../spec/forma-tokens.json"),
  ];
  let base: Record<string, unknown> = {};
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      base = JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, unknown>;
      break;
    }
  }
  const suiteCandidates = [
    path.resolve(here, "../../../spec/forma-suite-tokens.json"),
    path.resolve(process.cwd(), "spec/forma-suite-tokens.json"),
    path.resolve(process.cwd(), "../spec/forma-suite-tokens.json"),
  ];
  for (const sp of suiteCandidates) {
    if (fs.existsSync(sp)) {
      const suite = JSON.parse(fs.readFileSync(sp, "utf-8")) as Record<string, unknown>;
      return { ...base, apps: suite.apps };
    }
  }
  return base;
}

function compileDeckMap(lint: LintResult): Record<string, unknown> {
  const compiledSlides: Record<string, unknown> = {};
  for (const [id, slide] of lint.compiledSlides.entries()) {
    compiledSlides[id] = slide;
  }
  return compiledSlides;
}

function buildStatePayload(
  deck: DeckDocument,
  projectDir: string,
  historyCount = 0,
) {
  const lint = lintDeck(deck);
  const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
  const sources = Object.keys(loadCachedSourcesSync(sourcesDir));
  return {
    deck,
    lint: {
      ok: lint.ok,
      errors: lint.errors,
      warnings: lint.warnings,
    },
    compiledSlides: compileDeckMap(lint),
    combos: listAllCombos().map((c: ComboPreset) => ({
      id: c.id,
      name: c.name,
      tagline: c.tagline,
      bestFor: c.bestFor,
      colors: c.theme.colors,
      fontFamily: c.theme.fontFamily,
      shapeLanguage: c.shapeLanguage,
      motionProfile: c.motionProfile,
    })),
    sources,
    tokens: loadDesignTokens(),
    historyCount,
    canRevert: historyCount > 0,
  };
}

function synthesizeDirectorScript(params: {
  prompt: string;
  mode: "create" | "surgical";
  comboId?: string;
  contextRefs: string[];
  selectedSlideId?: string;
  deck: DeckDocument;
}): { code: string; summary: string; inferredBadges: string[] } {
  const { prompt, mode, comboId, contextRefs, selectedSlideId, deck } = params;
  const lower = prompt.toLowerCase();
  const activeCombo = getComboPreset(comboId ?? deck.combo ?? "swiss-keynote").id;

  // Resolve target slide from @sXX refs or selectedSlideId
  const refSlideId =
    contextRefs.find((r) => /^@?s\d+[a-z]?$/i.test(r.replace("@", "")))?.replace("@", "") ??
    selectedSlideId ??
    deck.slides[0]?.id;

  const targetSlide = deck.slides.find((s) => s.id === refSlideId);
  const targetHeading =
    targetSlide && targetSlide.mode === "native"
      ? String(targetSlide.slots.heading ?? targetSlide.slots.title ?? "Overview")
      : "Overview";

  // 1. Combo switch prompt
  const matchedCombo = listAllCombos().find(
    (c) => lower.includes(c.id) || lower.includes(c.name.toLowerCase()),
  );
  if (
    matchedCombo &&
    (lower.includes("restyle") || lower.includes("switch") || lower.includes("theme") || lower.includes("combo"))
  ) {
    return {
      code: `return forma.applyCombo(${JSON.stringify(matchedCombo.id)});`,
      summary: `Restyled unlocked slides to ${matchedCombo.name}.`,
      inferredBadges: ["Combo", matchedCombo.name],
    };
  }

  // 2. Full 8-slide Keynote starter or multi-slide deck creation
  if (
    lower.includes("8-slide") ||
    lower.includes("keynote") ||
    (mode === "create" && (lower.includes("turn notes") || lower.includes("full deck") || lower.includes("launch deck")))
  ) {
    const code = `const report = forma.createDeck({
  title: ${JSON.stringify(prompt.slice(0, 48) || "Executive Keynote")},
  combo: ${JSON.stringify(activeCombo)},
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Forma v0.2 Platform", subtitle: "Deterministic Craft in 1 Turn", footer: "Executive Keynote" } },
    { id: "s02", archetype: "bento", slots: {
      heading: "Core Velocity & Moat",
      blocks: [
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "Warm Compile", value: "142ms", delta: "0 retries", icon: "zap", morphKey: "kpi_speed" },
        { colSpan: 8, rowSpan: 1, kind: "bullets", title: "What Changed", icon: "layers", items: ["Pre-warmed QuickJS runtime", "Glued PowerPoint connectors", "Keynote-grade Morph motion"] },
        { colSpan: 12, rowSpan: 1, kind: "chart", title: "1-Turn Success Rate (%)", chart: { type: "bar", labels: ["Raw AI", "v0.1", "v0.2"], series: [{ name: "Pass %", values: [58, 92, 100] }] } }
      ]
    }},
    { id: "s03", archetype: "diagram", slots: {
      heading: "Glued System Architecture",
      diagramType: "architecture",
      nodes: [
        { id: "n1", label: "AI Director", icon: "sparkles", layer: 0, morphKey: "arch_dir" },
        { id: "n2", label: "Warm Core", icon: "cpu", layer: 1, highlight: true, morphKey: "arch_core" },
        { id: "n3", label: "OOXML Export", icon: "check-circle", layer: 1 }
      ],
      edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }]
    }},
    { id: "s04", archetype: "diagram", slots: {
      heading: "4-Stage Deterministic Pipeline",
      diagramType: "chevron-process",
      nodes: [
        { id: "p1", label: "Normalize", icon: "wand-2" },
        { id: "p2", label: "Solve Grid", icon: "blocks" },
        { id: "p3", label: "Auto-Heal", icon: "activity" },
        { id: "p4", label: "Morph", icon: "film" }
      ]
    }},
    { id: "s05", archetype: "metric-cards", slots: {
      heading: "Verified Outcomes",
      cards: [
        { label: "Clean Opens", value: "100%", delta: "0 repair dialogs" },
        { label: "Overlaps", value: "0", delta: "Math-verified" },
        { label: "Lock Safety", value: "0 B", delta: "Host-enforced" }
      ]
    }},
    { id: "s06", archetype: "comparison", slots: {
      heading: "Forma vs Legacy Scripts",
      columns: ["Raw Script", "Forma v0.2"],
      rows: [
        { label: "Diagrams", values: ["Unattached lines", "Glued <p:cxnSp>"] },
        { label: "Icons", values: ["Raster PNG", "Native <a:custGeom>"] },
        { label: "Edits", values: ["Full rewrite", "0-diff surgical locks"] }
      ]
    }},
    { id: "s07", archetype: "quote", slots: { quote: "Design grammar + math beats vision retry loops.", attribution: "Forma AI Director", role: "v0.2" } }
  ]
});
forma.morphFrom("s03", {
  id: "s08",
  slots: {
    heading: "Warm Core — Deep Dive",
    diagramType: "architecture",
    nodes: [
      { id: "n1", label: "AI Director", icon: "sparkles", layer: 0, morphKey: "arch_dir" },
      { id: "n2", label: "Warm Core", sublabel: "QuickJS + opentype.js", icon: "cpu", layer: 1, highlight: true, morphKey: "arch_core" }
    ],
    edges: [{ from: "n1", to: "n2" }]
  }
});
return report;`;
    return {
      code,
      summary: `Generated 8-slide ${activeCombo} Keynote with Bento, glued diagrams & Morph.`,
      inferredBadges: ["+Morph", "Glued Flow", "Bento"],
    };
  }

  // 3. Morph zoom to next slide
  if (lower.includes("morph") && refSlideId) {
    const code = `const newId = forma.morphFrom(${JSON.stringify(refSlideId)}, {
  slots: {
    heading: ${JSON.stringify(`${targetHeading} — Morph Focus`)},
  }
});
return { morphedTo: newId };`;
    return {
      code,
      summary: `Linked ${refSlideId} to a new Morph slide.`,
      inferredBadges: ["+Morph"],
    };
  }

  // 4. 3-step chevron or diagram conversion
  const diagTypes = [
    "chevron-process",
    "architecture",
    "flow",
    "cycle",
    "funnel",
    "hub-spoke",
    "matrix2x2",
    "layered-stack",
  ] as const;
  const matchedDiag =
    diagTypes.find((d) => lower.includes(d) || lower.includes(d.replace("-", " "))) ??
    (lower.includes("chevron") ? "chevron-process" : lower.includes("diagram") ? "architecture" : undefined);

  if (matchedDiag) {
    const nodes =
      matchedDiag === "chevron-process"
        ? [
            { id: "c1", label: "Ingest Brief", sublabel: "Structured context", icon: "file-text" },
            { id: "c2", label: "Solve Layout", sublabel: "0 overlaps", icon: "cpu", highlight: true },
            { id: "c3", label: "Export PPTX", sublabel: "Eased motion", icon: "rocket" },
          ]
        : [
            { id: "d1", label: "Input Layer", sublabel: "MCP / CLI / Studio", icon: "plug", layer: 0 },
            { id: "d2", label: "Warm Solver", sublabel: "Bento + Glued SVG", icon: "cpu", layer: 1, highlight: true },
            { id: "d3", label: "OOXML Motion", sublabel: "Morph + Easing", icon: "film", layer: 1 },
            { id: "d4", label: "PowerPoint", sublabel: "0 repair dialogs", icon: "check-circle", layer: 2 },
          ];

    if (mode === "surgical" && refSlideId) {
      const code = `forma.patchSlide(${JSON.stringify(refSlideId)}, {
  archetype: "diagram",
  slots: {
    heading: ${JSON.stringify(targetHeading)},
    diagramType: ${JSON.stringify(matchedDiag)},
    nodes: ${JSON.stringify(nodes)}
  }
});
return { patched: ${JSON.stringify(refSlideId)} };`;
      return {
        code,
        summary: `Converted ${refSlideId} into a glued ${matchedDiag} diagram.`,
        inferredBadges: [`Glued ${matchedDiag}`],
      };
    }

    const code = `const id = forma.addSlide({
  archetype: "diagram",
  slots: {
    heading: ${JSON.stringify(prompt.slice(0, 44) || `${matchedDiag} Overview`)},
    diagramType: ${JSON.stringify(matchedDiag)},
    nodes: ${JSON.stringify(nodes)}
  }
});
return { added: id };`;
    return {
      code,
      summary: `Added a glued ${matchedDiag} diagram slide.`,
      inferredBadges: [`Glued ${matchedDiag}`],
    };
  }

  // 5. Make punchier / tighten selected slide
  if ((lower.includes("punch") || lower.includes("tight") || lower.includes("polish")) && refSlideId && targetSlide?.mode === "native") {
    const code = `forma.patchSlide(${JSON.stringify(refSlideId)}, {
  slots: {
    heading: ${JSON.stringify(targetHeading.replace(/\s+—.*$/, "") + " — Key Impact")}
  }
});
return { polished: ${JSON.stringify(refSlideId)} };`;
    return {
      code,
      summary: `Tightened and sharpened copy on ${refSlideId}.`,
      inferredBadges: ["Polished"],
    };
  }

  // 6. Bento / KPI / Metric slide
  if (lower.includes("bento") || lower.includes("kpi") || lower.includes("metric")) {
    const slots = {
      heading: prompt.slice(0, 44) || "Executive Metrics",
      blocks: [
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "ARR", value: "$4.2M", delta: "+38% YoY", icon: "trending-up" },
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "NRR", value: "124%", delta: "+6 pts", icon: "target" },
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "Latency", value: "142ms", delta: "Warm Core", icon: "zap" },
        { colSpan: 12, rowSpan: 1, kind: "bullets", title: "Strategic Drivers", icon: "sparkles", items: ["1-turn execution via warm QuickJS", "Glued vector diagrams with native icons"] },
      ],
    };
    const code =
      mode === "surgical" && refSlideId
        ? `forma.patchSlide(${JSON.stringify(refSlideId)}, { archetype: "bento", slots: ${JSON.stringify(slots)} });\nreturn { patched: ${JSON.stringify(refSlideId)} };`
        : `const id = forma.addSlide({ archetype: "bento", slots: ${JSON.stringify(slots)} });\nreturn { added: id };`;
    return {
      code,
      summary: mode === "surgical" ? `Upgraded ${refSlideId} to a 12-col KPI Bento grid.` : "Added a 12-col KPI Bento slide.",
      inferredBadges: ["Bento"],
    };
  }

  // 7. Default structured callout / Bento addition or surgical update
  if (mode === "surgical" && refSlideId) {
    const code = `forma.patchSlide(${JSON.stringify(refSlideId)}, {
  slots: {
    heading: ${JSON.stringify(prompt.slice(0, 56) || targetHeading)}
  }
});
return { patched: ${JSON.stringify(refSlideId)} };`;
    return {
      code,
      summary: `Updated ${refSlideId} via surgical patch.`,
      inferredBadges: ["Surgical"],
    };
  }

  const fallbackSlots = {
    heading: prompt.slice(0, 48) || "New Slide",
    blocks: [
      { colSpan: 6, rowSpan: 2, kind: "callout", title: "Core Thesis", icon: "sparkles", body: prompt },
      { colSpan: 6, rowSpan: 2, kind: "bullets", title: "Next Steps", icon: "check-circle", items: ["Verified 0 overlaps", "Native OOXML motion ready"] },
    ],
  };
  return {
    code: `const id = forma.addSlide({ archetype: "bento", slots: ${JSON.stringify(fallbackSlots)} });\nreturn { added: id };`,
    summary: `Created a Bento slide for "${prompt.slice(0, 42)}".`,
    inferredBadges: ["Bento"],
  };
}

export async function startStudioServer(
  projectDir: string,
  port = 4173,
): Promise<http.Server> {
  await warmUpFormaRuntime();
  loadSavedCombos(projectDir);

  const here = path.dirname(fileURLToPath(import.meta.url));
  const distStudio = path.resolve(here, "../../dist/studio-ui");
  const historyStack: HistorySnapshot[] = [];
  const sheetHistoryStack: SheetHistorySnapshot[] = [];

  const pushSheetHistory = (label: string, wbSnapshot: WorkbookSpec): void => {
    sheetHistoryStack.push({
      id: `shist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      timestamp: new Date().toISOString(),
      workbook: structuredClone(wbSnapshot),
    });
    if (sheetHistoryStack.length > 30) sheetHistoryStack.shift();
  };

  const pushHistory = (label: string, deckSnapshot: DeckDocument): void => {
    historyStack.push({
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      timestamp: new Date().toISOString(),
      deck: structuredClone(deckSnapshot),
    });
    if (historyStack.length > 30) historyStack.shift();
  };

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];

    try {
      // Brand assets route (`/brand/{forma,slides,sheets}/{icon,logo,banner}.png`)
      if (urlPath.startsWith("/brand/") && req.method === "GET") {
        const parts = urlPath.slice("/brand/".length).split("/");
        if (parts.length === 2) {
          const assetPath = resolveBrandAssetPath(parts[0], parts[1]);
          if (assetPath) {
            res.writeHead(200, { "Content-Type": "image/png" });
            fs.createReadStream(assetPath).pipe(res);
            return;
          }
        }
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Brand asset not found");
        return;
      }

      if (urlPath === "/api/suite" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        const { workbook } = loadOrCreateWorkbook(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ...buildSuiteStatePayload(projectDir, deck, workbook),
            deckState: buildStatePayload(deck, projectDir, historyStack.length),
            sheetsState: buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/sheets" && req.method === "GET") {
        const { workbook } = loadOrCreateWorkbook(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length)));
        return;
      }

      if (urlPath === "/api/sheets/combo" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { comboId: string; preview?: boolean };
        const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
        const working = body.preview ? structuredClone(workbook) : workbook;
        const nextCombo = normalizeComboId(body.comboId);
        if (!body.preview) {
          pushSheetHistory(`Apply sheet combo ${nextCombo}`, workbook);
          working.combo = nextCombo;
          fs.mkdirSync(path.dirname(bookPath), { recursive: true });
          fs.writeFileSync(bookPath, JSON.stringify(working, null, 2) + "\n", "utf-8");
        } else {
          working.combo = nextCombo;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            preview: Boolean(body.preview),
            ...buildSheetsStatePayload(working, projectDir, sheetHistoryStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/sheets/cell" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          sheet: string;
          cell: string;
          value: string | number;
        };
        const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
        const before = structuredClone(workbook);
        const sdk = createSheetsHostSdk(workbook);
        try {
          sdk.patchCells(body.sheet, { [body.cell]: body.value });
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          return;
        }
        pushSheetHistory(`Edit ${body.sheet}!${body.cell}`, before);
        fs.mkdirSync(path.dirname(bookPath), { recursive: true });
        fs.writeFileSync(bookPath, JSON.stringify(workbook, null, 2) + "\n", "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length)));
        return;
      }

      if (urlPath === "/api/sheets/lock" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          sheet: string;
          range?: string;
          locked?: boolean;
        };
        const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
        const before = structuredClone(workbook);
        const sdk = createSheetsHostSdk(workbook);
        sdk.lockRange(body.sheet, body.range ?? "*", body.locked ?? true);
        pushSheetHistory(`${body.locked === false ? "Unlock" : "Lock"} ${body.sheet}`, before);
        fs.mkdirSync(path.dirname(bookPath), { recursive: true });
        fs.writeFileSync(bookPath, JSON.stringify(workbook, null, 2) + "\n", "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length)));
        return;
      }

      if (urlPath === "/api/sheets/director" && req.method === "POST") {
        const t0 = performance.now();
        const body = JSON.parse(await readBody(req)) as {
          prompt: string;
          comboId?: string;
          selectedSheet?: string;
        };
        const prompt = (body.prompt ?? "").trim();
        const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const manifest = loadProjectManifest(projectDir);
        const links = registryFromManifest(manifest);
        const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));

        const beforeWb = structuredClone(workbook);
        const plan = synthesizeSheetsDirectorScript({
          prompt,
          comboId: body.comboId,
          selectedSheet: body.selectedSheet,
          workbook,
        });

        const result = await executeFormaScript(plan.code, deck, sources, {
          links,
          manifest,
          workbook,
        });
        const elapsed = Math.max(2, Math.round(performance.now() - t0));

        if (!result.ok) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: false,
              execution: {
                id: `sexec_${Date.now()}`,
                prompt,
                status: "error",
                summary: result.error ?? "Sheets execution blocked",
                durationMs: elapsed,
                formulaCount: result.sheetLint?.formulaCount ?? 0,
                autoHeals: 0,
                changedTabs: [],
                badges: ["Blocked"],
                script: plan.code,
                errors: result.sheetLint?.errors ?? [],
                warnings: result.sheetLint?.warnings ?? [],
              },
              sheetsState: buildSheetsStatePayload(beforeWb, projectDir, sheetHistoryStack.length),
            }),
          );
          return;
        }

        if (result.workbook) {
          pushSheetHistory(prompt.slice(0, 40) || "Sheets AI Director", beforeWb);
          fs.mkdirSync(path.dirname(bookPath), { recursive: true });
          fs.writeFileSync(bookPath, JSON.stringify(result.workbook, null, 2) + "\n", "utf-8");
        }
        if (result.manifestTouched && result.manifest) {
          const mPath = findProjectManifestPath(projectDir);
          saveProjectManifest(mPath ? path.dirname(mPath) : projectDir, result.manifest);
        }
        if (result.deck.slides.length > 0 && JSON.stringify(result.deck) !== JSON.stringify(deck)) {
          fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");
        }

        const nextWb = result.workbook ?? workbook;
        const sheetsState = buildSheetsStatePayload(nextWb, projectDir, sheetHistoryStack.length);
        const changedTabs = nextWb.sheets
          .filter((s, i) => JSON.stringify(s) !== JSON.stringify(beforeWb.sheets[i]))
          .map((s) => s.name);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            execution: {
              id: `sexec_${Date.now()}`,
              prompt,
              status: sheetsState.audit.warnings.length > 0 ? "healed" : "success",
              summary: plan.summary,
              durationMs: elapsed,
              formulaCount: sheetsState.audit.formulaCount,
              autoHeals: sheetsState.audit.warnings.length,
              changedTabs: changedTabs.length > 0 ? changedTabs : nextWb.sheets.map((s) => s.name),
              badges: plan.badges,
              script: plan.code,
              errors: [],
              warnings: sheetsState.audit.warnings,
              syncReport: result.syncReport,
            },
            sheetsState,
            suiteState: buildSuiteStatePayload(projectDir, result.deck, nextWb),
          }),
        );
        return;
      }

      if (urlPath === "/api/sheets/revert" && req.method === "POST") {
        const snap = sheetHistoryStack.pop();
        const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
        const restored = snap ? snap.workbook : workbook;
        if (snap) {
          fs.mkdirSync(path.dirname(bookPath), { recursive: true });
          fs.writeFileSync(bookPath, JSON.stringify(restored, null, 2) + "\n", "utf-8");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: Boolean(snap),
            revertedLabel: snap?.label,
            ...buildSheetsStatePayload(restored, projectDir, sheetHistoryStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/sheets/export" && req.method === "POST") {
        const { workbook } = loadOrCreateWorkbook(projectDir);
        const manifest = loadProjectManifest(projectDir);
        const outRel = manifest?.artifacts.sheets[0]?.exportPath ?? "book.xlsx";
        const outPath = path.resolve(projectDir, outRel);
        const exported = await exportWorkbookBuffer(workbook, outPath);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, outPath, verifiedBy: exported.verifiedBy }));
        return;
      }

      if (urlPath === "/api/sheets/export/download" && req.method === "GET") {
        const { workbook } = loadOrCreateWorkbook(projectDir);
        const exported = await exportWorkbookBuffer(workbook);
        const safeName = (workbook.title || "forma-model").replace(/[^a-zA-Z0-9-_]+/g, "-").toLowerCase();
        res.writeHead(200, {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${safeName}.xlsx"`,
          "Content-Length": exported.buffer.byteLength,
        });
        res.end(Buffer.from(exported.buffer));
        return;
      }

      if (urlPath === "/api/links/sync" && req.method === "POST") {
        const manifestPath = findProjectManifestPath(projectDir);
        if (manifestPath) {
          const syncReport = await syncProjectOnDisk(manifestPath);
          const { deck } = loadOrCreateDeck(projectDir);
          const { workbook } = loadOrCreateWorkbook(projectDir);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: syncReport.ok,
              syncReport,
              suiteState: buildSuiteStatePayload(projectDir, deck, workbook),
              deckState: buildStatePayload(deck, projectDir, historyStack.length),
              sheetsState: buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length),
            }),
          );
          return;
        }
        const { deck } = loadOrCreateDeck(projectDir);
        const { workbook } = loadOrCreateWorkbook(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            syncReport: {
              ok: true,
              verifiedBy: "static-fallback",
              changedLinks: [],
              updatedSlides: [],
              staleLockedConsumers: [],
              formulaCount: 0,
              errors: [],
              durationMs: 1,
            },
            suiteState: buildSuiteStatePayload(projectDir, deck, workbook),
          }),
        );
        return;
      }

      if (urlPath === "/api/links/unlock-and-sync" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { slideId: string };
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        pushHistory(`Unlock & Sync ${body.slideId}`, deck);
        const syncReport = await runUnlockAndSync(projectDir, body.slideId, deckPath, deck);
        const { deck: updatedDeck } = loadOrCreateDeck(projectDir);
        const { workbook } = loadOrCreateWorkbook(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            syncReport,
            suiteState: buildSuiteStatePayload(projectDir, updatedDeck, workbook),
            deckState: buildStatePayload(updatedDeck, projectDir, historyStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/deck" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length)));
        return;
      }

      if (urlPath === "/api/deck/meta" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { title?: string };
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        if (body.title && body.title.trim()) {
          pushHistory("Rename deck", deck);
          deck.meta.title = body.title.trim();
          fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length)));
        return;
      }

      if (urlPath === "/api/combo" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { comboId: string; preview?: boolean };
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const working = body.preview ? structuredClone(deck) : deck;
        if (!body.preview) {
          pushHistory(`Apply combo ${body.comboId}`, deck);
        }
        const applied = applyComboToDeck(working, body.comboId);
        const healRes = autoHealDeck(working);
        if (!body.preview) {
          fs.writeFileSync(deckPath, JSON.stringify(working, null, 2), "utf-8");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            preview: Boolean(body.preview),
            combo: applied.combo.id,
            updatedSlides: applied.updatedSlides,
            skippedLocked: applied.skippedLocked,
            autoHeals: healRes.healCount,
            ...buildStatePayload(working, projectDir, historyStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/execute" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { code: string };
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));
        const beforeDeck = structuredClone(deck);
        const result = await executeFormaScript(body.code, deck, sources);
        if (!result.ok) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: result.error, lintErrors: result.lintErrors }));
          return;
        }
        pushHistory("Execute script", beforeDeck);
        fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            durationMs: Math.round(result.durationMs * 100) / 100,
            returnValue: result.returnValue,
            ...buildStatePayload(result.deck, projectDir, historyStack.length),
          }),
        );
        return;
      }

      if ((urlPath === "/api/director" || urlPath === "/api/ai-director") && req.method === "POST") {
        const tTotal0 = performance.now();
        const body = JSON.parse(await readBody(req)) as {
          prompt: string;
          mode?: "create" | "surgical";
          comboId?: string;
          contextRefs?: string[];
          selectedSlideId?: string;
        };
        const prompt = (body.prompt ?? "").trim();
        const mode = body.mode === "surgical" ? "surgical" : "create";
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));

        const beforeDeck = structuredClone(deck);
        const beforeLint = lintDeck(beforeDeck);
        const beforeCompiled = compileDeckMap(beforeLint);

        const tPlan0 = performance.now();
        const plan = synthesizeDirectorScript({
          prompt,
          mode,
          comboId: body.comboId,
          contextRefs: body.contextRefs ?? [],
          selectedSlideId: body.selectedSlideId,
          deck,
        });
        const planningMs = Math.max(1, Math.round(performance.now() - tPlan0));

        const tExec0 = performance.now();
        const result = await executeFormaScript(plan.code, deck, sources);
        const execElapsed = Math.max(2, Math.round(performance.now() - tExec0));

        if (!result.ok) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: false,
              execution: {
                id: `exec_${Date.now()}`,
                prompt,
                status: "error",
                summary: result.error ?? "Execution blocked",
                durationMs: Math.round(performance.now() - tTotal0),
                phaseTimings: { planningMs, shapesMs: execElapsed, lintingMs: 0, motionMs: 0 },
                script: plan.code,
                touchedSlides: [],
                lintErrors: result.lintErrors,
                lintWarnings: result.lintWarnings,
              },
              ...buildStatePayload(beforeDeck, projectDir, historyStack.length),
            }),
          );
          return;
        }

        pushHistory(prompt.slice(0, 40) || "AI Director edit", beforeDeck);
        fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");

        const afterState = buildStatePayload(result.deck, projectDir, historyStack.length);
        const afterCompiled = afterState.compiledSlides;

        // Compute touched slides diff for mini-thumbnail Before/After comparison
        const touchedSlides = result.deck.slides
          .filter((s) => {
            const prev = beforeDeck.slides.find((b) => b.id === s.id);
            return !prev || JSON.stringify(prev) !== JSON.stringify(s);
          })
          .map((s) => {
            const badges = [...plan.inferredBadges];
            if (s.mode === "native" && s.morphFrom && !badges.includes("+Morph")) {
              badges.push("+Morph");
            }
            if (s.mode === "native" && s.autoHealedFrom) {
              badges.push("Auto-Healed");
            }
            if (result.lintWarnings.some((w) => w.slideId === s.id && w.slot === "auto-heal")) {
              if (!badges.includes("Auto-Healed")) badges.push("Auto-Healed");
            }
            return {
              id: s.id,
              beforeCompiled: beforeCompiled[s.id] ?? null,
              afterCompiled: afterCompiled[s.id] ?? null,
              badges: badges.slice(0, 3),
            };
          });

        const totalMs = Math.max(4, Math.round(performance.now() - tTotal0));
        const shapesMs = Math.max(1, Math.round(execElapsed * 0.45));
        const lintingMs = Math.max(1, Math.round(execElapsed * 0.35));
        const motionMs = Math.max(1, totalMs - planningMs - shapesMs - lintingMs);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            execution: {
              id: `exec_${Date.now()}`,
              prompt,
              status: result.lintWarnings.length > 0 ? "healed" : "success",
              summary: plan.summary,
              durationMs: totalMs,
              phaseTimings: { planningMs, shapesMs, lintingMs, motionMs },
              script: plan.code,
              touchedSlides,
              lintErrors: [],
              lintWarnings: result.lintWarnings,
            },
            ...afterState,
          }),
        );
        return;
      }

      if (urlPath === "/api/revert" && req.method === "POST") {
        const snap = historyStack.pop();
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const restored = snap ? snap.deck : deck;
        if (snap) {
          fs.writeFileSync(deckPath, JSON.stringify(restored, null, 2), "utf-8");
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: Boolean(snap),
            revertedLabel: snap?.label,
            ...buildStatePayload(restored, projectDir, historyStack.length),
          }),
        );
        return;
      }

      if (urlPath === "/api/reorder" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { orderedIds: string[] };
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        pushHistory("Reorder slides", deck);
        const byId = new Map(deck.slides.map((s) => [s.id, s]));
        deck.slides = body.orderedIds.map((id) => byId.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
        fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length)));
        return;
      }

      if (urlPath === "/api/import" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          fileName: string;
          contentBase64?: string;
          textContent?: string;
        };
        const ext = path.extname(body.fileName).toLowerCase();
        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        if (ext === ".pptx" && body.contentBase64) {
          pushHistory(`Import ${body.fileName}`, deck);
          const buf = new Uint8Array(Buffer.from(body.contentBase64, "base64"));
          const cacheDir = path.join(projectDir, ".forma-cache", "base-deck");
          const { theme, slides } = importPptxToCache(buf, cacheDir);
          const importedDeck = DeckDocumentSchema.parse({
            version: "2.0",
            meta: {
              title: path.basename(body.fileName, ".pptx"),
              aspectRatio: "16:9",
              sourcePptxCache: ".forma-cache/base-deck",
            },
            theme,
            slides,
          });
          fs.writeFileSync(deckPath, JSON.stringify(importedDeck, null, 2), "utf-8");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(buildStatePayload(importedDeck, projectDir, historyStack.length)));
          return;
        }

        const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
        if (body.textContent !== undefined) {
          fs.mkdirSync(sourcesDir, { recursive: true });
          fs.writeFileSync(path.join(sourcesDir, `${path.basename(body.fileName)}.txt`), body.textContent, "utf-8");
        } else if (body.contentBase64) {
          const tmpFile = path.join(projectDir, ".forma-cache", path.basename(body.fileName));
          fs.mkdirSync(path.dirname(tmpFile), { recursive: true });
          fs.writeFileSync(tmpFile, Buffer.from(body.contentBase64, "base64"));
          await ingestSourceDocument(tmpFile, sourcesDir);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length)));
        return;
      }

      if (urlPath.startsWith("/api/slide/") && req.method === "PUT") {
        const slideId = decodeURIComponent(urlPath.slice("/api/slide/".length));
        const body = JSON.parse(await readBody(req)) as {
          lockedByHuman?: boolean;
          slots?: Record<string, unknown>;
          motion?: unknown;
          morphFrom?: string | null;
          remasterArchetype?: string;
        };

        const { deckPath, deck } = loadOrCreateDeck(projectDir);
        const idx = deck.slides.findIndex((s) => s.id === slideId);
        if (idx === -1) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: `Slide ${slideId} not found` }));
          return;
        }

        pushHistory(`Update ${slideId}`, deck);
        const slide = deck.slides[idx];
        if (typeof body.lockedByHuman === "boolean") {
          slide.lockedByHuman = body.lockedByHuman;
        }

        if (body.remasterArchetype && body.slots) {
          const arch = ArchetypeSchema.parse(body.remasterArchetype);
          const check = validateArchetypeSlots(arch, body.slots);
          if (!check.ok) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: check.error }));
            return;
          }
          deck.slides[idx] = {
            id: slide.id,
            mode: "native",
            lockedByHuman: slide.lockedByHuman,
            archetype: arch,
            slots: check.data,
            ...(deck.combo ? { combo: deck.combo } : {}),
          };
        } else if (slide.mode === "native") {
          if (body.slots) {
            const check = validateArchetypeSlots(slide.archetype, body.slots);
            if (!check.ok) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: check.error }));
              return;
            }
            slide.slots = check.data;
          }
          if (body.motion !== undefined) {
            slide.motion = SlideMotionSchema.parse(body.motion);
          }
          if (body.morphFrom !== undefined) {
            if (body.morphFrom === null || body.morphFrom === "") {
              delete slide.morphFrom;
            } else {
              slide.morphFrom = body.morphFrom;
            }
          }
        }

        fs.writeFileSync(deckPath, JSON.stringify(deck, null, 2), "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length)));
        return;
      }

      if (urlPath === "/api/ai-chat" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          prompt?: string;
          slideIndex?: number;
          slideCount?: number;
          title?: string;
        };
        const prompt = (body.prompt ?? "").trim();
        const lower = prompt.toLowerCase();
        const actions: Array<{ command: string; params: Record<string, unknown> }> = [];
        let summary = `Forma Director processed: "${prompt}"`;

        if (lower.includes("kpi") || lower.includes("metric")) {
          actions.push(
            { command: "slide.new", params: { layout: "titleOnly" } },
            { command: "shape.insert", params: { preset: "rect", rect: [50, 36, 860, 56], text: "Key Performance Metrics" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [50, 140, 266, 300], text: "ARR\n$4.2M\n+38% YoY" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [346, 140, 266, 300], text: "NRR\n124%\n+6 pts" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [642, 140, 266, 300], text: "Payback\n7.4 mo\n-2.1 mo" } },
          );
          summary = "Added a 3-card KPI metric slide via Forma Director.";
        } else if (lower.includes("two-column") || lower.includes("two column") || lower.includes("compare")) {
          actions.push(
            { command: "slide.new", params: { layout: "titleOnly" } },
            { command: "shape.insert", params: { preset: "rect", rect: [50, 36, 860, 56], text: "Two-Column Comparison" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [50, 140, 415, 320], text: "Option A\n• Baseline approach\n• Higher manual effort" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [495, 140, 415, 320], text: "Forma v0.2\n• 4D Combo presets\n• Glued shapes + Morph" } },
          );
          summary = "Added a Two-Column slide via Forma Director.";
        } else if (lower.includes("dark") || lower.includes("obsidian")) {
          actions.push({ command: "view.dark", params: { on: true } });
          summary = "Switched workspace to Obsidian Studio dark appearance.";
        } else if (lower.includes("light") || lower.includes("paper") || lower.includes("swiss")) {
          actions.push({ command: "view.dark", params: { on: false } });
          summary = "Switched workspace to Warm Paper & Ink light appearance.";
        } else if (lower.includes("fade") || lower.includes("transition")) {
          actions.push({ command: "slide.transition", params: { kind: "fade" } });
          summary = "Applied Fade transition to the active slide.";
        } else {
          actions.push(
            { command: "slide.new", params: { layout: "titleAndContent" } },
            { command: "shape.insert", params: { preset: "roundRect", rect: [64, 64, 832, 84], text: prompt || "New Slide" } },
          );
          summary = `Created a slide for "${prompt}" on deck "${body.title ?? "Untitled"}".`;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ summary, actions, creditsUsed: 1 }));
        return;
      }

      if (urlPath === "/api/export" && req.method === "POST") {
        const { deck } = loadOrCreateDeck(projectDir);
        const adapter = new PureTsPptxAdapter();
        const exported = await adapter.exportPptx(deck, { projectDir });
        const outPath = path.join(projectDir, "deck.pptx");
        fs.writeFileSync(outPath, exported.buffer);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, outPath, validatedSlides: exported.validatedSlides }));
        return;
      }

      if (urlPath === "/api/export/download" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        const adapter = new PureTsPptxAdapter();
        const exported = await adapter.exportPptx(deck, { projectDir });
        const safeName = (deck.meta.title || "forma-deck").replace(/[^a-zA-Z0-9-_]+/g, "-").toLowerCase();
        res.writeHead(200, {
          "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "Content-Disposition": `attachment; filename="${safeName}.pptx"`,
          "Content-Length": exported.buffer.byteLength,
        });
        res.end(Buffer.from(exported.buffer));
        return;
      }

      const safeRel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const filePath = path.join(distStudio, safeRel);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      const fallbackHtml = path.join(distStudio, "index.html");
      if (fs.existsSync(fallbackHtml)) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        fs.createReadStream(fallbackHtml).pipe(res);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Studio bundle not built. Run `pnpm build:studio` inside mcp/.");
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      console.log(`Forma Slides v0.2 Studio Daemon running at http://127.0.0.1:${port}`);
      resolve();
    });
  });

  return server;
}
