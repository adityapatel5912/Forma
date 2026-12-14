import { normalizeRangeRef } from "./formula.js";
import {
  SheetComboIdSchema,
  WorkbookSpecSchema,
  type Block,
  type ChartAnchor,
  type ChartType,
  type ColumnType,
  type SheetComboId,
  type SheetSpec,
  type WorkbookSpec,
} from "./schema.js";

/**
 * Forgiving LLM alias normalizer for `book.forma.json`.
 *
 * Maps common drift (`kpi` -> `kpi-banner`, `assumption` -> `assumptions`,
 * column type shorthands, reversed cell ranges, omitted `mode: "native"`)
 * into canonical `WorkbookSpec` before Zod validation.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const COMBO_ALIASES: Record<string, SheetComboId> = {
  emerald: "emerald-executive",
  "emerald-exec": "emerald-executive",
  "wall-street": "wall-street-model",
  ib: "wall-street-model",
  swiss: "swiss-clean",
  obsidian: "obsidian-ledger",
  boardroom: "boardroom-financial",
  ops: "ops-warroom",
  warroom: "ops-warroom",
  "swiss-editorial": "swiss-editorial-sheet",
  "ib-navy": "ib-navy-model",
};

const COLUMN_TYPE_ALIASES: Record<string, ColumnType> = {
  text: "text",
  str: "text",
  string: "text",
  label: "text",
  currency: "currency",
  usd: "currency",
  money: "currency",
  $: "currency",
  currency_k: "currency_k",
  k: "currency_k",
  $k: "currency_k",
  thousands: "currency_k",
  currency_m: "currency_m",
  m: "currency_m",
  $m: "currency_m",
  millions: "currency_m",
  percent: "percent",
  pct: "percent",
  percentage: "percent",
  "%": "percent",
  integer: "integer",
  int: "integer",
  count: "integer",
  decimal: "decimal",
  number: "decimal",
  num: "decimal",
  float: "decimal",
  date: "date",
  multiple: "multiple",
  mult: "multiple",
  x: "multiple",
};

const CHART_TYPE_ALIASES: Record<string, ChartType> = {
  bar: "bar",
  bars: "bar",
  horizontal: "bar",
  column: "column",
  col: "column",
  cols: "column",
  columns: "column",
  line: "line",
  lines: "line",
  area: "area",
  pie: "pie",
  combo: "combo",
};

function normalizeColumnType(raw: unknown): ColumnType {
  if (typeof raw !== "string") return "text";
  const key = raw.trim().toLowerCase();
  return COLUMN_TYPE_ALIASES[key] ?? "text";
}

function normalizeChartType(raw: unknown): ChartType {
  if (typeof raw !== "string") return "column";
  const key = raw.trim().toLowerCase();
  return CHART_TYPE_ALIASES[key] ?? "column";
}

export function normalizeComboId(raw: unknown): SheetComboId {
  if (typeof raw !== "string") return "emerald-executive";
  const key = raw.trim().toLowerCase();
  if (key in COMBO_ALIASES) return COMBO_ALIASES[key];
  const parsed = SheetComboIdSchema.safeParse(key);
  if (parsed.success) return parsed.data;
  return raw as SheetComboId;
}

function normalizeBlock(
  raw: unknown,
  tableCounter: { count: number },
  fixes: string[],
): Block {
  if (!isRecord(raw)) {
    throw new Error("Sheet block must be an object");
  }
  const b = { ...raw };
  const rawKind = String(b.kind ?? b.type ?? "table")
    .trim()
    .toLowerCase();

  if (
    rawKind === "kpi" ||
    rawKind === "kpis" ||
    rawKind === "kpi-banner" ||
    rawKind === "kpi_banner" ||
    rawKind === "metric-cards" ||
    rawKind === "metrics"
  ) {
    let rawItems = b.items ?? b.cards ?? b.metrics ?? b.kpis;
    if (
      !Array.isArray(rawItems) &&
      (typeof b.label === "string" || typeof b.title === "string" || typeof b.name === "string")
    ) {
      rawItems = [b];
      fixes.push("kpi block promoted block-level fields into items[]");
    }
    return {
      kind: "kpi-banner",
      ...(typeof b.spanCols === "number" ? { spanCols: b.spanCols } : {}),
      items: Array.isArray(rawItems)
        ? rawItems.map((it) => {
            const r = isRecord(it) ? it : {};
            const item: Record<string, unknown> = {
              label: String(r.label ?? r.name ?? r.title ?? "KPI"),
            };
            if (typeof r.formula === "string") {
              item.formula = r.formula;
              if (r.value !== undefined) item.value = r.value;
            } else if (typeof r.value === "string" && (r.value.trimStart().startsWith("=") || r.value.trimStart().startsWith("@"))) {
              const trimmed = r.value.trimStart();
              item.formula = trimmed.startsWith("@") ? `=${trimmed}` : trimmed;
              fixes.push(`kpi "${item.label}": promoted string value "${r.value}" to formula`);
            } else if (r.value !== undefined) {
              item.value = r.value;
            }
            if (r.format !== undefined) item.format = normalizeColumnType(r.format);
            if (typeof r.delta === "string") item.delta = r.delta;
            else if (typeof r.change === "string") item.delta = r.change;
            if (typeof r.spanCols === "number") item.spanCols = r.spanCols;
            return item as Block extends { kind: "kpi-banner" } ? never : never;
          })
        : [],
    } as Block;
  }

  if (
    rawKind === "assumptions" ||
    rawKind === "assumption" ||
    rawKind === "drivers" ||
    rawKind === "inputs" ||
    rawKind === "parameters"
  ) {
    const rawRows = (b.rows ?? b.items ?? b.assumptions ?? b.drivers ?? []) as unknown[];
    const rows = Array.isArray(rawRows)
      ? rawRows.map((row, idx) => {
          const r = isRecord(row) ? row : {};
          const label = String(r.label ?? r.name ?? r.key ?? `Driver_${idx + 1}`);
          const key = String(
            r.key ??
              label
                .replace(/[^A-Za-z0-9]+/g, "_")
                .replace(/^_|_$/g, ""),
          );
          return {
            key: key || `Driver_${idx + 1}`,
            label,
            value: (r.value ?? r.default ?? 0) as string | number | boolean | null,
            ...(typeof r.unit === "string" ? { unit: r.unit } : {}),
            ...(r.format !== undefined ? { format: normalizeColumnType(r.format) } : {}),
            ...(typeof r.formulaName === "string" && r.formulaName.trim().length > 0
              ? { formulaName: r.formulaName.trim() }
              : {}),
            ...(isRecord(r.extra)
              ? { extra: r.extra as Record<string, string | number | boolean | null> }
              : {}),
            ...(typeof r.lockedByHuman === "boolean" ? { lockedByHuman: r.lockedByHuman } : {}),
          };
        })
      : [];

    const rawHeaders = Array.isArray(b.headers) ? (b.headers as unknown[]).map((h) => String(h)) : undefined;
    const baseThirdHeader = (rawHeaders?.[2] ?? "Unit").trim().toLowerCase();
    const rawExtraCols = Array.isArray(b.extraColumns) ? (b.extraColumns as unknown[]) : [];
    const seenExtraKeys = new Set<string>();
    const seenExtraHeaders = new Set<string>([
      (rawHeaders?.[0] ?? "Assumption").trim().toLowerCase(),
      (rawHeaders?.[1] ?? "Value").trim().toLowerCase(),
      baseThirdHeader,
    ]);
    const extraColumns: Array<{ key: string; header: string }> = [];
    for (let ci = 0; ci < rawExtraCols.length; ci += 1) {
      const colRec = rawExtraCols[ci];
      if (!isRecord(colRec)) continue;
      const key = String(colRec.key ?? `extra_${ci + 1}`).trim();
      const header = String(colRec.header ?? colRec.label ?? colRec.key ?? `Extra ${ci + 1}`).trim();
      if (!key || seenExtraKeys.has(key) || seenExtraHeaders.has(header.toLowerCase())) continue;
      seenExtraKeys.add(key);
      seenExtraHeaders.add(header.toLowerCase());
      extraColumns.push({ key, header });
    }
    if (rows.some((r) => typeof r.formulaName === "string") && !seenExtraKeys.has("formulaName")) {
      const customFourth = rawHeaders && rawHeaders.length >= 4 ? rawHeaders[3].trim() : "";
      extraColumns.push({
        key: "formulaName",
        header: customFourth && !seenExtraHeaders.has(customFourth.toLowerCase()) ? customFourth : "Formula Name",
      });
      fixes.push('assumptions.extraColumns += { key: "formulaName", header: "Formula Name" }');
    }

    const columnWidths = isRecord(b.columnWidths)
      ? (b.columnWidths as Record<string, number>)
      : undefined;

    return {
      kind: "assumptions",
      id: typeof b.id === "string" && b.id.trim().length > 0 ? b.id.trim() : "Assumptions",
      ...(rawHeaders ? { headers: rawHeaders.slice(0, 3) } : {}),
      extraColumns,
      ...(columnWidths ? { columnWidths } : {}),
      rows,
    };
  }

  if (
    rawKind === "table" ||
    rawKind === "data" ||
    rawKind === "grid" ||
    rawKind === "financial-table" ||
    rawKind === "statement"
  ) {
    tableCounter.count += 1;
    const rawCols = (b.columns ?? b.cols ?? []) as unknown[];
    const columns = Array.isArray(rawCols)
      ? rawCols.map((col, idx) => {
          const c = isRecord(col) ? col : {};
          const label = String(c.label ?? c.header ?? c.title ?? c.name ?? `Col ${idx + 1}`);
          const key = String(c.key ?? c.id ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
          return {
            key: key || `col_${idx + 1}`,
            label,
            type: normalizeColumnType(c.type ?? c.format),
            ...(typeof c.formula === "string" ? { formula: c.formula } : {}),
            ...(typeof c.isRowKey === "boolean" ? { isRowKey: c.isRowKey } : {}),
            ...(typeof c.width === "number" && c.width > 0 ? { width: c.width } : {}),
            ...(typeof c.dataBars === "boolean" ? { dataBars: c.dataBars } : {}),
          };
        })
      : [];

    const rawRows = (b.rows ?? b.data ?? []) as unknown[];
    const rows = Array.isArray(rawRows)
      ? rawRows.map((row) => {
          if (Array.isArray(row)) {
            const rec: Record<string, string | number | boolean | null> = {};
            columns.forEach((col, ci) => {
              rec[col.key] = (row[ci] ?? null) as string | number | boolean | null;
            });
            return rec;
          }
          return isRecord(row)
            ? (row as Record<string, string | number | boolean | null>)
            : {};
        })
      : [];

    const rawSummary = b.summaryRow ?? b.summary ?? b.totals;
    let summaryRow: { label: string; ops: Record<string, unknown> } | undefined;
    if (isRecord(rawSummary)) {
      const ops: Record<string, unknown> = {};
      const srcOps = isRecord(rawSummary.ops) ? rawSummary.ops : {};
      for (const [k, v] of Object.entries(srcOps)) {
        // Strings are upper-cased; objects (e.g. { op: "RATIO", ... }) pass
        // through untouched. A bare "MARGIN" is deliberately preserved so
        // `parseSummaryOp` can raise the v0.3.1 migration error instead of
        // silently dropping the op.
        ops[k] = typeof v === "string" ? v.toUpperCase() : v;
      }
      summaryRow = {
        label: String(rawSummary.label ?? "Total"),
        ops,
      };
    }

    return {
      kind: "table",
      name: String(b.name ?? b.title ?? `Table_${tableCounter.count}`),
      columns,
      rows,
      ...(summaryRow ? { summaryRow } : {}),
      ...(typeof b.lockedByHuman === "boolean" ? { lockedByHuman: b.lockedByHuman } : {}),
      ...(typeof b.showZerosAsDash === "boolean" ? { showZerosAsDash: b.showZerosAsDash } : {}),
      ...(typeof b.dataBars === "boolean" ? { dataBars: b.dataBars } : {}),
    };
  }

  if (rawKind === "chart" || rawKind === "charts" || rawKind === "graph" || rawKind === "plot") {
    const anchor =
      typeof b.anchor === "string" && b.anchor.trim().length > 0
        ? normalizeRangeRef(b.anchor).split(":")[0]
        : isRecord(b.anchor)
          ? (b.anchor as Record<string, unknown>)
          : undefined;
    const categories = (b.categories ?? b.labels) as string[] | undefined;
    const rawType = b.type ?? b.chartType;
    const normType = normalizeChartType(rawType);
    if (typeof rawType === "string" && rawType.trim().toLowerCase() !== normType) {
      fixes.push(`chart.type "${rawType}" -> "${normType}"`);
    }
    const boundTable =
      typeof b.table === "string"
        ? b.table
        : typeof b.tableName === "string"
          ? b.tableName
          : typeof b.source === "string" && !b.source.trimStart().startsWith("@")
            ? b.source
            : undefined;
    const semanticSource =
      typeof b.source === "string" && b.source.trimStart().startsWith("@") ? b.source : undefined;
    return {
      kind: "chart",
      type: normType,
      ...(typeof b.title === "string" ? { title: b.title } : {}),
      ...(boundTable ? { table: boundTable } : {}),
      ...(semanticSource ? { source: semanticSource } : {}),
      ...(Array.isArray(categories) ? { categories } : {}),
      ...(Array.isArray(b.series) ? { series: b.series as Array<{ name: string; values: number[] }> } : {}),
      ...(typeof b.categoriesRef === "string" ? { categoriesRef: b.categoriesRef } : {}),
      ...(Array.isArray(b.seriesRefs) ? { seriesRefs: b.seriesRefs as string[] } : {}),
      ...(anchor ? { anchor: anchor as string | ChartAnchor } : {}),
    };
  }

  if (
    rawKind === "conditionalrules" ||
    rawKind === "conditional-rules" ||
    rawKind === "conditional_rules" ||
    rawKind === "conditional" ||
    rawKind === "rag"
  ) {
    const rawRules = (b.rules ?? []) as unknown[];
    return {
      kind: "conditionalRules",
      rules: Array.isArray(rawRules)
        ? rawRules.map((rule) => {
            const r = isRecord(rule) ? { ...rule } : {};
            if (typeof r.range === "string") {
              r.range = normalizeRangeRef(r.range);
            }
            return r as never;
          })
        : [],
    };
  }

  return raw as Block;
}

export function normalizeSheetInput(
  raw: unknown,
  idx: number,
  fixes: string[] = [],
): SheetSpec {
  if (!isRecord(raw)) {
    throw new Error("Sheet entry must be an object");
  }
  const mode = raw.mode === "passthrough" ? "passthrough" : "native";
  if (raw.mode === undefined) {
    fixes.push(`sheet[${idx}].mode defaulted to "native"`);
  }
  const name = String(raw.name ?? raw.title ?? raw.tab ?? `Sheet${idx + 1}`);

  if (mode === "passthrough") {
    return {
      name,
      mode: "passthrough",
      sourcePath: String(raw.sourcePath ?? raw.source ?? "imported.xlsx"),
      lockedByHuman: typeof raw.lockedByHuman === "boolean" ? raw.lockedByHuman : true,
    };
  }

  const rawLocked = raw.lockedRanges ?? raw.locked_ranges ?? [];
  const lockedRanges = Array.isArray(rawLocked)
    ? rawLocked.map((r) => normalizeRangeRef(String(r)))
    : [];

  const rawBlocks = (raw.blocks ?? raw.sections ?? raw.items ?? []) as unknown[];
  const tableCounter = { count: 0 };
  const blocks = Array.isArray(rawBlocks)
    ? rawBlocks.map((b) => normalizeBlock(b, tableCounter, fixes))
    : [];

  const rawOverrides = isRecord(raw.cellOverrides) ? raw.cellOverrides : undefined;
  let cellOverrides: Record<string, string | number | boolean | null> | undefined;
  const cellFormats: Record<string, string> = isRecord(raw.cellFormats)
    ? Object.fromEntries(Object.entries(raw.cellFormats).map(([k, v]) => [k, String(v)]))
    : {};
  if (rawOverrides) {
    cellOverrides = {};
    for (const [k, v] of Object.entries(rawOverrides)) {
      if (isRecord(v)) {
        const val = v.formula ?? v.value ?? null;
        cellOverrides[k] = val as string | number | boolean | null;
        if (typeof v.format === "string") cellFormats[k] = v.format;
        else if (typeof v.numberFormat === "string") cellFormats[k] = v.numberFormat;
      } else {
        cellOverrides[k] = v as string | number | boolean | null;
      }
    }
  }

  return {
    name,
    mode: "native",
    ...(typeof raw.lockedByHuman === "boolean"
      ? { lockedByHuman: raw.lockedByHuman }
      : typeof raw.locked === "boolean"
        ? { lockedByHuman: raw.locked }
        : {}),
    lockedRanges,
    blocks,
    ...(typeof raw.name === "string" && typeof raw.title === "string" && raw.title.trim().length > 0
      ? { title: raw.title.trim() }
      : {}),
    ...(typeof raw.subtitle === "string" && raw.subtitle.trim().length > 0
      ? { subtitle: raw.subtitle.trim() }
      : {}),
    ...(typeof raw.hideGridlines === "boolean" ? { hideGridlines: raw.hideGridlines } : {}),
    ...(typeof raw.fitToWidth === "number" || typeof raw.fitToWidth === "boolean"
      ? { fitToWidth: raw.fitToWidth }
      : {}),
    ...(typeof raw.fitToHeight === "number" || typeof raw.fitToHeight === "boolean"
      ? { fitToHeight: raw.fitToHeight }
      : {}),
    ...(typeof raw.freeze === "string" ? { freeze: normalizeRangeRef(raw.freeze).split(":")[0] } : {}),
    ...(typeof raw.printArea === "string" ? { printArea: normalizeRangeRef(raw.printArea) } : {}),
    ...(cellOverrides ? { cellOverrides } : {}),
    ...(Object.keys(cellFormats).length > 0 ? { cellFormats } : {}),
    ...(typeof raw.showZerosAsDash === "boolean" ? { showZerosAsDash: raw.showZerosAsDash } : {}),
  };
}

export function normalizeWorkbookInput(raw: unknown): { spec: WorkbookSpec; fixes: string[] } {
  if (!isRecord(raw)) {
    throw new Error("Workbook spec must be an object");
  }
  const fixes: string[] = [];
  const title = String(raw.title ?? raw.name ?? "Forma Workbook");
  const rawCombo = raw.combo ?? raw.preset ?? raw.theme ?? "emerald-executive";
  const combo = normalizeComboId(rawCombo);
  if (typeof rawCombo === "string" && rawCombo !== combo) {
    fixes.push(`combo "${rawCombo}" -> "${combo}"`);
  }
  const rawSheets = (raw.sheets ?? raw.tabs ?? []) as unknown[];
  const sheets = Array.isArray(rawSheets)
    ? rawSheets.map((s, i) => normalizeSheetInput(s, i, fixes))
    : [];

  const fontFamily =
    typeof raw.fontFamily === "string" && raw.fontFamily.trim().length > 0
      ? raw.fontFamily.trim()
      : undefined;

  const spec = WorkbookSpecSchema.parse({
    title,
    combo,
    ...(fontFamily ? { fontFamily } : {}),
    ...(typeof raw.showZerosAsDash === "boolean" ? { showZerosAsDash: raw.showZerosAsDash } : {}),
    sheets,
  });
  return { spec, fixes };
}
