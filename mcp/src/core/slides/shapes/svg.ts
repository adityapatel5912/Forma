import type { CompiledElement, CompiledSvgElement, CompiledSvgLayer } from "../archetypes.js";
import { resolveAccessibleGraphicColor, resolveAccessibleTextColor } from "../contrast.js";
import type { ThemeTokens, VectorLayerSpec } from "../schema.js";
import { resolveLucideIcon } from "./lucide.js";

const EMU_PER_IN = 914400;
const PATH_SCALE = 1000; // 24 -> 24000 integer coordinate space inside <a:custGeom>

function inToEmu(inches: number): number {
  return Math.round(inches * EMU_PER_IN);
}

function stripHash(hex: string): string {
  return hex.replace("#", "").toUpperCase();
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

interface PathToken {
  cmd?: string;
  num?: number;
}

/**
 * Tokenizes an SVG path `d` string, handling Lucide compact syntax
 * including `A`/`a` single-digit boolean flags without separating whitespace.
 */
function tokenizeSvgPath(d: string): PathToken[] {
  const tokens: PathToken[] = [];
  let i = 0;
  const n = d.length;
  let activeCmd = "";
  let arcArgIdx = 0;

  while (i < n) {
    const ch = d[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
      i++;
      continue;
    }

    if (/[a-zA-Z]/.test(ch)) {
      tokens.push({ cmd: ch });
      activeCmd = ch;
      arcArgIdx = 0;
      i++;
      continue;
    }

    // In SVG `A`/`a` commands, args 3 and 4 (0-indexed) are single-bit flags (0 or 1)
    if ((activeCmd === "A" || activeCmd === "a") && (arcArgIdx % 7 === 3 || arcArgIdx % 7 === 4)) {
      if (ch === "0" || ch === "1") {
        tokens.push({ num: Number(ch) });
        arcArgIdx++;
        i++;
        continue;
      }
    }

    const numMatch = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i));
    if (numMatch) {
      tokens.push({ num: Number.parseFloat(numMatch[0]) });
      if (activeCmd === "A" || activeCmd === "a") arcArgIdx++;
      i += numMatch[0].length;
      continue;
    }

    i++;
  }

  return tokens;
}

/**
 * Converts an SVG elliptical arc (endpoint parameterization) to cubic Bezier segments.
 */
function arcToCubicBeziers(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number,
): Array<[number, number, number, number, number, number]> {
  if (x1 === x2 && y1 === y2) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) {
    return [[x1, y1, x2, y2, x2, y2]];
  }

  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const denom = rx2 * y1pSq + ry2 * x1pSq;
  const num = Math.max(0, rx2 * ry2 - denom);
  const factor = denom === 0 ? 0 : Math.sqrt(num / denom) * (largeArc === sweep ? -1 : 1);

  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number): number => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len === 0 ? 1 : Math.min(1, Math.max(-1, dot / len));
    return sign * Math.acos(ratio);
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );

  if (sweep === 0 && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep === 1 && dTheta < 0) dTheta += 2 * Math.PI;

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segs;
  const out: Array<[number, number, number, number, number, number]> = [];

  for (let s = 0; s < segs; s++) {
    const t1 = theta1 + s * delta;
    const t2 = t1 + delta;
    const alpha = (4 / 3) * Math.tan((t2 - t1) / 4);

    const cos1 = Math.cos(t1);
    const sin1 = Math.sin(t1);
    const cos2 = Math.cos(t2);
    const sin2 = Math.sin(t2);

    const ep1x = cos1 - alpha * sin1;
    const ep1y = sin1 + alpha * cos1;
    const ep2x = cos2 + alpha * sin2;
    const ep2y = sin2 - alpha * cos2;

    const mapPt = (px: number, py: number): [number, number] => [
      cx + cosPhi * (rx * px) - sinPhi * (ry * py),
      cy + sinPhi * (rx * px) + cosPhi * (ry * py),
    ];

    const [c1x, c1y] = mapPt(ep1x, ep1y);
    const [c2x, c2y] = mapPt(ep2x, ep2y);
    const [ex, ey] = mapPt(cos2, sin2);
    out.push([c1x, c1y, c2x, c2y, ex, ey]);
  }

  return out;
}

