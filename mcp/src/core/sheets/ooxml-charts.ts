import { colIndexToLetter, parseCellRef } from "./a1.js";
import type { CellValue, SheetChartType } from "./commands.js";
import {
  buildChartDataLabelsXml,
  resolveDefaultDLblPos,
  validateChartDLblsSchema,
} from "../shared/ooxml-chart-labels.js";
import { unzipSync, zipSync } from "fflate";

/**
 * Host-side native Excel chart writer.
 *
 * The MIT `exceljs` fallback cannot author charts, and v0.3 degraded an
 * `insert.chart` command into a literal `"chart:<title>"` text cell — silent
 * capability loss behind an `ok: true` response. This module post-processes the
 * `exceljs` archive with `fflate` and injects real ECMA-376 chart parts:
 *
 *   xl/charts/chart{n}.xml                      live `<c:f>` refs + populated caches
 *   xl/drawings/drawing{m}.xml                  `<xdr:twoCellAnchor>` graphic frames
 *   xl/drawings/_rels/drawing{m}.xml.rels       chart relationships
 *   xl/worksheets/_rels/sheet{k}.xml.rels       drawing relationship (maxExistingRId + 1)
 *   [Content_Types].xml                         chart + drawing overrides
 *   xl/worksheets/sheet{k}.xml                  `<drawing r:id="..."/>` in strict child order
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only. MIT-only
 * dependencies (`fflate`).
 */

export interface NativeChartSpec {
  sheet: string;
  type: SheetChartType;
  title?: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  /** Top-left anchor cell, e.g. `G6`. */
  anchor: string;
  widthCols?: number;
  heightRows?: number;
  numberFormat?: string;
  /** Live category range (`Sheet!$A$2:$A$7`). */
  categoriesRef?: string;
  /** Live value ranges, aligned with `series`. */
  seriesRefs?: string[];
  /** Live series-name cells, aligned with `series`. */
  seriesNameRefs?: string[];
}

export interface InjectChartsOptions {
  charts: NativeChartSpec[];
  /** Active Sheet Combo chart palette (hex, `#RRGGBB`). */
  colors?: string[];
  /** Typeface applied to chart titles, axis ticks, data labels, and legends. */
  fontFamily?: string;
  widthCols?: number;
  heightRows?: number;
}

export interface InjectChartsResult {
  buffer: Uint8Array;
  chartCount: number;
  /** Every zip entry this module added. */
  parts: string[];
}

const DEFAULT_WIDTH_COLS = 7;
const DEFAULT_HEIGHT_ROWS = 14;

const NS_CHART = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const NS_MAIN = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_REL_DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";

const CT_CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
const CT_DRAWING = "application/vnd.openxmlformats-officedocument.drawing+xml";

/** `<drawing>` must precede these worksheet children (ECMA-376 child order). */
const AFTER_DRAWING = [
  "legacyDrawing",
  "legacyDrawingHF",
  "drawingHF",
  "picture",
  "oleObjects",
  "controls",
  "webPublishItems",
  "tableParts",
  "extLst",
];

