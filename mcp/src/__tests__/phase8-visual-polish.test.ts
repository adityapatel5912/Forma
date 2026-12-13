import { unzipSync } from "fflate";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { ExcelJsSheetAdapter } from "../core/sheets/adapter.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { normalizeWorkbookInput, normalizeSheetInput } from "../core/sheets/normalizer.js";
import { createDefaultWorkbook, WorkbookSpecSchema } from "../core/sheets/schema.js";
import { createProjectManifest } from "../core/shared/project.js";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { compileNativeSlide } from "../core/slides/archetypes.js";
import { lintDeck } from "../core/slides/linter.js";
import { normalizeSlideInput } from "../core/slides/normalizer/index.js";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { contrastRatio } from "../core/slides/contrast.js";
import { createDefaultDeck, DeckDocumentSchema, type NativeSlide } from "../core/slides/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

describe("Phase 8 (v0.3.2): Visual Craft & Editorial Polish (Sheets + Slides)", () => {
  it("enforces Excel title banners, row rhythm >=20, alignment/indent, KPI inherited formats, fitToHeight=0, and 2 native charts", async () => {
    const normalized = normalizeWorkbookInput({
      title: "Acme Cloud — Series B Model",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Assumptions",
          title: "ACME CLOUD — ASSUMPTIONS",
          subtitle: "Q1 2026 -> Q2 2027 | live drivers",
          fitToHeight: false,
          blocks: [
            {
              id: "Assumptions",
              kind: "assumptions",
              headers: ["Assumption", "Value", "Unit", "Formula Name"],
              extraColumns: [
                { key: "unit", header: "Unit" }, // Duplicate/redundant must be deduplicated cleanly
                { key: "formulaName", header: "Formula Name" },
              ],
              rows: [
                { key: "StartARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m", formulaName: "Assump_StartARR" },
                { key: "QoQGrowth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent", formulaName: "Assump_Growth" },
              ],
            },
          ],
        },
        {
          name: "ARR_Model",
          title: "ACME CLOUD — SERIES B MODEL",
          subtitle: "Q1 2026 -> Q2 2027 | live formulas",
          fitToHeight: false,
          cellOverrides: {
            H1: "2026 Q4 Exit",
            H2: "=C7",
          },
          blocks: [
            {
              id: "QuarterlyARR",
              kind: "table",
              name: "QuarterlyARR",
              columns: [
                { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*(1+@Assumptions.QoQGrowth),2)" },
              ],
              rows: [
                { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartARR" },
                { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' },
              ],
              summaryRow: { label: "Average", ops: { ending_arr: "AVERAGE" } },
            },
            {
              kind: "chart",
              type: "column",
              title: "Quarterly ARR ($M)",
              source: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]",
            },
          ],
        },
        {
          name: "Executive_Summary",
          blocks: [
            {
              kind: "kpi-banner",
              items: [
                { label: "Ending ARR", formula: '=@QuarterlyARR.ending_arr["2026 Q4"]', delta: "FY26 Exit" },
                { label: "QoQ Growth", formula: "=@Assumptions.QoQGrowth", delta: "Baseline" },
              ],
            },
            {
              kind: "chart",
              type: "column",
              title: "Ending ARR Trajectory ($M)",
              categoriesRef: "@QuarterlyARR.quarter[*]",
              seriesRefs: ["@QuarterlyARR.ending_arr[*]"],
            },
          ],
        },
      ],
    });

    const compiled = compileWorkbook(normalized.spec);
    expect(compiled.ok).toBe(true);

    // Assumptions 4-column dedupe check (never 5 columns with duplicate Unit)
    const assumpLayout = compiled.layouts["Assumptions"].blocks.find((b) => b.kind === "assumptions");
    expect(assumpLayout?.kind === "assumptions" ? assumpLayout.headers : []).toEqual([
      "Assumption",
      "Value",
      "Unit",
      "Formula Name",
    ]);

    const adapter = new ExcelJsSheetAdapter();
    const res = await adapter.runBatch(compiled.commands, undefined, { comboId: normalized.spec.combo });
    expect(res.ok).toBe(true);
    expect(res.nativeCharts).toBe(2);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(res.buffer) as unknown as Parameters<typeof wb.xlsx.load>[0]);

    const assumpWs = wb.getWorksheet("Assumptions")!;
    expect(assumpWs.views?.[0]?.showGridLines).toBe(true);
    expect(assumpWs.getCell("A1").value).toBe("ACME CLOUD — ASSUMPTIONS");
    expect(assumpWs.getRow(1).height).toBe(32);
    expect(assumpWs.getRow(4).height).toBe(30); // table header shifted below banner
    expect(assumpWs.getRow(5).height).toBe(21); // data row >= 20
    expect(assumpWs.getCell("B5").alignment?.horizontal).toBe("right");
    expect(assumpWs.getCell("B5").alignment?.vertical).toBe("middle");
    expect(assumpWs.getCell("B5").alignment?.indent).toBe(1);
    expect(assumpWs.getCell("B5").border?.bottom?.style).toBe("thin");
    expect(assumpWs.pageSetup.fitToHeight).toBe(0);
    expect(assumpWs.pageSetup.margins?.left).toBe(0.4);

    const modelWs = wb.getWorksheet("ARR_Model")!;
    // H2 override (=C7) inherited currency_m format & column H widened >= 14
    expect(modelWs.getCell("H2").numFmt).toBe('$#,##0.0"M";($#,##0.0"M")');
    expect(modelWs.getColumn("H").width).toBeGreaterThanOrEqual(14);
    expect(modelWs.getRow(5).height).toBe(21);
    expect(modelWs.getRow(9).height).toBe(26);
    // Even data row carries #FAF9F6 zebra fill
    expect((modelWs.getCell("A6").fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb).toBe("FFFAF9F6");

    const summaryWs = wb.getWorksheet("Executive_Summary")!;
    expect(summaryWs.views?.[0]?.showGridLines).toBe(false);
    // Inherited formats even when KPI items omit explicit `format`!
    expect(summaryWs.getCell("A2").numFmt).toBe('$#,##0.0"M";($#,##0.0"M")');
    expect(summaryWs.getCell("B2").numFmt).toBe("0.0%;(0.0%)");
    expect(summaryWs.getRow(2).height).toBe(30);

    const files = unzipSync(res.buffer);
    const chartFiles = ["xl/charts/chart1.xml", "xl/charts/chart2.xml"];
    for (const cFile of chartFiles) {
      const xml = decodeUtf8(files[cFile]);
      expect(xml).toContain("<c:chartSpace");
      expect(xml).toContain("<c:majorGridlines>");
      expect(xml).toContain("<c:dLbls>");
      expect(xml).toContain("<c:showVal val=\"1\"/>");
      expect(xml).toContain('sz="900"');
      expect(xml).toContain('<c:gapWidth val="80"/>');
      expect(xml).toContain('E5E1D8');
    }
  });

  it("produces >=80pt cover, >=36pt inner headings, >=30pt KPI vs 12pt labels, 12pt eyebrows, footers, live Bento chart, arrowheads, and clean state", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      // Verify schema normalization aliases work cleanly without failing
      const normComp = normalizeSlideInput({
        layout: "table",
        kicker: "06 / Comparison",
        heading: "Model Tiers",
        highlight: "2027 Q2",
        columns: ["Metric", "2026 Q4", "2027 Q2 Run-Rate"],
        rows: [["Ending ARR", "$11.7M", "$18.3M"]],
      });
      expect(normComp.archetype).toBe("comparison");
      expect(normComp.slots.highlightColumn).toBe("2027 Q2");

      const manifest = createProjectManifest("diag");
      manifest.artifacts.sheets.push({ id: "model", path: "book.forma.json" });
      manifest.artifacts.slides.push({ id: "deck", path: "deck.forma.json" });
      // Seed a stale removed slot to prove consumer pruning removes it cleanly
      manifest.links["q4_arr"] = {
        kind: "scalar",
        source: { artifactId: "model", sheet: "ARR_Model", ref: "C7" },
        raw: 11.73,
        formatted: "$11.7M",
        formatType: "currency_m",
        hash: "sha256:old",
        verifiedBy: "static-fallback",
        consumers: [{ artifactId: "deck", slideId: "s02", slot: "blocks[0].staleRemovedSlot", locked: false }],
      };

      const script = `
        forma.sheets.createWorkbook({
          title: "Acme Cloud - Series B Model",
          combo: "emerald-executive",
          sheets: [
            { name: "Assumptions", blocks: [{ kind: "assumptions", id: "Assumptions", rows: [
              { key: "StartARR", label: "Start ARR", value: 4.8, unit: "$M", format: "currency_m" },
              { key: "Growth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent" }
            ] }] },
            { name: "ARR_Model", blocks: [
              { id: "QuarterlyARR", kind: "table", name: "QuarterlyARR",
                columns: [
                  { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                  { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                  { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(@this.begin_arr*(1+@Assumptions.Growth),2)" }
                ],
                rows: [
                  { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartARR" },
                  { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                  { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                  { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' }
                ],
                summaryRow: { label: "Average", ops: { ending_arr: "AVERAGE" } }
              }
            ] }
          ]
        });
        forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending_arr["2026 Q4"]', formatType: "currency_m" });
        forma.links.publishSeries("arr_trajectory", { sheet: "ARR_Model", range: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]" });
        forma.createDeck({
          title: "Acme Cloud Series B",
          combo: "swiss-keynote",
          themeOverrides: {
            colors: { accent: "#E84D37", background: "#FAF9F6", textPrimary: "#111214" },
            typeScalePt: { display: 96, title: 40, kpi: 40, body: 18 }
          },
          slides: [
            { id: "s01", archetype: "title", slots: { kicker: "01 / COVER", title: "Acme Cloud Series B", subtitle: "Q4 ARR {{links.q4_arr}} at 25% QoQ", footer: "Series B Board Update" } },
            { id: "s02", archetype: "bento", slots: {
              eyebrow: "02 / EXECUTIVE METRICS",
              heading: "Executive Metrics & Trajectory",
              blocks: [
                { colSpan: 5, kind: "metric", label: "Q4 Ending ARR", value: "{{links.q4_arr}}", detail: "2026 Q4 Exit" },
                { colSpan: 7, kind: "chart", title: "Quarterly ARR Trajectory", chart: { type: "bar", dataLink: "arr_trajectory" } }
              ]
            } },
            { id: "s03", archetype: "metric-cards", slots: {
              heading: "Key Operating KPIs",
              cards: [
                { label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "+25% QoQ" },
                { label: "Starting Base", value: "$4.8M", delta: "Locked Seed Base" }
              ]
            } },
            { id: "s04", archetype: "diagram", slots: {
              heading: "Live Model Architecture",
              diagramType: "flow",
              nodes: [
                { id: "n1", label: "Assumptions", icon: "sliders" },
                { id: "n2", label: "ARR Engine", icon: "calculator" },
                { id: "n3", label: "Forma Links", icon: "link" },
                { id: "n4", label: "Board Deck", icon: "presentation" }
              ]
            } },
            { id: "s05", archetype: "chart-takeaway", slots: {
              heading: "Quarterly ARR Trajectory",
              chart: { type: "bar", dataLink: "arr_trajectory" },
              takeaways: ["Reached {{links.q4_arr}} exit run-rate", "Zero hardcoded totals", "Live Excel provenance"]
            } },
            { id: "s06", archetype: "comparison", slots: {
              heading: "Quarterly Summary",
              highlight: "2027 Q2",
              columns: ["Metric", "2026 Q4 Actual", "2027 Q2 Run-Rate"],
              rows: [{ label: "Ending ARR", values: ["{{links.q4_arr}}", "$18.3M"] }]
            } }
          ]
        });
        return forma.links.sync();
      `;

      const exec = await executeFormaScript(script, createDefaultDeck("Empty"), {}, {
        manifest,
        workbook: createDefaultWorkbook("Empty"),
      });
      expect(exec.ok, `${exec.error} :: ${JSON.stringify(exec.lintErrors)}`).toBe(true);
      expect(exec.manifest?.meta.name).not.toBe("diag");
      expect(exec.audit?.sheets.formulaErrors).toBe(0);
      expect(exec.audit?.slides.fontSubstitutions).toHaveLength(0);
      // Stale removed consumer slot was pruned cleanly while active consumer remains
      const q4Consumers = exec.manifest?.links["q4_arr"]?.consumers ?? [];
      expect(q4Consumers.some((c) => c.slot === "blocks[0].staleRemovedSlot")).toBe(false);
      expect(q4Consumers.some((c) => c.slideId === "s02" && c.slot === "blocks[0].value")).toBe(true);
      // arr_trajectory bound to Slide 2 bento chart!
      expect((exec.manifest?.links["arr_trajectory"]?.consumers ?? []).some((c) => c.slideId === "s02")).toBe(true);

      const exported = await new PureTsPptxAdapter().exportPptx(exec.compileDeck);
      expect(exported.validatedSlides).toBe(6);

      const files = unzipSync(exported.buffer);
      // Slide 1 cover >= 80pt + 12pt eyebrow
      const s1 = decodeUtf8(files["ppt/slides/slide1.xml"]);
      expect(s1).toContain("01 / COVER");
      expect(s1).toContain('sz="9600"');
      expect(s1).toContain('sz="1200"');

      // Slides 2..6 inner headings >= 36pt, 12pt uppercase eyebrows, footers present
      for (let i = 2; i <= 6; i += 1) {
        const sXml = decodeUtf8(files[`ppt/slides/slide${i}.xml`]);
        expect(sXml).toContain('sz="4000"'); // 40pt inner heading / KPI numeral
        expect(sXml).toContain('sz="1200"'); // 12pt eyebrow
        expect(sXml).toContain(`0${i} / 06`); // running footer counter
        expect(validateSlideXml(sXml).ok).toBe(true);
      }

      // Slide 2 native Bento chart references ARR_Model (NOT Sheet1) + dLbls + majorGridlines + sz=900 + gapWidth=60
      const chart1 = decodeUtf8(files["ppt/charts/chart1.xml"]);
      expect(chart1).toContain("ARR_Model!");
      expect(chart1).not.toContain("Sheet1!");
      expect(chart1).toContain("<c:dLbls>");
      expect(chart1).toContain("<c:majorGridlines>");
      expect(chart1).toContain('sz="900"');
      expect(chart1).toContain('<c:gapWidth val="60"/>');

      // Slide 4 diagram has 16pt labels + triangle arrowheads
      const s4 = decodeUtf8(files["ppt/slides/slide4.xml"]);
      expect(s4).toContain('sz="1600"');
      expect(s4).toContain('<a:tailEnd type="triangle" w="lg" len="lg"/>');
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("executes Turn-2 lock + restyle + sync yielding 0-byte diff on locked unlinked slides and staleLockedConsumers=[]", async () => {
    const manifest = createProjectManifest("Acme Cloud - Series B Model");
    manifest.artifacts.sheets.push({ id: "model", path: "book.forma.json" });
    manifest.artifacts.slides.push({ id: "deck", path: "deck.forma.json" });

    const t1 = await executeFormaScript(
      `
      forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
      forma.sheets.createWorkbook({
        title: "Acme Cloud - Series B Model",
        combo: "emerald-executive",
        sheets: [
          { name: "Assumptions", blocks: [{ kind: "assumptions", id: "Assumptions", rows: [
            { key: "StartARR", label: "Start ARR", value: 4.8, unit: "$M", format: "currency_m" },
            { key: "Growth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent" }
          ] }] },
          { name: "ARR_Model", blocks: [
            { id: "QuarterlyARR", kind: "table", name: "QuarterlyARR",
              columns: [
                { key: "q", label: "Quarter", type: "text", isRowKey: true },
                { key: "begin", label: "Begin", type: "currency_m" },
                { key: "ending", label: "Ending", type: "currency_m", formula: "=ROUND(@this.begin*(1+@Assumptions.Growth),2)" }
              ],
              rows: [{ q: "2026 Q1", begin: "=@Assumptions.StartARR" }]
            }
          ] }
        ]
      });
      forma.links.publishScalar("q1_arr", { sheet: "ARR_Model", cell: '@QuarterlyARR.ending["2026 Q1"]', formatType: "currency_m" });
      forma.createDeck({
        title: "Acme Cloud Series B",
        combo: "swiss-keynote",
        slides: [
          { id: "s01", archetype: "title", slots: { title: "Acme Cloud", subtitle: "Architecture Overview" } },
          { id: "s02", archetype: "metric-cards", slots: { heading: "Live KPIs", cards: [
            { label: "Q1 Ending ARR", value: "{{links.q1_arr}}", delta: "Live synced" },
            { label: "Starting ARR", value: "$4.8M", delta: "Seed Base" }
          ] } }
        ]
      });
      return forma.links.sync();
      `,
      createDefaultDeck("Empty"),
      {},
      { manifest, workbook: createDefaultWorkbook("Empty") },
    );
    expect(t1.ok).toBe(true);
    const v1Pptx = await new PureTsPptxAdapter().exportPptx(t1.compileDeck);
    const v1Slide1 = unzipSync(v1Pptx.buffer)["ppt/slides/slide1.xml"];

    const t2 = await executeFormaScript(
      `
      forma.project.setOutputs({ workbook: "v2.xlsx", deck: "v2.pptx" });
      forma.sheets.lockRange("Assumptions", "@Assumptions.StartARR", true);
      forma.lockSlide("s01");
      forma.sheets.patchCells("Assumptions", { "@Assumptions.Growth": 0.30 });
      forma.applyCombo("obsidian-architect");
      return forma.links.sync();
      `,
      t1.deck,
      {},
      { manifest: t1.manifest, workbook: t1.workbook },
    );
    expect(t2.ok).toBe(true);
    expect(t2.outputs).toEqual({ workbook: "v2.xlsx", deck: "v2.pptx" });
    expect(t2.syncReport?.staleLockedConsumers).toEqual([]);
    expect((t2.compileDeck.slides[0] as NativeSlide).combo).toBe("swiss-keynote");
    expect((t2.compileDeck.slides[1] as NativeSlide).combo).toBe("obsidian-architect");

    const v2Pptx = await new PureTsPptxAdapter().exportPptx(t2.compileDeck);
    const v2Slide1 = unzipSync(v2Pptx.buffer)["ppt/slides/slide1.xml"];
    expect(Buffer.compare(Buffer.from(v1Slide1), Buffer.from(v2Slide1))).toBe(0);
    const v2Slide2Text = decodeUtf8(unzipSync(v2Pptx.buffer)["ppt/slides/slide2.xml"]);
    expect(v2Slide2Text).toContain("$6.2M");
  });

  it("enforces accessible chart axis/series contrast, diagram stroke contrast, and Inter app.xml metadata on hybrid dark+light overrides", async () => {
    const manifest = createProjectManifest("Hybrid Contrast Test");
    const t1 = await executeFormaScript(
      `
      forma.createDeck({
        title: "Hybrid Contrast",
        combo: "swiss-keynote",
        styleVersion: "editorial",
        themeOverrides: {
          colors: { background: "#FAF9F6", surface: "#FFFFFF", accent: "#E84D37", textPrimary: "#111214" }
        },
        slides: [
          {
            id: "s01",
            archetype: "bento",
            slots: {
              heading: "Metrics",
              blocks: [
                { colSpan: 4, kind: "metric", label: "ARR", value: "$11.7M" },
                { colSpan: 8, kind: "chart", title: "Trajectory", chart: {
                  type: "bar",
                  labels: ["Q1", "Q2"],
                  series: [
                    { name: "Begin ARR", values: [4.8, 6.0] },
                    { name: "Ending ARR", values: [6.0, 7.5] }
                  ]
                } }
              ]
            }
          },
          {
            id: "s02",
            archetype: "diagram",
            slots: {
              heading: "Spine",
              diagramType: "flow",
              nodes: [
                { id: "a", label: "Assumptions", icon: "sliders" },
                { id: "b", label: "Deck", icon: "presentation" }
              ]
            }
          }
        ]
      });
      forma.applyCombo("obsidian-architect");
      `,
      createDefaultDeck("Empty"),
      {},
      { manifest },
    );
    expect(t1.ok).toBe(true);
    const exported = await new PureTsPptxAdapter().exportPptx(t1.compileDeck);
    const files = unzipSync(exported.buffer);

    const chartKey = Object.keys(files).find((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k));
    expect(chartKey).toBeDefined();
    const chartXml = decodeUtf8(files[chartKey!]);
    expect(chartXml).not.toContain('val="A1A1AA"');
    expect(chartXml).not.toContain('val="00E5FF"');
    const axisMatch = /<c:catAx>[\s\S]*?<c:txPr>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(chartXml);
    expect(axisMatch).not.toBeNull();
    expect(contrastRatio(`#${axisMatch![1]}`, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);

    const s2Xml = decodeUtf8(files["ppt/slides/slide2.xml"]);
    expect(s2Xml).not.toContain('val="00E5FF"');

    const appXml = decodeUtf8(files["docProps/app.xml"]);
    expect(appXml).toContain("<vt:lpstr>Inter</vt:lpstr>");
    expect(appXml).not.toContain("<vt:lpstr>Arial</vt:lpstr>");
    expect(appXml).not.toContain("<vt:lpstr>Calibri</vt:lpstr>");
  });
});
