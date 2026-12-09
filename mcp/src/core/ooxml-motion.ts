import { XMLParser } from "fast-xml-parser";
import type {
  CompiledConnectorElement,
  CompiledElement,
  CompiledSvgElement,
} from "./archetypes.js";
import type {
  AnimationDirection,
  AnimationPreset,
  MotionStep,
  SlideMotion,
  SlideTransition,
} from "./schema.js";
import { buildGluedConnectorXml } from "./shapes/diagrams.js";
import { buildCustomGeomShapeXml } from "./shapes/svg.js";

export interface ShapeInfo {
  name: string;
  spid: number;
  isTextShape: boolean;
  isGraphicFrame: boolean;
}

const VALID_CHILD_ORDER = [
  "p:cSld",
  "p:clrMapOvr",
  "p:transition",
  "p:timing",
  "p:extLst",
] as const;

const EASED_PRESETS = new Set<AnimationPreset>(["fly_in", "wipe", "zoom"]);

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Encodes all non-ASCII Unicode codepoints (> 0x7E) into 7-bit ASCII numeric XML entities (`&#xHEX;`)
 * so PowerPoint on any Windows codepage renders symbols like `·`, `—`, `“`, `”`, `•` cleanly.
 */
export function encodeNonAsciiXml(xml: string): string {
  let out = "";
  for (const ch of xml) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp > 0x7e) {
      out += `&#x${cp.toString(16).toUpperCase()};`;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Normalizes every `p:cNvPr/@id` inside `p:spTree` to strictly unique sequential
 * integers starting at 2 (reserving 1 for the root `p:nvGrpSpPr/p:cNvPr`),
 * and returns the updated XML plus a list of discovered shapes.
 */
export function deduplicateShapeIds(slideXml: string): {
  xml: string;
  shapes: ShapeInfo[];
} {
  let nextId = 2;
  let sawGroupRoot = false;
  const shapes: ShapeInfo[] = [];

  const updated = slideXml.replace(
    /<p:cNvPr\b([^>]*?)(\/?)>/g,
    (_fullMatch, attrs: string, selfClose: string, offset: number) => {
      const before = slideXml.slice(Math.max(0, offset - 80), offset);
      const isRootGroup = !sawGroupRoot && before.includes("<p:nvGrpSpPr");
      if (isRootGroup) {
        sawGroupRoot = true;
        const normalizedAttrs = /\bid="/.test(attrs)
          ? attrs.replace(/\bid="[^"]*"/, 'id="1"')
          : ` id="1"${attrs}`;
        return `<p:cNvPr${normalizedAttrs}${selfClose}>`;
      }

      const assignedId = nextId++;
      const nameMatch = /\bname="([^"]*)"/.exec(attrs);
      const name = nameMatch ? nameMatch[1] : `shape_${assignedId}`;

      const contextBefore = slideXml.slice(Math.max(0, offset - 120), offset);
      const isGraphicFrame = contextBefore.includes("<p:nvGraphicFramePr");
      const isTextShape =
        contextBefore.includes("<p:nvSpPr") &&
        !contextBefore.includes("<p:nvPicPr") &&
        !isGraphicFrame &&
        !contextBefore.includes("<p:nvCxnSpPr");

      shapes.push({ name, spid: assignedId, isTextShape, isGraphicFrame });

      const normalizedAttrs = /\bid="/.test(attrs)
        ? attrs.replace(/\bid="[^"]*"/, `id="${assignedId}"`)
        : ` id="${assignedId}"${attrs}`;
      return `<p:cNvPr${normalizedAttrs}${selfClose}>`;
    },
  );

  return { xml: updated, shapes };
}

