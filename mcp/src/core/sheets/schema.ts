import { z } from "zod";

/**
 * `book.forma.json` — the canonical Forma Sheets blueprint.
 *
 * Agents author semantic blocks (KPI banner, assumptions, tables, charts), never
 * cell-by-cell styling loops. The compiler turns blocks into one deterministic
 * batch script; the linter guarantees the five guardrails before anything ships.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export const ColumnTypeSchema = z.enum([
  "text",
  "currency",
  "currency_k",
  "currency_m",
  "percent",
  "integer",
  "decimal",
  "date",
  "multiple",
]);
export type ColumnType = z.infer<typeof ColumnTypeSchema>;

export const CellValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type CellValue = z.infer<typeof CellValueSchema>;

export const SheetComboIdSchema = z.enum([
  "emerald-executive",
  "wall-street-model",
  "swiss-clean",
  "obsidian-ledger",
  "boardroom-financial",
  "ops-warroom",
  "swiss-editorial-sheet",
  "ib-navy-model",
]);
export type SheetComboId = z.infer<typeof SheetComboIdSchema>;

export const ChartTypeSchema = z.enum(["bar", "column", "line", "area", "pie", "combo"]);
export type ChartType = z.infer<typeof ChartTypeSchema>;

/* ------------------------------------------------------------------ blocks */

export const KpiItemSchema = z.object({
  label: z.string().min(1),
  /** Live formula reference, e.g. `=Summary!B12`. Preferred over a literal. */
  formula: z.string().optional(),
  value: CellValueSchema.optional(),
  format: ColumnTypeSchema.optional(),
  delta: z.string().optional(),
  spanCols: z.number().int().min(1).max(4).optional(),
});
export type KpiItem = z.infer<typeof KpiItemSchema>;

export const KpiBannerBlockSchema = z.object({
  kind: z.literal("kpi-banner"),
  spanCols: z.number().int().min(1).max(4).optional(),
  items: z.array(KpiItemSchema).min(1).max(6),
});

export const AssumptionRowSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  value: CellValueSchema,
  unit: z.string().optional(),
  format: ColumnTypeSchema.optional(),
  /** Registers an extra Defined Name (e.g. `Assump_GrowthRate`) and shows it in a column. */
  formulaName: z.string().min(1).optional(),
  /** Values for the block's `extraColumns`, keyed by extra column key. */
  extra: z.record(z.string(), CellValueSchema).optional(),
  lockedByHuman: z.boolean().optional(),
  showZerosAsDash: z.boolean().optional(),
  dataBars: z.boolean().optional(),
});
export type AssumptionRow = z.infer<typeof AssumptionRowSchema>;

export const AssumptionsExtraColumnSchema = z.object({
  key: z.string().min(1),
  header: z.string().min(1),
});
export type AssumptionsExtraColumn = z.infer<typeof AssumptionsExtraColumnSchema>;

export const AssumptionsBlockSchema = z.object({
  kind: z.literal("assumptions"),
  /** Semantic id used by `@<id>.<key>` refs. */
  id: z.string().min(1).default("Assumptions"),
  /** Overrides the default `["Assumption", "Value", "Unit"]` header labels. */
  headers: z.array(z.string().min(1)).optional(),
  /** Extra label columns rendered to the right of `Unit` (e.g. `Formula Name`). */
  extraColumns: z.array(AssumptionsExtraColumnSchema).default([]),
  /** Explicit Excel column widths (characters) keyed by column letter. */
  columnWidths: z.record(z.string(), z.number().positive()).optional(),
  rows: z.array(AssumptionRowSchema).min(1),
});

export const TableColumnSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: ColumnTypeSchema.default("text"),
  /** Per-cell formula template using `{row}` and `{col}` placeholders. */
  formula: z.string().optional(),
  /** Marks the column that `@<TableId>.<colKey>["<rowKey>"]` matches against. */
  isRowKey: z.boolean().optional(),
  /** Explicit Excel column width (characters). */
  width: z.number().positive().optional(),
  /** Auto-attach conditional data bars to this numeric column. */
  dataBars: z.boolean().optional(),
});
export type TableColumn = z.infer<typeof TableColumnSchema>;

/* --------------------------------------------------------------- summary ops */

export const RatioSummaryOpSchema = z.object({
  op: z.literal("RATIO"),
  /** Column key of the numerator. */
  numerator: z.string().min(1),
  /** Column key of the denominator. */
  denominator: z.string().min(1),
  /** Value used when the denominator is zero (defaults to `0`). */
  fallback: z.number().optional(),
});
export type RatioSummaryOp = z.infer<typeof RatioSummaryOpSchema>;

export type SummaryOp = "SUM" | "AVERAGE" | "NONE" | RatioSummaryOp;

export const MARGIN_MIGRATION_ERROR =
  'summaryRow.ops "MARGIN" was removed in v0.3.1 because it divided positionally (colIdx-1 / colIdx-2), which silently produced wrong margins. Use { op: "RATIO", numerator: "<colKey>", denominator: "<colKey>", fallback?: number } to state the exact columns.';