function ptXml(tag: "a:moveTo" | "a:lnTo", x: number, y: number): string {
  const ix = Math.round(x * PATH_SCALE);
  const iy = Math.round(y * PATH_SCALE);
  return `<${tag}><a:pt x="${ix}" y="${iy}"/></${tag}>`;
}

function cubicXml(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x: number,
  y: number,
): string {
  return (
    `<a:cubicBezTo>` +
    `<a:pt x="${Math.round(x1 * PATH_SCALE)}" y="${Math.round(y1 * PATH_SCALE)}"/>` +
    `<a:pt x="${Math.round(x2 * PATH_SCALE)}" y="${Math.round(y2 * PATH_SCALE)}"/>` +
    `<a:pt x="${Math.round(x * PATH_SCALE)}" y="${Math.round(y * PATH_SCALE)}"/>` +
    `</a:cubicBezTo>`
  );
}

function quadXml(x1: number, y1: number, x: number, y: number): string {
  return (
    `<a:quadBezTo>` +
    `<a:pt x="${Math.round(x1 * PATH_SCALE)}" y="${Math.round(y1 * PATH_SCALE)}"/>` +
    `<a:pt x="${Math.round(x * PATH_SCALE)}" y="${Math.round(y * PATH_SCALE)}"/>` +
    `</a:quadBezTo>`
  );
}

/**
 * Compiles one SVG path `d` string into DrawingML `<a:path>` inner commands.
 */
