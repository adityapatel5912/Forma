import { getMeasureFont } from "../../shared/fonts.js";
import type { ComboShapeLanguage } from "../combos/index.js";
import type {
  CompiledConnectorElement,
  CompiledElement,
  CompiledRectElement,
} from "../archetypes.js";
import { contrastRatio, resolveAccessibleGraphicColor, resolveAccessibleTextColor, resolveThemeBorderColor } from "../contrast.js";
import type { DiagramGroupSpec, DiagramType, ThemeTokens } from "../schema.js";
import { resolveLucideIcon } from "./lucide.js";

export interface DiagramBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiagramNodeInput {
  id: string;
  label: string;
  sublabel?: string;
  stepBadge?: string;
  icon?: string;
  layer?: number;
  quadrant?: "tl" | "tr" | "bl" | "br";
  highlight?: boolean;
  morphKey?: string;
}

export interface DiagramEdgeInput {
  from: string;
  to: string;
  label?: string;
}

export interface DiagramCompileInput {
  slideId: string;
  prefix?: string;
  diagramType: DiagramType;
  variant?: "flow" | "numbered-pillars" | "hub-and-spoke" | "layered-stack" | "swimlane" | "flywheel";
  nodes: DiagramNodeInput[];
  edges: DiagramEdgeInput[];
  groups?: DiagramGroupSpec[];
  bounds: DiagramBounds;
  theme: ThemeTokens;
  shape?: ComboShapeLanguage;
  targetGroup?: string;
}

interface PlacedNode {
  input: DiagramNodeInput;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  preset: "rect" | "roundRect" | "chevron" | "trapezoid" | "ellipse";
}

export function preloadDiagramMeasureFont(): void {
  getMeasureFont();
}

function measureTextWidthIn(text: string, fontSizePt: number): number {
  const font = getMeasureFont();
  if (!font) return text.length * fontSizePt * (0.55 / 72);
  return (font.getAdvanceWidth(text, fontSizePt) / 72) * 1.08;
}

function snap8pt(inches: number): number {
  const step = 8 / 72;
  return Math.round(inches / step) * step;
}

const EMU_PER_IN = 914400;
const CONNECTOR_CLEARANCE_IN = 0.08;
const CONNECTOR_CLEARANCE_EMU = Math.round(CONNECTOR_CLEARANCE_IN * EMU_PER_IN); // exact 73152

function computeConnectionSites(
  from: PlacedNode,
  to: PlacedNode,
  preferHorizontal = false,
  preferVertical = false,
): {
  fromSite: number;
  toSite: number;
  x: number;
  y: number;
  w: number;
  h: number;
  xEmu?: number;
  yEmu?: number;
  wEmu?: number;
  hEmu?: number;
  flipH: boolean;
  flipV: boolean;
  rot90: boolean;
  route: "straight" | "elbow";
} {
  const fromXEmu = Math.round(from.x * EMU_PER_IN);
  const fromYEmu = Math.round(from.y * EMU_PER_IN);
  const fromRightEmu = fromXEmu + Math.round(from.w * EMU_PER_IN);
  const fromBottomEmu = fromYEmu + Math.round(from.h * EMU_PER_IN);
  const toXEmu = Math.round(to.x * EMU_PER_IN);
  const toYEmu = Math.round(to.y * EMU_PER_IN);
  const toRightEmu = toXEmu + Math.round(to.w * EMU_PER_IN);
  const toBottomEmu = toYEmu + Math.round(to.h * EMU_PER_IN);

  const fcxEmu = Math.round((fromXEmu + fromRightEmu) / 2);
  const fcyEmu = Math.round((fromYEmu + fromBottomEmu) / 2);
  const tcxEmu = Math.round((toXEmu + toRightEmu) / 2);
  const tcyEmu = Math.round((toYEmu + toBottomEmu) / 2);

  const fcx = from.x + from.w / 2;
  const fcy = from.y + from.h / 2;
  const tcx = to.x + to.w / 2;
  const tcy = to.y + to.h / 2;
  const dx = tcx - fcx;
  const dy = tcy - fcy;

  // PowerPoint preset geometry connection sites: 0=top, 1=left, 2=bottom, 3=right
  let fromSite = 3;
  let toSite = 1;
  let sx = from.x + from.w;
  let sy = fcy;
  let ex = to.x;
  let ey = tcy;
  let sxEmu = fromRightEmu;
  let syEmu = fcyEmu;
  let exEmu = toXEmu;
  let eyEmu = tcyEmu;

  if (!preferVertical && ((preferHorizontal && Math.abs(dx) >= 0.05) || Math.abs(dx) >= Math.abs(dy))) {
    if (dx >= 0) {
      fromSite = 3;
      toSite = 1;
      sx = from.x + from.w;
      sy = fcy;
      ex = to.x;
      ey = tcy;
      sxEmu = fromRightEmu;
      syEmu = fcyEmu;
      exEmu = toXEmu;
      eyEmu = tcyEmu;
    } else {
      fromSite = 1;
      toSite = 3;
      sx = from.x;
      sy = fcy;
      ex = to.x + to.w;
      ey = tcy;
      sxEmu = fromXEmu;
      syEmu = fcyEmu;
      exEmu = toRightEmu;
      eyEmu = tcyEmu;
    }
  } else if (dy >= 0) {
    fromSite = 2;
    toSite = 0;
    sx = fcx;
    sy = from.y + from.h;
    ex = tcx;
    ey = to.y;
    sxEmu = fcxEmu;
    syEmu = fromBottomEmu;
    exEmu = tcxEmu;
    eyEmu = toYEmu;
  } else {
    fromSite = 0;
    toSite = 2;
    sx = fcx;
    sy = from.y;
    ex = tcx;
    ey = to.y + to.h;
    sxEmu = fcxEmu;
    syEmu = fromYEmu;
    exEmu = tcxEmu;
    eyEmu = toBottomEmu;
  }

  const rawDx = Math.abs(ex - sx);
  const rawDy = Math.abs(ey - sy);
  if (rawDx > 0.26 && rawDy < 0.05) {
    if (ex > sx) {
      sx += CONNECTOR_CLEARANCE_IN;
      ex -= CONNECTOR_CLEARANCE_IN;
      sxEmu += CONNECTOR_CLEARANCE_EMU;
      exEmu -= CONNECTOR_CLEARANCE_EMU;
    } else {
      sx -= CONNECTOR_CLEARANCE_IN;
      ex += CONNECTOR_CLEARANCE_IN;
      sxEmu -= CONNECTOR_CLEARANCE_EMU;
      exEmu += CONNECTOR_CLEARANCE_EMU;
    }
  } else if (rawDy > 0.26 && (rawDx < 0.05 || fromSite === 0 || fromSite === 2)) {
    if (ey > sy) {
      sy += CONNECTOR_CLEARANCE_IN;
      ey -= CONNECTOR_CLEARANCE_IN;
      syEmu += CONNECTOR_CLEARANCE_EMU;
      eyEmu -= CONNECTOR_CLEARANCE_EMU;
    } else {
      sy -= CONNECTOR_CLEARANCE_IN;
      ey += CONNECTOR_CLEARANCE_IN;
      syEmu -= CONNECTOR_CLEARANCE_EMU;
      eyEmu += CONNECTOR_CLEARANCE_EMU;
    }
  }

  const rawW = Math.abs(ex - sx);
  const rawH = Math.abs(ey - sy);
  const w = rawW < 0.005 ? 0 : rawW;
  const h = rawH < 0.005 ? 0 : rawH;
  const xEmu = w === 0 ? sxEmu : Math.min(sxEmu, exEmu);
  const yEmu = h === 0 ? syEmu : Math.min(syEmu, eyEmu);
  const wEmu = w === 0 ? 0 : Math.abs(exEmu - sxEmu);
  const hEmu = h === 0 ? 0 : Math.abs(eyEmu - syEmu);
  const route: "straight" | "elbow" = w > 0.05 && h > 0.05 ? "elbow" : "straight";
  const rot90 = route === "elbow" && (fromSite === 0 || fromSite === 2);
  const flipH = rot90 ? (h > 0 && ey < sy) : (w > 0 && ex < sx);
  const flipV = rot90 ? (w > 0 && ex > sx) : (h > 0 && ey < sy);

  return {
    fromSite,
    toSite,
    x: w === 0 ? sx : Math.min(sx, ex),
    y: h === 0 ? sy : Math.min(sy, ey),
    w,
    h,
    xEmu,
    yEmu,
    wEmu,
    hEmu,
    flipH,
    flipV,
    rot90,
    route,
  };
}

