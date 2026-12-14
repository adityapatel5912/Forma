import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import PptxGenJSRaw from "pptxgenjs";
import { unzipSync, zipSync } from "fflate";
import { resolveCliEngineBinary, resolveDesktopEngineBinary } from "../shared/engine.js";
import { resolveFontsDir } from "../shared/fonts.js";
import {
  buildChartDataLabelsXml,
  resolveDefaultDLblPos,
} from "../shared/ooxml-chart-labels.js";
import {
  SLIDE_HEIGHT_IN,
  SLIDE_WIDTH_IN,
  type CompiledElement,
  type CompiledSlide,
} from "./archetypes.js";
import {
  contrastRatio,
  isDarkHex,
  mixHexColors,
  resolveAccessibleTextColor,
} from "./contrast.js";
import { lintDeck, type LintResult } from "./linter.js";
import {
  hasAdjacentMorphPair,
  resolveMorphNameMap,
  resolveSlideMotionDefaults,
} from "./motion/index.js";
import { applySlideMotion, encodeNonAsciiXml, validateSlideXml } from "./ooxml-motion.js";
import type { DeckDocument, NativeSlide } from "./schema.js";
import { spliceDeck } from "./splicer.js";

// Re-exported so existing v0.2 import sites (`../core/adapter.js`) keep working.
export { resolveCliEngineBinary, resolveDesktopEngineBinary };

// Handle CJS/ESM interop for pptxgenjs under NodeNext
type PptxGenConstructor = new () => PptxInstance;
interface PptxInstance {
  layout: string;
  defineLayout(opts: { name: string; width: number; height: number }): void;
  title: string;
  addSlide(): PptxSlide;
  ShapeType: { rect: string; roundRect: string; line?: string };
  ChartType: { bar: string; line: string };
  write(opts: { outputType: "uint8array" }): Promise<Uint8Array>;
}
interface PptxSlide {
  background: { color: string };
  addText(text: unknown, opts: Record<string, unknown>): void;
  addShape(shapeName: string, opts: Record<string, unknown>): void;
  addTable(rows: unknown[][], opts: Record<string, unknown>): void;
  addChart(chartType: string, data: unknown[], opts: Record<string, unknown>): void;
  addImage(opts: Record<string, unknown>): void;
  addNotes(notes: string): void;
}

const PptxGenJS: PptxGenConstructor =
  (PptxGenJSRaw as unknown as { default?: PptxGenConstructor }).default ??
  (PptxGenJSRaw as unknown as PptxGenConstructor);

export interface ExportOptions {
  projectDir?: string;
  fontsDir?: string;
}

export interface ExportResult {
  buffer: Uint8Array;
  lint: LintResult;
  validatedSlides: number;
  motionMatchedSteps: number;
  motionMatchedShapes: number;
  chartPartNames?: string[];
}

export interface DeckEngineAdapter {
  readonly name: string;
  exportPptx(deck: DeckDocument, options?: ExportOptions): Promise<ExportResult>;
}

function stripHash(hex: string): string {
  return hex.replace("#", "").toUpperCase();
}

