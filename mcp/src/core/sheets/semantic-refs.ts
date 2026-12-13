import { colIndexToLetter, type SheetRect } from "./a1.js";
import { resolveSheetLayout, type SheetLayout } from "./layout.js";
import {
  isNativeSheet,
  type Block,
  type NativeSheet,
  type WorkbookSpec,
} from "./schema.js";

/**
 * Semantic reference engine (`@...` -> A1).
 *
 * Agents must never have to guess a coordinate. Every block owns a stable id
 * (assumptions `id`, table `name`, or `kpi#<n>` / `chart#<n>`), and every cell
 * inside it is addressable semantically:
 *
 *   @<AssumptionsId>.<key>              one assumption value cell
 *   @this.<colKey>                      current row, that column
 *   @<TableId>.<colKey>["<rowKey>"]     one cell, row matched on the row-key column
 *   @<TableId>.<colKey>[summary]        summary-row cell
 *   @<TableId>.<colKey>[*]              data range (no header)
 *   @<TableId>.<colKey>[header:*]       header cell
 *   @<TableId>.(c1,c2)[*]               multi-column data range
 *   @<TableId>.(c1,c2)[header:*]        multi-column header span
 *   @<BlockId>[all]                     the whole block rectangle
 *
 * Unknown blocks / columns / row keys FAIL LOUDLY and list the valid keys.
 * Strings that do not start with `@` are passed through unchanged, so plain A1
 * references keep working.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface SemanticColumn {
  key: string;
  letter: string;
  /** 1-based column index inside the sheet. */
  index: number;
  isRowKey: boolean;
}

export interface BlockRect {
  id: string;
  kind: Block["kind"];
  sheet: string;
  blockIndex: number;
  rect: SheetRect;
  headerRow?: number;
  firstDataRow?: number;
  lastDataRow?: number;
  summaryRow?: number;
  columns: SemanticColumn[];
  /** Resolved row keys (isRowKey column, else column 0) for table blocks. */
  rowKeys: Array<{ rowKey: string; excelRow: number }>;
  /** Assumptions: key -> value cell. */
  assumptionKeys: Array<{ key: string; cell: string; row: number }>;
  /** KPI banner items: label -> value cell. */
  kpiItems: Array<{ label: string; valueCell: string }>;
}

export interface SheetLayoutMap {
  sheet: string;
  blocks: BlockRect[];
  freezeCell: string;
  printArea: string;
  maxRow: number;
  maxCol: number;
}

export type WorkbookLayoutMap = Record<string, SheetLayoutMap>;

export interface SemanticRefContext {
  layoutMap: WorkbookLayoutMap;
  /** Sheet the formula lives on. */
  sheet: string;
  /** Enclosing block id — required by `@this.<colKey>`. */
  blockId?: string;
  /** Enclosing Excel row — required by `@this.<colKey>`. */
  row?: number;
}

const TOKEN_RE = /@([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z_][A-Za-z0-9_]*)|(?:\.\([^)]*\)))?(\[[^\]]*\])?/;

function quoteSheetName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}

function qualify(sheet: string, ref: string, currentSheet: string): string {
  return sheet === currentSheet ? ref : `${quoteSheetName(sheet)}!${ref}`;
}

function blockIdFor(block: Block, index: number): string {
  if (block.kind === "table") return block.name;
  if (block.kind === "assumptions") return block.id;
  return `${block.kind}#${index + 1}`;
}