export function compileSvgPathToDrawingMlCommands(d: string): string {
  const tokens = tokenizeSvgPath(d);
  const cmds: string[] = [];
  let idx = 0;
  let curCmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let prevCtrlX = 0;
  let prevCtrlY = 0;
  let prevCmd = "";

  const nextNum = (): number => {
    while (idx < tokens.length && tokens[idx].num === undefined) {
      if (tokens[idx].cmd) return 0;
      idx++;
    }
    return tokens[idx++]?.num ?? 0;
  };

  const hasMoreNums = (): boolean => idx < tokens.length && tokens[idx].num !== undefined;

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (tok.cmd) {
      curCmd = tok.cmd;
      idx++;
      if (curCmd === "Z" || curCmd === "z") {
        cmds.push("<a:close/>");
        cx = sx;
        cy = sy;
        prevCmd = curCmd;
        continue;
      }
    }

    if (!curCmd) break;

    switch (curCmd) {
      case "M":
      case "m": {
        const isRel = curCmd === "m";
        let first = true;
        while (hasMoreNums()) {
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          if (first) {
            cmds.push(ptXml("a:moveTo", x, y));
            sx = x;
            sy = y;
            first = false;
            curCmd = isRel ? "l" : "L";
          } else {
            cmds.push(ptXml("a:lnTo", x, y));
          }
          cx = x;
          cy = y;
        }
        prevCmd = curCmd;
        break;
      }
      case "L":
      case "l": {
        const isRel = curCmd === "l";
        while (hasMoreNums()) {
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          cmds.push(ptXml("a:lnTo", x, y));
          cx = x;
          cy = y;
        }
        prevCmd = curCmd;
        break;
      }
      case "H":
      case "h": {
        const isRel = curCmd === "h";
        while (hasMoreNums()) {
          const x = nextNum() + (isRel ? cx : 0);
          cmds.push(ptXml("a:lnTo", x, cy));
          cx = x;
        }
        prevCmd = curCmd;
        break;
      }
      case "V":
      case "v": {
        const isRel = curCmd === "v";
        while (hasMoreNums()) {
          const y = nextNum() + (isRel ? cy : 0);
          cmds.push(ptXml("a:lnTo", cx, y));
          cy = y;
        }
        prevCmd = curCmd;
        break;
      }
      case "C":
      case "c": {
        const isRel = curCmd === "c";
        while (hasMoreNums()) {
          const x1 = nextNum() + (isRel ? cx : 0);
          const y1 = nextNum() + (isRel ? cy : 0);
          const x2 = nextNum() + (isRel ? cx : 0);
          const y2 = nextNum() + (isRel ? cy : 0);
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          cmds.push(cubicXml(x1, y1, x2, y2, x, y));
          prevCtrlX = x2;
          prevCtrlY = y2;
          cx = x;
          cy = y;
          prevCmd = curCmd;
        }
        break;
      }
      case "S":
      case "s": {
        const isRel = curCmd === "s";
        while (hasMoreNums()) {
          const x1 =
            prevCmd === "C" || prevCmd === "c" || prevCmd === "S" || prevCmd === "s"
              ? 2 * cx - prevCtrlX
              : cx;
          const y1 =
            prevCmd === "C" || prevCmd === "c" || prevCmd === "S" || prevCmd === "s"
              ? 2 * cy - prevCtrlY
              : cy;
          const x2 = nextNum() + (isRel ? cx : 0);
          const y2 = nextNum() + (isRel ? cy : 0);
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          cmds.push(cubicXml(x1, y1, x2, y2, x, y));
          prevCtrlX = x2;
          prevCtrlY = y2;
          cx = x;
          cy = y;
          prevCmd = curCmd;
        }
        break;
      }
      case "Q":
      case "q": {
        const isRel = curCmd === "q";
        while (hasMoreNums()) {
          const x1 = nextNum() + (isRel ? cx : 0);
          const y1 = nextNum() + (isRel ? cy : 0);
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          cmds.push(quadXml(x1, y1, x, y));
          prevCtrlX = x1;
          prevCtrlY = y1;
          cx = x;
          cy = y;
          prevCmd = curCmd;
        }
        break;
      }
      case "A":
      case "a": {
        const isRel = curCmd === "a";
        while (hasMoreNums()) {
          const rx = nextNum();
          const ry = nextNum();
          const rot = nextNum();
          const largeArc = nextNum();
          const sweep = nextNum();
          const x = nextNum() + (isRel ? cx : 0);
          const y = nextNum() + (isRel ? cy : 0);
          const segs = arcToCubicBeziers(cx, cy, rx, ry, rot, largeArc, sweep, x, y);
          for (const [c1x, c1y, c2x, c2y, ex, ey] of segs) {
            cmds.push(cubicXml(c1x, c1y, c2x, c2y, ex, ey));
          }
          cx = x;
          cy = y;
          prevCmd = curCmd;
        }
        break;
      }
      default: {
        idx++;
        break;
      }
    }
  }

  return cmds.join("");
}

const KAPPA = 0.5522847498;

/**
 * Resolves a vector semantic color token (`"accent"`, `"primary"`, `"surface"`, `"muted"`,
 * `"none"`, or hex) through `resolveAccessibleGraphicColor` (>= 3.0:1 against `surfaceBg`).
 */
export function resolveVectorColorToken(
  raw: string | undefined,
  theme: ThemeTokens,
  surfaceBg: string,
  fallback: string,
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "none" || lower === "transparent") return "none";

  let candidate: string;
  switch (lower) {
    case "accent":
      candidate = theme.colors.accent;
      break;
    case "primary":
      candidate = theme.colors.primary;
      break;
    case "textprimary":
    case "ink":
      candidate = theme.colors.textPrimary;
      break;
    case "surface":
    case "inverse":
      return "#FFFFFF";
    case "muted":
      candidate = theme.colors.textMuted;
      break;
    default:
      candidate = /^#?[0-9a-fA-F]{6}$/.test(trimmed)
        ? trimmed.startsWith("#")
          ? trimmed
          : `#${trimmed}`
        : fallback;
      break;
  }
  return resolveAccessibleGraphicColor(candidate, surfaceBg, 3.0);
}

