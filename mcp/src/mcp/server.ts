#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PureTsPptxAdapter } from "../core/adapter.js";
import { loadCachedSourcesSync } from "../core/ingest.js";
import { createDefaultDeck, DeckDocumentSchema } from "../core/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

const FORMA_SDK_CONTRACT = `
1-SHOT WORKFLOW: Call execute() directly on turn 1 with projectDir + exportPptx: true. It auto-creates deck.forma.json, lints font-metric fit + WCAG contrast + ECMA-376 OOXML, and exports deck.pptx in ONE call (no init/schema/build CLI needed).
Top-level \`return\` populates \`returnValue\`; \`console.log()\` populates \`logs\`.
RULE: Synchronous erasable TypeScript only — no enum, namespace, parameter properties, or import/export.

QUICK EXAMPLE:
forma.setThemePreset("consulting-navy");
const s1 = forma.addSlide({ archetype: "title", slots: { title: "Title", subtitle: "Sub" }, motion: { transition: "fade", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] } });
forma.lockSlide(s1);
return { count: forma.getOutline().length };

type ArchetypeSlotsMap = {
  "title": { title: string; subtitle?: string; footer?: string }; // targets: title | subtitle | footer | chrome
  "agenda": { heading: string; items: Array<{ number?: string; title: string; description?: string }> /* 2-6 */ }; // targets: heading | items | chrome
  "two-column": { heading: string; left: { title?: string; body?: string; bullets?: string[] }; right: { title?: string; body?: string; bullets?: string[] } }; // each col needs body OR >=1 bullet; targets: heading | left | right | chrome
  "metric-cards": { heading: string; cards: Array<{ label: string; value: string; delta?: string }> /* 2-4 */ }; // targets: heading | cards | chrome
  "comparison": { heading: string; columns: string[] /* 2-5 */; rows: Array<{ label: string; values: string[] /* >=2 */ }> /* 1-8 */ }; // targets: heading | table | chrome
  "timeline": { heading: string; milestones: Array<{ date: string; title: string; description?: string }> /* 3-5 */ }; // targets: heading | milestones | chrome
  "chart-takeaway": { heading: string; chart: { type: "bar" | "line"; title?: string; labels: string[] /* >=2 */; series: Array<{ name: string; values: number[] }> /* 1-4 */ }; takeaways: string[] /* 1-5 */ }; // targets: heading | chart | takeaways | chrome
  "quote": { quote: string; attribution: string; role?: string }; // targets: quote | attribution | chrome
};

type SlideMotion = {
  transition?: "none" | "fade" | "wipe" | "push" | "split" | "cover" | "uncover" | "zoom";
  steps: Array<{
    target: string; // MUST match a valid target above for that archetype or "all" (lint errors if 0 shapes match)
    preset: "appear" | "fade" | "wipe" | "fly_in" | "zoom" | "split" | "float_in" | "wheel" | "bounce" | "stagger_bullets";
    trigger?: "on-click" | "with-previous" | "after-previous" | "stagger";
    direction?: "from-bottom" | "from-left" | "from-right" | "from-top";
    durationMs?: number;
    delayMs?: number;
  }>;
};

declare const forma: {
  getOutline(): Array<{ id: string; mode: "passthrough" | "native"; lockedByHuman: boolean; archetype?: string; heading?: string }>;
  getTheme(): { fontFamily: "Carlito" | "Arimo"; colors: { background: string; surface: string; primary: string; accent: string; textPrimary: string; textMuted: string }; typeScalePt: { display: number; heading: number; body: number; bodyMin: number; caption: number } };
  setTheme(patch: Partial<ReturnType<typeof forma.getTheme>>): void;
  setThemePreset(preset: "executive-light" | "consulting-navy" | "editorial-warm" | "slate-minimal" | "forest-sage"): ReturnType<typeof forma.getTheme>;
  addSlide<A extends keyof ArchetypeSlotsMap>(input: { id?: string; afterSlideId?: string; archetype: A; slots: ArchetypeSlotsMap[A]; motion?: SlideMotion; dryRun?: boolean }): string;
  updateSlide(slideId: string, patch: { slots?: Record<string, unknown>; motion?: SlideMotion }): void;
  remasterSlide<A extends keyof ArchetypeSlotsMap>(passthroughSlideId: string, targetArchetype: A, slots: ArchetypeSlotsMap[A], motion?: SlideMotion): void;
  reorderSlides(orderedIds: string[]): void;
  deleteSlide(slideId: string): void;
  lockSlide(slideId: string): void;
  getSourceMaterial(docName?: string): string;
  lint(): { ok: boolean; errors: Array<{ slideId: string; slot: string; reason: string; maxChars?: number; maxLines?: number }>; warnings: Array<{ slideId: string; slot: string; message: string; fromPt?: number; toPt?: number; maxChars?: number }> };
  lintSlide<A extends keyof ArchetypeSlotsMap>(input: { id?: string; archetype: A; slots: ArchetypeSlotsMap[A]; motion?: SlideMotion }): { ok: boolean; errors: unknown[]; warnings: unknown[] };
  describeArchetype(name?: keyof ArchetypeSlotsMap): unknown;
  listTargets(archetype: keyof ArchetypeSlotsMap): string[];
  describeSlide(slideId: string): unknown;
};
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

const FORMA_SKILL_MARKDOWN = `
# Forma 1-Shot Presentation Skill

