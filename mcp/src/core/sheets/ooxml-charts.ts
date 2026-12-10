import { parseCellRef } from "./a1.js";
import type { SheetChartType } from "./commands.js";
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
  widthCols?: number;
  heightRows?: number;
}

export interface InjectChartsResult {
  buffer: Uint8Array;
  chartCount: number;
  /** Every zip entry this module added. */
  parts: string[];
}

const DEFAULT_WIDTH_COLS = 6;
const DEFAULT_HEIGHT_ROWS = 12;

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

  return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>${tx}${spPr}${cat}${val}${smooth}</c:ser>`;
}

function buildChartXml(spec: NativeChartSpec, colors: string[]): string {
  const palette = colors.length > 0 ? colors : ["#16A34A", "#111214", "#52555E", "#C9A961"];
  const axCat = 111111111;
  const axVal = 222222222;

  const title = spec.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:t>${esc(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    : "";

  const axes = `<c:catAx><c:axId val="${axCat}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="${axVal}"/></c:catAx><c:valAx><c:axId val="${axVal}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:numFmt formatCode="${esc(spec.numberFormat ?? "General")}" sourceLinked="0"/><c:crossAx val="${axCat}"/></c:valAx>`;

  let plot: string;

  if (spec.type === "pie") {
    const ser = seriesXml(spec, 0, palette[0], "pie");
    plot = `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>`;
  } else if (spec.type === "line") {
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "line"))
      .join("");
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:marker val="1"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:lineChart>${axes}`;
  } else if (spec.type === "area") {
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "area"))
      .join("");
    plot = `<c:areaChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers}<c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:areaChart>${axes}`;
  } else if (spec.type === "combo") {
    const barCount = spec.series.length > 1 ? spec.series.length - 1 : 1;
    const barSers = spec.series
      .slice(0, barCount)
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "bar"))
      .join("");
    const lineSers = spec.series
      .slice(barCount)
      .map((_, i) => seriesXml(spec, barCount + i, palette[(barCount + i) % palette.length], "line"))
      .join("");
    plot =
      `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${barSers}<c:gapWidth val="150"/><c:overlap val="-27"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:barChart>` +
      (lineSers
        ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${lineSers}<c:marker val="1"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:lineChart>`
        : "") +
      axes;
  } else {
    const barDir = spec.type === "bar" ? "bar" : "col";
    const sers = spec.series
      .map((_, i) => seriesXml(spec, i, palette[i % palette.length], "bar"))
      .join("");
    plot = `<c:barChart><c:barDir val="${barDir}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${sers}<c:gapWidth val="150"/><c:overlap val="-27"/><c:axId val="${axCat}"/><c:axId val="${axVal}"/></c:barChart>${axes}`;
  }

  const legend =
    spec.series.length > 1
      ? `<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${NS_CHART}" xmlns:a="${NS_MAIN}" xmlns:r="${NS_REL_DOC}"><c:chart>${title}<c:autoTitleDeleted val="${spec.title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

function buildDrawingXml(
  frames: Array<{ chartRelId: string; fromCol: number; fromRow: number; toCol: number; toRow: number; name: string }>,
): string {
  const anchors = frames
    .map(
      (f, i) =>
        `<xdr:twoCellAnchor>` +
        `<xdr:from><xdr:col>${f.fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${f.fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
        `<xdr:to><xdr:col>${f.toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${f.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
        `<xdr:graphicFrame macro="">` +
        `<xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="${esc(f.name)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
        `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>` +
        `<a:graphic><a:graphicData uri="${NS_CHART}"><c:chart xmlns:c="${NS_CHART}" xmlns:r="${NS_REL_DOC}" r:id="${f.chartRelId}"/></a:graphicData></a:graphic>` +
        `</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`,
    )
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

  let insertAt = -1;
  for (const name of AFTER_DRAWING) {
    const idx = withNs.indexOf(`<${name}`);
    if (idx !== -1 && (insertAt === -1 || idx < insertAt)) insertAt = idx;
  }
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
      files[chartPath] = encode(buildChartXml(spec, colors));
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
      frames.push({
        chartRelId: relId,
        fromCol,
        fromRow,
        toCol: fromCol + widthCols,
        toRow: fromRow + heightRows,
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

