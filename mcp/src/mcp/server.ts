#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { loadCachedSourcesSync } from "../core/shared/ingest.js";
import { createDefaultDeck, DeckDocumentSchema } from "../core/slides/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";
import { loadProjectManifest, saveProjectManifest } from "../core/shared/project.js";
import { registryFromManifest } from "../core/shared/links.js";
import { createSheetEngineAdapter } from "../core/sheets/adapter.js";
import { createDefaultWorkbook, WorkbookSpecSchema } from "../core/sheets/schema.js";
import { spliceWorkbookWithPassthrough } from "../core/sheets/splicer.js";

const FORMA_SDK_CONTRACT = `
// Sync erasable TS only (no enum/namespace/import/export). Call ONCE on Turn 1 with projectDir+exportPptx:true.
declare const forma: {
  createDeck(spec: {
    title: string;
    combo?: "swiss-keynote"|"obsidian-architect"|"boardroom-editorial"|"venture-pitch"|"academic-clarity"|"blueprint-spec"|"minimal-story"|"data-warroom";
    themeOverrides?: Record<string, unknown>;
    slides: Array<{ id?: string; archetype: "title"|"agenda"|"two-column"|"metric-cards"|"comparison"|"timeline"|"chart-takeaway"|"quote"|"bento"|"diagram"; slots: Record<string, unknown>; motion?: { transition?: string; steps: Array<{ target: string; preset: string; trigger?: string }> }; morphFrom?: string }>;
  }): { ok: boolean; combo: string; slideCount: number; autoHeals: number; warnings: unknown[]; slideIds: string[]; durationMs: number };
  applyCombo(comboId: string): { ok: boolean; combo: string; slideCount: number };
  getOutline(): Array<{ id: string; mode: "passthrough"|"native"; lockedByHuman: boolean; archetype?: string; heading?: string }>;
  patchSlide(slideId: string, patch: { archetype?: string; slots?: Record<string, unknown>; motion?: unknown; morphFrom?: string }): void;
  morphFrom(sourceSlideId: string, overrides: { archetype?: string; slots: Record<string, unknown> }): string;
  reorderSlides(ids: string[]): void;
  deleteSlide(slideId: string): void;
  getSourceMaterial(name?: string): string;
};

// GOLDEN EXAMPLE (Combo + Bento + Glued Diagram + Icon + Morph):
const report = forma.createDeck({
  title: "Q4 Architecture & Growth",
  combo: "swiss-keynote",
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Forma v0.2", subtitle: "Deterministic Slides", footer: "Q4 2026" } },
    { id: "s02", archetype: "bento", slots: {
      heading: "Platform Traction",
      blocks: [
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "Compile", value: "142ms", delta: "1-Turn", icon: "zap", morphKey: "kpi" },
        { colSpan: 8, rowSpan: 1, kind: "bullets", title: "Core Moat", icon: "layers", items: ["Warm QuickJS", "Glued connectors"] },
        { colSpan: 12, rowSpan: 1, kind: "chart", title: "ARR ($M)", chart: { type: "bar", labels: ["Q1", "Q2", "Q3"], series: [{ name: "ARR", values: [1.2, 2.6, 4.2] }] } }
      ]
    }},
    { id: "s03", archetype: "diagram", slots: {
      heading: "Compiler Pipeline", diagramType: "architecture",
      nodes: [{ id: "n1", label: "SDK", icon: "code" }, { id: "n2", label: "Solver", icon: "cpu", highlight: true }, { id: "n3", label: "PPTX", icon: "check-circle" }],
      edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }]
    }}
  ]
});
forma.morphFrom("s02", { slots: { heading: "Platform Traction - Deep Dive" } });
return report;
`.trim();

