#!/usr/bin/env node
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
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
# Forma v0.5 Suite Rules
1. Call \`describe("suite")\` once, then build Sheets + Links + Slides in ONE \`execute()\` call.
2. Order: \`forma.project.setOutputs\` -> \`forma.sheets.createWorkbook\` -> \`forma.links.publish*\` -> \`forma.createDeck\` -> \`forma.links.sync()\`.
3. Use semantic \`@\` refs in Sheets and \`{{links.key}}\` / \`dataLink\` in Slides; never copy or hardcode calculated numbers.
4. Pick a suite \`combo\` preset instead of manual hex colors; mix \`canvas\`, \`bento\`, and \`diagram\` with \`morphFrom\`/\`morphKey\`.
5. Never invent raw coordinates or mutate \`lockedByHuman\`/\`lockedRanges\` targets; Forma handles layout, auto-heal, and OOXML safety.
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

function readPackageVersion(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(here, "../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as { version?: string };
    return pkg.version ?? "0.5.0";
  } catch {
    return "0.5.0";
  }
}

const PACKAGE_VERSION = readPackageVersion();

function parsePortFlag(argv: string[]): number {
  const idx = argv.indexOf("--port");
  if (idx >= 0 && argv[idx + 1]) {
    const parsed = Number(argv[idx + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) return parsed;
  }
  return 3333;
}

function isMainEntrypoint(): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const selfPath = fileURLToPath(import.meta.url);
  if (norm(path.resolve(argv1)) === norm(selfPath)) return true;
  try {
    return fs.existsSync(argv1) && norm(fs.realpathSync(argv1)) === norm(fs.realpathSync(selfPath));
  } catch {
    return false;
  }
}

export function resolveContainedOutputPath(dir: string, rel: string): string {
  const trimmed = rel.trim();
  if (
    !trimmed ||
    trimmed.includes("\0") ||
    /^[a-zA-Z]:/.test(trimmed) ||
    path.isAbsolute(trimmed) ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("\\")
  ) {
    throw new Error(`Unsafe output path rejected: ${rel}`);
  }
  const base = path.resolve(dir);
  const resolved = path.resolve(base, trimmed);
  if (resolved === base || !resolved.startsWith(base + path.sep)) {
    throw new Error(`Output path escapes projectDir: ${rel}`);
  }
  return resolved;
}

const isMain = isMainEntrypoint();
const argv = process.argv.slice(2);
if (isMain && (argv.includes("--version") || argv.includes("-v"))) {
  process.stdout.write(`forma-mcp ${PACKAGE_VERSION}\n`);
  process.exit(0);
}
if (isMain && (argv.includes("--help") || argv.includes("-h"))) {
  process.stdout.write(
    [
      `forma-mcp v${PACKAGE_VERSION} — Forma Suite MCP Server (Slides + Sheets + Links)`,
      "",
      "Usage:",
      "  forma-mcp [options]",
      "",
      "Options:",
      "  --domain <domain>   Fast mode: suite | slides | sheets | links | project",
      "  --http              Run Streamable HTTP MCP transport instead of stdio",
      "  --port <port>       Port for --http mode (default: 3333)",
      "  -v, --version       Print version and exit",
      "  -h, --help          Print this help and exit",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

const defaultSessionDir = path.join(os.tmpdir(), "forma-sessions", randomUUID().slice(0, 8));

function resolveExecuteDir(projectDir?: string): string {
  if (projectDir && projectDir.trim().length > 0) {
    return path.resolve(projectDir);
  }
  const cwd = process.cwd();
  const hasWorkspace =
    fs.existsSync(path.join(cwd, "project.forma.json")) ||
    fs.existsSync(path.join(cwd, "deck.forma.json")) ||
    fs.existsSync(path.join(cwd, "book.forma.json"));
  if (hasWorkspace) {
    try {
      fs.accessSync(cwd, fs.constants.W_OK);
      return path.resolve(cwd);
    } catch {
      // Fall through to isolated temp workspace if cwd is read-only.
    }
  }
  fs.mkdirSync(defaultSessionDir, { recursive: true });
  return defaultSessionDir;
}

const fastDomain = readFastModeDomain(argv);

const server = new McpServer(
  {
    name: "forma",
    version: PACKAGE_VERSION,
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
    strictOracle: z
      .boolean()
      .optional()
      .default(false)
      .describe("Fail loudly if the native forma-sheets-cli.exe oracle binary is unavailable"),
    dryRun: z
      .boolean()
      .optional()
      .default(false)
      .describe("Validate and return audit/layoutMap without writing files to disk"),
  },
  async ({ formaScript, code, projectDir, exportPptx, outputs, strictCapabilities, strictOracle, dryRun }) => {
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
    const dir = resolveExecuteDir(projectDir);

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

    if (dryRun) {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                dryRun: true,
                durationMs: Math.round(result.durationMs * 100) / 100,
                layoutMap: result.layoutMap,
                audit: result.audit,
                combo: result.deck.combo ?? "swiss-keynote",
                slideCount: result.deck.slides.length,
                lintWarnings: result.lintWarnings,
                returnValue: result.returnValue,
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    const writeFileAtomicSync = (targetPath: string, data: string | Uint8Array): void => {
      const resolved = path.resolve(targetPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      const tmpPath = path.join(
        path.dirname(resolved),
        `.${path.basename(resolved)}.${process.pid}.${Date.now()}.tmp`,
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
    };

    fs.mkdirSync(dir, { recursive: true });
    // Persist the blueprint: link placeholders stay intact so a later sync can
    // re-resolve them. The exported .pptx uses the resolved compile deck.
    if (!createdDeckFile || result.deck.slides.length > 0 || !result.compiledSheets) {
      writeFileAtomicSync(deckPath, JSON.stringify(result.deck, null, 2));
    }

    const manifestTarget = result.manifest ?? manifest;

    const artifacts: { workbook?: string; deck?: string } = {};
    const effectiveOutputs = result.outputs ?? outputs;

    let xlsxOut: string | undefined;
    let sheetEngineWarnings: string[] = [];
    let sheetNativeCharts = 0;
    let sheetChartDataValid = true;
    let workbookFontFamily: string | undefined;
    let verifiedBy: "forma-sheets-cli" | "static-fallback" | undefined;
    if (result.workbook && result.compiledSheets) {
      const xlsxRel =
        effectiveOutputs?.workbook ?? manifest?.artifacts.sheets[0]?.exportPath ?? "book.xlsx";
      try {
        xlsxOut = resolveContainedOutputPath(dir, xlsxRel);
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2) }],
        };
      }
      writeFileAtomicSync(bookPath, JSON.stringify(result.workbook, null, 2));
      const prevBytes = fs.existsSync(xlsxOut) ? new Uint8Array(fs.readFileSync(xlsxOut)) : undefined;
      const adapter = createSheetEngineAdapter();
      const sheetRes = await adapter.runBatch(result.compiledSheets.commands, xlsxOut, {
        comboId: result.workbook.combo,
        fontFamily: result.workbook.fontFamily ?? result.compileDeck.theme.fontFamily,
      });
      sheetEngineWarnings = [...sheetRes.warnings];
      sheetNativeCharts = sheetRes.nativeCharts;
      sheetChartDataValid = sheetRes.chartDataValid ?? true;
      workbookFontFamily = sheetRes.workbookFontFamily;
      verifiedBy = sheetRes.verifiedBy;
      if (verifiedBy === "static-fallback") {
        if (strictOracle) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    ok: false,
                    error: "Native Sheets formula oracle (forma-sheets-cli.exe) is unavailable while strictOracle=true.",
                    verifiedBy,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        sheetEngineWarnings.push(
          "forma-sheets-cli.exe unavailable; workbook and links verified via MIT static-fallback evaluator.",
        );
      }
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
                  chartDataValid: sheetChartDataValid,
                  warnings: sheetEngineWarnings,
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
        writeFileAtomicSync(xlsxOut, spliced.buffer);
      }
      artifacts.workbook = xlsxOut;
    }

    let pptxOut: string | undefined;
    let motionMatchedSteps = 0;
    let motionMatchedShapes = 0;
    let exportedChartPartNames: string[] | undefined;
    if (exportPptx && result.compileDeck.slides.length > 0) {
      const pptxRel = effectiveOutputs?.deck ?? manifest?.artifacts.slides[0]?.exportPath ?? "deck.pptx";
      try {
        pptxOut = resolveContainedOutputPath(dir, pptxRel);
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2) }],
        };
      }
      const adapter = new PureTsPptxAdapter();
      const exported = await adapter.exportPptx(result.compileDeck, { projectDir: dir });
      writeFileAtomicSync(pptxOut, exported.buffer);
      motionMatchedSteps = exported.motionMatchedSteps;
      motionMatchedShapes = exported.motionMatchedShapes;
      exportedChartPartNames = exported.chartPartNames;
      artifacts.deck = pptxOut;
    }

    // Persist manifest AFTER exports so artifact paths/exportPaths + verifiedBy stay accurate
    if (manifestTarget && (result.manifestTouched || result.layoutMap || artifacts.workbook || artifacts.deck)) {
      const updatedManifest = structuredClone(manifestTarget);
      if (result.layoutMap) {
        updatedManifest.lastLayoutMap = result.layoutMap;
      }
      if (result.workbook && result.compiledSheets) {
        const bookRelNorm = path.relative(dir, bookPath).replace(/\\/g, "/");
        const xlsxRelNorm = xlsxOut ? path.relative(dir, xlsxOut).replace(/\\/g, "/") : undefined;
        if (updatedManifest.artifacts.sheets.length === 0) {
          updatedManifest.artifacts.sheets.push({
            id: "model",
            path: bookRelNorm,
            ...(xlsxRelNorm ? { exportPath: xlsxRelNorm } : {}),
          });
        } else {
          updatedManifest.artifacts.sheets[0].path = bookRelNorm;
          if (xlsxRelNorm) updatedManifest.artifacts.sheets[0].exportPath = xlsxRelNorm;
        }
      }
      if (result.compileDeck.slides.length > 0) {
        const deckRelNorm = path.relative(dir, deckPath).replace(/\\/g, "/");
        const pptxRelNorm = pptxOut ? path.relative(dir, pptxOut).replace(/\\/g, "/") : undefined;
        if (updatedManifest.artifacts.slides.length === 0) {
          updatedManifest.artifacts.slides.push({
            id: "deck",
            path: deckRelNorm,
            ...(pptxRelNorm ? { exportPath: pptxRelNorm } : {}),
          });
        } else {
          updatedManifest.artifacts.slides[0].path = deckRelNorm;
          if (pptxRelNorm) updatedManifest.artifacts.slides[0].exportPath = pptxRelNorm;
        }
      }
      if (verifiedBy) {
        for (const linkEntry of Object.values(updatedManifest.links)) {
          linkEntry.verifiedBy = verifiedBy;
        }
      }
      saveProjectManifest(dir, updatedManifest);
    }

    const audit = result.audit
      ? {
          ...result.audit,
          ...(verifiedBy ? { verifiedBy } : {}),
          sheets: {
            ...result.audit.sheets,
            nativeCharts: sheetNativeCharts,
            chartDataValid: result.audit.sheets.chartDataValid && sheetChartDataValid,
            ...(workbookFontFamily ? { workbookFontFamily } : {}),
          },
          slides: {
            ...result.audit.slides,
            ...(exportedChartPartNames && exportedChartPartNames.length > 0
              ? { chartPartName: exportedChartPartNames[0] }
              : {}),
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
  // Real MCP suite sessions use bundled Inter-4.1 metrics so Inter renders WYSIWYG without substitution warnings.
  if (!process.env.FORMA_FONT_MODE) {
    process.env.FORMA_FONT_MODE = "bundled-inter";
  }
  await warmUpFormaRuntime();

  if (argv.includes("--http")) {
    const port = parsePortFlag(argv);
    const httpToken = process.env.FORMA_MCP_TOKEN?.trim() || randomBytes(24).toString("hex");
    const MAX_HTTP_BODY_BYTES = 4 * 1024 * 1024;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    const httpServer = http.createServer(async (req, res) => {
      const host = String(req.headers.host ?? "");
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Untrusted Host header" }));
        return;
      }

      const origin = String(req.headers.origin ?? "");
      if (origin) {
        if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Cross-origin request blocked" }));
          return;
        }
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, mcp-session-id");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, name: "forma-mcp", version: PACKAGE_VERSION }));
        return;
      }
      if (req.url?.startsWith("/mcp")) {
        const authHdr = String(req.headers.authorization ?? "");
        const expectedAuth = `Bearer ${httpToken}`;
        const authBuf = Buffer.from(authHdr, "utf-8");
        const expBuf = Buffer.from(expectedAuth, "utf-8");
        if (authBuf.length !== expBuf.length || !timingSafeEqual(authBuf, expBuf)) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Unauthorized" }));
          return;
        }
        let body: unknown = undefined;
        if (req.method === "POST") {
          const contentLen = Number(req.headers["content-length"] ?? 0);
          if (Number.isFinite(contentLen) && contentLen > MAX_HTTP_BODY_BYTES) {
            res.writeHead(413, { "Content-Type": "application/json", Connection: "close" });
            res.end(JSON.stringify({ error: "Payload Too Large" }));
            return;
          }
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          for await (const chunk of req) {
            const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += bufChunk.byteLength;
            if (totalBytes > MAX_HTTP_BODY_BYTES) {
              res.writeHead(413, { "Content-Type": "application/json", Connection: "close" });
              res.end(JSON.stringify({ error: "Payload Too Large" }));
              return;
            }
            chunks.push(bufChunk);
          }
          const raw = Buffer.concat(chunks).toString("utf-8");
          if (raw.trim().length > 0) {
            try {
              body = JSON.parse(raw);
            } catch {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Invalid JSON body" }));
              return;
            }
          }
        }
        try {
          await transport.handleRequest(req, res, body);
        } catch (err) {
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "application/json" });
          }
          if (!res.writableEnded) {
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
        }
        return;
      }
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found. Connect MCP client to /mcp" }));
    });
    await new Promise<void>((resolve) => httpServer.listen(port, "127.0.0.1", resolve));
    console.error(`Forma MCP Streamable HTTP server listening at http://127.0.0.1:${port}/mcp`);
    console.error(`Forma MCP HTTP Bearer token: ${httpToken}`);
    return;
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (isMain) {
  main().catch((err) => {
    console.error("Forma MCP server fatal error:", err);
    process.exit(1);
  });
}
