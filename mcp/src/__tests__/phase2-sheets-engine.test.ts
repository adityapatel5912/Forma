import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  createSheetEngineAdapter,
  ExcelJsSheetAdapter,
  GridCraftCliSheetAdapter,
  type CliRunner,
} from "../core/sheets/adapter.js";
import {
  parseCheckJson,
  serializeBatch,
  hasExcelErrors,
  type SheetCommand,
} from "../core/sheets/commands.js";

const MODEL: SheetCommand[] = [
  { op: "sheet.add", name: "Assumptions" },
  { op: "sheet.add", name: "Summary" },
  { op: "cell.set", sheet: "Assumptions", cell: "B2", value: 0.18, numberFormat: "0.0%" },
  { op: "range.setValues", sheet: "Summary", range: "A1:B4", values: [["Quarter", "ARR"], ["Q1", 1.8], ["Q2", 2.4], ["Q3", 3.1]] },
  { op: "cell.set", sheet: "Summary", cell: "B5", formula: "=SUM(B2:B4)", value: 7.3, numberFormat: '$#,##0.0"M"' },
  { op: "home.bold", sheet: "Summary", range: "A1:B1" },
  { op: "home.numberFormat", sheet: "Summary", range: "B2:B5", format: '$#,##0.0"M"' },
  { op: "insert.chart", sheet: "Summary", type: "column", title: "ARR by Quarter", categories: ["Q1", "Q2", "Q3"], series: [{ name: "ARR", values: [1.8, 2.4, 3.1] }], anchor: "D2" },
  { op: "view.freezePanes", sheet: "Summary", cell: "B2" },
  { op: "page.setup", sheet: "Summary", orientation: "landscape", fitToWidth: 1, hideGridlines: true },
  { op: "column.width", sheet: "Summary", column: "B", width: 14 },
];