**Speed Rule:** When building or editing a PowerPoint deck with Forma, do NOT read \`FORMA_SPEC.md\`, do NOT run \`forma schema\`, and do NOT run \`forma init\` + \`forma build\` separately. Call the \`execute\` tool **directly on turn 1** with \`projectDir\` and \`exportPptx: true\` — it automatically initializes \`deck.forma.json\`, lints font-metric fit + WCAG contrast + OOXML validity, commits atomically, and exports \`deck.pptx\` in ONE call.

## 1-Shot \`execute(code)\` Template
\`\`\`ts
forma.setThemePreset("consulting-navy"); // "executive-light" | "consulting-navy" | "editorial-warm" | "slate-minimal" | "forest-sage"

const s1 = forma.addSlide({
  archetype: "title",
  slots: { title: "Deck Title", subtitle: "Subtitle · Org", footer: "Q1 2026" },
  motion: { transition: "fade", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});
const s2 = forma.addSlide({
  archetype: "agenda",
  slots: { heading: "Agenda", items: [{ title: "Topic 1", description: "Summary" }, { title: "Topic 2", description: "Summary" }] },
  motion: { transition: "wipe", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});
const s3 = forma.addSlide({
  archetype: "quote",
  slots: { quote: "Key insight.", attribution: "Name", role: "Title" },
  motion: { transition: "fade", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});
const s4 = forma.addSlide({
  archetype: "metric-cards",
  slots: { heading: "KPIs", cards: [{ label: "Uptime", value: "99.98%", delta: "+0.1% QoQ" }, { label: "Spend", value: "$1.4M", delta: "-28% YoY" }] },
  motion: { transition: "push", steps: [{ target: "all", preset: "fade", trigger: "stagger" }] },
});
forma.lockSlide(s4); // optional: lock human-approved slide
return { count: forma.getOutline().length, lint: forma.lint() };
\`\`\`
`.trim();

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
  "1-shot Forma presentation workflow & all 8 archetype templates",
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
    code: z.string().min(1).describe("Synchronous erasable TypeScript using the global `forma` SDK"),
    projectDir: z.string().optional().describe("Project directory containing deck.forma.json (defaults to cwd)"),
    exportPptx: z.boolean().optional().default(true).describe("Whether to export deck.pptx on commit"),
  },
  async ({ code, projectDir, exportPptx }) => {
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
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Forma MCP server fatal error:", err);
  process.exit(1);
});
