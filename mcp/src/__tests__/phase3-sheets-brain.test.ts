import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { createDefaultDeck } from "../core/slides/schema.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { ExcelJsSheetAdapter, GridCraftCliSheetAdapter, type CliRunner } from "../core/sheets/adapter.js";
import { listSheetCombos, SHEET_COMBO_IDS } from "../core/sheets/combos.js";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { boxesCollideWithGutter, resolveSheetLayout } from "../core/sheets/layout.js";
import {
  auditXlsxBuffer,
  autoHealWorkbook,
  computeSheetColumnWidths,
  lintWorkbook,
} from "../core/sheets/linter.js";
import { normalizeWorkbookInput } from "../core/sheets/normalizer.js";
import { createDefaultWorkbook, WorkbookSpecSchema, type WorkbookSpec } from "../core/sheets/schema.js";
import {
  diffWorkbooks,
  importXlsxAsPassthrough,
  spliceWorkbookWithPassthrough,
} from "../core/sheets/splicer.js";
import { executeFormaScript } from "../sandbox/executor.js";

function estimateTokens(text: string): number {
  return Math.ceil(text.trim().split(/\s+/).length * 1.35);
}

describe("Phase 3: Forma Sheets Brain, Linter, Combos & Host Locks", () => {
  it("passes Node stripTypeScriptTypes() on every core/sheets module", () => {
    const sheetsDir = path.resolve(process.cwd(), "src/core/sheets");
    const files = fs.readdirSync(sheetsDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      const code = fs.readFileSync(path.join(sheetsDir, file), "utf-8");
      const stripped = stripTypeScriptTypes(code, { mode: "strip" });
      expect(stripped.length).toBeGreaterThan(100);
    }
  });

  it("Gate (a): compiles a 1-turn workbook with assumptions, table, live formulas & non-overlapping chart under 350ms", async () => {
    await warmUpFormaRuntime();

    const deck = createDefaultDeck("Sheets Gate A");
    const script = `
      const report = forma.sheets.createWorkbook({
        title: "SaaS ARR Model",
        combo: "emerald-executive",
        sheets: [
          {
            name: "Assumptions",
            blocks: [
              {
                kind: "assumptions",
                rows: [
                  { key: "GrowthRate", label: "QoQ ARR Growth", value: 0.25, format: "percent", unit: "% / qtr" },
                  { key: "GrossMargin", label: "Target Gross Margin", value: 0.82, format: "percent" }
                ]
              }
            ]
          },
          {
            name: "Summary",
            blocks: [
              {
                kind: "kpi-banner",
                items: [
                  { label: "Q4 ARR", formula: "=B10", format: "currency_m", delta: "+25% QoQ" },
                  { label: "Gross Margin", formula: "=Assump_GrossMargin", format: "percent" }
                ]
              },
              {
                kind: "table",
                name: "Quarterly_ARR",
                columns: [
                  { key: "quarter", label: "Quarter", type: "text" },
                  { key: "arr", label: "ARR ($M)", type: "currency_m" },
                  { key: "gp", label: "Gross Profit ($M)", type: "currency_m", formula: "=B{row}*Assump_GrossMargin" }
                ],
                rows: [
                  { quarter: "Q1", arr: 2.0, gp: "" },
                  { quarter: "Q2", arr: "=B7*(1+Assump_GrowthRate)", gp: "" },
                  { quarter: "Q3", arr: "=B8*(1+Assump_GrowthRate)", gp: "" },
                  { quarter: "Q4", arr: "=B9*(1+Assump_GrowthRate)", gp: "" }
                ],
                summaryRow: { label: "Total", ops: { arr: "SUM", gp: "SUM" } }
              },
              {
                kind: "chart",
                type: "column",
                title: "ARR Trajectory",
                table: "Quarterly_ARR"
              }
            ]
          }
        ]
      });
      return report;
    `;

    const t0 = performance.now();
    const res = await executeFormaScript(script, deck);
    const totalElapsed = performance.now() - t0;

    expect(res.ok).toBe(true);
    expect(res.error).toBeUndefined();
    expect(res.compiledSheets).toBeDefined();
    expect((res.returnValue as { durationMs: number }).durationMs).toBeLessThan(350);
    expect(totalElapsed).toBeLessThan(1500);
    expect(res.sheetLint?.ok).toBe(true);
    expect(res.sheetLint?.formulaCount).toBeGreaterThanOrEqual(8);

    // Non-overlapping blocks on Summary (with 1-row/1-col visual gutters)
    const summaryLayout = res.compiledSheets!.layouts["Summary"];
    expect(summaryLayout).toBeDefined();
    const boxedBlocks = summaryLayout.blocks.filter(
      (b): b is Extract<(typeof summaryLayout.blocks)[number], { box: { r1: number; c1: number; r2: number; c2: number } }> =>
        "box" in b,
    );
    for (let i = 0; i < boxedBlocks.length; i += 1) {
      for (let j = i + 1; j < boxedBlocks.length; j += 1) {
        expect(boxesCollideWithGutter(boxedBlocks[i].box, boxedBlocks[j].box, 1)).toBe(false);
      }
    }
    const chartPlaced = summaryLayout.blocks.find((b) => b.kind === "chart");
    expect(chartPlaced?.kind === "chart" ? chartPlaced.anchor : undefined).toBe("E6");

    // Defined names emitted for assumptions
    expect(
      res.compiledSheets!.commands.some(
        (c) => c.op === "name.define" && c.name === "Assump_GrowthRate" && c.cell === "B2",
      ),
    ).toBe(true);

    // Writes valid .xlsx with live formulas + cached results via MIT fallback
    const adapter = new ExcelJsSheetAdapter();
    const xlsxRes = await adapter.runBatch(res.compiledSheets!.commands);
    expect(xlsxRes.ok).toBe(true);

    const auditOut = await auditXlsxBuffer(xlsxRes.buffer);
    expect(auditOut.ok).toBe(true);
    expect(auditOut.formulaCount).toBeGreaterThanOrEqual(8);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(xlsxRes.buffer) as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const summary = wb.getWorksheet("Summary")!;
    const totalCell = summary.getCell("B11").value as { formula?: string; result?: number };
    expect(totalCell.formula).toBe("SUM(B7:B10)");
    expect(totalCell.result).toBeGreaterThan(10);

    // Also verifies single-batch CLI contract when GridCraft binary is mocked
    const calls: string[][] = [];
    const runner: CliRunner = async (_bin, args) => {
      calls.push(args);
      if (args[0] === "run") {
        const out = args[args.indexOf("--out") + 1];
        fs.writeFileSync(out, Buffer.from("PK\x03\x04mock"));
      }
      return { stdout: '{"errors":[],"cells":{"Summary!B11":11.53}}', stderr: "" };
    };
    const cliAdapter = new GridCraftCliSheetAdapter("C:/fake/forma-sheets-cli.exe", runner);
    const cliRes = await cliAdapter.runBatch(res.compiledSheets!.commands);
    expect(cliRes.ok).toBe(true);
    expect(cliRes.nativeCharts).toBe(1);
    expect(calls).toHaveLength(2);
  });

  it("Gate (b): catches hardcoded totals in strict lint and auto-fixes them into live formulas", () => {
    const { spec } = normalizeWorkbookInput({
      title: "Hardcoded Total Check",
      combo: "wall-street-model",
      sheets: [
        {
          name: "P&L",
          blocks: [
            {
              kind: "table",
              name: "Revenue",
              columns: [
                { key: "line", label: "Line Item", type: "text" },
                { key: "q1", label: "Q1", type: "currency_m" },
                { key: "q2", label: "Q2", type: "currency_m" },
                { key: "yoy", label: "YoY Growth", type: "percent" },
              ],
              rows: [
                { line: "Enterprise", q1: 1.5, q2: 2.0, yoy: 0.333 },
                { line: "Self-Serve", q1: 1.0, q2: 1.4, yoy: 0.4 },
                { line: "Total Revenue", q1: 2.5, q2: 3.4, yoy: 0.36 },
              ],
            },
          ],
        },
      ],
    });

    const strict = lintWorkbook(spec);
    expect(strict.ok).toBe(false);
    expect(strict.errors.some((e) => e.code === "HARDCODED_TOTAL")).toBe(true);

    const healed = autoHealWorkbook(spec);
    expect(healed.lint.ok).toBe(true);
    expect(healed.autoHeals).toBeGreaterThanOrEqual(3);

    const compiled = compileWorkbook(healed.spec);
    const cellB4 = compiled.commands.find(
      (c) => c.op === "cell.set" && c.sheet === "P&L" && c.cell === "B4",
    );
    expect(cellB4 && cellB4.op === "cell.set" ? cellB4.formula : undefined).toBe("=SUM(B2:B3)");
  });

  it("Gate (c): fails on #REF! / #DIV/0! literals and auto-guards dynamic zero-denominator divisions", async () => {
    const deck = createDefaultDeck("Formula Error Gate");

    // 1. #REF! literal fails atomically in sandbox
    const refFail = await executeFormaScript(
      `
      return forma.sheets.createWorkbook({
        title: "Broken Ref",
        sheets: [{
          name: "Summary",
          blocks: [{
            kind: "table",
            name: "T",
            columns: [{ key: "k", label: "Item", type: "text" }, { key: "v", label: "Val", type: "decimal" }],
            rows: [{ k: "Broken", v: "=SUM(#REF!)" }]
          }]
        }]
      });
      `,
      deck,
    );
    expect(refFail.ok).toBe(false);
    expect(refFail.error).toContain("Workbook failed audit()");
    expect(refFail.sheetLint?.errors.some((e) => e.code === "FORMULA_ERROR")).toBe(true);

    // 2. Dynamic cell division where denominator is 0: lintWorkbook catches #DIV/0!, autoHeal wraps with IFERROR
    const dynamicSpec = WorkbookSpecSchema.parse({
      title: "Dynamic Div0",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Model",
          mode: "native",
          lockedRanges: [],
          blocks: [
            {
              kind: "table",
              name: "Metrics",
              columns: [
                { key: "k", label: "Metric", type: "text" },
                { key: "base", label: "Base", type: "decimal" },
                { key: "curr", label: "Current", type: "decimal" },
                { key: "growth", label: "Growth", type: "percent" },
              ],
              rows: [{ k: "ARR", base: 0, curr: 100, growth: "=(C2-B2)/B2" }],
            },
          ],
        },
      ],
    });

    const strictDynamic = lintWorkbook(dynamicSpec);
    expect(strictDynamic.ok).toBe(false);
    expect(strictDynamic.errors.some((e) => e.message.includes("#DIV/0!"))).toBe(true);

    const healedDynamic = autoHealWorkbook(dynamicSpec);
    expect(healedDynamic.lint.ok).toBe(true);
    expect(
      healedDynamic.warnings.some((w) => w.code === "DIV_ZERO_GUARDED" || w.code === "AUTO_IFERROR"),
    ).toBe(true);
    const modelSheet = healedDynamic.spec.sheets[0];
    if (modelSheet.mode !== "native" || modelSheet.blocks[0].kind !== "table") {
      throw new Error("unexpected block");
    }
    expect(modelSheet.blocks[0].rows[0].growth).toBe("=IFERROR((C2-B2)/B2,0)");
  });

  it("Gate (d): enforces lockedByHuman ranges and passthrough tabs on the host with 0-diff splicing", async () => {
    await warmUpFormaRuntime();
    const deck = createDefaultDeck("Lock Gate");

    const lockedWorkbook: WorkbookSpec = {
      title: "Corporate Model",
      combo: "boardroom-financial",
      sheets: [
        {
          name: "Legacy_Actuals",
          mode: "passthrough",
          sourcePath: "corp.xlsx",
          lockedByHuman: true,
        },
        {
          name: "Assumptions",
          mode: "native",
          lockedRanges: ["B2:B3"],
          blocks: [
            {
              kind: "assumptions",
              id: "Assumptions",
              extraColumns: [],
              rows: [
                { key: "BaseARR", label: "Base ARR", value: 4.2, format: "currency_m", lockedByHuman: true },
                { key: "NrrFloor", label: "NRR Floor", value: 1.15, format: "percent" },
                { key: "NewGrowth", label: "Growth Driver", value: 0.2, format: "percent" },
              ],
            },
          ],
        },
      ],
    };

    // Attempt to mutate locked B2 -> rejected on host, original workbook untouched
    const blockedRange = await executeFormaScript(
      `forma.sheets.patchCells("Assumptions", { B2: 99.9 });`,
      deck,
      {},
      { workbook: lockedWorkbook },
    );
    expect(blockedRange.ok).toBe(false);
    expect(blockedRange.error).toContain("lockedByHuman");
    const assumpAfterBlocked = blockedRange.workbook!.sheets[1];
    if (assumpAfterBlocked.mode !== "native" || assumpAfterBlocked.blocks[0].kind !== "assumptions") {
      throw new Error("unexpected");
    }
    expect(assumpAfterBlocked.blocks[0].rows[0].value).toBe(4.2);

    // Attempt to unlock host-locked range from sandbox -> rejected
    const unlockBlocked = await executeFormaScript(
      `forma.sheets.lockRange("Assumptions", "B2:B3", false);`,
      deck,
      {},
      { workbook: lockedWorkbook },
    );
    expect(unlockBlocked.ok).toBe(false);
    expect(unlockBlocked.error).toContain("Host lock violation");

    // Attempt to mutate passthrough sheet -> rejected
    const passthroughBlocked = await executeFormaScript(
      `forma.sheets.addTable("Legacy_Actuals", { name: "Inject", columns: [{ key: "a", label: "A" }], rows: [{ a: 1 }] });`,
      deck,
      {},
      { workbook: lockedWorkbook },
    );
    expect(passthroughBlocked.ok).toBe(false);
    expect(passthroughBlocked.error).toContain("passthrough");

    // Valid mutation to unlocked B4 succeeds
    const unlockedOk = await executeFormaScript(
      `forma.sheets.patchCells("Assumptions", { B4: 0.28 });`,
      deck,
      {},
      { workbook: lockedWorkbook },
    );
    expect(unlockedOk.ok).toBe(true);
    const assumpAfterOk = unlockedOk.workbook!.sheets[1];
    if (assumpAfterOk.mode !== "native" || assumpAfterOk.blocks[0].kind !== "assumptions") {
      throw new Error("unexpected");
    }
    expect(assumpAfterOk.blocks[0].rows[2].value).toBe(0.28);

    // Splicer + diffWorkbooks: 0-diff on passthrough tab & locked range B2:B3
    const adapter = new ExcelJsSheetAdapter();
    const origBuild = await adapter.runBatch([
      { op: "sheet.add", name: "Legacy_Actuals" },
      { op: "cell.set", sheet: "Legacy_Actuals", cell: "A1", value: "Audited 2025" },
      { op: "sheet.add", name: "Assumptions" },
      { op: "cell.set", sheet: "Assumptions", cell: "B2", value: 4.2 },
      { op: "cell.set", sheet: "Assumptions", cell: "B3", value: 1.15 },
      { op: "cell.set", sheet: "Assumptions", cell: "B4", value: 0.2 },
    ]);
    const updBuild = await adapter.runBatch([
      { op: "sheet.add", name: "Legacy_Actuals" },
      { op: "cell.set", sheet: "Legacy_Actuals", cell: "A1", value: "TAMPERED" },
      { op: "sheet.add", name: "Assumptions" },
      { op: "cell.set", sheet: "Assumptions", cell: "B2", value: 999 },
      { op: "cell.set", sheet: "Assumptions", cell: "B3", value: 999 },
      { op: "cell.set", sheet: "Assumptions", cell: "B4", value: 0.28 },
    ]);

    const spliced = await spliceWorkbookWithPassthrough({
      baseXlsxBuffer: origBuild.buffer,
      nativeXlsxBuffer: updBuild.buffer,
      spec: lockedWorkbook,
    });
    expect(spliced.preservedTabs).toContain("Legacy_Actuals");
    expect(spliced.updatedTabs).toContain("Assumptions");

    const diff = await diffWorkbooks(origBuild.buffer, spliced.buffer, lockedWorkbook);
    expect(diff.ok).toBe(true);
    expect(diff.violations).toEqual([]);
    expect(diff.xmlByteIdenticalTabs).toContain("Legacy_Actuals");
    expect(diff.protectedTabs).toContain("Legacy_Actuals");
    expect(diff.protectedRanges).toContainEqual({ sheet: "Assumptions", range: "B2:B3" });

    const imported = importXlsxAsPassthrough(origBuild.buffer, "corp.xlsx");
    expect(imported.sheets.map((s) => s.name)).toEqual(["Legacy_Actuals", "Assumptions"]);
    expect(imported.sheets.every((s) => s.mode === "passthrough" && s.lockedByHuman)).toBe(true);
  });

  it("Gate (e): enforces zero ### column truncation via opentype.js + 18% buffer and resolves colliding charts", () => {
    const { spec } = normalizeWorkbookInput({
      title: "Width & Chart Guard",
      combo: "swiss",
      sheets: [
        {
          name: "Dashboard",
          blocks: [
            {
              kind: "table",
              name: "ARR",
              columns: [
                { key: "seg", label: "Enterprise Segment Name", type: "text" },
                { key: "val", label: "Annual Recurring Revenue", type: "currency" },
              ],
              rows: [
                { seg: "North America Strategic", val: 12456789.45 },
                { seg: "EMEA Mid-Market", val: -450123.5 },
              ],
            },
            {
              kind: "chart",
              type: "cols",
              title: "Revenue by Segment",
              table: "ARR",
              anchor: "A1", // Collides with table!
            },
          ],
        },
      ],
    });

    expect(spec.combo).toBe("swiss-clean");

    // Narrow forced width triggers TRUNCATION_RISK; colliding anchor triggers CHART_OVERLAP
    const narrowAudit = lintWorkbook(spec, {
      columnWidths: { Dashboard: { B: 6 } },
    });
    expect(narrowAudit.ok).toBe(false);
    expect(narrowAudit.errors.some((e) => e.code === "TRUNCATION_RISK")).toBe(true);
    expect(narrowAudit.errors.some((e) => e.code === "CHART_OVERLAP")).toBe(true);

    // Auto-heal + compile produces opentype widths (>= rawMin) and non-overlapping chart anchor
    const healed = autoHealWorkbook(spec);
    expect(healed.lint.ok).toBe(true);
    const compiled = compileWorkbook(healed.spec);
    const layout = compiled.layouts["Dashboard"];
    const widthReport = computeSheetColumnWidths(
      healed.spec,
      compiled.layouts,
      compiled.evaluatedCells,
      compiled.combo,
    );
    expect(compiled.columnWidths["Dashboard"]["A"]).toBeGreaterThanOrEqual(
      widthReport.rawMin["Dashboard"]["A"],
    );
    expect(compiled.columnWidths["Dashboard"]["B"]).toBeGreaterThanOrEqual(
      widthReport.rawMin["Dashboard"]["B"],
    );
    expect(compiled.columnWidths["Dashboard"]["B"]).toBeGreaterThan(15);

    const chart = layout.blocks.find((b) => b.kind === "chart")!;
    const table = layout.blocks.find((b) => b.kind === "table")!;
    if (chart.kind !== "chart" || table.kind !== "table") throw new Error("unexpected");
    expect(boxesCollideWithGutter(chart.box, table.box, 1)).toBe(false);
    expect(chart.anchor).toBe("D1");
  });

  it("supports all 6 4D Sheet Combo presets and keeps skills within token budgets", () => {
    const combos = listSheetCombos();
    expect(combos).toHaveLength(6);
    expect(SHEET_COMBO_IDS).toEqual([
      "emerald-executive",
      "wall-street-model",
      "swiss-clean",
      "obsidian-ledger",
      "boardroom-financial",
      "ops-warroom",
    ]);

    for (const combo of combos) {
      const wb = createDefaultWorkbook(`Preset ${combo.id}`, combo.id);
      const layout = resolveSheetLayout({
        name: "Summary",
        mode: "native",
        lockedRanges: [],
        blocks: [],
      });
      expect(layout.freezeCell).toBe("A2");
      expect(wb.combo).toBe(combo.id);
    }

    const sheetsSkill = fs.readFileSync(
      path.resolve(process.cwd(), "../skills/forma-sheets/SKILL.md"),
      "utf-8",
    );
    const suiteSkill = fs.readFileSync(
      path.resolve(process.cwd(), "../skills/forma-suite/SKILL.md"),
      "utf-8",
    );
    expect(estimateTokens(sheetsSkill)).toBeLessThanOrEqual(350);
    expect(estimateTokens(suiteSkill)).toBeLessThanOrEqual(250);
  });
});