function renderCompiledElement(
  pptx: PptxInstance,
  slide: PptxSlide,
  el: CompiledElement,
): void {
  if (el.kind === "rect") {
    const shapesMap = pptx.ShapeType as Record<string, string>;
    if (el.shapePreset === "line" && shapesMap.line) {
      slide.addShape(shapesMap.line, {
        objectName: el.name,
        x: el.x,
        y: el.y,
        w: el.w,
        h: el.h,
        line: { color: stripHash(el.stroke ?? el.fill), pt: el.strokeWidthPt ?? 0.75 },
      });
      return;
    }
    const shapeType =
      el.shapePreset && shapesMap[el.shapePreset]
        ? shapesMap[el.shapePreset]
        : el.radiusIn
          ? pptx.ShapeType.roundRect
          : pptx.ShapeType.rect;
    slide.addShape(shapeType, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      fill: { color: stripHash(el.fill) },
      line: el.stroke
        ? { color: stripHash(el.stroke), pt: el.strokeWidthPt ?? 1 }
        : { type: "none" },
      rectRadius: el.radiusIn ?? 0,
    });
    return;
  }

  if (el.kind === "svg" || el.kind === "connector") {
    // Injected directly as native <a:custGeom> vectors and glued <p:cxnSp> connectors in applySlideMotion()
    return;
  }

  if (el.kind === "image") {
    const resolved = path.resolve(el.imagePath);
    if (fs.existsSync(resolved)) {
      slide.addImage({
        objectName: el.name,
        path: resolved,
        x: el.x,
        y: el.y,
        w: el.w,
        h: el.h,
      });
    }
    return;
  }

  if (el.kind === "text") {
    const textRuns = el.runs.map((r, idx) => ({
      text: r.text,
      options: {
        bullet: r.bullet ?? false,
        breakLine: r.breakLine ?? (el.runs.length > 1 && idx < el.runs.length - 1),
        bold: r.bold ?? el.bold ?? false,
        italic: el.italic ?? false,
        color: stripHash(r.color ?? el.color),
        ...(r.fontSizePt !== undefined ? { fontSize: r.fontSizePt } : {}),
        ...(el.paraSpaceBeforePt && r.bullet && idx > 0
          ? { paraSpaceBefore: el.paraSpaceBeforePt }
          : {}),
      },
    }));

    const marginPt: [number, number, number, number] = el.marginIn
      ? [
          Math.round(el.marginIn[0] * 72),
          Math.round(el.marginIn[1] * 72),
          Math.round(el.marginIn[2] * 72),
          Math.round(el.marginIn[3] * 72),
        ]
      : [4, 7, 4, 7];

    slide.addText(textRuns, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      fontFace: el.fontFace,
      fontSize: el.fontSizePt,
      color: stripHash(el.color),
      align: el.align ?? "left",
      valign: el.valign ?? "top",
      margin: marginPt,
      lineSpacingMultiple: el.lineSpacingMultiple ?? 1.15,
      ...(el.paraSpaceBeforePt ? { paraSpaceBefore: el.paraSpaceBeforePt } : {}),
      wrap: true,
    });
    return;
  }

  if (el.kind === "table") {
    const hi = el.highlightColIdx;
    const hiAccent = el.accentColor ?? el.headerBg;
    // Highlighted header gets accent fill (darkened only if needed so white/ink stays >= 4.5:1)
    let hiHeaderFill = hiAccent;
    let hiHeaderText =
      contrastRatio("#FFFFFF", hiHeaderFill) >= contrastRatio("#111214", hiHeaderFill)
        ? "#FFFFFF"
        : "#111214";
    if (contrastRatio(hiHeaderText, hiHeaderFill) < 4.5) {
      hiHeaderFill = mixHexColors(hiHeaderFill, "#000000", 0.22);
      hiHeaderText =
        contrastRatio("#FFFFFF", hiHeaderFill) >= contrastRatio("#111214", hiHeaderFill)
          ? "#FFFFFF"
          : "#111214";
    }

    const tableRows: unknown[][] = [
      el.headers.map((h, cIdx) => {
        const isHi = hi !== undefined && cIdx === hi;
        return {
          text: h,
          options: {
            bold: true,
            fill: { color: isHi ? stripHash(hiHeaderFill) : stripHash(el.headerBg) },
            color: isHi ? stripHash(hiHeaderText) : stripHash(el.headerColor),
            fontFace: el.fontFace,
            fontSize: isHi ? Math.max(14, el.fontSizePt) : el.fontSizePt,
            align: "left",
            valign: "middle",
            ...(isHi
              ? {
                  border: [
                    { pt: 0.75, color: stripHash(el.borderColor) },
                    { pt: 0.75, color: stripHash(el.borderColor) },
                    { pt: 2, color: stripHash(hiAccent) },
                    { pt: 0.75, color: stripHash(el.borderColor) },
                  ],
                }
              : {}),
          },
        };
      }),
      ...el.rows.map((row, rIdx) =>
        row.map((cell, cIdx) => {
          const isHi = hi !== undefined && cIdx === hi;
          const rowBase = rIdx % 2 === 0 ? el.rowBg : el.altRowBg;
          const hiBodyFill = mixHexColors(rowBase, hiAccent, 0.16);
          const hiBodyText = resolveAccessibleTextColor(el.textColor, hiBodyFill, { minRatio: 4.5 }).color;
          return {
            text: cell,
            options: {
              bold: cIdx === 0 || isHi,
              fill: { color: isHi ? stripHash(hiBodyFill) : stripHash(rowBase) },
              color: isHi ? stripHash(hiBodyText) : stripHash(el.textColor),
              fontFace: el.fontFace,
              fontSize: el.fontSizePt,
              align: "left",
              valign: "middle",
            },
          };
        }),
      ),
    ];

    slide.addTable(tableRows, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      ...(el.rowHeights ? { rowH: el.rowHeights } : {}),
      border: { pt: 0.75, color: stripHash(el.borderColor) },
      margin: 0.08,
    });
    return;
  }

  if (el.kind === "chart") {
    const chartType = el.chartType === "line" ? pptx.ChartType.line : pptx.ChartType.bar;
    const chartData = el.series.map((s) => ({
      name: s.name,
      labels: el.labels,
      values: s.values,
    }));

    const darkPanel = isDarkHex(el.bgColor);
    const gridColor = stripHash(el.borderColor ?? (darkPanel ? "#334155" : "#E5E1D8"));
    const resolvedTitleColor = resolveAccessibleTextColor(el.textColor, el.bgColor, { minRatio: 4.5 }).color;
    const resolvedMutedColor = resolveAccessibleTextColor(el.mutedColor ?? el.textColor, el.bgColor, {
      minRatio: 4.5,
    }).color;
    const labelColor = stripHash(resolvedMutedColor);
    const fontFace = el.fontFace ?? "Inter";
    slide.addChart(chartType, chartData, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      showTitle: false,
      title: "",
      titleColor: stripHash(resolvedTitleColor),
      chartColors: el.colors.map(stripHash),
      catAxisLabelColor: labelColor,
      valAxisLabelColor: labelColor,
      catAxisLabelFontFace: fontFace,
      valAxisLabelFontFace: fontFace,
      legendColor: labelColor,
      legendFontFace: fontFace,
      showLegend: el.series.length > 1,
      legendPos: "b",
      valGridLine: { color: gridColor, style: "dash" },
      ...(el.editorialChart
        ? {
            catAxisLabelFontSize: 9,
            valAxisLabelFontSize: 9,
            legendFontSize: 9,
            barGapWidthPct: 60,
            catGridLine: { style: "none" },
            showCatAxisTitle: false,
            showValAxisTitle: false,
            ...(el.series.length === 1 && el.labels.length <= 8
              ? {
                  showValue: true,
                  dataLabelPosition: "outEnd",
                  dataLabelFontSize: 9,
                  dataLabelFontFace: fontFace,
                  dataLabelColor: stripHash(resolvedTitleColor),
                }
              : {}),
          }
        : {}),
    });
  }
}

interface ChartProvenanceEntry {
  dataLink?: string;
  sourceSheet?: string;
  sourceRange?: string;
  editorialChart?: boolean;
  spotlightSeries?: string | number;
  accentColor?: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
  mutedColor: string;
  fontFace: string;
  seriesCount: number;
  labelCount: number;
}