/** Parses one `summaryRow.ops` entry, failing loudly on the removed `"MARGIN"`. */
export function parseSummaryOp(value: unknown, colKey: string): SummaryOp {
  if (typeof value === "string") {
    const up = value.trim().toUpperCase();
    if (up === "MARGIN") throw new Error(MARGIN_MIGRATION_ERROR);
    if (up === "SUM" || up === "AVERAGE" || up === "NONE") return up;
    throw new Error(
      `Invalid summary op "${value}" for column "${colKey}". Use "SUM" | "AVERAGE" | "NONE" | { op: "RATIO", numerator, denominator, fallback? }.`,
    );
  }
  const parsed = RatioSummaryOpSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Invalid summary op for column "${colKey}": expected "SUM" | "AVERAGE" | "NONE" | { op: "RATIO", numerator, denominator, fallback? }.`,
    );
  }
  return parsed.data;
}

export const TableBlockSchema = z.object({
  kind: z.literal("table"),
  name: z.string().min(1),
  columns: z.array(TableColumnSchema).min(1),
  rows: z.array(z.record(z.string(), CellValueSchema)).min(1),
  summaryRow: z
    .object({
      label: z.string().default("Total"),
      /** `"SUM" | "AVERAGE" | "NONE" | { op: "RATIO", ... }` — validated by `parseSummaryOp`. */
      ops: z.record(z.string(), z.unknown()).default({}),
    })
    .optional(),
  lockedByHuman: z.boolean().optional(),
  showZerosAsDash: z.boolean().optional(),
  dataBars: z.boolean().optional(),
});
export type TableBlock = z.infer<typeof TableBlockSchema>;

export const ChartAnchorSchema = z.object({
  /** Column letter (`"G"`) or 0-based column index. */
  col: z.union([z.string().min(1), z.number().int().min(0)]),
  row: z.number().int().min(1),
  widthCols: z.number().int().positive().optional(),
  heightRows: z.number().int().positive().optional(),
});
export type ChartAnchor = z.infer<typeof ChartAnchorSchema>;

export const SheetChartSchema = z.object({
  kind: z.literal("chart"),
  type: ChartTypeSchema.default("column"),
  title: z.string().optional(),
  /** Binds to a table block by name; categories/series are derived from it. */
  table: z.string().min(1).optional(),
  /** Semantic source (table id or `@...` ref) — the v0.3.1 spelling of `table`. */
  source: z.string().min(1).optional(),
  categories: z.array(z.string().min(1)).min(2).optional(),
  series: z
    .array(z.object({ name: z.string().min(1), values: z.array(z.number()) }))
    .min(1)
    .max(4)
    .optional(),
  /** Live category range (A1 or `@...` semantic ref). */
  categoriesRef: z.string().min(1).optional(),
  /** Live series ranges (A1 or `@...` semantic refs), one per series. */
  seriesRefs: z.array(z.string().min(1)).min(1).max(4).optional(),
  anchor: z.union([z.string().min(1), ChartAnchorSchema]).optional(),
});
export type ChartBlock = z.infer<typeof SheetChartSchema>;
/** @deprecated v0.3 name for `SheetChartSchema`; kept for import compatibility. */
export const ChartBlockSchema = SheetChartSchema;

export const ConditionalRuleSchema = z.object({
  type: z.enum(["variance-rag", "threshold", "data-bars", "top-n"]),
  range: z.string().min(1),
  positiveColor: z.string().optional(),
  negativeColor: z.string().optional(),
  threshold: z.number().optional(),
  direction: z.enum(["above", "below"]).optional(),
  n: z.number().int().positive().optional(),
  color: z.string().optional(),
});
export type ConditionalRule = z.infer<typeof ConditionalRuleSchema>;

export const ConditionalRulesBlockSchema = z.object({
  kind: z.literal("conditionalRules"),
  rules: z.array(ConditionalRuleSchema).min(1),
});

export const BlockSchema = z.discriminatedUnion("kind", [
  KpiBannerBlockSchema,
  AssumptionsBlockSchema,
  TableBlockSchema,
  SheetChartSchema,
  ConditionalRulesBlockSchema,
]);
export type Block = z.infer<typeof BlockSchema>;

/* ------------------------------------------------------------------ sheets */

export const NativeSheetSchema = z.object({
  name: z.string().min(1),
  mode: z.literal("native"),
  lockedByHuman: z.boolean().optional(),
  /** Ranges the agent may never write, e.g. `B2:E20`. */
  lockedRanges: z.array(z.string().min(1)).default([]),
  blocks: z.array(BlockSchema).default([]),
  /** Hide gridlines on executive dashboards; model tabs keep them. */
  hideGridlines: z.boolean().optional(),
  /** Optional title banner printed above the first table/assumptions block. */
  title: z.string().optional(),
  /** Optional subtitle printed below the sheet title banner. */
  subtitle: z.string().optional(),
  /** Page fit width (defaults to 1). */
  fitToWidth: z.union([z.number().int().min(0), z.boolean()]).optional(),
  /** Page fit height (`false` or `0` = automatic pages tall). */
  fitToHeight: z.union([z.number().int().min(0), z.boolean()]).optional(),
  /** First cell of the scrollable pane, e.g. `B3`. */
  freeze: z.string().optional(),
  /** Explicit print area; derived across all blocks + overrides when omitted. */
  printArea: z.string().optional(),
  /** Host-managed A1 cell overrides from patchCells() for cells outside structured blocks. */
  cellOverrides: z.record(z.string(), CellValueSchema).optional(),
  /** Explicit column format or Excel formatCode per A1 cell override (e.g. `{ H2: "currency_m" }`). */
  cellFormats: z.record(z.string(), z.string()).optional(),
  showZerosAsDash: z.boolean().optional(),
});

export const PassthroughSheetSchema = z.object({
  name: z.string().min(1),
  mode: z.literal("passthrough"),
  /** Original workbook this tab came from; bytes are preserved. */
  sourcePath: z.string().min(1),
  lockedByHuman: z.boolean().default(true),
});

export const SheetSpecSchema = z.discriminatedUnion("mode", [
  NativeSheetSchema,
  PassthroughSheetSchema,
]);
export type SheetSpec = z.infer<typeof SheetSpecSchema>;
export type NativeSheet = z.infer<typeof NativeSheetSchema>;
export type PassthroughSheet = z.infer<typeof PassthroughSheetSchema>;

export const WorkbookSpecSchema = z.object({
  title: z.string().min(1),
  combo: SheetComboIdSchema.default("emerald-executive"),
  fontFamily: z.string().min(1).optional(),
  showZerosAsDash: z.boolean().optional(),
  sheets: z.array(SheetSpecSchema).min(1),
});
export type WorkbookSpec = z.infer<typeof WorkbookSpecSchema>;

/** Rows/columns whose numeric literals are almost always a fake total. */
export const TOTAL_LABEL_PATTERN =
  /\b(total|subtotal|net|gross\s*margin|yoy|growth|average|variance|cagr)\b/i;

export function isNativeSheet(sheet: SheetSpec): sheet is NativeSheet {
  return sheet.mode === "native";
}

export function createDefaultWorkbook(
  title = "Forma Workbook",
  combo: SheetComboId = "emerald-executive",
): WorkbookSpec {
  return {
    title,
    combo,
    sheets: [
      {
        name: "Summary",
        mode: "native",
        lockedRanges: [],
        blocks: [],
      },
    ],
  };
}

/** Validates cross-block invariants Zod cannot express. */
export function validateWorkbookSpec(spec: WorkbookSpec): string[] {
  const problems: string[] = [];
  const names = new Set<string>();

  for (const sheet of spec.sheets) {
    if (names.has(sheet.name)) problems.push(`Duplicate sheet name: ${sheet.name}`);
    names.add(sheet.name);

    if (!isNativeSheet(sheet)) continue;

    const tableNames = new Set<string>();
    const blockIds = new Set<string>();
    for (const block of sheet.blocks) {
      if (block.kind === "table") {
        if (tableNames.has(block.name)) {
          problems.push(`Sheet ${sheet.name}: duplicate table "${block.name}"`);
        }
        tableNames.add(block.name);
        blockIds.add(block.name);

        const keys = new Set(block.columns.map((c) => c.key));
        for (const row of block.rows) {
          for (const key of Object.keys(row)) {
            if (!keys.has(key)) {
              problems.push(`Sheet ${sheet.name}: table "${block.name}" row has unknown column "${key}"`);
            }
          }
        }

        if (block.summaryRow) {
          for (const [colKey, op] of Object.entries(block.summaryRow.ops)) {
            try {
              parseSummaryOp(op, colKey);
            } catch (err) {
              problems.push(
                `Sheet ${sheet.name}: table "${block.name}" — ${err instanceof Error ? err.message : String(err)}`,
              );
            }
          }
        }
      } else if (block.kind === "assumptions") {
        if (blockIds.has(block.id)) {
          problems.push(`Sheet ${sheet.name}: duplicate assumptions block id "${block.id}"`);
        }
        blockIds.add(block.id);
      }
    }

    for (const block of sheet.blocks) {
      if (block.kind !== "chart") continue;
      const boundTable = block.table ?? block.source;
      if (boundTable && !tableNames.has(boundTable) && !boundTable.startsWith("@")) {
        problems.push(`Sheet ${sheet.name}: chart binds unknown table "${boundTable}"`);
      }
      const hasExplicitData =
        (block.categories && block.series) || (block.categoriesRef && block.seriesRefs);
      if (!boundTable && !hasExplicitData) {
        problems.push(
          `Sheet ${sheet.name}: chart needs either "table"/"source", "categories" + "series", or "categoriesRef" + "seriesRefs"`,
        );
      }
    }
  }

  return problems;
}
