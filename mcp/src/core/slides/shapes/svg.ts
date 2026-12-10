import type { CompiledSvgElement } from "../archetypes.js";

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

/**
 * Emits a native PowerPoint `<p:sp>` with `<a:custGeom>` for an SVG/Lucide icon element.
 */
export function buildCustomGeomShapeXml(
  el: CompiledSvgElement,
  spid: number,
  displayName?: string,
): string {
  const vb = Math.max(1, el.viewBox || 24);
  const pathDim = vb * PATH_SCALE;
  const xEmu = inToEmu(el.x);
  const yEmu = inToEmu(el.y);
  const wEmu = Math.max(1, inToEmu(el.w));
  const hEmu = Math.max(1, inToEmu(el.h));
  const lnW = Math.round((el.strokeWidthPt ?? 1.75) * 12700);
  const colorHex = stripHash(el.color);
  const nameAttr = escapeXmlAttr(displayName ?? el.name);

  const pathListXml = el.paths
    .map((p) => {
      const cmds = compileSvgPathToDrawingMlCommands(p);
      return `<a:path w="${pathDim}" h="${pathDim}">${cmds}</a:path>`;
    })
    .join("");

  return (
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="${spid}" name="${nameAttr}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>` +
    `<a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>` +
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>` +
    `<a:rect l="0" t="0" r="${pathDim}" b="${pathDim}"/>` +
    `<a:pathLst>${pathListXml}</a:pathLst>` +
    `</a:custGeom>` +
    `<a:noFill/>` +
    `<a:ln w="${lnW}" cap="rnd"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill><a:round/></a:ln>` +
    `</p:spPr>` +
    `</p:sp>`
  );
}