/** Pass 1: builds the semantic layout map for one native sheet. */
export function buildSheetLayoutMap(sheet: NativeSheet, layout?: SheetLayout): SheetLayoutMap {
  const resolved = layout ?? resolveSheetLayout(sheet);

  const blocks: BlockRect[] = resolved.blocks
    .map((placed): BlockRect | undefined => {
      const block = sheet.blocks[placed.blockIndex];
      if (!block) return undefined;
      const id = blockIdFor(block, placed.blockIndex);

      if (placed.kind === "table" && block.kind === "table") {
        const rowKeyIdx = block.columns.findIndex((c) => c.isRowKey);
        const keyIdx = rowKeyIdx >= 0 ? rowKeyIdx : 0;
        const keyCol = block.columns[keyIdx];
        return {
          id,
          kind: "table" as const,
          sheet: sheet.name,
          blockIndex: placed.blockIndex,
          rect: placed.rect,
          headerRow: placed.headerRow,
          firstDataRow: placed.firstDataRow,
          lastDataRow: placed.lastDataRow,
          ...(placed.summaryRow !== undefined ? { summaryRow: placed.summaryRow } : {}),
          columns: block.columns.map((c, ci) => ({
            key: c.key,
            letter: placed.colLetters[ci],
            index: ci + 1,
            isRowKey: keyCol ? c.key === keyCol.key : ci === 0,
          })),
          rowKeys: block.rows.map((row, ri) => ({
            rowKey: String(keyCol ? (row[keyCol.key] ?? "") : ""),
            excelRow: placed.firstDataRow + ri,
          })),
          assumptionKeys: [],
          kpiItems: [],
        };
      }

      if (placed.kind === "assumptions" && block.kind === "assumptions") {
        return {
          id,
          kind: "assumptions" as const,
          sheet: sheet.name,
          blockIndex: placed.blockIndex,
          rect: placed.rect,
          headerRow: placed.headerRow,
          firstDataRow: placed.headerRow + 1,
          lastDataRow: placed.headerRow + block.rows.length,
          columns: placed.colLetters.map((letter, i) => ({
            key: placed.headers[i] ?? letter,
            letter,
            index: i + 1,
            isRowKey: i === 0,
          })),
          rowKeys: [],
          assumptionKeys: placed.rows.map((r) => ({ key: r.key, cell: r.valueCell, row: r.row })),
          kpiItems: [],
        };
      }

      if (placed.kind === "kpi-banner" && block.kind === "kpi-banner") {
        return {
          id,
          kind: "kpi-banner" as const,
          sheet: sheet.name,
          blockIndex: placed.blockIndex,
          rect: placed.rect,
          columns: [],
          rowKeys: [],
          assumptionKeys: [],
          kpiItems: placed.items.map((item, i) => ({
            label: block.items[i]?.label ?? `KPI ${i + 1}`,
            valueCell: `${colIndexToLetter(item.col)}${item.valueRow}`,
          })),
        };
      }

      if (placed.kind === "chart") {
        return {
          id,
          kind: "chart" as const,
          sheet: sheet.name,
          blockIndex: placed.blockIndex,
          rect: placed.rect,
          columns: [],
          rowKeys: [],
          assumptionKeys: [],
          kpiItems: [],
        };
      }

      return undefined;
    })
    .filter((b): b is BlockRect => b !== undefined);

  return {
    sheet: sheet.name,
    blocks,
    freezeCell: resolved.freezeCell,
    printArea: resolved.printArea,
    maxRow: resolved.maxRow,
    maxCol: resolved.maxCol,
  };
}

/** Pass 1: builds the semantic layout map for a whole workbook. */
export function buildWorkbookLayoutMap(spec: WorkbookSpec): WorkbookLayoutMap {
  const map: WorkbookLayoutMap = {};
  for (const sheet of spec.sheets) {
    if (!isNativeSheet(sheet)) continue;
    map[sheet.name] = buildSheetLayoutMap(sheet);
  }
  return map;
}

function findBlock(ctx: SemanticRefContext, id: string): BlockRect {
  const here = ctx.layoutMap[ctx.sheet];
  const local = here?.blocks.find((b) => b.id === id);
  if (local) return local;

  for (const [sheetName, map] of Object.entries(ctx.layoutMap)) {
    if (sheetName === ctx.sheet) continue;
    const found = map.blocks.find((b) => b.id === id);
    if (found) return found;
  }

  const valid = Object.values(ctx.layoutMap)
    .flatMap((m) => m.blocks.map((b) => `${m.sheet}:${b.id}`))
    .sort();
  throw new Error(
    `Unknown semantic block "@${id}". Valid block ids: ${valid.length > 0 ? valid.join(", ") : "(none)"}.`,
  );
}

function findColumn(block: BlockRect, colKey: string): SemanticColumn {
  const col = block.columns.find((c) => c.key === colKey);
  if (col) return col;
  throw new Error(
    `Unknown column "${colKey}" in block "${block.id}" (${block.sheet}). Valid column keys: ${block.columns
      .map((c) => c.key)
      .join(", ")}.`,
  );
}

function unquote(selector: string): string | undefined {
  if (selector.length >= 2 && selector.startsWith('"') && selector.endsWith('"')) {
    return selector.slice(1, -1);
  }
  return undefined;
}

function rectToA1(rect: SheetRect): string {
  return `${colIndexToLetter(rect.c1)}${rect.r1}:${colIndexToLetter(rect.c2)}${rect.r2}`;
}

