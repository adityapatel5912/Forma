import fs from "node:fs";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { contrastRatio } from "./linter.js";
import {
  ThemeTokensSchema,
  type DeckDocument,
  type PassthroughSlide,
  type ThemeTokens,
} from "./schema.js";

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function escapeXmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function extractColorFromNode(node: unknown): string | undefined {
  if (!node || typeof node !== "object") return undefined;
  const rec = node as Record<string, unknown>;
  const srgb = rec["a:srgbClr"] as Record<string, unknown> | undefined;
  if (srgb && typeof srgb["@_val"] === "string") {
    return `#${srgb["@_val"].toUpperCase()}`;
  }
  const sys = rec["a:sysClr"] as Record<string, unknown> | undefined;
  if (sys && typeof sys["@_lastClr"] === "string") {
    return `#${sys["@_lastClr"].toUpperCase()}`;
  }
  return undefined;
}

/**
 * Extracts theme colors and font family from `ppt/theme/theme1.xml` inside a `.pptx` buffer.
 */
export function extractThemeFromPptx(pptxBuffer: Uint8Array): ThemeTokens {
  const files = unzipSync(pptxBuffer);
  const themeBytes = files["ppt/theme/theme1.xml"];
  if (!themeBytes) {
    return ThemeTokensSchema.parse({});
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
  });
  const parsed = parser.parse(decodeUtf8(themeBytes)) as Record<string, unknown>;
  const theme = parsed["a:theme"] as Record<string, unknown> | undefined;
  const elements = theme?.["a:themeElements"] as Record<string, unknown> | undefined;
  const clrScheme = elements?.["a:clrScheme"] as Record<string, unknown> | undefined;
  const fontScheme = elements?.["a:fontScheme"] as Record<string, unknown> | undefined;

  const dk1 = extractColorFromNode(clrScheme?.["a:dk1"]) ?? "#0E0E10";
  const lt1 = extractColorFromNode(clrScheme?.["a:lt1"]) ?? "#F4F4F5";
  const accent1 = extractColorFromNode(clrScheme?.["a:accent1"]) ?? "#00E5FF";
  const accent2 = extractColorFromNode(clrScheme?.["a:accent2"]) ?? "#C9A961";

  const majorFont = fontScheme?.["a:majorFont"] as Record<string, unknown> | undefined;
  const latin = majorFont?.["a:latin"] as Record<string, unknown> | undefined;
  const typeface = typeof latin?.["@_typeface"] === "string" ? latin["@_typeface"] : "";
  const fontFamily = typeface.toLowerCase().includes("arial") || typeface.toLowerCase().includes("arimo")
    ? "Arimo"
    : "Carlito";

  const background = dk1;
  const surface = dk1 === "#FFFFFF" ? "#F4F4F5" : "#18181B";
  const textPrimary = lt1;
  const safePrimary =
    contrastRatio(accent1, surface) >= 4.5 && contrastRatio(accent1, background) >= 4.5
      ? accent1
      : "#00E5FF";
  const safeAccent =
    contrastRatio(accent2, surface) >= 4.5 && contrastRatio(accent2, background) >= 4.5
      ? accent2
      : "#C9A961";

  return ThemeTokensSchema.parse({
    source: "extracted-theme1.xml",
    fontFamily,
    colors: {
      background,
      surface,
      primary: safePrimary,
      accent: safeAccent,
      textPrimary,
      textMuted: "#A1A1AA",
    },
  });
}

/**
 * Unpacks an existing `.pptx` into `cacheDir` and returns extracted theme + ordered passthrough slides.
 */