function polishEditorialPptxChartXml(chartXml: string, meta: ChartProvenanceEntry): string {
  let out = chartXml;
  const bgHex = stripHash(meta.bgColor);
  const borderHex = stripHash(meta.borderColor);
  const textHex = stripHash(
    resolveAccessibleTextColor(meta.textColor, meta.bgColor, { minRatio: 4.5 }).color,
  );
  const mutedHex = stripHash(
    resolveAccessibleTextColor(meta.mutedColor, meta.bgColor, { minRatio: 4.5 }).color,
  );
  const fontEsc = escapeXmlAttr(meta.fontFace || "Inter");

  out = out.replace(/<c:gapWidth val="\d+"\/>/, '<c:gapWidth val="60"/>');

  // Unify chart typography with the deck font family (never leave hardcoded Arial/Calibri)
  out = out.replace(/<a:latin typeface="[^"]*"\/>/g, `<a:latin typeface="${fontEsc}"/>`);

  if (!out.includes("<c:majorGridlines")) {
    out = out.replace(
      /(<c:valAx>[\s\S]*?<c:axPos[^>]*\/>)/,
      `$1<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`,
    );
  } else {
    out = out.replace(
      /<c:majorGridlines>[\s\S]*?<\/c:majorGridlines>/g,
      `<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`,
    );
  }

  const axisTxPr =
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="${mutedHex}"/></a:solidFill><a:latin typeface="${fontEsc}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  out = out.replace(/<c:catAx>([\s\S]*?)<\/c:catAx>/, (m, inner) => {
    const sized = inner.includes("<c:txPr>")
      ? m
          .replace(/sz="\d+"/g, 'sz="900"')
          .replace(/<c:txPr>[\s\S]*?<\/c:txPr>/, axisTxPr)
      : `<c:catAx>${inner.replace("<c:crossAx", `${axisTxPr}<c:crossAx`)}</c:catAx>`;
    return sized;
  });
  out = out.replace(/<c:valAx>([\s\S]*?)<\/c:valAx>/, (m, inner) => {
    const sized = inner.includes("<c:txPr>")
      ? m
          .replace(/sz="\d+"/g, 'sz="900"')
          .replace(/<c:txPr>[\s\S]*?<\/c:txPr>/, axisTxPr)
      : `<c:valAx>${inner.replace("<c:crossAx", `${axisTxPr}<c:crossAx`)}</c:valAx>`;
    return sized;
  });

  // Ensure legend uses theme muted color + deck font
  out = out.replace(/<c:legend>([\s\S]*?)<\/c:legend>/, (m, inner) => {
    if (inner.includes("<c:txPr>")) {
      return m.replace(
        /<c:txPr>[\s\S]*?<\/c:txPr>/,
        axisTxPr.replace('sz="900"', 'sz="900"'),
      );
    }
    return m.replace("</c:legend>", `${axisTxPr}</c:legend>`);
  });

  // Spotlight series storytelling: mute non-focus series & highlight focus series with data labels
  const serMatches = [...out.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)];
  let targetSerIdx = serMatches.length - 1;
  if (meta.spotlightSeries !== undefined && serMatches.length > 0) {
    if (typeof meta.spotlightSeries === "number") {
      targetSerIdx = Math.max(0, Math.min(serMatches.length - 1, meta.spotlightSeries));
    } else {
      const needle = meta.spotlightSeries.trim().toLowerCase();
      const matched = serMatches.findIndex((m) => m[0].toLowerCase().includes(needle));
      if (matched >= 0) targetSerIdx = matched;
    }
    const muteHex = isDarkHex(meta.bgColor) ? "475569" : "CBD5E1";
    const accentHex = stripHash(meta.accentColor ?? "#E84D37");
    const detectedPlot =
      /<c:(lineChart|areaChart|scatterChart|pieChart|barChart)\b/.exec(out)?.[1] ?? "barChart";
    const spotDLbls = buildChartDataLabelsXml({
      numberFormat: "General",
      fontFamily: meta.fontFace || "Inter",
      textHex,
      pos: resolveDefaultDLblPos(detectedPlot),
      showVal: true,
    });
    const noDLbls =
      '<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>';
    let rebuilt = "";
    let cursor = 0;
    serMatches.forEach((m, si) => {
      const start = m.index ?? 0;
      rebuilt += out.slice(cursor, start);
      let serXml = m[0];
      const clr = si === targetSerIdx ? accentHex : muteHex;
      serXml = serXml.replace(/(<c:spPr>[\s\S]*?<a:srgbClr val=")[^"]*(")/g, `$1${clr}$2`);
      const labelsTag = si === targetSerIdx ? spotDLbls : noDLbls;
      if (/<c:dLbls>[\s\S]*?<\/c:dLbls>/.test(serXml)) {
        serXml = serXml.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/, labelsTag);
      } else {
        serXml = serXml.replace("<c:cat>", `${labelsTag}<c:cat>`);
      }
      rebuilt += serXml;
      cursor = start + m[0].length;
    });
    rebuilt += out.slice(cursor);
    out = rebuilt;
  } else {
    // Enable <c:dLbls showVal="1"/> on the primary/last series when seriesCount <= 3 and plot has room
    const enableLabels = meta.seriesCount <= 3 && meta.labelCount <= 12;
    if (enableLabels) {
      const detectedPlot =
        /<c:(lineChart|areaChart|scatterChart|pieChart|barChart)\b/.exec(out)?.[1] ?? "barChart";
      const primaryDLbls = buildChartDataLabelsXml({
        numberFormat: "General",
        fontFamily: meta.fontFace || "Inter",
        textHex,
        pos: resolveDefaultDLblPos(detectedPlot),
        showVal: true,
      });
      if (serMatches.length > 0) {
        const last = serMatches[serMatches.length - 1];
        let lastSer = last[0];
        if (/<c:dLbls>[\s\S]*?<\/c:dLbls>/.test(lastSer)) {
          lastSer = lastSer.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/, primaryDLbls);
        } else {
          lastSer = lastSer.replace("<c:cat>", `${primaryDLbls}<c:cat>`);
        }
        const lastIdx = last.index ?? 0;
        out = out.slice(0, lastIdx) + lastSer + out.slice(lastIdx + last[0].length);
      }
      // Turn chart-level showVal on only if only 1 series; otherwise avoid clutter across bars
      if (serMatches.length <= 1) {
        out = out.replace(/<c:showVal val="0"\/>/, '<c:showVal val="1"/>');
      }
    }
  }

  const chartCardSpPr =
    `<c:spPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln></c:spPr>`;
  if (/(<\/c:chart>)<c:spPr>[\s\S]*?<\/c:spPr>/.test(out)) {
    out = out.replace(/(<\/c:chart>)<c:spPr>[\s\S]*?<\/c:spPr>/, `$1${chartCardSpPr}`);
  } else {
    out = out.replace("</c:chartSpace>", `${chartCardSpPr}</c:chartSpace>`);
  }

  return out;
}

function sanitizeExcelSheetTabName(raw: string): string {
  const cleaned = raw.replace(/[:\\/?*[\]]/g, "_").trim().slice(0, 31);
  return cleaned.length > 0 ? cleaned : "Sheet1";
}