function buildTransitionXml(transition: SlideTransition): string {
  if (transition === "none") return "";
  switch (transition) {
    case "fade":
      return '<p:transition spd="med"><p:fade/></p:transition>';
    case "wipe":
      return '<p:transition spd="med"><p:wipe dir="r"/></p:transition>';
    case "push":
      return '<p:transition spd="med"><p:push dir="l"/></p:transition>';
    case "split":
      return '<p:transition spd="med"><p:split orient="horz" dir="out"/></p:transition>';
    case "cover":
      return '<p:transition spd="med"><p:cover dir="l"/></p:transition>';
    case "uncover":
      return '<p:transition spd="med"><p:uncover dir="l"/></p:transition>';
    case "zoom":
      return '<p:transition spd="med"><p:zoom dir="in"/></p:transition>';
    case "morph":
      return (
        '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
        '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">' +
        '<p:transition spd="med"><p159:morph option="byObject"/></p:transition>' +
        "</mc:Choice>" +
        '<mc:Fallback><p:transition spd="med"><p:fade/></p:transition></mc:Fallback>' +
        "</mc:AlternateContent>"
      );
  }
}

function resolveEffectSpec(
  preset: AnimationPreset,
  direction?: AnimationDirection,
): { presetId: number; filter: string | null; presetClass: "entr" | "emph" } {
  const slideDirMap: Record<AnimationDirection, string> = {
    "from-bottom": "fromBottom",
    "from-left": "fromLeft",
    "from-right": "fromRight",
    "from-top": "fromTop",
  };
  const wipeDirMap: Record<AnimationDirection, string> = {
    "from-bottom": "up",
    "from-left": "right",
    "from-right": "left",
    "from-top": "down",
  };

  switch (preset) {
    case "appear":
    case "stagger_bullets":
      return { presetId: 1, filter: null, presetClass: "entr" };
    case "fade":
      return { presetId: 10, filter: "fade", presetClass: "entr" };
    case "wipe":
      return {
        presetId: 22,
        filter: `wipe(${direction ? wipeDirMap[direction] : "right"})`,
        presetClass: "entr",
      };
    case "fly_in":
      return {
        presetId: 2,
        filter: `slide(${direction ? slideDirMap[direction] : "fromBottom"})`,
        presetClass: "entr",
      };
    case "float_in":
      return {
        presetId: 42,
        filter: `slide(${direction ? slideDirMap[direction] : "fromBottom"})`,
        presetClass: "entr",
      };
    case "bounce":
      return { presetId: 26, filter: "slide(fromBottom)", presetClass: "entr" };
    case "zoom":
      return { presetId: 23, filter: "box(out)", presetClass: "entr" };
    case "split":
      return { presetId: 16, filter: "barn(outVertical)", presetClass: "entr" };
    case "wheel":
      return { presetId: 21, filter: "wheel(4)", presetClass: "entr" };
    case "pulse":
      return { presetId: 26, filter: null, presetClass: "emph" };
    case "dim-others":
      return { presetId: 7, filter: null, presetClass: "emph" };
  }
}

export function matchTargetShapes(
  shapes: ShapeInfo[],
  slideId: string,
  target: string,
): ShapeInfo[] {
  const exactPrefix = `forma_${slideId}_${target}`;
  return shapes.filter((s) => {
    if (s.name === target || s.name === exactPrefix) return true;
    if (target === "cards" && s.name.startsWith(`forma_${slideId}_card`)) return true;
    if (target === "items" && s.name.startsWith(`forma_${slideId}_item_`)) return true;
    if (target === "milestones" && s.name.startsWith(`forma_${slideId}_milestone_`)) return true;
    if (target === "left" && s.name.startsWith(`forma_${slideId}_left`)) return true;
    if (target === "right" && s.name.startsWith(`forma_${slideId}_right`)) return true;
    if (target === "takeaways" && s.name.startsWith(`forma_${slideId}_takeaways`)) return true;
    if (target === "blocks" && s.name.startsWith(`forma_${slideId}_bento_`)) return true;
    if (target === "nodes" && s.name.startsWith(`forma_${slideId}_node_`)) return true;
    if (target === "edges" && s.name.startsWith(`forma_${slideId}_edge_`)) return true;
    if (target === "all") return true;
    if (target === "chrome" && (s.name.includes("_rule") || s.name.includes("_bar") || s.name.includes("_axis"))) {
      return true;
    }
    return false;
  });
}

