import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { loadSavedCombos } from "../core/slides/brand.js";
import {
  applyComboToDeck,
  getComboPreset,
  listAllCombos,
  type ComboPreset,
} from "../core/slides/combos/index.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { resolveFontsDir } from "../core/shared/fonts.js";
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
import { applyLinksToDeck, registryFromManifest } from "../core/shared/links.js";
import { syncProjectOnDisk } from "../core/shared/sync.js";
import { createSheetsHostSdk } from "../core/sheets/sdk.js";
import { normalizeComboId } from "../core/sheets/normalizer.js";
import { applyWorkbookMutation, type WorkbookMutationOp } from "../core/sheets/mutate.js";
import type { WorkbookSpec } from "../core/sheets/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";
import { classifySandboxError, generateDirectorScriptWithByok } from "./llm.js";
import type { AiProviderId, DirectorResponse, PatchSlideRequest, SlidePatchOp } from "./protocol.js";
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
  ".ttf": "font/ttf",
};

function computeRevision(payload: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Payload Too Large (limit ${maxBytes} bytes)`);
    this.name = "PayloadTooLargeError";
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf-8");
  const bufB = Buffer.from(b, "utf-8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function writeFileAtomicSync(targetPath: string, data: string | Uint8Array): void {
  const resolved = path.resolve(targetPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmpPath = path.join(
    path.dirname(resolved),
    `.${path.basename(resolved)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`,
  );
  fs.writeFileSync(tmpPath, data);
  try {
    fs.renameSync(tmpPath, resolved);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function setNestedSlotValue(target: Record<string, unknown>, slotPath: string, value: string): boolean {
  const clean = slotPath.replace(/^slots\./, "").trim();
  if (!clean) return false;
  const parts: Array<string | number> = [];
  for (const seg of clean.split(".")) {
    if (!seg) return false;
    const arrMatch = /^([a-zA-Z0-9_]+)\[(\d+)\]$/.exec(seg);
    if (arrMatch) {
      if (FORBIDDEN_KEYS.has(arrMatch[1])) return false;
      parts.push(arrMatch[1], Number.parseInt(arrMatch[2], 10));
    } else {
      if (FORBIDDEN_KEYS.has(seg)) return false;
      parts.push(seg);
    }
  }
  if (parts.length === 0) return false;
  let cur: unknown = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (typeof key === "string" && FORBIDDEN_KEYS.has(key)) return false;
    if (cur && typeof cur === "object") {
      if (Array.isArray(cur)) {
        if (typeof key !== "number" || !Number.isInteger(key) || key < 0 || key >= cur.length) {
          return false;
        }
        cur = cur[key];
      } else {
        const keyStr = String(key);
        if (!Object.prototype.hasOwnProperty.call(cur, keyStr)) return false;
        cur = (cur as Record<string, unknown>)[keyStr];
      }
    } else {
      return false;
    }
  }
  const leaf = parts[parts.length - 1];
  if (typeof leaf === "string" && FORBIDDEN_KEYS.has(leaf)) return false;
  if (cur && typeof cur === "object") {
    if (Array.isArray(cur)) {
      if (typeof leaf !== "number" || !Number.isInteger(leaf) || leaf < 0 || leaf >= cur.length) {
        return false;
      }
      cur[leaf] = value;
      return true;
    }
    const leafStr = String(leaf);
    if (!Object.prototype.hasOwnProperty.call(cur, leafStr) && leafStr in Object.prototype) {
      return false;
    }
    (cur as Record<string, unknown>)[leafStr] = value;
    return true;
  }
  return false;
}

interface HistorySnapshot {
  id: string;
  label: string;
  timestamp: string;
  deck: DeckDocument;
}

function readBody(req: http.IncomingMessage, maxBytes = 10 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const lenHdr = req.headers["content-length"];
    if (lenHdr && Number(lenHdr) > maxBytes) {
      req.pause();
      reject(new PayloadTooLargeError(maxBytes));
      return;
    }
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    req.on("data", (c: Buffer) => {
      if (settled) return;
      totalBytes += c.byteLength;
      if (totalBytes > maxBytes) {
        settled = true;
        chunks.length = 0;
        req.pause();
        reject(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf-8"));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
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
    path.resolve(here, "../../spec/forma-tokens.json"),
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
    path.resolve(here, "../../spec/forma-suite-tokens.json"),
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
  redoCount = 0,
) {
  const manifest = loadProjectManifest(projectDir);
  const registry = manifest ? registryFromManifest(manifest) : null;
  const applied = registry && Object.keys(registry).length > 0 ? applyLinksToDeck(deck, registry) : null;
  const lint = lintDeck(applied ? applied.deck : deck);
  const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
  const sources = Object.keys(loadCachedSourcesSync(sourcesDir));
  const revision = computeRevision(deck);
  return {
    deck,
    revision,
    undoDepth: historyCount,
    redoDepth: redoCount,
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
  const resolvedFontsDir = resolveFontsDir();
  const fontsDir = fs.existsSync(resolvedFontsDir) && fs.statSync(resolvedFontsDir).isDirectory()
    ? resolvedFontsDir
    : null;
  const sessionToken = crypto.randomBytes(24).toString("hex");
  const historyStack: HistorySnapshot[] = [];
  const redoStack: HistorySnapshot[] = [];
  const sheetHistoryStack: SheetHistorySnapshot[] = [];
  let mutationChain: Promise<void> = Promise.resolve();

  const withMutationLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    let release!: () => void;
    const prev = mutationChain;
    mutationChain = new Promise<void>((r) => {
      release = r;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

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
    redoStack.length = 0;
    historyStack.push({
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      timestamp: new Date().toISOString(),
      deck: structuredClone(deckSnapshot),
    });
    if (historyStack.length > 30) historyStack.shift();
  };

  const demoSandbox = process.env.FORMA_DEMO_SANDBOX === "1";
  const isCloudHosted = Boolean(process.env.RENDER || process.env.PORT || demoSandbox || process.env.FORMA_PUBLIC_ORIGIN);
  const seedProjectDir = path.resolve(projectDir);
  if (demoSandbox) {
    const tmpDemoDir = path.join(os.tmpdir(), "forma-demo-sandbox", crypto.randomBytes(4).toString("hex"));
    fs.mkdirSync(tmpDemoDir, { recursive: true });
    fs.cpSync(seedProjectDir, tmpDemoDir, { recursive: true });
    projectDir = tmpDemoDir;
  }

  const allowedHosts = new Set(
    [
      process.env.RENDER_EXTERNAL_HOSTNAME ?? "",
      ...(process.env.FORMA_ALLOWED_HOSTS ?? "").split(","),
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const allowedOrigins = new Set(
    [
      process.env.FORMA_PUBLIC_ORIGIN ?? "",
      ...(process.env.FORMA_ALLOWED_ORIGINS ?? "").split(","),
    ]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const isTrustedHost = (hostHeader: string): boolean => {
    if (!hostHeader) return true;
    const hostname = hostHeader.split(":")[0].toLowerCase();
    if (hostname === "127.0.0.1" || hostname === "localhost") return true;
    if (!isCloudHosted) return false;
    if (allowedHosts.has(hostname)) return true;
    return /\.(onrender\.com|vercel\.app|fly\.dev|railway\.app|run\.app)$/i.test(hostname);
  };

  const isTrustedOrigin = (originHeader: string): boolean => {
    if (!originHeader) return true;
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(originHeader)) return true;
    if (!isCloudHosted) return false;
    if (allowedOrigins.has(originHeader.toLowerCase())) return true;
    return /^https:\/\/[a-z0-9.-]+\.(vercel\.app|onrender\.com|fly\.dev|railway\.app|run\.app)(:\d+)?$/i.test(
      originHeader,
    );
  };

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];

    try {
      // Healthcheck for Render / CronJob.org keep-warm pings
      if (urlPath === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(req.method === "HEAD" ? undefined : JSON.stringify({ ok: true, service: "forma-studio", demoSandbox }));
        return;
      }

      const origin = String(req.headers.origin ?? "");
      if (isCloudHosted && origin && isTrustedOrigin(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Forma-Session, X-Forma-Api-Key");
        res.setHeader("Vary", "Origin");
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      // Host / Origin / Session CSRF guard on mutating calls
      const host = String(req.headers.host ?? "");
      if (host && !isTrustedHost(host)) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "INVALID_SESSION_TOKEN", message: "Untrusted Host header", recoverable: false } }));
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
        if (origin && !isTrustedOrigin(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { code: "INVALID_SESSION_TOKEN", message: "Cross-origin request blocked", recoverable: false } }));
          return;
        }
        if (urlPath.startsWith("/api/")) {
          const hdrToken = String(req.headers["x-forma-session"] ?? "");
          if (!safeEqualStrings(hdrToken, sessionToken)) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: { code: "INVALID_SESSION_TOKEN", message: "Missing or invalid X-Forma-Session token", recoverable: true } }));
            return;
          }
        }
      }

      // Session token bootstrap for static Vercel frontend proxy
      if (urlPath === "/api/session" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ sessionToken, demoSandbox }));
        return;
      }

      if (urlPath === "/api/reset-demo" && req.method === "POST" && demoSandbox) {
        const payload = await withMutationLock(async () => {
          fs.rmSync(projectDir, { recursive: true, force: true });
          fs.mkdirSync(projectDir, { recursive: true });
          fs.cpSync(seedProjectDir, projectDir, { recursive: true });
          historyStack.length = 0;
          redoStack.length = 0;
          const { deck } = loadOrCreateDeck(projectDir);
          return buildStatePayload(deck, projectDir, 0, 0);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      // Offline bundled TTF fonts (`/assets/fonts/*.ttf`)
      if (urlPath.startsWith("/assets/fonts/") && req.method === "GET") {
        const fontName = path.basename(urlPath);
        if (fontsDir && /^[A-Za-z0-9_.-]+\.(ttf|woff2)$/i.test(fontName)) {
          const fp = path.join(fontsDir, fontName);
          if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
            const ext = path.extname(fp);
            res.writeHead(200, {
              "Content-Type": MIME_TYPES[ext] ?? "font/ttf",
              "Cache-Control": "public, max-age=31536000, immutable",
            });
            fs.createReadStream(fp).pipe(res);
            return;
          }
        }
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Font not found");
        return;
      }

      // Local Ollama model auto-discovery
      if (urlPath === "/api/llm/ollama-models" && req.method === "GET") {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2000);
        try {
          const r = await fetch("http://127.0.0.1:11434/api/tags", { signal: ctrl.signal });
          const j = (await r.json()) as { models?: Array<{ name: string }> };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, models: (j.models ?? []).map((m) => m.name) }));
        } catch {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, models: [] }));
        } finally {
          clearTimeout(t);
        }
        return;
      }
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

      // Transactional Sheets mutation endpoint (cell edit, row/col insert/delete, tab CRUD)
      if (urlPath === "/api/sheets/mutate" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          expectedRevision?: string;
          op: WorkbookMutationOp;
          force?: boolean;
        };
        const out = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const beforeState = buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length);
          const grid = beforeState.grids.find((g) => g.name === ("tabId" in body.op ? body.op.tabId : ""));
          const compiled = await import("../core/sheets/compiler.js").then((m) => m.compileWorkbook(workbook));
          const sheetLayout = "tabId" in body.op ? compiled.layouts[body.op.tabId] : undefined;
          const resMut = applyWorkbookMutation(workbook, body.op, { sheetLayout, force: body.force });
          if (!resMut.ok) {
            return { status: 400, payload: { ok: false, error: { code: resMut.errorCode, message: resMut.message, recoverable: true, impactedLinks: resMut.impactedRefs } } };
          }
          pushSheetHistory(`Sheets ${body.op.kind}`, workbook);
          writeFileAtomicSync(bookPath, JSON.stringify(resMut.workbook, null, 2) + "\n");
          let syncReport: unknown;
          const manifest = loadProjectManifest(projectDir);
          if (manifest) {
            const mPath = findProjectManifestPath(projectDir);
            syncReport = await syncProjectOnDisk(mPath ? path.dirname(mPath) : projectDir).catch(() => undefined);
          }
          const nextSheets = buildSheetsStatePayload(resMut.workbook, projectDir, sheetHistoryStack.length);
          const { deck } = loadOrCreateDeck(projectDir);
          return {
            status: 200,
            payload: {
              ok: true,
              impactedRefs: resMut.impactedRefs,
              syncReport,
              sheetsState: nextSheets,
              deckState: buildStatePayload(deck, projectDir, historyStack.length, redoStack.length),
              suiteState: buildSuiteStatePayload(projectDir, deck, resMut.workbook),
              gridCount: grid ? 1 : 0,
            },
          };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      // Lossless .xlsx import normalization
      if (urlPath === "/api/sheets/import" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { fileName?: string; base64: string };
        const buf = Buffer.from(body.base64, "base64");
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
        const warnings: string[] = [];
        const sheets: WorkbookSpec["sheets"] = [];
        for (const ws of wb.worksheets) {
          const rowsArr: Array<Record<string, string | number | boolean | null>> = [];
          const colCount = Math.max(2, Math.min(12, ws.columnCount || 3));
          const headers: string[] = [];
          const hdrRow = ws.getRow(1);
          for (let c = 1; c <= colCount; c += 1) {
            const raw = hdrRow.getCell(c).text?.trim() || `Col ${c}`;
            headers.push(raw);
          }
          for (let r = 2; r <= Math.min(200, ws.rowCount); r += 1) {
            const rowObj: Record<string, string | number | boolean | null> = {};
            const row = ws.getRow(r);
            let nonEmpty = false;
            for (let c = 1; c <= colCount; c += 1) {
              const cell = row.getCell(c);
              let v: unknown = cell.value;
              if (v && typeof v === "object") {
                if ("richText" in v && Array.isArray((v as { richText: Array<{ text: string }> }).richText)) {
                  v = (v as { richText: Array<{ text: string }> }).richText.map((rt) => rt.text).join("");
                } else if ("formula" in v) {
                  v = `=${(v as { formula: string }).formula}`;
                } else if ("sharedFormula" in v) {
                  v = (v as { result?: unknown }).result ?? "";
                  warnings.push(`${ws.name}!R${r}C${c}: shared formula preserved as cached value.`);
                } else if ("hyperlink" in v) {
                  v = (v as { text?: string; hyperlink: string }).text ?? (v as { hyperlink: string }).hyperlink;
                } else if (v instanceof Date) {
                  v = v.toISOString().slice(0, 10);
                } else {
                  v = cell.text ?? "";
                }
              }
              if (v !== null && v !== undefined && v !== "") nonEmpty = true;
              rowObj[`col_${c}`] = (v as string | number | boolean | null) ?? null;
            }
            if (nonEmpty) rowsArr.push(rowObj);
          }
          if (rowsArr.length === 0) rowsArr.push({ col_1: "Item", col_2: 0 });
          sheets.push({
            name: ws.name.slice(0, 31),
            mode: "native",
            lockedRanges: [],
            blocks: [
              {
                kind: "table",
                name: `${ws.name.replace(/[^A-Za-z0-9_]/g, "_")}_Data`,
                columns: headers.map((h, idx) => ({
                  key: `col_${idx + 1}`,
                  label: h,
                  type: idx === 0 ? "text" : "decimal",
                  ...(idx === 0 ? { isRowKey: true } : {}),
                })),
                rows: rowsArr,
              },
            ],
          });
        }
        const payload = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          pushSheetHistory("Import .xlsx", workbook);
          const imported: WorkbookSpec = {
            title: (body.fileName ?? "Imported Workbook").replace(/\.xlsx$/i, ""),
            combo: workbook.combo,
            sheets: sheets.length > 0 ? sheets : workbook.sheets,
          };
          writeFileAtomicSync(bookPath, JSON.stringify(imported, null, 2) + "\n");
          return { ok: true, warnings, sheetsState: buildSheetsStatePayload(imported, projectDir, sheetHistoryStack.length) };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/suite" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        const { workbook } = loadOrCreateWorkbook(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ...buildSuiteStatePayload(projectDir, deck, workbook),
            deckState: buildStatePayload(deck, projectDir, historyStack.length, redoStack.length),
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
        const payload = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const working = body.preview ? structuredClone(workbook) : workbook;
          const nextCombo = normalizeComboId(body.comboId);
          if (!body.preview) {
            pushSheetHistory(`Apply sheet combo ${nextCombo}`, workbook);
            working.combo = nextCombo;
            writeFileAtomicSync(bookPath, JSON.stringify(working, null, 2) + "\n");
          } else {
            working.combo = nextCombo;
          }
          return {
            preview: Boolean(body.preview),
            ...buildSheetsStatePayload(working, projectDir, sheetHistoryStack.length),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/sheets/cell" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          sheet: string;
          cell: string;
          value: string | number;
        };
        const out = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const before = structuredClone(workbook);
          const sdk = createSheetsHostSdk(workbook);
          try {
            sdk.patchCells(body.sheet, { [body.cell]: body.value });
          } catch (err) {
            return { status: 400, payload: { error: err instanceof Error ? err.message : String(err) } };
          }
          pushSheetHistory(`Edit ${body.sheet}!${body.cell}`, before);
          writeFileAtomicSync(bookPath, JSON.stringify(workbook, null, 2) + "\n");
          return { status: 200, payload: buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length) };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      if (urlPath === "/api/sheets/lock" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          sheet: string;
          range?: string;
          locked?: boolean;
        };
        const payload = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const before = structuredClone(workbook);
          const sdk = createSheetsHostSdk(workbook);
          sdk.lockRange(body.sheet, body.range ?? "*", body.locked ?? true);
          pushSheetHistory(`${body.locked === false ? "Unlock" : "Lock"} ${body.sheet}`, before);
          writeFileAtomicSync(bookPath, JSON.stringify(workbook, null, 2) + "\n");
          return buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/sheets/director" && req.method === "POST") {
        const t0 = performance.now();
        const body = JSON.parse(await readBody(req)) as {
          prompt: string;
          comboId?: string;
          selectedSheet?: string;
          provider?: AiProviderId;
          model?: string;
          baseUrl?: string;
        };
        const apiKey = typeof req.headers["x-forma-api-key"] === "string" ? req.headers["x-forma-api-key"] : undefined;
        const provider: AiProviderId = body.provider ?? "local-deterministic";
        const prompt = (body.prompt ?? "").trim();
        const abortCtrl = new AbortController();
        req.on("close", () => abortCtrl.abort());

        const payload = await withMutationLock(async () => {
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const manifest = loadProjectManifest(projectDir);
          const links = registryFromManifest(manifest);
          const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));

          const beforeWb = structuredClone(workbook);
          let code = "";
          let summary = "";
          let badges: string[] = [];

          if (provider !== "local-deterministic") {
            const ctx = `Workbook "${workbook.title}", combo: ${workbook.combo}, tabs: ${workbook.sheets.map((s) => s.name).join(", ")}, activeSheet: ${body.selectedSheet ?? workbook.sheets[0]?.name ?? ""}`;
            const firstLlm = await generateDirectorScriptWithByok({
              provider,
              apiKey,
              model: body.model,
              baseUrl: body.baseUrl,
              prompt,
              contextSummary: ctx,
              signal: abortCtrl.signal,
            });
            if (!firstLlm.ok || !firstLlm.script) {
              return {
                ok: false,
                providerUsed: provider,
                error: { code: firstLlm.errorCode ?? "LLM_AUTH_ERROR", message: firstLlm.errorMessage ?? "LLM request failed", recoverable: true },
                execution: { id: `sexec_${Date.now()}`, prompt, status: "error", summary: firstLlm.errorMessage ?? "BYOK LLM failed", durationMs: Math.round(performance.now() - t0), formulaCount: 0, autoHeals: 0, changedTabs: [], badges: ["Error"], script: "", errors: [], warnings: [] },
                sheetsState: buildSheetsStatePayload(beforeWb, projectDir, sheetHistoryStack.length),
              };
            }
            code = firstLlm.script;
            summary = `Generated via ${provider}${body.model ? ` (${body.model})` : ""}`;
            badges = ["BYOK"];
          } else {
            const plan = synthesizeSheetsDirectorScript({
              prompt,
              comboId: body.comboId,
              selectedSheet: body.selectedSheet,
              workbook,
            });
            code = plan.code;
            summary = plan.summary;
            badges = plan.badges;
          }

          let result = await executeFormaScript(code, structuredClone(deck), sources, {
            links,
            manifest,
            workbook: structuredClone(workbook),
          });
          if (!result.ok && provider !== "local-deterministic") {
            const errMsg = result.error ?? (result.sheetLint?.errors.map((e) => e.message).join("; ") || "Execution failed");
            const errKind = classifySandboxError(errMsg);
            const retry = await generateDirectorScriptWithByok(
              { provider, apiKey, model: body.model, baseUrl: body.baseUrl, prompt, contextSummary: `Workbook tabs: ${workbook.sheets.map((s) => s.name).join(", ")}`, signal: abortCtrl.signal },
              { script: code, errorKind: errKind, errorMessage: errMsg },
            );
            if (retry.ok && retry.script) {
              code = retry.script;
              result = await executeFormaScript(code, structuredClone(deck), sources, { links, manifest, workbook: structuredClone(workbook) });
              if (result.ok) badges.push("Repaired 1/1");
            }
          }
          const elapsed = Math.max(2, Math.round(performance.now() - t0));

          if (!result.ok) {
            return {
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
                script: code,
                errors: result.sheetLint?.errors ?? [],
                warnings: result.sheetLint?.warnings ?? [],
              },
              sheetsState: buildSheetsStatePayload(beforeWb, projectDir, sheetHistoryStack.length),
            };
          }

          if (result.workbook) {
            pushSheetHistory(prompt.slice(0, 40) || "Sheets AI Director", beforeWb);
            writeFileAtomicSync(bookPath, JSON.stringify(result.workbook, null, 2) + "\n");
          }
          if (result.manifestTouched && result.manifest) {
            const mPath = findProjectManifestPath(projectDir);
            saveProjectManifest(mPath ? path.dirname(mPath) : projectDir, result.manifest);
          }
          if (result.deck.slides.length > 0 && JSON.stringify(result.deck) !== JSON.stringify(deck)) {
            writeFileAtomicSync(deckPath, JSON.stringify(result.deck, null, 2));
          }

          const nextWb = result.workbook ?? workbook;
          const sheetsState = buildSheetsStatePayload(nextWb, projectDir, sheetHistoryStack.length);
          const changedTabs = nextWb.sheets
            .filter((s, i) => JSON.stringify(s) !== JSON.stringify(beforeWb.sheets[i]))
            .map((s) => s.name);

          return {
            ok: true,
            execution: {
              id: `sexec_${Date.now()}`,
              prompt,
              status: sheetsState.audit.warnings.length > 0 ? "healed" : "success",
              summary,
              durationMs: elapsed,
              formulaCount: sheetsState.audit.formulaCount,
              autoHeals: sheetsState.audit.warnings.length,
              changedTabs: changedTabs.length > 0 ? changedTabs : nextWb.sheets.map((s) => s.name),
              badges,
              script: code,
              errors: [],
              warnings: sheetsState.audit.warnings,
              syncReport: result.syncReport,
            },
            sheetsState,
            suiteState: buildSuiteStatePayload(projectDir, result.deck, nextWb),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/sheets/revert" && req.method === "POST") {
        const payload = await withMutationLock(async () => {
          const snap = sheetHistoryStack.pop();
          const { bookPath, workbook } = loadOrCreateWorkbook(projectDir);
          const restored = snap ? snap.workbook : workbook;
          if (snap) {
            writeFileAtomicSync(bookPath, JSON.stringify(restored, null, 2) + "\n");
          }
          return {
            ok: Boolean(snap),
            revertedLabel: snap?.label,
            ...buildSheetsStatePayload(restored, projectDir, sheetHistoryStack.length),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/sheets/export" && req.method === "POST") {
        const payload = await withMutationLock(async () => {
          const { workbook } = loadOrCreateWorkbook(projectDir);
          const manifest = loadProjectManifest(projectDir);
          const outRel = manifest?.artifacts.sheets[0]?.exportPath ?? "book.xlsx";
          const outPath = path.resolve(projectDir, outRel);
          const exported = await exportWorkbookBuffer(workbook, outPath);
          return { ok: true, outPath, verifiedBy: exported.verifiedBy };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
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
        const payload = await withMutationLock(async () => {
          const manifestPath = findProjectManifestPath(projectDir);
          if (manifestPath) {
            const syncReport = await syncProjectOnDisk(manifestPath);
            const { deck } = loadOrCreateDeck(projectDir);
            const { workbook } = loadOrCreateWorkbook(projectDir);
            return {
              ok: syncReport.ok,
              syncReport,
              suiteState: buildSuiteStatePayload(projectDir, deck, workbook),
              deckState: buildStatePayload(deck, projectDir, historyStack.length, redoStack.length),
              sheetsState: buildSheetsStatePayload(workbook, projectDir, sheetHistoryStack.length),
            };
          }
          const { deck } = loadOrCreateDeck(projectDir);
          const { workbook } = loadOrCreateWorkbook(projectDir);
          return {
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
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/links/unlock-and-sync" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { slideId: string };
        const payload = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          pushHistory(`Unlock & Sync ${body.slideId}`, deck);
          const syncReport = await runUnlockAndSync(projectDir, body.slideId, deckPath, deck);
          const { deck: updatedDeck } = loadOrCreateDeck(projectDir);
          const { workbook } = loadOrCreateWorkbook(projectDir);
          return {
            ok: true,
            syncReport,
            suiteState: buildSuiteStatePayload(projectDir, updatedDeck, workbook),
            deckState: buildStatePayload(updatedDeck, projectDir, historyStack.length, redoStack.length),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/deck" && req.method === "GET") {
        const { deck } = loadOrCreateDeck(projectDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(buildStatePayload(deck, projectDir, historyStack.length, redoStack.length)));
        return;
      }

      if (urlPath === "/api/deck/meta" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { title?: string };
        const payload = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          if (body.title && body.title.trim()) {
            pushHistory("Rename deck", deck);
            deck.meta.title = body.title.trim();
            writeFileAtomicSync(deckPath, JSON.stringify(deck, null, 2));
          }
          return buildStatePayload(deck, projectDir, historyStack.length, redoStack.length);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/combo" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { comboId: string; preview?: boolean };
        const payload = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const working = body.preview ? structuredClone(deck) : deck;
          if (!body.preview) {
            pushHistory(`Apply combo ${body.comboId}`, deck);
          }
          const applied = applyComboToDeck(working, body.comboId);
          const healRes = autoHealDeck(working);
          if (!body.preview) {
            writeFileAtomicSync(deckPath, JSON.stringify(working, null, 2));
          }
          return {
            preview: Boolean(body.preview),
            combo: applied.combo.id,
            updatedSlides: applied.updatedSlides,
            skippedLocked: applied.skippedLocked,
            autoHeals: healRes.healCount,
            ...buildStatePayload(working, projectDir, historyStack.length, redoStack.length),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/execute" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { code: string };
        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));
          const beforeDeck = structuredClone(deck);
          const result = await executeFormaScript(body.code, deck, sources);
          if (!result.ok) {
            return { status: 400, payload: { ok: false, error: result.error, lintErrors: result.lintErrors } };
          }
          pushHistory("Execute script", beforeDeck);
          writeFileAtomicSync(deckPath, JSON.stringify(result.deck, null, 2));
          return {
            status: 200,
            payload: {
              ok: true,
              durationMs: Math.round(result.durationMs * 100) / 100,
              returnValue: result.returnValue,
              ...buildStatePayload(result.deck, projectDir, historyStack.length, redoStack.length),
            },
          };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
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
          provider?: AiProviderId;
          model?: string;
          baseUrl?: string;
          expectedRevision?: string;
        };
        const apiKey = typeof req.headers["x-forma-api-key"] === "string" ? req.headers["x-forma-api-key"] : undefined;
        const provider: AiProviderId = body.provider ?? "local-deterministic";
        const prompt = (body.prompt ?? "").trim();
        const mode = body.mode === "surgical" ? "surgical" : "create";
        const abortCtrl = new AbortController();
        req.on("close", () => abortCtrl.abort());

        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const curRev = computeRevision(deck);
          if (body.expectedRevision && body.expectedRevision !== curRev) {
            return {
              status: 409,
              payload: {
                ok: false,
                error: { code: "REVISION_CONFLICT", message: "Workspace changed; reload latest revision.", recoverable: true, latestRevision: curRev },
                ...buildStatePayload(deck, projectDir, historyStack.length, redoStack.length),
              },
            };
          }
          const sources = loadCachedSourcesSync(path.join(projectDir, ".forma-cache", "sources"));
          const beforeDeck = structuredClone(deck);
          const beforeLint = lintDeck(beforeDeck);
          const beforeCompiled = compileDeckMap(beforeLint);

          let code = "";
          let summary = "";
          let inferredBadges: string[] = [];
          let llmMs = 0;
          let attempts: 1 | 2 = 1;
          let repairDiagnostic: DirectorResponse["repairDiagnostic"];
          let inputTokens: number | undefined;
          let outputTokens: number | undefined;

          if (provider !== "local-deterministic") {
            const ctxSummary = `Combo: ${deck.combo ?? "editorial-serif"}, Slides: ${deck.slides.map((s) => `${s.id}(${s.mode === "native" ? s.archetype : "passthrough"}${s.lockedByHuman ? ",locked" : ""})`).join(", ")}`;
            const firstLlm = await generateDirectorScriptWithByok({
              provider,
              apiKey,
              model: body.model,
              baseUrl: body.baseUrl,
              prompt,
              contextSummary: ctxSummary,
              signal: abortCtrl.signal,
            });
            llmMs += firstLlm.llmMs;
            inputTokens = firstLlm.inputTokens;
            outputTokens = firstLlm.outputTokens;
            if (!firstLlm.ok || !firstLlm.script) {
              return {
                status: 200,
                payload: {
                  ok: false,
                  providerUsed: provider,
                  error: { code: firstLlm.errorCode ?? "LLM_AUTH_ERROR", message: firstLlm.errorMessage ?? "LLM request failed", recoverable: true },
                  execution: {
                    id: `exec_${Date.now()}`,
                    prompt,
                    status: "error",
                    summary: firstLlm.errorMessage ?? "BYOK LLM failed",
                    durationMs: Math.round(performance.now() - tTotal0),
                    phaseTimings: { planningMs: llmMs, shapesMs: 0, lintingMs: 0, motionMs: 0 },
                    script: "",
                    touchedSlides: [],
                  },
                  ...buildStatePayload(beforeDeck, projectDir, historyStack.length, redoStack.length),
                },
              };
            }
            code = firstLlm.script;
            summary = `Generated via ${provider}${body.model ? ` (${body.model})` : ""}`;
            inferredBadges = ["BYOK"];
          } else {
            const tPlan0 = performance.now();
            const plan = synthesizeDirectorScript({
              prompt,
              mode,
              comboId: body.comboId,
              contextRefs: body.contextRefs ?? [],
              selectedSlideId: body.selectedSlideId,
              deck,
            });
            llmMs = Math.max(1, Math.round(performance.now() - tPlan0));
            code = plan.code;
            summary = plan.summary;
            inferredBadges = plan.inferredBadges;
          }

          const tExec0 = performance.now();
          let result = await executeFormaScript(code, structuredClone(deck), sources);
          if (!result.ok && provider !== "local-deterministic") {
            const errMsg = result.error ?? result.lintErrors.map((e) => e.reason).join("; ");
            const errKind = classifySandboxError(errMsg);
            repairDiagnostic = { firstErrorKind: errKind, firstErrorMessage: errMsg };
            attempts = 2;
            const retryLlm = await generateDirectorScriptWithByok(
              {
                provider,
                apiKey,
                model: body.model,
                baseUrl: body.baseUrl,
                prompt,
                contextSummary: `Slides: ${deck.slides.map((s) => s.id).join(", ")}`,
                signal: abortCtrl.signal,
              },
              { script: code, errorKind: errKind, errorMessage: errMsg },
            );
            llmMs += retryLlm.llmMs;
            if (retryLlm.ok && retryLlm.script) {
              code = retryLlm.script;
              result = await executeFormaScript(code, structuredClone(deck), sources);
              if (result.ok) inferredBadges.push("Repaired 1/1");
            }
          }
          const execElapsed = Math.max(2, Math.round(performance.now() - tExec0));

          if (!result.ok) {
            return {
              status: 200,
              payload: {
                ok: false,
                providerUsed: provider,
                attempts,
                repairDiagnostic,
                execution: {
                  id: `exec_${Date.now()}`,
                  prompt,
                  status: "error",
                  summary: result.error ?? "Execution blocked",
                  durationMs: Math.round(performance.now() - tTotal0),
                  phaseTimings: { planningMs: llmMs, shapesMs: execElapsed, lintingMs: 0, motionMs: 0 },
                  script: code,
                  touchedSlides: [],
                  lintErrors: result.lintErrors,
                  lintWarnings: result.lintWarnings,
                },
                ...buildStatePayload(beforeDeck, projectDir, historyStack.length, redoStack.length),
              },
            };
          }

          pushHistory(prompt.slice(0, 40) || "AI Director edit", beforeDeck);
          writeFileAtomicSync(deckPath, JSON.stringify(result.deck, null, 2));

          const afterState = buildStatePayload(result.deck, projectDir, historyStack.length, redoStack.length);
          const afterCompiled = afterState.compiledSlides;
          const touchedSlides = result.deck.slides
            .filter((s) => {
              const prev = beforeDeck.slides.find((b) => b.id === s.id);
              return !prev || JSON.stringify(prev) !== JSON.stringify(s);
            })
            .map((s) => {
              const badges = [...inferredBadges];
              if (s.mode === "native" && s.morphFrom && !badges.includes("+Morph")) badges.push("+Morph");
              if (s.mode === "native" && s.autoHealedFrom) badges.push("Auto-Healed");
              if (result.lintWarnings.some((w) => w.slideId === s.id && w.slot === "auto-heal") && !badges.includes("Auto-Healed")) {
                badges.push("Auto-Healed");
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
          const motionMs = Math.max(1, totalMs - llmMs - shapesMs - lintingMs);

          return {
            status: 200,
            payload: {
              ok: true,
              providerUsed: provider,
              attempts,
              repairDiagnostic,
              metrics: { llmMs, sandboxMs: execElapsed, inputTokens, outputTokens },
              execution: {
                id: `exec_${Date.now()}`,
                prompt,
                status: result.lintWarnings.length > 0 ? "healed" : "success",
                summary,
                durationMs: totalMs,
                phaseTimings: { planningMs: llmMs, shapesMs, lintingMs, motionMs },
                script: code,
                touchedSlides,
                lintErrors: [],
                lintWarnings: result.lintWarnings,
              },
              ...afterState,
            },
          };
        });

        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      if (urlPath === "/api/revert" && req.method === "POST") {
        const payload = await withMutationLock(async () => {
          const snap = historyStack.pop();
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const restored = snap ? snap.deck : deck;
          if (snap) {
            redoStack.push({
              id: `redo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              label: snap.label,
              timestamp: new Date().toISOString(),
              deck: structuredClone(deck),
            });
            if (redoStack.length > 30) redoStack.shift();
            writeFileAtomicSync(deckPath, JSON.stringify(restored, null, 2));
          }
          return {
            ok: Boolean(snap),
            revertedLabel: snap?.label,
            ...buildStatePayload(restored, projectDir, historyStack.length, redoStack.length),
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/redo" && req.method === "POST") {
        const payload = await withMutationLock(async () => {
          const snap = redoStack.pop();
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          if (snap) {
            historyStack.push({ id: `hist_${Date.now()}`, label: snap.label, timestamp: new Date().toISOString(), deck: structuredClone(deck) });
            writeFileAtomicSync(deckPath, JSON.stringify(snap.deck, null, 2));
          }
          const restored = snap ? snap.deck : deck;
          return { ok: Boolean(snap), ...buildStatePayload(restored, projectDir, historyStack.length, redoStack.length) };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/slides" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { archetype?: string; afterSlideId?: string };
        const arch = ArchetypeSchema.parse(body.archetype ?? "two-column");
        const payload = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          pushHistory(`Add ${arch} slide`, deck);
          const nextNum = deck.slides.length + 1;
          const newId = `s${String(nextNum).padStart(2, "0")}_${Date.now().toString(36).slice(-3)}`;
          const defaultSlots: Record<string, unknown> =
            arch === "title"
              ? { eyebrow: `${String(nextNum).padStart(2, "0")} / COVER`, title: "New Presentation", subtitle: "Created in Forma Browser Studio" }
              : arch === "metric-cards"
                ? { eyebrow: `${String(nextNum).padStart(2, "0")} / METRICS`, heading: "Key Metrics", cards: [{ label: "ARR", value: "$12.4M", delta: "+28% YoY" }, { label: "NRR", value: "124%", delta: "Net Expansion" }, { label: "Margin", value: "82%", delta: "Gross Margin" }] }
                : arch === "comparison"
                  ? { eyebrow: `${String(nextNum).padStart(2, "0")} / COMPARISON`, heading: "Option Comparison", columns: ["Dimension", "Baseline", "Forma"], rows: [["Speed", "10 min", "< 2 sec"], ["Links", "Static", "Live"]] }
                  : arch === "diagram"
                    ? { eyebrow: `${String(nextNum).padStart(2, "0")} / FLOW`, heading: "System Flow", diagramType: "flow", flowSpec: "Input [sliders] -> Engine [calculator] => Output [presentation]" }
                    : arch === "canvas"
                      ? { eyebrow: `${String(nextNum).padStart(2, "0")} / CANVAS`, heading: "Modular Canvas", blocks: [{ col: 1, row: 1, colSpan: 6, rowSpan: 6, kind: "callout", title: "Thesis", body: "Double-click any text to edit inline." }, { col: 7, row: 1, colSpan: 6, rowSpan: 6, kind: "bullets", title: "Key Points", items: ["100% free browser editing", "Native PowerPoint export"] }] }
                      : { eyebrow: `${String(nextNum).padStart(2, "0")} / OVERVIEW`, heading: "New Slide", left: { title: "Left Column", body: "Double-click to edit." }, right: { title: "Right Column", bullets: ["Point 1", "Point 2"] } };
          const created = {
            id: newId,
            mode: "native" as const,
            lockedByHuman: false,
            archetype: arch,
            slots: defaultSlots,
            ...(deck.combo ? { combo: deck.combo } : {}),
          };
          const afterIdx = body.afterSlideId ? deck.slides.findIndex((s) => s.id === body.afterSlideId) : -1;
          if (afterIdx >= 0) deck.slides.splice(afterIdx + 1, 0, created as DeckDocument["slides"][number]);
          else deck.slides.push(created as DeckDocument["slides"][number]);
          writeFileAtomicSync(deckPath, JSON.stringify(deck, null, 2));
          return { ok: true, createdId: newId, ...buildStatePayload(deck, projectDir, historyStack.length, redoStack.length) };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath.startsWith("/api/slides/") && urlPath.endsWith("/duplicate") && req.method === "POST") {
        const slideId = decodeURIComponent(urlPath.slice("/api/slides/".length, -"/duplicate".length));
        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const idx = deck.slides.findIndex((s) => s.id === slideId);
          if (idx === -1) {
            return { status: 404, payload: { error: `Slide ${slideId} not found` } };
          }
          pushHistory(`Duplicate ${slideId}`, deck);
          const copy = structuredClone(deck.slides[idx]);
          copy.id = `${slideId}_copy_${Date.now().toString(36).slice(-3)}`;
          copy.lockedByHuman = false;
          deck.slides.splice(idx + 1, 0, copy);
          writeFileAtomicSync(deckPath, JSON.stringify(deck, null, 2));
          return { status: 200, payload: { ok: true, createdId: copy.id, ...buildStatePayload(deck, projectDir, historyStack.length, redoStack.length) } };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      if (urlPath.startsWith("/api/slides/") && req.method === "DELETE") {
        const slideId = decodeURIComponent(urlPath.slice("/api/slides/".length));
        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          if (deck.slides.length <= 1) {
            return { status: 400, payload: { error: "Cannot delete the last slide." } };
          }
          const idx = deck.slides.findIndex((s) => s.id === slideId);
          if (idx === -1) {
            return { status: 404, payload: { error: `Slide ${slideId} not found` } };
          }
          pushHistory(`Delete ${slideId}`, deck);
          deck.slides.splice(idx, 1);
          writeFileAtomicSync(deckPath, JSON.stringify(deck, null, 2));
          return { status: 200, payload: { ok: true, ...buildStatePayload(deck, projectDir, historyStack.length, redoStack.length) } };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      if (urlPath.startsWith("/api/slides/") && req.method === "PATCH") {
        const slideId = decodeURIComponent(urlPath.slice("/api/slides/".length));
        const body = JSON.parse(await readBody(req)) as PatchSlideRequest;
        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const curRev = computeRevision(deck);
          if (body.expectedRevision && body.expectedRevision !== curRev) {
            return {
              status: 409,
              payload: { error: { code: "REVISION_CONFLICT", message: "Slide changed concurrently.", recoverable: true, latestRevision: curRev } },
            };
          }
          const draftDeck = structuredClone(deck);
          const slide = draftDeck.slides.find((s) => s.id === slideId);
          if (!slide) {
            return { status: 404, payload: { error: `Slide ${slideId} not found` } };
          }
          if (body.origin === "director" && slide.lockedByHuman) {
            return {
              status: 423,
              payload: { error: { code: "LOCKED_BY_HUMAN", message: `Slide ${slideId} is locked.`, recoverable: true } },
            };
          }
          for (const op of body.ops as SlidePatchOp[]) {
            if (op.kind === "set-lock") {
              slide.lockedByHuman = op.lockedByHuman;
            } else if (op.kind === "set-notes") {
              if (slide.mode !== "native") {
                return { status: 400, payload: { error: "Cannot set notes on passthrough slide." } };
              }
              (slide.slots as Record<string, unknown>).notes = op.notes;
            } else if (op.kind === "patch-slot") {
              if (slide.mode !== "native") {
                return { status: 400, payload: { error: "Cannot patch slots on passthrough slide." } };
              }
              if (!setNestedSlotValue(slide.slots as Record<string, unknown>, op.slotPath, op.rawTemplate)) {
                return { status: 400, payload: { error: `Invalid or forbidden slotPath: ${op.slotPath}` } };
              }
            } else if (op.kind === "patch-flow-node") {
              if (slide.mode !== "native") {
                return { status: 400, payload: { error: "Cannot patch flow node on passthrough slide." } };
              }
              const nodes = (slide.slots as Record<string, unknown>).nodes as Array<{ id: string; label: string; sublabel?: string }> | undefined;
              const n = nodes?.find((item) => item.id === op.flowNodeId);
              if (!n) {
                return { status: 400, payload: { error: `Flow node ${op.flowNodeId} not found.` } };
              }
              n.label = op.label;
              if (op.sublabel !== undefined) n.sublabel = op.sublabel;
            }
          }
          if (slide.mode === "native") {
            const check = validateArchetypeSlots(slide.archetype, slide.slots);
            if (!check.ok) {
              return { status: 400, payload: { error: check.error } };
            }
            slide.slots = check.data;
          }
          pushHistory(`Patch ${slideId}`, deck);
          writeFileAtomicSync(deckPath, JSON.stringify(draftDeck, null, 2));
          return { status: 200, payload: { ok: true, ...buildStatePayload(draftDeck, projectDir, historyStack.length, redoStack.length) } };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
        return;
      }

      if (urlPath === "/api/reorder" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { orderedIds: string[] };
        const payload = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          pushHistory("Reorder slides", deck);
          const byId = new Map(deck.slides.map((s) => [s.id, s]));
          deck.slides = body.orderedIds.map((id) => byId.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
          writeFileAtomicSync(deckPath, JSON.stringify(deck, null, 2));
          return buildStatePayload(deck, projectDir, historyStack.length, redoStack.length);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
        return;
      }

      if (urlPath === "/api/import" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as {
          fileName: string;
          contentBase64?: string;
          textContent?: string;
        };
        const ext = path.extname(body.fileName).toLowerCase();
        const payload = await withMutationLock(async () => {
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
            writeFileAtomicSync(deckPath, JSON.stringify(importedDeck, null, 2));
            return buildStatePayload(importedDeck, projectDir, historyStack.length, redoStack.length);
          }

          const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
          if (body.textContent !== undefined) {
            writeFileAtomicSync(path.join(sourcesDir, `${path.basename(body.fileName)}.txt`), body.textContent);
          } else if (body.contentBase64) {
            const tmpFile = path.join(projectDir, ".forma-cache", path.basename(body.fileName));
            writeFileAtomicSync(tmpFile, Buffer.from(body.contentBase64, "base64"));
            await ingestSourceDocument(tmpFile, sourcesDir);
          }
          return buildStatePayload(deck, projectDir, historyStack.length, redoStack.length);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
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

        const out = await withMutationLock(async () => {
          const { deckPath, deck } = loadOrCreateDeck(projectDir);
          const idx = deck.slides.findIndex((s) => s.id === slideId);
          if (idx === -1) {
            return { status: 404, payload: { error: `Slide ${slideId} not found` } };
          }

          const draftDeck = structuredClone(deck);
          const slide = draftDeck.slides[idx];
          if (typeof body.lockedByHuman === "boolean") {
            slide.lockedByHuman = body.lockedByHuman;
          }

          if (body.remasterArchetype && body.slots) {
            const arch = ArchetypeSchema.parse(body.remasterArchetype);
            const check = validateArchetypeSlots(arch, body.slots);
            if (!check.ok) {
              return { status: 400, payload: { error: check.error } };
            }
            draftDeck.slides[idx] = {
              id: slide.id,
              mode: "native",
              lockedByHuman: slide.lockedByHuman,
              archetype: arch,
              slots: check.data,
              ...(draftDeck.combo ? { combo: draftDeck.combo } : {}),
            };
          } else if (slide.mode === "native") {
            if (body.slots) {
              const check = validateArchetypeSlots(slide.archetype, body.slots);
              if (!check.ok) {
                return { status: 400, payload: { error: check.error } };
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

          pushHistory(`Update ${slideId}`, deck);
          writeFileAtomicSync(deckPath, JSON.stringify(draftDeck, null, 2));
          return { status: 200, payload: buildStatePayload(draftDeck, projectDir, historyStack.length, redoStack.length) };
        });
        res.writeHead(out.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out.payload));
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
        const payload = await withMutationLock(async () => {
          const { deck } = loadOrCreateDeck(projectDir);
          const adapter = new PureTsPptxAdapter();
          const exported = await adapter.exportPptx(deck, { projectDir });
          const outPath = path.join(projectDir, "deck.pptx");
          writeFileAtomicSync(outPath, exported.buffer);
          return { ok: true, outPath, validatedSlides: exported.validatedSlides };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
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
      let decodedRel: string;
      try {
        decodedRel = decodeURIComponent(safeRel);
      } catch {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Bad URI");
        return;
      }
      if (decodedRel.includes("\0")) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Invalid path");
        return;
      }
      const distRoot = path.resolve(distStudio);
      const resolved = path.resolve(distRoot, decodedRel);
      if (resolved !== distRoot && !resolved.startsWith(distRoot + path.sep)) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Forbidden");
        return;
      }
      if (fs.existsSync(resolved)) {
        const realRoot = fs.existsSync(distRoot) ? fs.realpathSync(distRoot) : distRoot;
        const realFile = fs.realpathSync(resolved);
        if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep)) {
          res.writeHead(403, { "Content-Type": "text/plain" });
          res.end("Forbidden");
          return;
        }
        if (fs.statSync(realFile).isFile()) {
          const ext = path.extname(realFile);
          if (ext === ".html") {
            const html = fs
              .readFileSync(realFile, "utf-8")
              .replace("</head>", `<script>window.__FORMA_SESSION__=${JSON.stringify(sessionToken)};</script></head>`);
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(html);
            return;
          }
          res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
          fs.createReadStream(realFile).pipe(res);
          return;
        }
      }

      const fallbackHtml = path.join(distRoot, "index.html");
      if (fs.existsSync(fallbackHtml)) {
        const html = fs
          .readFileSync(fallbackHtml, "utf-8")
          .replace("</head>", `<script>window.__FORMA_SESSION__=${JSON.stringify(sessionToken)};</script></head>`);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Studio bundle not built. Run `pnpm build:studio` inside mcp/.");
    } catch (err) {
      const status =
        err instanceof PayloadTooLargeError ? 413 : err instanceof SyntaxError ? 400 : 500;
      if (!res.headersSent) {
        res.writeHead(status, {
          "Content-Type": "application/json",
          ...(status === 413 ? { Connection: "close" } : {}),
        });
      }
      if (!res.writableEnded) {
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
    }
  });

  const listenHost = process.env.HOST ?? (isCloudHosted ? "0.0.0.0" : "127.0.0.1");
  const listenPort = Number(process.env.PORT ?? port);
  await new Promise<void>((resolve) => {
    server.listen(listenPort, listenHost, () => {
      console.log(`Forma Slides v0.2 Studio Daemon running at http://${listenHost}:${listenPort}`);
      resolve();
    });
  });

  return server;
}