function formatExcelSheetFormulaPrefix(tabName: string): string {
  return /^[A-Za-z0-9_]+$/.test(tabName) ? `${tabName}!` : `'${tabName.replaceAll("'", "''")}'!`;
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function applyLinkedChartProvenance(
  files: Record<string, Uint8Array>,
  entries: ChartProvenanceEntry[],
): Promise<void> {
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();

  const chartKeys = Object.keys(files)
    .filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k))
    .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));

  for (let i = 0; i < chartKeys.length && i < entries.length; i += 1) {
    const meta = entries[i];
    if (meta?.editorialChart && files[chartKeys[i]]) {
      const cXml = decoder.decode(files[chartKeys[i]]);
      files[chartKeys[i]] = encoder.encode(polishEditorialPptxChartXml(cXml, meta));
    }
  }

  const linked = entries.filter((e) => e.dataLink || e.sourceSheet || e.sourceRange);
  if (linked.length === 0) return;

  for (let i = 0; i < chartKeys.length && i < entries.length; i += 1) {
    const meta = entries[i];
    if (!meta || (!meta.sourceSheet && !meta.dataLink && !meta.sourceRange)) continue;
    const chartKey = chartKeys[i];

    if (meta.sourceSheet) {
      const tabName = sanitizeExcelSheetTabName(meta.sourceSheet);
      if (tabName !== "Sheet1") {
        const prefix = formatExcelSheetFormulaPrefix(tabName);
        const rawChartXml = decoder.decode(files[chartKey]);
        const patchedChartXml = rawChartXml
          .replace(/<c:f>'?Sheet1'?!/g, `<c:f>${escapeXmlAttr(prefix)}`)
          .replace(/<c:f>Sheet1!/g, `<c:f>${escapeXmlAttr(prefix)}`);
        files[chartKey] = encoder.encode(patchedChartXml);

        const chartFile = chartKey.split("/").pop() as string;
        const chartRelsKey = `ppt/charts/_rels/${chartFile}.rels`;
        if (files[chartRelsKey]) {
          const relsText = decoder.decode(files[chartRelsKey]);
          const targetMatch = /Target="([^"]*embeddings\/[^"]+)"/.exec(relsText);
          if (targetMatch?.[1]) {
            const embedKey = targetMatch[1].startsWith("..")
              ? `ppt/${targetMatch[1].replace(/^\.\.\//, "")}`
              : targetMatch[1];
            if (files[embedKey]) {
              const { default: ExcelJS } = await import("exceljs");
              const wb = new ExcelJS.Workbook();
              await wb.xlsx.load(
                Buffer.from(files[embedKey]) as unknown as Parameters<typeof wb.xlsx.load>[0],
              );
              const ws = wb.worksheets[0];
              if (ws) {
                ws.name = tabName;
                const rewritten = await wb.xlsx.writeBuffer();
                files[embedKey] =
                  rewritten instanceof Uint8Array
                    ? rewritten
                    : Buffer.isBuffer(rewritten)
                      ? new Uint8Array(rewritten)
                      : new Uint8Array(rewritten as ArrayBuffer);
              }
            }
          }
        }
      }
    }
  }

  // Stamp custom properties recording forma:sourceLink & forma:sourceRef
  const props: Array<{ name: string; value: string }> = [];
  if (linked.length === 1) {
    if (linked[0].dataLink) props.push({ name: "forma:sourceLink", value: linked[0].dataLink });
    const fullRef =
      linked[0].sourceSheet && linked[0].sourceRange
        ? `${linked[0].sourceSheet}!${linked[0].sourceRange}`
        : (linked[0].sourceSheet ?? linked[0].sourceRange ?? "");
    if (fullRef) props.push({ name: "forma:sourceRef", value: fullRef });
  } else {
    props.push({
      name: "forma:sourceLink",
      value: linked.map((e) => e.dataLink ?? "").filter(Boolean).join(","),
    });
    props.push({
      name: "forma:sourceRef",
      value: linked
        .map((e) => (e.sourceSheet && e.sourceRange ? `${e.sourceSheet}!${e.sourceRange}` : ""))
        .filter(Boolean)
        .join(","),
    });
    linked.forEach((e, idx) => {
      if (e.dataLink) props.push({ name: `forma:chart${idx + 1}:sourceLink`, value: e.dataLink });
      if (e.sourceSheet && e.sourceRange) {
        props.push({ name: `forma:chart${idx + 1}:sourceRef`, value: `${e.sourceSheet}!${e.sourceRange}` });
      }
    });
  }

  if (props.length > 0) {
    const propXml = props
      .map(
        (p, idx) =>
          `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${idx + 2}" name="${escapeXmlAttr(p.name)}"><vt:lpwstr>${escapeXmlAttr(p.value)}</vt:lpwstr></property>`,
      )
      .join("");
    files["docProps/custom.xml"] = encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${propXml}</Properties>`,
    );

    if (files["[Content_Types].xml"]) {
      const ct = decoder.decode(files["[Content_Types].xml"]);
      if (!ct.includes('PartName="/docProps/custom.xml"')) {
        files["[Content_Types].xml"] = encoder.encode(
          ct.replace(
            "</Types>",
            '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>',
          ),
        );
      }
    }

    if (files["_rels/.rels"]) {
      const topRels = decoder.decode(files["_rels/.rels"]);
      if (!topRels.includes("docProps/custom.xml")) {
        let maxId = 0;
        for (const m of topRels.matchAll(/Id="rId(\d+)"/g)) {
          const n = Number.parseInt(m[1], 10);
          if (Number.isFinite(n) && n > maxId) maxId = n;
        }
        files["_rels/.rels"] = encoder.encode(
          topRels.replace(
            "</Relationships>",
            `<Relationship Id="rId${maxId + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>`,
          ),
        );
      }
    }
  }
}

/** Wraps a raw TTF buffer in a valid W3C/Microsoft EOT v2.2 `.fntdata` envelope. */
function wrapTtfAsEot(
  ttfBytes: Uint8Array,
  familyName: string,
  styleName: string,
  weight: number,
): Uint8Array {
  const utf16Z = (s: string): Buffer => {
    const buf = Buffer.alloc((s.length + 1) * 2);
    buf.write(s, 0, "utf16le");
    return buf;
  };
  const lenPrefixedUtf16 = (s: string): Buffer => {
    const strBuf = Buffer.from(s, "utf16le");
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16LE(strBuf.length, 0);
    const pad = Buffer.alloc(2); // UTF-16 null terminator before next field
    return Buffer.concat([lenBuf, strBuf, pad]);
  };

  const famBuf = lenPrefixedUtf16(familyName);
  const styleBuf = lenPrefixedUtf16(styleName);
  const verBuf = lenPrefixedUtf16("Version 4.1");
  const fullBuf = lenPrefixedUtf16(`${familyName} ${styleName}`.trim());
  const rootEmpty = Buffer.from([0x00, 0x00, 0x00, 0x00]); // Padding2 (2) + RootStringSize (2)
  const eudc = Buffer.alloc(16);
  // EUDCCodePage=0 (4), Signature='BSGP' 0x50475342 LE (4), EUDCFlags=0 (4), EUDCFontSize=0 (4)
  eudc.writeUInt32LE(0x50475342, 4);
  void utf16Z;

  const fixedHeader = Buffer.alloc(82);
  const headerSize =
    fixedHeader.length + famBuf.length + styleBuf.length + verBuf.length + fullBuf.length + rootEmpty.length + eudc.length;
  const eotSize = headerSize + ttfBytes.length;

  fixedHeader.writeUInt32LE(eotSize, 0);
  fixedHeader.writeUInt32LE(ttfBytes.length, 4);
  fixedHeader.writeUInt32LE(0x00020002, 8); // Version 2.2
  fixedHeader.writeUInt32LE(0x00000000, 12); // Flags: uncompressed
  // PANOSE (10 bytes at offset 16): clean Sans default
  fixedHeader.set([2, 11, weight >= 600 ? 6 : 5, 3, 2, 2, 4, 2, 2, 4], 16);
  fixedHeader.writeUInt8(0x01, 26); // Charset
  fixedHeader.writeUInt8(0x00, 27); // Italic
  fixedHeader.writeUInt32LE(weight, 28);
  fixedHeader.writeUInt16LE(0x0000, 32); // fsType installable embedding
  fixedHeader.writeUInt16LE(0x504c, 34); // MagicNumber 'LP'
  fixedHeader.writeUInt32LE(0x00000003, 36); // UnicodeRange1
  fixedHeader.writeUInt32LE(0x00000001, 52); // CodePageRange1

  return new Uint8Array(
    Buffer.concat([
      fixedHeader,
      famBuf,
      styleBuf,
      verBuf,
      fullBuf,
      rootEmpty,
      eudc,
      Buffer.from(ttfBytes),
    ]),
  );
}