function resolveToken(match: RegExpExecArray, ctx: SemanticRefContext): string {
  const blockId = match[1];
  const colPart = match[2] ?? "";
  const selector = match[3] ? match[3].slice(1, -1).trim() : undefined;

  // ------------------------------------------------------------ @this.<colKey>
  if (blockId === "this") {
    if (!colPart.startsWith(".") || colPart.startsWith(".(")) {
      throw new Error('Malformed "@this" ref: expected @this.<colKey>.');
    }
    const colKey = colPart.slice(1);
    if (ctx.blockId === undefined || ctx.row === undefined) {
      throw new Error(
        `"@this.${colKey}" requires a table cell or column formula context (no enclosing block/row).`,
      );
    }
    const block = findBlock(ctx, ctx.blockId);
    if (block.kind !== "table") {
      throw new Error(`"@this.${colKey}" is only valid inside a table block (got "${block.kind}").`);
    }
    const col = findColumn(block, colKey);
    return qualify(block.sheet, `${col.letter}${ctx.row}`, ctx.sheet);
  }

  const block = findBlock(ctx, blockId);

  // ------------------------------------------------------------ @<BlockId>[all]
  if (colPart === "" && selector === "all") {
    return qualify(block.sheet, rectToA1(block.rect), ctx.sheet);
  }

  // ------------------------------------------------------- @<BlockId>.<key> ...
  if (colPart.startsWith(".(")) {
    const rawCols = colPart
      .slice(2, -1)
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (rawCols.length === 0) {
      throw new Error(`Malformed column list in "@${blockId}${colPart}": list at least one column key.`);
    }
    const cols = rawCols.map((key) => findColumn(block, key));
    const first = cols.reduce((a, b) => (a.index <= b.index ? a : b));
    const last = cols.reduce((a, b) => (a.index >= b.index ? a : b));

    if (selector === "header:*") {
      if (block.headerRow === undefined) {
        throw new Error(`Block "${block.id}" has no header row.`);
      }
      return qualify(
        block.sheet,
        `${first.letter}${block.headerRow}:${last.letter}${block.headerRow}`,
        ctx.sheet,
      );
    }
    if (selector === "*") {
      if (block.firstDataRow === undefined || block.lastDataRow === undefined) {
        throw new Error(`Block "${block.id}" has no data rows.`);
      }
      return qualify(
        block.sheet,
        `${first.letter}${block.firstDataRow}:${last.letter}${block.lastDataRow}`,
        ctx.sheet,
      );
    }
    throw new Error(
      `Unsupported selector "[${selector ?? ""}]" on "@${blockId}${colPart}". Use [header:*] or [*].`,
    );
  }

  if (colPart === "") {
    throw new Error(
      `Malformed semantic ref "@${blockId}${selector ? `[${selector}]` : ""}": expected @${blockId}.<key>, @${blockId}.(<cols>)[...], or @${blockId}[all].`,
    );
  }

  const key = colPart.slice(1);

  if (block.kind === "assumptions") {
    if (selector !== undefined) {
      throw new Error(
        `"@${block.id}.${key}" takes no selector (got "[${selector}]"). Use @${block.id}[all] for the whole block.`,
      );
    }
    const found = block.assumptionKeys.find((a) => a.key === key);
    if (!found) {
      throw new Error(
        `Unknown assumption key "${key}" in block "${block.id}" (${block.sheet}). Valid keys: ${block.assumptionKeys
          .map((a) => a.key)
          .join(", ")}.`,
      );
    }
    return qualify(block.sheet, found.cell, ctx.sheet);
  }

  if (block.kind !== "table") {
    throw new Error(
      `"@${block.id}.${key}" is not supported on a "${block.kind}" block. Use @${block.id}[all].`,
    );
  }

  const col = findColumn(block, key);

  if (selector === undefined) {
    throw new Error(
      `Missing selector on "@${block.id}.${key}". Use ["<rowKey>"], [summary], [*], or [header:*].`,
    );
  }

  if (selector === "header:*") {
    if (block.headerRow === undefined) throw new Error(`Table "${block.id}" has no header row.`);
    return qualify(block.sheet, `${col.letter}${block.headerRow}`, ctx.sheet);
  }

  if (selector === "*") {
    if (block.firstDataRow === undefined || block.lastDataRow === undefined) {
      throw new Error(`Table "${block.id}" has no data rows.`);
    }
    return qualify(
      block.sheet,
      `${col.letter}${block.firstDataRow}:${col.letter}${block.lastDataRow}`,
      ctx.sheet,
    );
  }

  if (selector === "summary") {
    if (block.summaryRow === undefined) {
      throw new Error(`Table "${block.id}" has no summaryRow, so "@${block.id}.${key}[summary]" cannot resolve.`);
    }
    return qualify(block.sheet, `${col.letter}${block.summaryRow}`, ctx.sheet);
  }

  const rowKey = unquote(selector);
  if (rowKey === undefined) {
    throw new Error(
      `Unsupported selector "[${selector}]" on "@${block.id}.${key}". Use ["<rowKey>"], [summary], [*], or [header:*].`,
    );
  }

  const row = block.rowKeys.find((r) => r.rowKey === rowKey);
  if (!row) {
    throw new Error(
      `Unknown row key "${rowKey}" in table "${block.id}" (${block.sheet}). Valid row keys: ${block.rowKeys
        .map((r) => r.rowKey)
        .join(", ")}.`,
    );
  }
  return qualify(block.sheet, `${col.letter}${row.excelRow}`, ctx.sheet);
}

