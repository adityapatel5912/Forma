import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { warmUpFormaRuntime } from "../../daemon/index.js";
import { executeFormaScript } from "../../sandbox/executor.js";
import { diffPptxBuffers } from "../slides/brand.js";
import { lintDeck } from "../slides/linter.js";
import { createDefaultDeck, DeckDocumentSchema } from "../slides/schema.js";
import { auditXlsxBuffer, lintWorkbook } from "../sheets/linter.js";
import {
  TOTAL_LABEL_PATTERN,
  WorkbookSpecSchema,
  isNativeSheet,
  type WorkbookSpec,
} from "../sheets/schema.js";
import { createSheetsHostSdk } from "../sheets/sdk.js";
import { diffWorkbooks, extractRangeCellXml } from "../sheets/splicer.js";
import {
  createProjectManifest,
  parseProjectManifest,
  saveProjectManifest,
} from "./project.js";
import { freezeLockedSlideBindings, syncProjectOnDisk } from "./sync.js";

/**
 * Benchmark 07 ("Suite Model Sync") — Moat proof for Forma v0.3 Suite.
 *
 * Turn 1: 1-turn `executeFormaScript` creates a 3-tab SaaS financial model
 * (40+ formulas, 2 native charts) + linked 6-slide investor deck (.pptx)
 * connected via `project.forma.json` `forma.links`.
 *
 * Turn 2: Locks `Assumptions!B2:B5` and Slide `s01`, mutates unlocked growth
 * driver `Assumptions!B6`, and runs `syncProjectOnDisk()` (`forma sync`).
 * Verifies 0 formula errors, 0 hardcoded totals, 0 `###` truncations, 0
 * cross-app mismatches, and strict 0-byte-diff on protected ranges/slides.
 *
 * Pure core + sandbox harness: zero React / Vite / DOM imports, erasable TS.
 */

