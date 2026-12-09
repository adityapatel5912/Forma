#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PureTsPptxAdapter } from "../core/adapter.js";
import { warmUpFormaRuntime } from "../core/daemon.js";
import { loadCachedSourcesSync } from "../core/ingest.js";
import { createDefaultDeck, DeckDocumentSchema } from "../core/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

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

const FORMA_SKILL_MARKDOWN = `
# Forma v0.2 Rules
1. Build new decks in 1 single \`forma.createDeck({ title, combo, slides })\` call via \`execute()\`.
2. Always pick a \`combo\` preset instead of manual hex colors.
3. Mix \`bento\` and \`diagram\` on >= 40% of slides with semantic \`icon\` names.
4. Chain related beats with \`morphFrom\` and matching \`morphKey\`.
5. Never invent raw coordinates; Forma handles layout, auto-heal, and OOXML motion.
`.trim();

function loadDeckAndSources(projectDir: string) {
  const deckPath = path.join(projectDir, "deck.forma.json");
  const sourcesDir = path.join(projectDir, ".forma-cache", "sources");
  const dirExisted = fs.existsSync(projectDir);
  const deckExisted = fs.existsSync(deckPath);
  const deck = deckExisted
    ? DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")))
    : createDefaultDeck("Forma Presentation");
  const sources = loadCachedSourcesSync(sourcesDir);
  return { deckPath, deck, sources, createdProjectDir: !dirExisted, createdDeckFile: !deckExisted };
}

const server = new McpServer(
  {
    name: "forma",
    version: "0.2.0",
  },
  {
    instructions: FORMA_SKILL_MARKDOWN,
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

server.tool(
  "execute",
  FORMA_SDK_CONTRACT,
  {
    code: z.string().min(1).describe("Synchronous erasable TypeScript using global `forma` SDK"),
    projectDir: z.string().optional().describe("Project directory containing deck.forma.json (defaults to cwd)"),
    exportPptx: z.boolean().optional().default(true).describe("Whether to export deck.pptx on commit"),
  },
  async ({ code, projectDir, exportPptx }) => {
    await warmUpFormaRuntime();
    const dir = path.resolve(projectDir ?? process.cwd());
    const { deckPath, deck, sources, createdProjectDir, createdDeckFile } = loadDeckAndSources(dir);

    const result = await executeFormaScript(code, deck, sources);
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
    fs.writeFileSync(deckPath, JSON.stringify(result.deck, null, 2), "utf-8");

    let pptxOut: string | undefined;
    let motionMatchedSteps = 0;
    let motionMatchedShapes = 0;
    if (exportPptx && result.deck.slides.length > 0) {
      const adapter = new PureTsPptxAdapter();
      const exported = await adapter.exportPptx(result.deck, { projectDir: dir });
      pptxOut = path.join(dir, "deck.pptx");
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
              logs: result.logs,
              returnValue: result.returnValue,
              motionMatchedSteps,
              motionMatchedShapes,
              createdProjectDir,
              createdDeckFile,
              deckPath,
              pptxPath: pptxOut,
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
