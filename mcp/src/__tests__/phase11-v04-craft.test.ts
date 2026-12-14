import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createProjectManifest } from "../core/shared/project.js";
import { ExcelJsSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { auditXlsxBuffer } from "../core/sheets/linter.js";
import { normalizeWorkbookInput } from "../core/sheets/normalizer.js";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { contrastRatio } from "../core/slides/contrast.js";
import { lintDeck } from "../core/slides/linter.js";
import { parseFlowSpec } from "../core/slides/normalizer/index.js";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { createDefaultDeck, DeckDocumentSchema, type NativeSlide } from "../core/slides/schema.js";
import { buildCustomGeomShapeXml } from "../core/slides/shapes/svg.js";
import { estimateContractTokens, SUITE_CONTRACT } from "../mcp/contracts.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

describe("Phase 11 (v0.4): Bespoke Visual Design & Craft Overhaul (Slides + Sheets)", () => {
  it("embeds IBM Plex Serif + IBM Plex Sans + IBM Plex Mono cleanly for editorial-serif with zero Calibri/Arial", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      const deck = createDefaultDeck("Editorial Serif Test");
      const res = await executeFormaScript(
        `
        return forma.createDeck({
          title: "Acme Editorial Letter",
          combo: "editorial-serif",
          slides: [
            {
              id: "s01",
              archetype: "title",
              variant: "split-hero",
              slots: {
                eyebrow: "01 / BOARD BRIEF",
                title: "Acme Cloud Series B",
                subtitle: "Editorial Serif + Sans pairing with hairline KPI stack",
                footer: "CONFIDENTIAL",
                heroStats: [
                  { label: "Q4 Exit ARR", value: "$11.7M", delta: "+25% QoQ", accent: true },
                  { label: "Gross Margin", value: "82.0%", delta: "Best-in-class" },
                  { label: "NRR", value: "124%", delta: "Top decile" }
                ]
              }
            },
            {
              id: "s02",
              archetype: "metric-cards",
              variant: "hairline-strip",
              cardStyle: "hairline",
              subheadline: "Unit economics compound across every cohort.",
              sourceFootnote: "Source: Acme ARR_Model v1.xlsx",
              slots: {
                eyebrow: "02 / ECONOMICS",
                heading: "Unit Economics",
                cards: [
                  { label: "ARR", value: "$11.7M", delta: "+25% QoQ" },
                  { label: "Op Income", value: "$4.3M", delta: "37% margin" },
                  { label: "2027 Q2", value: "$18.3M", delta: "Run-rate" }
                ]
              }
            }
          ]
        });
        `,
        deck,
      );

      expect(res.ok, res.error).toBe(true);
      const exported = await new PureTsPptxAdapter().exportPptx(res.compileDeck);
      const files = unzipSync(exported.buffer);
      const fontEntries = Object.keys(files).filter(
        (k) => k.startsWith("ppt/fonts/") && k.endsWith(".fntdata"),
      );
      expect(fontEntries.length).toBe(6);

      const presXml = decodeUtf8(files["ppt/presentation.xml"]);
      const embeddedFamilies = [
        ...presXml.matchAll(/<p:font typeface="([^"]+)"/g),
      ].map((m) => m[1]);
      expect(embeddedFamilies).toEqual([
        "IBM Plex Sans",
        "IBM Plex Serif",
        "IBM Plex Mono",
      ]);

      const themeXml = decodeUtf8(files["ppt/theme/theme1.xml"]);
      expect(themeXml).toContain('typeface="IBM Plex Serif"');
      expect(themeXml).toContain('typeface="IBM Plex Sans"');
      expect(themeXml).not.toMatch(/typeface="(?:Calibri|Arial)"/);
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("renders distinct variants, hairline rules, dark/light pacing, and passes >=4.5:1 WCAG contrast", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      const res = await executeFormaScript(
        `
        return forma.createDeck({
          title: "Variant Matrix",
          combo: "editorial-serif",
          autoDarkPacing: true,
          slides: [
            {
              id: "s01",
              archetype: "title",
              variant: "editorial-ledger",
              slots: {
                eyebrow: "01 / COVER",
                title: "Editorial Ledger Cover",
                subtitle: "Asymmetric serif hero with geometric grid",
                heroVisual: { kind: "grid" },
                heroStats: [
                  { label: "ARR", value: "$11.7M", accent: true },
                  { label: "NRR", value: "124%" }
                ]
              }
            },
            {
              id: "s02",
              archetype: "two-column",
              variant: "before-after",
              subheadline: "Comparing legacy manual decks vs compiled Forma suites.",
              slots: {
                eyebrow: "02 / SHIFT",
                heading: "Before vs After",
                left: { title: "Before", bullets: ["Manual slide edits", "Stale workbook pastes"] },
                right: { title: "After", stats: [{ value: "1.5s", label: "Compile" }], bullets: ["Live Forma Links", "Zero drift"] }
              }
            },
            {
              id: "s03",
              archetype: "diagram",
              variant: "numbered-pillars",
              surfaceMode: "light",
              slots: {
                eyebrow: "03 / PILLARS",
                heading: "Three Strategic Pillars",
                diagramType: "flow",
                nodes: [
                  { id: "p1", label: "Model", sublabel: "Formula oracle", stepBadge: "01", icon: "calculator" },
                  { id: "p2", label: "Bind", sublabel: "SHA-256 links", stepBadge: "02", icon: "link", highlight: true },
                  { id: "p3", label: "Design", sublabel: "Bespoke craft", stepBadge: "03", icon: "sparkles" }
                ],
                edges: [{ from: "p1", to: "p2" }, { from: "p2", to: "p3" }]
              }
            },
            {
              id: "s04",
              archetype: "comparison",
              variant: "spotlight-column",
              surfaceMode: "dark",
              slots: {
                eyebrow: "04 / BENCHMARK",
                heading: "Horizon Trajectory",
                heroMetrics: [{ label: "Exit ARR", value: "$18.3M" }, { label: "Expansion", value: "+56%" }],
                columns: ["Metric", "2026 Q4", "2027 Q2"],
                rows: [
                  { label: "ARR", values: ["$11.7M", "$18.3M"] },
                  { label: "Gross Margin", values: ["82.0%", "82.0%"] }
                ],
                highlightColumn: "2027 Q2"
              }
            }
          ]
        });
        `,
        createDefaultDeck("Variants"),
      );

      expect(res.ok, res.error).toBe(true);
      const lint = lintDeck(res.compileDeck, { autoHealContrast: true });
      expect(lint.ok).toBe(true);

      // Verify s01 (dark via autoDarkPacing) vs s03 (light) polarity
      expect(lint.compiledSlides.get("s01")?.background).toBe("#111214");
      expect(lint.compiledSlides.get("s03")?.background).toBe("#FAF9F6");
      expect(lint.compiledSlides.get("s04")?.background).toBe("#111214");

      // Every text element meets >= 4.5:1 WCAG contrast
      for (const compiled of lint.compiledSlides.values()) {
        for (const el of compiled.elements) {
          if (el.kind === "text") {
            expect(contrastRatio(el.color, el.bgColor)).toBeGreaterThanOrEqual(4.5);
          }
        }
      }

      const exported = await new PureTsPptxAdapter().exportPptx(res.compileDeck);
      const files = unzipSync(exported.buffer);
      const slide3Xml = decodeUtf8(files["ppt/slides/slide3.xml"]);
      expect(validateSlideXml(slide3Xml).ok).toBe(true);
      expect(slide3Xml).toContain("<a:stCxn");
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("supports 12-col canvas archetype, rejects grid overlaps, and auto-Morphs without static chrome jitter", async () => {
    // 1. Overlapping canvas blocks must fail loudly
    const overlapCheck = DeckDocumentSchema.safeParse({
      version: "2.0",
      styleVersion: "editorial",
      slides: [
        {
          id: "bad",
          mode: "native",
          archetype: "canvas",
          slots: {
            heading: "Collision",
            blocks: [
              { col: 1, row: 1, colSpan: 6, rowSpan: 4, kind: "metric", label: "A", value: "$1M" },
              { col: 5, row: 2, colSpan: 4, rowSpan: 3, kind: "callout", body: "Overlaps A" },
            ],
          },
        },
      ],
    });
    expect(overlapCheck.success).toBe(false);

    const overlapRes = await executeFormaScript(
      `
      return forma.createDeck({
        title: "Overlap Check",
        slides: [{
          id: "s01",
          archetype: "canvas",
          slots: {
            heading: "Overlap",
            blocks: [
              { col: 1, row: 1, colSpan: 6, rowSpan: 4, kind: "metric", label: "A", value: "$1M" },
              { col: 5, row: 2, colSpan: 4, rowSpan: 3, kind: "callout", body: "Overlap" }
            ]
          }
        }]
      });
      `,
      createDefaultDeck("Overlap"),
    );
    expect(overlapRes.ok).toBe(false);

    // 2. Valid canvas + consecutive auto-Morph continuity with chrome excluded
    const validRes = await executeFormaScript(
      `
      return forma.createDeck({
        title: "Canvas + Auto-Morph",
        combo: "swiss-keynote",
        slides: [
          {
            id: "s01",
            archetype: "canvas",
            slots: {
              eyebrow: "01 / OVERVIEW",
              heading: "Bespoke Canvas Grid",
              blocks: [
                { col: 1, row: 1, colSpan: 4, rowSpan: 3, kind: "metric", style: "dark", label: "Q4 ARR", value: "$11.7M", delta: "+25% QoQ", morphKey: "hero_arr" },
                { col: 1, row: 4, colSpan: 4, rowSpan: 3, kind: "progress-bar", style: "hairline", label: "Series B Plan", progress: 0.82, value: "82%" },
                { col: 5, row: 1, colSpan: 8, rowSpan: 6, kind: "chart", style: "card", title: "ARR Trajectory", chart: { type: "bar", labels: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "Base", values: [4.8, 6.0, 7.5, 9.4] }, { name: "ARR", values: [4.8, 6.0, 7.5, 11.7] }], spotlightSeries: "ARR" } }
              ]
            }
          },
          {
            id: "s02",
            archetype: "canvas",
            slots: {
              eyebrow: "02 / ZOOM",
              heading: "ARR Deep Dive",
              blocks: [
                { col: 1, row: 1, colSpan: 12, rowSpan: 2, kind: "metric", style: "accent", label: "Q4 ARR", value: "$11.7M", morphKey: "hero_arr" },
                { col: 1, row: 3, colSpan: 6, rowSpan: 4, kind: "sparkline", style: "hairline", title: "Quarterly Momentum", values: [4.8, 6.0, 7.5, 9.4, 11.7] },
                { col: 7, row: 3, colSpan: 6, rowSpan: 4, kind: "bullets", style: "card", title: "Drivers", items: ["NRR 124%", "82% Gross Margin"] }
              ]
            }
          }
        ]
      });
      `,
      createDefaultDeck("Canvas"),
    );

    expect(validRes.ok, validRes.error).toBe(true);
    const exported = await new PureTsPptxAdapter().exportPptx(validRes.compileDeck);
    const files = unzipSync(exported.buffer);
    const s1Xml = decodeUtf8(files["ppt/slides/slide1.xml"]);
    const s2Xml = decodeUtf8(files["ppt/slides/slide2.xml"]);

    expect(validateSlideXml(s1Xml).ok).toBe(true);
    expect(validateSlideXml(s2Xml).ok).toBe(true);

    // Auto-Morph pairs hero_arr while keeping static chrome un-morphed
    expect(s1Xml).toContain('name="!!forma_hero_arr_val"');
    expect(s2Xml).toContain('name="!!forma_hero_arr_val"');
    expect(s2Xml).toContain("p159:morph");
    expect(s2Xml).toContain('p14:dur="900"');
    expect(s2Xml).toContain('name="forma_s02_eyebrow"');
    expect(s2Xml).not.toContain('name="!!forma_eyebrow"');
    expect(s2Xml).not.toContain('name="!!forma_footer');

    // Spotlight chart mutes non-focus series and highlights ARR in accent + selective dLbls
    const chartXml = decodeUtf8(files["ppt/charts/chart1.xml"]);
    expect(chartXml).toContain("CBD5E1");
    expect(chartXml).toContain("C83622");
    expect((chartXml.match(/<c:showVal val="1"\/>/g) ?? []).length).toBe(1);
  });

  it("produces merged banners, balanced KPI tiles, Inter xl/styles.xml, dataBars, and valid OOXML order in Sheets v0.4", async () => {
    const normalized = normalizeWorkbookInput({
      title: "Acme v0.4 Model",
      combo: "swiss-editorial-sheet",
      fontFamily: "Inter",
      showZerosAsDash: true,
      sheets: [
        {
          name: "Assumptions",
          title: "ACME CLOUD — ASSUMPTIONS",
          subtitle: "Key model drivers",
          blocks: [
            {
              kind: "assumptions",
              id: "Assumptions",
              rows: [
                { key: "StartARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "Assump_StartARR" },
                { key: "Growth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent", formulaName: "Assump_Growth" },
              ],
            },
          ],
        },
        {
          name: "Executive_Summary",
          title: "EXECUTIVE SUMMARY",
          subtitle: "Balanced KPI grid + Unit Economics",
          hideGridlines: true,
          blocks: [
            {
              kind: "kpi-banner",
              items: [
                { label: "Q1 ARR", formula: "=@Assumptions.StartARR", format: "currency_m", delta: "Seed exit" },
                { label: "Growth", formula: "=@Assumptions.Growth", format: "percent", delta: "Driver" },
                { label: "Q2 ARR", formula: "=@UnitEconomics.q2[\"Ending ARR\"]", format: "currency_m", delta: "+25%" },
              ],
            },
            {
              kind: "table",
              name: "UnitEconomics",
              dataBars: true,
              columns: [
                { key: "metric", label: "Metric", type: "text", isRowKey: true },
                { key: "q1", label: "2026 Q1", type: "currency_m" },
                { key: "q2", label: "2026 Q2", type: "currency_m" },
                { key: "delta", label: "Delta", type: "currency_m", formula: "=@this.q2-@this.q1", dataBars: true },
                { key: "growth", label: "Growth %", type: "percent", formula: "=IFERROR(@this.delta/@this.q1,0)" },
              ],
              rows: [
                { metric: "Ending ARR", q1: "=@Assumptions.StartARR", q2: "=ROUND(@this.q1*(1+@Assumptions.Growth),2)" },
                { metric: "Flat Line", q1: 2.0, q2: 2.0 },
              ],
              summaryRow: { label: "Total", ops: { q1: "SUM", q2: "SUM", delta: "SUM", growth: { op: "RATIO", numerator: "delta", denominator: "q1" } } },
            },
            {
              kind: "chart",
              type: "column",
              title: "Summary Comparison ($M)",
              source: "@UnitEconomics.(metric,q1,q2)[header:*]",
              anchor: { col: "H", row: 2, widthCols: 8, heightRows: 14 },
            },
          ],
        },
      ],
    });

    const compiled = compileWorkbook(normalized.spec);
    expect(compiled.ok).toBe(true);

    // Balanced KPI tiles across 5-col UnitEconomics (A:B, C:D, E -> c2 = 5)
    const execLayout = compiled.layouts["Executive_Summary"];
    const kpiPlaced = execLayout.blocks.find((b) => b.kind === "kpi-banner");
    expect(kpiPlaced?.kind).toBe("kpi-banner");
    if (kpiPlaced?.kind === "kpi-banner") {
      expect(kpiPlaced.rect.c2).toBe(5);
      expect(kpiPlaced.items.map((i) => [i.col, i.colEnd])).toEqual([[1, 2], [3, 4], [5, 5]]);
    }

    const res = await new ExcelJsSheetAdapter().runBatch(compiled.commands, undefined, {
      comboId: normalized.spec.combo,
      fontFamily: "Inter",
    });
    expect(res.ok, res.errors.join("; ")).toBe(true);

    const audited = await auditXlsxBuffer(res.buffer);
    expect(audited.ok, audited.errors.map((e) => e.message).join("; ")).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(res.buffer) as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const execWs = wb.getWorksheet("Executive_Summary")!;
    expect((execWs.model.merges ?? []).length).toBeGreaterThanOrEqual(4); // A1:E1, A2:E2, KPI merges

    const files = unzipSync(res.buffer);
    const stylesXml = decodeUtf8(files["xl/styles.xml"]);
    expect(stylesXml).not.toContain('val="Calibri"');
    expect(stylesXml).toContain('val="Inter"');

    const sheet2Xml = decodeUtf8(files["xl/worksheets/sheet2.xml"]);
    expect(sheet2Xml).toContain("<mergeCells");
    expect(sheet2Xml).toContain('type="dataBar"');
    expect(sheet2Xml.indexOf("<sheetData")).toBeLessThan(sheet2Xml.indexOf("<mergeCells"));
    expect(sheet2Xml.indexOf("<mergeCells")).toBeLessThan(sheet2Xml.indexOf("<conditionalFormatting"));
    expect(sheet2Xml.indexOf("<conditionalFormatting")).toBeLessThan(sheet2Xml.indexOf("<printOptions"));
    expect(sheet2Xml.indexOf("<printOptions")).toBeLessThan(sheet2Xml.indexOf("<pageMargins"));
    expect(sheet2Xml.indexOf("<pageMargins")).toBeLessThan(sheet2Xml.indexOf("<pageSetup"));
    expect(sheet2Xml.indexOf("<pageSetup")).toBeLessThan(sheet2Xml.indexOf("<drawing"));
  });

  it("generates a clean-room v0.4 2nd Official showcase (v1.xlsx + v1.pptx) in one execute() turn", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-v04-showcase-"));
    try {
      const manifest = createProjectManifest("Acme Cloud Series B");
      const script = `
        forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
        forma.sheets.createWorkbook({
          title: "Acme Cloud — Series B Financial Model",
          combo: "swiss-editorial-sheet",
          fontFamily: "Inter",
          sheets: [
            {
              name: "Assumptions",
              title: "ACME CLOUD — MODEL ASSUMPTIONS",
              subtitle: "Series B Operating Drivers",
              blocks: [{
                kind: "assumptions", id: "Assumptions",
                rows: [
                  { key: "StartingARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "Assump_StartingARR" },
                  { key: "GrossMargin", label: "Gross Margin", value: 0.82, unit: "%", format: "percent", formulaName: "Assump_GrossMargin" },
                  { key: "NRR", label: "Net Dollar Retention", value: 1.24, unit: "%", format: "percent", formulaName: "Assump_NRR" },
                  { key: "OpexRatio", label: "Opex % of Revenue", value: 0.45, unit: "%", format: "percent", formulaName: "Assump_OpexRatio" },
                  { key: "GrowthDriver", label: "Quarterly Growth Driver", value: 0.25, unit: "%", format: "percent", formulaName: "Assump_GrowthDriver" }
                ]
              }]
            },
            {
              name: "ARR_Model",
              title: "ACME CLOUD — ARR MODEL",
              subtitle: "Driver-based quarterly forecast, 2026 Q1 - 2027 Q2",
              fitToWidth: 1, fitToHeight: false, freeze: "B4",
              blocks: [
                {
                  kind: "table", name: "QuarterlyARR",
                  columns: [
                    { key: "quarter", label: "Quarter", type: "text", isRowKey: true, width: 12 },
                    { key: "begin_arr", label: "Begin ARR ($M)", type: "currency_m" },
                    { key: "net_new_arr", label: "Net New ARR ($M)", type: "currency_m", formula: "=ROUND(@this.begin_arr*@Assumptions.GrowthDriver,2)" },
                    { key: "ending_arr", label: "Ending ARR ($M)", type: "currency_m", formula: "=ROUND(@this.begin_arr+@this.net_new_arr,2)" },
                    { key: "gross_profit", label: "Gross Profit ($M)", type: "currency_m", formula: "=ROUND(@this.ending_arr*@Assumptions.GrossMargin,2)" },
                    { key: "opex", label: "Opex ($M)", type: "currency_m", formula: "=ROUND(@this.ending_arr*@Assumptions.OpexRatio,2)" },
                    { key: "op_income", label: "Operating Income ($M)", type: "currency_m", formula: "=ROUND(@this.gross_profit-@this.opex,2)" },
                    { key: "op_margin", label: "Operating Margin", type: "percent", formula: "=IFERROR(ROUND(@this.op_income/@this.ending_arr,2),0)" }
                  ],
                  rows: [
                    { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartingARR" },
                    { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                    { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                    { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' },
                    { quarter: "2027 Q1", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q4"]' },
                    { quarter: "2027 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2027 Q1"]' }
                  ],
                  summaryRow: { label: "Total / Avg", ops: { begin_arr: "AVERAGE", net_new_arr: "SUM", ending_arr: "AVERAGE", gross_profit: "SUM", opex: "SUM", op_income: "SUM", op_margin: { op: "RATIO", numerator: "op_income", denominator: "ending_arr" } } }
                },
                { kind: "chart", type: "column", title: "Quarterly Ending ARR ($M)", source: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]", anchor: { col: "J", row: 2, widthCols: 10, heightRows: 15 } }
              ]
            },
            {
              name: "Executive_Summary",
              title: "EXECUTIVE SUMMARY",
              subtitle: "Live view of the Acme Cloud Series B model",
              hideGridlines: true, fitToWidth: 1, fitToHeight: false,
              blocks: [
                {
                  kind: "kpi-banner",
                  items: [
                    { label: "Q4 Ending ARR", formula: '=@QuarterlyARR.ending_arr["2026 Q4"]', format: "currency_m", delta: "FY26 Exit" },
                    { label: "Gross Margin", formula: "=@Assumptions.GrossMargin", format: "percent", delta: "Unit Anchor" },
                    { label: "2027 Q2 ARR", formula: '=@QuarterlyARR.ending_arr["2027 Q2"]', format: "currency_m", delta: "Forward Run-Rate" }
                  ]
                },
                {
                  kind: "table", name: "UnitEconomics", dataBars: true,
                  columns: [
                    { key: "metric", label: "Metric", type: "text", isRowKey: true, width: 20 },
                    { key: "q4_2026", label: "2026 Q4", type: "currency_m" },
                    { key: "q2_2027", label: "2027 Q2", type: "currency_m" },
                    { key: "delta", label: "Delta", type: "currency_m", formula: "=ROUND(@this.q2_2027-@this.q4_2026,2)", dataBars: true },
                    { key: "growth_pct", label: "Growth %", type: "percent", formula: "=IFERROR(ROUND(@this.delta/@this.q4_2026,2),0)" }
                  ],
                  rows: [
                    { metric: "Ending ARR", q4_2026: '=@QuarterlyARR.ending_arr["2026 Q4"]', q2_2027: '=@QuarterlyARR.ending_arr["2027 Q2"]' },
                    { metric: "Gross Profit", q4_2026: '=@QuarterlyARR.gross_profit["2026 Q4"]', q2_2027: '=@QuarterlyARR.gross_profit["2027 Q2"]' },
                    { metric: "Operating Income", q4_2026: '=@QuarterlyARR.op_income["2026 Q4"]', q2_2027: '=@QuarterlyARR.op_income["2027 Q2"]' }
                  ],
                  summaryRow: { label: "Total / Avg", ops: { q4_2026: "SUM", q2_2027: "SUM", delta: "SUM", growth_pct: { op: "RATIO", numerator: "delta", denominator: "q4_2026" } } }
                },
                { kind: "chart", type: "line", title: "Unit Economics Trajectory ($M)", source: "@UnitEconomics.(metric,q4_2026,q2_2027)[header:*]", anchor: { col: "H", row: 2, widthCols: 10, heightRows: 15 } }
              ]
            }
          ]
        });
        forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2026 Q4"]', formatType: "currency_m" });
        forma.links.publishScalar("q2_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2027 Q2"]', formatType: "currency_m" });
        forma.links.publishScalar("q4_opinc", { sheet: "ARR_Model", cell: '@QuarterlyARR.op_income["2026 Q4"]', formatType: "currency_m" });
        forma.links.publishScalar("gm", { sheet: "Assumptions", cell: "@Assumptions.GrossMargin", formatType: "percent" });
        forma.links.publishScalar("nrr", { sheet: "Assumptions", cell: "@Assumptions.NRR", formatType: "percent" });
        forma.links.publishSeries("arr_by_quarter", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,begin_arr,net_new_arr,ending_arr)[header:*]" });
        forma.createDeck({
          title: "Acme Cloud Series B",
          combo: "editorial-serif",
          slides: [
            {
              id: "s01", archetype: "title", variant: "split-hero",
              slots: {
                eyebrow: "01 / EXECUTIVE COVER",
                title: "Acme Cloud Series B",
                subtitle: "Compounding enterprise ARR tied directly to our live operating model.",
                footer: "ACME CLOUD  ·  SERIES B",
                heroStats: [
                  { label: "2026 Q4 Exit ARR", value: "{{links.q4_arr}}", delta: "{{links.nrr}} NRR", accent: true },
                  { label: "Gross Margin", value: "{{links.gm}}", delta: "Sustained leverage" },
                  { label: "2027 Q2 Run-Rate", value: "{{links.q2_arr}}", delta: "Verified model" }
                ]
              }
            },
            {
              id: "s02", archetype: "canvas", cardStyle: "hairline",
              subheadline: "Every figure links live to ARR_Model in v1.xlsx with zero manual transcription.",
              sourceFootnote: "Source: Acme Cloud ARR_Model (v1.xlsx)",
              slots: {
                eyebrow: "02 / TRACTION",
                heading: "Traction, Live from the Model",
                blocks: [
                  { col: 1, row: 1, colSpan: 4, rowSpan: 3, kind: "metric", style: "dark", label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "{{links.nrr}} NRR", morphKey: "q4_arr" },
                  { col: 1, row: 4, colSpan: 4, rowSpan: 3, kind: "stat-row", style: "hairline", stats: [{ label: "Q4 Op Inc", value: "{{links.q4_opinc}}", accent: true }, { label: "Gross Margin", value: "{{links.gm}}" }] },
                  { col: 5, row: 1, colSpan: 8, rowSpan: 4, kind: "chart", style: "card", title: "Quarterly ARR Trajectory ($M)", chart: { type: "bar", dataLink: "arr_by_quarter", spotlightSeries: "Ending ARR ($M)" } },
                  {
                    col: 5, row: 5, colSpan: 8, rowSpan: 2, kind: "vector", style: "card", morphKey: "pipeline_vec",
                    title: "Deterministic Sync Architecture", viewBoxW: 640, viewBoxH: 88,
                    layers: [
                      // Stage 1: v1.xlsx
                      { kind: "rect", x: 6, y: 12, w: 124, h: 64, rx: 8, fill: "textPrimary", fillOpacity: 0.04, stroke: "textPrimary", strokeWidthPt: 1.0 },
                      { kind: "rect", x: 18, y: 24, w: 22, h: 18, rx: 2, fill: "textPrimary", fillOpacity: 0.14, stroke: "textPrimary", strokeWidthPt: 0.9 },
                      { kind: "line", x1: 18, y1: 31, x2: 40, y2: 31, stroke: "textPrimary", strokeWidthPt: 0.8 },
                      { kind: "line", x1: 28, y1: 24, x2: 28, y2: 42, stroke: "textPrimary", strokeWidthPt: 0.8 },
                      { kind: "text", x: 46, y: 22, w: 76, h: 22, text: "v1.xlsx", fontSizePt: 10.5, bold: true, color: "textPrimary", align: "left" },
                      { kind: "text", x: 16, y: 48, w: 106, h: 20, text: "68 live <f>", fontSizePt: 8.5, color: "muted", align: "left" },
                      // Connector 1 -> 2
                      { kind: "line", x1: 134, y1: 44, x2: 162, y2: 44, stroke: "muted", strokeWidthPt: 1.4, strokeDash: "dashed" },
                      { kind: "polygon", points: "160,39 169,44 160,49", fill: "muted" },
                      // Stage 2: QuickJS
                      { kind: "rect", x: 174, y: 12, w: 124, h: 64, rx: 8, fill: "textPrimary", fillOpacity: 0.04, stroke: "textPrimary", strokeWidthPt: 1.0 },
                      { kind: "circle", cx: 194, cy: 33, r: 9, fill: "textPrimary", fillOpacity: 0.12, stroke: "textPrimary", strokeWidthPt: 1.0 },
                      { kind: "path", d: "M191,29 L188,33 L191,37 M197,29 L200,33 L197,37", stroke: "textPrimary", strokeWidthPt: 1.1 },
                      { kind: "text", x: 208, y: 22, w: 82, h: 22, text: "QuickJS", fontSizePt: 10.5, bold: true, color: "textPrimary", align: "left" },
                      { kind: "text", x: 184, y: 48, w: 106, h: 20, text: "Sync Sandbox", fontSizePt: 8.5, color: "muted", align: "left" },
                      // Connector 2 -> 3
                      { kind: "line", x1: 302, y1: 44, x2: 330, y2: 44, stroke: "accent", strokeWidthPt: 1.5 },
                      { kind: "polygon", points: "328,39 337,44 328,49", fill: "accent" },
                      // Stage 3: forma.links (highlighted)
                      { kind: "rect", x: 342, y: 12, w: 132, h: 64, rx: 8, fill: "accent", fillOpacity: 0.12, stroke: "accent", strokeWidthPt: 1.4 },
                      { kind: "circle", cx: 362, cy: 33, r: 9, fill: "accent", fillOpacity: 0.92 },
                      { kind: "circle", cx: 362, cy: 33, r: 3.5, fill: "surface" },
                      { kind: "text", x: 376, y: 22, w: 92, h: 22, text: "forma.links", fontSizePt: 10.5, bold: true, color: "accent", align: "left" },
                      { kind: "text", x: 352, y: 48, w: 112, h: 20, text: "23 Consumers", fontSizePt: 8.5, color: "textPrimary", align: "left" },
                      // Connector 3 -> 4
                      { kind: "line", x1: 478, y1: 44, x2: 506, y2: 44, stroke: "accent", strokeWidthPt: 1.5 },
                      { kind: "polygon", points: "504,39 513,44 504,49", fill: "accent" },
                      // Stage 4: v1.pptx (dark charcoal card)
                      { kind: "rect", x: 518, y: 12, w: 116, h: 64, rx: 8, fill: "textPrimary" },
                      { kind: "polyline", points: [530, 41, 538, 32, 545, 36, 554, 24], stroke: "accent", strokeWidthPt: 2 },
                      { kind: "text", x: 560, y: 22, w: 68, h: 22, text: "v1.pptx", fontSizePt: 10.5, bold: true, color: "inverse", align: "left" },
                      { kind: "text", x: 528, y: 48, w: 96, h: 20, text: "6 Live Slides", fontSizePt: 8.5, color: "inverse", align: "left" }
                    ]
                  }
                ]
              }
            },
            {
              id: "s03", archetype: "metric-cards", variant: "hero-plus-two",
              slots: {
                eyebrow: "03 / KEY METRICS",
                heading: "The Numbers Behind the Round",
                cards: [
                  { label: "2027 Q2 Run-Rate", value: "{{links.q2_arr}}", delta: "Forward exit run-rate" },
                  { label: "2026 Q4 Exit ARR", value: "{{links.q4_arr}}", delta: "Base exit milestone" },
                  { label: "Gross Margin", value: "{{links.gm}}", delta: "Durable SaaS economics" }
                ]
              }
            },
            {
              id: "s04", archetype: "diagram", variant: "numbered-pillars",
              slots: {
                eyebrow: "04 / ARCHITECTURE",
                heading: "One Source of Truth, End to End",
                diagramType: "flow",
                nodes: [
                  { id: "assumptions", label: "Assumptions", sublabel: "Five input drivers", stepBadge: "01", icon: "sliders" },
                  { id: "arr_engine", label: "ARR Engine", sublabel: "Six-quarter forecast", stepBadge: "02", icon: "calculator" },
                  { id: "forma_links", label: "Forma Links", sublabel: "Live scalars & series", stepBadge: "03", icon: "link", highlight: true },
                  { id: "board_deck", label: "Board Deck", sublabel: "Series B narrative", stepBadge: "04", icon: "presentation" }
                ],
                edges: [
                  { from: "assumptions", to: "arr_engine" },
                  { from: "arr_engine", to: "forma_links" },
                  { from: "forma_links", to: "board_deck" }
                ]
              }
            },
            {
              id: "s05", archetype: "two-column", variant: "stat-led", cardStyle: "hairline",
              slots: {
                eyebrow: "05 / POSITIONING",
                heading: "Why Acme Cloud Wins",
                left: { title: "Operating Leverage", stats: [{ value: "{{links.nrr}}", label: "Net Retention" }], body: "Driver-based expansion keeps net new ARR compounding efficiently." },
                right: { title: "Live Economics", stats: [{ value: "{{links.q4_opinc}}", label: "Q4 Op Income" }], bullets: ["Gross margin {{links.gm}} at scale", "Forward ARR {{links.q2_arr}}"] }
              }
            },
            {
              id: "s06", archetype: "comparison", variant: "spotlight-column",
              slots: {
                eyebrow: "06 / RUN-RATE",
                heading: "2027 Q2 Horizon: {{links.q2_arr}}",
                heroMetrics: [{ label: "Exit ARR", value: "{{links.q2_arr}}" }, { label: "Gross Margin", value: "{{links.gm}}" }],
                columns: ["Metric", "2026 Q4 Exit", "2027 Q2 Run-Rate"],
                rows: [
                  { label: "Ending ARR", values: ["{{links.q4_arr}}", "{{links.q2_arr}}"] },
                  { label: "Gross Margin", values: ["{{links.gm}}", "{{links.gm}}"] }
                ],
                highlightColumn: "2027 Q2 Run-Rate"
              }
            }
          ]
        });
        return forma.links.sync();
      `;
      const exec = await executeFormaScript(script, createDefaultDeck("Init"), {}, { manifest });
      expect(exec.ok, exec.error).toBe(true);
      expect(exec.audit?.slides.autoFitDowngrades).toEqual([]);
      expect(exec.audit?.sheets.formulaCount).toBeGreaterThanOrEqual(68);
      expect(exec.audit?.sheets.formulaErrors).toBe(0);

      const compiledSheets = compileWorkbook(exec.workbook!);
      const xlsxRes = await new ExcelJsSheetAdapter().runBatch(
        compiledSheets.commands,
        path.join(tmpDir, "v1.xlsx"),
        { comboId: exec.workbook!.combo, fontFamily: "Inter" },
      );
      expect(xlsxRes.ok).toBe(true);
      expect(xlsxRes.nativeCharts).toBe(2);

      const pptxRes = await new PureTsPptxAdapter().exportPptx(exec.compileDeck);
      expect(pptxRes.validatedSlides).toBe(6);
      expect(pptxRes.chartPartNames?.length).toBeGreaterThanOrEqual(1);
      const pFiles = unzipSync(pptxRes.buffer);
      expect(Object.keys(pFiles)).not.toContain("ppt/media/forma_");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("Phase 6: compiles multi-layer filled <a:custGeom> vectors with non-square viewBox, semantic contrast, <p:grpSp>, and Morph", async () => {
    expect(estimateContractTokens(SUITE_CONTRACT)).toBeLessThanOrEqual(1100);

    // Direct multi-layer non-square SVG XML test covering all 6 primitives + fillOpacity + strokeDash
    const directXml = buildCustomGeomShapeXml(
      {
        kind: "svg",
        name: "forma_s01_canvas_vec_1_svg",
        targetGroup: "blocks",
        x: 1,
        y: 2,
        w: 4,
        h: 1.6,
        viewBox: 200,
        viewBoxW: 200,
        viewBoxH: 80,
        color: "#111214",
        paths: [],
        layers: [
          { kind: "rect", x: 4, y: 4, w: 192, h: 72, rx: 12, fill: "#E84D37", fillOpacity: 0.15, stroke: "#111214", strokeWidthPt: 1.5, strokeDash: "dashed" },
          { kind: "circle", cx: 36, cy: 40, r: 16, fill: "#E84D37" },
          { kind: "line", x1: 60, y1: 40, x2: 120, y2: 40, stroke: "#1E3A8A", strokeWidthPt: 2, strokeDash: "dotted" },
          { kind: "polygon", points: "124,24 148,40 124,56", fill: "#1E3A8A" },
          { kind: "polyline", points: [156, 54, 170, 26, 186, 44], stroke: "#111214", strokeWidthPt: 2 },
          { kind: "path", d: "M10,70 C40,58 70,58 100,70", stroke: "#E84D37", strokeWidthPt: 1.25 },
        ],
      },
      9000,
      "!!forma_vec_motif",
    );
    expect(directXml).toContain("<p:grpSp>");
    expect(directXml).toContain('name="!!forma_vec_motif"');
    expect(directXml).toContain('w="200000" h="80000"');
    expect(directXml).toContain('<a:alpha val="15000"/>');
    expect(directXml).toContain('<a:prstDash val="dash"/>');
    expect(directXml).toContain('<a:prstDash val="dot"/>');
    expect(directXml).toContain("<a:cubicBezTo>");
    expect(directXml).toContain("<a:close/>");

    // End-to-end canvas + bento multi-layer vector compilation with semantic tokens & dark surface contrast
    const res = await executeFormaScript(
      `
      return forma.createDeck({
        title: "Phase 6 Vector Test",
        combo: "editorial-serif",
        slides: [
          {
            id: "s01",
            archetype: "canvas",
            slots: {
              eyebrow: "01 / VECTOR ENGINE",
              heading: "AI Multi-Layer Primitives",
              blocks: [
                {
                  col: 1, row: 1, colSpan: 6, rowSpan: 6,
                  kind: "vector", style: "dark", morphKey: "arch_motif",
                  title: "Signal Flow Schematic",
                  viewBoxW: 240, viewBoxH: 120,
                  layers: [
                    { kind: "rect", x: 10, y: 20, w: 60, h: 80, rx: 10, fill: "surface", fillOpacity: 0.2, stroke: "accent", strokeWidthPt: 1.5, strokeDash: "dashed" },
                    { kind: "circle", cx: 120, cy: 60, r: 22, fill: "accent" },
                    { kind: "line", x1: 72, y1: 60, x2: 96, y2: 60, stroke: "primary", strokeWidthPt: 2, strokeDash: "dotted" },
                    { kind: "polygon", points: "164,34 216,60 164,86", fill: "muted", stroke: "surface", strokeWidthPt: 1 }
                  ]
                },
                {
                  col: 7, row: 1, colSpan: 6, rowSpan: 6,
                  kind: "diagram", style: "card",
                  title: "Reactive Link Pipeline",
                  flowSpec: "Assumptions [sliders] -> ARR Engine [calculator] => *Live Links* [link] -> Board Deck",
                  diagramType: "flow"
                }
              ]
            }
          },
          {
            id: "s02",
            archetype: "bento",
            slots: {
              eyebrow: "02 / BENTO VECTOR",
              heading: "Matched Morph Vector",
              blocks: [
                {
                  colSpan: 12, rowSpan: 2, kind: "vector", morphKey: "arch_motif",
                  title: "Morphed Multi-Layer Signal",
                  viewBoxW: 240, viewBoxH: 120,
                  layers: [
                    { kind: "rect", x: 10, y: 15, w: 220, h: 90, rx: 12, fill: "accent", fillOpacity: 0.12, stroke: "primary", strokeWidthPt: 1.5 },
                    { kind: "polyline", points: [24, 90, 76, 62, 130, 74, 210, 28], stroke: "accent", strokeWidthPt: 2.5 }
                  ]
                }
              ]
            }
          }
        ]
      });
      `,
      createDefaultDeck("Vector Engine"),
    );

    expect(res.ok, res.error).toBe(true);
    const compiledS1 = lintDeck(res.compileDeck, { autoHealContrast: true }).compiledSlides.get("s01")!;
    const darkBg = compiledS1.elements.find((e) => e.kind === "rect" && e.name.includes("canvas_card_1"));
    const vecEl = compiledS1.elements.find((e) => e.kind === "svg" && e.layers && e.layers.length === 4);
    expect(vecEl?.kind).toBe("svg");
    if (vecEl?.kind === "svg" && darkBg?.kind === "rect") {
      expect(vecEl.viewBoxW).toBe(240);
      expect(vecEl.viewBoxH).toBe(120);
      for (const layer of vecEl.layers ?? []) {
        if (layer.fill && layer.fill !== "none") {
          expect(contrastRatio(layer.fill, darkBg.fill)).toBeGreaterThanOrEqual(3.0);
        }
        if (layer.stroke && layer.stroke !== "none") {
          expect(contrastRatio(layer.stroke, darkBg.fill)).toBeGreaterThanOrEqual(3.0);
        }
      }
    }

    const exported = await new PureTsPptxAdapter().exportPptx(res.compileDeck);
    const files = unzipSync(exported.buffer);
    const slide1Xml = decodeUtf8(files["ppt/slides/slide1.xml"]);
    const slide2Xml = decodeUtf8(files["ppt/slides/slide2.xml"]);
    expect(validateSlideXml(slide1Xml).ok).toBe(true);
    expect(validateSlideXml(slide2Xml).ok).toBe(true);
    expect(slide1Xml).toContain("<p:grpSp>");
    expect(slide1Xml).toContain("<a:custGeom>");
    expect(slide1Xml).toContain('name="!!forma_arch_motif_svg"');
    expect(slide2Xml).toContain('name="!!forma_arch_motif_svg"');
    expect(slide1Xml).toContain("<a:stCxn");
    expect(Object.keys(files)).not.toContain("ppt/media/forma_");
  });

  it("Phase 6: supports flowSpec shorthand, container groups, swimlane, and flywheel with zero overlaps and glued connectors", async () => {
    const expanded = parseFlowSpec("Assumptions [sliders] -> ARR Engine [calculator] => *Live Links* [link] -> Board Deck", "flywheel");
    expect(expanded.nodes).toHaveLength(4);
    expect(expanded.nodes[0]).toMatchObject({ id: "assumptions", label: "Assumptions", icon: "sliders" });
    expect(expanded.nodes[2]).toMatchObject({ id: "live_links", label: "Live Links", icon: "link", highlight: true });
    expect(expanded.edges).toEqual([
      { from: "assumptions", to: "arr_engine" },
      { from: "arr_engine", to: "live_links" },
      { from: "live_links", to: "board_deck" },
      { from: "board_deck", to: "assumptions" },
    ]);

    const res = await executeFormaScript(
      `
      return forma.createDeck({
        title: "Diagram Overhaul Test",
        combo: "editorial-serif",
        slides: [
          {
            id: "s01",
            archetype: "diagram",
            slots: {
              eyebrow: "01 / SWIMLANE",
              heading: "Cross-Team Model Workflow",
              diagramType: "swimlane",
              flowSpec: "Drivers [sliders] -> Forecast [calculator] => *Published Links* [link] -> Board Slides [presentation]",
              groups: [
                { id: "fpna", label: "FP&A Model", nodeIds: ["drivers", "forecast"], style: "subtle" },
                { id: "exec", label: "Executive Narrative", nodeIds: ["published_links", "board_slides"], style: "accent" }
              ]
            }
          },
          {
            id: "s02",
            archetype: "diagram",
            slots: {
              eyebrow: "02 / FLYWHEEL",
              heading: "Net Retention Compounding",
              diagramType: "flywheel",
              flowSpec: "Land *Enterprise* [users] -> Adopt Workflow [activity] => *124% NRR* [trending-up] -> Referrals [share-2]"
            }
          },
          {
            id: "s03",
            archetype: "diagram",
            slots: {
              eyebrow: "03 / GROUPED FLOW",
              heading: "Grouped System Architecture",
              diagramType: "flow",
              flowSpec: "Ingest -> Compile => Sync -> Export",
              groups: [
                { id: "g1", label: "Input Phase", nodeIds: ["ingest", "compile"], style: "subtle" },
                { id: "g2", label: "Delivery Phase", nodeIds: ["sync", "export"], style: "dark" }
              ]
            }
          }
        ]
      });
      `,
      createDefaultDeck("Diagrams"),
    );

    expect(res.ok, res.error).toBe(true);
    const lint = lintDeck(res.compileDeck, { autoHealContrast: true });
    expect(lint.ok, lint.errors.map((e) => e.reason).join("; ")).toBe(true);

    const exported = await new PureTsPptxAdapter().exportPptx(res.compileDeck);
    const files = unzipSync(exported.buffer);
    for (const sk of ["ppt/slides/slide1.xml", "ppt/slides/slide2.xml", "ppt/slides/slide3.xml"]) {
      const sXml = decodeUtf8(files[sk]);
      expect(validateSlideXml(sXml).ok).toBe(true);
      expect(sXml).toContain("<a:stCxn");
      expect(sXml).toContain("<a:endCxn");
    }
    const flywheelXml = decodeUtf8(files["ppt/slides/slide2.xml"]);
    expect(flywheelXml).toContain('prst="ellipse"');
  });
});
