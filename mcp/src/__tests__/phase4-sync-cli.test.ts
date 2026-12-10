import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { syncProjectOnDisk } from "../core/shared/sync.js";

const execFileAsync = promisify(execFile);
const CLI_ENTRY = path.resolve(process.cwd(), "dist/cli/index.js");

async function runCli(args: string[], cwd = process.cwd()): Promise<{ stdout: string; stderr: string }> {
  try {
    return await execFileAsync(process.execPath, [CLI_ENTRY, ...args], { cwd });
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    throw new Error(`${e.message}\nSTDOUT:\n${e.stdout ?? ""}\nSTDERR:\n${e.stderr ?? ""}`);
  }
}

describe("Phase 4: End-to-End Cross-App Reactive Sync & CLI v0.3", () => {
  it("runs init --type project -> 1-turn suite exec -> lock -> assumption tweak -> forma sync with 0-byte-diff", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-phase4-sync-"));
    try {
      const projDir = path.join(tmpDir, "q4-board-pack");

      // 1. forma init --type project --combo emerald-executive
      const initOut = await runCli([
        "init",
        projDir,
        "--type",
        "project",
        "--combo",
        "emerald-executive",
        "--title",
        "Q4 Board Pack",
        "--json",
      ]);
      const initJson = JSON.parse(initOut.stdout);
      expect(initJson.ok).toBe(true);
      expect(initJson.type).toBe("project");
      expect(fs.existsSync(path.join(projDir, "project.forma.json"))).toBe(true);
      expect(fs.existsSync(path.join(projDir, "sheets/model.forma.json"))).toBe(true);
      expect(fs.existsSync(path.join(projDir, "slides/deck.forma.json"))).toBe(true);

      // 2. Turn 1: 1-turn execute() creating Sheets + Links + Slides + sync()
      const turn1Script = `
        const wb = forma.sheets.createWorkbook({
          title: "Q4 ARR Model",
          combo: "emerald-executive",
          sheets: [
            {
              name: "Assumptions",
              blocks: [
                {
                  kind: "assumptions",
                  rows: [
                    { key: "Q1Base", label: "Q1 Starting ARR", value: 3.2, format: "currency_m" },
                    { key: "GrowthStep", label: "Quarterly Step", value: 0.25, format: "percent" }
                  ]
                }
              ]
            },
            {
              name: "Summary",
              blocks: [
                {
                  kind: "table",
                  name: "ARR_Forecast",
                  columns: [
                    { key: "q", label: "Quarter", type: "text" },
                    { key: "arr", label: "ARR ($M)", type: "currency_m" }
                  ],
                  rows: [
                    { q: "Q1", arr: "=Assump_Q1Base" },
                    { q: "Q2", arr: "=B2*(1+Assump_GrowthStep)" },
                    { q: "Q3", arr: "=B3*(1+Assump_GrowthStep)" },
                    { q: "Q4", arr: "=B4*(1+Assump_GrowthStep)" }
                  ],
                  summaryRow: { label: "Total", ops: { arr: "SUM" } }
                },
                {
                  kind: "chart",
                  type: "column",
                  title: "ARR by Quarter",
                  table: "ARR_Forecast"
                }
              ]
            }
          ]
        });

        forma.links.publishScalar("q4_arr", { sheet: "Summary", cell: "B5", formatType: "currency_m" });
        forma.links.publishSeries("arr_by_quarter", {
          sheet: "Summary",
          range: "A1:B5",
          numberFormat: '$#,##0.0"M"'
        });

        const deck = forma.createDeck({
          title: "Q4 Board Pack",
          combo: "swiss-keynote",
          slides: [
            { id: "s01", archetype: "title", slots: { title: "Q4 Board Pack", subtitle: "Exit ARR: {{links.q4_arr}}" } },
            { id: "s02", archetype: "chart-takeaway", slots: {
              heading: "ARR Trajectory ({{links.q4_arr}})",
              chart: { type: "bar", dataLink: "arr_by_quarter" },
              takeaways: ["Q4 ARR reached {{links.q4_arr}} on accelerating growth"]
            }}
          ]
        });

        const sync = forma.links.sync();
        return { wbOk: wb.ok, deckOk: deck.ok, sync };
      `;

      const execOut = await runCli(["exec", "-d", projDir, "-e", turn1Script, "--json"]);
      const execJson = JSON.parse(execOut.stdout);
      expect(execJson.ok).toBe(true);
      expect(execJson.returnValue.wbOk).toBe(true);
      expect(execJson.returnValue.deckOk).toBe(true);
      expect(execJson.returnValue.sync.ok).toBe(true);

      const xlsxPath = path.join(projDir, "exports/model.xlsx");
      const pptxPath = path.join(projDir, "exports/deck.pptx");
      expect(fs.existsSync(xlsxPath)).toBe(true);
      expect(fs.existsSync(pptxPath)).toBe(true);

      // Verify initial Q4 ARR = 3.2 * 1.25^3 = 6.25 -> "$6.3M"
      const v1PptxFiles = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)));
      const v1Slide1 = new TextDecoder().decode(v1PptxFiles["ppt/slides/slide1.xml"]);
      const v1Slide2 = new TextDecoder().decode(v1PptxFiles["ppt/slides/slide2.xml"]);
      expect(v1Slide1).toContain("$6.3M");
      expect(v1Slide2).toContain("$6.3M");

      // CLI sheets audit & eval
      const auditOut = await runCli(["sheets", "audit", xlsxPath, "--json"]);
      expect(JSON.parse(auditOut.stdout).ok).toBe(true);

      const evalOut = await runCli(["sheets", "eval", "=Summary!B5", "--in", xlsxPath, "--json"]);
      expect(JSON.parse(evalOut.stdout).value).toBeCloseTo(6.25, 2);

      // 3. Snapshot v1 exports and lock s01 + Assumptions!B2:B2
      const xlsxV1 = path.join(tmpDir, "model-v1.xlsx");
      const pptxV1 = path.join(tmpDir, "deck-v1.pptx");
      fs.copyFileSync(xlsxPath, xlsxV1);
      fs.copyFileSync(pptxPath, pptxV1);

      await runCli(["lock", "s01", "-d", projDir, "--json"]);
      await runCli([
        "exec",
        "-d",
        projDir,
        "-e",
        `forma.sheets.lockRange("Assumptions", "B2:B2");`,
        "--json",
      ]);

      // 4. Turn 2: Update unlocked GrowthStep assumption (0.25 -> 0.40) and run `forma sync`
      await runCli([
        "exec",
        "-d",
        projDir,
        "-e",
        `forma.sheets.patchCells("Assumptions", { B3: 0.40 });`,
        "--json",
      ]);

      const syncOut = await runCli([
        "sync",
        path.join(projDir, "project.forma.json"),
        "--json",
      ]);
      const syncJson = JSON.parse(syncOut.stdout);
      expect(syncJson.ok).toBe(true);
      const changedKeys = (syncJson.changedLinks as Array<{ key: string }>).map((c) => c.key);
      expect(changedKeys).toContain("q4_arr");
      expect(changedKeys).toContain("arr_by_quarter");
      expect(syncJson.updatedSlides).toContain("s02");
      expect(syncJson.updatedSlides).not.toContain("s01");
      expect(syncJson.protectedByteDiffs).toBe(0);
      expect(syncJson.staleLockedConsumers.length).toBeGreaterThanOrEqual(1);
      expect(syncJson.staleLockedConsumers[0].slideId).toBe("s01");
      expect(syncJson.staleLockedConsumers[0].displayedValue).toContain("$6.3M");
      expect(syncJson.staleLockedConsumers[0].currentValue).toBe("$8.8M");

      // 5. Strict 0-byte-diff verification on BOTH .pptx and .xlsx!
      const slideDiffOut = await runCli([
        "slides",
        "diff",
        pptxV1,
        pptxPath,
        "-d",
        projDir,
        "--json",
      ]);
      const slideDiff = JSON.parse(slideDiffOut.stdout);
      expect(slideDiff.ok).toBe(true);
      expect(slideDiff.protectedSlides).toBe(1);
      expect(slideDiff.protectedViolations).toEqual([]);
      expect(slideDiff.xmlErrors).toEqual([]);

      const sheetDiffOut = await runCli([
        "sheets",
        "diff",
        xlsxV1,
        xlsxPath,
        "-d",
        projDir,
        "--json",
      ]);
      const sheetDiff = JSON.parse(sheetDiffOut.stdout);
      expect(sheetDiff.ok).toBe(true);
      expect(sheetDiff.violations).toEqual([]);

      // Unlocked s02 updated to $8.8M while locked s01 still shows $6.3M
      const v2PptxFiles = unzipSync(new Uint8Array(fs.readFileSync(pptxPath)));
      const v2Slide1 = new TextDecoder().decode(v2PptxFiles["ppt/slides/slide1.xml"]);
      const v2Slide2 = new TextDecoder().decode(v2PptxFiles["ppt/slides/slide2.xml"]);
      expect(v2Slide1).toBe(v1Slide1);
      expect(v2Slide2).toContain("$8.8M");

      // 6. CLI `forma sheets restyle` + `forma slides build` compatibility
      const restyleOut = await runCli([
        "sheets",
        "restyle",
        projDir,
        "--combo",
        "boardroom-financial",
        "--json",
      ]);
      expect(JSON.parse(restyleOut.stdout).combo).toBe("boardroom-financial");

      // 7. Atomic abort when a formula introduces #DIV/0!
      const modelPath = path.join(projDir, "sheets/model.forma.json");
      const brokenModel = JSON.parse(fs.readFileSync(modelPath, "utf-8"));
      brokenModel.sheets[1].blocks[0].rows[0].arr = "=10/0";
      fs.writeFileSync(modelPath, JSON.stringify(brokenModel, null, 2));

      const aborted = await syncProjectOnDisk(projDir);
      expect(aborted.ok).toBe(false);
      expect(aborted.errors.some((e: string) => e.includes("#DIV/0!"))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30000);
});
