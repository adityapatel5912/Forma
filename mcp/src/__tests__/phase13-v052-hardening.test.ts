import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { GridCraftCliSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { evaluateWorkbookLive } from "../core/sheets/eval.js";
import { evaluateGrid, type CellGrid } from "../core/sheets/formula.js";
import { applyWorkbookMutation } from "../core/sheets/mutate.js";
import type { WorkbookSpec } from "../core/sheets/schema.js";
import { importPptxToCache } from "../core/slides/splicer.js";
import { SUITE_CONTRACT } from "../mcp/contracts.js";
import { resolveContainedOutputPath } from "../mcp/server.js";
import { generateDirectorScriptWithByok, validateLlmBaseUrl } from "../studio/llm.js";
import { startStudioServer } from "../studio/server.js";

const openServers: Array<http.Server> = [];
const tmpDirs: string[] = [];

afterEach(async () => {
  for (const s of openServers.splice(0)) {
    s.closeAllConnections?.();
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

function rawHttpGet(port: number, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: rawPath, method: "GET" },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf-8") }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("Phase 13 (v0.5.2): End-to-End Security, Evaluator, Mutations & Packaging Hardening", () => {
  it("blocks static path traversal (403/400), Zip-Slip .pptx entries, __proto__ pollution, SSRF URLs, and MCP path escapes", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-v052-sec-"));
    tmpDirs.push(tmp);
    const server = await startStudioServer(tmp, 0);
    openServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // 1. Static path traversal & null byte
    const trav1 = await rawHttpGet(port, "/%2e%2e/%2e%2e/package.json");
    expect(trav1.status).toBe(403);
    const trav2 = await rawHttpGet(port, "/%00");
    expect(trav2.status).toBe(400);

    // 2. Zip-Slip rejection + atomic non-write
    const cacheDir = path.join(tmp, "pptx-cache");
    const evilZip = zipSync({
      "../../escaped.txt": new TextEncoder().encode("pwned"),
      "[Content_Types].xml": new TextEncoder().encode("<Types/>"),
    });
    expect(() => importPptxToCache(evilZip, cacheDir)).toThrow(/Zip-Slip|Unsafe zip/i);
    expect(fs.existsSync(path.join(tmp, "escaped.txt"))).toBe(false);

    const driveZip = zipSync({
      "C:/escaped.txt": new TextEncoder().encode("pwned"),
    });
    expect(() => importPptxToCache(driveZip, cacheDir)).toThrow(/Unsafe zip/i);

    // 3. __proto__ pollution & invalid schema rejection on PATCH /api/slides/:id
    const htmlRes = await fetch(base);
    const html = await htmlRes.text();
    const sessionToken = /window\.__FORMA_SESSION__\s*=\s*"([^"]+)"/.exec(html)![1];
    const authHeaders = { "Content-Type": "application/json", "X-Forma-Session": sessionToken };

    await fetch(`${base}/api/slides`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ archetype: "two-column" }),
    });
    const deckState = (await (await fetch(`${base}/api/deck`)).json()) as {
      deck: { slides: Array<{ id: string }> };
    };
    const slideId = deckState.deck.slides[0].id;

    for (const badPath of ["__proto__.polluted", "constructor.prototype.polluted", "toString"]) {
      const protoRes = await fetch(`${base}/api/slides/${encodeURIComponent(slideId)}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          origin: "human",
          ops: [{ kind: "patch-slot", slotPath: badPath, rawTemplate: "hacked" }],
        }),
      });
      expect(protoRes.status).toBe(400);
      expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    }

    const badSchemaRes = await fetch(`${base}/api/slides/${encodeURIComponent(slideId)}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        origin: "human",
        ops: [{ kind: "patch-slot", slotPath: "heading", rawTemplate: "" }],
      }),
    });
    expect(badSchemaRes.status).toBe(400);

    // 4. BYOK SSRF guard
    for (const badUrl of [
      "http://169.254.169.254/latest/meta-data",
      "http://0.0.0.0:11434/v1",
      "http://[::]:11434/v1",
      "http://[fe80::1]/v1",
      "http://metadata.google.internal/computeMetadata/v1",
      "http://metadata.goog/v1",
      "https://user:pass@api.openai.com/v1",
      "file:///etc/passwd",
    ]) {
      expect(() => validateLlmBaseUrl(badUrl)).toThrow();
      const res = await generateDirectorScriptWithByok({
        provider: "custom-openai",
        baseUrl: badUrl,
        prompt: "Make a deck",
        contextSummary: "Empty",
      });
      expect(res.ok).toBe(false);
    }
    expect(validateLlmBaseUrl("http://127.0.0.1:11434/v1/")).toBe("http://127.0.0.1:11434/v1");
    expect(validateLlmBaseUrl("https://api.openai.com/v1")).toBe("https://api.openai.com/v1");

    // 5. MCP output path containment
    expect(() => resolveContainedOutputPath(tmp, "../escape.xlsx")).toThrow();
    expect(() => resolveContainedOutputPath(tmp, "/tmp/evil.pptx")).toThrow();
    expect(() => resolveContainedOutputPath(tmp, "C:\\evil.xlsx")).toThrow();
    expect(() => resolveContainedOutputPath(tmp, "sub/\0evil.xlsx")).toThrow();
    expect(resolveContainedOutputPath(tmp, "exports/v1.xlsx")).toBe(
      path.resolve(tmp, "exports", "v1.xlsx"),
    );
  });

  it("enforces Origin + X-Forma-Session unconditionally on Studio mutations and supports /api/revert -> /api/redo roundtrip", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-v052-csrf-"));
    tmpDirs.push(tmp);
    const server = await startStudioServer(tmp, 0);
    openServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const html = await (await fetch(base)).text();
    const sessionToken = /window\.__FORMA_SESSION__\s*=\s*"([^"]+)"/.exec(html)![1];

    // Missing X-Forma-Session even WITHOUT Origin header -> 403
    for (const [endpoint, body] of [
      ["/api/slides", { archetype: "two-column" }],
      ["/api/director", { prompt: "Add a slide", mode: "create" }],
      ["/api/sheets/combo", { comboId: "emerald-executive", preview: true }],
      ["/api/revert", {}],
    ] as const) {
      const noTok = await fetch(`${base}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(noTok.status).toBe(403);
    }

    // Untrusted Origin with valid X-Forma-Session -> 403
    const badOrigin = await fetch(`${base}/api/slides`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
        "X-Forma-Session": sessionToken,
      },
      body: JSON.stringify({ archetype: "two-column" }),
    });
    expect(badOrigin.status).toBe(403);

    // Valid loopback Origin + valid X-Forma-Session -> 200 and /api/revert <-> /api/redo roundtrip
    const authLoopback = {
      "Content-Type": "application/json",
      Origin: `http://127.0.0.1:${port}`,
      "X-Forma-Session": sessionToken,
    };
    const addRes = await fetch(`${base}/api/slides`, {
      method: "POST",
      headers: authLoopback,
      body: JSON.stringify({ archetype: "metric-cards" }),
    });
    expect(addRes.status).toBe(200);
    const afterAdd = (await addRes.json()) as {
      deck: { slides: Array<{ id: string }> };
      createdId: string;
    };
    const createdId = afterAdd.createdId;
    const countAfterAdd = afterAdd.deck.slides.length;

    const revRes = await fetch(`${base}/api/revert`, {
      method: "POST",
      headers: authLoopback,
    });
    expect(revRes.status).toBe(200);
    const revJson = (await revRes.json()) as {
      ok: boolean;
      redoDepth: number;
      deck: { slides: Array<{ id: string }> };
    };
    expect(revJson.ok).toBe(true);
    expect(revJson.redoDepth).toBe(1);
    expect(revJson.deck.slides.length).toBe(countAfterAdd - 1);

    const redoRes = await fetch(`${base}/api/redo`, {
      method: "POST",
      headers: authLoopback,
    });
    expect(redoRes.status).toBe(200);
    const redoJson = (await redoRes.json()) as {
      ok: boolean;
      redoDepth: number;
      deck: { slides: Array<{ id: string }> };
    };
    expect(redoJson.ok).toBe(true);
    expect(redoJson.redoDepth).toBe(0);
    expect(redoJson.deck.slides.length).toBe(countAfterAdd);
    expect(redoJson.deck.slides.some((s) => s.id === createdId)).toBe(true);
  });

  it("verifies zero unauthenticated mutating fetch() calls exist in apps/browser/src/", () => {
    const browserSrcDir = path.resolve(process.cwd(), "../apps/browser/src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(browserSrcDir);
    expect(files.length).toBeGreaterThan(3);

    for (const file of files) {
      if (file.endsWith(path.join("lib", "aiKeys.ts"))) continue;
      const src = fs.readFileSync(file, "utf-8");
      const rawFetchMatches = [...src.matchAll(/\bfetch\s*\(/g)];
      for (const m of rawFetchMatches) {
        const snippet = src.slice(m.index ?? 0, (m.index ?? 0) + 220);
        expect(snippet).not.toMatch(/method\s*:\s*["'](?:POST|PUT|PATCH|DELETE)["']/i);
      }
      // X-Forma-Api-Key / includeApiKey must only be used on /api/director and /api/sheets/director
      for (const m of src.matchAll(/includeApiKey\s*:\s*true/g)) {
        const before = src.slice(Math.max(0, (m.index ?? 0) - 120), m.index ?? 0);
        expect(before).toMatch(/\/api\/(?:sheets\/)?director/);
      }
    }
    expect(SUITE_CONTRACT).not.toMatch(/:\s*any\b|\bany\[\]/);
  });

  it("evaluates exact NPV and IRR formulas, surfaces #NUM!/#DIV/0!, and computes multi-column data-bars", () => {
    const grid: CellGrid = {
      cells: new Map<string, string | number | boolean | null>([
        ["Sheet1!A1", 100],
        ["Sheet1!B1", 200],
        ["Sheet1!C1", 300],
        ["Sheet1!D1", "=NPV(0.1, A1:C1)"],
        ["Sheet1!E1", "=NPV(-1, A1:C1)"],
        ["Sheet1!A2", -100],
        ["Sheet1!B2", 60],
        ["Sheet1!C2", 60],
        ["Sheet1!D2", "=IRR(A2:C2)"],
        ["Sheet1!E2", "=IRR(A1:C1)"],
      ]),
      definedNames: new Map(),
    };

    const evaluated = evaluateGrid(grid);
    const expectedNpv = 100 / 1.1 + 200 / 1.1 ** 2 + 300 / 1.1 ** 3;
    expect(Number(evaluated.cells["Sheet1!D1"])).toBeCloseTo(expectedNpv, 6);
    expect(evaluated.cells["Sheet1!E1"]).toBe("#DIV/0!");
    expect(Number(evaluated.cells["Sheet1!D2"])).toBeCloseTo(0.1306623863, 6);
    expect(evaluated.cells["Sheet1!E2"]).toBe("#NUM!");

    const wb: WorkbookSpec = {
      title: "Multi-Col Bars",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Data",
          mode: "native",
          lockedRanges: [],
          blocks: [
            {
              kind: "table",
              name: "Perf",
              columns: [
                { key: "name", label: "Name", type: "text", isRowKey: true },
                { key: "q1", label: "Q1", type: "integer" },
                { key: "q2", label: "Q2", type: "integer" },
              ],
              rows: [
                { name: "Alpha", q1: 25, q2: 50 },
                { name: "Beta", q1: 100, q2: 75 },
              ],
            },
            {
              kind: "conditionalRules",
              rules: [{ type: "data-bars", range: "B2:C3" }],
            },
          ],
        },
      ],
    };

    const live = evaluateWorkbookLive(wb, { accentColor: "#16A34A" });
    expect(live.dataBars["Data!B2"]?.pct).toBe(25);
    expect(live.dataBars["Data!B3"]?.pct).toBe(100);
    expect(live.dataBars["Data!C2"]?.pct).toBe(50);
    expect(live.dataBars["Data!C3"]?.pct).toBe(75);
  });

  it("enforces sheet-qualified lockedRanges, persists cellOverrides, splices exact row/col indices, and forwards oracle timeoutMs", async () => {
    const wb: WorkbookSpec = {
      title: "Mutate Hardening",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Summary",
          mode: "native",
          lockedRanges: ["Summary!B2:B2"],
          blocks: [
            {
              kind: "table",
              name: "Metrics",
              columns: [
                { key: "item", label: "Item", type: "text", isRowKey: true },
                { key: "val", label: "Value", type: "integer" },
                { key: "note", label: "Note", type: "text" },
              ],
              rows: [
                { item: "First", val: 10, note: "a" },
                { item: "Second", val: 20, note: "b" },
                { item: "Third", val: 30, note: "c" },
              ],
            },
          ],
        },
      ],
    };

    const compiled = compileWorkbook(wb);
    const layout = compiled.layouts.Summary;

    // 1. Sheet-qualified lockedRanges blocks set-cell (row 1 = 1-based row 2, col 1 = B -> B2)
    const lockedRes = applyWorkbookMutation(
      wb,
      { kind: "set-cell", tabId: "Summary", row: 1, col: 1, rawInput: "999" },
      { sheetLayout: layout },
    );
    expect(lockedRes.ok).toBe(false);
    expect(lockedRes.errorCode).toBe("LOCKED_RANGE");

    // 2. Non-table / non-assumption cell persists to cellOverrides
    const overrideRes = applyWorkbookMutation(
      wb,
      { kind: "set-cell", tabId: "Summary", row: 14, col: 4, rawInput: "42" },
      { sheetLayout: layout },
    );
    expect(overrideRes.ok).toBe(true);
    const sumSheet = overrideRes.workbook.sheets[0];
    expect(sumSheet.mode === "native" && sumSheet.cellOverrides?.E15).toBe(42);

    // 3. Index-accurate insert-rows & delete-rows (beyond locked B2)
    const tableBlk = layout.blocks.find((b) => b.kind === "table")!;
    expect(tableBlk.kind).toBe("table");
    const firstRow0 = tableBlk.kind === "table" ? tableBlk.firstDataRow - 1 : 0;
    const blockedShift = applyWorkbookMutation(
      wb,
      { kind: "insert-rows", tabId: "Summary", atRow: firstRow0, count: 1 },
      { sheetLayout: layout },
    );
    expect(blockedShift.ok).toBe(false);
    expect(blockedShift.errorCode).toBe("LOCKED_RANGE");

    const insRows = applyWorkbookMutation(
      wb,
      { kind: "insert-rows", tabId: "Summary", atRow: firstRow0 + 1, count: 2 },
      { sheetLayout: layout },
    );
    expect(insRows.ok).toBe(true);
    const insSheet = insRows.workbook.sheets[0];
    expect(insSheet.mode === "native" && insSheet.blocks[0].kind === "table" && insSheet.blocks[0].rows.length).toBe(5);
    expect(
      insSheet.mode === "native" &&
        insSheet.blocks[0].kind === "table" &&
        insSheet.blocks[0].rows.map((r) => r.item),
    ).toEqual(["First", "Row 2", "Row 3", "Second", "Third"]);

    const delRows = applyWorkbookMutation(
      insRows.workbook,
      { kind: "delete-rows", tabId: "Summary", atRow: firstRow0 + 1, count: 2 },
      { sheetLayout: compileWorkbook(insRows.workbook).layouts.Summary },
    );
    expect(delRows.ok).toBe(true);
    const delSheet = delRows.workbook.sheets[0];
    expect(
      delSheet.mode === "native" &&
        delSheet.blocks[0].kind === "table" &&
        delSheet.blocks[0].rows.map((r) => r.item),
    ).toEqual(["First", "Second", "Third"]);

    // Index-accurate insert-cols & delete-cols (beyond locked col B -> atCol=2 = col C)
    const insCols = applyWorkbookMutation(
      wb,
      { kind: "insert-cols", tabId: "Summary", atCol: 2, count: 1 },
      { sheetLayout: layout },
    );
    expect(insCols.ok).toBe(true);
    const insColSheet = insCols.workbook.sheets[0];
    expect(
      insColSheet.mode === "native" &&
        insColSheet.blocks[0].kind === "table" &&
        insColSheet.blocks[0].columns.map((c) => c.key),
    ).toEqual(["item", "val", "col_4", "note"]);

    const delCols = applyWorkbookMutation(
      insCols.workbook,
      { kind: "delete-cols", tabId: "Summary", atCol: 2, count: 1 },
      { sheetLayout: compileWorkbook(insCols.workbook).layouts.Summary },
    );
    expect(delCols.ok).toBe(true);
    const delColSheet = delCols.workbook.sheets[0];
    expect(
      delColSheet.mode === "native" &&
        delColSheet.blocks[0].kind === "table" &&
        delColSheet.blocks[0].columns.map((c) => c.key),
    ).toEqual(["item", "val", "note"]);

    // 4. GridCraftCliSheetAdapter forwards timeoutMs to runner
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-v052-adapt-"));
    tmpDirs.push(tmp);
    const fakeBin = path.join(tmp, "forma-sheets-cli.exe");
    fs.writeFileSync(fakeBin, "stub");
    const seenTimeouts: Array<number | undefined> = [];
    const adapter = new GridCraftCliSheetAdapter(fakeBin, async (_bin, args, opts) => {
      seenTimeouts.push(opts?.timeoutMs);
      if (args[0] === "run") {
        const outIdx = args.indexOf("--out");
        if (outIdx >= 0) fs.writeFileSync(args[outIdx + 1], "xlsx-stub");
      }
      return { stdout: JSON.stringify({ errors: [], cells: {} }), stderr: "" };
    });
    await adapter.runBatch([], path.join(tmp, "out.xlsx"), { timeoutMs: 12345 });
    expect(seenTimeouts).toEqual([12345, 12345]);
  });
});
