import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileWorkbook } from "../core/sheets/compiler.js";
import { buildWorkbookCellGrid, lintWorkbook } from "../core/sheets/linter.js";
import { normalizeWorkbookInput } from "../core/sheets/normalizer.js";
import {
  createDefaultWorkbook,
  MARGIN_MIGRATION_ERROR,
  validateWorkbookSpec,
  WorkbookSpecSchema,
} from "../core/sheets/schema.js";
import {
  buildWorkbookLayoutMap,
  lowerFormulaSemanticRefs,
  resolveSemanticRef,
} from "../core/sheets/semantic-refs.js";

describe("Phase 1 (v0.3.1): Semantic Reference Engine & Block Schema Completeness", () => {
  it("lowers every @ semantic ref grammar form deterministically and passes plain A1 unchanged", () => {
    const raw = {
      title: "Semantic Model",
      combo: "emerald-executive",
      sheets: [
        {
          name: "Assumptions",
          blocks: [
            {
              id: "Assumptions",
              kind: "assumptions",
              rows: [
                {
                  key: "StartARR",
                  label: "Starting ARR",
                  value: 4.8,
                  unit: "$M",
                  format: "currency_m",
                  formulaName: "StartARR",
                },
                {
                  key: "GrowthRate",
                  label: "QoQ Growth",
                  value: 0.25,
                  unit: "%",
                  format: "percent",
                  formulaName: "GrowthRate",
                },
              ],
            },
          ],
        },
        {
          name: "ARR_Model",
          printArea: "A1:I12",
          cellOverrides: {
            "F1": "Custom Margin Note",
          },
          blocks: [
            {
              id: "QuarterlyARR",
              kind: "table",
              name: "QuarterlyARR",
              columns: [
                { key: "quarter", label: "Quarter", type: "text", isRowKey: true },
                { key: "begin_arr", label: "Begin ARR", type: "currency_m" },
                {
                  key: "ending_arr",
                  label: "Ending ARR",
                  type: "currency_m",
                  formula: "=ROUND(@this.begin_arr*(1+@Assumptions.GrowthRate),2)",
                },
                {
                  key: "op_income",
                  label: "Op Income",
                  type: "currency_m",
                  formula: "=ROUND(@this.ending_arr*0.35,2)",
                },
                {
                  key: "op_margin",
                  label: "Op Margin",
                  type: "percent",
                  formula: "=IFERROR(@this.op_income/@this.ending_arr,0)",
                },
              ],
              rows: [
                { quarter: "2026 Q1", begin_arr: "=@Assumptions.StartARR" },
                { quarter: "2026 Q2", begin_arr: '=@QuarterlyARR.ending_arr["2026 Q1"]' },
              ],
              summaryRow: {
                label: "Total",
                ops: {
                  ending_arr: "AVERAGE",
                  op_income: "SUM",
                  op_margin: {
                    op: "RATIO",
                    numerator: "op_income",
                    denominator: "ending_arr",
                  },
                },
              },
            },
            {
              kind: "chart",
              type: "column",
              title: "Quarterly ARR",
              source: "@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]",
              anchor: { col: "G", row: 2 },
            },
          ],
        },
      ],
    };

    const { spec } = normalizeWorkbookInput(raw);
    const assumpBlock = spec.sheets[0].mode === "native" ? spec.sheets[0].blocks[0] : undefined;
    expect(assumpBlock?.kind).toBe("assumptions");
    if (assumpBlock?.kind === "assumptions") {
      // Auto-added Formula Name column when item.formulaName is supplied
      expect(assumpBlock.extraColumns.some((c) => c.key === "formulaName")).toBe(true);
    }

    const parsed = WorkbookSpecSchema.parse(spec);
    const layoutMap = buildWorkbookLayoutMap(parsed);

    expect(
      resolveSemanticRef("@Assumptions.GrowthRate", { sheet: "ARR_Model", layoutMap }),
    ).toBe("Assumptions!B3");
    expect(
      resolveSemanticRef('@QuarterlyARR.ending_arr["2026 Q1"]', { sheet: "Assumptions", layoutMap }),
    ).toBe("ARR_Model!C2");
    expect(
      resolveSemanticRef("@QuarterlyARR.op_income[summary]", { sheet: "ARR_Model", layoutMap }),
    ).toBe("D4");
    expect(
      resolveSemanticRef("@QuarterlyARR.ending_arr[*]", { sheet: "ARR_Model", layoutMap }),
    ).toBe("C2:C3");
    expect(
      resolveSemanticRef("@QuarterlyARR.ending_arr[header:*]", { sheet: "ARR_Model", layoutMap }),
    ).toBe("C1");
    expect(
      resolveSemanticRef("@QuarterlyARR.(quarter,begin_arr,ending_arr)[header:*]", {
        sheet: "ARR_Model",
        layoutMap,
      }),
    ).toBe("A1:C1");
    expect(
      resolveSemanticRef("@QuarterlyARR.(quarter,begin_arr,ending_arr)[*]", {
        sheet: "ARR_Model",
        layoutMap,
      }),
    ).toBe("A2:C3");
    expect(
      resolveSemanticRef("@Assumptions[all]", { sheet: "Assumptions", layoutMap }),
    ).toBe("A1:D3");
    // Plain A1 passes through untouched
    expect(
      resolveSemanticRef("ARR_Model!B5:D9", { sheet: "Assumptions", layoutMap }),
    ).toBe("ARR_Model!B5:D9");
    expect(
      lowerFormulaSemanticRefs("=ROUND(@this.begin_arr*(1+@Assumptions.GrowthRate),2)", {
        sheet: "ARR_Model",
        blockId: "QuarterlyARR",
        row: 2,
        layoutMap,
      }),
    ).toBe("=ROUND(B2*(1+Assumptions!B3),2)");

    const compiled = compileWorkbook(parsed);
    expect(compiled.ok).toBe(true);
    expect(compiled.layoutMap).toBeDefined();
    // RATIO summary op emits IFERROR(SUM(D2:D3)/SUM(C2:C3),0)
    expect(
      compiled.commands.some(
        (c) =>
          c.op === "cell.set" &&
          c.sheet === "ARR_Model" &&
          c.cell === "E4" &&
          c.formula === "=IFERROR(SUM(D2:D3)/SUM(C2:C3),0)",
      ),
    ).toBe(true);
    // Header cellOverride F1 inherits header wash + bold formatting and widens column F >= label width
    const f1Cmd = compiled.commands.find(
      (c) => c.op === "cell.set" && c.sheet === "ARR_Model" && c.cell === "F1" && c.value === "Custom Margin Note",
    );
    expect(f1Cmd && f1Cmd.op === "cell.set" && f1Cmd.bold).toBe(true);
    // Custom printArea preserved
    const pageSetup = compiled.commands.find((c) => c.op === "page.setup" && c.sheet === "ARR_Model");
    expect(pageSetup && pageSetup.op === "page.setup" ? pageSetup.printArea : undefined).toBe("A1:I12");
    // Column widths cover Assump extra column D & cellOverrides column E with zero ### truncation
    const lint = lintWorkbook(parsed);
    expect(lint.ok).toBe(true);
  });

  it("fails loudly with valid key lists on unknown semantic refs and rejects bare MARGIN summary ops", () => {
    const wb = createDefaultWorkbook("ErrTest");
    const layoutMap = buildWorkbookLayoutMap(wb);

    expect(() =>
      resolveSemanticRef("@NoSuchBlock.foo", { sheet: "Summary", layoutMap }),
    ).toThrow(/Valid block ids:/);

    const badMarginNormalized = normalizeWorkbookInput({
      title: "Bad Margin",
      sheets: [
        {
          name: "Model",
          blocks: [
            {
              kind: "table",
              name: "T",
              columns: [
                { key: "k", label: "K", type: "text" },
                { key: "v", label: "V", type: "percent" },
              ],
              rows: [{ k: "R1", v: 0.2 }],
              summaryRow: { label: "Total", ops: { v: "MARGIN" } },
            },
          ],
        },
      ],
    }).spec;
    const parsedBadMargin = WorkbookSpecSchema.parse(badMarginNormalized);
    const problems = validateWorkbookSpec(parsedBadMargin);
    expect(problems.some((p) => p.includes(MARGIN_MIGRATION_ERROR))).toBe(true);
    expect(() => compileWorkbook(parsedBadMargin)).toThrow(
      new RegExp(MARGIN_MIGRATION_ERROR.slice(0, 32)),
    );

    const built = buildWorkbookCellGrid(wb);
    expect(built.layoutMap).toBeDefined();
  });

  it("passes Node stripTypeScriptTypes() on every core/sheets module including semantic-refs & ooxml-charts", () => {
    const sheetsDir = path.resolve(process.cwd(), "src/core/sheets");
    const files = fs.readdirSync(sheetsDir).filter((f) => f.endsWith(".ts"));
    expect(files).toContain("semantic-refs.ts");
    expect(files).toContain("ooxml-charts.ts");
    for (const file of files) {
      const src = fs.readFileSync(path.join(sheetsDir, file), "utf-8");
      expect(() => stripTypeScriptTypes(src)).not.toThrow();
    }
  });
});