/**
 * Converts a single vector primitive (`path`, `rect`, `circle`, `line`, `polygon`, `polyline`)
 * into an SVG `d` string in the element's `viewBoxW × viewBoxH` space.
 */
export function vectorLayerToSvgPath(layer: CompiledSvgLayer): string {
  switch (layer.kind) {
    case "path":
      return layer.d ?? "";
    case "rect": {
      const x = layer.x ?? 0;
      const y = layer.y ?? 0;
      const w = Math.max(0, layer.w ?? 0);
      const h = Math.max(0, layer.h ?? 0);
      if (w === 0 || h === 0) return "";
      const r = layer.rx ? Math.min(Math.max(0, layer.rx), w / 2, h / 2) : 0;
      if (r <= 0) {
        return `M${x},${y} L${x + w},${y} L${x + w},${y + h} L${x},${y + h} Z`;
      }
      const k = KAPPA * r;
      return (
        `M${x + r},${y} ` +
        `L${x + w - r},${y} ` +
        `C${x + w - r + k},${y} ${x + w},${y + r - k} ${x + w},${y + r} ` +
        `L${x + w},${y + h - r} ` +
        `C${x + w},${y + h - r + k} ${x + w - r + k},${y + h} ${x + w - r},${y + h} ` +
        `L${x + r},${y + h} ` +
        `C${x + r - k},${y + h} ${x},${y + h - r + k} ${x},${y + h - r} ` +
        `L${x},${y + r} ` +
        `C${x},${y + r - k} ${x + r - k},${y} ${x + r},${y} Z`
      );
    }
    case "circle": {
      const cx = layer.cx ?? 0;
      const cy = layer.cy ?? 0;
      const r = Math.max(0, layer.r ?? 0);
      if (r <= 0) return "";
      const k = KAPPA * r;
      return (
        `M${cx + r},${cy} ` +
        `C${cx + r},${cy + k} ${cx + k},${cy + r} ${cx},${cy + r} ` +
        `C${cx - k},${cy + r} ${cx - r},${cy + k} ${cx - r},${cy} ` +
        `C${cx - r},${cy - k} ${cx - k},${cy - r} ${cx},${cy - r} ` +
        `C${cx + k},${cy - r} ${cx + r},${cy - k} ${cx + r},${cy} Z`
      );
    }
    case "line": {
      const x1 = layer.x1 ?? 0;
      const y1 = layer.y1 ?? 0;
      const x2 = layer.x2 ?? 0;
      const y2 = layer.y2 ?? 0;
      return `M${x1},${y1} L${x2},${y2}`;
    }
    case "polygon":
    case "polyline": {
      const nums = Array.isArray(layer.points)
        ? layer.points
        : (layer.points ?? "")
            .trim()
            .split(/[\s,]+/)
            .map((s) => Number.parseFloat(s))
            .filter((n) => Number.isFinite(n));
      if (nums.length < 4) return "";
      const parts: string[] = [`M${nums[0]},${nums[1]}`];
      for (let i = 2; i + 1 < nums.length; i += 2) {
        parts.push(`L${nums[i]},${nums[i + 1]}`);
      }
      if (layer.kind === "polygon") parts.push("Z");
      return parts.join(" ");
    }
    case "text":
      return "";
  }
}

export interface VectorBlockBuildInput {
  slideId: string;
  namePrefix: string;
  targetGroup: string;
  slotPath: string;
  morphKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  icon?: string;
  svgPath?: string;
  paths?: string[];
  viewBox?: number;
  viewBoxW?: number;
  viewBoxH?: number;
  layers?: VectorLayerSpec[];
  theme: ThemeTokens;
  bgColor: string;
  fgColor: string;
  defaultStrokeColor: string;
}

/**
 * Shared compiler for `"vector"` / `"svg"` blocks in `canvas` and `bento`, preserving
 * aspect ratio, resolving semantic colors (`>= 3.0:1`), and adding optional title chrome.
 */
