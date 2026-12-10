import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { XMLParser } from "fast-xml-parser";
import { unzipSync, zipSync } from "fflate";
import { cellInRange, colIndexToLetter, expandCellRange, normalizeRangeRef } from "./a1.js";
import { isNativeSheet, type PassthroughSheet, type WorkbookSpec } from "./schema.js";

/**
 * Passthrough tab & locked-range XML protection for `.xlsx` files.
 *
 * Guarantees strict 0-byte-diff on `mode: "passthrough"` / `lockedByHuman`
 * worksheet XML and exact cell-XML preservation on `lockedRanges` by splicing
 * at the OOXML zip layer via `fflate`.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface WorkbookDiffViolation {
  sheet: string;
  scope: "passthrough" | "lockedSheet" | "lockedRange";
  ref: string;
  before: string;
  after: string;
}

export interface WorkbookDiffReport {
  ok: boolean;
  protectedTabs: string[];
  protectedRanges: Array<{ sheet: string; range: string }>;
  xmlByteIdenticalTabs: string[];
  violations: WorkbookDiffViolation[];
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function toArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function getWorkbookSheetXmlMap(
  zipFiles: Record<string, Uint8Array>,
): { sheetOrder: string[]; sheetToPath: Map<string, string> } {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const wbXmlBytes = zipFiles["xl/workbook.xml"];
  const relsBytes = zipFiles["xl/_rels/workbook.xml.rels"];
  if (!wbXmlBytes || !relsBytes) {
    return { sheetOrder: [], sheetToPath: new Map() };
  }

  const wbDoc = parser.parse(decodeUtf8(wbXmlBytes)) as Record<string, unknown>;
  const relsDoc = parser.parse(decodeUtf8(relsBytes)) as Record<string, unknown>;

  const relMap = new Map<string, string>();
  const relRoot = relsDoc["Relationships"] as Record<string, unknown> | undefined;
  for (const rel of toArray(
    relRoot?.["Relationship"] as Record<string, unknown> | Record<string, unknown>[] | undefined,
  )) {
    const id = String(rel["@_Id"] ?? "");
    const target = String(rel["@_Target"] ?? "").replace(/^\/+/, "");
    if (id && target) {
      const normalized = target.startsWith("xl/") ? target : `xl/${target}`;
      relMap.set(id, normalized);
    }
  }

  const sheetOrder: string[] = [];
  const sheetToPath = new Map<string, string>();
  const wbRoot = wbDoc["workbook"] as Record<string, unknown> | undefined;
  const sheetsNode = wbRoot?.["sheets"] as Record<string, unknown> | undefined;
  for (const sh of toArray(
    sheetsNode?.["sheet"] as Record<string, unknown> | Record<string, unknown>[] | undefined,
  )) {
    const name = String(sh["@_name"] ?? "");
    const rid = String(sh["@_r:id"] ?? "");
    if (name) {
      sheetOrder.push(name);
      const targetPath = relMap.get(rid);
      if (targetPath) sheetToPath.set(name, targetPath);
    }
  }

  return { sheetOrder, sheetToPath };
}

export function importXlsxAsPassthrough(
  xlsxBuffer: Uint8Array,
  sourcePath: string,
): { sheetNames: string[]; sheets: PassthroughSheet[] } {
  const files = unzipSync(xlsxBuffer);
  const { sheetOrder } = getWorkbookSheetXmlMap(files);
  return {
    sheetNames: sheetOrder,
    sheets: sheetOrder.map((name) => ({
      name,
      mode: "passthrough",
      sourcePath,
      lockedByHuman: true,
    })),
  };
}

export function hashSheetXml(xlsxBuffer: Uint8Array, sheetName: string): string {
  const files = unzipSync(xlsxBuffer);
  const { sheetToPath } = getWorkbookSheetXmlMap(files);
  const xmlPath = sheetToPath.get(sheetName);
  if (!xmlPath || !files[xmlPath]) {
    throw new Error(`Sheet "${sheetName}" XML not found in workbook`);
  }
  return createHash("sha256").update(files[xmlPath]).digest("hex");
}

function findCellXmlMatch(sheetXml: string, cellA1: string): string | undefined {
  const escaped = cellA1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`<c\\b[^>]*\\br="${escaped}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)`);
  const match = re.exec(sheetXml);
  return match?.[0];
}

export function extractRangeCellXml(
  xlsxBuffer: Uint8Array,
  sheetName: string,
  range: string,
): Map<string, string> {
  const files = unzipSync(xlsxBuffer);
  const { sheetToPath } = getWorkbookSheetXmlMap(files);
  const xmlPath = sheetToPath.get(sheetName);
  if (!xmlPath || !files[xmlPath]) {
    throw new Error(`Sheet "${sheetName}" XML not found in workbook`);
  }
  const xml = decodeUtf8(files[xmlPath]);
  const out = new Map<string, string>();
  for (const coord of expandCellRange(normalizeRangeRef(range))) {
    const cellXml = findCellXmlMatch(xml, coord.a1);
    if (cellXml !== undefined) {
      out.set(coord.a1, cellXml);
    }
  }
  return out;
}

function replaceCellXmlInSheet(
  sheetXml: string,
  cellA1: string,
  rowNumber: number,
  origCellXml: string | undefined,
): string {
  const escaped = cellA1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const existingRe = new RegExp(`<c\\b[^>]*\\br="${escaped}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)`);
  if (existingRe.test(sheetXml)) {
    return sheetXml.replace(existingRe, origCellXml ?? "");
  }
  if (!origCellXml) return sheetXml;
  const rowRe = new RegExp(`(<row\\b[^>]*\\br="${rowNumber}"[^>]*>)`);
  if (rowRe.test(sheetXml)) {
    return sheetXml.replace(rowRe, `$1${origCellXml}`);
  }
  return sheetXml.replace("</sheetData>", `<row r="${rowNumber}">${origCellXml}</row></sheetData>`);
}

function extractSharedStrings(zipFiles: Record<string, Uint8Array>): string[] {
  const bytes = zipFiles["xl/sharedStrings.xml"];
  if (!bytes) return [];
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const doc = parser.parse(decodeUtf8(bytes)) as Record<string, unknown>;
  const sst = doc["sst"] as Record<string, unknown> | undefined;
  const items = toArray(sst?.["si"] as unknown);
  return items.map((si) => {
    if (typeof si === "string") return si;
    if (!si || typeof si !== "object") return "";
    const rec = si as Record<string, unknown>;
    if (typeof rec["t"] === "string") return rec["t"];
    if (rec["t"] && typeof rec["t"] === "object" && "#text" in (rec["t"] as Record<string, unknown>)) {
      return String((rec["t"] as Record<string, unknown>)["#text"] ?? "");
    }
    if (Array.isArray(rec["r"])) {
      return rec["r"]
        .map((run) => {
          if (!run || typeof run !== "object") return "";
          const t = (run as Record<string, unknown>)["t"];
          if (typeof t === "string") return t;
          if (t && typeof t === "object" && "#text" in (t as Record<string, unknown>)) {
            return String((t as Record<string, unknown>)["#text"] ?? "");
          }
          return "";
        })
        .join("");
    }
    return "";
  });
}

function escapeXmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function inlineSharedStringsInSheet(sheetXml: string, sharedStrings: string[]): string {
  if (sharedStrings.length === 0) return sheetXml;
  return sheetXml.replace(
    /<c\b([^>]*?)\bt="s"([^>]*?)><v>(\d+)<\/v><\/c>/g,
    (_full, before: string, after: string, idxStr: string) => {
      const idx = Number(idxStr);
      const text = sharedStrings[idx] ?? "";
      return `<c${before}t="inlineStr"${after}><is><t>${escapeXmlText(text)}</t></is></c>`;
    },
  );
}

export function spliceWorkbookIntoXlsx(
  baseXlsxBuffer: Uint8Array,
  nativeXlsxBuffer: Uint8Array,
  spec: WorkbookSpec,
): Uint8Array {
  const origFiles = unzipSync(baseXlsxBuffer);
  const updFiles = unzipSync(nativeXlsxBuffer);
  const origMap = getWorkbookSheetXmlMap(origFiles);
  const updMap = getWorkbookSheetXmlMap(updFiles);
  const updSharedStrings = extractSharedStrings(updFiles);

  const outFiles: Record<string, Uint8Array> = { ...updFiles };
  if (origFiles["xl/sharedStrings.xml"]) {
    outFiles["xl/sharedStrings.xml"] = origFiles["xl/sharedStrings.xml"];
  }

  for (const sheetSpec of spec.sheets) {
    const origPath = origMap.sheetToPath.get(sheetSpec.name);
    const updPath = updMap.sheetToPath.get(sheetSpec.name);
    if (!origPath || !updPath || !origFiles[origPath] || !outFiles[updPath]) continue;

    if (!isNativeSheet(sheetSpec) || sheetSpec.lockedByHuman) {
      // Exact 0-byte-diff preservation of the protected worksheet XML
      outFiles[updPath] = origFiles[origPath];
      continue;
    }

    // Inline shared strings in updated native sheets so origFiles' sharedStrings.xml remains untouched
    let patchedXml = inlineSharedStringsInSheet(decodeUtf8(outFiles[updPath]), updSharedStrings);

    if (sheetSpec.lockedRanges.length > 0) {
      const origXml = decodeUtf8(origFiles[origPath]);

      for (const rng of sheetSpec.lockedRanges) {
        const coords = expandCellRange(normalizeRangeRef(rng));
        for (const coord of coords) {
          const origCellXml = findCellXmlMatch(origXml, coord.a1);
          patchedXml = replaceCellXmlInSheet(patchedXml, coord.a1, coord.row, origCellXml);
        }
      }
    }
    outFiles[updPath] = encodeUtf8(patchedXml);
  }

  return zipSync(outFiles);
}

export async function spliceWorkbookWithPassthrough(options: {
  baseXlsxBuffer: Uint8Array;
  nativeXlsxBuffer: Uint8Array;
  spec: WorkbookSpec;
}): Promise<{ buffer: Uint8Array; preservedTabs: string[]; updatedTabs: string[] }> {
  const buffer = spliceWorkbookIntoXlsx(
    options.baseXlsxBuffer,
    options.nativeXlsxBuffer,
    options.spec,
  );
  const preservedTabs = options.spec.sheets
    .filter((s) => !isNativeSheet(s) || Boolean(s.lockedByHuman))
    .map((s) => s.name);
  const updatedTabs = options.spec.sheets
    .filter((s) => isNativeSheet(s) && !s.lockedByHuman)
    .map((s) => s.name);
  return { buffer, preservedTabs, updatedTabs };
}

function serializeCellSnapshot(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v !== null && typeof v === "object" && "formula" in v) {
    const rec = v as { formula?: string; result?: unknown };
    return `=${rec.formula ?? ""}|${String(rec.result ?? "")}|${cell.numFmt ?? ""}`;
  }
  return `${String(v ?? "")}|${cell.numFmt ?? ""}`;
}

export async function diffWorkbooks(
  oldBuffer: Uint8Array,
  newBuffer: Uint8Array,
  spec: WorkbookSpec,
): Promise<WorkbookDiffReport> {
  const oldWb = new ExcelJS.Workbook();
  const newWb = new ExcelJS.Workbook();
  await oldWb.xlsx.load(Buffer.from(oldBuffer) as unknown as Parameters<typeof oldWb.xlsx.load>[0]);
  await newWb.xlsx.load(Buffer.from(newBuffer) as unknown as Parameters<typeof newWb.xlsx.load>[0]);

  const protectedTabs: string[] = [];
  const protectedRanges: Array<{ sheet: string; range: string }> = [];
  const xmlByteIdenticalTabs: string[] = [];
  const violations: WorkbookDiffViolation[] = [];

  for (const sheetSpec of spec.sheets) {
    const oldWs = oldWb.getWorksheet(sheetSpec.name);
    const newWs = newWb.getWorksheet(sheetSpec.name);
    const isWholeTabProtected = !isNativeSheet(sheetSpec) || Boolean(sheetSpec.lockedByHuman);
    const scope = !isNativeSheet(sheetSpec) ? "passthrough" : "lockedSheet";

    if (isWholeTabProtected) {
      protectedTabs.push(sheetSpec.name);
      if (!oldWs || !newWs) {
        violations.push({
          sheet: sheetSpec.name,
          scope,
          ref: "*",
          before: oldWs ? "present" : "missing",
          after: newWs ? "present" : "missing",
        });
        continue;
      }

      try {
        if (hashSheetXml(oldBuffer, sheetSpec.name) === hashSheetXml(newBuffer, sheetSpec.name)) {
          xmlByteIdenticalTabs.push(sheetSpec.name);
        }
      } catch {
        // Ignore if sheet XML mapping unavailable
      }

      const maxRow = Math.max(oldWs.rowCount, newWs.rowCount);
      const maxCol = Math.max(oldWs.columnCount, newWs.columnCount);
      for (let r = 1; r <= maxRow; r += 1) {
        for (let c = 1; c <= maxCol; c += 1) {
          const before = serializeCellSnapshot(oldWs.getCell(r, c));
          const after = serializeCellSnapshot(newWs.getCell(r, c));
          if (before !== after) {
            violations.push({
              sheet: sheetSpec.name,
              scope,
              ref: `${colIndexToLetter(c)}${r}`,
              before,
              after,
            });
          }
        }
      }
    } else if (isNativeSheet(sheetSpec) && sheetSpec.lockedRanges.length > 0) {
      for (const rng of sheetSpec.lockedRanges) {
        const normRng = normalizeRangeRef(rng);
        protectedRanges.push({ sheet: sheetSpec.name, range: normRng });
        if (!oldWs || !newWs) continue;
        const maxRow = Math.max(oldWs.rowCount, newWs.rowCount);
        const maxCol = Math.max(oldWs.columnCount, newWs.columnCount);
        for (let r = 1; r <= maxRow; r += 1) {
          for (let c = 1; c <= maxCol; c += 1) {
            const a1 = `${colIndexToLetter(c)}${r}`;
            if (!cellInRange(a1, normRng)) continue;
            const before = serializeCellSnapshot(oldWs.getCell(r, c));
            const after = serializeCellSnapshot(newWs.getCell(r, c));
            if (before !== after) {
              violations.push({
                sheet: sheetSpec.name,
                scope: "lockedRange",
                ref: a1,
                before,
                after,
              });
            }
          }
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    protectedTabs,
    protectedRanges,
    xmlByteIdenticalTabs,
    violations,
  };
}