const LINKS_CONTRACT = `
// Cross-app data bus. Sheets publish verified values; Slides bind to them.
// Bindings resolve at COMPILE time, before the opentype Auto-Heal linter, so a
// value that grows ("$900K" -> "$12.4M") is re-fitted automatically.
declare const forma: {
  links: {
    publishScalar(key: string, ref: { sheet: string; cell: string; formatType?: "text"|"currency"|"currency_k"|"currency_m"|"percent"|"integer"|"decimal"|"date"|"multiple"; artifactId?: string }): void;
    publishSeries(key: string, ref: { sheet: string; range: string; artifactId?: string; numberFormat?: string }): void;
    sync(): { ok: boolean; changedLinks: string[]; unchangedLinks: string[]; mutatedSlideIds: string[]; staleLockedConsumers: unknown[]; sheetFormulaCount: number };
    list(): Array<
      | { key: string; kind: "scalar"; raw: number | string | boolean | null; formatted: string | null; formatType: string | null; hash: string; consumers: number }
      | { key: string; kind: "series"; categories: string[]; series: Array<{ name: string; values: number[] }>; numberFormat: string | null; hash: string; consumers: number }
    >;
  };
};

// BINDING SYNTAX (author it inside createDeck slots, never copy numbers by hand):
//   any string slot:  "{{links.q4_arr}}"      -> formatted ("$7.2M")
//                     "{{links.q4_arr.raw}}"  -> raw ("7200000")
//   any chart object: { type: "bar", dataLink: "arr_by_quarter" }
//                     -> labels/series/numberFormat injected from the verified link
// Locked (lockedByHuman) and passthrough slides are NEVER rewritten; they are
// reported as staleLockedConsumers instead.
`.trim();

const PROJECT_CONTRACT = `
// The Forma project manifest (project.forma.json) wraps Sheets + Slides
// artifacts around one verified link registry.
declare const forma: {
  project: {
    // null for a standalone deck with no project.forma.json.
    get(): null | {
      name: string;
      activeComboFamily: string | null;
      sheets: string[];   // artifact ids
      slides: string[];   // artifact ids
      linkKeys: string[]; // keys available to {{links.*}} and dataLink
    };
  };
};
`.trim();

const SHEETS_CONTRACT = `
// Sync erasable TS only (no enum/namespace/import/export). Build workbooks in ONE forma.sheets.createWorkbook() call.
declare const forma: {
  sheets: {
    createWorkbook(spec: {
      title: string;
      combo?: "emerald-executive"|"wall-street-model"|"swiss-clean"|"obsidian-ledger"|"boardroom-financial"|"ops-warroom";
      sheets: Array<
        | { name: string; mode?: "native"; hideGridlines?: boolean; freeze?: string; lockedRanges?: string[]; blocks: Array<
            | { kind: "kpi-banner"; items: Array<{ label: string; formula?: string; value?: string|number; format?: "currency"|"currency_k"|"currency_m"|"percent"|"integer"|"decimal"|"multiple"; delta?: string }> }
            | { kind: "assumptions"; rows: Array<{ key: string; label: string; value: number|string; unit?: string; format?: string; lockedByHuman?: boolean }> }
            | { kind: "table"; name: string; columns: Array<{ key: string; label: string; type?: string; formula?: string }>; rows: Array<Record<string, string|number|boolean|null>>; summaryRow?: { label?: string; ops: Record<string, "SUM"|"AVERAGE"|"MARGIN"|"NONE"> } }
            | { kind: "chart"; type?: "bar"|"column"|"line"|"area"|"pie"|"combo"; title?: string; table?: string; categories?: string[]; series?: Array<{ name: string; values: number[] }> }
            | { kind: "conditionalRules"; rules: Array<{ type: "variance-rag"|"threshold"|"data-bars"|"top-n"; range: string }> }
          > }
        | { name: string; mode: "passthrough"; sourcePath: string; lockedByHuman?: boolean }
      >;
    }): { ok: boolean; combo: string; sheetCount: number; autoHeals: number; formulaCount: number; warnings: unknown[]; errors: unknown[]; durationMs: number };
    applyCombo(comboId: string): { ok: boolean; combo: string; sheetCount: number };
    getSummary(): { title: string; combo: string; sheets: Array<{ name: string; mode: string; lockedByHuman: boolean; lockedRanges: string[]; tables: string[] }> };
    patchCells(sheet: string, updates: Record<string, string|number>): void;
    addTable(sheet: string, table: Record<string, unknown>): void;
    addChart(sheet: string, chart: Record<string, unknown>): void;
    lockRange(sheet: string, range: string, locked?: boolean): void;
    audit(): { ok: boolean; errors: unknown[]; warnings: unknown[]; formulaCount: number };
  };
};
`.trim();