export function buildVectorBlockElements(input: VectorBlockBuildInput): CompiledElement[] {
  const out: CompiledElement[] = [];
  const padX = 0.16;
  const hasTitle = Boolean(input.title && input.title.trim().length > 0);
  const titleReserve = hasTitle ? 0.42 : 0.12;

  if (hasTitle) {
    out.push({
      kind: "text",
      name: `${input.namePrefix}_lbl`,
      targetGroup: input.targetGroup,
      slotPath: `${input.slotPath}.title`,
      x: input.x + padX,
      y: input.y + 0.12,
      w: Math.max(0.4, input.w - padX * 2),
      h: 0.3,
      fontFace: input.theme.fontFamily,
      fontSizePt: 13,
      minFontSizePt: 10.5,
      color: input.fgColor,
      bgColor: input.bgColor,
      bold: true,
      runs: [{ text: input.title!, bold: true }],
    });
  }

  const availW = Math.max(0.35, input.w - padX * 2);
  const availH = Math.max(0.35, input.h - titleReserve - 0.12);
  const boxTopY = input.y + titleReserve;

  const hasCustomContent =
    (input.layers && input.layers.length > 0) ||
    (input.paths && input.paths.length > 0) ||
    Boolean(input.svgPath);

  if (hasCustomContent) {
    const vbW = Math.max(1, input.viewBoxW ?? input.viewBox ?? 24);
    const vbH = Math.max(1, input.viewBoxH ?? input.viewBox ?? 24);
    const scale = Math.min(availW / vbW, availH / vbH);
    const drawW = Math.max(0.25, vbW * scale);
    const drawH = Math.max(0.25, vbH * scale);
    const drawX = input.x + padX + (availW - drawW) / 2;
    const drawY = boxTopY + (availH - drawH) / 2;

    const shapeLayers = input.layers?.filter((l) => l.kind !== "text") ?? [];
    const textLayers = input.layers?.filter((l) => l.kind === "text" && l.text) ?? [];

    const resolvedLayers: CompiledSvgLayer[] | undefined =
      shapeLayers.length > 0
        ? shapeLayers.map((layer) => ({
            ...layer,
            fill:
              layer.kind === "line" || layer.kind === "polyline"
                ? "none"
                : layer.fill !== undefined
                  ? resolveVectorColorToken(layer.fill, input.theme, input.bgColor, input.defaultStrokeColor)
                  : "none",
            stroke:
              layer.stroke !== undefined
                ? resolveVectorColorToken(layer.stroke, input.theme, input.bgColor, input.defaultStrokeColor)
                : layer.fill && layer.fill !== "none" && layer.kind !== "line" && layer.kind !== "polyline"
                  ? "none"
                  : input.defaultStrokeColor,
          }))
        : undefined;

    const paths = [
      ...(input.paths ?? []),
      ...(input.svgPath ? [input.svgPath] : []),
    ];

    if ((resolvedLayers && resolvedLayers.length > 0) || paths.length > 0) {
      out.push({
        kind: "svg",
        name: `${input.namePrefix}_svg`,
        targetGroup: input.targetGroup,
        morphKey: input.morphKey ? `${input.morphKey}_svg` : undefined,
        x: drawX,
        y: drawY,
        w: drawW,
        h: drawH,
        viewBox: Math.max(vbW, vbH),
        viewBoxW: vbW,
        viewBoxH: vbH,
        paths,
        ...(resolvedLayers ? { layers: resolvedLayers } : {}),
        color: input.defaultStrokeColor,
      });
    }

    textLayers.forEach((tl, ti) => {
      const tx = drawX + (tl.x ?? 0) * scale;
      const ty = drawY + (tl.y ?? 0) * scale;
      const tw = Math.max(0.35, (tl.w ?? vbW * 0.25) * scale);
      const th = Math.max(0.18, (tl.h ?? 22) * scale);
      const rawColor = tl.color ?? tl.fill;
      const resolvedBg =
        rawColor === "inverse" || rawColor === "surface"
          ? input.theme.colors.textPrimary
          : input.bgColor;
      const desiredColor =
        rawColor === "accent"
          ? input.theme.colors.accent
          : rawColor === "primary"
            ? input.theme.colors.primary
            : rawColor === "textPrimary" || rawColor === "ink"
              ? input.theme.colors.textPrimary
              : rawColor === "muted"
                ? input.theme.colors.textMuted
                : rawColor === "inverse" || rawColor === "surface"
                  ? "#FFFFFF"
                  : rawColor && rawColor.startsWith("#")
                    ? rawColor
                    : input.fgColor;
      // Preserve explicit inverse white text when drawn over a dark vector node
      const finalColor =
        rawColor === "inverse" || rawColor === "surface"
          ? "#FFFFFF"
          : resolveAccessibleTextColor(desiredColor, resolvedBg, { minRatio: 4.5 }).color;
      out.push({
        kind: "text",
        name: `${input.namePrefix}_txt_${ti + 1}`,
        targetGroup: input.targetGroup,
        slotPath: `${input.slotPath}.layers[${ti}].text`,
        morphKey: input.morphKey ? `${input.morphKey}_txt_${ti + 1}` : undefined,
        x: tx,
        y: ty,
        w: tw,
        h: th,
        fontFace: input.theme.fontFamily,
        fontSizePt: tl.fontSizePt ?? 10.5,
        minFontSizePt: 7.5,
        color: finalColor,
        bgColor: resolvedBg,
        bold: tl.bold,
        align: tl.align ?? "center",
        valign: "middle",
        runs: [{ text: tl.text ?? "", bold: tl.bold, color: finalColor }],
      });
    });
    return out;
  }

  const ico = resolveLucideIcon(input.icon ?? input.title ?? "sparkles");
  const sz = Math.max(0.32, Math.min(1.2, availW, availH));
  out.push({
    kind: "svg",
    name: `${input.namePrefix}_ico`,
    targetGroup: input.targetGroup,
    morphKey: input.morphKey ? `${input.morphKey}_icon` : undefined,
    x: input.x + padX + (availW - sz) / 2,
    y: boxTopY + (availH - sz) / 2,
    w: sz,
    h: sz,
    viewBox: 24,
    paths: ico.paths,
    color: input.defaultStrokeColor,
    iconName: ico.name,
  });
  return out;
}