function esc(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function stripHash(hex: string): string {
  return hex.replace("#", "").toUpperCase();
}

function strCache(values: string[]): string {
  const pts = values
    .map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`)
    .join("");
  return `<c:strCache><c:ptCount val="${values.length}"/>${pts}</c:strCache>`;
}

function numCache(values: number[], formatCode: string): string {
  const pts = values
    .map((v, i) => `<c:pt idx="${i}"><c:v>${Number.isFinite(v) ? v : 0}</c:v></c:pt>`)
    .join("");
  return `<c:numCache><c:formatCode>${esc(formatCode)}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache>`;
}

function seriesXml(
  spec: NativeChartSpec,
  index: number,
  color: string,
  kind: "bar" | "line" | "area" | "pie",
  dataLabelsXml = "",
): string {
  const s = spec.series[index];
  const nameRef = spec.seriesNameRefs?.[index];
  const valueRef = spec.seriesRefs?.[index];

  const tx = nameRef
    ? `<c:tx><c:strRef><c:f>${esc(nameRef)}</c:f>${strCache([s.name])}</c:strRef></c:tx>`
    : `<c:tx><c:v>${esc(s.name)}</c:v></c:tx>`;

  const cat = spec.categoriesRef
    ? `<c:cat><c:strRef><c:f>${esc(spec.categoriesRef)}</c:f>${strCache(spec.categories)}</c:strRef></c:cat>`
    : `<c:cat><c:strLit>${strCache(spec.categories)}</c:strLit></c:cat>`;

  const val = valueRef
    ? `<c:val><c:numRef><c:f>${esc(valueRef)}</c:f>${numCache(s.values, spec.numberFormat ?? "General")}</c:numRef></c:val>`
    : `<c:val><c:numLit>${numCache(s.values, spec.numberFormat ?? "General")}</c:numLit></c:val>`;

  const spPr =
    kind === "line"
      ? `<c:spPr><a:ln w="28575"><a:solidFill><a:srgbClr val="${stripHash(color)}"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${stripHash(color)}"/></a:solidFill></c:spPr></c:marker>`
      : `<c:spPr><a:solidFill><a:srgbClr val="${stripHash(color)}"/></a:solidFill></c:spPr>`;

  const smooth = kind === "line" ? `<c:smooth val="0"/>` : "";

  return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>${tx}${spPr}${dataLabelsXml}${cat}${val}${smooth}</c:ser>`;
}

function buildChartXml(spec: NativeChartSpec, colors: string[], fontFamily = "Inter"): string {
  const palette = colors.length > 0 ? colors : ["#16A34A", "#111214", "#52555E", "#C9A961"];
  const axCat = 111111111;
  const axVal = 222222222;
  const fontEsc = esc(fontFamily);
  const axisFontPr =
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="52555E"/></a:solidFill><a:latin typeface="${fontEsc}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const majorGridlines =
    `<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E1D8"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`;

  const title = spec.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1250" b="1"><a:solidFill><a:srgbClr val="111214"/></a:solidFill><a:latin typeface="${fontEsc}"/></a:defRPr></a:pPr><a:r><a:t>${esc(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    : "";

  const axes =
    `<c:catAx><c:axId val="${axCat}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>` +
    `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>${axisFontPr}<c:crossAx val="${axVal}"/></c:catAx>` +
    `<c:valAx><c:axId val="${axVal}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>` +
    `${majorGridlines}<c:numFmt formatCode="${esc(spec.numberFormat ?? "General")}" sourceLinked="0"/>` +
    `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${axisFontPr}<c:crossAx val="${axCat}"/></c:valAx>`;

  const barDLblsTag = buildChartDataLabelsXml({
    numberFormat: spec.numberFormat ?? "General",
    fontFamily,
    textHex: "111214",
    pos: resolveDefaultDLblPos("bar"),
    showVal: true,
  });
  const lineDLblsTag = buildChartDataLabelsXml({
    numberFormat: spec.numberFormat ?? "General",
    fontFamily,
    textHex: "111214",
    pos: resolveDefaultDLblPos("line"),
    showVal: true,
  });
  const areaDLblsTag = buildChartDataLabelsXml({
    numberFormat: spec.numberFormat ?? "General",
    fontFamily,
    textHex: "111214",
    pos: resolveDefaultDLblPos("area"),
    showVal: true,
  });
  const primaryLabelIdx = (() => {
    const endingIdx = spec.series.findIndex((s) => /\bending\b/i.test(s.name));
    if (endingIdx >= 0) return endingIdx;
    const metricIdx = spec.series.findIndex((s) => /\b(total|run[\s_-]*rate|income)\b/i.test(s.name));
    return metricIdx >= 0 ? metricIdx : spec.series.length - 1;
  })();

  let plot: string;

  if (spec.type === "pie") {
    const ser = seriesXml(spec, 0, palette[0], "pie");
    const pieDLbls = `<c:dLbls><c:numFmt formatCode="0%" sourceLinked="1"/><c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="1"/><c:showSerName val="0"/><c:showPercent val="1"/></c:dLbls>`;
    plot = `<c:pieChart><c:varyColors val="1"/>${ser}${pieDLbls}<c:firstSliceAng val="0"/></c:pieChart>`;
  } else if (spec.type === "line") {
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "line", i === primaryLabelIdx ? lineDLblsTag : ""))
      .join("");
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:lineChart>${axes}`;
  } else if (spec.type === "area") {
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "area", i === primaryLabelIdx ? areaDLblsTag : ""))
      .join("");
    plot = `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:areaChart>${axes}`;
  } else if (spec.type === "combo") {
    const barCount = spec.series.length > 1 ? spec.series.length - 1 : 1;
    const barSers = spec.series
      .slice(0, barCount)
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "bar", i === primaryLabelIdx ? barDLblsTag : ""))
      .join("");
    const lineSers = spec.series
      .slice(barCount)
      .map((_, i) => seriesXml(spec, barCount + i, palette[(barCount + i) % palette.length], "line", barCount + i === primaryLabelIdx ? lineDLblsTag : ""))
      .join("");
    plot =
      `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${barSers}<c:gapWidth val="80"/><c:overlap val="-15"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:barChart>` +
      (lineSers
        ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lineSers}<c:marker val="1"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:lineChart>`
        : "") +
      axes;
  } else {
    const barDir = spec.type === "bar" ? "bar" : "col";
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "bar", i === primaryLabelIdx ? barDLblsTag : ""))
      .join("");
    plot = `<c:barChart><c:barDir val="${barDir}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers}<c:gapWidth val="80"/><c:overlap val="-15"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:barChart>${axes}`;
  }

  const legend =
    spec.series.length >= 1
      ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="52555E"/></a:solidFill><a:latin typeface="${fontEsc}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr></c:legend>`
      : "";

  const chartCardSpPr =
    `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E5E1D8"/></a:solidFill></a:ln></c:spPr>`;
  const plotAreaSpPr =
    `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${NS_CHART}" xmlns:a="${NS_MAIN}" xmlns:r="${NS_REL_DOC}"><c:date1904 val="0"/><c:roundedCorners val="1"/><c:chart>${title}<c:autoTitleDeleted val="${spec.title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}${plotAreaSpPr}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${chartCardSpPr}</c:chartSpace>`;
}