const SLIDES_EXAMPLE = `
const report = forma.createDeck({
  title: "Q4 Board Package",
  combo: "swiss-keynote",
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Q4 Board Package", subtitle: "{{links.q4_arr}}" } },
    { id: "s02", archetype: "chart-takeaway", slots: {
      heading: "ARR by Quarter",
      chart: { type: "bar", dataLink: "arr_by_quarter" },
      takeaways: ["Enterprise is now {{links.enterprise_share}} of ARR"]
    }}
  ]
});
return report;
`.trim();

const LINKS_EXAMPLE = `
const links = forma.links.list();
const project = forma.project.get();
return {
  project: project?.name ?? null,
  scalars: links.filter((l) => l.kind === "scalar").map((l) => l.key),
  series: links.filter((l) => l.kind === "series").map((l) => l.key),
};
`.trim();

const PROJECT_EXAMPLE = `
const project = forma.project.get();
if (!project) return { standalone: true };
return { name: project.name, sheets: project.sheets, slides: project.slides, links: project.linkKeys };
`.trim();

const SHEETS_EXAMPLE = `
const report = forma.sheets.createWorkbook({
  title: "Q4 Financial Model",
  combo: "emerald-executive",
  sheets: [
    { name: "Assumptions", blocks: [
      { kind: "assumptions", rows: [{ key: "GrowthRate", label: "QoQ Growth", value: 0.22, format: "percent" }] }
    ]},
    { name: "Summary", blocks: [
      { kind: "kpi-banner", items: [{ label: "Total ARR", formula: "=B8", format: "currency_m", delta: "+22% QoQ" }] },
      { kind: "table", name: "ARR", columns: [
          { key: "q", label: "Quarter", type: "text" },
          { key: "arr", label: "ARR ($M)", type: "currency_m" }
        ],
        rows: [{ q: "Q1", arr: 1.8 }, { q: "Q2", arr: "=B6*(1+Assump_GrowthRate)" }],
        summaryRow: { label: "Total", ops: { arr: "SUM" } } },
      { kind: "chart", type: "column", title: "ARR Trajectory", table: "ARR" }
    ]}
  ]
});
return report;
`.trim();

type Domain = "slides" | "sheets" | "links" | "project";

const DOMAINS: Record<Domain, { contract: string; example: string }> = {
  slides: { contract: FORMA_SDK_CONTRACT, example: SLIDES_EXAMPLE },
  sheets: { contract: SHEETS_CONTRACT, example: SHEETS_EXAMPLE },
  links: { contract: LINKS_CONTRACT, example: LINKS_EXAMPLE },
  project: { contract: PROJECT_CONTRACT, example: PROJECT_EXAMPLE },
};

const SUITE_EXECUTE_DESCRIPTION = `Run ONE synchronous erasable-TypeScript script in the 32 MB QuickJS sandbox.
Globals: forma (Slides flat API: createDeck, applyCombo, patchSlide, morphFrom, lockSlide, ...),
forma.sheets (createWorkbook, patchCells, addTable, addChart, lockRange, audit),
forma.links, and forma.project. Call describe(domain) first for the exact
contract of the domain you need: "slides" | "sheets" | "links" | "project".
One execute() call must do the whole job; there is no second turn of geometry.`;