function buildLayerSpXml(
  d: string,
  pathW: number,
  pathH: number,
  spid: number,
  name: string,
  xEmu: number,
  yEmu: number,
  wEmu: number,
  hEmu: number,
  fill: string | undefined,
  fillOpacity: number | undefined,
  stroke: string | undefined,
  strokeWidthPt: number,
  strokeDash: "solid" | "dashed" | "dotted" | undefined,
): string {
  const cmds = compileSvgPathToDrawingMlCommands(d);
  const fillXml =
    fill && fill !== "none" && fill !== "transparent"
      ? (() => {
          const alphaXml =
            fillOpacity !== undefined && fillOpacity < 1
              ? `<a:alpha val="${Math.round(Math.max(0, Math.min(1, fillOpacity)) * 100000)}"/>`
              : "";
          return `<a:solidFill><a:srgbClr val="${stripHash(fill)}">${alphaXml}</a:srgbClr></a:solidFill>`;
        })()
      : "<a:noFill/>";

  let lnXml = "";
  if (stroke && stroke !== "none" && stroke !== "transparent") {
    const lnW = Math.max(1270, Math.round(strokeWidthPt * 12700));
    const dashXml =
      strokeDash === "dashed"
        ? '<a:prstDash val="dash"/>'
        : strokeDash === "dotted"
          ? '<a:prstDash val="dot"/>'
          : strokeDash === "solid"
            ? '<a:prstDash val="solid"/>'
            : "";
    lnXml = `<a:ln w="${lnW}" cap="rnd"><a:solidFill><a:srgbClr val="${stripHash(stroke)}"/></a:solidFill>${dashXml}<a:round/></a:ln>`;
  } else {
    lnXml = "<a:ln><a:noFill/></a:ln>";
  }

  return (
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="${spid}" name="${escapeXmlAttr(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>` +
    `<a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>` +
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>` +
    `<a:rect l="0" t="0" r="${pathW}" b="${pathH}"/>` +
    `<a:pathLst><a:path w="${pathW}" h="${pathH}">${cmds}</a:path></a:pathLst>` +
    `</a:custGeom>` +
    `${fillXml}` +
    `${lnXml}` +
    `</p:spPr>` +
    `</p:sp>`
  );
}

/**
 * Emits a native PowerPoint `<p:sp>` (or grouped `<p:grpSp>` for multi-layer vectors)
 * with `<a:custGeom>` for an SVG/Lucide icon or multi-layer vector element.
 */
export function buildCustomGeomShapeXml(
  el: CompiledSvgElement,
  spid: number,
  displayName?: string,
): string {
  const vbW = Math.max(1, el.viewBoxW ?? el.viewBox ?? 24);
  const vbH = Math.max(1, el.viewBoxH ?? el.viewBox ?? 24);
  const pathW = Math.round(vbW * PATH_SCALE);
  const pathH = Math.round(vbH * PATH_SCALE);
  const xEmu = inToEmu(el.x);
  const yEmu = inToEmu(el.y);
  const wEmu = Math.max(1, inToEmu(el.w));
  const hEmu = Math.max(1, inToEmu(el.h));
  const rootName = displayName ?? el.name;

  if (el.layers && el.layers.length > 0) {
    if (el.layers.length === 1) {
      const l = el.layers[0];
      const d = vectorLayerToSvgPath(l);
      return buildLayerSpXml(
        d,
        pathW,
        pathH,
        spid,
        rootName,
        xEmu,
        yEmu,
        wEmu,
        hEmu,
        l.fill,
        l.fillOpacity,
        l.stroke ?? (l.fill && l.fill !== "none" ? undefined : el.color),
        l.strokeWidthPt ?? el.strokeWidthPt ?? 1.75,
        l.strokeDash,
      );
    }

    const childSpXml = el.layers
      .map((l, idx) => {
        const d = vectorLayerToSvgPath(l);
        return buildLayerSpXml(
          d,
          pathW,
          pathH,
          spid + idx + 1,
          `${el.name}_layer_${idx + 1}`,
          xEmu,
          yEmu,
          wEmu,
          hEmu,
          l.fill,
          l.fillOpacity,
          l.stroke ?? (l.fill && l.fill !== "none" ? undefined : el.color),
          l.strokeWidthPt ?? el.strokeWidthPt ?? 1.75,
          l.strokeDash,
        );
      })
      .join("");

    return (
      `<p:grpSp>` +
      `<p:nvGrpSpPr><p:cNvPr id="${spid}" name="${escapeXmlAttr(rootName)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/><a:chOff x="${xEmu}" y="${yEmu}"/><a:chExt cx="${wEmu}" cy="${hEmu}"/></a:xfrm></p:grpSpPr>` +
      `${childSpXml}` +
      `</p:grpSp>`
    );
  }

  const lnW = Math.round((el.strokeWidthPt ?? 1.75) * 12700);
  const colorHex = stripHash(el.color);
  const nameAttr = escapeXmlAttr(rootName);

  const pathListXml = el.paths
    .map((p) => {
      const cmds = compileSvgPathToDrawingMlCommands(p);
      return `<a:path w="${pathW}" h="${pathH}">${cmds}</a:path>`;
    })
    .join("");

  return (
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="${spid}" name="${nameAttr}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>` +
    `<a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>` +
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>` +
    `<a:rect l="0" t="0" r="${pathW}" b="${pathH}"/>` +
    `<a:pathLst>${pathListXml}</a:pathLst>` +
    `</a:custGeom>` +
    `<a:noFill/>` +
    `<a:ln w="${lnW}" cap="rnd"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill><a:round/></a:ln>` +
    `</p:spPr>` +
    `</p:sp>`
  );
}
