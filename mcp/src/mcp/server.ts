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
import { DOMAINS, SUITE_EXECUTE_DESCRIPTION, type Domain } from "./contracts.js";
import { preflightExecuteArgs } from "./preflight.js";

export {
  DOMAINS,
  FORMA_SDK_CONTRACT,
  LINKS_CONTRACT,
  PROJECT_CONTRACT,
  SHEETS_CONTRACT,
  SUITE_CONTRACT,
  SUITE_EXECUTE_DESCRIPTION,
  estimateContractTokens,
} from "./contracts.js";
export { preflightExecuteArgs } from "./preflight.js";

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

/** `--domain suite|slides|sheets|links|project` exposes only execute(), with that contract inlined. */
function readFastModeDomain(argv: string[]): Domain | undefined {
  const index = argv.indexOf("--domain");
  const value = index >= 0 ? argv[index + 1] : undefined;
  if (
    value === "suite" ||
    value === "slides" ||
    value === "sheets" ||
    value === "links" ||
    value === "project"
  ) {
    return value;
  }
  return undefined;
}

const fastDomain = readFastModeDomain(process.argv.slice(2));

const server = new McpServer(
  {
    name: "forma",
    version: "0.3.1",
  },
  {
    instructions: fastDomain
      ? `${FORMA_SKILL_MARKDOWN}\n\nFast mode: ${fastDomain} contract inlined on execute().`
      : `${FORMA_SKILL_MARKDOWN}\n\nSuite mode: call describe("suite") once, then execute() once per turn.`,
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
    "Return the compact contract + golden example for one Forma domain: suite | slides | sheets | links | project. Call describe(\"suite\") first - it is the only contract a full Sheets + Links + Slides turn needs.",
    {
      domain: z
        .enum(["suite", "slides", "sheets", "links", "project"])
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
    formaScript: z
      .string()
      .min(1)
      .optional()
      .describe("Synchronous erasable TypeScript using the global `forma` SDK (preferred parameter)"),
    code: z
      .string()
      .min(1)
      .optional()
      .describe("Legacy alias for `formaScript`; accepted silently for backward compatibility"),
    projectDir: z.string().optional().describe("Project directory containing deck.forma.json (defaults to cwd)"),
    exportPptx: z.boolean().optional().default(true).describe("Whether to export deck.pptx on commit"),
    outputs: z
      .object({
        workbook: z.string().optional().describe("Export path for the .xlsx this turn"),
        deck: z.string().optional().describe("Export path for the .pptx this turn"),
      })
      .optional()
      .describe("Declarative per-turn export paths (e.g. v1.xlsx / v2.pptx)"),
    strictCapabilities: z
      .boolean()
      .optional()
      .default(true)
      .describe("Fail loudly when a capability (e.g. native charts) cannot be delivered"),
  },
  async ({ formaScript, code, projectDir, exportPptx, outputs, strictCapabilities }) => {
    const preflight = preflightExecuteArgs({ formaScript, code });
    if (!preflight.ok) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { ok: false, code: preflight.code, error: preflight.error, hint: preflight.hint },
              null,
              2,
            ),
          },
        ],
      };
    }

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

    const result = await executeFormaScript(preflight.script, deck, sources, {
      links,
      manifest,
      workbook,
      strictCapabilities,
    });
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

    const manifestTarget = result.manifest ?? manifest;
    if (manifestTarget && (result.manifestTouched || result.layoutMap)) {
      const updatedManifest = structuredClone(manifestTarget);
      if (result.layoutMap) {
        updatedManifest.lastLayoutMap = result.layoutMap;
      }
      saveProjectManifest(dir, updatedManifest);
    }

    const artifacts: { workbook?: string; deck?: string } = {};
    const effectiveOutputs = result.outputs ?? outputs;

    let xlsxOut: string | undefined;
    let sheetEngineWarnings: string[] = [];
    let sheetNativeCharts = 0;
    let verifiedBy: "forma-sheets-cli" | "static-fallback" | undefined;
    if (result.workbook && result.compiledSheets) {
      fs.mkdirSync(path.dirname(bookPath), { recursive: true });
      fs.writeFileSync(bookPath, JSON.stringify(result.workbook, null, 2), "utf-8");
      const xlsxRel =
        effectiveOutputs?.workbook ?? manifest?.artifacts.sheets[0]?.exportPath ?? "book.xlsx";
      xlsxOut = path.resolve(dir, xlsxRel);
      const prevBytes = fs.existsSync(xlsxOut) ? new Uint8Array(fs.readFileSync(xlsxOut)) : undefined;
      const adapter = createSheetEngineAdapter();
      const sheetRes = await adapter.runBatch(result.compiledSheets.commands, xlsxOut, {
        comboId: result.workbook.combo,
      });
      sheetEngineWarnings = sheetRes.warnings;
      sheetNativeCharts = sheetRes.nativeCharts;
      verifiedBy = sheetRes.verifiedBy;
      if (!sheetRes.ok && strictCapabilities !== false) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ok: false,
                  error: `Sheets engine failed: ${sheetRes.errors.join("; ")}`,
                  verifiedBy: sheetRes.verifiedBy,
                  warnings: sheetRes.warnings,
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      if (prevBytes && sheetRes.buffer.length > 0) {
        const spliced = await spliceWorkbookWithPassthrough({
          baseXlsxBuffer: prevBytes,
          nativeXlsxBuffer: sheetRes.buffer,
          spec: result.workbook,
        });
        fs.writeFileSync(xlsxOut, spliced.buffer);
      }
      artifacts.workbook = xlsxOut;
    }

    let pptxOut: string | undefined;
    let motionMatchedSteps = 0;
    let motionMatchedShapes = 0;
    if (exportPptx && result.compileDeck.slides.length > 0) {
      const adapter = new PureTsPptxAdapter();
      const exported = await adapter.exportPptx(result.compileDeck, { projectDir: dir });
      const pptxRel = effectiveOutputs?.deck ?? manifest?.artifacts.slides[0]?.exportPath ?? "deck.pptx";
      pptxOut = path.resolve(dir, pptxRel);
      fs.mkdirSync(path.dirname(pptxOut), { recursive: true });
      fs.writeFileSync(pptxOut, exported.buffer);
      motionMatchedSteps = exported.motionMatchedSteps;
      motionMatchedShapes = exported.motionMatchedShapes;
      artifacts.deck = pptxOut;
    }

    const audit = result.audit
      ? {
          ...result.audit,
          ...(verifiedBy ? { verifiedBy } : {}),
          sheets: {
            ...result.audit.sheets,
            nativeCharts: sheetNativeCharts,
          },
          warnings: [...new Set([...result.audit.warnings, ...sheetEngineWarnings])],
          errors: [...new Set(result.audit.errors)],
        }
      : undefined;

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: true,
              durationMs: Math.round(result.durationMs * 100) / 100,
              artifacts,
              layoutMap: result.layoutMap,
              audit,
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