describe("Phase 2: Forma Sheets Engine Adapter", () => {
  it("serialises a deterministic single-batch JSONL script", () => {
    const a = serializeBatch(MODEL);
    const b = serializeBatch([...MODEL]);
    expect(a).toBe(b);

    const lines = a.trim().split("\n");
    expect(lines).toHaveLength(MODEL.length);
    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
    // Key order must be canonical so the same model is byte-identical.
    expect(lines[0].startsWith('{"name":"Assumptions","op":"sheet.add"}')).toBe(true);
  });

  it("parses check --json and surfaces Excel error literals", () => {
    const flat = parseCheckJson('{"Summary!B5":7.3,"Summary!B2":1.8}');
    expect(flat.errors).toEqual([]);
    expect(flat.cells["Summary!B5"]).toBe(7.3);

    const wrapped = parseCheckJson('{"errors":[],"cells":{"Summary!B5":7.3}}');
    expect(wrapped.cells["Summary!B5"]).toBe(7.3);

    const broken = parseCheckJson('{"cells":{"Summary!B5":"#REF!"}}');
    expect(broken.errors.some((e) => e.includes("#REF!"))).toBe(true);
    expect(hasExcelErrors(broken.cells)).toBe(true);

    const notJson = parseCheckJson("panic: something went wrong");
    expect(notJson.errors.length).toBe(1);
    expect(notJson.errors[0]).toContain("non-JSON");
  });

  it("drives the CLI in ONE batch call and verifies with check --json", async () => {
    const calls: Array<{ binary: string; args: string[] }> = [];
    let scriptContents = "";

    const runner: CliRunner = async (binary, args) => {
      calls.push({ binary, args });

      if (args[0] === "run") {
        const scriptPath = args[args.indexOf("--script") + 1];
        scriptContents = fs.readFileSync(scriptPath, "utf-8");
        const outPath = args[args.indexOf("--out") + 1];
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, Buffer.from("PK\x03\x04fake-workbook"));
        return { stdout: "", stderr: "" };
      }
      if (args[0] === "check") {
        return {
          stdout: JSON.stringify({ errors: [], cells: { "Summary!B5": 7.3 } }),
          stderr: "",
        };
      }
      throw new Error(`unexpected command ${args[0]}`);
    };

    const adapter = new GridCraftCliSheetAdapter("C:/fake/forma-sheets-cli.exe", runner);
    const result = await adapter.runBatch(MODEL, undefined, { print: "Summary!A1:H30" });

    // Exactly two process launches: one batch run + one verification read.
    expect(calls).toHaveLength(2);
    expect(calls[0].args[0]).toBe("run");
    expect(calls[0].args).toContain("--script");
    expect(calls[0].args).toContain("--out");
    expect(calls[0].args).toContain("--print");
    expect(calls[1].args[0]).toBe("check");
    expect(calls[1].args).toContain("--json");

    // The whole model must travel in a single script, not per-cell spawns.
    expect(scriptContents.trim().split("\n")).toHaveLength(MODEL.length);
    expect(scriptContents).toContain('"op":"insert.chart"');

    expect(result.ok).toBe(true);
    expect(result.verifiedBy).toBe("forma-sheets-cli");
    expect(result.cells["Summary!B5"]).toBe(7.3);
    expect(result.nativeCharts).toBe(1);
    expect(result.buffer.length).toBeGreaterThan(0);
  });

  it("fails when the oracle reports a formula error", async () => {
    const runner: CliRunner = async (_binary, args) => {
      if (args[0] === "run") {
        const outPath = args[args.indexOf("--out") + 1];
        fs.writeFileSync(outPath, Buffer.from("PK\x03\x04fake"));
        return { stdout: "", stderr: "" };
      }
      return { stdout: JSON.stringify({ cells: { "Summary!B5": "#DIV/0!" } }), stderr: "" };
    };

    const adapter = new GridCraftCliSheetAdapter("C:/fake/forma-sheets-cli.exe", runner);
    const result = await adapter.runBatch(MODEL);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes("#DIV/0!"))).toBe(true);
  });

  it("evaluates an expression through the CLI", async () => {
    const runner: CliRunner = async (_binary, args) => {
      expect(args[0]).toBe("eval");
      return { stdout: "6\n", stderr: "" };
    };
    const adapter = new GridCraftCliSheetAdapter("C:/fake/forma-sheets-cli.exe", runner);
    expect(await adapter.eval("=SUM(1,2,3)")).toBe(6);
  });

  it("produces a valid .xlsx with live formulas and cached values via the MIT fallback", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-sheets-fallback-"));
    try {
      const outPath = path.join(tmp, "model.xlsx");
      const adapter = new ExcelJsSheetAdapter();
      const result = await adapter.runBatch(MODEL, outPath);

      expect(result.ok).toBe(true);
      expect(result.verifiedBy).toBe("static-fallback");
      expect(result.nativeCharts).toBe(1);
      expect(result.warnings.some((w) => w.includes("Native chart"))).toBe(false);

      // A real, openable workbook with native OOXML chart + drawing parts.
      const files = unzipSync(result.buffer);
      expect(Object.keys(files).some((k) => k.endsWith("xl/workbook.xml"))).toBe(true);
      expect(files["xl/charts/chart1.xml"]).toBeDefined();
      expect(files["xl/drawings/drawing1.xml"]).toBeDefined();
      expect(files["xl/drawings/_rels/drawing1.xml.rels"]).toBeDefined();

      const sheet2Xml = new TextDecoder("utf-8").decode(files["xl/worksheets/sheet2.xml"]);
      const drawingPos = sheet2Xml.indexOf("<drawing ");
      expect(drawingPos).toBeGreaterThan(-1);
      for (const forbiddenBefore of [
        "<legacyDrawing",
        "<legacyDrawingHF",
        "<drawingHF",
        "<picture",
        "<oleObjects",
        "<controls",
        "<webPublishItems",
        "<tableParts",
        "<extLst",
      ]) {
        const tagPos = sheet2Xml.indexOf(forbiddenBefore);
        if (tagPos !== -1) {
          expect(drawingPos).toBeLessThan(tagPos);
        }
      }

      // Live formula, cached value, and ZERO "chart:" text fallbacks.
      const wb = new ExcelJS.Workbook();
      const workbookBytes = Buffer.from(result.buffer) as unknown as Parameters<
        typeof wb.xlsx.load
      >[0];
      await wb.xlsx.load(workbookBytes);
      const summary = wb.getWorksheet("Summary");
      expect(summary).toBeDefined();
      for (const ws of wb.worksheets) {
        ws.eachRow((row) => {
          row.eachCell((cell) => {
            if (typeof cell.value === "string") {
              expect(cell.value.startsWith("chart:")).toBe(false);
            }
          });
        });
      }
      const total = summary!.getCell("B5").value as { formula?: string; result?: number };
      expect(total.formula).toBe("SUM(B2:B4)");
      expect(total.result).toBe(7.3);

      // Formatting, freeze panes and print setup survive.
      expect(summary!.getCell("A1").font?.bold).toBe(true);
      expect(summary!.getCell("B5").numFmt).toBe('$#,##0.0"M"');
      expect(summary!.views?.[0]?.state).toBe("frozen");
      expect(summary!.getColumn("B").width).toBe(14);

      // Assumptions sheet keeps the raw input.
      expect(wb.getWorksheet("Assumptions")!.getCell("B2").value).toBe(0.18);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("falls back cleanly when the binary is absent and prefers the oracle when present", async () => {
    expect(createSheetEngineAdapter({ forceFallback: true }).name).toBe("exceljs-fallback");

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-sheets-bin-"));
    try {
      const fakeBinary = path.join(tmp, "forma-sheets-cli.exe");
      fs.writeFileSync(fakeBinary, "not-really-a-binary");
      const adapter = createSheetEngineAdapter({ binaryPath: fakeBinary });
      expect(adapter.name).toBe("forma-sheets-cli");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
