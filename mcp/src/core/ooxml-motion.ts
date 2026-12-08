import { XMLParser } from "fast-xml-parser";
import type {
  AnimationDirection,
  AnimationPreset,
  MotionStep,
  SlideMotion,
  SlideTransition,
} from "./schema.js";

export interface ShapeInfo {
  name: string;
  spid: number;
  isTextShape: boolean;
}

const VALID_CHILD_ORDER = [
  "p:cSld",
  "p:clrMapOvr",
  "p:transition",
  "p:timing",
  "p:extLst",
] as const;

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
      const isTextShape =
        contextBefore.includes("<p:nvSpPr") &&
        !contextBefore.includes("<p:nvPicPr") &&
        !contextBefore.includes("<p:nvGraphicFramePr");

      shapes.push({ name, spid: assignedId, isTextShape });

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
  }
}

function resolveEffectSpec(
  preset: AnimationPreset,
  direction?: AnimationDirection,
): { presetId: number; filter: string | null } {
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
      return { presetId: 1, filter: null };
    case "fade":
      return { presetId: 10, filter: "fade" };
    case "wipe":
      return {
        presetId: 22,
        filter: `wipe(${direction ? wipeDirMap[direction] : "right"})`,
      };
    case "fly_in":
      return {
        presetId: 2,
        filter: `slide(${direction ? slideDirMap[direction] : "fromBottom"})`,
      };
    case "float_in":
      return {
        presetId: 42,
        filter: `slide(${direction ? slideDirMap[direction] : "fromBottom"})`,
      };
    case "bounce":
      return { presetId: 26, filter: "slide(fromBottom)" };
    case "zoom":
      return { presetId: 23, filter: "box(out)" };
    case "split":
      return { presetId: 16, filter: "barn(outVertical)" };
    case "wheel":
      return { presetId: 21, filter: "wheel(4)" };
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
 * Uses a clean single-level click/auto sequence with `fill="hold"` on every effect node
 * and zero duplicate delays so PowerPoint plays each animation smoothly once.
 */
export function buildTimingXml(
  slideId: string,
  steps: MotionStep[],
  shapes: ShapeInfo[],
): { xml: string; matchedSteps: number; matchedShapes: number } {
  if (steps.length === 0) return { xml: "", matchedSteps: 0, matchedShapes: 0 };

  let nextCtnId = 1;
  const allocId = (): number => nextCtnId++;

  const rootId = allocId(); // 1
  const mainSeqId = allocId(); // 2

  // Each entry in clickGroups represents one top-level <p:par> inside <p:seq>
  const clickGroups: Array<{ delay: string; innerNodes: string[] }> = [];
  const bldEntries: string[] = [];
  let matchedSteps = 0;
  let matchedShapes = 0;
  let cumulativeMs = 0;

  for (const step of steps) {
    const targets = matchTargetShapes(shapes, slideId, step.target);
    if (targets.length === 0) continue;

    matchedSteps++;
    matchedShapes += targets.length;

    const dur = step.durationMs ?? (step.preset === "appear" ? 1 : 380);
    const baseDelay = step.delayMs ?? 0;
    const { presetId, filter } = resolveEffectSpec(step.preset, step.direction);

    // Determine click group: "on-click" starts a new indefinite click group;
    // "with-previous", "after-previous", and "stagger" join the active group (or auto-start group at delay="0")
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

    let stepStartMs =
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
        const setCtnId = allocId();
        const effectNode = filter
          ? `<p:animEffect transition="in" filter="${escapeXmlAttr(filter)}"><p:cBhvr><p:cTn id="${allocId()}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl></p:cBhvr></p:animEffect>`
          : "";

        const effectBlock =
          `<p:par><p:cTn id="${parInnerId}" presetID="${presetId}" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="${nodeType}">` +
          `<p:stCondLst><p:cond delay="${batchDelay}"/></p:stCondLst>` +
          `<p:childTnLst><p:set><p:cBhvr><p:cTn id="${setCtnId}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
          `<p:tgtEl><p:spTgt spid="${shape.spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>` +
          `<p:to><p:strVal val="visible"/></p:to></p:set>${effectNode}</p:childTnLst></p:cTn></p:par>`;

        activeGroup.innerNodes.push(effectBlock);

        if (step.preset === "stagger_bullets" && shape.isTextShape) {
          bldEntries.push(`<p:bldP spid="${shape.spid}" grpId="0" build="p"/>`);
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

/**
 * Injects normalized shape IDs, `<p:transition>`, and `<p:timing>` into a `slideN.xml`
 * while strictly maintaining ECMA-376 child ordering:
 * `p:cSld` -> `p:clrMapOvr` -> `p:transition` -> `p:timing` -> `p:extLst`,
 * and encoding non-ASCII characters cleanly as numeric XML entities.
 */
export function applySlideMotion(
  slideXml: string,
  slideId: string,
  motion?: SlideMotion,
): { xml: string; matchedSteps: number; matchedShapes: number } {
  const { xml: dedupedXml, shapes } = deduplicateShapeIds(slideXml);
  if (!motion) {
    return { xml: encodeNonAsciiXml(dedupedXml), matchedSteps: 0, matchedShapes: 0 };
  }

  const transitionXml = buildTransitionXml(motion.transition);
  const timing = buildTimingXml(slideId, motion.steps, shapes);

  if (!transitionXml && !timing.xml) {
    return { xml: encodeNonAsciiXml(dedupedXml), matchedSteps: 0, matchedShapes: 0 };
  }

  let clean = dedupedXml
    .replace(/<p:transition\b[\s\S]*?<\/p:transition>/g, "")
    .replace(/<p:transition\b[^>]*\/>/g, "")
    .replace(/<p:timing\b[\s\S]*?<\/p:timing>/g, "");

  const payload = `${transitionXml}${timing.xml}`;
  if (clean.includes("<p:extLst")) {
    clean = clean.replace("<p:extLst", `${payload}<p:extLst`);
  } else {
    clean = clean.replace("</p:sld>", `${payload}</p:sld>`);
  }

  return {
    xml: encodeNonAsciiXml(clean),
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
    const idx = VALID_CHILD_ORDER.indexOf(tag as (typeof VALID_CHILD_ORDER)[number]);
    if (idx === -1) continue;
    if (idx < lastOrderIdx) {
      errors.push(`Invalid <p:sld> child order near <${tag}>; must follow ${VALID_CHILD_ORDER.join(" -> ")}`);
    }
    lastOrderIdx = idx;
  }

  const cNvPrIds = new Set<string>();
  const cTnIds = new Set<string>();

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

      // Guard against PptxGenJS merged-paragraph bug: a single <a:p> must never contain >1 <a:pPr>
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

  return { ok: errors.length === 0, errors };
}
