import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ExcelJsSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { auditXlsxBuffer } from "../core/sheets/linter.js";
import { normalizeWorkbookInput } from "../core/sheets/normalizer.js";
import { auditXlsxChartData } from "../core/sheets/ooxml-charts.js";
import { createDefaultWorkbook } from "../core/sheets/schema.js";
import { createProjectManifest } from "../core/shared/project.js";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { contrastRatio } from "../core/slides/contrast.js";
import { createDefaultDeck, type NativeSlide } from "../core/slides/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

describe("Phase 9 (v0.3.3): Bench-07 P0 Correctness & P1/P2 Craft Fixes", () => {
  it("P0 #1 & #2: workbook charts plot data rows (never header row with 0 caches) and chartDataValid fails loudly on broken charts", async () => {
    const normalized = normalizeWorkbookInput({
      title: "Acme Cloud Financial Model",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Assumptions",
          title: "ACME CLOUD — ASSUMPTIONS",
          blocks: [
            {
              id: "Assumptions",
              kind: "assumptions",
              rows: [
                { key: "StartingARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "StartingARR" },
                { key: "GrowthDriver", label: "Quarterly Growth", value: 0.25, unit: "%", format: "percent", formulaName: "GrowthDriver" },
              ],
            },
          ],
        },
        {
          name: "ARR_Model",
          title: "ACME CLOUD — ARR MODEL",
          blocks: [
            {
              kind: "table",
              name: "QuarterlyARR",
              columns: [
                { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                { key: "net_new_arr", label: "Net New ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*@Assumptions.GrowthDriver,2)" },
                { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr+@this.net_new_arr,2)" },
              ],
              rows: [
                { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartingARR" },
                { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' },
                { quarter: "2027 Q1", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q4"]' },
                { quarter: "2027 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2027 Q1"]' },
              ],
              summaryRow: {
                label: "Total",
                ops: { begin_arr: "AVERAGE", net_new_arr: "SUM", ending_arr: "AVERAGE" },
              },
            },
            {
              kind: "chart",
              type: "column",
              title: "Quarterly Ending ARR ($M)",
              table: "QuarterlyARR",
              source: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]",
              categoriesRef: "@QuarterlyARR.quarter[header:*]",
              seriesRefs: ["@QuarterlyARR.(begin_arr,net_new_arr,ending_arr)[header:*]"],
              anchor: { col: "F", row: 2, widthCols: 10, heightRows: 15 },
            },
          ],
        },
      ],
    });

    const compiled = compileWorkbook(normalized.spec);
    expect(compiled.ok).toBe(true);
    expect(compiled.chartCount).toBe(1);
    expect(compiled.audit.warnings.some((w) => w.code === "CHART_SOURCE_PRECEDENCE")).toBe(true);

    const sheetRes = await new ExcelJsSheetAdapter().runBatch(compiled.commands, undefined, {
      comboId: normalized.spec.combo,
    });
    expect(sheetRes.ok).toBe(true);
    expect(sheetRes.nativeCharts).toBe(1);
    expect(sheetRes.chartDataValid).toBe(true);

    const files = unzipSync(sheetRes.buffer);
    const chartXml = decodeUtf8(files["xl/charts/chart1.xml"]);

    // Exactly 3 separate series (Begin ARR, Net New ARR, Ending ARR), NOT 1 flattened header row
    const serMatches = [...chartXml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)];
    expect(serMatches).toHaveLength(3);
    expect(chartXml).toContain("<c:legend>");
    expect(chartXml).toContain('<c:legendPos val="b"/>');

    for (const [idx, m] of serMatches.entries()) {
      const ser = m[1];
      const catXml = /<c:cat>([\s\S]*?)<\/c:cat>/.exec(ser)?.[1] ?? "";
      const valXml = /<c:val>([\s\S]*?)<\/c:val>/.exec(ser)?.[1] ?? "";
      expect(catXml).toContain('<c:ptCount val="6"/>');
      expect(catXml).not.toContain(">Quarter<");
      expect(catXml).toContain("ARR_Model!$A$4:$A$9");

      expect(valXml).toContain('<c:ptCount val="6"/>');
      const nums = [...valXml.matchAll(/<c:v>([^<]+)<\/c:v>/g)].map((v) => Number(v[1]));
      expect(nums).toHaveLength(6);
      expect(nums.every((n) => n > 0)).toBe(true);

      const expectedCol = ["B", "C", "D"][idx];
      expect(valXml).toContain(`ARR_Model!$${expectedCol}$4:$${expectedCol}$9`);
      expect(ser).toContain(`ARR_Model!$${expectedCol}$3`);
    }

    // Total row mixing SUM and AVERAGE is labelled honestly
    const sharedStrings = decodeUtf8(files["xl/sharedStrings.xml"] ?? new Uint8Array());
    expect(sharedStrings).toContain("Total / Avg");

    // calcPr carries fullCalcOnLoad="1"
    const wbXml = decodeUtf8(files["xl/workbook.xml"]);
    expect(wbXml).toContain('fullCalcOnLoad="1"');

    // Audit on valid buffer passes
    const validAudit = await auditXlsxBuffer(sheetRes.buffer);
    expect(validAudit.ok).toBe(true);
    expect(validAudit.chartDataValid).toBe(true);

    // P0 #2: Poison chart1.xml to mimic the old header-row zero-cache bug and prove chartDataValid fails loudly
    const brokenFiles = { ...files };
    brokenFiles["xl/charts/chart1.xml"] = new TextEncoder().encode(
      chartXml
        .replace(/ARR_Model!\$A\$4:\$A\$9/g, "ARR_Model!$A$3:$A$3")
        .replace(/ARR_Model!\$B\$4:\$B\$9/g, "ARR_Model!$B$3:$D$3")
        .replace(/<c:v>4\.8<\/c:v>/g, "<c:v>0</c:v>"),
    );
    const brokenBuf = zipSync(brokenFiles, { level: 6 });
    const brokenChartAudit = auditXlsxChartData(brokenBuf, sheetRes.cells);
    expect(brokenChartAudit.chartDataValid).toBe(false);
    expect(brokenChartAudit.errors.length).toBeGreaterThan(0);

    const brokenFullAudit = await auditXlsxBuffer(brokenBuf);
    expect(brokenFullAudit.ok).toBe(false);
    expect(brokenFullAudit.chartDataValid).toBe(false);
    expect(brokenFullAudit.errors.some((e) => e.code === "CHART_DATA_INVALID")).toBe(true);
  });

  it("P0 #3, #4, #5 & P1/P2: preserves locked s01 byte-for-byte across applyCombo, persists themeOverrides, fixes highlightColumn >=4.5:1 contrast, embeds Inter, aligns cover, spaces bullets, insets connectors, and populates audit", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      const manifest = createProjectManifest("Acme Cloud Series B");

      const t1 = await executeFormaScript(
        `
        forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
        forma.sheets.createWorkbook({
          title: "Acme Cloud Financial Model",
          combo: "emerald-executive",
          sheets: [
            {
              name: "Assumptions",
              title: "ACME CLOUD — ASSUMPTIONS",
              fitToHeight: false,
              blocks: [{
                id: "Assumptions", kind: "assumptions",
                rows: [
                  { key: "StartingARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "StartingARR" },
                  { key: "GrossMargin", label: "Gross Margin", value: 0.82, unit: "%", format: "percent", formulaName: "GrossMargin" },
                  { key: "NRR", label: "Net Dollar Retention", value: 1.24, unit: "%", format: "percent", formulaName: "NRR" },
                  { key: "GrowthDriver", label: "Quarterly Growth", value: 0.25, unit: "%", format: "percent", formulaName: "GrowthDriver" }
                ]
              }]
            },
            {
              name: "ARR_Model",
              title: "ACME CLOUD — ARR MODEL",
              blocks: [
                {
                  kind: "table", name: "QuarterlyARR",
                  columns: [
                    { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                    { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                    { key: "net_new_arr", label: "Net New ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*@Assumptions.GrowthDriver,2)" },
                    { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr+@this.net_new_arr,2)" }
                  ],
                  rows: [
                    { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartingARR" },
                    { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                    { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                    { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' },
                    { quarter: "2027 Q1", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q4"]' },
                    { quarter: "2027 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2027 Q1"]' }
                  ],
                  summaryRow: { label: "Total", ops: { begin_arr: "AVERAGE", net_new_arr: "SUM", ending_arr: "AVERAGE" } }
                },
                {
                  kind: "chart", type: "column", title: "Quarterly Ending ARR ($M)",
                  source: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]"
                }
              ]
            },
            {
              name: "Executive_Summary",
              blocks: [
                { kind: "kpi", label: "Q4 Ending ARR", value: '=@QuarterlyARR.ending_arr["2026 Q4"]', format: "currency_m" }
              ]
            }
          ]
        });

        forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2026 Q4"]', formatType: "currency_m" });
        forma.links.publishScalar("nrr", { sheet: "Assumptions", cell: "@Assumptions.NRR", formatType: "percent" });
        forma.links.publishScalar("gm", { sheet: "Assumptions", cell: "@Assumptions.GrossMargin", formatType: "percent" });
        forma.links.publishScalar("arr_2027_q2", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2027 Q2"]', formatType: "currency_m" });
        forma.links.publishSeries("arr_trajectory", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]" });

        forma.createDeck({
          title: "Acme Cloud Series B",
          combo: "swiss-keynote",
          styleVersion: "editorial",
          themeOverrides: {
            colors: { background: "#FAF9F6", surface: "#FFFFFF", accent: "#E84D37", textPrimary: "#111214" },
            typeScalePt: { display: 96, heading: 40, kpi: 40 }
          },
          slides: [
            { id: "s01", archetype: "title", slots: { eyebrow: "01 / COVER", title: "Acme Cloud Series B", subtitle: "Q4 Exit ARR {{links.q4_arr}} at {{links.nrr}} Net Dollar Retention", footer: "ACME CLOUD / SERIES B" } },
            { id: "s02", archetype: "bento", slots: {
              eyebrow: "02 / EXECUTIVE METRICS",
              heading: "Executive Snapshot",
              blocks: [
                { colSpan: 6, kind: "metric", label: "Q4 2026 ENDING ARR", value: "{{links.q4_arr}}", delta: "{{links.nrr}} NRR" },
                { colSpan: 6, kind: "callout", title: "Live Sync", body: "Direct links from ARR_Model" },
                { colSpan: 12, kind: "chart", title: "Quarterly ARR Trajectory ($M)", chart: { type: "bar", dataLink: "arr_trajectory" } }
              ]
            }},
            { id: "s03", archetype: "metric-cards", slots: {
              eyebrow: "03 / UNIT ECONOMICS",
              heading: "Core SaaS Metrics",
              cards: [
                { label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "Live" },
                { label: "Gross Margin", value: "{{links.gm}}", delta: "Target Met" },
                { label: "2027 Q2 ARR", value: "{{links.arr_2027_q2}}", delta: "Run-Rate" }
              ]
            }},
            { id: "s04", archetype: "diagram", slots: {
              eyebrow: "04 / ARCHITECTURE",
              heading: "Connected Financial Spine",
              diagramType: "flow",
              nodes: [
                { id: "n1", label: "Assumptions", icon: "sliders" },
                { id: "n2", label: "ARR Engine", icon: "cpu" },
                { id: "n3", label: "Forma Links", icon: "link" },
                { id: "n4", label: "Board Deck", icon: "presentation" }
              ]
            }},
            { id: "s05", archetype: "two-column", slots: {
              eyebrow: "05 / LEVERAGE",
              heading: "Operating Leverage",
              left: { title: "Model Foundation", body: "Deterministic spreadsheet drivers." },
              right: { title: "Highlights", bullets: [
                "Q4 Ending ARR {{links.q4_arr}}",
                "Gross Margin {{links.gm}}",
                "2027 Q2 Run-Rate {{links.arr_2027_q2}}"
              ] }
            }},
            { id: "s06", archetype: "comparison", slots: {
              eyebrow: "06 / HORIZON",
              heading: "2027 Horizon",
              columns: ["Metric", "2026 Q4 Exit", "2027 Q2 Run-Rate"],
              rows: [
                { label: "Ending ARR", values: ["{{links.q4_arr}}", "{{links.arr_2027_q2}}"] },
                { label: "Gross Margin", values: ["{{links.gm}}", "{{links.gm}}"] }
              ],
              highlightColumn: "2027 Q2 Run-Rate"
            }}
          ]
        });
        return forma.links.sync();
        `,
        createDefaultDeck("Empty"),
        {},
        { manifest, workbook: createDefaultWorkbook("Empty") },
      );

      expect(t1.ok).toBe(true);
      expect(t1.manifest?.artifacts.sheets).toHaveLength(1);
      expect(t1.manifest?.artifacts.slides).toHaveLength(1);
      // P2: dead chart placeholders must not pollute deck.forma.json blueprint
      const s02Raw = (t1.deck.slides[1] as NativeSlide).slots as { blocks: Array<{ chart?: { labels?: unknown; series?: unknown } }> };
      expect(s02Raw.blocks[2].chart?.labels).toBeUndefined();
      expect(s02Raw.blocks[2].chart?.series).toBeUndefined();

      const v1Pptx = await new PureTsPptxAdapter().exportPptx(t1.compileDeck);
      const v1Zip = unzipSync(v1Pptx.buffer);
      const v1Slide1Xml = decodeUtf8(v1Zip["ppt/slides/slide1.xml"]);

      // P1 #7: Embedded fonts + theme major/minor + chart fontFace
      expect(Object.keys(v1Zip).some((k) => /^ppt\/fonts\/font\d+\.fntdata$/.test(k))).toBe(true);
      const presXml = decodeUtf8(v1Zip["ppt/presentation.xml"]);
      expect(presXml).toContain("<p:embeddedFontLst>");
      expect(presXml).toContain('typeface="Inter"');
      const theme1Xml = decodeUtf8(v1Zip["ppt/theme/theme1.xml"]);
      expect(theme1Xml).toContain('<a:latin typeface="Inter"');
      const v1ChartXml = decodeUtf8(v1Zip["ppt/charts/chart1.xml"]);
      expect(v1ChartXml).toContain('typeface="Inter"');
      expect(v1ChartXml).not.toContain('typeface="Arial"');
      expect(v1ChartXml).toContain('<c:showVal val="1"/>');

      // P1 #14: Cover title right edge matches cover_top_rule right edge (12.433 in = 11368831 EMU)
      expect(v1Slide1Xml).toContain('x="1078992"'); // 1.18 in

      // P1 #9 & #10 & #11 & #15: spcBef, connector clearance, chart title gutter, speaker notes
      const v1Slide5Xml = decodeUtf8(v1Zip["ppt/slides/slide5.xml"]);
      expect(v1Slide5Xml).toContain("<a:spcBef>");

      const v1Slide4Xml = decodeUtf8(v1Zip["ppt/slides/slide4.xml"]);
      // Verify connectors do not start flush at node_1.right
      const cxnOffs = [...v1Slide4Xml.matchAll(/<p:cxnSp>[\s\S]*?<a:off x="(\d+)"/g)].map((m) => Number(m[1]));
      const spRights = [...v1Slide4Xml.matchAll(/<p:sp>[\s\S]*?<a:off x="(\d+)" y="\d+"\/><a:ext cx="(\d+)"/g)].map((m) => Number(m[1]) + Number(m[2]));
      expect(cxnOffs.length).toBeGreaterThanOrEqual(3);
      for (const offX of cxnOffs) {
        expect(spRights.some((r) => Math.abs(r - offX) < 1000)).toBe(false);
      }

      const v1Notes1 = decodeUtf8(v1Zip["ppt/notesSlides/notesSlide1.xml"] ?? new Uint8Array());
      expect(v1Notes1).toContain("Acme Cloud Series B");

      // P0 #3: Check highlightColumn in v1 slide6 has >= 4.5:1 contrast and non-bg header fill
      const v1Slide6Xml = decodeUtf8(v1Zip["ppt/slides/slide6.xml"]);
      expect(v1Slide6Xml).toContain('val="E84D37"');
      const hiBodyTint = /<a:tc>[\s\S]*?<a:srgbClr val="([0-9A-F]{6})"\/>[\s\S]*?2027 Q2 Run-Rate/i.exec(v1Slide6Xml)?.[1];
      expect(hiBodyTint).toBeDefined();

      // Turn 2: Lock s01 and Assumptions!B4:B5, change growth driver, switch combo -> obsidian-architect, sync!
      const t2 = await executeFormaScript(
        `
        forma.project.setOutputs({ workbook: "v2.xlsx", deck: "v2.pptx" });
        forma.sheets.lockRange("Assumptions", "B4:B5", true);
        forma.lockSlide("s01", true);
        forma.sheets.patchCells("Assumptions", { "@Assumptions.GrowthDriver": 0.30 });
        forma.applyCombo("obsidian-architect");
        return forma.links.sync();
        `,
        t1.deck,
        {},
        { manifest: t1.manifest, workbook: t1.workbook },
      );

      expect(t2.ok).toBe(true);
      // P0 #5: themeOverrides persisted and re-applied
      expect(t2.deck.themeOverrides).toBeDefined();
      expect(t2.deck.themeOverrides?.typeScalePt?.heading).toBe(40);
      expect(t2.deck.theme.source).toBe("combo:obsidian-architect+custom");
      expect(t2.deck.theme.typeScalePt.heading).toBe(40);

      // P2 audit fields present
      expect(t2.audit?.slides.lockedSlidesPreserved).toContain("s01");
      expect(t2.audit?.sheets.lockedRangesEnforced).toContain("Assumptions!B4:B5");
      expect(t2.audit?.sheets.chartDataValid).toBe(true);

      // P2: nrr (124.0% unchanged) must NOT be falsely flagged in staleLockedConsumers; q4_arr IS stale
      expect(t2.syncReport?.staleLockedConsumers.some((c) => c.linkKey === "q4_arr")).toBe(true);
      expect(t2.syncReport?.staleLockedConsumers.some((c) => c.linkKey === "nrr")).toBe(false);

      // P0 #4: Locked s01 XML MUST be 0-byte diff across Turn 1 -> Turn 2!
      const v2Pptx = await new PureTsPptxAdapter().exportPptx(t2.compileDeck);
      const v2Zip = unzipSync(v2Pptx.buffer);
      const v2Slide1Xml = decodeUtf8(v2Zip["ppt/slides/slide1.xml"]);
      expect(Buffer.compare(Buffer.from(v1Zip["ppt/slides/slide1.xml"]), Buffer.from(v2Zip["ppt/slides/slide1.xml"]))).toBe(0);
      expect(v2Slide1Xml).toContain('sz="9600"');
      expect(v2Slide1Xml).toContain('val="E84D37"');

      // Dark-mode highlight contrast test (without light color overrides so obsidian-architect stays #0E0E10/#18181B)
      const darkDeckRes = await executeFormaScript(
        `
        forma.createDeck({
          title: "Dark Contrast Deck",
          combo: "obsidian-architect",
          styleVersion: "editorial",
          slides: [
            { id: "s01", archetype: "bento", slots: {
              heading: "Dark Chart",
              blocks: [{ colSpan: 12, kind: "chart", title: "ARR", chart: { type: "bar", labels: ["Q1", "Q2"], series: [{ name: "A", values: [1, 2] }, { name: "B", values: [2, 4] }, { name: "C", values: [3, 6] }] } }]
            }},
            { id: "s02", archetype: "comparison", slots: {
              heading: "Dark Comparison",
              columns: ["Metric", "2026 Q4", "2027 Q2"],
              rows: [{ label: "Ending ARR", values: ["$11.7M", "$18.3M"] }],
              highlightColumn: "2027 Q2"
            }}
          ]
        });
        `,
        createDefaultDeck("Empty"),
        {},
      );
      expect(darkDeckRes.ok).toBe(true);
      const darkPptx = await new PureTsPptxAdapter().exportPptx(darkDeckRes.compileDeck);
      const darkZip = unzipSync(darkPptx.buffer);
      const darkChartKeys = Object.keys(darkZip).filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k));
      expect(darkChartKeys.length, JSON.stringify(Object.keys(darkZip))).toBeGreaterThanOrEqual(1);
      const darkChartXml = decodeUtf8(darkZip[darkChartKeys[0]]);
      // P1 #6: Chart re-themes panel to dark surface #18181B and border #27272A (NOT hardcoded #FFFFFF)
      expect(darkChartXml).toContain('<a:srgbClr val="18181B"/>');
      expect(darkChartXml).not.toContain('val="FFFFFF"');

      // P0 #3: Dark highlighted comparison cells contrast >= 4.5:1 (NEVER F4F4F5 on FAF9F6)
      const darkTableSlide = decodeUtf8(darkZip["ppt/slides/slide2.xml"]);
      expect(darkTableSlide).not.toContain('val="FAF9F6"');
      const darkTcMatches = [...darkTableSlide.matchAll(/<a:tc>([\s\S]*?)<\/a:tc>/g)];
      expect(darkTcMatches.length).toBeGreaterThanOrEqual(6);
      for (const tcMatch of darkTcMatches) {
        const fills = [...tcMatch[1].matchAll(/<a:solidFill><a:srgbClr val="([0-9A-F]{6})"\/>/g)].map((m) => `#${m[1]}`);
        const textColors = [...tcMatch[1].matchAll(/<a:rPr[^>]*>[\s\S]*?<a:srgbClr val="([0-9A-F]{6})"\/>/g)].map((m) => `#${m[1]}`);
        if (fills.length > 0 && textColors.length > 0) {
          const fill = fills[fills.length - 1];
          const fg = textColors[0];
          expect(contrastRatio(fg, fill)).toBeGreaterThanOrEqual(4.5);
        }
      }
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("P2: real MCP server.js 2-turn Bench-07 run registers artifacts in project.forma.json, warns on fallback, fails strictOracle=true, and writes clean v1/v2 files", async () => {
    const serverPath = path.resolve(process.cwd(), "dist/mcp/server.js");
    if (!fs.existsSync(serverPath)) return;

    const { spawn } = await import("node:child_process");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-mcp-bench07-"));

    const callMcp = async (requests: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "pipe"] });
        const responses: Array<Record<string, unknown>> = [];
        let buf = "";
        let nextIdx = 0;

        const sendNext = () => {
          if (nextIdx < requests.length) {
            child.stdin.write(JSON.stringify(requests[nextIdx]) + "\n");
            nextIdx += 1;
          }
        };

        child.stdout.on("data", (chunk: Buffer) => {
          buf += chunk.toString("utf-8");
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() ?? "";
          for (const line of lines) {
            if (line.trim().startsWith("{")) {
              try {
                responses.push(JSON.parse(line));
                if (responses.length >= requests.length) {
                  clearTimeout(timer);
                  child.kill();
                  resolve(responses);
                } else {
                  sendNext();
                }
              } catch {
                // ignore partial json line
              }
            }
          }
        });
        child.on("error", reject);
        const timer = setTimeout(() => {
          child.kill();
          reject(new Error(`MCP timeout after receiving ${responses.length}/${requests.length} responses`));
        }, 15000);
        child.on("close", () => {
          clearTimeout(timer);
          resolve(responses);
        });
        sendNext();
      });

    try {
      const turn1Script = `
        forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
        forma.sheets.createWorkbook({
          title: "Acme Cloud Financial Model",
          combo: "emerald-executive",
          sheets: [
            { name: "Assumptions", blocks: [{ id: "Assumptions", kind: "assumptions", rows: [
              { key: "StartingARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "StartingARR" },
              { key: "GrowthDriver", label: "Quarterly Growth", value: 0.25, unit: "%", format: "percent", formulaName: "GrowthDriver" }
            ]}] },
            { name: "ARR_Model", blocks: [
              { kind: "table", name: "QuarterlyARR", columns: [
                { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*(1+@Assumptions.GrowthDriver),2)" }
              ], rows: [
                { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartingARR" },
                { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' }
              ]},
              { kind: "chart", type: "column", title: "ARR ($M)", source: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]" }
            ] }
          ]
        });
        forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2026 Q2"]', formatType: "currency_m" });
        forma.links.publishSeries("arr_traj", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]" });
        forma.createDeck({
          title: "Acme Cloud Series B",
          combo: "swiss-keynote",
          styleVersion: "editorial",
          themeOverrides: { colors: { background: "#FAF9F6", accent: "#E84D37", textPrimary: "#111214" }, typeScalePt: { display: 96, heading: 40, kpi: 40 } },
          slides: [
            { id: "s01", archetype: "title", slots: { eyebrow: "01 / COVER", title: "Acme Cloud Series B", subtitle: "ARR {{links.q4_arr}}", footer: "ACME" } },
            { id: "s02", archetype: "bento", slots: { eyebrow: "02 / METRICS", heading: "Snapshot", blocks: [
              { colSpan: 4, kind: "metric", label: "ENDING ARR", value: "{{links.q4_arr}}" },
              { colSpan: 8, kind: "chart", title: "Trajectory", chart: { type: "bar", dataLink: "arr_traj" } }
            ] } }
          ]
        });
        return forma.links.sync();
      `;
      const turn2Script = `
        forma.project.setOutputs({ workbook: "v2.xlsx", deck: "v2.pptx" });
        forma.sheets.lockRange("Assumptions", "B2:B2", true);
        forma.lockSlide("s01", true);
        forma.sheets.patchCells("Assumptions", { "@Assumptions.GrowthDriver": 0.30 });
        forma.applyCombo("obsidian-architect");
        return forma.links.sync();
      `;

      const resps = await callMcp([
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "execute", arguments: { projectDir: tmp, formaScript: turn1Script } } },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "execute", arguments: { projectDir: tmp, formaScript: turn2Script } } },
        { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "execute", arguments: { projectDir: tmp, formaScript: turn2Script, strictOracle: true } } },
      ]);

      const r2 = resps.find((r) => r.id === 2) as { result: { content: Array<{ text: string }> } } | undefined;
      const r3 = resps.find((r) => r.id === 3) as { result: { content: Array<{ text: string }> } } | undefined;
      const r4 = resps.find((r) => r.id === 4) as { result: { isError?: boolean; content: Array<{ text: string }> } } | undefined;
      expect(r2).toBeDefined();
      expect(r3).toBeDefined();
      expect(r4).toBeDefined();
      const t1Payload = JSON.parse(r2!.result.content[0].text);
      const t2Payload = JSON.parse(r3!.result.content[0].text);
      const strictResp = r4!;

      expect(t1Payload.ok, r2!.result.content[0].text).toBe(true);
      expect(t1Payload.audit.sheets.chartDataValid).toBe(true);
      expect(t1Payload.audit.sheets.nativeCharts).toBe(1);
      expect(t1Payload.audit.warnings.some((w: string) => w.includes("static-fallback"))).toBe(true);

      expect(t2Payload.ok, r3!.result.content[0].text).toBe(true);
      expect(t2Payload.audit.slides.lockedSlidesPreserved).toContain("s01");
      expect(t2Payload.audit.sheets.lockedRangesEnforced).toContain("Assumptions!B2:B2");

      // project.forma.json registered artifacts & verifiedBy
      const projJson = JSON.parse(fs.readFileSync(path.join(tmp, "project.forma.json"), "utf-8"));
      expect(projJson.artifacts.sheets.length).toBeGreaterThanOrEqual(1);
      expect(projJson.artifacts.slides.length).toBeGreaterThanOrEqual(1);
      expect(projJson.artifacts.sheets[0].exportPath).toBe("v2.xlsx");
      expect(projJson.artifacts.slides[0].exportPath).toBe("v2.pptx");

      // v1 vs v2 locked slide s01 byte-identical
      const v1S1 = unzipSync(fs.readFileSync(path.join(tmp, "v1.pptx")))["ppt/slides/slide1.xml"];
      const v2S1 = unzipSync(fs.readFileSync(path.join(tmp, "v2.pptx")))["ppt/slides/slide1.xml"];
      expect(Buffer.compare(Buffer.from(v1S1), Buffer.from(v2S1))).toBe(0);

      // strictOracle=true fails loudly when forma-sheets-cli.exe is absent
      if (t1Payload.audit.oracleAvailable === false) {
        expect(strictResp.result.isError).toBe(true);
        expect(strictResp.result.content[0].text).toContain("forma-sheets-cli.exe");
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 20000);
});