export interface Bench07Metrics {
  version: "0.3.0";
  benchmark: "bench-07-suite-model-sync";
  suiteDir: string;
  warmBootMs: number;
  turn1: {
    toolCalls: number;
    compileMs: number;
    wallClockMs: number;
    sheetCount: number;
    formulaCount: number;
    sheetChartCount: number;
    slideCount: number;
    slideOverflows: number;
    slideOverlaps: number;
    formulaErrors: number;
    hardcodedTotals: number;
    truncationViolations: number;
    xmlErrors: number;
  };
  turn2: {
    toolCalls: number;
    syncMs: number;
    wallClockMs: number;
    lockBlockedHostMutation: boolean;
    changedLinks: string[];
    updatedSlides: string[];
    staleLockedConsumers: string[];
    lockedRangeByteDiffs: number;
    lockedSlideByteDiffs: number;
    crossAppMismatches: number;
    formulaErrors: number;
    hardcodedTotals: number;
    truncationViolations: number;
    xmlErrors: number;
  };
  totals: {
    totalToolCalls: number;
    totalWallClockMs: number;
    formulaCount: number;
    formulaErrors: number;
    hardcodedTotals: number;
    truncationViolations: number;
    crossAppMismatches: number;
    lockedRangeByteDiffs: number;
    lockedSlideByteDiffs: number;
    passed: boolean;
  };
  verifiedBy: "forma-sheets-cli" | "static-fallback";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function countHardcodedTotalsInWorkbook(wb: WorkbookSpec): number {
  let count = 0;
  for (const sheet of wb.sheets) {
    if (!isNativeSheet(sheet)) continue;
    for (const block of sheet.blocks) {
      if (block.kind !== "table") continue;
      const firstKey = block.columns[0]?.key;
      if (!firstKey) continue;
      for (const row of block.rows) {
        const label = String(row[firstKey] ?? "").trim();
        if (!TOTAL_LABEL_PATTERN.test(label)) continue;
        for (let c = 1; c < block.columns.length; c += 1) {
          const colKey = block.columns[c]?.key;
          if (!colKey) continue;
          if (typeof row[colKey] === "number") count += 1;
        }
      }
    }
  }
  return count;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

export async function runV03SuiteBenchmark(
  suiteDir: string,
  options?: { writeReport?: boolean; strictOracle?: boolean },
): Promise<Bench07Metrics> {
  const warmStats = await warmUpFormaRuntime();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-bench07-"));

  try {
    const manifest = createProjectManifest("Acme Cloud Series B Suite", {
      activeComboFamily: "swiss",
    });
    manifest.artifacts.sheets.push({
      id: "main-sheet",
      path: "sheets/model.forma.json",
      exportPath: "exports/model.xlsx",
    });
    manifest.artifacts.slides.push({
      id: "main-deck",
      path: "slides/deck.forma.json",
      exportPath: "exports/deck.pptx",
    });
    saveProjectManifest(workDir, manifest);

    // ------------------------------------------------------------------
    // TURN 1: 1-Turn QuickJS Script -> 3-Tab Model + Links + 6-Slide Deck
    // ------------------------------------------------------------------
    const t1WallStart = performance.now();
    const turn1Script = `
forma.sheets.createWorkbook({
  title: "Acme Cloud SaaS Model",
  combo: "emerald-executive",
  sheets: [
    {
      name: "Assumptions",
      mode: "native",
      blocks: [
        {
          kind: "assumptions",
          rows: [
            { key: "BaseARR", label: "Q1 Starting ARR", value: 4.8, unit: "$M", format: "currency_m" },
            { key: "GrossMargin", label: "Gross Margin", value: 0.82, unit: "%", format: "percent" },
            { key: "NRR", label: "Net Dollar Retention", value: 1.24, unit: "%", format: "percent" },
            { key: "OpexRatio", label: "Opex % of Revenue", value: 0.45, unit: "%", format: "percent" },
            { key: "Q4Growth", label: "Quarterly Growth Driver", value: 0.25, unit: "%", format: "percent" }
          ]
        }
      ]
    },
    {
      name: "ARR_Model",
      mode: "native",
      blocks: [
        {
          kind: "table",
          name: "QuarterlyARR",
          columns: [
            { key: "quarter", label: "Quarter", type: "text" },
            { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
            { key: "net_new", label: "Net New ARR", type: "currency_m", formula: "=ROUND(B{row}*Assump_Q4Growth,2)" },
            { key: "ending_arr", label: "Ending ARR", type: "currency_m", formula: "=ROUND(B{row}+C{row},2)" },
            { key: "gross_profit", label: "Gross Profit", type: "currency_m", formula: "=ROUND(D{row}*Assump_GrossMargin,2)" },
            { key: "opex", label: "Opex", type: "currency_m", formula: "=ROUND(D{row}*Assump_OpexRatio,2)" },
            { key: "op_income", label: "Op Income", type: "currency_m", formula: "=ROUND(E{row}-F{row},2)" },
            { key: "op_margin", label: "Op Margin", type: "percent", formula: "=IFERROR(G{row}/D{row},0)" }
          ],
          rows: [
            { quarter: "2026 Q1", begin_arr: "=Assump_BaseARR" },
            { quarter: "2026 Q2", begin_arr: "=D2" },
            { quarter: "2026 Q3", begin_arr: "=D3" },
            { quarter: "2026 Q4", begin_arr: "=D4" },
            { quarter: "2027 Q1", begin_arr: "=D5" },
            { quarter: "2027 Q2", begin_arr: "=D6" }
          ],
          summaryRow: {
            label: "Total",
            ops: {
              begin_arr: "AVERAGE",
              net_new: "SUM",
              ending_arr: "AVERAGE",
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
          table: "QuarterlyARR"
        }
      ]
    },
    {
      name: "Executive_Summary",
      mode: "native",
      blocks: [
        {
          kind: "kpi-banner",
          items: [
            { label: "Q4 Ending ARR", formula: "=ARR_Model!D5", format: "currency_m", delta: "Model Synced" },
            { label: "Gross Margin", formula: "=Assumptions!B3", format: "percent", delta: "Locked Target" },
            { label: "2027 Q2 ARR", formula: "=ARR_Model!D7", format: "currency_m", delta: "Run-Rate" }
          ]
        },
        {
          kind: "table",
          name: "UnitEconomics",
          columns: [
            { key: "metric", label: "Metric", type: "text" },
            { key: "q4_2026", label: "2026 Q4", type: "currency_m" },
            { key: "q2_2027", label: "2027 Q2", type: "currency_m" },
            { key: "delta", label: "Delta", type: "currency_m", formula: "=C{row}-B{row}" },
            { key: "growth", label: "Growth %", type: "percent", formula: "=IFERROR((C{row}-B{row})/B{row},0)" }
          ],
          rows: [
            { metric: "Ending ARR", q4_2026: "=ARR_Model!D5", q2_2027: "=ARR_Model!D7" },
            { metric: "Gross Profit", q4_2026: "=ARR_Model!E5", q2_2027: "=ARR_Model!E7" },
            { metric: "Operating Income", q4_2026: "=ARR_Model!G5", q2_2027: "=ARR_Model!G7" }
          ],
          summaryRow: {
            label: "Total",
            ops: {
              q4_2026: "SUM",
              q2_2027: "SUM",
              delta: "SUM",
              growth: "AVERAGE"
            }
          }
        },
        {
          kind: "chart",
          type: "line",
          title: "Unit Economics Trajectory ($M)",
          table: "UnitEconomics"
        }
      ]
    }
  ]
});

forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: "D5", formatType: "currency_m", artifactId: "main-sheet" });
forma.links.publishScalar("gross_margin", { sheet: "Assumptions", cell: "B3", formatType: "percent", artifactId: "main-sheet" });
forma.links.publishScalar("nrr", { sheet: "Assumptions", cell: "B4", formatType: "percent", artifactId: "main-sheet" });
forma.links.publishScalar("q4_opinc", { sheet: "ARR_Model", cell: "G5", formatType: "currency_m", artifactId: "main-sheet" });
forma.links.publishScalar("target_arr_2027", { sheet: "ARR_Model", cell: "D7", formatType: "currency_m", artifactId: "main-sheet" });
forma.links.publishSeries("arr_by_quarter", { sheet: "ARR_Model", range: "A1:D7", artifactId: "main-sheet", numberFormat: '$#,##0.0"M"' });

forma.createDeck({
  title: "Acme Cloud — Series B Investor Deck",
  combo: "swiss-keynote",
  slides: [
    {
      id: "s01",
      archetype: "title",
      slots: {
        title: "Acme Cloud Series B",
        subtitle: "Q4 ARR {{links.q4_arr}} · NRR {{links.nrr}}",
        footer: "Locked Executive Cover"
      }
    },
    {
      id: "s02",
      archetype: "bento",
      slots: {
        heading: "ARR Scaling & Efficiency",
        blocks: [
          { colSpan: 4, rowSpan: 1, kind: "metric", label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "{{links.nrr}} NRR", icon: "trending-up" },
          { colSpan: 4, rowSpan: 1, kind: "metric", label: "Q4 Op Income", value: "{{links.q4_opinc}}", delta: "{{links.gross_margin}} GM", icon: "bar-chart-2" },
          { colSpan: 4, rowSpan: 1, kind: "callout", title: "Live Sync", body: "Linked directly to ARR_Model!D5 & G5", icon: "link" },
          { colSpan: 12, rowSpan: 1, kind: "chart", title: "Quarterly ARR Trajectory ($M)", chart: { type: "bar", dataLink: "arr_by_quarter", labels: ["Q1", "Q2"], series: [{ name: "ARR", values: [1, 2] }] } }
        ]
      }
    },
    {
      id: "s03",
      archetype: "metric-cards",
      slots: {
        heading: "SaaS Unit Economics",
        cards: [
          { label: "Q4 Ending ARR", value: "{{links.q4_arr}}", delta: "2026 Exit Rate" },
          { label: "Gross Margin", value: "{{links.gross_margin}}", delta: "Policy Floor" },
          { label: "2027 Q2 ARR", value: "{{links.target_arr_2027}}", delta: "Forward Target" }
        ]
      }
    },
    {
      id: "s04",
      archetype: "diagram",
      slots: {
        heading: "Zero-Drift Suite Architecture",
        diagramType: "flow",
        nodes: [
          { id: "a", label: "Assumptions", icon: "sliders" },
          { id: "b", label: "ARR Engine", icon: "table" },
          { id: "c", label: "Forma Links", icon: "link" },
          { id: "d", label: "Board Deck", icon: "presentation" }
        ]
      }
    },
    {
      id: "s05",
      archetype: "bento",
      slots: {
        heading: "Operating Leverage Highlights",
        blocks: [
          {
            colSpan: 12,
            rowSpan: 2,
            kind: "bullets",
            title: "Synced Key Takeaways",
            icon: "check-circle",
            items: [
              "Q4 2026 Ending ARR reaches {{links.q4_arr}} under locked {{links.gross_margin}} gross margin",
              "Q4 operating income reaches {{links.q4_opinc}} with zero manual copy-paste",
              "Forward 2027 Q2 annualized run-rate hits {{links.target_arr_2027}}"
            ]
          }
        ]
      }
    },
    {
      id: "s06",
      archetype: "comparison",
      slots: {
        heading: "2027 Horizon: {{links.target_arr_2027}}",
        columns: ["Metric", "2026 Q4 Exit", "2027 Q2 Run-Rate"],
        rows: [
          { label: "Ending ARR", values: ["{{links.q4_arr}}", "{{links.target_arr_2027}}"] },
          { label: "Gross Margin", values: ["{{links.gross_margin}}", "{{links.gross_margin}}"] }
        ]
      }
    }
  ]
});
`;

    const t1Exec = await executeFormaScript(
      turn1Script,
      createDefaultDeck("Acme Cloud — Series B Investor Deck"),
      {},
      { manifest },
    );
    if (!t1Exec.ok) {
      throw new Error(`Bench-07 Turn 1 failed: ${t1Exec.error}`);
    }

    const sheetsDir = path.join(workDir, "sheets");
    const slidesDir = path.join(workDir, "slides");
    const exportsDir = path.join(workDir, "exports");
    fs.mkdirSync(sheetsDir, { recursive: true });
    fs.mkdirSync(slidesDir, { recursive: true });
    fs.mkdirSync(exportsDir, { recursive: true });

    const workbookPath = path.join(sheetsDir, "model.forma.json");
    const deckPath = path.join(slidesDir, "deck.forma.json");
    const xlsxPath = path.join(exportsDir, "model.xlsx");
    const pptxPath = path.join(exportsDir, "deck.pptx");

    const wbSpec = WorkbookSpecSchema.parse(t1Exec.workbook);
    const deckSpec = DeckDocumentSchema.parse(t1Exec.deck);
    fs.writeFileSync(workbookPath, JSON.stringify(wbSpec, null, 2), "utf-8");
    fs.writeFileSync(deckPath, JSON.stringify(deckSpec, null, 2), "utf-8");
    if (t1Exec.manifest) {
      saveProjectManifest(workDir, t1Exec.manifest);
    }

    // Seed initial disk exports via syncProjectOnDisk so Turn 1 artifacts exist on disk
    const initialSync = await syncProjectOnDisk(workDir);
    const t1WallMs = performance.now() - t1WallStart;

    const v1XlsxBuf = new Uint8Array(fs.readFileSync(xlsxPath));
    const v1PptxBuf = new Uint8Array(fs.readFileSync(pptxPath));
    const v1WorkbookLint = lintWorkbook(wbSpec);
    const v1XlsxAudit = await auditXlsxBuffer(v1XlsxBuf);
    const v1DeckLint = lintDeck(t1Exec.compileDeck);
    const v1PptxSelfDiff = diffPptxBuffers(v1PptxBuf, v1PptxBuf, t1Exec.compileDeck);
    const v1SlideOverflows = v1DeckLint.errors.filter((e) =>
      /overflow|exceed|height|line/i.test(e.reason),
    ).length;
    const v1SlideOverlaps = v1DeckLint.errors.filter((e) => /overlap/i.test(e.reason)).length;

    // ------------------------------------------------------------------
    // TURN 2: Lock Assumptions!B2:B5 & Slide s01, bump Q4Growth 25% -> 50%, Forma Sync
    // ------------------------------------------------------------------
    const lockedWb = WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(workbookPath, "utf-8")));
    const assumpTab = lockedWb.sheets.find((s) => s.name === "Assumptions");
    if (!assumpTab || !isNativeSheet(assumpTab)) {
      throw new Error("Assumptions tab missing");
    }
    assumpTab.lockedRanges = ["B2:B5"];

    // Verify host-side lock rejects illegal mutation of Assumptions!B2
    const lockTestSdk = createSheetsHostSdk(structuredClone(lockedWb));
    let lockBlockedHostMutation = false;
    try {
      lockTestSdk.patchCells("Assumptions", { B2: 999 });
    } catch (err) {
      if (err instanceof Error && err.message.includes("lockedByHuman")) {
        lockBlockedHostMutation = true;
      }
    }

    let lockedDeck = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
    const s01 = lockedDeck.slides.find((s) => s.id === "s01");
    if (!s01) throw new Error("Slide s01 missing");
    s01.lockedByHuman = true;
    const latestManifest = parseProjectManifest(
      fs.readFileSync(path.join(workDir, "project.forma.json"), "utf-8"),
    );
    lockedDeck = freezeLockedSlideBindings(lockedDeck, latestManifest);
    fs.writeFileSync(deckPath, JSON.stringify(lockedDeck, null, 2), "utf-8");

    const t2WallStart = performance.now();
    // Mutate unlocked growth driver Assumptions!B6 (Q4Growth: 0.25 -> 0.50)
    const assumpBlock = assumpTab.blocks.find((b) => b.kind === "assumptions");
    if (!assumpBlock || assumpBlock.kind !== "assumptions") {
      throw new Error("Assumptions block missing");
    }
    const growthItem = assumpBlock.rows.find((it) => it.key === "Q4Growth");
    if (!growthItem) throw new Error("Q4Growth assumption row missing");
    growthItem.value = 0.5;
    fs.writeFileSync(workbookPath, JSON.stringify(lockedWb, null, 2), "utf-8");

    const t2SyncStart = performance.now();
    const syncReport = await syncProjectOnDisk(workDir);
    const t2SyncMs = performance.now() - t2SyncStart;
    const t2WallMs = performance.now() - t2WallStart;

    const v2XlsxBuf = new Uint8Array(fs.readFileSync(xlsxPath));
    const v2PptxBuf = new Uint8Array(fs.readFileSync(pptxPath));
    const updatedWbSpec = WorkbookSpecSchema.parse(JSON.parse(fs.readFileSync(workbookPath, "utf-8")));
    const updatedDeckSpec = DeckDocumentSchema.parse(JSON.parse(fs.readFileSync(deckPath, "utf-8")));
    const v2WorkbookLint = lintWorkbook(updatedWbSpec);
    const v2XlsxAudit = await auditXlsxBuffer(v2XlsxBuf);
    const wbDiff = await diffWorkbooks(v1XlsxBuf, v2XlsxBuf, updatedWbSpec);
    const pptxDiff = diffPptxBuffers(v1PptxBuf, v2PptxBuf, updatedDeckSpec);

    // Verify locked Assumptions!B2:B5 XML is strictly unchanged
    const v1RangeXml = extractRangeCellXml(v1XlsxBuf, "Assumptions", "B2:B5");
    const v2RangeXml = extractRangeCellXml(v2XlsxBuf, "Assumptions", "B2:B5");
    let lockedRangeXmlDiffs = wbDiff.violations.length;
    for (const [cell, xml] of v1RangeXml.entries()) {
      if (v2RangeXml.get(cell) !== xml) {
        lockedRangeXmlDiffs += 1;
      }
    }

    // Verify locked Slide 1 (s01) XML is strictly 0-byte-diff
    const v1PptxFiles = unzipSync(v1PptxBuf);
    const v2PptxFiles = unzipSync(v2PptxBuf);
    let lockedSlideByteDiffs = pptxDiff.protectedViolations.length;
    const s1Before = v1PptxFiles["ppt/slides/slide1.xml"];
    const s1After = v2PptxFiles["ppt/slides/slide1.xml"];
    if (!s1Before || !s1After || Buffer.compare(s1Before, s1After) !== 0) {
      lockedSlideByteDiffs += 1;
    }

    // Verify cross-app value consistency (unlocked slides reflect live ARR_Model outputs)
    const afterManifest = parseProjectManifest(
      fs.readFileSync(path.join(workDir, "project.forma.json"), "utf-8"),
    );
    const q4ArrLink = afterManifest.links.q4_arr;
    const target2027Link = afterManifest.links.target_arr_2027;
    const opIncLink = afterManifest.links.q4_opinc;
    const seriesLink = afterManifest.links.arr_by_quarter;

    const expectedQ4Arr = q4ArrLink?.kind === "scalar" ? String(q4ArrLink.formatted ?? "") : "";
    const expected2027Arr = target2027Link?.kind === "scalar" ? String(target2027Link.formatted ?? "") : "";
    const expectedOpInc = opIncLink?.kind === "scalar" ? String(opIncLink.formatted ?? "") : "";
    const expectedQ4Num =
      seriesLink?.kind === "series" ? String(seriesLink.series[2]?.values[3] ?? "") : "";

    const slide2Xml = decodeUtf8(v2PptxFiles["ppt/slides/slide2.xml"] ?? new Uint8Array());
    const slide3Xml = decodeUtf8(v2PptxFiles["ppt/slides/slide3.xml"] ?? new Uint8Array());
    const slide5Xml = decodeUtf8(v2PptxFiles["ppt/slides/slide5.xml"] ?? new Uint8Array());
    const slide6Xml = decodeUtf8(v2PptxFiles["ppt/slides/slide6.xml"] ?? new Uint8Array());

    let crossAppMismatches = 0;
    if (!expectedQ4Arr || expectedQ4Arr === "$11.7M") crossAppMismatches += 1;
    if (!slide2Xml.includes(expectedQ4Arr) || !slide2Xml.includes(expectedOpInc)) crossAppMismatches += 1;
    if (!slide3Xml.includes(expectedQ4Arr) || !slide3Xml.includes(expected2027Arr)) crossAppMismatches += 1;
    if (!slide5Xml.includes(expectedQ4Arr) || !slide5Xml.includes(expectedOpInc)) crossAppMismatches += 1;
    if (!slide6Xml.includes(expected2027Arr)) crossAppMismatches += 1;

    // Verify native PowerPoint chart XML picked up updated Q4 Ending ARR series value
    const chartXmlEntry = Object.entries(v2PptxFiles).find(([p]) =>
      /^ppt\/charts\/chart\d+\.xml$/.test(p),
    );
    if (!chartXmlEntry || !expectedQ4Num || !decodeUtf8(chartXmlEntry[1]).includes(expectedQ4Num)) {
      crossAppMismatches += 1;
    }

    const t1TruncationCount = [...v1WorkbookLint.errors, ...v1WorkbookLint.warnings].filter(
      (w) => w.code === "TRUNCATION_RISK",
    ).length;
    const t2TruncationCount = [...v2WorkbookLint.errors, ...v2WorkbookLint.warnings].filter(
      (w) => w.code === "TRUNCATION_RISK",
    ).length;
    const t1HardcodedTotals = countHardcodedTotalsInWorkbook(wbSpec);
    const t2HardcodedTotals = countHardcodedTotalsInWorkbook(updatedWbSpec);
    const t1ChartCount = wbSpec.sheets.reduce(
      (sum, s) => sum + (isNativeSheet(s) ? s.blocks.filter((b) => b.kind === "chart").length : 0),
      0,
    );

    const oracleSatisfied =
      !options?.strictOracle || syncReport.verifiedBy === "forma-sheets-cli";
    const passed =
      oracleSatisfied &&
      initialSync.ok &&
      syncReport.ok &&
      v1WorkbookLint.formulaCount >= 40 &&
      t1ChartCount >= 2 &&
      t1Exec.compileDeck.slides.length === 6 &&
      v1SlideOverflows === 0 &&
      v1SlideOverlaps === 0 &&
      v1XlsxAudit.errors.length === 0 &&
      v2XlsxAudit.errors.length === 0 &&
      t1HardcodedTotals === 0 &&
      t2HardcodedTotals === 0 &&
      t1TruncationCount === 0 &&
      t2TruncationCount === 0 &&
      lockBlockedHostMutation &&
      lockedRangeXmlDiffs === 0 &&
      lockedSlideByteDiffs === 0 &&
      crossAppMismatches === 0 &&
      syncReport.staleLockedConsumers.some((c) => c.slideId === "s01") &&
      v1PptxSelfDiff.xmlErrors.length === 0 &&
      pptxDiff.xmlErrors.length === 0;

    const metrics: Bench07Metrics = {
      version: "0.3.0",
      benchmark: "bench-07-suite-model-sync",
      suiteDir,
      warmBootMs: round2(warmStats.bootMs),
      turn1: {
        toolCalls: 1,
        compileMs: round2(t1Exec.durationMs),
        wallClockMs: round2(t1WallMs),
        sheetCount: wbSpec.sheets.length,
        formulaCount: v1WorkbookLint.formulaCount,
        sheetChartCount: t1ChartCount,
        slideCount: t1Exec.compileDeck.slides.length,
        slideOverflows: v1SlideOverflows,
        slideOverlaps: v1SlideOverlaps,
        formulaErrors: v1XlsxAudit.errors.length + v1WorkbookLint.errors.length,
        hardcodedTotals: t1HardcodedTotals,
        truncationViolations: t1TruncationCount,
        xmlErrors: v1PptxSelfDiff.xmlErrors.length,
      },
      turn2: {
        toolCalls: 1,
        syncMs: round2(t2SyncMs),
        wallClockMs: round2(t2WallMs),
        lockBlockedHostMutation,
        changedLinks: syncReport.changedLinks.map(
          (c) => `${c.key}: ${c.previousValue ?? ""} -> ${c.currentValue}`,
        ),
        updatedSlides: syncReport.updatedSlides,
        staleLockedConsumers: syncReport.staleLockedConsumers.map(
          (c) => `${c.slideId} (${c.linkKey})`,
        ),
        lockedRangeByteDiffs: lockedRangeXmlDiffs,
        lockedSlideByteDiffs,
        crossAppMismatches,
        formulaErrors: v2XlsxAudit.errors.length + v2WorkbookLint.errors.length,
        hardcodedTotals: t2HardcodedTotals,
        truncationViolations: t2TruncationCount,
        xmlErrors: pptxDiff.xmlErrors.length,
      },
      totals: {
        totalToolCalls: 2,
        totalWallClockMs: round2(t1WallMs + t2WallMs),
        formulaCount: v2WorkbookLint.formulaCount,
        formulaErrors: v1XlsxAudit.errors.length + v2XlsxAudit.errors.length,
        hardcodedTotals: t1HardcodedTotals + t2HardcodedTotals,
        truncationViolations: t1TruncationCount + t2TruncationCount,
        crossAppMismatches,
        lockedRangeByteDiffs: lockedRangeXmlDiffs,
        lockedSlideByteDiffs,
        passed,
      },
      verifiedBy: syncReport.verifiedBy,
    };

    if (options?.writeReport) {
      fs.mkdirSync(suiteDir, { recursive: true });
      fs.writeFileSync(
        path.join(suiteDir, "results.json"),
        JSON.stringify(metrics, null, 2) + "\n",
        "utf-8",
      );
      fs.writeFileSync(
        path.join(suiteDir, "summary.md"),
        formatBench07SummaryMarkdown(metrics),
        "utf-8",
      );
    }

    return metrics;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export function formatBench07SummaryMarkdown(m: Bench07Metrics): string {
  return [
    "# Benchmark 07 — Cross-App SaaS Model & Investor Deck Reactive Sync (`v0.3.0`)",
    "",
    "Proves Forma Suite's shared-spine moat across **Forma Sheets** (3-tab SaaS financial model, 40+ live formulas, 2 native charts) and **Forma Slides** (6-slide linked investor deck) connected by `project.forma.json` `forma.links`.",
    "",
    "## Scenario",
    "- **Turn 1 (1-Turn QuickJS Create):** Build `Assumptions`, `ARR_Model`, and `Executive_Summary` + 6-slide investor deck (`s01`–`s06`) in a single synchronous `execute()` call.",
    "- **Turn 2 (Locked Update + `forma sync`):** Lock `Assumptions!B2:B5` and Slide `s01`, increase growth driver `Assumptions!B6` (`25% -> 50%`), and run `forma sync`.",
    "",
    "## Measured Results",
    "",
    "| Metric | Result | Target |",
    "| :--- | :--- | :--- |",
    `| Total Tool Calls | \`${m.totals.totalToolCalls}\` (\`1\` create + \`1\` sync) | Minimize turns |`,
    `| Total Wall Clock | \`${m.totals.totalWallClockMs} ms\` (T1 \`${m.turn1.wallClockMs} ms\`, T2 \`${m.turn2.wallClockMs} ms\`) | Fast local iteration |`,
    `| Workbook Scope | \`${m.turn1.sheetCount}\` tabs · \`${m.totals.formulaCount}\` live formulas · \`${m.turn1.sheetChartCount}\` native charts | \`>= 40\` formulas, \`>= 2\` charts |`,
    `| Deck Scope | \`${m.turn1.slideCount}\` slides · \`${m.turn1.slideOverflows}\` overflows · \`${m.turn1.slideOverlaps}\` overlaps | \`6\` clean slides |`,
    `| Formula Errors | \`${m.totals.formulaErrors}\` | \`0\` |`,
    `| Hardcoded Totals | \`${m.totals.hardcodedTotals}\` | \`0\` |`,
    `| \`###\` Truncations | \`${m.totals.truncationViolations}\` | \`0\` |`,
    `| Cross-App Mismatches | \`${m.totals.crossAppMismatches}\` | \`0\` |`,
    `| Locked Range Diffs (\`Assumptions!B2:B5\`) | \`${m.totals.lockedRangeByteDiffs} B\` (host lock enforced: \`${m.turn2.lockBlockedHostMutation}\`) | \`0 B\` |`,
    `| Locked Slide Diffs (\`s01\`) | \`${m.totals.lockedSlideByteDiffs} B\` (\`${m.turn2.staleLockedConsumers.length}\` stale consumer alert(s)) | \`0 B\` |`,
    `| Oracle Verification Mode | \`${m.verifiedBy}\` | Deterministic audit |`,
    "",
    "### Links Propagated in Turn 2",
    ...m.turn2.changedLinks.map((line) => `- \`${line}\``),
    "",
    "### Updated Slides",
    `- Unlocked & re-compiled cleanly: \`${m.turn2.updatedSlides.join(", ")}\``,
    `- Protected & stale-flagged: \`${m.turn2.staleLockedConsumers.join(", ")}\``,
    "",
  ].join("\n");
}