function buildDrawingXml(
  frames: Array<{ chartRelId: string; fromCol: number; fromRow: number; toCol: number; toRow: number; name: string }>,
): string {
  const anchors = frames
    .map((f, i) => {
      const offX = Math.max(0, f.fromCol) * 685800;
      const offY = Math.max(0, f.fromRow) * 266700;
      const extCx = Math.max(1, f.toCol - f.fromCol) * 685800;
      const extCy = Math.max(1, f.toRow - f.fromRow) * 266700;
      return (
        `<xdr:twoCellAnchor>` +
        `<xdr:from><xdr:col>${f.fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${f.fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
        `<xdr:to><xdr:col>${f.toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${f.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
        `<xdr:graphicFrame macro="">` +
        `<xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(f.name)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
        `<xdr:xfrm><a:off x="${offX}" y="${offY}"/><a:ext cx="${extCx}" cy="${extCy}"/></xdr:xfrm>` +
        `<a:graphic><a:graphicData uri="${NS_CHART}"><c:chart xmlns:c="${NS_CHART}" xmlns:r="${NS_REL_DOC}" r:id="${f.chartRelId}"/></a:graphicData></a:graphic>` +
        `</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`
      );
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_MAIN}">${anchors}</xdr:wsDr>`;
}

function relsXml(entries: Array<{ id: string; type: string; target: string }>): string {
  const body = entries
    .map((e) => `<Relationship Id="${e.id}" Type="${e.type}" Target="${e.target}"/>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS_PKG_REL}">${body}</Relationships>`;
}

function nextRelId(relsText: string): string {
  let max = 0;
  for (const m of relsText.matchAll(/Id="rId(\d+)"/g)) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `rId${max + 1}`;
}

/**
 * Finds the start index of the earliest top-level direct child of `<worksheet>`
 * whose local tag name matches `tagNames`, ignoring nested tags inside
 * `<cfRule>`, `<extLst>`, etc.
 */
function findTopLevelWorksheetChild(worksheetXml: string, tagNames: readonly string[]): number {
  const targetSet = new Set(tagNames);
  const wsOpen = worksheetXml.search(/<worksheet\b[^>]*>/);
  if (wsOpen === -1) return -1;
  const wsStartEnd = worksheetXml.indexOf(">", wsOpen);
  if (wsStartEnd === -1) return -1;

  let depth = 1;
  let pos = wsStartEnd + 1;
  while (pos < worksheetXml.length) {
    const lt = worksheetXml.indexOf("<", pos);
    if (lt === -1) break;
    // Skip XML declarations / comments / CDATA if any
    if (worksheetXml.startsWith("<?", lt)) {
      const end = worksheetXml.indexOf("?>", lt + 2);
      pos = end === -1 ? worksheetXml.length : end + 2;
      continue;
    }
    if (worksheetXml.startsWith("<!--", lt)) {
      const end = worksheetXml.indexOf("-->", lt + 4);
      pos = end === -1 ? worksheetXml.length : end + 3;
      continue;
    }
    const gt = worksheetXml.indexOf(">", lt + 1);
    if (gt === -1) break;
    const raw = worksheetXml.slice(lt + 1, gt).trim();
    if (raw.startsWith("/")) {
      depth -= 1;
      if (depth <= 0) break;
      pos = gt + 1;
      continue;
    }
    const selfClosing = raw.endsWith("/");
    const spaceIdx = raw.search(/[\s/]/);
    const rawName = spaceIdx === -1 ? raw : raw.slice(0, spaceIdx);
    const localName = rawName.includes(":") ? rawName.split(":").pop()! : rawName;
    if (depth === 1 && targetSet.has(localName)) {
      return lt;
    }
    if (!selfClosing) {
      depth += 1;
    }
    pos = gt + 1;
  }
  return -1;
}

/** Inserts `<drawing r:id="..."/>` respecting the strict worksheet child order. */
export function insertDrawingElement(worksheetXml: string, relId: string): string {
  const tag = `<drawing r:id="${relId}"/>`;
  if (worksheetXml.includes("<drawing ")) return worksheetXml;

  let withNs = worksheetXml;
  if (!/xmlns:r\s*=/.test(withNs)) {
    withNs = withNs.replace(
      /<worksheet\b/,
      `<worksheet xmlns:r="${NS_REL_DOC}"`,
    );
  }

  let insertAt = findTopLevelWorksheetChild(withNs, AFTER_DRAWING);
  if (insertAt === -1) insertAt = withNs.lastIndexOf("</worksheet>");
  if (insertAt === -1) throw new Error("Malformed worksheet XML: no </worksheet> close tag.");

  return `${withNs.slice(0, insertAt)}${tag}${withNs.slice(insertAt)}`;
}

function resolveWorksheetPaths(files: Record<string, Uint8Array>): Record<string, string> {
  const workbookXml = files["xl/workbook.xml"] ? decode(files["xl/workbook.xml"]) : "";
  const relsText = files["xl/_rels/workbook.xml.rels"]
    ? decode(files["xl/_rels/workbook.xml.rels"])
    : "";

  const relTargets = new Map<string, string>();
  for (const m of relsText.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const tag = m[0];
    const id = /Id="([^"]+)"/.exec(tag)?.[1];
    const target = /Target="([^"]+)"/.exec(tag)?.[1];
    if (id && target) relTargets.set(id, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }

  const out: Record<string, string> = {};
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*\/>/g)) {
    const tag = m[0];
    const name = /name="([^"]+)"/.exec(tag)?.[1];
    const rid = /r:id="([^"]+)"/.exec(tag)?.[1];
    if (!name || !rid) continue;
    const target = relTargets.get(rid);
    if (!target) continue;
    out[decodeXmlEntities(name)] = `xl/${target.replace(/^\.\//, "")}`;
  }
  return out;
}