function groupShapesForStagger(shapes: ShapeInfo[]): ShapeInfo[][] {
  const groups = new Map<string, ShapeInfo[]>();
  for (const s of shapes) {
    const numMatch = /_(\d+)$/.exec(s.name);
    const colMatch = /_(left|right)(?:_|$)/.exec(s.name);
    const headMatch = /_heading(?:_|$)/.exec(s.name);
    const key = numMatch ? numMatch[1] : colMatch ? colMatch[1] : headMatch ? "heading" : s.name;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }
  return [...groups.values()];
}

/**
 * Generates validated ECMA-376 `<p:timing>` XML for a slide's motion steps.
 * Supports default deceleration easing (`decel="80000"`) on `fly_in`/`wipe`/`zoom`,
 * `byCategory`/`bySeries` chart builds, and `dim-others` emphasis beats.
 */
export function buildTimingXml(
  slideId: string,
  steps: MotionStep[],
  shapes: ShapeInfo[],
  defaults?: { decel?: number; chartBuild?: "byCategory" | "bySeries" | "none" },
): { xml: string; matchedSteps: number; matchedShapes: number } {
  if (steps.length === 0) return { xml: "", matchedSteps: 0, matchedShapes: 0 };

  let nextCtnId = 1;
  const allocId = (): number => nextCtnId++;

  const rootId = allocId(); // 1
  const mainSeqId = allocId(); // 2

  const clickGroups: Array<{ delay: string; innerNodes: string[] }> = [];
  const bldEntries: string[] = [];
  const addedChartBuildIds = new Set<number>();
  let matchedSteps = 0;
  let matchedShapes = 0;
  let cumulativeMs = 0;
  const defaultDecel = defaults?.decel ?? 80000;

  for (const step of steps) {
    const targets = matchTargetShapes(shapes, slideId, step.target);
    if (targets.length === 0) continue;

    matchedSteps++;
    matchedShapes += targets.length;

    const dur = step.durationMs ?? (step.preset === "appear" ? 1 : 380);
    const baseDelay = step.delayMs ?? 0;
    const { presetId, filter, presetClass } = resolveEffectSpec(step.preset, step.direction);
    const stepDecel = step.decel ?? (EASED_PRESETS.has(step.preset) ? defaultDecel : undefined);
    const decelAttr = stepDecel !== undefined ? ` decel="${stepDecel}"` : "";

    if (step.trigger === "on-click" || clickGroups.length === 0) {
      clickGroups.push({
        delay: step.trigger === "on-click" ? "indefinite" : "0",
        innerNodes: [],
      });
      if (step.trigger === "on-click") {
        cumulativeMs = 0;
      }
    }

    const activeGroup = clickGroups[clickGroups.length - 1];
    const staggeredBatches =
      step.trigger === "stagger"
        ? groupShapesForStagger(targets)
        : targets.map((s) => [s]);

    const stepStartMs =
      step.trigger === "after-previous" ? cumulativeMs + baseDelay : baseDelay;
    let stepMaxEndMs = stepStartMs;

    staggeredBatches.forEach((batch, batchIdx) => {
      const batchDelay =
        step.trigger === "stagger"
          ? stepStartMs + batchIdx * 150
          : stepStartMs;

      for (const shape of batch) {
        const isFirstInBatch = activeGroup.innerNodes.length === 0;
        const nodeType = isFirstInBatch
          ? step.trigger === "on-click"
            ? "clickEffect"
            : "withEffect"
          : "withEffect";

        const parInnerId = allocId();

        if (presetClass === "emph") {
          const animId = allocId();
          const emphBlock =
            step.preset === "dim-others"
              ? `<p:par><p:cTn id="${parInnerId}" presetID="${presetId}" presetClass="emph" presetSubtype="0" fill="hold" grpId="0" nodeType="${nodeType}">` +
                `<p:stCondLst><p:cond delay="${batchDelay}"/></p:stCondLst>` +
                `<p:childTnLst><p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${animId}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl>` +
                `<p:attrNameLst><p:attrName>style.opacity</p:attrName></p:attrNameLst></p:cBhvr>` +
                `<p:tavLst><p:tav tm="0"><p:val><p:fltVal val="1"/></p:val></p:tav><p:tav tm="100000"><p:val><p:fltVal val="0.45"/></p:val></p:tav></p:tavLst></p:anim></p:childTnLst></p:cTn></p:par>`
              : `<p:par><p:cTn id="${parInnerId}" presetID="${presetId}" presetClass="emph" presetSubtype="0" fill="hold" grpId="0" nodeType="${nodeType}">` +
                `<p:stCondLst><p:cond delay="${batchDelay}"/></p:stCondLst>` +
                `<p:childTnLst><p:set><p:cBhvr><p:cTn id="${animId}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl>` +
                `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>`;
          activeGroup.innerNodes.push(emphBlock);
        } else {
          const setCtnId = allocId();
          const effectNode = filter
            ? `<p:animEffect transition="in" filter="${escapeXmlAttr(filter)}"><p:cBhvr><p:cTn id="${allocId()}" dur="${dur}" fill="hold"${decelAttr}/><p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl></p:cBhvr></p:animEffect>`
            : "";

          const effectBlock =
            `<p:par><p:cTn id="${parInnerId}" presetID="${presetId}" presetClass="entr" presetSubtype="0" fill="hold"${decelAttr} grpId="0" nodeType="${nodeType}">` +
            `<p:stCondLst><p:cond delay="${batchDelay}"/></p:stCondLst>` +
            `<p:childTnLst><p:set><p:cBhvr><p:cTn id="${setCtnId}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
            `<p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
            `<p:to><p:strVal val="visible"/></p:to></p:set>${effectNode}</p:childTnLst></p:cTn></p:par>`;

          activeGroup.innerNodes.push(effectBlock);
        }

        if (step.preset === "stagger_bullets" && shape.isTextShape) {
          bldEntries.push(`<p:bldP spid="${shape.spid}" grpId="0" build="p"/>`);
        }

        const effectiveChartBuild =
          step.chartBuild ??
          (shape.isGraphicFrame && shape.name.includes("chart")
            ? defaults?.chartBuild
            : undefined);
        if (
          shape.isGraphicFrame &&
          effectiveChartBuild &&
          effectiveChartBuild !== "none" &&
          !addedChartBuildIds.has(shape.spid)
        ) {
          addedChartBuildIds.add(shape.spid);
          const bldType = effectiveChartBuild === "bySeries" ? "series" : "category";
          bldEntries.push(
            `<p:bldGraphic spid="${shape.spid}" grpId="0"><p:bldSub><a:bldChart bld="${bldType}"/></p:bldSub></p:bldGraphic>`,
          );
        }
      }

      stepMaxEndMs = Math.max(stepMaxEndMs, batchDelay + dur);
    });

    cumulativeMs = Math.max(cumulativeMs, stepMaxEndMs);
  }

  if (clickGroups.length === 0) return { xml: "", matchedSteps: 0, matchedShapes: 0 };

  const groupXml = clickGroups
    .map((grp) => {
      const outerParId = allocId();
      const innerGroupId = allocId();
      return (
        `<p:par><p:cTn id="${outerParId}" fill="hold"><p:stCondLst><p:cond delay="${grp.delay}"/></p:stCondLst>` +
        `<p:childTnLst><p:par><p:cTn id="${innerGroupId}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
        `<p:childTnLst>${grp.innerNodes.join("")}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
      );
    })
    .join("");

  const bldLst = bldEntries.length > 0 ? `<p:bldLst>${bldEntries.join("")}</p:bldLst>` : "";

  const xml =
    `<p:timing><p:tnLst><p:par><p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>` +
    `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${mainSeqId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` +
    groupXml +
    `</p:childTnLst></p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>` +
    `</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${bldLst}</p:timing>`;

  return { xml, matchedSteps, matchedShapes };
}