const FORMA_SKILL_MARKDOWN = `
# Forma v0.2 Rules
1. Build new decks in 1 single \`forma.createDeck({ title, combo, slides })\` call via \`execute()\`.
2. Always pick a \`combo\` preset instead of manual hex colors.
3. Mix \`bento\` and \`diagram\` on >= 40% of slides with semantic \`icon\` names.
4. Chain related beats with \`morphFrom\` and matching \`morphKey\`.
5. Never invent raw coordinates; Forma handles layout, auto-heal, and OOXML motion.
`.trim();

function loadDeckAndSources(projectDir: string, deckRelPath = "deck.forma.json") {
  const deckPath = path.resolve(projectDir, deckRelPath);
  const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
  const dirExisted = fs.existsSync(projectDir);
  const deckExisted = fs.existsSync(deckPath);
  const deck = deckExisted
    ? DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")))
    : createDefaultDeck("Forma Presentation");
  const sources = loadCachedSourcesSync(sourcesDir);
  return { deckPath, deck, sources, createdProjectDir: !dirExisted, createdDeckFile: !deckExisted };
}

/** `--domain slides|sheets` exposes only execute(), with that contract inlined. */
function readFastModeDomain(argv: string[]): Domain | undefined {
  const index = argv.indexOf("--domain");
  const value = index >= 0 ? argv[index + 1] : undefined;
  if (value === "slides" || value === "sheets" || value === "links" || value === "project") {
    return value;
  }
  return undefined;
}

const fastDomain = readFastModeDomain(process.argv.slice(2));

const server = new McpServer(
  {
    name: "forma",
    version: "0.3.0",
  },
  {
    instructions: fastDomain
      ? `${FORMA_SKILL_MARKDOWN}\n\nFast mode: ${fastDomain} contract inlined on execute().`
      : `${FORMA_SKILL_MARKDOWN}\n\nSuite mode: call describe(domain) for "slides" | "sheets" | "links" | "project" before execute().`,
  },
);

server.prompt(
  "forma-skill",
  "Forma v0.2 1-turn presentation taste & execution rules",
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: FORMA_SKILL_MARKDOWN,
        },
      },
    ],
  }),
);

server.resource(
  "forma-skill",
  "forma://skill/SKILL.md",
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "text/markdown",
        text: FORMA_SKILL_MARKDOWN,
      },
    ],
  }),
);

if (!fastDomain) {
  server.tool(
    "describe",
    "Return the compact contract + golden example for one Forma domain: slides | sheets | links | project.",
    {
      domain: z
        .enum(["slides", "sheets", "links", "project"])
        .describe("Which domain's contract to return"),
    },
    async ({ domain }) => ({
      content: [
        {
          type: "text",
          text: `# forma.${domain}\n\n${DOMAINS[domain].contract}\n\n// GOLDEN EXAMPLE:\n${DOMAINS[domain].example}`,
        },
      ],
    }),
  );
}