function nextIndex(files: Record<string, Uint8Array>, prefix: string, suffix: string): number {
  let max = 0;
  for (const key of Object.keys(files)) {
    const m = new RegExp(`^${prefix}(\\d+)${suffix.replace(".", "\\.")}$`).exec(key);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return max + 1;
}

function addContentTypeOverride(contentTypes: string, partName: string, contentType: string): string {
  if (contentTypes.includes(`PartName="${partName}"`)) return contentTypes;
  return contentTypes.replace(
    "</Types>",
    `<Override PartName="${partName}" ContentType="${contentType}"/></Types>`,
  );
}

/**
 * Injects every `charts` entry as a real native Excel chart.
 *
 * Throws when a chart cannot be emitted — the caller decides whether that is a
 * hard failure (`strictCapabilities`) or a reported warning.
 */
export function injectNativeCharts(
  xlsx: Uint8Array,
  options: InjectChartsOptions,
): InjectChartsResult {
  const files = unzipSync(xlsx) as Record<string, Uint8Array>;
  const parts: string[] = [];
  let contentTypes = files["[Content_Types].xml"] ? decode(files["[Content_Types].xml"]) : "";
  if (!contentTypes) {
    throw new Error("Cannot inject native charts: [Content_Types].xml is missing from the workbook.");
  }

  const sheetPaths = resolveWorksheetPaths(files);
  const bySheet = new Map<string, NativeChartSpec[]>();
  for (const chart of options.charts) {
    const list = bySheet.get(chart.sheet) ?? [];
    list.push(chart);
    bySheet.set(chart.sheet, list);
  }

  const colors = options.colors ?? [];
  const fontFamily = options.fontFamily ?? "Inter";
  const widthCols = options.widthCols ?? DEFAULT_WIDTH_COLS;
  const heightRows = options.heightRows ?? DEFAULT_HEIGHT_ROWS;
  let chartCount = 0;

  for (const [sheetName, charts] of bySheet.entries()) {
    const sheetPath = sheetPaths[sheetName];
    if (!sheetPath || !files[sheetPath]) {
      throw new Error(
        `Cannot inject native charts: worksheet "${sheetName}" was not found in the workbook.`,
      );
    }

    const drawingIndex = nextIndex(files, "xl/drawings/drawing", ".xml");
    const drawingPath = `xl/drawings/drawing${drawingIndex}.xml`;
    const drawingRelsPath = `xl/drawings/_rels/drawing${drawingIndex}.xml.rels`;
    const drawingEntries: Array<{ id: string; type: string; target: string }> = [];
    const frames: Array<{
      chartRelId: string;
      fromCol: number;
      fromRow: number;
      toCol: number;
      toRow: number;
      name: string;
    }> = [];

    charts.forEach((spec, i) => {
      const anchor = parseCellRef(spec.anchor);
      if (!anchor) {
        throw new Error(`Invalid chart anchor "${spec.anchor}" for sheet "${sheetName}".`);
      }

      const chartIndex = nextIndex(files, "xl/charts/chart", ".xml");
      const chartPath = `xl/charts/chart${chartIndex}.xml`;
      files[chartPath] = encode(buildChartXml(spec, colors, fontFamily));
      parts.push(chartPath);
      contentTypes = addContentTypeOverride(contentTypes, `/${chartPath}`, CT_CHART);

      const relId = `rId${i + 1}`;
      drawingEntries.push({
        id: relId,
        type: `${NS_REL_DOC}/chart`,
        target: `../charts/chart${chartIndex}.xml`,
      });

      const fromCol = anchor.col - 1;
      const fromRow = anchor.row - 1;
      const chartWidthCols = spec.widthCols ?? widthCols;
      const chartHeightRows = spec.heightRows ?? heightRows;
      frames.push({
        chartRelId: relId,
        fromCol,
        fromRow,
        toCol: fromCol + chartWidthCols,
        toRow: fromRow + chartHeightRows,
        name: spec.title ?? `Chart ${i + 1}`,
      });
      chartCount += 1;
    });

    files[drawingPath] = encode(buildDrawingXml(frames));
    files[drawingRelsPath] = encode(relsXml(drawingEntries));
    parts.push(drawingPath, drawingRelsPath);
    contentTypes = addContentTypeOverride(contentTypes, `/${drawingPath}`, CT_DRAWING);

    const sheetFile = sheetPath.split("/").pop() as string;
    const sheetRelsPath = `xl/worksheets/_rels/${sheetFile}.rels`;
    const existingRels = files[sheetRelsPath] ? decode(files[sheetRelsPath]) : "";
    const drawingRelId = nextRelId(existingRels);
    const mergedRels = existingRels
      ? existingRels.replace(
          "</Relationships>",
          `<Relationship Id="${drawingRelId}" Type="${NS_REL_DOC}/drawing" Target="../drawings/drawing${drawingIndex}.xml"/></Relationships>`,
        )
      : relsXml([
          {
            id: drawingRelId,
            type: `${NS_REL_DOC}/drawing`,
            target: `../drawings/drawing${drawingIndex}.xml`,
          },
        ]);
    files[sheetRelsPath] = encode(mergedRels);
    parts.push(sheetRelsPath);

    files[sheetPath] = encode(insertDrawingElement(decode(files[sheetPath]), drawingRelId));
    parts.push(sheetPath);
  }

  files["[Content_Types].xml"] = encode(contentTypes);
  parts.push("[Content_Types].xml");

  return { buffer: zipSync(files, { level: 6 }), chartCount, parts };
}

export interface ChartDataAuditResult {
  chartDataValid: boolean;
  chartCount: number;
  errors: string[];
}

function expand1DFormulaRef(formulaRef: string): { sheet: string; refs: string[]; is2D: boolean } | undefined {
  const bang = formulaRef.lastIndexOf("!");
  if (bang === -1) return undefined;
  const sheet = formulaRef.slice(0, bang).trim().replace(/^'/, "").replace(/'$/, "");
  const a1 = formulaRef.slice(bang + 1).trim();
  const [left, right] = a1.split(":");
  const start = parseCellRef(left);
  const end = parseCellRef(right ?? left);
  if (!start || !end) return undefined;

  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);
  const is2D = r1 !== r2 && c1 !== c2;
  const refs: string[] = [];
  for (let r = r1; r <= r2; r += 1) {
    for (let c = c1; c <= c2; c += 1) {
      refs.push(`${sheet}!${colIndexToLetter(c)}${r}`);
    }
  }
  return { sheet, refs, is2D };
}

