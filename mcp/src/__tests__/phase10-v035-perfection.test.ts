import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { validateChartDLblsSchema } from "../core/shared/ooxml-chart-labels.js";
import { createProjectManifest } from "../core/shared/project.js";
import { ExcelJsSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { normalizeWorkbookInput } from "../core/sheets/normalizer.js";
import { auditXlsxChartData } from "../core/sheets/ooxml-charts.js";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { auditPptxSlideTextContrast } from "../core/slides/contrast.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { estimateContractTokens, SUITE_CONTRACT } from "../mcp/contracts.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function uniqueMatches(xml: string, re: RegExp): string[] {
  const out = new Set<string>();
  for (const m of xml.matchAll(re)) {
    if (m[1]) out.add(m[1]);
  }
  return [...out];
}

function buildPerfectionTurn1Script(): string {
  return `
forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
forma.sheets.createWorkbook({
  title: "Acme Cloud Series B Model",
  combo: "emerald-executive",
  fontFamily: "Inter",
  sheets: [
    {
      name: "Assumptions",
      title: "ACME CLOUD — ASSUMPTIONS",
      freeze: "A4",
      blocks: [
        {
          kind: "assumptions",
          id: "Assumptions",
          rows: [
            { key: "StartingARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "Assump_StartingARR" },
            { key: "GrossMargin", label: "Gross Margin", value: 0.82, unit: "%", format: "percent", formulaName: "Assump_GrossMargin" },
            { key: "NRR", label: "Net Dollar Retention", value: 1.24, unit: "%", format: "percent", formulaName: "Assump_NRR" },
            { key: "OpexRatio", label: "Opex % of Revenue", value: 0.45, unit: "%", format: "percent", formulaName: "Assump_OpexRatio" },
            { key: "GrowthDriver", label: "Quarterly Growth Driver", value: 0.25, unit: "%", format: "percent", formulaName: "Assump_GrowthDriver" }
          ]
        }
      ]
    },
    {
      name: "ARR_Model",
      title: "ACME CLOUD — SERIES B ARR MODEL",
      subtitle: "Q1 2026 -> Q2 2027 | Live Formula Schedule",
      freeze: "B4",
      fitToWidth: 1,
      fitToHeight: false,
      blocks: [
        {
          kind: "table",
          name: "QuarterlyARR",
          columns: [
            { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
            { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
            { key: "net_new_arr", label: "Net New ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*@Assumptions.GrowthDriver,2)" },
            { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr+@this.net_new_arr,2)" },
            { key: "gross_profit", label: "Gross Profit", type: "currency_m", formula: "=ROUND(@this.ending_arr*@Assumptions.GrossMargin,2)" },
            { key: "opex", label: "Opex", type: "currency_m", formula: "=ROUND(@this.ending_arr*@Assumptions.OpexRatio,2)" },
            { key: "op_income", label: "Op Income", type: "currency_m", formula: "=ROUND(@this.gross_profit-@this.opex,2)" },
            { key: "op_margin", label: "Op Margin", type: "percent", formula: "=IFERROR(@this.op_income/@this.ending_arr,0)" }
          ],
          rows: [
            { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartingARR" },
            { quarter: "2026 Q2", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q1\\"]" },
            { quarter: "2026 Q3", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q2\\"]" },
            { quarter: "2026 Q4", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q3\\"]" },
            { quarter: "2027 Q1", begin_arr: "=@QuarterlyARR.ending_arr[\\"2026 Q4\\"]" },
            { quarter: "2027 Q2", begin_arr: "=@QuarterlyARR.ending_arr[\\"2027 Q1\\"]" }
          ],
          summaryRow: {
            label: "Total / Avg",
            ops: {
              begin_arr: "AVERAGE",
              net_new_arr: "SUM",
              ending_arr: "SUM",
              gross_profit: "SUM",
              opex: "SUM",
              op_income: "SUM",
              op_margin: { op: "RATIO", numerator: "op_income", denominator: "ending_arr" }
            }
          }
        },
        {
          kind: "chart",
          type: "column",
          title: "Quarterly Ending ARR ($M)",
          source: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]",
          anchor: { col: "J", row: 2, widthCols: 10, heightRows: 15 }
        }
      ]
    },
    {
      name: "Executive_Summary",
      title: "ACME CLOUD — EXECUTIVE SUMMARY",
      hideGridlines: true,
      fitToWidth: 1,
      fitToHeight: false,
      blocks: [
        {
          kind: "kpi-banner",
          items: [
            { label: "Q4 Ending ARR", formula: "=@QuarterlyARR.ending_arr[\\"2026 Q4\\"]", format: "currency_m" },
            { label: "Gross Margin", formula: "=@Assumptions.GrossMargin", format: "percent" },
            { label: "2027 Q2 ARR", formula: "=@QuarterlyARR.ending_arr[\\"2027 Q2\\"]", format: "currency_m" }
          ]
        },
        {
          kind: "table",
          name: "UnitEconomics",
          columns: [
            { key: "metric", label: "Metric", type: "text", isRowKey: true },
            { key: "q4_2026", label: "2026 Q4", type: "currency_m" },
            { key: "q2_2027", label: "2027 Q2", type: "currency_m" },
            { key: "delta", label: "Delta", type: "currency_m", formula: "=@this.q2_2027-@this.q4_2026" },
            { key: "growth_pct", label: "Growth %", type: "percent", formula: "=IFERROR(@this.delta/@this.q4_2026,0)" }
          ],
          rows: [
            { metric: "Ending ARR", q4_2026: "=@QuarterlyARR.ending_arr[\\"2026 Q4\\"]", q2_2027: "=@QuarterlyARR.ending_arr[\\"2027 Q2\\"]" },
            { metric: "Gross Profit", q4_2026: "=@QuarterlyARR.gross_profit[\\"2026 Q4\\"]", q2_2027: "=@QuarterlyARR.gross_profit[\\"2027 Q2\\"]" },
            { metric: "Operating Income", q4_2026: "=@QuarterlyARR.op_income[\\"2026 Q4\\"]", q2_2027: "=@QuarterlyARR.op_income[\\"2027 Q2\\"]" }
          ],
          summaryRow: {
            label: "Total / Avg",
            ops: {
              q4_2026: "SUM",
              q2_2027: "SUM",
              delta: "SUM",
              growth_pct: { op: "RATIO", numerator: "delta", denominator: "q4_2026" }
            }
          }
        },
        {
          kind: "chart",
          type: "line",
          title: "Unit Economics Trajectory ($M)",
          source: "@UnitEconomics.(metric,q4_2026,q2_2027)[header:*]",
          anchor: { col: "H", row: 2, widthCols: 10, heightRows: 15 }
        }
      ]
    }
  ]
});
forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: "@QuarterlyARR.ending_arr[\\"2026 Q4\\"]", formatType: "currency_m" });
forma.links.publishScalar("q4_opinc", { sheet: "ARR_Model", cell: "@QuarterlyARR.op_income[\\"2026 Q4\\"]", formatType: "currency_m" });
forma.links.publishScalar("gm", { sheet: "Assumptions", cell: "@Assumptions.GrossMargin", formatType: "percent" });
forma.links.publishScalar("nrr", { sheet: "Assumptions", cell: "@Assumptions.NRR", formatType: "percent" });
forma.links.publishScalar("arr_2027_q2", { sheet: "ARR_Model", cell: "@QuarterlyARR.ending_arr[\\"2027 Q2\\"]", formatType: "currency_m" });
forma.links.publishSeries("arr_trajectory", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,ending_arr)[header:*]", numberFormat: "currency_m" });
forma.createDeck({
  title: "Acme Cloud Series B Investor Deck",
  combo: "swiss-keynote",
  styleVersion: "editorial",
  themeOverrides: {
    fontFamily: "Inter",
    fontFamilyDisplay: "Inter Tight",
    fontFamilyMono: "IBM Plex Mono",
    colors: { background: "#FAF9F6", surface: "#FFFFFF", accent: "#E84D37", textPrimary: "#111214" },
    typeScalePt: { display: 112, heading: 40, kpi: 44 }
  },
  slides: [
    {
      id: "s01",
      archetype: "title",
      slots: {
        eyebrow: "01 / COVER",
        title: "Acme Cloud Series B",
        subtitle: "Q4 Exit ARR {{links.q4_arr}} at {{links.nrr}} Net Dollar Retention",
        footer: "ACME CLOUD  /  SERIES B"
      }
    },
    {
      id: "s02",
      archetype: "bento",
      slots: {
        eyebrow: "02 / METRICS",
        heading: "Executive Performance Snapshot",
        blocks: [
          { colSpan: 6, kind: "metric", label: "Q4 2026 ENDING ARR", value: "{{links.q4_arr}}", delta: "{{links.nrr}} NRR" },
          { colSpan: 6, kind: "metric", label: "Q4 OPERATING INCOME", value: "{{links.q4_opinc}}", delta: "{{links.gm}} Gross Margin" },
          { colSpan: 4, kind: "callout", title: "Live Spreadsheet Sync", body: "All KPIs and chart bars trace directly to ARR_Model via Forma Links." },
          { colSpan: 8, kind: "chart", title: "Quarterly ARR Trajectory ($M)", chart: { type: "bar", dataLink: "arr_trajectory" } }
        ]
      }
    },
    {
      id: "s03",
      archetype: "metric-cards",
      slots: {
        eyebrow: "03 / ECONOMICS",
        heading: "Core SaaS Unit Economics",
        cards: [
          { label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "Live linked" },
          { label: "Gross Margin", value: "{{links.gm}}", delta: "Policy anchor" },
          { label: "2027 Q2 Run-Rate ARR", value: "{{links.arr_2027_q2}}", delta: "Forward exit" }
        ]
      }
    },
    {
      id: "s04",
      archetype: "diagram",
      slots: {
        eyebrow: "04 / SPINE",
        heading: "Connected Financial Spine",
        diagramType: "flow",
        nodes: [
          { id: "assumptions", label: "Assumptions", icon: "sliders" },
          { id: "arr_engine", label: "ARR Engine", icon: "trending-up" },
          { id: "forma_links", label: "Forma Links", icon: "link" },
          { id: "board_deck", label: "Board Deck", icon: "presentation" }
        ],
        edges: [
          { from: "assumptions", to: "arr_engine" },
          { from: "arr_engine", to: "forma_links" },
          { from: "forma_links", to: "board_deck" }
        ]
      }
    },
    {
      id: "s05",
      archetype: "two-column",
      slots: {
        eyebrow: "05 / LEVERAGE",
        heading: "Operating Leverage Highlights",
        left: { title: "Compounding Revenue Scale", body: "Net dollar retention of {{links.nrr}} expands cohort ACV faster than sales hiring." },
        right: { title: "Profitable Forward Horizon", bullets: [
          "Q4 Ending ARR {{links.q4_arr}}",
          "Q4 Operating Income {{links.q4_opinc}} at {{links.gm}} GM",
          "2027 Q2 Run-Rate {{links.arr_2027_q2}}"
        ] }
      }
    },
    {
      id: "s06",
      archetype: "comparison",
      slots: {
        eyebrow: "06 / HORIZON",
        heading: "2027 Q2 Horizon: Scaling to {{links.arr_2027_q2}}",
        columns: ["Metric", "2026 Q4 Exit", "2027 Q2 Run-Rate"],
        rows: [
          { label: "Ending ARR", values: ["{{links.q4_arr}}", "{{links.arr_2027_q2}}"] },
          { label: "Gross Margin", values: ["{{links.gm}}", "{{links.gm}}"] }
        ],
        highlightColumn: "2027 Q2 Run-Rate"
      }
    }
  ]
});
return forma.links.sync();
`;
}

describe("Phase 10 (v0.3.5): Perfection Hardening (Typographic Triad, Contrast, Charts, OOXML)", () => {
  it("closes P1-1..P1-4 and P2-2..P2-6 across Turn 1 and Turn 2", async () => {
    const prevFontMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      const manifest = createProjectManifest("Acme Cloud Series B");
      const t1 = await executeFormaScript(buildPerfectionTurn1Script(), createDefaultDeck("Init"), {}, {
        manifest,
      });
      expect(t1.ok, t1.error).toBe(true);
      expect(t1.workbook).toBeDefined();
      expect(t1.audit).toBeDefined();
      expect(t1.audit?.slides.autoFitDowngrades).toEqual([]);
      expect(t1.audit?.slides.connectorClearanceEMU.length).toBe(6);
      for (const gap of t1.audit?.slides.connectorClearanceEMU ?? []) {
        expect(gap).toBe(73152);
      }
      expect(t1.audit?.slides.chartPartName).toBe("ppt/charts/chart1.xml");
      expect(t1.audit?.sheets.workbookFontFamily).toBe("Inter");

      const sheetAdapter = new ExcelJsSheetAdapter();
      const compiledSheetsT1 = compileWorkbook(t1.workbook!);
      const xlsxT1 = await sheetAdapter.runBatch(compiledSheetsT1.commands, undefined, {
        comboId: t1.workbook!.combo,
        fontFamily: t1.workbook!.fontFamily ?? t1.compileDeck.theme.fontFamily,
      });
      expect(xlsxT1.ok).toBe(true);
      expect(xlsxT1.nativeCharts).toBe(2);
      expect(xlsxT1.workbookFontFamily).toBe("Inter");

      // P1-4 + P2-4 checks on Turn 1 XLSX
      const xlsxFilesT1 = unzipSync(xlsxT1.buffer);
      const sheetXmlKeys = Object.keys(xlsxFilesT1)
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
        .sort();
      expect(sheetXmlKeys.length).toBe(3);
      for (const key of sheetXmlKeys) {
        const wsXml = decodeUtf8(xlsxFilesT1[key]);
        expect(wsXml).toMatch(/<sheetView\b[^>]*showGridLines="(0|1)"/);
        expect(wsXml).toContain('<printOptions horizontalCentered="1" gridLines="0"/>');
        expect(wsXml.indexOf("<printOptions")).toBeLessThan(wsXml.indexOf("<pageMargins"));
      }
      expect(decodeUtf8(xlsxFilesT1["xl/worksheets/sheet1.xml"])).toMatch(/showGridLines="1"/);

      const wbChartKeys = Object.keys(xlsxFilesT1).filter((k) => /^xl\/charts\/chart\d+\.xml$/.test(k));
      expect(wbChartKeys.length).toBe(2);
      const wbChartFonts = new Set<string>();
      for (const k of wbChartKeys) {
        const xml = decodeUtf8(xlsxFilesT1[k]);
        expect(xml).not.toMatch(/typeface="(?:Calibri|Arial)"/);
        if (xml.includes("<c:lineChart>") || xml.includes("<c:areaChart>")) {
          expect(xml).not.toContain('dLblPos val="outEnd"');
          expect(xml).toContain('<c:dLblPos val="t"/>');
        }
        if (xml.includes("<c:dLblPos")) {
          expect(xml.indexOf("<c:txPr>")).toBeLessThan(xml.indexOf("<c:dLblPos"));
          expect(xml.indexOf("<c:dLblPos")).toBeLessThan(xml.indexOf("<c:showLegendKey"));
        }
        for (const f of uniqueMatches(xml, /<a:latin typeface="([^"]+)"/g)) wbChartFonts.add(f);
      }
      expect([...wbChartFonts]).toEqual(["Inter"]);

      const pptxAdapter = new PureTsPptxAdapter();
      const exportedT1 = await pptxAdapter.exportPptx(t1.compileDeck);
      expect(exportedT1.chartPartNames).toEqual(["ppt/charts/chart1.xml"]);

      const pptxFilesT1 = unzipSync(exportedT1.buffer);
      // P1-1: 3 embedded font families (Regular + Bold = 6 .fntdata files), 3 <p:embeddedFont> entries
      const fontEntriesT1 = Object.keys(pptxFilesT1).filter((k) => k.startsWith("ppt/fonts/") && k.endsWith(".fntdata"));
      expect(fontEntriesT1.length).toBe(6);
      const presXmlT1 = decodeUtf8(pptxFilesT1["ppt/presentation.xml"]);
      const embeddedMatches = [...presXmlT1.matchAll(/<p:embeddedFont>[\s\S]*?<p:font typeface="([^"]+)"[\s\S]*?<p:regular r:id="([^"]+)"\/>[\s\S]*?<p:bold r:id="([^"]+)"\/>/g)];
      expect(embeddedMatches.map((m) => m[1])).toEqual(["Inter", "Inter Tight", "IBM Plex Mono"]);
      const allRids = embeddedMatches.flatMap((m) => [m[2], m[3]]);
      expect(new Set(allRids).size).toBe(6);

      const themeXmlT1 = decodeUtf8(pptxFilesT1["ppt/theme/theme1.xml"]);
      expect(themeXmlT1).toMatch(/<a:majorFont>[\s\S]*?<a:latin\b[^>]*typeface="Inter Tight"/);
      expect(themeXmlT1).toMatch(/<a:minorFont>[\s\S]*?<a:latin\b[^>]*typeface="Inter"/);

      const appXmlT1 = decodeUtf8(pptxFilesT1["docProps/app.xml"]);
      expect(appXmlT1).toContain("Inter");
      expect(appXmlT1).toContain("Inter Tight");
      expect(appXmlT1).toContain("IBM Plex Mono");

      const slide1XmlT1 = decodeUtf8(pptxFilesT1["ppt/slides/slide1.xml"]);
      expect(slide1XmlT1).toContain('sz="1200"');
      expect(slide1XmlT1).toContain('typeface="IBM Plex Mono"');
      expect(slide1XmlT1).toContain('sz="11200"');
      expect(slide1XmlT1).toContain('typeface="Inter Tight"');

      const slide2XmlT1 = decodeUtf8(pptxFilesT1["ppt/slides/slide2.xml"]);
      expect(slide2XmlT1).toContain('sz="4400"');
      expect(slide2XmlT1).toContain('typeface="Inter Tight"');

      // P1-2: Strict >= 4.5:1 editorial text contrast across all slides
      const contrastAuditT1 = auditPptxSlideTextContrast(pptxFilesT1, "#FAF9F6", 4.5);
      expect(contrastAuditT1.checkedPairs).toBeGreaterThan(0);
      expect(contrastAuditT1.failures).toEqual([]);

      // P1-4 cross-artifact chart font equality
      const pptChartT1 = decodeUtf8(pptxFilesT1["ppt/charts/chart1.xml"]);
      expect(uniqueMatches(pptChartT1, /<a:latin typeface="([^"]+)"/g)).toEqual(["Inter"]);
      expect(validateChartDLblsSchema(pptChartT1, "ppt/charts/chart1.xml")).toEqual([]);
      for (const k of wbChartKeys) {
        expect(validateChartDLblsSchema(decodeUtf8(xlsxFilesT1[k]), k)).toEqual([]);
      }

      // P2-3: verify XML connector start/end X gaps directly in slide4.xml
      const slide4XmlT1 = decodeUtf8(pptxFilesT1["ppt/slides/slide4.xml"]);
      const boxRects: Array<{ name: string; x: number; cx: number }> = [];
      for (const spMatch of slide4XmlT1.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
        const sp = spMatch[1];
        const nameMatch = /<p:cNvPr[^>]*name="(forma_s04_node_\d+)"/.exec(sp);
        const offMatch = /<a:off x="(-?\d+)" y="-?\d+"\/>/.exec(sp);
        const extMatch = /<a:ext cx="(\d+)" cy="\d+"\/>/.exec(sp);
        if (nameMatch && offMatch && extMatch) {
          boxRects.push({ name: nameMatch[1], x: Number(offMatch[1]), cx: Number(extMatch[1]) });
        }
      }
      const cxnRects: Array<{ x: number; cx: number }> = [];
      for (const cxnMatch of slide4XmlT1.matchAll(/<p:cxnSp>([\s\S]*?)<\/p:cxnSp>/g)) {
        const cxn = cxnMatch[1];
        const offMatch = /<a:off x="(-?\d+)" y="-?\d+"\/>/.exec(cxn);
        const extMatch = /<a:ext cx="(\d+)" cy="\d+"\/>/.exec(cxn);
        if (offMatch && extMatch) {
          cxnRects.push({ x: Number(offMatch[1]), cx: Number(extMatch[1]) });
        }
      }
      expect(boxRects.length).toBe(4);
      expect(cxnRects.length).toBe(3);
      for (let i = 0; i < 3; i += 1) {
        expect(cxnRects[i].x - (boxRects[i].x + boxRects[i].cx)).toBe(73152);
        expect(boxRects[i + 1].x - (cxnRects[i].x + cxnRects[i].cx)).toBe(73152);
      }

      // TURN 2: applyCombo("obsidian-architect") + locks
      const t2Script = `
forma.project.setOutputs({ workbook: "v2.xlsx", deck: "v2.pptx" });
forma.sheets.lockRange("Assumptions", "B2:B5", true);
forma.lockSlide("s01", true);
forma.sheets.patchCells("Assumptions", { "@Assumptions.GrowthDriver": 0.30 });
forma.applyCombo("obsidian-architect");
return forma.links.sync();
`;
      const t2 = await executeFormaScript(
        t2Script,
        t1.deck,
        {},
        { manifest: t1.manifest, workbook: t1.workbook },
      );
      expect(t2.ok, t2.error).toBe(true);
      const exportedT2 = await pptxAdapter.exportPptx(t2.compileDeck);

      // P2-2: Turn 2 chart part name remains ppt/charts/chart1.xml (never increments to chart2.xml)
      expect(exportedT2.chartPartNames).toEqual(["ppt/charts/chart1.xml"]);
      const pptxFilesT2 = unzipSync(exportedT2.buffer);
      expect(pptxFilesT2["ppt/charts/chart1.xml"]).toBeDefined();
      expect(pptxFilesT2["ppt/charts/chart2.xml"]).toBeUndefined();

      // Turn 2 s01 byte-identical across combo switch
      expect(Buffer.compare(pptxFilesT1["ppt/slides/slide1.xml"], pptxFilesT2["ppt/slides/slide1.xml"])).toBe(0);

      // P1-3: Zero raw #00E5FF anywhere in Turn 2 slide XMLs or chart XMLs
      for (const [k, bytes] of Object.entries(pptxFilesT2)) {
        if ((k.startsWith("ppt/slides/") || k.startsWith("ppt/charts/")) && k.endsWith(".xml")) {
          const xml = decodeUtf8(bytes);
          expect(xml, `${k} must not contain raw #00E5FF`).not.toContain('val="00E5FF"');
        }
      }

      // P1-2: Strict >= 4.5:1 editorial text contrast across Turn 2 slides as well
      const contrastAuditT2 = auditPptxSlideTextContrast(pptxFilesT2, "#18181B", 4.5);
      expect(contrastAuditT2.checkedPairs).toBeGreaterThan(0);
      expect(contrastAuditT2.failures).toEqual([]);
    } finally {
      if (prevFontMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevFontMode;
    }
  });

  it("validates ECMA-376 <c:dLbls> child sequence and enum matrix across bar, line, area, and pie charts", async () => {
    const sheetAdapter = new ExcelJsSheetAdapter();
    for (const chartType of ["bar", "column", "line", "area", "pie"] as const) {
      const wb = {
        title: `Chart Matrix ${chartType}`,
        combo: "emerald-executive",
        sheets: [
          {
            name: "Data",
            blocks: [
              {
                kind: "table",
                name: "Tbl",
                columns: [
                  { key: "k", label: "K", type: "text", isRowKey: true },
                  { key: "v", label: "Val", type: "currency_m" },
                ],
                rows: [
                  { k: "A", v: 10 },
                  { k: "B", v: 20 },
                  { k: "C", v: 30 },
                ],
              },
              {
                kind: "chart",
                type: chartType,
                title: `Matrix ${chartType}`,
                source: "@Tbl.(k,v)[header:*]",
              },
            ],
          },
        ],
      };
      const compiled = compileWorkbook(normalizeWorkbookInput(wb).spec);
      expect(compiled.ok).toBe(true);
      const res = await sheetAdapter.runBatch(compiled.commands, undefined, { comboId: "emerald-executive" });
      expect(res.ok, res.errors.join("; ")).toBe(true);
      expect(res.nativeCharts).toBe(1);
      expect(res.chartDataValid).toBe(true);
      const files = unzipSync(res.buffer);
      const chartXml = decodeUtf8(files["xl/charts/chart1.xml"]);
      expect(validateChartDLblsSchema(chartXml, chartType)).toEqual([]);
      if (chartType === "line" || chartType === "area") {
        expect(chartXml).not.toContain('dLblPos val="outEnd"');
      }
      if (chartType === "area") {
        expect(chartXml).toContain('<c:dLblPos val="ctr"/>');
      }
      if (chartType === "line") {
        expect(chartXml).toContain('<c:dLblPos val="t"/>');
      }
    }

    // Corrupt a line chart with outEnd -> auditXlsxChartData must fail chartDataValid = false
    const lineWb = compileWorkbook(
      normalizeWorkbookInput({
        title: "Line Audit",
        combo: "emerald-executive",
        sheets: [
          {
            name: "Data",
            blocks: [
              {
                kind: "table",
                name: "Tbl",
                columns: [
                  { key: "k", label: "K", type: "text", isRowKey: true },
                  { key: "v", label: "Val", type: "currency_m" },
                ],
                rows: [{ k: "A", v: 10 }, { k: "B", v: 20 }],
              },
              { kind: "chart", type: "line", title: "L", source: "@Tbl.(k,v)[header:*]" },
            ],
          },
        ],
      }).spec,
    );
    const cleanRes = await sheetAdapter.runBatch(lineWb.commands, undefined, { comboId: "emerald-executive" });
    const badFiles = unzipSync(cleanRes.buffer);
    badFiles["xl/charts/chart1.xml"] = new TextEncoder().encode(
      decodeUtf8(badFiles["xl/charts/chart1.xml"]).replace('<c:dLblPos val="t"/>', '<c:dLblPos val="outEnd"/>'),
    );
    const auditedBad = auditXlsxChartData(zipSync(badFiles), cleanRes.cells);
    expect(auditedBad.chartDataValid).toBe(false);
    expect(auditedBad.errors.some((e) => e.includes("outEnd"))).toBe(true);
  });

  it("advertises v0.3.5 SUITE_CONTRACT accurately within token budget", () => {
    expect(SUITE_CONTRACT).toContain("FORMA SUITE v0.3.5");
    expect(SUITE_CONTRACT).toContain("lockSlide(slideId:string,locked?:boolean)");
    expect(SUITE_CONTRACT).toContain("lockRange(sheet:string,rangeOrSemanticRef:string,locked?:boolean)");
    expect(SUITE_CONTRACT).toContain("fontFamilyDisplay");
    expect(SUITE_CONTRACT).toContain("fontFamilyMono");
    expect(SUITE_CONTRACT).toContain("accentText");
    expect(SUITE_CONTRACT).toContain("deprecated");
    expect(estimateContractTokens(SUITE_CONTRACT)).toBeLessThanOrEqual(1100);
  });
});