/**
 * Resolves a single reference. Non-`@` strings (plain A1) pass through unchanged.
 */
export function resolveSemanticRef(ref: string, ctx: SemanticRefContext): string {
  if (!ref.trimStart().startsWith("@")) return ref;
  TOKEN_RE.lastIndex = 0;
  const match = TOKEN_RE.exec(ref.trim());
  if (!match || match[0] !== ref.trim()) {
    throw new Error(
      `Malformed semantic ref "${ref}". Expected @<BlockId>.<key>[selector], @<BlockId>.(<cols>)[selector], @<BlockId>[all], or @this.<colKey>.`,
    );
  }
  return resolveToken(match, ctx);
}

/**
 * Lowers every `@...` token inside a formula. String literals are skipped, and
 * formulas without any `@` token are returned byte-identical.
 */
export function lowerFormulaSemanticRefs(formula: string, ctx: SemanticRefContext): string {
  if (!formula.includes("@")) return formula;

  let out = "";
  let i = 0;
  let inString = false;

  while (i < formula.length) {
    const ch = formula[i];
    if (ch === '"') {
      inString = !inString;
      out += ch;
      i += 1;
      continue;
    }
    if (!inString && ch === "@") {
      TOKEN_RE.lastIndex = 0;
      const match = TOKEN_RE.exec(formula.slice(i));
      if (!match) {
        throw new Error(`Malformed semantic ref near "${formula.slice(i, i + 32)}" in "${formula}".`);
      }
      out += resolveToken(match, ctx);
      i += match[0].length;
      continue;
    }
    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Pass 2: returns a lowered clone of the workbook plus its layout map.
 *
 * Column `formula` templates and chart refs are lowered at their use sites
 * because they need per-row / per-block context.
 */
export function lowerWorkbookSemanticRefs(spec: WorkbookSpec): {
  spec: WorkbookSpec;
  layoutMap: WorkbookLayoutMap;
} {
  const lowered = structuredClone(spec);
  const layoutMap = buildWorkbookLayoutMap(lowered);

  for (const sheet of lowered.sheets) {
    if (!isNativeSheet(sheet)) continue;
    const sheetMap = layoutMap[sheet.name];

    for (const [index, block] of sheet.blocks.entries()) {
      const id = blockIdFor(block, index);
      const ctx: SemanticRefContext = { layoutMap, sheet: sheet.name, blockId: id };

      if (block.kind === "kpi-banner") {
        for (const item of block.items) {
          if (typeof item.formula === "string") {
            item.formula = lowerFormulaSemanticRefs(item.formula, ctx);
          } else if (typeof item.value === "string" && item.value.includes("@")) {
            const rawVal = item.value.trimStart();
            const loweredVal = lowerFormulaSemanticRefs(rawVal.startsWith("@") ? `=${rawVal}` : rawVal, ctx);
            item.formula = loweredVal;
            delete item.value;
          }
        }
      } else if (block.kind === "assumptions") {
        for (const row of block.rows) {
          if (typeof row.value === "string") {
            row.value = lowerFormulaSemanticRefs(row.value, ctx);
          }
        }
      } else if (block.kind === "table") {
        const placed = sheetMap?.blocks.find((b) => b.id === id);
        block.rows.forEach((row, rowIdx) => {
          const excelRow =
            placed && placed.firstDataRow !== undefined ? placed.firstDataRow + rowIdx : undefined;
          for (const [key, value] of Object.entries(row)) {
            if (typeof value === "string") {
              row[key] = lowerFormulaSemanticRefs(value, { ...ctx, row: excelRow });
            }
          }
        });
      } else if (block.kind === "chart") {
        if (typeof block.categoriesRef === "string") {
          block.categoriesRef = resolveSemanticRef(block.categoriesRef, ctx);
        }
        if (Array.isArray(block.seriesRefs)) {
          block.seriesRefs = block.seriesRefs.map((r) => resolveSemanticRef(r, ctx));
        }
        if (typeof block.source === "string" && block.source.startsWith("@")) {
          block.source = resolveSemanticRef(block.source, ctx);
        }
      }
    }

    if (sheet.cellOverrides) {
      const ctx: SemanticRefContext = { layoutMap, sheet: sheet.name };
      for (const [a1, value] of Object.entries(sheet.cellOverrides)) {
        if (typeof value === "string") {
          sheet.cellOverrides[a1] = lowerFormulaSemanticRefs(value, ctx);
        }
      }
    }
  }

  return { spec: lowered, layoutMap };
}