/**
 * Embeds bundled fonts into `ppt/fonts/*.fntdata` + `<p:embeddedFontLst>` and updates
 * `ppt/theme/theme1.xml` `majorFont`/`minorFont` so PowerPoint never renders Calibri or Arial.
 */
function embedDeckFontsInPptx(
  files: Record<string, Uint8Array>,
  fontConfig:
    | string
    | { fontFamily: string; fontFamilyDisplay?: string; fontFamilyMono?: string },
  fontsDirOverride?: string,
): void {
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();
  const fontsDir = fontsDirOverride ?? resolveFontsDir();

  const bodyFamily = typeof fontConfig === "string" ? fontConfig : fontConfig.fontFamily;
  const displayFamily =
    typeof fontConfig === "string" ? fontConfig : (fontConfig.fontFamilyDisplay ?? fontConfig.fontFamily);
  const monoFamily =
    typeof fontConfig === "string" ? undefined : fontConfig.fontFamilyMono;

  // Always update theme1.xml major/minor latin typefaces (and replace legacy Calibri/Arial script fallbacks)
  if (files["ppt/theme/theme1.xml"]) {
    const themeXml = decoder.decode(files["ppt/theme/theme1.xml"]);
    const escMajor = escapeXmlAttr(displayFamily);
    const escMinor = escapeXmlAttr(bodyFamily);
    const updatedTheme = themeXml
      .replace(/<a:majorFont>[\s\S]*?<\/a:majorFont>/, (block) =>
        block
          .replace(/(<a:latin\b[^>]*\btypeface=")[^"]*(")/, `$1${escMajor}$2`)
          .replace(/\btypeface="(?:Calibri|Arial)"/g, `typeface="${escMajor}"`),
      )
      .replace(/<a:minorFont>[\s\S]*?<\/a:minorFont>/, (block) =>
        block
          .replace(/(<a:latin\b[^>]*\btypeface=")[^"]*(")/, `$1${escMinor}$2`)
          .replace(/\btypeface="(?:Calibri|Arial)"/g, `typeface="${escMinor}"`),
      );
    files["ppt/theme/theme1.xml"] = encoder.encode(updatedTheme);
  }

  const familyFileMap: Record<string, { regular: string; bold?: string; pitchFamily?: number }> = {
    Inter: { regular: "Inter-Regular.ttf", bold: "Inter-Bold.ttf", pitchFamily: 34 },
    "Inter Tight": { regular: "InterTight-Regular.ttf", bold: "InterTight-Bold.ttf", pitchFamily: 34 },
    "IBM Plex Mono": { regular: "IBMPlexMono-Regular.ttf", bold: "IBMPlexMono-Bold.ttf", pitchFamily: 49 },
    "IBM Plex Serif": { regular: "IBMPlexSerif-Regular.ttf", bold: "IBMPlexSerif-Bold.ttf", pitchFamily: 18 },
    "IBM Plex Sans": { regular: "IBMPlexSans-Regular.ttf", bold: "IBMPlexSans-Bold.ttf", pitchFamily: 34 },
    Carlito: { regular: "Carlito-Regular.ttf", bold: "Carlito-Bold.ttf", pitchFamily: 34 },
    Arimo: { regular: "Arimo-Regular.ttf", bold: "Arimo-Bold.ttf", pitchFamily: 34 },
  };

  const requestedFamilies: string[] = [];
  for (const fam of [bodyFamily, displayFamily, monoFamily]) {
    if (fam && !requestedFamilies.includes(fam)) requestedFamilies.push(fam);
  }

  const embeddedFamilies: string[] = [];
  let nextFontIdx = 1;
  while (files[`ppt/fonts/font${nextFontIdx}.fntdata`]) nextFontIdx += 1;

  const relsKey = "ppt/_rels/presentation.xml.rels";
  let relsXml = files[relsKey] ? decoder.decode(files[relsKey]) : "";
  let maxId = 0;
  for (const m of relsXml.matchAll(/Id="rId(\d+)"/g)) {
    const n = Number.parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxId) maxId = n;
  }

  let presXml = files["ppt/presentation.xml"] ? decoder.decode(files["ppt/presentation.xml"]) : "";

  for (const fontFamily of requestedFamilies) {
    const candidates = familyFileMap[fontFamily];
    if (!candidates) continue;

    const regPath = path.join(fontsDir, candidates.regular);
    if (!fs.existsSync(regPath)) continue;

    const boldPath = candidates.bold ? path.join(fontsDir, candidates.bold) : undefined;
    const hasBold = Boolean(boldPath && fs.existsSync(boldPath));

    const regEot = wrapTtfAsEot(fs.readFileSync(regPath), fontFamily, "Regular", 400);
    const boldEot =
      hasBold && boldPath ? wrapTtfAsEot(fs.readFileSync(boldPath), fontFamily, "Bold", 700) : undefined;

    while (files[`ppt/fonts/font${nextFontIdx}.fntdata`]) nextFontIdx += 1;
    const regFontFile = `fonts/font${nextFontIdx}.fntdata`;
    files[`ppt/${regFontFile}`] = regEot;
    nextFontIdx += 1;

    let boldFontFile: string | undefined;
    if (boldEot) {
      while (files[`ppt/fonts/font${nextFontIdx}.fntdata`]) nextFontIdx += 1;
      boldFontFile = `fonts/font${nextFontIdx}.fntdata`;
      files[`ppt/${boldFontFile}`] = boldEot;
      nextFontIdx += 1;
    }

    maxId += 1;
    const regRid = `rId${maxId}`;
    let boldRid: string | undefined;
    let extraRels = `<Relationship Id="${regRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="${regFontFile}"/>`;
    if (boldFontFile) {
      maxId += 1;
      boldRid = `rId${maxId}`;
      extraRels += `<Relationship Id="${boldRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="${boldFontFile}"/>`;
    }
    if (relsXml) {
      relsXml = relsXml.replace("</Relationships>", `${extraRels}</Relationships>`);
    }

    if (presXml && !presXml.includes(`typeface="${escapeXmlAttr(fontFamily)}"`)) {
      const pitch = candidates.pitchFamily ?? 34;
      const entryXml =
        `<p:embeddedFont><p:font typeface="${escapeXmlAttr(fontFamily)}" charset="-122" pitchFamily="${pitch}"/>` +
        `<p:regular r:id="${regRid}"/>` +
        (boldRid ? `<p:bold r:id="${boldRid}"/>` : "") +
        `</p:embeddedFont>`;
      if (presXml.includes("<p:embeddedFontLst>")) {
        presXml = presXml.replace("</p:embeddedFontLst>", `${entryXml}</p:embeddedFontLst>`);
      } else if (presXml.includes("<p:defaultTextStyle>")) {
        presXml = presXml.replace(
          "<p:defaultTextStyle>",
          `<p:embeddedFontLst>${entryXml}</p:embeddedFontLst><p:defaultTextStyle>`,
        );
      } else {
        presXml = presXml.replace(
          "</p:presentation>",
          `<p:embeddedFontLst>${entryXml}</p:embeddedFontLst></p:presentation>`,
        );
      }
    }

    embeddedFamilies.push(fontFamily);
  }

  if (embeddedFamilies.length === 0) return;

  if (files["[Content_Types].xml"]) {
    const ct = decoder.decode(files["[Content_Types].xml"]);
    if (!ct.includes('Extension="fntdata"')) {
      files["[Content_Types].xml"] = encoder.encode(
        ct.replace(
          "</Types>",
          '<Default Extension="fntdata" ContentType="application/x-fontdata"/></Types>',
        ),
      );
    }
  }
  if (files[relsKey]) files[relsKey] = encoder.encode(relsXml);
  if (files["ppt/presentation.xml"]) files["ppt/presentation.xml"] = encoder.encode(presXml);

  // Keep docProps/app.xml consistent with the embedded deck fonts instead of PptxGenJS default Arial/Calibri
  if (files["docProps/app.xml"]) {
    const appXml = decoder.decode(files["docProps/app.xml"]);
    const fontEntriesXml = embeddedFamilies
      .map((f) => `<vt:lpstr>${escapeXmlAttr(f)}</vt:lpstr>`)
      .join("");
    const nextApp = appXml
      .replace(
        /(<vt:lpstr>Fonts Used<\/vt:lpstr><\/vt:variant>\s*<vt:variant><vt:i4>)\d+(<\/vt:i4>)/,
        `$1${embeddedFamilies.length}$2`,
      )
      .replace(
        /(<TitlesOfParts>\s*<vt:vector size=")(\d+)(" baseType="lpstr">\s*)(?:<vt:lpstr>Arial<\/vt:lpstr>\s*<vt:lpstr>Calibri<\/vt:lpstr>)/,
        (_, prefix, sizeStr, mid) => {
          const nextSize = Math.max(
            embeddedFamilies.length,
            Number.parseInt(sizeStr, 10) - 2 + embeddedFamilies.length,
          );
          return `${prefix}${nextSize}${mid}${fontEntriesXml}`;
        },
      );
    if (nextApp !== appXml) {
      files["docProps/app.xml"] = encoder.encode(nextApp);
    }
  }
}

/**
 * Re-numbers `ppt/charts/chart*.xml` sequentially from `chart1.xml` so chart part names stay
 * deterministic across repeated exports in a warm process (`PptxGenJS` uses a global chart counter).
 */
function normalizeChartPartNames(files: Record<string, Uint8Array>): string[] {
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();
  const chartKeys = Object.keys(files)
    .filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k))
    .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));

  if (chartKeys.length === 0) return [];

  const renameMap = new Map<string, string>();
  chartKeys.forEach((oldKey, idx) => {
    const newKey = `ppt/charts/chart${idx + 1}.xml`;
    if (oldKey !== newKey) renameMap.set(oldKey, newKey);
  });

  if (renameMap.size === 0) return chartKeys;

  // Stage contents out of source slots cleanly before writing renamed slots
  const stagedCharts = new Map<string, Uint8Array>();
  const stagedRels = new Map<string, Uint8Array>();
  for (const [oldKey, newKey] of renameMap.entries()) {
    stagedCharts.set(newKey, files[oldKey]);
    delete files[oldKey];
    const oldFile = oldKey.split("/").pop() as string;
    const newFile = newKey.split("/").pop() as string;
    const oldRelsKey = `ppt/charts/_rels/${oldFile}.rels`;
    const newRelsKey = `ppt/charts/_rels/${newFile}.rels`;
    if (files[oldRelsKey]) {
      stagedRels.set(newRelsKey, files[oldRelsKey]);
      delete files[oldRelsKey];
    }
  }
  for (const [k, v] of stagedCharts.entries()) files[k] = v;
  for (const [k, v] of stagedRels.entries()) files[k] = v;

  for (const key of Object.keys(files)) {
    if (key.startsWith("ppt/slides/_rels/") && key.endsWith(".rels")) {
      let rels = decoder.decode(files[key]);
      for (const [oldKey, newKey] of renameMap.entries()) {
        const oldName = oldKey.split("/").pop() as string;
        const newName = newKey.split("/").pop() as string;
        rels = rels
          .replaceAll(`charts/${oldName}"`, `charts/${newName}"`)
          .replaceAll(`/ppt/charts/${oldName}"`, `/ppt/charts/${newName}"`);
      }
      files[key] = encoder.encode(rels);
    }
  }

  if (files["[Content_Types].xml"]) {
    let ct = decoder.decode(files["[Content_Types].xml"]);
    for (const [oldKey, newKey] of renameMap.entries()) {
      ct = ct.replaceAll(`PartName="/${oldKey}"`, `PartName="/${newKey}"`);
    }
    files["[Content_Types].xml"] = encoder.encode(ct);
  }

  return chartKeys.map((_, idx) => `ppt/charts/chart${idx + 1}.xml`);
}