function injectVectorsAndConnectors(
  slideXml: string,
  compiledElements?: CompiledElement[],
): { xml: string; shapes: ShapeInfo[] } {
  let working = slideXml;

  // 1. Inject native <a:custGeom> SVG shapes before </p:spTree>
  const svgEls = (compiledElements ?? []).filter(
    (el): el is CompiledSvgElement => el.kind === "svg",
  );
  if (svgEls.length > 0 && working.includes("</p:spTree>")) {
    const svgXml = svgEls.map((el, i) => buildCustomGeomShapeXml(el, 9000 + i)).join("");
    working = working.replace("</p:spTree>", `${svgXml}</p:spTree>`);
  }

  // 2. First normalization pass assigns unique sequential p:cNvPr/@id >= 2 to all shapes including SVGs
  const firstPass = deduplicateShapeIds(working);
  working = firstPass.xml;
  let shapes = firstPass.shapes;

  // 3. Inject glued <p:cxnSp> connectors referencing those exact normalized spids
  const connEls = (compiledElements ?? []).filter(
    (el): el is CompiledConnectorElement => el.kind === "connector",
  );
  if (connEls.length > 0 && working.includes("</p:spTree>")) {
    const spidByName = new Map(shapes.map((s) => [s.name, s.spid]));
    const connXml = connEls
      .map((conn, i) => {
        const fromSpid = spidByName.get(conn.fromShapeName);
        const toSpid = spidByName.get(conn.toShapeName);
        if (fromSpid === undefined || toSpid === undefined) return "";
        return buildGluedConnectorXml(conn, 9500 + i, fromSpid, toSpid);
      })
      .join("");
    if (connXml) {
      working = working.replace("</p:spTree>", `${connXml}</p:spTree>`);
      const secondPass = deduplicateShapeIds(working);
      working = secondPass.xml;
      shapes = secondPass.shapes;
    }
  }

  return { xml: working, shapes };
}

