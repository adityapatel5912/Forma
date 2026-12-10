import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseProjectManifest } from "../core/shared/project.js";

const execFileAsync = promisify(execFile);
const CLI_ENTRY = path.resolve(process.cwd(), "dist/cli/index.js");

async function runCli(
  args: string[],
  cwd = process.cwd(),
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [CLI_ENTRY, ...args], {
    cwd,
    timeout: 25_000,
  });
}

describe("Phase 4 (v0.3.1): Atomic Turn 2 (lockRange, lockSlide, sync, setOutputs & diff --xlsx)", () => {
  it("runs Turn 1 (setOutputs v1) -> Turn 2 (lockRange + lockSlide + patch + applyCombo + sync -> v2) with 0 locked byte-diffs & persisted layoutMap", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-phase7-turn2-"));
    try {
      const projDir = path.join(tmpDir, "suite-v2");
      await runCli(["init", projDir, "--type", "project", "--combo", "emerald-executive", "--json"]);

      // Turn 1: 1-call Suite authoring -> v1.xlsx + v1.pptx + lastLayoutMap
      const turn1Script = `
        forma.project.setOutputs({ workbook: "v1.xlsx", deck: "v1.pptx" });
        forma.sheets.createWorkbook({
          title: "Turn 2 Proof Model",
          combo: "emerald-executive",
          sheets: [
            {
              name: "Assumptions",
              blocks: [
                {
                  id: "Assumptions",
                  kind: "assumptions",
                  rows: [
                    { key: "StartARR", label: "Q1 Starting ARR", value: 4.0, unit: "$M", format: "currency_m", formulaName: "StartARR" },
                    { key: "Growth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent", formulaName: "Growth" }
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
                    { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
                    { quarter: "2026 Q3", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q2"]' },
                    { quarter: "2026 Q4", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q3"]' }
                  ],
                  summaryRow: { label: "Total", ops: { ending_arr: "AVERAGE" } }
                },
                {
                  kind: "chart",
                  type: "column",
                  title: "Quarterly ARR ($M)",
                  source: "@QuarterlyARR.(quarter,ending_arr)[header:*]"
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
          title: "Turn 2 Deck",
          combo: "swiss-keynote",
          slides: [
            { id: "s01", archetype: "title", slots: { title: "Locked Cover", subtitle: "Q4 ARR {{links.q4_arr}}" } },
            {
              id: "s02",
              archetype: "chart-takeaway",
              slots: {
                heading: "Trajectory: {{links.q4_arr}}",
                chart: { type: "bar", dataLink: "arr_by_quarter", labels: ["A", "B"], series: [{ name: "ARR", values: [1, 2] }] },
                takeaways: ["Q4 ARR reaches {{links.q4_arr}}"]
              }
            }
          ]
        });
        return forma.links.sync();
      `;

      const t1Out = await runCli(["exec", "-d", projDir, "-e", turn1Script, "--json"]);
      const t1Json = JSON.parse(t1Out.stdout);
      expect(t1Json.ok).toBe(true);
      expect(t1Json.xlsxPath).toBe(path.join(projDir, "v1.xlsx"));
      expect(t1Json.pptxPath).toBe(path.join(projDir, "v1.pptx"));
      expect(fs.existsSync(t1Json.xlsxPath)).toBe(true);
      expect(fs.existsSync(t1Json.pptxPath)).toBe(true);

      const mAfterT1 = parseProjectManifest(
        fs.readFileSync(path.join(projDir, "project.forma.json"), "utf-8"),
      );
      expect(mAfterT1.lastLayoutMap).toBeDefined();
      expect((mAfterT1.lastLayoutMap as Record<string, unknown>)["ARR_Model"]).toBeDefined();

      // Template placeholder in slides/deck.forma.json stays unbaked for reactive sync
      const savedDeckRaw = fs.readFileSync(path.join(projDir, "slides/deck.forma.json"), "utf-8");
      expect(savedDeckRaw).toContain("{{links.q4_arr}}");

      // Turn 2: lockRange + lockSlide("s01") + unlocked patchCells + applyCombo + sync -> v2 outputs
      const turn2Script = `
        forma.project.setOutputs({ workbook: "v2.xlsx", deck: "v2.pptx" });
        forma.sheets.lockRange("Assumptions", "@Assumptions.StartARR", true);
        forma.lockSlide("s01");
        forma.sheets.patchCells("Assumptions", { "@Assumptions.Growth": 0.50 });
        forma.applyCombo("obsidian-architect");
        return forma.links.sync();
      `;
      const t2Out = await runCli(["exec", "-d", projDir, "-e", turn2Script, "--json"]);
      const t2Json = JSON.parse(t2Out.stdout);
      expect(t2Json.ok).toBe(true);
      expect(t2Json.xlsxPath).toBe(path.join(projDir, "v2.xlsx"));
      expect(t2Json.pptxPath).toBe(path.join(projDir, "v2.pptx"));
      expect(t2Json.syncReport.changedLinks).toContain("q4_arr");
      expect(t2Json.syncReport.mutatedSlideIds).toContain("s02");
      expect(t2Json.syncReport.mutatedSlideIds).not.toContain("s01");
      expect(
        t2Json.syncReport.staleLockedConsumers.some((c: { slideId: string }) => c.slideId === "s01"),
      ).toBe(true);

      // Both v1 and v2 diffs pass with 0 violations on locked range & locked slide s01
      const xlsxDiffOut = await runCli([
        "diff",
        "--xlsx",
        path.join(projDir, "v1.xlsx"),
        path.join(projDir, "v2.xlsx"),
        "--locked-ranges",
        "Assumptions!B2:B2",
        "-d",
        projDir,
        "--json",
      ]);
      const xlsxDiffJson = JSON.parse(xlsxDiffOut.stdout);
      expect(xlsxDiffJson.ok).toBe(true);
      expect(xlsxDiffJson.violations).toHaveLength(0);

      const pptxDiffOut = await runCli([
        "diff",
        path.join(projDir, "v1.pptx"),
        path.join(projDir, "v2.pptx"),
        "-d",
        projDir,
        "--json",
      ]);
      const pptxDiffJson = JSON.parse(pptxDiffOut.stdout);
      expect(pptxDiffJson.ok).toBe(true);
      expect(pptxDiffJson.protectedViolations).toHaveLength(0);

      // Unlocked s02 XML holds updated ARR value; locked s01 XML is unchanged
      const v1Pptx = unzipSync(new Uint8Array(fs.readFileSync(path.join(projDir, "v1.pptx"))));
      const v2Pptx = unzipSync(new Uint8Array(fs.readFileSync(path.join(projDir, "v2.pptx"))));
      expect(Buffer.compare(v1Pptx["ppt/slides/slide1.xml"], v2Pptx["ppt/slides/slide1.xml"])).toBe(0);
      expect(new TextDecoder().decode(v2Pptx["ppt/slides/slide2.xml"])).toContain("$20.3M");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 25_000);
});
