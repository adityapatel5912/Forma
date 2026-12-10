import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import PptxGenJSRaw from "pptxgenjs";
import { unzipSync, zipSync } from "fflate";
import { resolveCliEngineBinary, resolveDesktopEngineBinary } from "../shared/engine.js";
import {
  SLIDE_HEIGHT_IN,
  SLIDE_WIDTH_IN,
  type CompiledElement,
  type CompiledSlide,
} from "./archetypes.js";
import { lintDeck, type LintResult } from "./linter.js";
import { resolveMorphNameMap, resolveSlideMotionDefaults } from "./motion/index.js";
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
  ShapeType: { rect: string; roundRect: string };
  ChartType: { bar: string; line: string };
  write(opts: { outputType: "uint8array" }): Promise<Uint8Array>;
}
interface PptxSlide {
  background: { color: string };
  addText(text: unknown, opts: Record<string, unknown>): void;
  addShape(shapeName: string, opts: Record<string, unknown>): void;
  addTable(rows: unknown[][], opts: Record<string, unknown>): void;
  addChart(chartType: string, data: unknown[], opts: Record<string, unknown>): void;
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

  if (el.kind === "text") {
    const textRuns = el.runs.map((r, idx) => ({
      text: r.text,
      options: {
        bullet: r.bullet ?? false,
        breakLine: r.breakLine ?? (el.runs.length > 1 && idx < el.runs.length - 1),
        bold: r.bold ?? el.bold ?? false,
        italic: el.italic ?? false,
        color: stripHash(r.color ?? el.color),
      },
    }));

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
      margin: [4, 7, 4, 7],
      lineSpacingMultiple: el.lineSpacingMultiple ?? 1.15,
      wrap: true,
    });
    return;
  }

  if (el.kind === "table") {
    const tableRows: unknown[][] = [
      el.headers.map((h) => ({
        text: h,
        options: {
          bold: true,
          fill: { color: stripHash(el.headerBg) },
          color: stripHash(el.headerColor),
          fontFace: el.fontFace,
          fontSize: el.fontSizePt,
          align: "left",
          valign: "middle",
        },
      })),
      ...el.rows.map((row, rIdx) =>
        row.map((cell, cIdx) => ({
          text: cell,
          options: {
            bold: cIdx === 0,
            fill: { color: stripHash(rIdx % 2 === 0 ? el.rowBg : el.altRowBg) },
            color: stripHash(el.textColor),
            fontFace: el.fontFace,
            fontSize: el.fontSizePt,
            align: "left",
            valign: "middle",
          },
        })),
      ),
    ];

    slide.addTable(tableRows, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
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

    slide.addChart(chartType, chartData, {
      objectName: el.name,
      x: el.x,
      y: el.y,
      w: el.w,
      h: el.h,
      showTitle: false,
      title: "",
      titleColor: stripHash(el.textColor),
      chartColors: el.colors.map(stripHash),
      catAxisLabelColor: stripHash(el.textColor),
      valAxisLabelColor: stripHash(el.textColor),
      legendColor: stripHash(el.textColor),
      showLegend: el.series.length > 1,
      legendPos: "b",
      valGridLine: { color: el.bgColor.toUpperCase() === "#1E293B" ? "334155" : "E2E8F0", style: "dash" },
    });
  }
}

interface ChartProvenanceEntry {
  dataLink?: string;
  sourceSheet?: string;
  sourceRange?: string;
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
  const linked = entries.filter((e) => e.dataLink || e.sourceSheet || e.sourceRange);
  if (linked.length === 0) return;

  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();

  const chartKeys = Object.keys(files)
    .filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k))
    .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));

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

function createPptxInstance(title: string): PptxInstance {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "FORMA_16_9", width: SLIDE_WIDTH_IN, height: SLIDE_HEIGHT_IN });
  pptx.layout = "FORMA_16_9";
  pptx.title = title;
  return pptx;
}

function postProcessSlideXml(
  rawXml: string,
  slide: NativeSlide,
  compiled: CompiledSlide,
  deck: DeckDocument,
): { xml: string; matchedSteps: number; matchedShapes: number } {
  const morphNameMap = resolveMorphNameMap(slide, compiled.elements, deck);
  const motionDefaults = resolveSlideMotionDefaults(slide, deck);
  const updated = applySlideMotion(rawXml, slide.id, slide.motion, {
    compiledElements: compiled.elements,
    morphNameMap,
    decel: motionDefaults.decel,
    chartBuild: motionDefaults.chartBuild,
  });
  const validation = validateSlideXml(updated.xml);
  if (!validation.ok) {
    throw new Error(
      `OOXML validation failed for slide ${slide.id}: ${validation.errors.join("; ")}`,
    );
  }
  return updated;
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

      for (const slide of deck.slides) {
        if (slide.mode !== "native") continue;
        const compiled = lint.compiledSlides.get(slide.id) as CompiledSlide;
        const pptx = createPptxInstance(deck.meta.title);
        const s = pptx.addSlide();
        s.background = { color: stripHash(compiled.background) };
        for (const el of compiled.elements) {
          renderCompiledElement(pptx, s, el);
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
          }));
        await applyLinkedChartProvenance(files, slideCharts);
        nativeSlidePptxMap.set(slide.id, zipSync(files, { level: 6 }));
        validatedSlides++;
      }

      const buffer = spliceDeck(cacheDir, nativeSlidePptxMap, deck);
      return { buffer, lint, validatedSlides, motionMatchedSteps, motionMatchedShapes };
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
        }));
    });
    await applyLinkedChartProvenance(files, nativeChartEntries);

    const buffer = zipSync(files, { level: 6 });
    return { buffer, lint, validatedSlides, motionMatchedSteps, motionMatchedShapes };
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