function applyMorphNamesToXml(slideXml: string, morphNameMap?: Map<string, string>): string {
  if (!morphNameMap || morphNameMap.size === 0) return slideXml;
  return slideXml.replace(
    /<p:cNvPr\b([^>]*?)\bname="([^"]*)"([^>]*?)(\/?)>/g,
    (full, pre: string, name: string, post: string, selfClose: string) => {
      const renamed = morphNameMap.get(name);
      if (!renamed) return full;
      return `<p:cNvPr${pre}name="${escapeXmlAttr(renamed)}"${post}${selfClose}>`;
    },
  );
}

/**
 * Injects native `<a:custGeom>` SVGs, glued `<p:cxnSp>` connectors, normalized shape IDs,
 * `!!forma_` Morph names, `<p:transition>`, and `<p:timing>` into `slideN.xml`
 * while strictly maintaining root-level ECMA-376 child ordering:
 * `p:cSld` -> `p:clrMapOvr` -> `p:transition` -> `p:timing` -> `p:extLst`.
 */
export function applySlideMotion(
  slideXml: string,
  slideId: string,
  motion?: SlideMotion,
  options?: {
    compiledElements?: CompiledElement[];
    morphNameMap?: Map<string, string>;
    decel?: number;
    chartBuild?: "byCategory" | "bySeries" | "none";
  },
): { xml: string; matchedSteps: number; matchedShapes: number } {
  const { xml: dedupedXml, shapes } = injectVectorsAndConnectors(
    slideXml,
    options?.compiledElements,
  );

  const transitionXml = motion ? buildTransitionXml(motion.transition) : "";
  const timing = motion
    ? buildTimingXml(slideId, motion.steps, shapes, {
        decel: options?.decel,
        chartBuild: options?.chartBuild,
      })
    : { xml: "", matchedSteps: 0, matchedShapes: 0 };

  let outXml = dedupedXml;
  if (transitionXml || timing.xml) {
    const payload = `${transitionXml}${timing.xml}`;
    const clrEndIdx = outXml.lastIndexOf("</p:clrMapOvr>");
    if (clrEndIdx !== -1) {
      const splitAt = clrEndIdx + "</p:clrMapOvr>".length;
      const head = outXml.slice(0, splitAt);
      let tail = outXml
        .slice(splitAt)
        .replace(/<mc:AlternateContent\b[\s\S]*?<\/mc:AlternateContent>/g, "")
        .replace(/<p:transition\b[\s\S]*?<\/p:transition>/g, "")
        .replace(/<p:transition\b[^>]*\/>/g, "")
        .replace(/<p:timing\b[\s\S]*?<\/p:timing>/g, "");

      if (tail.includes("<p:extLst")) {
        tail = tail.replace("<p:extLst", `${payload}<p:extLst`);
      } else {
        tail = tail.replace("</p:sld>", `${payload}</p:sld>`);
      }
      outXml = head + tail;
    } else {
      outXml = outXml.replace("</p:sld>", `${payload}</p:sld>`);
    }
  }

  outXml = applyMorphNamesToXml(outXml, options?.morphNameMap);

  return {
    xml: encodeNonAsciiXml(outXml),
    matchedSteps: timing.matchedSteps,
    matchedShapes: timing.matchedShapes,
  };
}

