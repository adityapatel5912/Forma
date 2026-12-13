/**
 * Shared ECMA-376 DrawingML `<c:dLbls>` builder and schema validator for
 * both Forma Sheets (`xl/charts/chart*.xml`) and Forma Slides (`ppt/charts/chart*.xml`).
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type ValidDLblPos = "outEnd" | "inEnd" | "inBase" | "ctr" | "t" | "b" | "l" | "r" | "bestFit";

/** Canonical child element sequence inside ECMA-376 `EG_DLblShared` / `CT_DLbls`. */
export const D_LBLS_CHILD_ORDER = [
  "numFmt",
  "spPr",
  "txPr",
  "dLblPos",
  "showLegendKey",
  "showVal",
  "showCatName",
  "showSerName",
  "showPercent",
  "showBubbleSize",
  "separator",
  "showLeaderLines",
] as const;

const LINE_AREA_SCATTER_POS = new Set(["t", "b", "l", "r", "ctr"]);
const BAR_PIE_POS = new Set(["outEnd", "inEnd", "inBase", "ctr", "bestFit"]);

function escXml(v: string): string {
  return v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Returns a desktop-Excel-legal `<c:dLblPos val="..."/>` value for the given
 * chart type (`bar`/`column`/`pie` -> `outEnd`, `area` -> `ctr`, `line`/`scatter`/default -> `t`).
 */
export function resolveDefaultDLblPos(chartType: string): "outEnd" | "ctr" | "t" {
  const norm = chartType.toLowerCase();
  if (norm === "bar" || norm === "column" || norm === "barchart" || norm === "pie" || norm === "piechart") {
    return "outEnd";
  }
  if (norm === "area" || norm === "areachart") {
    return "ctr";
  }
  return "t";
}

/** Builds a schema-valid `<c:dLbls>` block following ECMA-376 `CT_DLbls` child order. */
export function buildChartDataLabelsXml(options: {
  fontFamily: string;
  textHex: string;
  pos: "outEnd" | "ctr" | "t";
  numberFormat?: string;
  showVal?: boolean;
}): string {
  const numFmt = escXml(options.numberFormat ?? "General");
  const fontEsc = escXml(options.fontFamily || "Inter");
  const textHex = options.textHex.replace("#", "").toUpperCase();
  const showVal = options.showVal === false ? "0" : "1";

  return (
    `<c:dLbls>` +
    `<c:numFmt formatCode="${numFmt}" sourceLinked="1"/>` +
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="850" b="1"><a:solidFill><a:srgbClr val="${textHex}"/></a:solidFill><a:latin typeface="${fontEsc}"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>` +
    `<c:dLblPos val="${options.pos}"/>` +
    `<c:showLegendKey val="0"/>` +
    `<c:showVal val="${showVal}"/>` +
    `<c:showCatName val="0"/>` +
    `<c:showSerName val="0"/>` +
    `<c:showPercent val="0"/>` +
    `</c:dLbls>`
  );
}

/** Extracts direct child tag local names (without prefix) inside `<c:dLbls>`. */
function extractDirectDLblsChildTags(dLblsInner: string): string[] {
  // Strip nested subtrees that contain their own child elements (`<c:txPr>...</c:txPr>`, `<c:spPr>...</c:spPr>`, `<c:extLst>...</c:extLst>`)
  const shallow = dLblsInner
    .replace(/<c:txPr\b[\s\S]*?<\/c:txPr>/g, "<c:txPr/>")
    .replace(/<c:spPr\b[\s\S]*?<\/c:spPr>/g, "<c:spPr/>")
    .replace(/<c:extLst\b[\s\S]*?<\/c:extLst>/g, "")
    .replace(/<c:dLbl\b[\s\S]*?<\/c:dLbl>/g, "");

  const tags: string[] = [];
  for (const m of shallow.matchAll(/<c:([A-Za-z0-9_]+)\b(?![^>]*<\/c:\1>)|\b<c:([A-Za-z0-9_]+)\b[^>]*\/>/g)) {
    const tag = m[1] ?? m[2];
    if (tag) tags.push(tag);
  }
  return tags;
}

/**
 * Validates `<c:dLbls>` schema order and `<c:dLblPos>` enum legality per chart type
 * across all plot containers in a chart XML payload.
 */
export function validateChartDLblsSchema(chartXml: string, partName = "chart.xml"): string[] {
  const errors: string[] = [];
  const plotTypes = ["barChart", "pieChart", "lineChart", "areaChart", "scatterChart"] as const;

  for (const plotType of plotTypes) {
    const plotRe = new RegExp(`<c:${plotType}\\b[^>]*>([\\s\\S]*?)<\\/c:${plotType}>`, "g");
    for (const pm of chartXml.matchAll(plotRe)) {
      const plotInner = pm[1];
      for (const dm of plotInner.matchAll(/<c:dLbls\b[^>]*>([\s\S]*?)<\/c:dLbls>/g)) {
        const inner = dm[1];
        const posMatch = /<c:dLblPos\s+val="([^"]+)"\s*\/>/.exec(inner);
        if (posMatch) {
          const pos = posMatch[1];
          if (plotType === "lineChart" || plotType === "areaChart" || plotType === "scatterChart") {
            if (!LINE_AREA_SCATTER_POS.has(pos)) {
              errors.push(
                `${partName}: <c:${plotType}> has illegal <c:dLblPos val="${pos}"/> (allowed: t, b, l, r, ctr).`,
              );
            }
          } else if (!BAR_PIE_POS.has(pos)) {
            errors.push(
              `${partName}: <c:${plotType}> has unsupported <c:dLblPos val="${pos}"/>.`,
            );
          }
        }

        const childTags = extractDirectDLblsChildTags(inner);
        let prevIdx = -1;
        for (const tag of childTags) {
          const orderIdx = D_LBLS_CHILD_ORDER.indexOf(tag as (typeof D_LBLS_CHILD_ORDER)[number]);
          if (orderIdx === -1) continue;
          if (orderIdx < prevIdx) {
            errors.push(
              `${partName}: <c:dLbls> inside <c:${plotType}> violates ECMA-376 child sequence at <c:${tag}> (found sequence: ${childTags.join(" -> ")}).`,
            );
            break;
          }
          prevIdx = orderIdx;
        }
      }
    }
  }

  return errors;
}