function createPptxInstance(title: string): PptxInstance {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "FORMA_16_9", width: SLIDE_WIDTH_IN, height: SLIDE_HEIGHT_IN });
  pptx.layout = "FORMA_16_9";
  pptx.title = title;
  return pptx;
}

function normalizeMediaPrefixedParts(files: Record<string, Uint8Array>): void {
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();
  const mediaRename = new Map<string, string>();
  for (const key of Object.keys(files)) {
    if (!key.startsWith("ppt/media/")) continue;
    const base = key.slice("ppt/media/".length);
    if (!base || base.startsWith("forma_")) continue;
    mediaRename.set(base, `forma_${base}`);
  }
  if (mediaRename.size === 0) return;

  for (const [oldBase, newBase] of mediaRename.entries()) {
    files[`ppt/media/${newBase}`] = files[`ppt/media/${oldBase}`];
    delete files[`ppt/media/${oldBase}`];
  }
  for (const key of Object.keys(files)) {
    if (key.startsWith("ppt/slides/_rels/") && key.endsWith(".rels")) {
      let rels = decoder.decode(files[key]);
      for (const [oldBase, newBase] of mediaRename.entries()) {
        rels = rels.replaceAll(`media/${oldBase}"`, `media/${newBase}"`);
      }
      files[key] = encoder.encode(rels);
    }
  }
}

