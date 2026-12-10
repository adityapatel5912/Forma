import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * `project.forma.json` — the unified Forma project manifest.
 *
 * A Forma project wraps one or more Sheets and Slides artifacts around a single
 * verified data registry (`links`). It is the file that turns Forma from two
 * apps into an office suite: Sheets publish verified numbers, Slides consume
 * them, and `forma.links` keeps the two in sync without ever trusting
 * unverified arithmetic.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export const PROJECT_MANIFEST_FILENAME = "project.forma.json";

/** Semantic number formats an agent may request for a published scalar. */
export const FormatTypeSchema = z.enum([
  "text",
  "currency",
  "currency_k",
  "currency_m",
  "percent",
  "integer",
  "decimal",
  "date",
  "multiple",
]);
export type FormatType = z.infer<typeof FormatTypeSchema>;

/** Where a link's verified value comes from inside a Sheets artifact. */
export const LinkSourceSchema = z.object({
  artifactId: z.string().min(1),
  sheet: z.string().min(1),
  /** Single-cell reference, e.g. `E12`. Required for scalar links. */
  ref: z.string().min(1).optional(),
  /** Range reference, e.g. `A1:E4`. Required for series links. */
  range: z.string().min(1).optional(),
});
export type LinkSource = z.infer<typeof LinkSourceSchema>;

/** A downstream Slides slot bound to a link. */
export const LinkConsumerSchema = z.object({
  artifactId: z.string().min(1),
  slideId: z.string().min(1),
  /** Dotted/indexed slot path, e.g. `subtitle` or `cards[0].value`. */
  slot: z.string().min(1),
  locked: z.boolean().optional(),
});
export type LinkConsumer = z.infer<typeof LinkConsumerSchema>;

const LinkBaseFields = {
  source: LinkSourceSchema,
  hash: z.string().min(1),
  verifiedBy: z.string().min(1).optional(),
  consumers: z.array(LinkConsumerSchema).default([]),
};

export const ScalarLinkSchema = z.object({
  kind: z.literal("scalar"),
  ...LinkBaseFields,
  /** The live Excel formula behind the value, when one exists. */
  formula: z.string().optional(),
  raw: z.union([z.number(), z.string(), z.boolean()]).optional(),
  formatted: z.string().optional(),
  formatType: FormatTypeSchema.optional(),
});
export type ScalarLink = z.infer<typeof ScalarLinkSchema>;

export const SeriesLinkSchema = z.object({
  kind: z.literal("series"),
  ...LinkBaseFields,
  categories: z.array(z.string().min(1)).min(2),
  series: z
    .array(z.object({ name: z.string().min(1), values: z.array(z.number()) }))
    .min(1)
    .max(4),
  numberFormat: z.string().optional(),
});
export type SeriesLink = z.infer<typeof SeriesLinkSchema>;

export const LinkEntrySchema = z.discriminatedUnion("kind", [
  ScalarLinkSchema,
  SeriesLinkSchema,
]);
export type LinkEntry = z.infer<typeof LinkEntrySchema>;

export const ArtifactRefSchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  exportPath: z.string().optional(),
});
export type ArtifactRef = z.infer<typeof ArtifactRefSchema>;

export const ProjectManifestSchema = z.object({
  version: z.literal("1.0").default("1.0"),
  meta: z.object({
    name: z.string().min(1),
    activeComboFamily: z.string().optional(),
  }),
  artifacts: z.object({
    sheets: z.array(ArtifactRefSchema).default([]),
    slides: z.array(ArtifactRefSchema).default([]),
  }),
  links: z.record(z.string(), LinkEntrySchema).default({}),
  /** Persisted resolved A1 layout map from the latest execution/sync (templates stay semantic). */
  lastLayoutMap: z.record(z.string(), z.unknown()).optional(),
});
export type ProjectManifest = z.infer<typeof ProjectManifestSchema>;

/** Builds an empty manifest with sane defaults. */
export function createProjectManifest(
  name: string,
  options?: { activeComboFamily?: string },
): ProjectManifest {
  return ProjectManifestSchema.parse({
    version: "1.0",
    meta: { name, activeComboFamily: options?.activeComboFamily },
    artifacts: { sheets: [], slides: [] },
    links: {},
  });
}

/** Parses manifest JSON text, throwing a Zod error on invalid input. */
export function parseProjectManifest(json: string): ProjectManifest {
  return ProjectManifestSchema.parse(JSON.parse(json));
}

/**
 * Finds `project.forma.json` in `dir` or any ancestor.
 *
 * Walking up lets a deck that lives in `<project>/slides/` still resolve the
 * registry that sits at `<project>/`, without every caller threading a root.
 */
export function findProjectManifestPath(startDir: string): string | undefined {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, PROJECT_MANIFEST_FILENAME);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Loads the manifest that governs `dir`, or `undefined` for a standalone deck. */
export function loadProjectManifest(startDir: string): ProjectManifest | undefined {
  const manifestPath = findProjectManifestPath(startDir);
  if (!manifestPath) return undefined;
  return parseProjectManifest(fs.readFileSync(manifestPath, "utf-8"));
}

/** Writes a manifest to `<dir>/project.forma.json`. */
export function saveProjectManifest(dir: string, manifest: ProjectManifest): string {
  fs.mkdirSync(dir, { recursive: true });
  const manifestPath = path.join(dir, PROJECT_MANIFEST_FILENAME);
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf-8");
  return manifestPath;
}

/** Looks up a declared artifact by id across both app kinds. */
export function findArtifact(
  manifest: ProjectManifest,
  artifactId: string,
): ArtifactRef | undefined {
  return [...manifest.artifacts.sheets, ...manifest.artifacts.slides].find(
    (a) => a.id === artifactId,
  );
}

/** Validates cross-field invariants Zod cannot express. */
export function validateProjectManifest(manifest: ProjectManifest): string[] {
  const problems: string[] = [];

  const ids = new Set<string>();
  for (const artifact of [...manifest.artifacts.sheets, ...manifest.artifacts.slides]) {
    if (ids.has(artifact.id)) problems.push(`Duplicate artifact id: ${artifact.id}`);
    ids.add(artifact.id);
  }

  for (const [key, entry] of Object.entries(manifest.links)) {
    if (!ids.has(entry.source.artifactId)) {
      problems.push(`Link "${key}" sources unknown artifact "${entry.source.artifactId}"`);
    }
    if (entry.kind === "scalar") {
      if (!entry.source.ref) problems.push(`Scalar link "${key}" requires source.ref`);
      if (entry.raw === undefined && entry.formatted === undefined) {
        problems.push(`Scalar link "${key}" has neither raw nor formatted value`);
      }
    } else {
      if (!entry.source.range) problems.push(`Series link "${key}" requires source.range`);
      const length = entry.categories.length;
      for (const series of entry.series) {
        if (series.values.length !== length) {
          problems.push(
            `Series link "${key}" series "${series.name}" has ${series.values.length} values for ${length} categories`,
          );
        }
      }
    }
    for (const consumer of entry.consumers) {
      if (!ids.has(consumer.artifactId)) {
        problems.push(`Link "${key}" is consumed by unknown artifact "${consumer.artifactId}"`);
      }
    }
  }

  return problems;
}
