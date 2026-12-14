import { createHash } from "node:crypto";
import type { DeckDocument } from "../slides/schema.js";
import { colIndexToLetter, normalizeRangeRef, parseCellRef } from "../sheets/a1.js";
import { EXCEL_ERRORS, type CellValue, type EvaluatedCells } from "../sheets/commands.js";
import type { FormatType, LinkConsumer, LinkEntry, ProjectManifest, ScalarLink, SeriesLink } from "./project.js";

/**
 * `forma.links` — the verified data bus between Forma Sheets and Forma Slides.
 *
 * Two rules drive everything here:
 *
 *  1. **Numbers are never copied by hand.** A Slides slot binds to a link key
 *     (`{{links.q4_arr}}` or `dataLink: "arr_by_quarter"`) and the value is
 *     resolved from the verified registry at compile time.
 *  2. **Locked slides are never mutated.** Resolution skips `lockedByHuman` and
 *     `passthrough` slides entirely and reports them as stale consumers instead,
 *     so a sync can never rewrite bytes a human owns.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export type LinkRegistry = Record<string, LinkEntry>;

export interface ResolvedLinkRef {
  slideId: string;
  slot: string;
  key: string;
  kind: "scalar" | "series";
}

export interface UnresolvedLinkRef {
  slideId: string;
  slot: string;
  key: string;
  reason: string;
}

export interface StaleLockedConsumer {
  linkKey: string;
  slideId: string;
  slot: string;
  /** What the locked slide currently displays, when it can be read. */
  displayedValue?: string;
  /** The verified value the link now holds. */
  currentValue: string;
  message: string;
}

export interface LinkResolutionReport {
  resolved: ResolvedLinkRef[];
  unresolved: UnresolvedLinkRef[];
  staleLockedConsumers: StaleLockedConsumer[];
  mutatedSlideIds: string[];
}

export interface ApplyLinksResult {
  deck: DeckDocument;
  report: LinkResolutionReport;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deterministic JSON (sorted keys) so equal values always hash equally. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
}