function postProcessSlideXml(
  rawXml: string,
  slide: NativeSlide,
  compiled: CompiledSlide,
  deck: DeckDocument,
): { xml: string; matchedSteps: number; matchedShapes: number } {
  const morphNameMap = resolveMorphNameMap(slide, compiled.elements, deck);
  const motionDefaults = resolveSlideMotionDefaults(slide, deck);
  const effectiveMotion =
    hasAdjacentMorphPair(slide, deck) &&
    (!slide.motion || slide.motion.transition === "none" || slide.motion.transition === "fade")
      ? { transition: "morph" as const, steps: slide.motion?.steps ?? [] }
      : slide.motion;
  const updated = applySlideMotion(rawXml, slide.id, effectiveMotion, {
    compiledElements: compiled.elements,
    morphNameMap,
    decel: motionDefaults.decel,
    chartBuild: motionDefaults.chartBuild,
  });

  // Ensure bulleted lists carry explicit `<a:spcBef>` paragraph spacing when PptxGenJS omits it
  let xmlOut = updated.xml;
  const spacedTextEls = compiled.elements.filter(
    (e): e is Extract<CompiledElement, { kind: "text" }> =>
      e.kind === "text" && typeof e.paraSpaceBeforePt === "number" && e.paraSpaceBeforePt > 0,
  );
  for (const el of spacedTextEls) {
    const spcVal = Math.round((el.paraSpaceBeforePt ?? 7) * 100);
    const spPattern = new RegExp(
      `(<p:sp>[\\s\\S]*?name="${el.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[\\s\\S]*?<\\/p:sp>)`,
    );
    xmlOut = xmlOut.replace(spPattern, (spXml) => {
      if (spXml.includes("<a:spcBef>")) return spXml;
      let pIdx = 0;
      return spXml.replace(
        /(<a:pPr\b[^>]*>(?:\s*<a:lnSpc>[\s\S]*?<\/a:lnSpc>)?)/g,
        (m) => {
          pIdx += 1;
          if (pIdx === 1 && !m.includes("buChar")) return m;
          return `${m}<a:spcBef><a:spcPts val="${spcVal}"/></a:spcBef>`;
        },
      );
    });
  }

  // Inject subtle DrawingML <a:gradFill> and <a:effectLst><a:outerShdw/></a:effectLst> where requested
  const depthRects = compiled.elements.filter(
    (e): e is Extract<CompiledElement, { kind: "rect" }> =>
      e.kind === "rect" && (Boolean(e.gradient) || Boolean(e.shadow)),
  );
  for (const el of depthRects) {
    const escName = el.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const spPattern = new RegExp(`(<p:sp>[\\s\\S]*?name="${escName}"[\\s\\S]*?<\\/p:sp>)`);
    xmlOut = xmlOut.replace(spPattern, (spXml) => {
      let updatedSp = spXml;
      if (el.gradient) {
        const ang = Math.round(((el.gradient.angleDeg ?? 135) % 360) * 60000);
        const gradXml =
          `<a:gradFill flip="none" rotWithShape="1"><a:gsLst>` +
          `<a:gs pos="0"><a:srgbClr val="${stripHash(el.gradient.start)}"/></a:gs>` +
          `<a:gs pos="100000"><a:srgbClr val="${stripHash(el.gradient.end)}"/></a:gs>` +
          `</a:gsLst><a:lin ang="${ang}" scaled="1"/></a:gradFill>`;
        updatedSp = updatedSp.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, gradXml);
      }
      if (el.shadow && !updatedSp.includes("<a:effectLst>")) {
        const alpha = el.shadow === "card" ? "18000" : "9000";
        const blur = el.shadow === "card" ? "101600" : "63500";
        const dist = el.shadow === "card" ? "38100" : "25400";
        const shdwXml =
          `<a:effectLst><a:outerShdw blurRad="${blur}" dist="${dist}" dir="5400000" algn="ctr" rotWithShape="0">` +
          `<a:srgbClr val="000000"><a:alpha val="${alpha}"/></a:srgbClr></a:outerShdw></a:effectLst>`;
        updatedSp = updatedSp.replace("</p:spPr>", `${shdwXml}</p:spPr>`);
      }
      return updatedSp;
    });
  }

  const validation = validateSlideXml(xmlOut);
  if (!validation.ok) {
    throw new Error(
      `OOXML validation failed for slide ${slide.id}: ${validation.errors.join("; ")}`,
    );
  }
  return { xml: xmlOut, matchedSteps: updated.matchedSteps, matchedShapes: updated.matchedShapes };
}

export class PureTsPptxAdapter implements DeckEngineAdapter {
  readonly name = "pure-ts-pptx";