function nodeBorderColor(theme: ThemeTokens, shape?: ComboShapeLanguage): string {
  return resolveThemeBorderColor(theme.colors, shape?.borderColor);
}

function mixHex(baseHex: string, tintHex: string, ratio: number): string {
  const parse = (hex: string): [number, number, number] | null => {
    const clean = hex.replace("#", "");
    if (clean.length !== 6) return null;
    const n = Number.parseInt(clean, 16);
    if (!Number.isFinite(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = parse(baseHex);
  const b = parse(tintHex);
  if (!a || !b) return baseHex;
  const ch = (x: number, y: number) =>
    Math.round(x * (1 - ratio) + y * ratio)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${ch(a[0], b[0])}${ch(a[1], b[1])}${ch(a[2], b[2])}`;
}

function solveFlowOrChevron(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  _preset: "roundRect" | "chevron",
  prefix: string,
): PlacedNode[] {
  const count = nodes.length;
  const rows = count > 5 ? 2 : 1;
  const perRow = Math.ceil(count / rows);
  // Generous gapX and flush roundRect cards guarantee glued arrows never clip inside V-notches
  const gapX = 0.44;
  const gapY = 0.42;

  const desiredW = Math.max(
    ...nodes.map((n) => measureTextWidthIn(n.label, 16) + 0.78),
    1.75,
  );
  const maxCellW = (bounds.w - gapX * (perRow - 1)) / perRow;
  const nodeW = Math.min(maxCellW, Math.max(1.75, Math.min(desiredW, 3.1)));
  const rowW = perRow * nodeW + gapX * (perRow - 1);
  const startX = bounds.x + Math.max(0, (bounds.w - rowW) / 2);

  const hasSublabels = nodes.some((n) => Boolean(n.sublabel && n.sublabel.trim().length > 0));
  const hasIcons = nodes.some((n) => Boolean(n.icon && n.icon.trim().length > 0));
  const singleRowTargetH = hasSublabels ? 1.85 : hasIcons ? 1.52 : 1.24;
  const nodeH = rows === 1 ? Math.min(singleRowTargetH, bounds.h * 0.62) : (bounds.h - gapY) / 2;
  const totalH = rows * nodeH + (rows - 1) * gapY;
  const startY = bounds.y + Math.max(0, (bounds.h - totalH) / 2);

  return nodes.map((input, idx) => {
    const r = Math.floor(idx / perRow);
    const c = idx % perRow;
    const x = startX + c * (nodeW + gapX);
    const y = startY + r * (nodeH + gapY);
    return {
      input,
      name: `${prefix}node_${idx + 1}`,
      x,
      y,
      w: nodeW,
      h: nodeH,
      preset: "roundRect",
    };
  });
}

function assignTopologicalColumns(
  nodes: DiagramNodeInput[],
  edges: DiagramEdgeInput[],
): Map<number, DiagramNodeInput[]> {
  const idxById = new Map(nodes.map((n, i) => [n.id, i]));
  const inDeg = new Array<number>(nodes.length).fill(0);
  const adj: number[][] = nodes.map(() => []);

  for (const e of edges) {
    const u = idxById.get(e.from);
    const v = idxById.get(e.to);
    if (u !== undefined && v !== undefined && u !== v && !adj[u].includes(v)) {
      adj[u].push(v);
      inDeg[v]++;
    }
  }

  const rank = new Array<number>(nodes.length).fill(0);
  const queue: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (inDeg[i] === 0) queue.push(i);
  }
  if (queue.length === 0 && nodes.length > 0) queue.push(0);

  const visits = new Array<number>(nodes.length).fill(0);
  while (queue.length > 0) {
    const u = queue.shift() as number;
    for (const v of adj[u]) {
      if (rank[v] < rank[u] + 1 && visits[v] < nodes.length) {
        rank[v] = rank[u] + 1;
        visits[v]++;
        queue.push(v);
      }
    }
  }

  const cols = new Map<number, DiagramNodeInput[]>();
  nodes.forEach((n, i) => {
    const col = rank[i];
    const list = cols.get(col) ?? [];
    list.push(n);
    cols.set(col, list);
  });
  return cols;
}

function solveArchitecture(
  nodes: DiagramNodeInput[],
  edges: DiagramEdgeInput[],
  bounds: DiagramBounds,
  prefix: string,
): { placed: PlacedNode[]; horizontalDag: boolean } {
  const hasExplicitLayers = nodes.some((n) => n.layer !== undefined);

  // Explicit layers render top-to-bottom tiers; implicit edge DAGs lay out left-to-right columns so branches never cross boxes
  if (!hasExplicitLayers && edges.length > 0 && nodes.length >= 2) {
    const cols = assignTopologicalColumns(nodes, edges);
    const orderedCols = [...cols.keys()].sort((a, b) => a - b);
    const colCount = orderedCols.length;
    if (colCount >= 2 && colCount <= 4) {
      const gapX = 0.52;
      const maxColW = (bounds.w - gapX * (colCount - 1)) / colCount;
      const nodeW = Math.min(maxColW, 3.15);
      const totalW = colCount * nodeW + gapX * (colCount - 1);
      const startX = bounds.x + Math.max(0, (bounds.w - totalW) / 2);

      const placed: PlacedNode[] = [];
      let globalIdx = 0;

      orderedCols.forEach((colKey, colIdx) => {
        const colNodes = cols.get(colKey) ?? [];
        const gapY = 0.36;
        const maxH = (bounds.h - gapY * (colNodes.length - 1)) / colNodes.length;
        const nodeH = Math.min(maxH, colNodes.length === 1 ? 2.15 : 1.95);
        const colH = colNodes.length * nodeH + gapY * (colNodes.length - 1);
        const startY = bounds.y + Math.max(0, (bounds.h - colH) / 2);
        const x = startX + colIdx * (nodeW + gapX);

        colNodes.forEach((input, rowIdx) => {
          globalIdx++;
          placed.push({
            input,
            name: `${prefix}node_${globalIdx}`,
            x,
            y: startY + rowIdx * (nodeH + gapY),
            w: nodeW,
            h: nodeH,
            preset: "roundRect",
          });
        });
      });

      return { placed, horizontalDag: true };
    }
  }

  const tiers = new Map<number, DiagramNodeInput[]>();
  if (hasExplicitLayers) {
    for (const n of nodes) {
      const l = n.layer ?? 0;
      const list = tiers.get(l) ?? [];
      list.push(n);
      tiers.set(l, list);
    }
  } else if (nodes.length <= 4) {
    tiers.set(0, nodes);
  } else {
    const mid = Math.ceil(nodes.length / 2);
    tiers.set(0, nodes.slice(0, mid));
    tiers.set(1, nodes.slice(mid));
  }

  const orderedLayers = [...tiers.keys()].sort((a, b) => a - b);
  const layerCount = orderedLayers.length;
  const gapY = 0.42;
  const tierH = Math.min(2.3, (bounds.h - gapY * (layerCount - 1)) / layerCount);
  const totalH = layerCount * tierH + gapY * (layerCount - 1);
  const startY = bounds.y + Math.max(0, (bounds.h - totalH) / 2);

  const placed: PlacedNode[] = [];
  let globalIdx = 0;

  orderedLayers.forEach((layerKey, rowIdx) => {
    const rowNodes = tiers.get(layerKey) ?? [];
    const gapX = 0.36;
    const maxW = (bounds.w - gapX * (rowNodes.length - 1)) / rowNodes.length;
    const nodeW = Math.min(maxW, 3.2);
    const rowW = rowNodes.length * nodeW + gapX * (rowNodes.length - 1);
    const startX = bounds.x + Math.max(0, (bounds.w - rowW) / 2);
    const y = startY + rowIdx * (tierH + gapY);

    rowNodes.forEach((input, colIdx) => {
      globalIdx++;
      placed.push({
        input,
        name: `${prefix}node_${globalIdx}`,
        x: startX + colIdx * (nodeW + gapX),
        y,
        w: nodeW,
        h: tierH,
        preset: "roundRect",
      });
    });
  });

  return { placed, horizontalDag: false };
}

function solveNumberedPillars(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const count = nodes.length;
  const gapX = 0.28;
  const pillarW = (bounds.w - gapX * (count - 1)) / count;
  const pillarH = Math.min(bounds.h * 0.86, 4.35);
  const startY = bounds.y + Math.max(0, (bounds.h - pillarH) / 2);

  return nodes.map((input, idx) => ({
    input: {
      ...input,
      stepBadge: input.stepBadge ?? String(idx + 1).padStart(2, "0"),
    },
    name: `${prefix}node_${idx + 1}`,
    x: bounds.x + idx * (pillarW + gapX),
    y: startY,
    w: pillarW,
    h: pillarH,
    preset: "roundRect",
  }));
}

function solveLayeredStack(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const count = nodes.length;
  const gapY = 0.22;
  const layerH = (bounds.h - gapY * (count - 1)) / count;
  const padX = Math.min(0.6, bounds.w * 0.06);
  const layerW = bounds.w - padX * 2;
  const x = bounds.x + padX;

  return nodes.map((input, idx) => ({
    input,
    name: `${prefix}node_${idx + 1}`,
    x,
    y: bounds.y + idx * (layerH + gapY),
    w: layerW,
    h: layerH,
    preset: "roundRect",
  }));
}

function solveFunnel(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const count = nodes.length;
  const gapY = 0.22;
  const stageH = (bounds.h - gapY * (count - 1)) / count;
  const maxW = bounds.w * 0.88;
  const minW = Math.max(2.4, bounds.w * 0.38);

  return nodes.map((input, idx) => {
    const t = count === 1 ? 0 : idx / (count - 1);
    const w = maxW - t * (maxW - minW);
    const x = bounds.x + (bounds.w - w) / 2;
    return {
      input,
      name: `${prefix}node_${idx + 1}`,
      x,
      y: bounds.y + idx * (stageH + gapY),
      w,
      h: stageH,
      preset: "roundRect",
    };
  });
}

function solveCycle(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const count = nodes.length;
  const nodeW = Math.min(2.6, Math.max(1.7, bounds.w * 0.22));
  const nodeH = Math.min(1.35, Math.max(0.9, bounds.h * 0.24));
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const rx = Math.max(0.8, bounds.w / 2 - nodeW / 2 - 0.15);
  const ry = Math.max(0.7, bounds.h / 2 - nodeH / 2 - 0.12);

  return nodes.map((input, idx) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
    const x = cx + rx * Math.cos(angle) - nodeW / 2;
    const y = cy + ry * Math.sin(angle) - nodeH / 2;
    return {
      input,
      name: `${prefix}node_${idx + 1}`,
      x,
      y,
      w: nodeW,
      h: nodeH,
      preset: "roundRect",
    };
  });
}

function solveHubSpoke(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const hubW = Math.min(3.15, Math.max(2.2, bounds.w * 0.265));
  const hubH = Math.min(1.72, Math.max(1.22, bounds.h * 0.32));
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;

  const placed: PlacedNode[] = [
    {
      input: nodes[0],
      name: `${prefix}node_1`,
      x: cx - hubW / 2,
      y: cy - hubH / 2,
      w: hubW,
      h: hubH,
      preset: "roundRect",
    },
  ];

  const spokes = nodes.slice(1);
  if (spokes.length === 0) return placed;

  const spokeW = Math.min(2.95, Math.max(1.9, bounds.w * 0.245));
  const spokeH = Math.min(1.24, Math.max(0.88, bounds.h * 0.23));
  const rx = Math.max(hubW / 2 + spokeW / 2 + 0.42, bounds.w / 2 - spokeW / 2 - 0.12);
  const ry = Math.max(hubH / 2 + spokeH / 2 + 0.32, bounds.h / 2 - spokeH / 2 - 0.08);

  spokes.forEach((input, idx) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * idx) / spokes.length;
    placed.push({
      input,
      name: `${prefix}node_${idx + 2}`,
      x: cx + rx * Math.cos(angle) - spokeW / 2,
      y: cy + ry * Math.sin(angle) - spokeH / 2,
      w: spokeW,
      h: spokeH,
      preset: "roundRect",
    });
  });

  return placed;
}

function solveMatrix2x2(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
): PlacedNode[] {
  const gapX = 0.36;
  const gapY = 0.32;
  const cellW = (bounds.w - gapX) / 2;
  const cellH = (bounds.h - gapY) / 2;

  const quadOrder: Array<"tl" | "tr" | "bl" | "br"> = ["tl", "tr", "bl", "br"];
  const slots: Record<"tl" | "tr" | "bl" | "br", { x: number; y: number }> = {
    tl: { x: bounds.x, y: bounds.y },
    tr: { x: bounds.x + cellW + gapX, y: bounds.y },
    bl: { x: bounds.x, y: bounds.y + cellH + gapY },
    br: { x: bounds.x + cellW + gapX, y: bounds.y + cellH + gapY },
  };

  return nodes.slice(0, 4).map((input, idx) => {
    const q = input.quadrant ?? quadOrder[idx];
    const pos = slots[q];
    return {
      input,
      name: `${prefix}node_${idx + 1}`,
      x: pos.x,
      y: pos.y,
      w: cellW,
      h: cellH,
      preset: "roundRect",
    };
  });
}

function solveSwimlane(
  nodes: DiagramNodeInput[],
  groups: DiagramGroupSpec[] | undefined,
  bounds: DiagramBounds,
  prefix: string,
  theme: ThemeTokens,
  shape?: ComboShapeLanguage,
  targetGroup = "nodes",
): { placed: PlacedNode[]; chrome: CompiledElement[] } {
  const byId = new Map(nodes.map((n, idx) => [n.id, { node: n, idx }]));
  const assigned = new Set<string>();
  const lanes: Array<{ id: string; label: string; style?: string; members: Array<{ node: DiagramNodeInput; idx: number }> }> = [];

  if (groups && groups.length > 0) {
    for (const g of groups) {
      const members: Array<{ node: DiagramNodeInput; idx: number }> = [];
      for (const nid of g.nodeIds) {
        const entry = byId.get(nid);
        if (entry && !assigned.has(nid)) {
          assigned.add(nid);
          members.push(entry);
        }
      }
      if (members.length > 0) {
        lanes.push({ id: g.id, label: g.label, style: g.style, members });
      }
    }
    const leftovers = nodes
      .map((node, idx) => ({ node, idx }))
      .filter((e) => !assigned.has(e.node.id));
    if (leftovers.length > 0) {
      lanes.push({ id: "other", label: "Other", members: leftovers });
    }
  } else {
    const distinctLayers = [...new Set(nodes.map((n) => n.layer ?? 0))].sort((a, b) => a - b);
    if (distinctLayers.length > 1) {
      for (const l of distinctLayers) {
        lanes.push({
          id: `lane_${l}`,
          label: `Lane ${l + 1}`,
          members: nodes.map((node, idx) => ({ node, idx })).filter((e) => (e.node.layer ?? 0) === l),
        });
      }
    } else {
      const perLane = Math.max(1, Math.ceil(nodes.length / Math.min(3, Math.max(2, Math.ceil(nodes.length / 2)))));
      for (let i = 0; i < nodes.length; i += perLane) {
        lanes.push({
          id: `lane_${lanes.length + 1}`,
          label: `Track ${lanes.length + 1}`,
          members: nodes.slice(i, i + perLane).map((node, offset) => ({ node, idx: i + offset })),
        });
      }
    }
  }

  const laneCount = Math.max(1, lanes.length);
  const gapY = 0.16;
  const laneH = (bounds.h - gapY * (laneCount - 1)) / laneCount;
  const headerW = Math.min(1.82, Math.max(1.22, bounds.w * 0.18));
  const contentX = bounds.x + headerW + 0.16;
  const contentW = Math.max(1.5, bounds.w - headerW - 0.3);
  const border = nodeBorderColor(theme, shape);
  const radius = shape?.cardRadiusIn ?? 0.083;

  const placed: PlacedNode[] = [];
  const chrome: CompiledElement[] = [];

  lanes.forEach((lane, li) => {
    const laneY = bounds.y + li * (laneH + gapY);
    const isAccent = lane.style === "accent";
    const isDark = lane.style === "dark";
    const bandFill = isDark
      ? "#1A1D24"
      : isAccent
        ? mixHex(theme.colors.surface, theme.colors.accent, 0.05)
        : mixHex(theme.colors.background, theme.colors.surface, 0.55);
    let hdrFill = isDark
      ? "#111214"
      : isAccent
        ? resolveAccessibleGraphicColor(theme.colors.accent, theme.colors.background, 3.0)
        : mixHex(theme.colors.surface, theme.colors.primary, 0.1);
    if (isAccent) {
      for (let step = 1; step <= 8 && contrastRatio("#FFFFFF", hdrFill) < 4.6; step += 1) {
        hdrFill = mixHex(hdrFill, "#111214", 0.12);
      }
    }
    const hdrText = resolveAccessibleTextColor(
      isDark || isAccent ? "#FFFFFF" : theme.colors.textPrimary,
      hdrFill,
      { minRatio: 4.5 },
    ).color;

    chrome.push(
      {
        kind: "rect",
        name: `${prefix}lane_${li + 1}_bg`,
        targetGroup,
        x: bounds.x,
        y: laneY,
        w: bounds.w,
        h: laneH,
        fill: bandFill,
        stroke: isAccent ? theme.colors.accent : border,
        strokeWidthPt: 0.75,
        radiusIn: radius,
      },
      {
        kind: "rect",
        name: `${prefix}lane_${li + 1}_hdr`,
        targetGroup,
        x: bounds.x,
        y: laneY,
        w: headerW,
        h: laneH,
        fill: hdrFill,
        stroke: isAccent ? theme.colors.accent : border,
        strokeWidthPt: 0.75,
        radiusIn: radius,
      },
      {
        kind: "text",
        name: `${prefix}lane_${li + 1}_lbl`,
        targetGroup,
        slotPath: `groups[${li}].label`,
        x: bounds.x + 0.08,
        y: laneY + 0.08,
        w: Math.max(0.5, headerW - 0.16),
        h: Math.max(0.35, laneH - 0.16),
        fontFace: theme.fontFamily,
        fontSizePt: 12.5,
        minFontSizePt: 10,
        color: hdrText,
        bgColor: hdrFill,
        bold: true,
        align: "center",
        valign: "middle",
        runs: [{ text: lane.label, bold: true }],
      },
    );

    const mCount = lane.members.length;
    const gapX = 0.72;
    const maxNodeW = (contentW - gapX * Math.max(0, mCount - 1)) / Math.max(1, mCount);
    const nodeW = Math.min(3.15, Math.max(1.25, maxNodeW));
    const totalRowW = mCount * nodeW + gapX * Math.max(0, mCount - 1);
    const rowStartX = contentX + Math.max(0, (contentW - totalRowW) / 2);
    const nodeH = Math.min(2.05, Math.max(0.75, laneH - 0.24));
    const nodeY = laneY + (laneH - nodeH) / 2;

    lane.members.forEach(({ node, idx }, mi) => {
      placed.push({
        input: node,
        name: `${prefix}node_${idx + 1}`,
        x: rowStartX + mi * (nodeW + gapX),
        y: nodeY,
        w: nodeW,
        h: nodeH,
        preset: "roundRect",
      });
    });
  });

  return { placed, chrome };
}

function solveFlywheel(
  nodes: DiagramNodeInput[],
  bounds: DiagramBounds,
  prefix: string,
  theme: ThemeTokens,
  targetGroup = "nodes",
): { placed: PlacedNode[]; chrome: CompiledElement[] } {
  const count = nodes.length;
  const nodeW = Math.min(2.55, Math.max(1.68, bounds.w * 0.22));
  const nodeH = Math.min(1.32, Math.max(0.88, bounds.h * 0.24));
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const rx = Math.max(0.85, bounds.w / 2 - nodeW / 2 - 0.16);
  const ry = Math.max(0.72, bounds.h / 2 - nodeH / 2 - 0.12);

  const placed: PlacedNode[] = nodes.map((input, idx) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
    return {
      input,
      name: `${prefix}node_${idx + 1}`,
      x: cx + rx * Math.cos(angle) - nodeW / 2,
      y: cy + ry * Math.sin(angle) - nodeH / 2,
      w: nodeW,
      h: nodeH,
      preset: "roundRect",
    };
  });

  const chrome: CompiledElement[] = [];
  const clearW = Math.max(0, (rx - nodeW / 2) * 2 - 0.42);
  const clearH = Math.max(0, (ry - nodeH / 2) * 2 - 0.36);
  const hubD = Math.min(1.65, clearW, clearH);
  if (hubD >= 0.72) {
    const ringFill = mixHex(theme.colors.surface, theme.colors.accent, 0.1);
    const ringStroke = resolveAccessibleGraphicColor(theme.colors.accent, theme.colors.background, 3.0);
    chrome.push({
      kind: "rect",
      name: `${prefix}flywheel_core`,
      targetGroup,
      x: cx - hubD / 2,
      y: cy - hubD / 2,
      w: hubD,
      h: hubD,
      fill: ringFill,
      stroke: ringStroke,
      strokeWidthPt: 1.5,
      shapePreset: "ellipse",
    });
  }

  return { placed, chrome };
}

/**
 * Solves non-overlapping node geometry and emits native PowerPoint shapes +
 * glued `<p:cxnSp>` connectors for all 10 diagram types.
 */
export function compileDiagramElements(input: DiagramCompileInput): CompiledElement[] {
  const prefix = input.prefix ?? `forma_${input.slideId}_`;
  const targetGroup = input.targetGroup ?? "nodes";
  const edgeGroup = input.targetGroup ? input.targetGroup : "edges";

  let placedNodes: PlacedNode[];
  const chromeElements: CompiledElement[] = [];
  let horizontalDag = false;
  const effectiveDiagramType: DiagramType =
    input.variant === "hub-and-spoke"
      ? "hub-spoke"
      : input.variant === "layered-stack"
        ? "layered-stack"
        : input.variant === "swimlane"
          ? "swimlane"
          : input.variant === "flywheel"
            ? "flywheel"
            : input.diagramType;

  const hasGroupZones =
    effectiveDiagramType !== "swimlane" &&
    Array.isArray(input.groups) &&
    input.groups.length > 0;
  const solveBounds: DiagramBounds = hasGroupZones
    ? {
        x: input.bounds.x + 0.14,
        y: input.bounds.y + 0.38,
        w: Math.max(2.0, input.bounds.w - 0.28),
        h: Math.max(1.5, input.bounds.h - 0.52),
      }
    : input.bounds;

  if (input.variant === "numbered-pillars") {
    placedNodes = solveNumberedPillars(input.nodes, solveBounds, prefix);
  } else switch (effectiveDiagramType) {
    case "swimlane": {
      const sl = solveSwimlane(
        input.nodes,
        input.groups,
        input.bounds,
        prefix,
        input.theme,
        input.shape,
        targetGroup,
      );
      placedNodes = sl.placed;
      chromeElements.push(...sl.chrome);
      horizontalDag = true;
      break;
    }
    case "flywheel": {
      const fw = solveFlywheel(input.nodes, solveBounds, prefix, input.theme, targetGroup);
      placedNodes = fw.placed;
      chromeElements.push(...fw.chrome);
      break;
    }
    case "chevron-process":
      placedNodes = solveFlowOrChevron(input.nodes, solveBounds, "roundRect", prefix);
      break;
    case "architecture": {
      const arch = solveArchitecture(input.nodes, input.edges, solveBounds, prefix);
      placedNodes = arch.placed;
      horizontalDag = arch.horizontalDag;
      break;
    }
    case "layered-stack":
      placedNodes = solveLayeredStack(input.nodes, solveBounds, prefix);
      break;
    case "funnel":
      placedNodes = solveFunnel(input.nodes, solveBounds, prefix);
      break;
    case "cycle":
      placedNodes = solveCycle(input.nodes, solveBounds, prefix);
      break;
    case "hub-spoke":
      placedNodes = solveHubSpoke(input.nodes, solveBounds, prefix);
      break;
    case "matrix2x2":
      placedNodes = solveMatrix2x2(input.nodes, solveBounds, prefix);
      break;
    case "flow":
    default:
      placedNodes = solveFlowOrChevron(input.nodes, solveBounds, "roundRect", prefix);
      break;
  }

  const elements: CompiledElement[] = [...chromeElements];
  const radius = input.shape?.cardRadiusIn ?? 0.083;
  const border = nodeBorderColor(input.theme, input.shape);
  const strokeW = input.shape?.borderWidthPt ?? 0.75;
  const nodeById = new Map<string, PlacedNode>();

  // Optional container group zones behind member nodes (for non-swimlane diagrams)
  if (hasGroupZones && input.groups) {
    const placedById = new Map(placedNodes.map((p) => [p.input.id, p]));
    input.groups.forEach((grp, gi) => {
      const members = grp.nodeIds
        .map((id) => placedById.get(id))
        .filter((p): p is PlacedNode => Boolean(p));
      if (members.length === 0) return;

      const minX = Math.max(input.bounds.x, Math.min(...members.map((m) => m.x)) - 0.1);
      const minY = Math.max(input.bounds.y, Math.min(...members.map((m) => m.y)) - 0.34);
      const maxR = Math.min(input.bounds.x + input.bounds.w, Math.max(...members.map((m) => m.x + m.w)) + 0.1);
      const maxB = Math.min(input.bounds.y + input.bounds.h, Math.max(...members.map((m) => m.y + m.h)) + 0.1);
      const gw = Math.max(0.6, maxR - minX);
      const gh = Math.max(0.5, maxB - minY);

      const gFill =
        grp.style === "dark"
          ? "#181B22"
          : grp.style === "accent"
            ? mixHex(input.theme.colors.background, input.theme.colors.accent, 0.06)
            : mixHex(input.theme.colors.background, input.theme.colors.surface, 0.5);
      const gStroke =
        grp.style === "accent"
          ? resolveAccessibleGraphicColor(input.theme.colors.accent, input.theme.colors.background, 3.0)
          : border;
      const lblColor = resolveAccessibleTextColor(
        grp.style === "dark" ? "#E2E8F0" : input.theme.colors.textMuted,
        gFill,
        { minRatio: 4.5 },
      ).color;

      elements.push(
        {
          kind: "rect",
          name: `${prefix}group_${gi + 1}_bg`,
          targetGroup,
          x: minX,
          y: minY,
          w: gw,
          h: gh,
          fill: gFill,
          stroke: gStroke,
          strokeWidthPt: 0.75,
          radiusIn: radius,
        },
        {
          kind: "text",
          name: `${prefix}group_${gi + 1}_lbl`,
          targetGroup,
          slotPath: `groups[${gi}].label`,
          x: minX + 0.08,
          y: minY + 0.04,
          w: Math.max(0.45, gw - 0.16),
          h: 0.26,
          fontFace: input.theme.fontFamilyMono ?? input.theme.fontFamily,
          fontSizePt: 10,
          minFontSizePt: 9,
          color: lblColor,
          bgColor: gFill,
          bold: true,
          runs: [{ text: grp.label.toUpperCase(), bold: true }],
        },
      );
    });
  }

  // Optional subtle cross-axis chrome for matrix2x2
  if (input.diagramType === "matrix2x2") {
    elements.push(
      {
        kind: "rect",
        name: `${prefix}matrix_v_axis`,
        targetGroup: "chrome",
        x: snap8pt(input.bounds.x + input.bounds.w / 2 - 0.015),
        y: input.bounds.y,
        w: 0.03,
        h: input.bounds.h,
        fill: border,
      },
      {
        kind: "rect",
        name: `${prefix}matrix_h_axis`,
        targetGroup: "chrome",
        x: input.bounds.x,
        y: snap8pt(input.bounds.y + input.bounds.h / 2 - 0.015),
        w: input.bounds.w,
        h: 0.03,
        fill: border,
      },
    );
  }

  placedNodes.forEach((node, idx) => {
    nodeById.set(node.input.id, node);
    const isHighlight = Boolean(node.input.highlight);
    const fill = isHighlight
      ? mixHex(input.theme.colors.surface, input.theme.colors.accent, 0.08)
      : input.theme.colors.surface;
    const stroke = isHighlight ? input.theme.colors.accent : border;

    const rectEl: CompiledRectElement = {
      kind: "rect",
      name: node.name,
      targetGroup,
      morphKey: node.input.morphKey,
      x: node.x,
      y: node.y,
      w: node.w,
      h: node.h,
      fill,
      stroke,
      strokeWidthPt: isHighlight ? 1.75 : strokeW,
      radiusIn: node.preset === "roundRect" ? radius : 0,
      shapePreset: node.preset,
    };
    elements.push(rectEl);

    if (input.diagramType === "chevron-process" || input.variant === "numbered-pillars") {
      elements.push({
        kind: "rect",
        name: `${prefix}node_bar_${idx + 1}`,
        targetGroup,
        x: node.x,
        y: node.y,
        w: node.w,
        h: input.shape?.accentBarHeightIn ?? 0.055,
        fill: isHighlight
          ? input.theme.colors.accent
          : resolveAccessibleGraphicColor(input.theme.colors.primary, fill, 3.0),
      });
    }

    const compact = node.h < 1.15;
    const hasBadge = Boolean(node.input.stepBadge && node.input.stepBadge.trim().length > 0);
    const hasIcon = Boolean(node.input.icon);
    const iconSize = compact ? 0.26 : 0.34;
    const textPadX = 0.09;

    if (hasBadge && !compact) {
      const badgeX = node.x + textPadX + 0.04;
      const badgeW = hasIcon
        ? Math.max(0.38, node.w - iconSize - textPadX - 0.24)
        : Math.max(0.5, node.w - textPadX * 2 - 0.08);
      elements.push({
        kind: "text",
        name: `${prefix}node_badge_${idx + 1}`,
        targetGroup,
        slotPath: `nodes[${idx}].stepBadge`,
        x: badgeX,
        y: node.y + 0.16,
        w: badgeW,
        h: 0.34,
        fontFace: input.theme.fontFamilyMono ?? input.theme.fontFamily,
        fontSizePt: 13,
        minFontSizePt: 10,
        color: resolveAccessibleGraphicColor(
          isHighlight ? input.theme.colors.accent : input.theme.colors.primary,
          fill,
          4.5,
        ),
        bgColor: fill,
        bold: true,
        align: "left",
        valign: "middle",
        runs: [{ text: node.input.stepBadge!, bold: true }],
      });
    }

    if (hasIcon) {
      const ico = resolveLucideIcon(node.input.icon);
      elements.push({
        kind: "svg",
        name: `${prefix}node_icon_${idx + 1}`,
        targetGroup,
        morphKey: node.input.morphKey ? `${node.input.morphKey}_icon` : undefined,
        x: compact ? node.x + textPadX : hasBadge ? node.x + node.w - iconSize - 0.14 : node.x + node.w / 2 - iconSize / 2,
        y: compact ? node.y + (node.h - iconSize) / 2 : node.y + 0.18,
        w: iconSize,
        h: iconSize,
        viewBox: 24,
        paths: ico.paths,
        color: resolveAccessibleGraphicColor(
          isHighlight ? input.theme.colors.accent : input.theme.colors.primary,
          fill,
          3.0,
        ),
        iconName: ico.name,
      });
    }

    const runs = [
      {
        text: node.input.label,
        bold: true,
        breakLine: Boolean(node.input.sublabel),
        color: input.theme.colors.textPrimary,
      },
      ...(node.input.sublabel
        ? [{ text: node.input.sublabel, color: input.theme.colors.textMuted }]
        : []),
    ];

    const topReserve = !compact && (hasIcon || hasBadge) ? 0.18 + Math.max(hasIcon ? iconSize : 0, hasBadge ? 0.34 : 0) + 0.1 : 0.08;
    const textX = compact && hasIcon ? node.x + textPadX + iconSize + 0.1 : node.x + textPadX;
    const textW =
      compact && hasIcon ? Math.max(0.6, node.w - textPadX * 2 - iconSize - 0.1) : node.w - textPadX * 2;
    const textY = node.y + topReserve;
    const textH = !compact && (hasIcon || hasBadge) ? Math.max(0.58, node.h - topReserve - 0.12) : Math.max(0.42, node.h - 0.16);

    elements.push({
      kind: "text",
      name: `${prefix}node_text_${idx + 1}`,
      targetGroup,
      slotPath: `nodes[${idx}].label`,
      morphKey: node.input.morphKey ? `${node.input.morphKey}_text` : undefined,
      x: textX,
      y: textY,
      w: textW,
      h: textH,
      fontFace: input.theme.fontFamily,
      fontSizePt: compact ? 14 : 16,
      minFontSizePt: 11,
      color: input.theme.colors.textPrimary,
      bgColor: fill,
      align: compact && hasIcon ? "left" : "center",
      valign: "middle",
      lineSpacingMultiple: 1.12,
      runs,
    });
  });

  // Auto-generate edges if omitted for directional diagram types
  let edges = input.edges;
  if (edges.length === 0 && input.nodes.length >= 2) {
    if (effectiveDiagramType === "hub-spoke") {
      edges = input.nodes.slice(1).map((n) => ({ from: input.nodes[0].id, to: n.id }));
    } else if (effectiveDiagramType !== "matrix2x2") {
      edges = input.nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: input.nodes[i + 1].id }));
      if ((effectiveDiagramType === "cycle" || effectiveDiagramType === "flywheel") && input.nodes.length > 2) {
        edges.push({ from: input.nodes[input.nodes.length - 1].id, to: input.nodes[0].id });
      }
    }
  }

  edges.forEach((edge, idx) => {
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) return;

    const sameBandY = Math.abs(fromNode.y - toNode.y) < Math.min(fromNode.h, toNode.h) * 0.45;
    const edgePreferH = effectiveDiagramType === "swimlane" ? sameBandY : horizontalDag;
    const edgePreferV = effectiveDiagramType === "swimlane" && !sameBandY;
    const sites = computeConnectionSites(fromNode, toNode, edgePreferH, edgePreferV);
    const conn: CompiledConnectorElement = {
      kind: "connector",
      name: `${prefix}edge_${idx + 1}`,
      targetGroup: edgeGroup,
      x: sites.x,
      y: sites.y,
      w: sites.w,
      h: sites.h,
      xEmu: sites.xEmu,
      yEmu: sites.yEmu,
      wEmu: sites.wEmu,
      hEmu: sites.hEmu,
      fromShapeName: fromNode.name,
      toShapeName: toNode.name,
      fromSite: sites.fromSite,
      toSite: sites.toSite,
      flipH: sites.flipH,
      flipV: sites.flipV,
      rot90: sites.rot90,
      route: sites.route,
      stroke: resolveAccessibleGraphicColor(
        input.theme.colors.primary,
        input.theme.colors.background,
        3.0,
      ),
      strokeWidthPt: input.shape?.connectorStrokePt ?? 2,
      arrowEnd: true,
      label: edge.label,
    };
    elements.push(conn);
  });

  return elements;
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

/**
 * Emits a true ECMA-376 PowerPoint glued connector (`<p:cxnSp>`) referencing
 * normalized `p:cNvPr/@id` values via `<a:stCxn>` and `<a:endCxn>`.
 */
export function buildGluedConnectorXml(
  conn: CompiledConnectorElement,
  spid: number,
  fromSpid: number,
  toSpid: number,
): string {
  const xEmu = conn.xEmu ?? Math.round(conn.x * EMU_PER_IN);
  const yEmu = conn.yEmu ?? Math.round(conn.y * EMU_PER_IN);
  const wEmu = conn.wEmu ?? Math.max(0, Math.round(conn.w * EMU_PER_IN));
  const hEmu = conn.hEmu ?? Math.max(0, Math.round(conn.h * EMU_PER_IN));
  const lnW = Math.round((conn.strokeWidthPt || 1.5) * 12700);
  const strokeHex = stripHash(conn.stroke);
  const tailEnd = conn.arrowEnd !== false ? '<a:tailEnd type="triangle" w="lg" len="lg"/>' : "";
  const flipAttrs = `${conn.rot90 ? ' rot="5400000"' : ""}${conn.flipH ? ' flipH="1"' : ""}${conn.flipV ? ' flipV="1"' : ""}`;
  const prst = conn.route === "elbow" ? "bentConnector3" : "straightConnector1";
  const boxX = conn.rot90 ? Math.round(xEmu + wEmu / 2 - hEmu / 2) : xEmu;
  const boxY = conn.rot90 ? Math.round(yEmu + hEmu / 2 - wEmu / 2) : yEmu;
  const boxW = conn.rot90 ? hEmu : wEmu;
  const boxH = conn.rot90 ? wEmu : hEmu;

  return (
    `<p:cxnSp>` +
    `<p:nvCxnSpPr>` +
    `<p:cNvPr id="${spid}" name="${escapeXmlAttr(conn.name)}"/>` +
    `<p:cNvCxnSpPr>` +
    `<a:stCxn id="${fromSpid}" idx="${conn.fromSite}"/>` +
    `<a:endCxn id="${toSpid}" idx="${conn.toSite}"/>` +
    `</p:cNvCxnSpPr>` +
    `<p:nvPr/>` +
    `</p:nvCxnSpPr>` +
    `<p:spPr>` +
    `<a:xfrm${flipAttrs}><a:off x="${boxX}" y="${boxY}"/><a:ext cx="${boxW}" cy="${boxH}"/></a:xfrm>` +
    `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>` +
    `<a:ln w="${lnW}"><a:solidFill><a:srgbClr val="${strokeHex}"/></a:solidFill>${tailEnd}</a:ln>` +
    `</p:spPr>` +
    `</p:cxnSp>`
  );
}
