import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ExcelJsSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { injectNativeCharts, insertDrawingElement } from "../core/sheets/ooxml-charts.js";
import { createDefaultWorkbook, WorkbookSpecSchema } from "../core/sheets/schema.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

describe("Phase 2 (v0.3.1): Host-Side Native OOXML Excel Chart Writer & Audit", () => {
  it("injects native Excel chart + drawing parts, live <c:f> refs, <c:numCache>, and strict worksheet child order", async () => {
    const script = `
      const rep = forma.sheets.createWorkbook({
        title: "Native Chart Test",
        combo: "emerald-executive",
        sheets: [
          {
            name: "Assumptions",
            blocks: [
              {
                id: "Assumptions",
                kind: "assumptions",
                rows: [
                  { key: "StartARR", label: "Start ARR", value: 4.8, format: "currency_m", formulaName: "StartARR" },
                  { key: "Growth", label: "Growth", value: 0.25, format: "percent", formulaName: "Growth" }
                ]
              }
            ]
          },
          {
            name: "ARR_Model",
            blocks: [
              {
                id: "QuarterlyARR",
                kind: "table",
                name: "QuarterlyARR",
                columns: [
                  { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                  { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                  { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*(1+@Assumptions.Growth),2)" }
                ],
                rows: [
                  { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartARR" },
                  { quarter: "2026 Q2", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q1\\"]" },
                  { quarter: "2026 Q3", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q2\\"]" }
                ],
                summaryRow: { label: "Total", ops: { ending_arr: "AVERAGE" } }
              },
              {
                kind: "chart",
                type: "column",
                title: "Quarterly Ending ARR",
                source: "@QuarterlyARR.(quarter,ending_arr)[header:*]"
              },
              {
                kind: "chart",
                type: "line",
                title: "ARR Trend Line",
                source: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]"
              }
            ]
          }
        ]
      });
      return rep;
    `;

    const execRes = await executeFormaScript(script, createDefaultDeck("Empty"), {}, {
      workbook: createDefaultWorkbook("Empty"),
    });
    expect(execRes.ok).toBe(true);
    expect(execRes.audit).toBeDefined();
    expect(execRes.audit!.sheets.ok).toBe(true);
    expect(execRes.audit!.sheets.chartCount).toBe(2);
    expect(execRes.audit!.errors).toHaveLength(0);

    const wbSpec = WorkbookSpecSchema.parse(execRes.workbook);
    const compiled = compileWorkbook(wbSpec);
    expect(compiled.ok).toBe(true);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-ooxml-charts-"));
    try {
      const outPath = path.join(tmp, "charts.xlsx");
      const adapter = new ExcelJsSheetAdapter();
      const batch = await adapter.runBatch(compiled.commands, outPath, { comboId: wbSpec.combo });

      expect(batch.ok).toBe(true);
      expect(batch.nativeCharts).toBe(2);
      expect(batch.warnings.some((w) => w.includes("Native chart"))).toBe(false);

      const files = unzipSync(batch.buffer);
      expect(files["xl/charts/chart1.xml"]).toBeDefined();
      expect(files["xl/charts/chart2.xml"]).toBeDefined();
      expect(files["xl/drawings/drawing1.xml"]).toBeDefined();
      expect(files["xl/drawings/_rels/drawing1.xml.rels"]).toBeDefined();

      const contentTypes = decodeUtf8(files["[Content_Types].xml"]);
      expect(contentTypes).toContain('PartName="/xl/charts/chart1.xml"');
      expect(contentTypes).toContain('PartName="/xl/charts/chart2.xml"');
      expect(contentTypes).toContain('PartName="/xl/drawings/drawing1.xml"');

      const chart1Xml = decodeUtf8(files["xl/charts/chart1.xml"]);
      expect(chart1Xml).toContain("<c:barChart>");
      expect(chart1Xml).toContain("<c:f>");
      expect(chart1Xml).toContain("ARR_Model!");
      expect(chart1Xml).toContain("<c:strCache>");
      expect(chart1Xml).toContain("<c:numCache>");
      // Verified evaluated ending ARR for Q1 (4.8 * 1.25 = 6)
      expect(chart1Xml).toContain("<c:v>6</c:v>");

      const chart2Xml = decodeUtf8(files["xl/charts/chart2.xml"]);
      expect(chart2Xml).toContain("<c:lineChart>");

      const sheet2Xml = decodeUtf8(files["xl/worksheets/sheet2.xml"]);
      const drawingPos = sheet2Xml.indexOf("<drawing ");
      expect(drawingPos).toBeGreaterThan(-1);
      expect(sheet2Xml).toContain('xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
      for (const postTag of ["<legacyDrawing", "<tableParts", "<extLst"]) {
        const idx = sheet2Xml.indexOf(postTag);
        if (idx !== -1) expect(drawingPos).toBeLessThan(idx);
      }

      // Verify ExcelJS loads cleanly and ZERO cells hold "chart:" placeholders
      const excelWb = new ExcelJS.Workbook();
      await excelWb.xlsx.load(Buffer.from(batch.buffer) as unknown as Parameters<typeof excelWb.xlsx.load>[0]);
      for (const ws of excelWb.worksheets) {
        ws.eachRow((row) => {
          row.eachCell((cell) => {
            if (typeof cell.value === "string") {
              expect(cell.value.startsWith("chart:")).toBe(false);
            }
          });
        });
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("places <drawing> before tableParts/extLst and fails loudly on missing worksheet targets", () => {
    const sampleXml =
      '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/><tableParts count="1"/><extLst/></worksheet>';
    const patched = insertDrawingElement(sampleXml, "rId9");
    expect(patched.indexOf('<drawing r:id="rId9"/>')).toBeLessThan(patched.indexOf("<tableParts"));
    expect(patched).toContain('xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');

    expect(() =>
      injectNativeCharts(new Uint8Array([0x50, 0x4b]), {
        charts: [
          {
            sheet: "GhostTab",
            type: "bar",
            categories: ["A", "B"],
            series: [{ name: "S", values: [1, 2] }],
            anchor: "E2",
          },
        ],
      }),
    ).toThrow();
  });

  it("targets Ending ARR for data labels instead of Begin ARR and emits non-zero xdr:xfrm extents", async () => {
    const adapter = new ExcelJsSheetAdapter();
    const res = await adapter.runBatch([
      { op: "sheet.add", name: "ARR_Model" },
      { op: "cell.set", sheet: "ARR_Model", cell: "A1", value: "Quarter" },
      { op: "cell.set", sheet: "ARR_Model", cell: "B1", value: "Begin ARR" },
      { op: "cell.set", sheet: "ARR_Model", cell: "C1", value: "Net New ARR" },
      { op: "cell.set", sheet: "ARR_Model", cell: "D1", value: "Ending ARR" },
      { op: "cell.set", sheet: "ARR_Model", cell: "A2", value: "2026 Q1" },
      { op: "cell.set", sheet: "ARR_Model", cell: "B2", value: 4.8 },
      { op: "cell.set", sheet: "ARR_Model", cell: "C2", value: 1.2 },
      { op: "cell.set", sheet: "ARR_Model", cell: "D2", value: 6.0 },
      {
        op: "insert.chart",
        sheet: "ARR_Model",
        type: "column",
        title: "Quarterly Ending ARR",
        anchor: "J2",
        categories: ["2026 Q1"],
        categoriesRef: "ARR_Model!$A$2:$A$2",
        seriesNameRefs: ["ARR_Model!$B$1", "ARR_Model!$C$1", "ARR_Model!$D$1"],
        seriesRefs: ["ARR_Model!$B$2:$B$2", "ARR_Model!$C$2:$C$2", "ARR_Model!$D$2:$D$2"],
        series: [
          { name: "Begin ARR", values: [4.8] },
          { name: "Net New ARR", values: [1.2] },
          { name: "Ending ARR", values: [6.0] },
        ],
      },
    ]);
    expect(res.ok).toBe(true);
    const files = unzipSync(res.buffer);
    const chartXml = decodeUtf8(files["xl/charts/chart1.xml"]);
    const sers = [...chartXml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map((m) => m[0]);
    expect(sers).toHaveLength(3);
    expect(sers[0]).not.toContain("<c:dLbls>");
    expect(sers[1]).not.toContain("<c:dLbls>");
    expect(sers[2]).toContain("Ending ARR");
    expect(sers[2]).toContain('<c:showVal val="1"/>');

    const drawingXml = decodeUtf8(files["xl/drawings/drawing1.xml"]);
    const extMatch = /<xdr:xfrm><a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/><\/xdr:xfrm>/.exec(
      drawingXml,
    );
    expect(extMatch).not.toBeNull();
    expect(Number(extMatch![3])).toBeGreaterThan(0);
    expect(Number(extMatch![4])).toBeGreaterThan(0);
  });
});