  async exportPptx(deck: DeckDocument, options?: ExportOptions): Promise<ExportResult> {
    // Export must never roll back on a brand accent that is merely too light:
    // the unified WCAG guard steps it and reports the adjustment.
    const lint = lintDeck(deck, { fontsDir: options?.fontsDir, autoHealContrast: true });
    if (!lint.ok) {
      const summary = lint.errors.map((e) => `${e.slideId}.${e.slot}: ${e.reason}`).join(" | ");
      throw new Error(`Deck failed linter checks: ${summary}`);
    }

    const hasPassthrough = deck.slides.some((s) => s.mode === "passthrough");
    const cacheDir = deck.meta.sourcePptxCache
      ? path.resolve(options?.projectDir ?? process.cwd(), deck.meta.sourcePptxCache)
      : undefined;

    if (hasPassthrough && cacheDir && fs.existsSync(cacheDir)) {
      const nativeSlidePptxMap = new Map<string, Uint8Array>();
      let validatedSlides = 0;
      let motionMatchedSteps = 0;
      let motionMatchedShapes = 0;

      const allChartParts: string[] = [];
      for (const slide of deck.slides) {
        if (slide.mode !== "native") continue;
        const compiled = lint.compiledSlides.get(slide.id) as CompiledSlide;
        const pptx = createPptxInstance(deck.meta.title);
        const s = pptx.addSlide();
        s.background = { color: stripHash(compiled.background) };
        for (const el of compiled.elements) {
          renderCompiledElement(pptx, s, el);
        }
        if (compiled.notesText) {
          s.addNotes(compiled.notesText);
        }

        const rawBuf = await pptx.write({ outputType: "uint8array" });
        const files = unzipSync(rawBuf);
        const slideKey = "ppt/slides/slide1.xml";
        const xml = new TextDecoder("utf-8").decode(files[slideKey]);
        const patched = postProcessSlideXml(xml, slide, compiled, deck);
        files[slideKey] = new TextEncoder().encode(patched.xml);
        motionMatchedSteps += patched.matchedSteps;
        motionMatchedShapes += patched.matchedShapes;
        for (const k of Object.keys(files)) {
          if (k.startsWith("ppt/charts/") && k.endsWith(".xml")) {
            const cXml = new TextDecoder("utf-8").decode(files[k]);
            files[k] = new TextEncoder().encode(encodeNonAsciiXml(cXml));
          }
        }
        const slideCharts = compiled.elements
          .filter((el): el is Extract<CompiledElement, { kind: "chart" }> => el.kind === "chart")
          .map((el) => ({
            dataLink: el.dataLink,
            sourceSheet: el.sourceSheet,
            sourceRange: el.sourceRange,
            editorialChart: el.editorialChart,
            spotlightSeries: el.spotlightSeries,
            accentColor: deck.theme.colors.accent,
            bgColor: el.bgColor,
            borderColor: el.borderColor ?? "#E5E1D8",
            textColor: el.textColor,
            mutedColor: el.mutedColor ?? el.textColor,
            fontFace: el.fontFace ?? deck.theme.fontFamily,
            seriesCount: el.series.length,
            labelCount: el.labels.length,
          }));
        await applyLinkedChartProvenance(files, slideCharts);
        embedDeckFontsInPptx(files, deck.theme, options?.fontsDir);
        normalizeMediaPrefixedParts(files);
        allChartParts.push(...normalizeChartPartNames(files));
        nativeSlidePptxMap.set(slide.id, zipSync(files, { level: 6 }));
        validatedSlides++;
      }

      const buffer = spliceDeck(cacheDir, nativeSlidePptxMap, deck);
      return {
        buffer,
        lint,
        validatedSlides,
        motionMatchedSteps,
        motionMatchedShapes,
        chartPartNames: allChartParts,
      };
    }

    // Pure-native export
    const pptx = createPptxInstance(deck.meta.title);
    const nativeSlides = deck.slides.filter((s): s is NativeSlide => s.mode === "native");

    for (const slide of nativeSlides) {
      const compiled = lint.compiledSlides.get(slide.id) as CompiledSlide;
      const s = pptx.addSlide();
      s.background = { color: stripHash(compiled.background) };
      for (const el of compiled.elements) {
        renderCompiledElement(pptx, s, el);
      }
      if (compiled.notesText) {
        s.addNotes(compiled.notesText);
      }
    }

    const rawBuf = await pptx.write({ outputType: "uint8array" });
    const files = unzipSync(rawBuf);
    let validatedSlides = 0;
    let motionMatchedSteps = 0;
    let motionMatchedShapes = 0;

    nativeSlides.forEach((slide, idx) => {
      const slideKey = `ppt/slides/slide${idx + 1}.xml`;
      if (files[slideKey]) {
        const compiled = lint.compiledSlides.get(slide.id) as CompiledSlide;
        const xml = new TextDecoder("utf-8").decode(files[slideKey]);
        const patched = postProcessSlideXml(xml, slide, compiled, deck);
        files[slideKey] = new TextEncoder().encode(patched.xml);
        motionMatchedSteps += patched.matchedSteps;
        motionMatchedShapes += patched.matchedShapes;
        validatedSlides++;
      }
    });

    for (const k of Object.keys(files)) {
      if (k.startsWith("ppt/charts/") && k.endsWith(".xml")) {
        const cXml = new TextDecoder("utf-8").decode(files[k]);
        files[k] = new TextEncoder().encode(encodeNonAsciiXml(cXml));
      }
    }

    const nativeChartEntries: ChartProvenanceEntry[] = nativeSlides.flatMap((slide) => {
      const compiled = lint.compiledSlides.get(slide.id) as CompiledSlide;
      return compiled.elements
        .filter((el): el is Extract<CompiledElement, { kind: "chart" }> => el.kind === "chart")
        .map((el) => ({
          dataLink: el.dataLink,
          sourceSheet: el.sourceSheet,
          sourceRange: el.sourceRange,
          editorialChart: el.editorialChart,
          spotlightSeries: el.spotlightSeries,
          accentColor: deck.theme.colors.accent,
          bgColor: el.bgColor,
          borderColor: el.borderColor ?? "#E5E1D8",
          textColor: el.textColor,
          mutedColor: el.mutedColor ?? el.textColor,
          fontFace: el.fontFace ?? deck.theme.fontFamily,
          seriesCount: el.series.length,
          labelCount: el.labels.length,
        }));
    });
    await applyLinkedChartProvenance(files, nativeChartEntries);
    embedDeckFontsInPptx(files, deck.theme, options?.fontsDir);
    normalizeMediaPrefixedParts(files);
    const chartPartNames = normalizeChartPartNames(files);

    const buffer = zipSync(files, { level: 6 });
    return { buffer, lint, validatedSlides, motionMatchedSteps, motionMatchedShapes, chartPartNames };
  }
}

const execFileAsync = promisify(execFile);

/**
 * Binds pre-built `engine/slides/forma-slides-cli.exe` (when present) for
 * info/render/convert while delegating OOXML-safe `.pptx` generation to
 * `PureTsPptxAdapter`.
 */
export class FormaCliAdapter implements DeckEngineAdapter {
  readonly name = "forma-cli";
  private readonly fallback = new PureTsPptxAdapter();
  private readonly binaryPath: string;

  constructor(binaryPath?: string) {
    this.binaryPath =
      binaryPath ?? resolveCliEngineBinary() ?? "engine/slides/forma-slides-cli.exe";
  }

  isAvailable(): boolean {
    return fs.existsSync(this.binaryPath);
  }

  async exportPptx(deck: DeckDocument, options?: ExportOptions): Promise<ExportResult> {
    return this.fallback.exportPptx(deck, options);
  }

  async info(pptxPath: string): Promise<unknown> {
    if (!this.isAvailable()) {
      throw new Error(`forma-cli binary not found at ${this.binaryPath}`);
    }
    const { stdout } = await execFileAsync(this.binaryPath, ["info", path.resolve(pptxPath)]);
    return JSON.parse(stdout);
  }

  async renderAllSlides(pptxPath: string, outDir: string, scale = 2): Promise<string[]> {
    if (!this.isAvailable()) {
      throw new Error(`forma-cli binary not found at ${this.binaryPath}`);
    }
    fs.mkdirSync(outDir, { recursive: true });
    await execFileAsync(this.binaryPath, [
      "render",
      path.resolve(pptxPath),
      "--all",
      "--scale",
      String(scale),
      path.resolve(outDir),
    ]);
    return fs
      .readdirSync(outDir)
      .filter((f) => f.endsWith(".png"))
      .sort()
      .map((f) => path.join(outDir, f));
  }
}
