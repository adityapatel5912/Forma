import { unzipSync } from "fflate";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { createDefaultWorkbook } from "../core/sheets/schema.js";
import { executeFormaScript } from "../sandbox/executor.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

describe("Phase 3 (v0.3.1): Slides Theme Overrides, Unified Contrast, Fonts & Chart Provenance", () => {
  it("applies themeOverrides over combo defaults, auto-heals #E84D37 contrast, suppresses pre-link warnings, and stamps chart provenance", async () => {
    const script = `
      forma.sheets.createWorkbook({
        title: "Provenance Model",
        combo: "emerald-executive",
        sheets: [
          {
            name: "ARR_Model",
            blocks: [
              {
                kind: "table",
                name: "QuarterlyARR",
                columns: [
                  { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                  { key: "ending_arr", label: "Ending ARR", type: "currency_m" }
                ],
                rows: [
                  { quarter: "2026 Q1", ending_arr: 6.0 },
                  { quarter: "2026 Q2", ending_arr: 7.5 },
                  { quarter: "2026 Q3", ending_arr: 9.38 },
                  { quarter: "2026 Q4", ending_arr: 11.73 }
                ]
              }
            ]
          }
        ]
      });

      forma.links.publishScalar("q4_arr", {
        sheet: "ARR_Model",
        cell: '@QuarterlyARR.ending_arr["2026 Q4"]',
        formatType: "currency_m"
      });
      forma.links.publishSeries("arr_by_quarter", {
        sheet: "ARR_Model",
        range: "@QuarterlyARR.(quarter,ending_arr)[header:*]"
      });

      forma.createDeck({
        title: "Custom Brand Deck",
        combo: "swiss-keynote",
        themeOverrides: {
          colors: {
            accent: "#E84D37",
            background: "#FAF9F6",
            surface: "#FFFFFF"
          }
        },
        slides: [
          {
            id: "s01",
            archetype: "metric-cards",
            slots: {
              heading: "Quarterly Highlights",
              cards: [
                { label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "+144% YoY" },
                { label: "NRR", value: "124%", delta: "Top Quartile" }
              ]
            }
          },
          {
            id: "s02",
            archetype: "chart-takeaway",
            slots: {
              heading: "ARR Trajectory ({{links.q4_arr}})",
              chart: { type: "bar", dataLink: "arr_by_quarter", labels: ["A", "B"], series: [{ name: "ARR", values: [1, 2] }] },
              takeaways: ["Reached {{links.q4_arr}} ending ARR in Q4"]
            }
          }
        ]
      });
      return forma.links.sync();
    `;

    const prevMode = process.env.FORMA_FONT_MODE;
    delete process.env.FORMA_FONT_MODE;
    try {
      const exec = await executeFormaScript(script, createDefaultDeck("Empty"), {}, {
        workbook: createDefaultWorkbook("Empty"),
      });

      expect(exec.ok).toBe(true);
      expect(exec.compileDeck.theme.source).toBe("combo:swiss-keynote+custom");
      expect(exec.compileDeck.theme.colors.accent).toBe("#E84D37");

      // #E84D37 on #FFFFFF in metric-cards delta auto-heals instead of rolling back
      expect(exec.audit?.slides.ok).toBe(true);
      expect(exec.audit?.slides.contrastAdjustments.length).toBeGreaterThan(0);
      expect(exec.audit?.slides.contrastAdjustments.some((c) => c.slideId === "s01")).toBe(true);

      // Font substitution from requested Inter -> legacy Arimo is explicitly audited when default mode is active
      expect(exec.audit?.slides.fontSubstitutions.length).toBeGreaterThan(0);
      expect(exec.audit?.slides.fontSubstitutions.some((f) => f.requested === "Inter")).toBe(true);

      // Placeholder strings were replaced cleanly before lint; zero unresolved warnings
      expect(exec.audit?.links.resolved).toBeGreaterThanOrEqual(3);
      expect(exec.audit?.links.unresolved).toBe(0);

      // Export PPTX and check embedded workbook tab rename + custom provenance properties
      const exported = await new PureTsPptxAdapter().exportPptx(exec.compileDeck);
      const files = unzipSync(exported.buffer);

      const chart1Xml = decodeUtf8(files["ppt/charts/chart1.xml"]);
      expect(chart1Xml).toContain("<c:f>ARR_Model!");
      expect(chart1Xml).not.toContain("<c:f>Sheet1!");

      const embedBytes = files["ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx"];
      expect(embedBytes).toBeDefined();
      const embedWb = new ExcelJS.Workbook();
      await embedWb.xlsx.load(Buffer.from(embedBytes) as unknown as Parameters<typeof embedWb.xlsx.load>[0]);
      expect(embedWb.worksheets[0]?.name).toBe("ARR_Model");

      expect(files["docProps/custom.xml"]).toBeDefined();
      const customXml = decodeUtf8(files["docProps/custom.xml"]);
      expect(customXml).toContain('name="forma:sourceLink"');
      expect(customXml).toContain("arr_by_quarter");
      expect(customXml).toContain('name="forma:sourceRef"');
      expect(customXml).toContain("ARR_Model!A1:B5");
      expect(decodeUtf8(files["[Content_Types].xml"])).toContain('PartName="/docProps/custom.xml"');
      expect(decodeUtf8(files["_rels/.rels"])).toContain("docProps/custom.xml");
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });

  it("supports opt-in FORMA_FONT_MODE=bundled-inter with zero Inter substitutions", async () => {
    const prevMode = process.env.FORMA_FONT_MODE;
    process.env.FORMA_FONT_MODE = "bundled-inter";
    try {
      const exec = await executeFormaScript(
        `forma.createDeck({ title: "Inter Bundled", combo: "swiss-keynote", slides: [{ id: "s01", archetype: "title", slots: { title: "Native Inter Metrics" } }] });`,
        createDefaultDeck("Empty"),
      );
      expect(exec.ok).toBe(true);
      expect(
        exec.audit?.slides.fontSubstitutions.some((f) => f.requested === "Inter"),
      ).toBe(false);
    } finally {
      if (prevMode === undefined) delete process.env.FORMA_FONT_MODE;
      else process.env.FORMA_FONT_MODE = prevMode;
    }
  });
});