server.tool(
  "execute",
  fastDomain ? DOMAINS[fastDomain].contract : SUITE_EXECUTE_DESCRIPTION,
  {
    code: z.string().min(1).describe("Synchronous erasable TypeScript using global `forma` SDK"),
    projectDir: z.string().optional().describe("Project directory containing deck.forma.json (defaults to cwd)"),
    exportPptx: z.boolean().optional().default(true).describe("Whether to export deck.pptx on commit"),
  },
  async ({ code, projectDir, exportPptx }) => {
    await warmUpFormaRuntime();
    const dir = path.resolve(projectDir ?? process.cwd());

    // A deck inside a Forma project resolves {{links.*}} / dataLink at compile time.
    const manifest = loadProjectManifest(dir);
    const links = registryFromManifest(manifest);
    const deckRel = manifest?.artifacts.slides[0]?.path ?? "deck.forma.json";
    const { deckPath, deck, sources, createdProjectDir, createdDeckFile } = loadDeckAndSources(
      dir,
      deckRel,
    );

    const bookRel = manifest?.artifacts.sheets[0]?.path ?? "book.forma.json";
    const bookPath = path.resolve(dir, bookRel);
    const workbook = fs.existsSync(bookPath)
      ? WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(bookPath, "utf-8")))
      : createDefaultWorkbook(manifest?.meta.name ?? "Forma Workbook");

    const result = await executeFormaScript(code, deck, sources, { links, manifest, workbook });
    if (!result.ok) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: false,
                error: result.error,
                lintErrors: result.lintErrors,
                lintWarnings: result.lintWarnings,
                sheetAudit: result.sheetLint,
                links: result.linkReport,
                logs: result.logs,
                returnValue: result.returnValue,
                durationMs: Math.round(result.durationMs * 100) / 100,
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    fs.mkdirSync(dir, { recursive: true });
    // Persist the blueprint: link placeholders stay intact so a later sync can
    // re-resolve them. The exported .pptx uses the resolved compile deck.
    if (!createdDeckFile || result.deck.slides.length > 0 || !result.compiledSheets) {
      fs.mkdirSync(path.dirname(deckPath), { recursive: true });
      fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");
    }

    if (result.manifest && result.manifestTouched) {
      saveProjectManifest(dir, result.manifest);
    }

    let xlsxOut: string | undefined;
    if (result.workbook && result.compiledSheets) {
      fs.mkdirSync(path.dirname(bookPath), { recursive: true });
      fs.writeFileSync(bookPath, JSON.stringify(result.workbook, null, 2), "utf-8");
      const xlsxRel = manifest?.artifacts.sheets[0]?.exportPath ?? "book.xlsx";
      xlsxOut = path.resolve(dir, xlsxRel);
      const prevBytes = fs.existsSync(xlsxOut) ? new Uint8Array(fs.readFileSync(xlsxOut)) : undefined;
      const adapter = createSheetEngineAdapter();
      const sheetRes = await adapter.runBatch(result.compiledSheets.commands, xlsxOut);
      if (prevBytes && sheetRes.buffer.length > 0) {
        const spliced = await spliceWorkbookWithPassthrough({
          baseXlsxBuffer: prevBytes,
          nativeXlsxBuffer: sheetRes.buffer,
          spec: result.workbook,
        });
        fs.writeFileSync(xlsxOut, spliced.buffer);
      }
    }

    let pptxOut: string | undefined;
    let motionMatchedSteps = 0;
    let motionMatchedShapes = 0;
    if (exportPptx && result.compileDeck.slides.length > 0) {
      const adapter = new PureTsPptxAdapter();
      const exported = await adapter.exportPptx(result.compileDeck, { projectDir: dir });
      const pptxRel = manifest?.artifacts.slides[0]?.exportPath ?? "deck.pptx";
      pptxOut = path.resolve(dir, pptxRel);
      fs.mkdirSync(path.dirname(pptxOut), { recursive: true });
      fs.writeFileSync(pptxOut, exported.buffer);
      motionMatchedSteps = exported.motionMatchedSteps;
      motionMatchedShapes = exported.motionMatchedShapes;
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: true,
              combo: result.deck.combo ?? "swiss-keynote",
              slideCount: result.deck.slides.length,
              lintWarnings: result.lintWarnings,
              links: result.linkReport
                ? {
                    resolved: result.linkReport.resolved.length,
                    staleLockedConsumers: result.linkReport.staleLockedConsumers,
                  }
                : undefined,
              logs: result.logs,
              returnValue: result.returnValue,
              motionMatchedSteps,
              motionMatchedShapes,
              createdProjectDir,
              createdDeckFile,
              deckPath,
              pptxPath: pptxOut,
              bookPath: result.compiledSheets ? bookPath : undefined,
              xlsxPath: xlsxOut,
              durationMs: Math.round(result.durationMs * 100) / 100,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

async function main(): Promise<void> {
  await warmUpFormaRuntime();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Forma MCP server fatal error:", err);
  process.exit(1);
});