export function importPptxToCache(
  pptxBuffer: Uint8Array,
  cacheDir: string,
): { theme: ThemeTokens; slides: PassthroughSlide[] } {
  const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
  const MAX_ENTRIES = 2000;
  let scannedEntries = 0;
  let scannedBytes = 0;

  const files = unzipSync(pptxBuffer, {
    filter(file) {
      scannedEntries += 1;
      if (scannedEntries > MAX_ENTRIES) {
        throw new Error(`Zip archive exceeds maximum entry limit (${MAX_ENTRIES}).`);
      }
      if (file.originalSize > MAX_UNCOMPRESSED_BYTES || (scannedBytes += file.originalSize) > MAX_UNCOMPRESSED_BYTES) {
        throw new Error("Zip archive exceeds maximum uncompressed size (50 MB).");
      }
      return true;
    },
  });

  const root = path.resolve(cacheDir);
  const entries = Object.entries(files);
  if (entries.length > MAX_ENTRIES) {
    throw new Error(`Zip archive exceeds maximum entry limit (${MAX_ENTRIES}).`);
  }
  let totalBytes = 0;
  for (const [relPath, bytes] of entries) {
    if (
      relPath.includes("\0") ||
      /^[a-zA-Z]:/.test(relPath) ||
      path.isAbsolute(relPath) ||
      relPath.startsWith("/") ||
      relPath.startsWith("\\")
    ) {
      throw new Error(`Unsafe zip entry path rejected: ${relPath}`);
    }
    const resolved = path.resolve(root, relPath);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`Zip-Slip path traversal rejected: ${relPath}`);
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("Zip archive exceeds maximum uncompressed size (50 MB).");
    }
  }

  fs.mkdirSync(root, { recursive: true });

  for (const [relPath, bytes] of entries) {
    const outPath = path.resolve(root, relPath);
    if (relPath.endsWith("/")) {
      fs.mkdirSync(outPath, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, bytes);
  }

  const theme = extractThemeFromPptx(pptxBuffer);

  // Discover ordered slide paths from presentation.xml + presentation.xml.rels
  const presXml = files["ppt/presentation.xml"] ? decodeUtf8(files["ppt/presentation.xml"]) : "";
  const relsXml = files["ppt/_rels/presentation.xml.rels"]
    ? decodeUtf8(files["ppt/_rels/presentation.xml.rels"])
    : "";

  const rIdToTarget = new Map<string, string>();
  for (const match of relsXml.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*>/g)) {
    const [, id, target] = match;
    const normalized = target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`;
    rIdToTarget.set(id, normalized);
  }

  const slides: PassthroughSlide[] = [];
  let idx = 1;
  for (const match of presXml.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"[^>]*>/g)) {
    const rId = match[1];
    const targetPath = rIdToTarget.get(rId);
    if (targetPath && files[targetPath]) {
      slides.push({
        id: `s${String(idx).padStart(2, "0")}`,
        mode: "passthrough",
        lockedByHuman: false,
        sourceSlidePath: targetPath,
        textOverrides: [],
      });
      idx++;
    }
  }

  return { theme, slides };
}

function readCacheFiles(cacheDir: string): Record<string, Uint8Array> {
  const result: Record<string, Uint8Array> = {};
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(cacheDir, full).replaceAll("\\", "/");
        result[rel] = new Uint8Array(fs.readFileSync(full));
      }
    }
  };
  walk(cacheDir);
  return result;
}

function applySafeTextOverrides(
  slideXml: string,
  overrides: Array<{ match: string; replace: string }>,
): string {
  if (overrides.length === 0) return slideXml;
  return slideXml.replace(/<a:t>([\s\S]*?)<\/a:t>/g, (full, inner: string) => {
    let next = inner;
    for (const ov of overrides) {
      if (next.includes(ov.match)) {
        next = next.replaceAll(ov.match, escapeXmlText(ov.replace));
      }
    }
    return `<a:t>${next}</a:t>`;
  });
}

function findBlankLayoutTarget(files: Record<string, Uint8Array>): string {
  const layouts = Object.keys(files)
    .filter((k) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(k))
    .sort();

  for (const layoutPath of layouts) {
    const xml = decodeUtf8(files[layoutPath]);
    if (xml.includes('type="blank"') || xml.includes('name="Blank"')) {
      return `../slideLayouts/${path.basename(layoutPath)}`;
    }
  }

  // Fallback: create a guaranteed blank slideLayout99.xml so corporate placeholders never bleed through
  const blankName = "slideLayout99.xml";
  files[`ppt/slideLayouts/${blankName}`] = encodeUtf8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">` +
      `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
      `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  );
  files[`ppt/slideLayouts/_rels/${blankName}.rels`] = encodeUtf8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>` +
      `</Relationships>`,
  );
  return `../slideLayouts/${blankName}`;
}

/**
 * Splices `passthrough` slides (100% untouched except optional safe `<a:t>` overrides)
 * and `native` slides (from single-slide `.pptx` buffers) into the cached base `.pptx`.
 */
export function spliceDeck(
  baseCacheDir: string,
  nativeSlidePptxMap: Map<string, Uint8Array>,
  deck: DeckDocument,
): Uint8Array {
  const files = readCacheFiles(baseCacheDir);
  const blankLayoutRelTarget = findBlankLayoutTarget(files);

  let presXml = decodeUtf8(files["ppt/presentation.xml"]);
  let presRelsXml = decodeUtf8(files["ppt/_rels/presentation.xml.rels"]);
  let contentTypesXml = decodeUtf8(files["[Content_Types].xml"]);

  // Compute max existing slide index, rId, and p:sldId/@id
  let maxSlideNum = 0;
  for (const key of Object.keys(files)) {
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(key);
    if (m) maxSlideNum = Math.max(maxSlideNum, Number.parseInt(m[1], 10));
  }

  let maxRIdNum = 0;
  for (const m of presRelsXml.matchAll(/Id="rId(\d+)"/g)) {
    maxRIdNum = Math.max(maxRIdNum, Number.parseInt(m[1], 10));
  }

  let maxSldId = 255;
  for (const m of presXml.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)) {
    maxSldId = Math.max(maxSldId, Number.parseInt(m[1], 10));
  }

  // Map existing slide path -> existing rId in presentation.xml.rels
  const pathToRId = new Map<string, string>();
  for (const m of presRelsXml.matchAll(/<Relationship\b[^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"[^>]*>/g)) {
    const target = m[2].startsWith("/") ? m[2].slice(1) : `ppt/${m[2].replace(/^\.\//, "")}`;
    pathToRId.set(target, m[1]);
  }

  const newSldIdNodes: string[] = [];

  for (const slide of deck.slides) {
    if (slide.mode === "passthrough") {
      // Preserve untouched XML; only apply textOverrides if explicitly present
      if (slide.textOverrides.length > 0 && files[slide.sourceSlidePath]) {
        const updated = applySafeTextOverrides(
          decodeUtf8(files[slide.sourceSlidePath]),
          slide.textOverrides,
        );
        files[slide.sourceSlidePath] = encodeUtf8(updated);
      }

      let rId = pathToRId.get(slide.sourceSlidePath);
      if (!rId) {
        rId = `rId${++maxRIdNum}`;
        const relTarget = slide.sourceSlidePath.replace(/^ppt\//, "");
        presRelsXml = presRelsXml.replace(
          "</Relationships>",
          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="${relTarget}"/></Relationships>`,
        );
      }
      const sldId = ++maxSldId;
      newSldIdNodes.push(`<p:sldId id="${sldId}" r:id="${rId}"/>`);
      continue;
    }

    // Native slide: extract from single-slide pptx buffer and prefix assets with forma_
    const nativeBuf = nativeSlidePptxMap.get(slide.id);
    if (!nativeBuf) {
      throw new Error(`Missing compiled native slide buffer for ${slide.id}`);
    }
    const nativeFiles = unzipSync(nativeBuf);
    const newSlideNum = ++maxSlideNum;
    const newSlidePath = `ppt/slides/slide${newSlideNum}.xml`;
    const newSlideRelsPath = `ppt/slides/_rels/slide${newSlideNum}.xml.rels`;

    files[newSlidePath] = nativeFiles["ppt/slides/slide1.xml"];

    // Copy & prefix any media/charts referenced by slide1.xml.rels
    let relsXml = nativeFiles["ppt/slides/_rels/slide1.xml.rels"]
      ? decodeUtf8(nativeFiles["ppt/slides/_rels/slide1.xml.rels"])
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

    // Point slideLayout to guaranteed blank layout
    relsXml = relsXml.replace(
      /(Type="[^"]*slideLayout"[^>]*Target=")([^"]+)(")/g,
      `$1${blankLayoutRelTarget}$3`,
    );

    // Prefix media and chart targets with forma_<slideId>_
    relsXml = relsXml.replace(
      /(Target="\.\.\/(media|charts)\/)([^"]+)(")/g,
      (_full, prefix: string, folder: string, fileName: string, quote: string) => {
        const prefixed = fileName.startsWith("forma_")
          ? fileName
          : `forma_${slide.id}_${fileName}`;
        const srcKey = `ppt/${folder}/${fileName}`;
        const dstKey = `ppt/${folder}/${prefixed}`;
        if (nativeFiles[srcKey]) {
          files[dstKey] = nativeFiles[srcKey];
        }
        return `${prefix}${prefixed}${quote}`;
      },
    );

    files[newSlideRelsPath] = encodeUtf8(relsXml);

    // Register slide in presentation.xml.rels & Content_Types
    const rId = `rId${++maxRIdNum}`;
    presRelsXml = presRelsXml.replace(
      "</Relationships>",
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${newSlideNum}.xml"/></Relationships>`,
    );

    if (!contentTypesXml.includes(`/ppt/slides/slide${newSlideNum}.xml`)) {
      contentTypesXml = contentTypesXml.replace(
        "</Types>",
        `<Override PartName="/ppt/slides/slide${newSlideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
      );
    }

    const sldId = ++maxSldId;
    newSldIdNodes.push(`<p:sldId id="${sldId}" r:id="${rId}"/>`);
  }

  // Replace <p:sldIdLst>...</p:sldIdLst> in presentation.xml
  if (presXml.includes("<p:sldIdLst>")) {
    presXml = presXml.replace(
      /<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/,
      `<p:sldIdLst>${newSldIdNodes.join("")}</p:sldIdLst>`,
    );
  } else {
    presXml = presXml.replace(
      "</p:presentation>",
      `<p:sldIdLst>${newSldIdNodes.join("")}</p:sldIdLst></p:presentation>`,
    );
  }

  files["ppt/presentation.xml"] = encodeUtf8(presXml);
  files["ppt/_rels/presentation.xml.rels"] = encodeUtf8(presRelsXml);
  files["[Content_Types].xml"] = encodeUtf8(contentTypesXml);

  return zipSync(files, { level: 6 });
}