function parseCachePoints(blockXml: string): { ptCount: number; points: Map<number, string> } {
  const ptCountMatch = /<c:ptCount\s+val="(\d+)"\s*\/>/.exec(blockXml);
  const ptCount = ptCountMatch ? Number.parseInt(ptCountMatch[1], 10) : 0;
  const points = new Map<number, string>();
  for (const m of blockXml.matchAll(/<c:pt\s+idx="(\d+)"[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>\s*<\/c:pt>/g)) {
    const idx = Number.parseInt(m[1], 10);
    if (Number.isFinite(idx)) points.set(idx, decodeXmlEntities(m[2]));
  }
  return { ptCount, points };
}

/**
 * Validates every native chart in an exported `.xlsx` buffer against the workbook's
 * evaluated cells: verifies 1D numeric `<c:val>` references, matching category/value
 * `ptCount`, and zeroed `numCache` mismatches on non-zero cells.
 */
export function auditXlsxChartData(
  buffer: Uint8Array,
  cells: Record<string, CellValue>,
): ChartDataAuditResult {
  const errors: string[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buffer) as Record<string, Uint8Array>;
  } catch (err) {
    return {
      chartDataValid: false,
      chartCount: 0,
      errors: [`Cannot inspect workbook charts: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  const chartKeys = Object.keys(files)
    .filter((k) => /^xl\/charts\/chart\d+\.xml$/.test(k))
    .sort();

  for (const key of chartKeys) {
    const xml = decode(files[key]);
    errors.push(...validateChartDLblsSchema(xml, key));
    const seriesMatches = [...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)];
    if (seriesMatches.length === 0) {
      errors.push(`${key}: chart contains 0 <c:ser> series.`);
      continue;
    }

    seriesMatches.forEach((serMatch, sIdx) => {
      const serXml = serMatch[1];
      const label = `${key} series[${sIdx}]`;

      const catXml = /<c:cat>([\s\S]*?)<\/c:cat>/.exec(serXml)?.[1];
      if (!catXml) {
        errors.push(`${label}: missing <c:cat>.`);
        return;
      }
      const catCache = parseCachePoints(catXml);
      if (catCache.ptCount <= 0) {
        errors.push(`${label}: category ptCount is 0.`);
        return;
      }
      const catFormula = /<c:f>([\s\S]*?)<\/c:f>/.exec(catXml)?.[1];
      if (catFormula) {
        const expandedCat = expand1DFormulaRef(decodeXmlEntities(catFormula));
        if (!expandedCat || expandedCat.is2D) {
          errors.push(`${label}: <c:cat> ref "${catFormula}" is not a valid 1D range.`);
        } else if (expandedCat.refs.length !== catCache.ptCount) {
          errors.push(
            `${label}: <c:cat> ref "${catFormula}" spans ${expandedCat.refs.length} cells, expected ${catCache.ptCount}.`,
          );
        } else {
          const missing = expandedCat.refs.filter((r) => cells[r] === undefined || cells[r] === null);
          if (missing.length === expandedCat.refs.length) {
            errors.push(`${label}: <c:cat> ref "${catFormula}" points to empty/missing worksheet rows.`);
          }
        }
      }

      const valXml = /<c:val>([\s\S]*?)<\/c:val>/.exec(serXml)?.[1];
      if (!valXml) {
        errors.push(`${label}: missing <c:val>.`);
        return;
      }
      const valCache = parseCachePoints(valXml);
      if (valCache.ptCount <= 0) {
        errors.push(`${label}: <c:val> ptCount is 0.`);
        return;
      }
      if (valCache.ptCount !== catCache.ptCount) {
        errors.push(
          `${label}: <c:val> ptCount (${valCache.ptCount}) does not match <c:cat> ptCount (${catCache.ptCount}).`,
        );
      }

      const valFormula = /<c:f>([\s\S]*?)<\/c:f>/.exec(valXml)?.[1];
      if (valFormula) {
        const refText = decodeXmlEntities(valFormula);
        const expandedVal = expand1DFormulaRef(refText);
        if (!expandedVal || expandedVal.is2D) {
          errors.push(`${label}: <c:val> ref "${refText}" must be a 1D column/row vector.`);
          return;
        }
        if (expandedVal.refs.length !== valCache.ptCount) {
          errors.push(
            `${label}: <c:val> ref "${refText}" resolves to ${expandedVal.refs.length} cells, expected ${valCache.ptCount}.`,
          );
          return;
        }
        expandedVal.refs.forEach((cellRef, ptIdx) => {
          const cellVal = cells[cellRef];
          if (typeof cellVal !== "number" || !Number.isFinite(cellVal)) {
            errors.push(
              `${label}: <c:val> cell ${cellRef} is not numeric (got ${JSON.stringify(cellVal ?? null)}).`,
            );
            return;
          }
          const rawCached = valCache.points.get(ptIdx);
          const cachedNum = rawCached !== undefined ? Number(rawCached) : Number.NaN;
          if (Math.abs(cellVal) > 1e-9 && (!Number.isFinite(cachedNum) || Math.abs(cachedNum) <= 1e-9)) {
            errors.push(
              `${label}: <c:val> numCache[${ptIdx}] is ${rawCached ?? "missing"} while source cell ${cellRef} is ${cellVal}.`,
            );
          }
        });
      }
    });
  }

  return {
    chartDataValid: errors.length === 0,
    chartCount: chartKeys.length,
    errors,
  };
}

