import { getComboPreset } from "../combos/index.js";
import { lintSlide, type ContrastAdjustment, type LintError, type LintResult, type LintWarning } from "../linter.js";
import { resolveLucideIcon } from "../shapes/lucide.js";
import {
  ArchetypeSchema,
  DiagramTypeSchema,
  type Archetype,
  type DeckDocument,
  type NativeSlide,
} from "../schema.js";
import type { CompiledSlide } from "../archetypes.js";

const DIAGRAM_TYPE_SET = new Set<string>(DiagramTypeSchema.options);

interface ParsedFlowNode {
  id: string;
  label: string;
  sublabel?: string;
  icon?: string;
  highlight?: boolean;
}

interface ParsedFlowEdge {
  from: string;
  to: string;
}

/**
 * Expands concise `flowSpec` shorthand (e.g.
 * `"Assumptions [sliders] -> ARR Engine [calculator] => *Live Links* [link] -> Board Deck"`)
 * into normalized `{ nodes, edges }`. `=>` or `*Label*` highlights a node, `[icon]` binds an icon.
 */
export function parseFlowSpec(
  spec: string,
  diagramType?: string,
): { nodes: ParsedFlowNode[]; edges: ParsedFlowEdge[] } {
  const tokens = spec.split(/\s*(=>|->)\s*/);
  const nodes: ParsedFlowNode[] = [];
  const usedIds = new Map<string, number>();

  for (let i = 0; i < tokens.length; i += 2) {
    const rawSeg = (tokens[i] ?? "").trim();
    if (!rawSeg) continue;
    const prevArrow = i > 0 ? tokens[i - 1] : undefined;

    let highlight = prevArrow === "=>";
    let working = rawSeg;

    // Extract [icon]
    let icon: string | undefined;
    working = working.replace(/\s*\[([a-zA-Z0-9_-]+)\]\s*/g, (_m, iconName: string) => {
      icon = resolveLucideIcon(iconName).name;
      return " ";
    });

    // Optional *Label* emphasis
    if (/\*[^*]+\*/.test(working)) {
      highlight = true;
      working = working.replace(/\*([^*]+)\*/g, "$1");
    }

    // Optional "| sublabel"
    const [rawLabel, rawSub] = working.split("|").map((p) => p.trim());
    const label = rawLabel || `Step ${nodes.length + 1}`;
    const sublabel = rawSub && rawSub.length > 0 ? rawSub : undefined;

    const baseSlug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || `n${nodes.length + 1}`;
    const seenCount = usedIds.get(baseSlug) ?? 0;
    usedIds.set(baseSlug, seenCount + 1);
    const id = seenCount === 0 ? baseSlug : `${baseSlug}_${seenCount + 1}`;

    nodes.push({
      id,
      label,
      ...(sublabel ? { sublabel } : {}),
      ...(icon ? { icon } : {}),
      ...(highlight ? { highlight: true } : {}),
    });
  }

  const edges: ParsedFlowEdge[] = [];
  if (nodes.length >= 2) {
    if (diagramType === "hub-spoke") {
      for (let i = 1; i < nodes.length; i += 1) {
        edges.push({ from: nodes[0].id, to: nodes[i].id });
      }
    } else {
      for (let i = 0; i < nodes.length - 1; i += 1) {
        edges.push({ from: nodes[i].id, to: nodes[i + 1].id });
      }
      if ((diagramType === "cycle" || diagramType === "flywheel") && nodes.length > 2) {
        edges.push({ from: nodes[nodes.length - 1].id, to: nodes[0].id });
      }
    }
  }

  return { nodes, edges };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Normalizes common LLM alias drift (e.g. title/header -> heading, bullets/points -> items,
 * kpi -> cards, layout -> archetype, fuzzy icon names) before Zod validation.
 */
const ARCHETYPE_LIST = ArchetypeSchema.options.join(" | ");

function snapBentoColSpan(raw: unknown): 3 | 4 | 6 | 8 | 12 {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return 6;
  const choices = [3, 4, 6, 8, 12] as const;
  let best: 3 | 4 | 6 | 8 | 12 = 6;
  let bestDist = Infinity;
  for (const c of choices) {
    const d = Math.abs(n - c);
    if (d < bestDist || (d === bestDist && c > best)) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}

export function normalizeSlideInput(raw: Record<string, unknown>): {
  archetype: Archetype;
  slots: Record<string, unknown>;
  subheadline?: string;
  sourceFootnote?: string;
  cardStyle?: "cards" | "hairline" | "borderless";
  surfaceMode?: "light" | "dark";
  variant?: string;
  motion?: Record<string, unknown>;
  morphFrom?: string;
  id?: string;
  afterSlideId?: string;
  dryRun?: boolean;
} {
  const input = { ...raw };
  let rawArch =
    typeof input.archetype === "string"
      ? input.archetype
      : typeof input.layout === "string"
        ? input.layout
        : "two-column";

  const rawSlots: Record<string, unknown> = isRecord(input.slots)
    ? { ...input.slots }
    : {};

  // Allow flat slide inputs where fields were placed at top-level instead of inside `slots`
  for (const key of [
    "eyebrow",
    "kicker",
    "heading",
    "title",
    "header",
    "subtitle",
    "footer",
    "items",
    "bullets",
    "points",
    "left",
    "right",
    "cards",
    "kpi",
    "kpis",
    "metrics",
    "columns",
    "rows",
    "highlightColumn",
    "highlight",
    "milestones",
    "steps",
    "phases",
    "chart",
    "takeaways",
    "quote",
    "attribution",
    "role",
    "blocks",
    "diagramType",
    "nodes",
    "edges",
    "caption",
    "variant",
    "heroStats",
    "heroVisual",
    "heroMetrics",
    "subheadline",
    "sourceFootnote",
    "cardStyle",
    "surfaceMode",
  ]) {
    if (key in input && !(key in rawSlots)) {
      rawSlots[key] = input[key];
    }
  }

  if (!rawSlots.eyebrow && typeof rawSlots.kicker === "string") {
    rawSlots.eyebrow = rawSlots.kicker;
  }
  delete rawSlots.kicker;

  const lowerArch = rawArch.trim().toLowerCase();
  if (DIAGRAM_TYPE_SET.has(lowerArch)) {
    rawArch = "diagram";
    if (!rawSlots.diagramType) rawSlots.diagramType = lowerArch;
  } else if (lowerArch === "bento-grid" || lowerArch === "grid") {
    rawArch = "bento";
  } else if (lowerArch === "kpi" || lowerArch === "kpis" || lowerArch === "metrics") {
    rawArch = "metric-cards";
  } else if (lowerArch === "bullets" || lowerArch === "split") {
    rawArch = "two-column";
  } else if (lowerArch === "table") {
    rawArch = "comparison";
  }

  const parsedArch = ArchetypeSchema.safeParse(rawArch);
  if (!parsedArch.success) {
    throw new Error(
      `Invalid archetype "${rawArch}". Valid archetypes: ${ARCHETYPE_LIST}. For tables use "comparison".`,
    );
  }
  const archetype = parsedArch.data;

  // Heading / title alias normalization
  if (archetype !== "title" && archetype !== "quote") {
    if (!rawSlots.heading) {
      if (typeof rawSlots.title === "string") {
        rawSlots.heading = rawSlots.title;
        delete rawSlots.title;
      } else if (typeof rawSlots.header === "string") {
        rawSlots.heading = rawSlots.header;
        delete rawSlots.header;
      } else {
        rawSlots.heading = "Slide Overview";
      }
    }
  }

  if (archetype === "title") {
    if (!rawSlots.title && typeof rawSlots.heading === "string") {
      rawSlots.title = rawSlots.heading;
      delete rawSlots.heading;
    }
  }

  if (archetype === "agenda") {
    const srcItems = rawSlots.items ?? rawSlots.bullets ?? rawSlots.points;
    if (Array.isArray(srcItems)) {
      rawSlots.items = srcItems.map((it) => {
        if (typeof it === "string") return { title: it };
        if (isRecord(it)) {
          return {
            ...(typeof it.number === "string" ? { number: it.number } : {}),
            title: String(it.title ?? it.label ?? it.name ?? "Item"),
            ...(it.description || it.body ? { description: String(it.description ?? it.body) } : {}),
          };
        }
        return { title: String(it) };
      });
      delete rawSlots.bullets;
      delete rawSlots.points;
    }
  }

  if (archetype === "two-column") {
    if (!rawSlots.left && !rawSlots.right && Array.isArray(rawSlots.bullets ?? rawSlots.points)) {
      const all = (rawSlots.bullets ?? rawSlots.points) as string[];
      const mid = Math.ceil(all.length / 2);
      rawSlots.left = { bullets: all.slice(0, mid) };
      rawSlots.right = { bullets: all.slice(mid) };
    }
    for (const side of ["left", "right"] as const) {
      const col = rawSlots[side];
      if (typeof col === "string") {
        rawSlots[side] = { body: col };
      } else if (isRecord(col)) {
        const next = { ...col };
        if (!next.title && typeof next.header === "string") next.title = next.header;
        if (!next.bullets && Array.isArray(next.points)) next.bullets = next.points;
        if (!next.bullets && Array.isArray(next.items)) next.bullets = next.items;
        delete next.header;
        delete next.points;
        delete next.items;
        rawSlots[side] = next;
      }
    }
  }

  if (archetype === "metric-cards") {
    const srcCards = rawSlots.cards ?? rawSlots.kpi ?? rawSlots.kpis ?? rawSlots.metrics;
    if (Array.isArray(srcCards)) {
      rawSlots.cards = srcCards.map((c) => {
        if (!isRecord(c)) return { label: "Metric", value: String(c) };
        const d = c.delta ?? c.change ?? c.detail ?? c.sublabel;
        return {
          label: String(c.label ?? c.name ?? c.title ?? "Metric"),
          value: String(c.value ?? c.metric ?? c.stat ?? "—"),
          ...(d ? { delta: String(d) } : {}),
        };
      });
      delete rawSlots.kpi;
      delete rawSlots.kpis;
      delete rawSlots.metrics;
    }
  }

  if (archetype === "comparison") {
    if (rawSlots.highlightColumn === undefined && rawSlots.highlight !== undefined) {
      rawSlots.highlightColumn = rawSlots.highlight;
    }
    delete rawSlots.highlight;
    if (Array.isArray(rawSlots.rows)) {
      rawSlots.rows = (rawSlots.rows as unknown[]).map((r, idx) => {
        if (Array.isArray(r)) {
          return {
            label: String(r[0] ?? `Row ${idx + 1}`),
            values: r.slice(1).map((v) => String(v ?? "")),
          };
        }
        if (isRecord(r)) {
          const vals = Array.isArray(r.values)
            ? r.values.map((v) => String(v ?? ""))
            : Array.isArray(r.cols)
              ? (r.cols as unknown[]).map((v) => String(v ?? ""))
              : undefined;
          return {
            label: String(r.label ?? r.name ?? r.metric ?? r.criteria ?? `Row ${idx + 1}`),
            ...(vals ? { values: vals } : {}),
          };
        }
        return { label: String(r), values: [] };
      });
    }
  }

  if (archetype === "timeline") {
    const src = rawSlots.milestones ?? rawSlots.steps ?? rawSlots.phases ?? rawSlots.items;
    if (Array.isArray(src)) {
      rawSlots.milestones = src.map((m, idx) => {
        if (typeof m === "string") return { date: `Step ${idx + 1}`, title: m };
        if (!isRecord(m)) return { date: `Step ${idx + 1}`, title: String(m) };
        return {
          date: String(m.date ?? m.phase ?? m.when ?? `Step ${idx + 1}`),
          title: String(m.title ?? m.label ?? m.name ?? "Milestone"),
          ...(m.description ?? m.body ? { description: String(m.description ?? m.body) } : {}),
        };
      });
      delete rawSlots.steps;
      delete rawSlots.phases;
    }
  }

  if (archetype === "chart-takeaway") {
    if (!rawSlots.takeaways && Array.isArray(rawSlots.bullets ?? rawSlots.points)) {
      rawSlots.takeaways = rawSlots.bullets ?? rawSlots.points;
      delete rawSlots.bullets;
      delete rawSlots.points;
    }
  }

  if (archetype === "diagram") {
    if (!rawSlots.diagramType && typeof rawSlots.type === "string") {
      rawSlots.diagramType = rawSlots.type;
      delete rawSlots.type;
    }
    const dtype = String(rawSlots.diagramType ?? "flow");
    if (typeof rawSlots.flowSpec === "string" && (!Array.isArray(rawSlots.nodes) || rawSlots.nodes.length === 0)) {
      const parsed = parseFlowSpec(rawSlots.flowSpec, dtype);
      rawSlots.nodes = parsed.nodes;
      if (!Array.isArray(rawSlots.edges) && parsed.edges.length > 0) {
        rawSlots.edges = parsed.edges;
      }
    }
    const rawNodes = rawSlots.nodes ?? rawSlots.steps ?? rawSlots.items;
    if (Array.isArray(rawNodes)) {
      rawSlots.nodes = rawNodes.map((n, idx) => {
        if (typeof n === "string") {
          return { id: `n${idx + 1}`, label: n };
        }
        if (!isRecord(n)) return { id: `n${idx + 1}`, label: String(n) };
        return {
          ...n,
          id: String(n.id ?? `n${idx + 1}`),
          label: String(n.label ?? n.title ?? n.name ?? `Node ${idx + 1}`),
          ...(n.sublabel || n.description ? { sublabel: String(n.sublabel ?? n.description) } : {}),
          ...(typeof n.icon === "string" ? { icon: resolveLucideIcon(n.icon).name } : {}),
        };
      });
      delete rawSlots.steps;
    }
    const rawEdges = rawSlots.edges ?? rawSlots.connections ?? rawSlots.links;
    if (Array.isArray(rawEdges)) {
      rawSlots.edges = rawEdges;
      delete rawSlots.connections;
      delete rawSlots.links;
    } else if (Array.isArray(rawSlots.nodes) && rawSlots.nodes.length >= 2) {
      const nodes = rawSlots.nodes as Array<{ id: string }>;
      if (dtype === "hub-spoke") {
        rawSlots.edges = nodes.slice(1).map((n) => ({ from: nodes[0].id, to: n.id }));
      } else {
        const edges = nodes.slice(0, -1).map((n, idx) => ({ from: n.id, to: nodes[idx + 1].id }));
        if ((dtype === "cycle" || dtype === "flywheel") && nodes.length > 2) {
          edges.push({ from: nodes[nodes.length - 1].id, to: nodes[0].id });
        }
        rawSlots.edges = edges;
      }
    }
  }

  if (archetype === "bento" || archetype === "canvas") {
    const rawBlocks = rawSlots.blocks ?? rawSlots.cards ?? rawSlots.items;
    if (Array.isArray(rawBlocks)) {
      rawSlots.blocks = rawBlocks.map((b) => {
        if (!isRecord(b)) {
          return archetype === "canvas"
            ? { col: 1, row: 1, colSpan: 6, rowSpan: 2, kind: "callout", body: String(b) }
            : { colSpan: 6, rowSpan: 1, kind: "callout", body: String(b) };
        }
        const next: Record<string, unknown> = { ...b };
        if (!next.kind && isRecord(next.chart)) next.kind = "chart";
        if (!next.kind && (typeof next.flowSpec === "string" || Array.isArray(next.nodes))) next.kind = "diagram";
        if (!next.kind && Array.isArray(next.layers)) next.kind = "vector";
        if (!next.kind && typeof next.type === "string") next.kind = next.type;
        if (!next.kind && typeof next.dataLink === "string") next.kind = "chart";
        if (next.kind === "progressbar" || next.kind === "progress") next.kind = "progress-bar";
        if (next.kind === "statrow" || next.kind === "stats") next.kind = "stat-row";
        if (next.kind === "rule") next.kind = "divider";
        if (next.kind === "badge") next.kind = "pill";
        if (next.kind === "img") next.kind = "image";
        if (Array.isArray(next.viewBox) && next.viewBox.length >= 2) {
          next.viewBoxW = Number(next.viewBox[0]) || 24;
          next.viewBoxH = Number(next.viewBox[1]) || 24;
          delete next.viewBox;
        } else if (isRecord(next.viewBox)) {
          if (typeof next.viewBox.w === "number") next.viewBoxW = next.viewBox.w;
          if (typeof next.viewBox.h === "number") next.viewBoxH = next.viewBox.h;
          delete next.viewBox;
        }
        if (next.kind === "diagram" && typeof next.flowSpec === "string" && (!Array.isArray(next.nodes) || next.nodes.length === 0)) {
          const dtype = typeof next.diagramType === "string" ? next.diagramType : "flow";
          const parsed = parseFlowSpec(next.flowSpec, dtype);
          next.nodes = parsed.nodes;
          if (!Array.isArray(next.edges) && parsed.edges.length > 0) {
            next.edges = parsed.edges;
          }
        }
        if (next.kind === "chart" && !isRecord(next.chart) && typeof next.dataLink === "string") {
          next.chart = {
            type: typeof next.chartType === "string" ? next.chartType : "bar",
            ...(typeof next.title === "string" ? { title: next.title } : {}),
            dataLink: next.dataLink,
          };
        }
        if (!next.items && Array.isArray(next.bullets)) next.items = next.bullets;
        if (!next.items && Array.isArray(next.points)) next.items = next.points;
        if (!next.delta && typeof next.detail === "string") next.delta = next.detail;
        if (typeof next.icon === "string") next.icon = resolveLucideIcon(next.icon).name;
        if (archetype === "canvas") {
          if (Array.isArray(next.rows)) {
            next.rows = (next.rows as unknown[]).map((r, idx) => {
              if (Array.isArray(r)) {
                return {
                  label: String(r[0] ?? `Row ${idx + 1}`),
                  values: r.slice(1).map((v) => String(v ?? "")),
                };
              }
              return r;
            });
          }
          delete next.type;
          delete next.bullets;
          delete next.points;
          return next;
        }
        if (next.colSpan !== undefined) next.colSpan = snapBentoColSpan(next.colSpan);
        else if (typeof next.span === "number") next.colSpan = snapBentoColSpan(next.span);
        if (!next.title && typeof next.heading === "string") next.title = next.heading;
        if (next.kind === "metric") {
          if (!next.label && typeof next.title === "string") next.label = next.title;
          if (!next.value && typeof next.body === "string") next.value = next.body;
          if (!next.delta && (typeof next.detail === "string" || typeof next.sublabel === "string")) {
            next.delta = String(next.detail ?? next.sublabel);
          }
        }
        if (Array.isArray(next.nodes)) {
          next.nodes = (next.nodes as Array<Record<string, unknown>>).map((n, idx) => ({
            ...n,
            id: String(n.id ?? `bn${idx + 1}`),
            label: String(n.label ?? n.title ?? `Step ${idx + 1}`),
            ...(typeof n.icon === "string" ? { icon: resolveLucideIcon(n.icon).name } : {}),
          }));
        }
        delete next.type;
        delete next.span;
        delete next.bullets;
        delete next.points;
        return next;
      });
    }
  }

  let normalizedMotion: Record<string, unknown> | undefined;
  if (isRecord(input.motion)) {
    normalizedMotion = { ...input.motion };
    if (Array.isArray(normalizedMotion.steps)) {
      normalizedMotion.steps = normalizedMotion.steps.map((s) => {
        if (!isRecord(s)) return s;
        const copy = { ...s };
        if (copy.preset === "dim_others") copy.preset = "dim-others";
        return copy;
      });
    }
  }

  const subheadline =
    typeof input.subheadline === "string"
      ? input.subheadline
      : typeof rawSlots.subheadline === "string"
        ? rawSlots.subheadline
        : undefined;
  const sourceFootnote =
    typeof input.sourceFootnote === "string"
      ? input.sourceFootnote
      : typeof rawSlots.sourceFootnote === "string"
        ? rawSlots.sourceFootnote
        : undefined;
  const rawCardStyle = input.cardStyle ?? rawSlots.cardStyle;
  const cardStyle =
    rawCardStyle === "cards" || rawCardStyle === "hairline" || rawCardStyle === "borderless"
      ? rawCardStyle
      : undefined;
  const rawSurfaceMode = input.surfaceMode ?? rawSlots.surfaceMode;
  const surfaceMode =
    rawSurfaceMode === "light" || rawSurfaceMode === "dark" ? rawSurfaceMode : undefined;
  const variant =
    typeof input.variant === "string"
      ? input.variant
      : typeof rawSlots.variant === "string"
        ? rawSlots.variant
        : undefined;

  return {
    archetype,
    slots: rawSlots,
    ...(subheadline !== undefined ? { subheadline } : {}),
    ...(sourceFootnote !== undefined ? { sourceFootnote } : {}),
    ...(cardStyle !== undefined ? { cardStyle } : {}),
    ...(surfaceMode !== undefined ? { surfaceMode } : {}),
    ...(variant !== undefined ? { variant } : {}),
    ...(normalizedMotion ? { motion: normalizedMotion } : {}),
    ...(typeof input.morphFrom === "string" ? { morphFrom: input.morphFrom } : {}),
    ...(typeof input.id === "string" ? { id: input.id } : {}),
    ...(typeof input.afterSlideId === "string" ? { afterSlideId: input.afterSlideId } : {}),
    ...(typeof input.dryRun === "boolean" ? { dryRun: input.dryRun } : {}),
  };
}

function nextContinuationId(slide: NativeSlide, deck: DeckDocument): string | undefined {
  const base = slide.autoHealedFrom ?? slide.id;
  const suffixes = ["b", "c", "d", "e", "f", "g", "h"];
  for (const suffix of suffixes) {
    const candidate = `${base}${suffix}`;
    if (!deck.slides.some((s) => s.id === candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function splitOverflowingSlide(
  slide: NativeSlide,
  deck: DeckDocument,
  keepRatio = 0.5,
): { continuation?: NativeSlide; reason?: string } {
  const contId = nextContinuationId(slide, deck);
  if (!contId) return {};

  if (slide.archetype === "two-column") {
    const slots = slide.slots as {
      heading: string;
      left: { title?: string; body?: string; bullets?: string[] };
      right: { title?: string; body?: string; bullets?: string[] };
    };
    const leftBullets = slots.left.bullets ?? (slots.left.body ? splitSentences(slots.left.body) : []);
    const rightBullets = slots.right.bullets ?? (slots.right.body ? splitSentences(slots.right.body) : []);
    if (leftBullets.length <= 2 && rightBullets.length <= 2) return {};

    const keepLeft = Math.max(1, Math.min(leftBullets.length, Math.ceil(leftBullets.length * keepRatio)));
    const keepRight = Math.max(1, Math.min(rightBullets.length, Math.ceil(rightBullets.length * keepRatio)));
    const overflowLeft = leftBullets.slice(keepLeft);
    const overflowRight = rightBullets.slice(keepRight);
    if (overflowLeft.length === 0 && overflowRight.length === 0) return {};

    slide.slots = {
      heading: slots.heading,
      left: {
        ...(slots.left.title ? { title: slots.left.title } : {}),
        ...(slots.left.bullets ? { bullets: leftBullets.slice(0, keepLeft) } : { body: leftBullets.slice(0, keepLeft).join(" ") }),
      },
      right: {
        ...(slots.right.title ? { title: slots.right.title } : {}),
        ...(slots.right.bullets ? { bullets: rightBullets.slice(0, keepRight) } : { body: rightBullets.slice(0, keepRight).join(" ") }),
      },
    };

    const continuation: NativeSlide = {
      id: contId,
      mode: "native",
      lockedByHuman: false,
      archetype: "two-column",
      combo: slide.combo,
      autoHealedFrom: slide.autoHealedFrom ?? slide.id,
      layoutHints: slide.layoutHints ? { ...slide.layoutHints } : undefined,
      slots: {
        heading: `${slots.heading.replace(/ \(cont\.\)$/, "")} (cont.)`,
        left: {
          ...(slots.left.title ? { title: slots.left.title } : {}),
          ...(overflowLeft.length > 0
            ? slots.left.bullets
              ? { bullets: overflowLeft }
              : { body: overflowLeft.join(" ") }
            : { body: "Continued from previous slide." }),
        },
        right: {
          ...(slots.right.title ? { title: slots.right.title } : {}),
          ...(overflowRight.length > 0
            ? slots.right.bullets
              ? { bullets: overflowRight }
              : { body: overflowRight.join(" ") }
            : { body: "Continued from previous slide." }),
        },
      },
    };
    return { continuation, reason: `Auto-healed >35% overflow by splitting onto ${contId}` };
  }

  if (slide.archetype === "agenda") {
    const slots = slide.slots as { heading: string; items: Array<{ number?: string; title: string; description?: string }> };
    if (slots.items.length < 4) return {};
    const mid = Math.ceil(slots.items.length / 2);
    const tail = slots.items.slice(mid);
    if (tail.length < 2) return {};
    slide.slots = { heading: slots.heading, items: slots.items.slice(0, mid) };
    return {
      continuation: {
        id: contId,
        mode: "native",
        lockedByHuman: false,
        archetype: "agenda",
        combo: slide.combo,
        autoHealedFrom: slide.id,
        slots: { heading: `${slots.heading} (cont.)`, items: tail },
      },
      reason: `Auto-healed overflow by splitting agenda items onto ${contId}`,
    };
  }

  if (slide.archetype === "bento") {
    const slots = slide.slots as { heading: string; blocks: Array<Record<string, unknown>> };
    if (slots.blocks.length < 3) return {};
    const mid = Math.ceil(slots.blocks.length / 2);
    const tail = slots.blocks.slice(mid);
    slide.slots = { heading: slots.heading, blocks: slots.blocks.slice(0, mid) };
    return {
      continuation: {
        id: contId,
        mode: "native",
        lockedByHuman: false,
        archetype: "bento",
        combo: slide.combo,
        autoHealedFrom: slide.id,
        slots: { heading: `${slots.heading} (cont.)`, blocks: tail },
      },
      reason: `Auto-healed overflow by splitting Bento blocks onto ${contId}`,
    };
  }

  return {};
}

function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts;
  const words = text.split(/\s+/).filter(Boolean);
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")].filter(Boolean);
}

/**
 * Deterministic 4-Stage Auto-Heal across unlocked native slides (< 30 ms):
 * Stage 1: Step font down to `bodyMin` + tighten line spacing
 * Stage 2: Tighten internal card/text padding
 * Stage 3: Rebalance column/bento spans
 * Stage 4: Split >35% overflow onto `sXXb` continuation slide with a non-blocking warning
 */
export function autoHealDeck(
  deck: DeckDocument,
  options?: { fontsDir?: string; suppressLinkPlaceholders?: boolean; autoHealContrast?: boolean },
): { healCount: number; warnings: LintWarning[]; lint: LintResult } {
  const warnings: LintWarning[] = [];
  const finalErrors: LintError[] = [];
  const contrastAdjustments: ContrastAdjustment[] = [];
  const lintNow = (target: NativeSlide, slideIndex: number) => {
    const res = lintSlide(target, deck, { ...options, slideIndex, autoHealContrast: options?.autoHealContrast ?? true });
    contrastAdjustments.push(...res.contrastAdjustments);
    return res;
  };
  const compiledSlides = new Map<string, CompiledSlide>();
  let healCount = 0;
  const combo = getComboPreset(deck.combo);
  const bodyMin = Math.max(12, deck.theme.typeScalePt.bodyMin ?? combo.theme.typeScalePt.bodyMin);

  let idx = 0;
  while (idx < deck.slides.length) {
    const slideIndex = idx;
    const slide = deck.slides[idx];
    idx++;
    if (slide.mode !== "native") continue;
    if (slide.lockedByHuman) {
      const lockedRes = lintNow(slide, slideIndex);
      finalErrors.push(...lockedRes.errors);
      warnings.push(...lockedRes.warnings);
      compiledSlides.set(slide.id, lockedRes.compiled);
      continue;
    }

    let res = lintNow(slide, slideIndex);
    const hasOverflow = () =>
      res.errors.some((e) => e.maxLines !== undefined || e.reason.includes("overflow"));

    if (!hasOverflow()) {
      finalErrors.push(...res.errors);
      warnings.push(...res.warnings);
      compiledSlides.set(slide.id, res.compiled);
      continue;
    }

    // Stage 1: step font down to bodyMin & tighten line spacing
    slide.layoutHints = {
      ...(slide.layoutHints ?? {}),
      fontPt: Math.min(bodyMin, Math.max(12, deck.theme.typeScalePt.bodyMin - 2)),
      lineSpacing: 1.06,
    };
    res = lintNow(slide, slideIndex);
    if (!hasOverflow()) {
      healCount++;
      warnings.push({
        slideId: slide.id,
        slot: "auto-heal",
        message: `Stage 1 Auto-Heal: stepped body font to ${slide.layoutHints.fontPt}pt`,
      });
      finalErrors.push(...res.errors);
      warnings.push(...res.warnings);
      compiledSlides.set(slide.id, res.compiled);
      continue;
    }

    // Stage 2: tighten internal padding
    slide.layoutHints = {
      ...slide.layoutHints,
      padTight: true,
      fontPt: Math.max(11, (slide.layoutHints.fontPt ?? bodyMin) - 1),
      lineSpacing: 1.02,
    };
    res = lintNow(slide, slideIndex);
    if (!hasOverflow()) {
      healCount++;
      warnings.push({
        slideId: slide.id,
        slot: "auto-heal",
        message: "Stage 2 Auto-Heal: tightened card padding and line height",
      });
      finalErrors.push(...res.errors);
      warnings.push(...res.warnings);
      compiledSlides.set(slide.id, res.compiled);
      continue;
    }

    // Stage 3: rebalance column/bento spans
    if (slide.archetype === "two-column") {
      const leftErr = res.errors.find((e) => e.slot.startsWith("left"));
      const rightErr = res.errors.find((e) => e.slot.startsWith("right"));
      if (leftErr && !rightErr) {
        slide.layoutHints.leftWidthRatio = 0.65;
      } else if (rightErr && !leftErr) {
        slide.layoutHints.leftWidthRatio = 0.35;
      }
      res = lintNow(slide, slideIndex);
      if (!hasOverflow()) {
        healCount++;
        warnings.push({
          slideId: slide.id,
          slot: "auto-heal",
          message: `Stage 3 Auto-Heal: rebalanced column ratio to ${Math.round((slide.layoutHints.leftWidthRatio ?? 0.5) * 100)}/${Math.round((1 - (slide.layoutHints.leftWidthRatio ?? 0.5)) * 100)}`,
        });
        finalErrors.push(...res.errors);
        warnings.push(...res.warnings);
        compiledSlides.set(slide.id, res.compiled);
        continue;
      }
    } else if (slide.archetype === "bento") {
      const slots = slide.slots as { heading: string; blocks: Array<Record<string, unknown>> };
      let expanded = false;
      for (const blk of slots.blocks) {
        const span = Number(blk.colSpan ?? 6);
        if (span < 12) {
          blk.colSpan = span <= 4 ? 6 : span === 6 ? 8 : 12;
          blk.rowSpan = 2;
          expanded = true;
        }
      }
      if (expanded) {
        res = lintNow(slide, slideIndex);
        if (!hasOverflow()) {
          healCount++;
          warnings.push({
            slideId: slide.id,
            slot: "auto-heal",
            message: "Stage 3 Auto-Heal: expanded Bento block spans",
          });
          finalErrors.push(...res.errors);
          warnings.push(...res.warnings);
          compiledSlides.set(slide.id, res.compiled);
          continue;
        }
      }
    }

    // Stage 4: split >35% overflow onto continuation slide sXXb (re-balancing ratio if needed for wider fonts like Inter)
    const originalSlots = structuredClone(slide.slots);
    let split = splitOverflowingSlide(slide, deck, 0.5);
    if (split.continuation) {
      res = lintNow(slide, slideIndex);
      for (const ratio of [0.38, 0.28, 0.2]) {
        if (!hasOverflow()) break;
        slide.slots = structuredClone(originalSlots);
        split = splitOverflowingSlide(slide, deck, ratio);
        if (!split.continuation) break;
        res = lintNow(slide, slideIndex);
      }
      if (split.continuation) {
        deck.slides.splice(idx, 0, split.continuation);
        healCount++;
        warnings.push({
          slideId: slide.id,
          slot: "auto-heal",
          message: split.reason ?? `Stage 4 Auto-Heal: split overflow onto ${split.continuation.id}`,
        });
      }
    }
    finalErrors.push(...res.errors);
    warnings.push(...res.warnings);
    compiledSlides.set(slide.id, res.compiled);
  }

  const lint: LintResult = {
    ok: finalErrors.length === 0,
    errors: finalErrors,
    warnings,
    compiledSlides,
    contrastAdjustments,
  };

  return { healCount, warnings, lint };
}
