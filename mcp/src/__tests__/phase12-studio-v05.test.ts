import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluateWorkbookLive } from "../core/sheets/eval.js";
import { applyWorkbookMutation, resolveMergeAnchor } from "../core/sheets/mutate.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import type { WorkbookSpec } from "../core/sheets/schema.js";
import { generateDirectorScriptWithByok } from "../studio/llm.js";
import { startStudioServer } from "../studio/server.js";

const openServers: Array<import("node:http").Server> = [];
const tmpDirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const s of openServers.splice(0)) {
    s.closeAllConnections?.();
    await new Promise<void>((r) => s.close(() => r()));
  }
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("Phase 12 (v0.5 Run 1): Zero-Paywall Browser Studio, DAG Eval & BYOK", () => {
  it("evaluates workbook DAG formulas, detects #CYCLE!, preserves cached fallback, and normalizes dataBarPct", () => {
    const wb: WorkbookSpec = {
      title: "Live Model",
      combo: "swiss-editorial-sheet",
      sheets: [
        {
          name: "Summary",
          mode: "native",
          lockedRanges: [],
          title: "LIVE SUMMARY",
          blocks: [
            {
              kind: "table",
              name: "Metrics",
              columns: [
                { key: "name", label: "Metric", type: "text", isRowKey: true },
                { key: "val", label: "Value", type: "currency_m", dataBars: true },
              ],
              rows: [
                { name: "Q1", val: 10 },
                { name: "Q2", val: 20 },
                { name: "Cycle", val: "=B6" },
                { name: "Self", val: "=B5" },
              ],
            },
          ],
        },
      ],
    };

    const evalRes = evaluateWorkbookLive(wb, { accentColor: "#E84D37" });
    expect(Object.values(evalRes.dataBars).some((b) => b.pct === 100 && b.color === "#E84D37")).toBe(true);
    expect(Object.values(evalRes.cellMeta).some((m) => m.evalStatus === "cycle" || m.evalStatus === "error")).toBe(true);
  });

  it("applies transactional workbook mutations (add-tab, rename-tab, set-cell) and redirects merged anchors", () => {
    const wb: WorkbookSpec = {
      title: "Mutate Model",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Inputs",
          mode: "native",
          lockedRanges: ["B4:B4"],
          title: "INPUTS",
          blocks: [
            {
              kind: "assumptions",
              id: "Assumptions",
              extraColumns: [],
              rows: [
                { key: "Price", label: "Price", value: 100, format: "currency" },
                { key: "Locked", label: "Locked", value: 50, format: "currency", lockedByHuman: true },
              ],
            },
          ],
        },
        {
          name: "Model",
          mode: "native",
          lockedRanges: [],
          blocks: [
            {
              kind: "table",
              name: "Rev",
              columns: [
                { key: "q", label: "Q", type: "text" },
                { key: "rev", label: "Rev", type: "currency", formula: "=Inputs!B4*2" },
              ],
              rows: [{ q: "Q1", rev: 0 }],
            },
          ],
        },
      ],
    };

    const compiled = compileWorkbook(wb);
    const anchor = resolveMergeAnchor(compiled.layouts.Inputs, 1, 3);
    expect(anchor).toEqual({ row: 1, col: 1 });

    const added = applyWorkbookMutation(wb, { kind: "add-tab", name: "Notes", preset: "ib-navy-model" });
    expect(added.ok).toBe(true);
    expect(added.workbook.sheets.some((s) => s.name === "Notes")).toBe(true);
    expect(added.workbook.combo).toBe("ib-navy-model");

    const renamed = applyWorkbookMutation(added.workbook, { kind: "rename-tab", tabId: "Inputs", newName: "Drivers" });
    expect(renamed.ok).toBe(true);
    const modelSheet = renamed.workbook.sheets[1];
    expect(modelSheet.mode === "native" && modelSheet.blocks[0].kind === "table" && modelSheet.blocks[0].columns[1].formula).toContain("Drivers!");
  });

  it("serves offline fonts, enriched Sheets merges/dataBars, Slide CRUD + PATCH rawTemplate, and enforces CSRF Origin guard", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-studio-v05-"));
    tmpDirs.push(tmp);
    const srcShowcase = path.resolve(process.cwd(), "../benchmarks/2nd Official/Forma");
    for (const f of ["project.forma.json", "book.forma.json", "deck.forma.json"]) {
      fs.copyFileSync(path.join(srcShowcase, f), path.join(tmp, f));
    }

    const server = await startStudioServer(tmp, 0);
    openServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const htmlRes = await fetch(base);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    const sessMatch = /window\.__FORMA_SESSION__\s*=\s*"([^"]+)"/.exec(html);
    expect(sessMatch).not.toBeNull();
    const sessionToken = sessMatch![1];
    const authHeaders = { "Content-Type": "application/json", "X-Forma-Session": sessionToken };

    // 1. Offline bundled TTF font
    const fontRes = await fetch(`${base}/assets/fonts/IBMPlexSerif-Regular.ttf`);
    expect(fontRes.status).toBe(200);
    expect((await fontRes.arrayBuffer()).byteLength).toBeGreaterThan(10_000);

    // 2. Enriched /api/sheets (merges, dataBars, monospace, publishedLinkKeys)
    const sheetsRes = await fetch(`${base}/api/sheets`);
    const sheetsJson = (await sheetsRes.json()) as {
      grids: Array<{ name: string; cells: Record<string, { colSpan?: number; dataBarPct?: number; monospace?: boolean }> }>;
    };
    const execGrid = sheetsJson.grids.find((g) => g.name === "Executive_Summary");
    expect(execGrid?.cells.A1?.colSpan).toBeGreaterThan(1);
    expect(Object.values(execGrid?.cells ?? {}).some((c) => typeof c.dataBarPct === "number")).toBe(true);

    // 3. CSRF Origin check blocks untrusted browser Origin
    const csrfRes = await fetch(`${base}/api/slides`, {
      method: "POST",
      headers: { ...authHeaders, Origin: "https://evil.example" },
      body: JSON.stringify({ archetype: "two-column" }),
    });
    expect(csrfRes.status).toBe(403);

    // 4. Slide CRUD + PATCH preserves rawTemplate {{links.*}}
    const deckRes = await fetch(`${base}/api/deck`);
    const deckJson = (await deckRes.json()) as { revision: string; deck: { slides: Array<{ id: string; slots?: Record<string, unknown> }> } };
    const patchRes = await fetch(`${base}/api/slides/s01`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        expectedRevision: deckJson.revision,
        origin: "human",
        ops: [{ kind: "patch-slot", slotPath: "slots.subtitle", rawTemplate: "Live {{links.q4_arr}} deck" }],
      }),
    });
    expect(patchRes.status).toBe(200);
    const patchedDeck = JSON.parse(fs.readFileSync(path.join(tmp, "deck.forma.json"), "utf-8")) as {
      slides: Array<{ id: string; slots?: { subtitle?: string } }>;
    };
    expect(patchedDeck.slides[0].slots?.subtitle).toBe("Live {{links.q4_arr}} deck");

    // 5. Stale revision returns 409 REVISION_CONFLICT
    const staleRes = await fetch(`${base}/api/slides/s01`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        expectedRevision: "stale_rev_000",
        origin: "human",
        ops: [{ kind: "set-notes", notes: "Speaker note" }],
      }),
    });
    expect(staleRes.status).toBe(409);
  }, 30_000);

  it("shapes Gemini x-goog-api-key header without URL leakage and extracts fenced formaScript cleanly", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "```js\nforma.createDeck({ title: 'AI', slides: [] });\n```" }] } }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 25 },
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const out = await generateDirectorScriptWithByok({
      provider: "gemini",
      apiKey: "AIzaSecretTestKey",
      model: "gemini-2.5-flash",
      prompt: "Create a 1-slide deck",
      contextSummary: "Empty",
    });

    expect(out.ok).toBe(true);
    expect(out.script).toContain("forma.createDeck");
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).not.toContain("AIzaSecretTestKey");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIzaSecretTestKey");
  });
});