/** SHA-256 content hash of a link's verified payload. */
export function hashLinkValue(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

/**
 * Hashes only the *value* of a link (not its consumers), which is what must
 * change for a downstream slide to be considered stale.
 */
export function hashLinkEntry(entry: LinkEntry): string {
  if (entry.kind === "scalar") {
    return hashLinkValue({
      kind: "scalar",
      raw: entry.raw ?? null,
      formatted: entry.formatted ?? null,
      formatType: entry.formatType ?? null,
    });
  }
  return hashLinkValue({
    kind: "series",
    categories: entry.categories,
    series: entry.series,
    numberFormat: entry.numberFormat ?? null,
  });
}

function scalarText(entry: ScalarLink, mode: "formatted" | "raw"): string {
  if (mode === "raw") return entry.raw === undefined ? "" : String(entry.raw);
  if (entry.formatted !== undefined) return entry.formatted;
  return entry.raw === undefined ? "" : String(entry.raw);
}

/** `{{links.key}}` (formatted) and `{{links.key.raw}}` (raw). */
const PLACEHOLDER_RE = /\{\{\s*links\.([A-Za-z0-9_-]+)(?:\.(raw))?\s*\}\}/g;

export interface TextResolution {
  text: string;
  used: Array<{ key: string; mode: "formatted" | "raw" }>;
  missing: string[];
}

/** Replaces every link placeholder in a single string. */
export function resolveScalarText(text: string, registry: LinkRegistry): TextResolution {
  const used: Array<{ key: string; mode: "formatted" | "raw" }> = [];
  const missing: string[] = [];

  const out = text.replace(PLACEHOLDER_RE, (match, key: string, rawFlag?: string) => {
    const entry = registry[key];
    if (!entry) {
      missing.push(key);
      return match;
    }
    if (entry.kind !== "scalar") {
      missing.push(key);
      return match;
    }
    const mode = rawFlag === "raw" ? "raw" : "formatted";
    used.push({ key, mode });
    return scalarText(entry, mode);
  });

  return { text: out, used, missing };
}

/** Reads a dotted/indexed slot path such as `cards[0].value`. */
export function getByPath(root: unknown, slotPath: string): unknown {
  const segments = slotPath
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter((s) => s.length > 0);

  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (isRecord(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function isProtectedSlide(slide: DeckDocument["slides"][number]): boolean {
  return slide.lockedByHuman === true || slide.mode === "passthrough";
}

function resolveChartInPlace(
  chart: Record<string, unknown>,
  registry: LinkRegistry,
  slideId: string,
  slotPath: string,
  report: LinkResolutionReport,
): void {
  const key = chart.dataLink;
  if (typeof key !== "string" || key.length === 0) return;

  const entry = registry[key];
  if (!entry) {
    report.unresolved.push({
      slideId,
      slot: slotPath,
      key,
      reason: `Unknown link key "${key}"`,
    });
    return;
  }
  if (entry.kind !== "series") {
    report.unresolved.push({
      slideId,
      slot: slotPath,
      key,
      reason: `Link "${key}" is scalar; a chart dataLink requires a series link`,
    });
    return;
  }

  const series = entry as SeriesLink;
  chart.labels = [...series.categories];
  chart.series = series.series.map((s) => ({ name: s.name, values: [...s.values] }));
  if (series.numberFormat) chart.numberFormat = series.numberFormat;
  chart.sourceSheet = series.source.sheet;
  if (series.source.range) chart.sourceRange = series.source.range;

  report.resolved.push({ slideId, slot: slotPath, key, kind: "series" });
}

function resolveStringSlotValue(
  value: string,
  slotPath: string,
  registry: LinkRegistry,
  slideId: string,
  report: LinkResolutionReport,
): string | undefined {
  if (!value.includes("{{")) return undefined;
  const resolution = resolveScalarText(value, registry);
  for (const key2 of resolution.missing) {
    report.unresolved.push({
      slideId,
      slot: slotPath,
      key: key2,
      reason: `Unknown link key "${key2}"`,
    });
  }
  if (resolution.used.length === 0) return undefined;
  for (const used of resolution.used) {
    report.resolved.push({
      slideId,
      slot: slotPath,
      key: used.key,
      kind: "scalar",
    });
  }
  return resolution.text;
}

function resolveNodeInPlace(
  node: unknown,
  slotPath: string,
  registry: LinkRegistry,
  slideId: string,
  report: LinkResolutionReport,
): void {
  if (Array.isArray(node)) {
    node.forEach((child, index) => {
      const childPath = `${slotPath}[${index}]`;
      if (typeof child === "string") {
        const replaced = resolveStringSlotValue(child, childPath, registry, slideId, report);
        if (replaced !== undefined) node[index] = replaced;
      } else {
        resolveNodeInPlace(child, childPath, registry, slideId, report);
      }
    });
    return;
  }
  if (!isRecord(node)) return;

  if (typeof node.dataLink === "string") {
    resolveChartInPlace(node, registry, slideId, slotPath, report);
  }

  for (const [key, value] of Object.entries(node)) {
    const childPath = slotPath ? `${slotPath}.${key}` : key;
    if (typeof value === "string") {
      const replaced = resolveStringSlotValue(value, childPath, registry, slideId, report);
      if (replaced !== undefined) node[key] = replaced;
      continue;
    }
    resolveNodeInPlace(value, childPath, registry, slideId, report);
  }
}

/** Every link key a deck references, with the slide and slot that consumes it. */
export function collectDeckLinkRefs(deck: DeckDocument): ResolvedLinkRef[] {
  const refs: ResolvedLinkRef[] = [];
  for (const slide of deck.slides) {
    if (slide.mode !== "native") continue;
    const slots = slide.slots as Record<string, unknown> | undefined;
    if (!slots) continue;

    const visit = (node: unknown, slotPath: string): void => {
      if (Array.isArray(node)) {
        node.forEach((child, i) => {
          const childPath = `${slotPath}[${i}]`;
          if (typeof child === "string") {
            for (const match of child.matchAll(PLACEHOLDER_RE)) {
              refs.push({ slideId: slide.id, slot: childPath, key: match[1], kind: "scalar" });
            }
          } else {
            visit(child, childPath);
          }
        });
        return;
      }
      if (!isRecord(node)) return;
      if (typeof node.dataLink === "string") {
        refs.push({ slideId: slide.id, slot: slotPath, key: node.dataLink, kind: "series" });
      }
      for (const [key, value] of Object.entries(node)) {
        const childPath = slotPath ? `${slotPath}.${key}` : key;
        if (typeof value === "string") {
          for (const match of value.matchAll(PLACEHOLDER_RE)) {
            refs.push({ slideId: slide.id, slot: childPath, key: match[1], kind: "scalar" });
          }
        } else {
          visit(value, childPath);
        }
      }
    };
    visit(slots, "");
    if (typeof slide.subheadline === "string") {
      for (const match of slide.subheadline.matchAll(PLACEHOLDER_RE)) {
        refs.push({ slideId: slide.id, slot: "subheadline", key: match[1], kind: "scalar" });
      }
    }
    if (typeof slide.sourceFootnote === "string") {
      for (const match of slide.sourceFootnote.matchAll(PLACEHOLDER_RE)) {
        refs.push({ slideId: slide.id, slot: "sourceFootnote", key: match[1], kind: "scalar" });
      }
    }
  }
  return refs;
}

function currentValueOf(entry: LinkEntry): string {
  if (entry.kind === "scalar") return scalarText(entry, "formatted");
  return `${entry.categories.length} categories x ${entry.series.length} series`;
}

/**
 * Reports protected slides that are bound to a link but were deliberately left
 * untouched. Driven by the registry's `consumers[]` so it works even after the
 * deck's placeholders have already been resolved into literals.
 */
export function detectStaleLockedConsumers(
  deck: DeckDocument,
  registry: LinkRegistry,
): StaleLockedConsumer[] {
  const stale: StaleLockedConsumer[] = [];

  for (const [linkKey, entry] of Object.entries(registry)) {
    const current = currentValueOf(entry);

    for (const consumer of entry.consumers) {
      const slide = deck.slides.find((s) => s.id === consumer.slideId);
      if (!slide) continue;
      if (!isProtectedSlide(slide) && consumer.locked !== true) continue;

      // Passthrough slides have no authored slots, so their displayed value is
      // unknown by construction - they are still reported as stale.
      const raw = slide.mode === "native" ? getByPath(slide.slots, consumer.slot) : undefined;
      const displayed = typeof raw === "string" ? raw : raw === undefined ? undefined : String(raw);

      if (
        displayed !== undefined &&
        (displayed === current || (!displayed.includes("{{links.") && displayed.includes(current)))
      ) {
        continue;
      }

      const shows = displayed === undefined ? "an unknown value" : displayed;
      stale.push({
        linkKey,
        slideId: slide.id,
        slot: consumer.slot,
        displayedValue: displayed,
        currentValue: current,
        message: `Slide ${slide.id} is locked and still shows ${shows} (${linkKey} is ${current}) - Unlock & Sync?`,
      });
    }
  }

  return stale;
}

/**
 * Resolves every link binding in a deck.
 *
 * Returns a **new** deck: the input is never mutated, so callers can persist the
 * unresolved blueprint while compiling the resolved one. Protected slides are
 * copied verbatim and reported through `staleLockedConsumers`.
 */
export function applyLinksToDeck(deck: DeckDocument, registry: LinkRegistry): ApplyLinksResult {
  const resolvedDeck = structuredClone(deck);
  const report: LinkResolutionReport = {
    resolved: [],
    unresolved: [],
    staleLockedConsumers: [],
    mutatedSlideIds: [],
  };

  for (const slide of resolvedDeck.slides) {
    if (slide.mode !== "native") continue;

    if (isProtectedSlide(slide)) {
      // Never mutate a locked or passthrough slide: report, do not rewrite.
      const refs = collectDeckLinkRefs({ ...resolvedDeck, slides: [slide] });
      for (const ref of refs) {
        const entry = registry[ref.key];
        if (!entry) continue;
        report.staleLockedConsumers.push({
          linkKey: ref.key,
          slideId: slide.id,
          slot: ref.slot || "(root)",
          displayedValue: undefined,
          currentValue: currentValueOf(entry),
          message: `Slide ${slide.id} is locked and still binds ${ref.key} (now ${currentValueOf(entry)}) - Unlock & Sync?`,
        });
      }
      continue;
    }

    const slots = slide.slots as Record<string, unknown> | undefined;
    if (!slots) continue;

    const before = report.resolved.length;
    resolveNodeInPlace(slots, "", registry, slide.id, report);
    if (typeof slide.subheadline === "string") {
      const rep = resolveStringSlotValue(slide.subheadline, "subheadline", registry, slide.id, report);
      if (rep !== undefined) slide.subheadline = rep;
    }
    if (typeof slide.sourceFootnote === "string") {
      const rep = resolveStringSlotValue(slide.sourceFootnote, "sourceFootnote", registry, slide.id, report);
      if (rep !== undefined) slide.sourceFootnote = rep;
    }
    if (report.resolved.length > before) report.mutatedSlideIds.push(slide.id);
  }

  report.staleLockedConsumers.push(...detectStaleLockedConsumers(resolvedDeck, registry));

  return { deck: resolvedDeck, report };
}

/** Convenience: the registry carried by a manifest. */
export function registryFromManifest(manifest: ProjectManifest | undefined): LinkRegistry {
  return manifest?.links ?? {};
}

export function formatLinkValue(
  raw: string | number | boolean | null | undefined,
  formatType?: FormatType,
): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw !== "number" || !Number.isFinite(raw)) return String(raw);

  const neg = raw < 0;
  const abs = Math.abs(raw);
  const wrap = (s: string): string => (neg ? `(${s})` : s);

  switch (formatType) {
    case "currency_m": {
      const scaled = abs >= 100_000 ? abs / 1_000_000 : abs;
      return wrap(`$${scaled.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`);
    }
    case "currency_k": {
      const scaled = abs >= 1000 ? abs / 1000 : abs;
      return wrap(`$${Math.round(scaled).toLocaleString("en-US")}K`);
    }
    case "currency":
      return wrap(`$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    case "percent":
      return wrap(`${(abs * 100).toFixed(1)}%`);
    case "integer":
      return wrap(Math.round(abs).toLocaleString("en-US"));
    case "decimal":
      return wrap(abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    case "multiple":
      return `${abs.toFixed(1)}x`;
    default:
      return String(raw);
  }
}

export function extractScalarLinkFromCells(options: {
  key: string;
  artifactId: string;
  sheet: string;
  cell: string;
  formatType?: FormatType;
  evaluatedCells: EvaluatedCells;
  formula?: string;
  verifiedBy?: string;
  existingConsumers?: LinkConsumer[];
}): ScalarLink {
  const cleanCell = normalizeRangeRef(options.cell).split(":")[0];
  const cellKey = `${options.sheet}!${cleanCell}`;
  const rawVal = options.evaluatedCells[cellKey];
  if (rawVal === undefined) {
    throw new Error(`Link "${options.key}" target ${cellKey} has no evaluated value`);
  }
  if (typeof rawVal === "string" && (EXCEL_ERRORS as readonly string[]).includes(rawVal)) {
    throw new Error(`Link "${options.key}" target ${cellKey} evaluated to error ${rawVal}`);
  }
  const normalizedRaw: string | number | boolean =
    rawVal === null ? "" : rawVal;
  const formatted = formatLinkValue(normalizedRaw, options.formatType);

  const base: ScalarLink = {
    kind: "scalar",
    source: {
      artifactId: options.artifactId,
      sheet: options.sheet,
      ref: cleanCell,
    },
    ...(options.formula ? { formula: options.formula } : {}),
    raw: normalizedRaw,
    formatted,
    ...(options.formatType ? { formatType: options.formatType } : {}),
    hash: "sha256:pending",
    ...(options.verifiedBy ? { verifiedBy: options.verifiedBy } : {}),
    consumers: options.existingConsumers ? [...options.existingConsumers] : [],
  };
  base.hash = hashLinkEntry(base);
  return base;
}

export function extractSeriesLinkFromCells(options: {
  key: string;
  artifactId: string;
  sheet: string;
  range: string;
  numberFormat?: string;
  evaluatedCells: EvaluatedCells;
  verifiedBy?: string;
  existingConsumers?: LinkConsumer[];
}): SeriesLink {
  const normRange = normalizeRangeRef(options.range);
  const [fromStr, toStr] = normRange.split(":");
  const start = parseCellRef(fromStr);
  const end = parseCellRef(toStr ?? fromStr);
  if (!start || !end) {
    throw new Error(`Invalid series range "${options.range}" for link "${options.key}"`);
  }

  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);

  if (r2 - r1 < 2 || c2 - c1 < 1) {
    throw new Error(
      `Series link "${options.key}" range ${options.sheet}!${normRange} needs a header row, >=2 data rows, and >=2 columns`,
    );
  }

  // Row r1 is header; column c1 is category labels; columns c1+1..c2 are numeric series (up to 4)
  const categories: string[] = [];
  for (let r = r1 + 1; r <= r2; r += 1) {
    const labelVal = options.evaluatedCells[`${options.sheet}!${colIndexToLetter(c1)}${r}`];
    categories.push(labelVal !== undefined && labelVal !== null ? String(labelVal) : `Row ${r}`);
  }

  const series: Array<{ name: string; values: number[] }> = [];
  for (let c = c1 + 1; c <= Math.min(c2, c1 + 4); c += 1) {
    const colLetter = colIndexToLetter(c);
    const headerVal = options.evaluatedCells[`${options.sheet}!${colLetter}${r1}`];
    const name = headerVal !== undefined && headerVal !== null ? String(headerVal) : `Series ${c - c1}`;
    const values: number[] = [];
    for (let r = r1 + 1; r <= r2; r += 1) {
      const cellKey = `${options.sheet}!${colLetter}${r}`;
      const v: CellValue | undefined = options.evaluatedCells[cellKey];
      if (typeof v === "string" && (EXCEL_ERRORS as readonly string[]).includes(v)) {
        throw new Error(`Series link "${options.key}" cell ${cellKey} evaluated to error ${v}`);
      }
      const num = typeof v === "number" ? v : Number(v ?? 0);
      const cleanNum = Number.isFinite(num) ? Math.round(num * 1e10) / 1e10 : 0;
      values.push(cleanNum);
    }
    series.push({ name, values });
  }

  const base: SeriesLink = {
    kind: "series",
    source: {
      artifactId: options.artifactId,
      sheet: options.sheet,
      range: normRange,
    },
    categories,
    series,
    ...(options.numberFormat ? { numberFormat: options.numberFormat } : {}),
    hash: "sha256:pending",
    ...(options.verifiedBy ? { verifiedBy: options.verifiedBy } : {}),
    consumers: options.existingConsumers ? [...options.existingConsumers] : [],
  };
  base.hash = hashLinkEntry(base);
  return base;
}

/** Records Slide consumers from `collectDeckLinkRefs` into `manifest.links[*].consumers`. */
export function syncRegistryConsumersFromDeck(
  manifest: ProjectManifest,
  deck: DeckDocument,
  slideArtifactId = "deck",
): void {
  const refs = collectDeckLinkRefs(deck);
  const slideById = new Map(deck.slides.map((s) => [s.id, s]));
  const lockedSlideIds = new Set(
    deck.slides
      .filter((s) => s.lockedByHuman === true || s.mode === "passthrough")
      .map((s) => s.id),
  );
  const activeSet = new Set(refs.map((r) => `${r.slideId}::${r.slot || "chart"}`));

  // Prune stale unlocked consumers from removed slides or edited unlocked slots,
  // but always preserve consumers on locked/passthrough slides (whose placeholders may be frozen).
  for (const entry of Object.values(manifest.links)) {
    entry.consumers = entry.consumers.filter((c) => {
      if (c.artifactId !== slideArtifactId) return true;
      if (c.locked === true || lockedSlideIds.has(c.slideId)) {
        if (lockedSlideIds.has(c.slideId)) c.locked = true;
        return true;
      }
      return activeSet.has(`${c.slideId}::${c.slot}`);
    });
  }

  for (const ref of refs) {
    const entry = manifest.links[ref.key];
    if (!entry) continue;
    const slide = slideById.get(ref.slideId);
    const isLocked = slide ? slide.lockedByHuman === true || slide.mode === "passthrough" : false;
    const slotPath = ref.slot || "chart";
    const existing = entry.consumers.find(
      (c) => c.artifactId === slideArtifactId && c.slideId === ref.slideId && c.slot === slotPath,
    );
    if (existing) {
      existing.locked = isLocked;
    } else {
      entry.consumers.push({
        artifactId: slideArtifactId,
        slideId: ref.slideId,
        slot: slotPath,
        ...(isLocked ? { locked: true } : {}),
      });
    }
  }
}