/**
 * Strict namespace-aware XML validation for exported `slideN.xml` files.
 */
export function validateSlideXml(slideXml: string): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    preserveOrder: true,
    removeNSPrefix: false,
  });

  let parsed: Array<Record<string, unknown>>;
  try {
    parsed = parser.parse(slideXml) as Array<Record<string, unknown>>;
  } catch (err) {
    return {
      ok: false,
      errors: [`XML parse failure: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  const sldNode = parsed.find((node) => "p:sld" in node);
  if (!sldNode) {
    return { ok: false, errors: ["Missing root <p:sld> element"] };
  }

  const sldChildren = sldNode["p:sld"] as Array<Record<string, unknown>>;
  const childTagNames = sldChildren
    .map((c) => Object.keys(c).find((k) => k !== ":@" && k !== "#text"))
    .filter((k): k is string => Boolean(k));

  let lastOrderIdx = -1;
  for (const tag of childTagNames) {
    const mapped = tag === "mc:AlternateContent" ? "p:transition" : tag;
    const idx = VALID_CHILD_ORDER.indexOf(mapped as (typeof VALID_CHILD_ORDER)[number]);
    if (idx === -1) continue;
    if (idx < lastOrderIdx) {
      errors.push(`Invalid <p:sld> child order near <${tag}>; must follow ${VALID_CHILD_ORDER.join(" -> ")}`);
    }
    lastOrderIdx = idx;
  }

  const cNvPrIds = new Set<string>();
  const cTnIds = new Set<string>();
  const cxnRefs: Array<{ kind: string; id: string }> = [];

  const walk = (nodes: unknown): void => {
    if (!Array.isArray(nodes)) return;
    for (const item of nodes) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      const attrs = rec[":@"] as Record<string, string> | undefined;

      if ("p:cNvPr" in rec && attrs?.["@_id"]) {
        const id = attrs["@_id"];
        if (cNvPrIds.has(id)) {
          errors.push(`Duplicate p:cNvPr/@id="${id}"`);
        }
        cNvPrIds.add(id);
      }

      if ("p:cTn" in rec && attrs?.["@_id"]) {
        const id = attrs["@_id"];
        if (cTnIds.has(id)) {
          errors.push(`Duplicate p:cTn/@id="${id}"`);
        }
        cTnIds.add(id);
      }

      if ("a:stCxn" in rec && attrs?.["@_id"]) {
        cxnRefs.push({ kind: "a:stCxn", id: attrs["@_id"] });
      }
      if ("a:endCxn" in rec && attrs?.["@_id"]) {
        cxnRefs.push({ kind: "a:endCxn", id: attrs["@_id"] });
      }

      if ("a:p" in rec && Array.isArray(rec["a:p"])) {
        const pPrCount = (rec["a:p"] as Array<Record<string, unknown>>).filter((c) => "a:pPr" in c).length;
        if (pPrCount > 1) {
          errors.push(`Invalid <a:p> contains ${pPrCount} <a:pPr> elements (missing breakLine)`);
        }
      }

      for (const [k, v] of Object.entries(rec)) {
        if (k !== ":@" && k !== "#text") {
          walk(v);
        }
      }
    }
  };

  walk(sldChildren);

  for (const ref of cxnRefs) {
    if (!cNvPrIds.has(ref.id)) {
      errors.push(`Broken glued connector <${ref.kind} id="${ref.id}"/> references nonexistent p:cNvPr/@id`);
    }
  }

  return { ok: errors.length === 0, errors };
}
