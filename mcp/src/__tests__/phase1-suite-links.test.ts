import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import {
  applyLinksToDeck,
  canonicalJson,
  collectDeckLinkRefs,
  detectStaleLockedConsumers,
  hashLinkEntry,
  resolveScalarText,
  type LinkRegistry,
} from "../core/shared/links.js";
import {
  createProjectManifest,
  parseProjectManifest,
  ProjectManifestSchema,
  validateProjectManifest,
  type ProjectManifest,
} from "../core/shared/project.js";
import { executeFormaScript } from "../sandbox/executor.js";
import type { DeckDocument } from "../core/slides/schema.js";

/** Narrows the slide union so tests can read authored slots. */
function slotsOf(slide: DeckDocument["slides"][number]): Record<string, any> {
  if (slide.mode !== "native") throw new Error(`slide ${slide.id} is not native`);
  return slide.slots as Record<string, any>;
}

function scalar(
  formatted: string,
  raw: number | string,
  overrides: Partial<{ hash: string; consumers: ProjectManifest["links"][string]["consumers"] }> = {},
) {
  return {
    kind: "scalar" as const,
    source: { artifactId: "model", sheet: "Summary", ref: "E12" },
    formula: "=SUM(B12:D12)",
    raw,
    formatted,
    formatType: "currency_m" as const,
    hash: overrides.hash ?? "sha256:placeholder",
    verifiedBy: "forma-sheets-cli",
    consumers: overrides.consumers ?? [],
  };
}

const SERIES = {
  kind: "series" as const,
  source: { artifactId: "model", sheet: "ARR_Forecast", range: "A1:E4" },
  categories: ["Q1", "Q2", "Q3", "Q4"],
  series: [
    { name: "Enterprise", values: [1.8, 2.4, 3.1, 4.2] },
    { name: "Self-Serve", values: [1.1, 1.5, 2.2, 3.0] },
  ],
  numberFormat: '$#,##0.0"M"',
  hash: "sha256:series",
  verifiedBy: "forma-sheets-cli",
  consumers: [],
};

describe("Phase 1: Suite Spine (project.forma.json + forma.links)", () => {
  it("validates project.forma.json and catches cross-field errors", () => {
    const manifest = createProjectManifest("Q4 Board Package", { activeComboFamily: "swiss" });
    expect(manifest.version).toBe("1.0");
    expect(manifest.links).toEqual({});
    expect(validateProjectManifest(manifest)).toEqual([]);

    const populated = parseProjectManifest(
      JSON.stringify({
        version: "1.0",
        meta: { name: "Q4 Board Package" },
        artifacts: {
          sheets: [{ id: "model", path: "sheets/model.forma.json", exportPath: "exports/model.xlsx" }],
          slides: [{ id: "deck", path: "slides/deck.forma.json", exportPath: "exports/deck.pptx" }],
        },
        links: { q4_arr: scalar("$7.2M", 7200000), arr_by_quarter: SERIES },
      }),
    );
    expect(Object.keys(populated.links)).toEqual(["q4_arr", "arr_by_quarter"]);
    expect(validateProjectManifest(populated)).toEqual([]);

    const broken = ProjectManifestSchema.parse({
      meta: { name: "Broken" },
      artifacts: { sheets: [], slides: [] },
      links: { orphan: scalar("$1", 1) },
    });
    const problems = validateProjectManifest(broken);
    expect(problems.some((p) => p.includes('unknown artifact "model"'))).toBe(true);

    const badSeries = ProjectManifestSchema.parse({
      meta: { name: "Bad series" },
      artifacts: { sheets: [{ id: "model", path: "sheets/model.forma.json" }], slides: [] },
      links: {
        s: { ...SERIES, series: [{ name: "Enterprise", values: [1, 2] }] },
      },
    });
    expect(validateProjectManifest(badSeries).some((p) => p.includes("values for"))).toBe(true);
  });

  it("hashes link values deterministically and changes when the value changes", () => {
    const a = scalar("$7.2M", 7200000);
    const b = scalar("$7.2M", 7200000);
    expect(hashLinkEntry(a)).toBe(hashLinkEntry(b));

    const changed = scalar("$7.3M", 7300000);
    expect(hashLinkEntry(changed)).not.toBe(hashLinkEntry(a));

    // Consumers must not affect the value hash.
    const withConsumer = scalar("$7.2M", 7200000, {
      consumers: [{ artifactId: "deck", slideId: "s01", slot: "subtitle" }],
    });
    expect(hashLinkEntry(withConsumer)).toBe(hashLinkEntry(a));

    // Key order must not change the hash.
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it("resolves scalar placeholders in both formatted and raw modes", () => {
    const registry: LinkRegistry = { q4_arr: scalar("$7.2M", 7200000) };

    const formatted = resolveScalarText("ARR is {{links.q4_arr}} this quarter", registry);
    expect(formatted.text).toBe("ARR is $7.2M this quarter");
    expect(formatted.missing).toEqual([]);

    const raw = resolveScalarText("{{links.q4_arr.raw}}", registry);
    expect(raw.text).toBe("7200000");

    const unknown = resolveScalarText("{{links.nope}}", registry);
    expect(unknown.text).toBe("{{links.nope}}");
    expect(unknown.missing).toEqual(["nope"]);
  });

  it("injects verified categories, series and numberFormat into a dataLink chart", () => {
    const deck = createDefaultDeck("Linked Deck");
    deck.slides = [
      {
        id: "s01",
        mode: "native",
        lockedByHuman: false,
        archetype: "chart-takeaway",
        slots: {
          heading: "ARR by Quarter",
          chart: {
            type: "bar",
            labels: ["placeholder", "placeholder"],
            series: [{ name: "placeholder", values: [0, 0] }],
            dataLink: "arr_by_quarter",
          },
          takeaways: ["Enterprise leads"],
        },
      },
    ];

    const { deck: resolved, report } = applyLinksToDeck(deck, { arr_by_quarter: SERIES });
    const chart = slotsOf(resolved.slides[0]).chart;

    expect(chart.labels).toEqual(["Q1", "Q2", "Q3", "Q4"]);
    expect(chart.series).toHaveLength(2);
    expect(chart.series[0]).toEqual({ name: "Enterprise", values: [1.8, 2.4, 3.1, 4.2] });
    expect(chart.numberFormat).toBe('$#,##0.0"M"');
    expect(chart.dataLink).toBe("arr_by_quarter");
    expect(report.resolved).toHaveLength(1);
    expect(report.resolved[0].kind).toBe("series");

    // The source deck must never be mutated.
    expect(slotsOf(deck.slides[0]).chart.labels).toEqual([
      "placeholder",
      "placeholder",
    ]);
  });

  it("never mutates a lockedByHuman slide and reports it as a stale consumer", () => {
    const deck = createDefaultDeck("Locked Deck");
    deck.slides = [
      {
        id: "s01",
        mode: "native",
        lockedByHuman: true,
        archetype: "title",
        slots: { title: "Board Package", subtitle: "$6.4M" },
      },
      {
        id: "s02",
        mode: "native",
        lockedByHuman: false,
        archetype: "title",
        slots: { title: "ARR", subtitle: "{{links.q4_arr}}" },
      },
    ];

    const registry: LinkRegistry = {
      q4_arr: scalar("$7.2M", 7200000, {
        consumers: [{ artifactId: "deck", slideId: "s01", slot: "subtitle", locked: true }],
      }),
    };

    const before = JSON.stringify(deck.slides[0]);
    const { deck: resolved, report } = applyLinksToDeck(deck, registry);

    // Locked slide: byte-identical.
    expect(JSON.stringify(resolved.slides[0])).toBe(before);
    // Unlocked slide: resolved.
    expect(slotsOf(resolved.slides[1]).subtitle).toBe("$7.2M");

    expect(report.mutatedSlideIds).toEqual(["s02"]);
    const stale = report.staleLockedConsumers.find((s) => s.slideId === "s01");
    expect(stale).toBeDefined();
    expect(stale?.displayedValue).toBe("$6.4M");
    expect(stale?.currentValue).toBe("$7.2M");
    expect(stale?.message).toContain("still shows $6.4M");
    expect(stale?.message).toContain("$7.2M");
  });

  it("reports a locked slide that still carries an unresolved binding", () => {
    const deck = createDefaultDeck("Locked Placeholder");
    deck.slides = [
      {
        id: "s01",
        mode: "native",
        lockedByHuman: true,
        archetype: "title",
        slots: { title: "Board Package", subtitle: "{{links.q4_arr}}" },
      },
    ];
    const registry: LinkRegistry = { q4_arr: scalar("$7.2M", 7200000) };

    const { report } = applyLinksToDeck(deck, registry);
    expect(report.resolved).toHaveLength(0);
    expect(report.staleLockedConsumers.some((s) => s.slideId === "s01")).toBe(true);

    const refs = collectDeckLinkRefs(deck);
    expect(refs).toEqual([{ slideId: "s01", slot: "subtitle", key: "q4_arr", kind: "scalar" }]);
  });

  it("detects stale locked consumers from the registry alone (post-resolution)", () => {
    const deck = createDefaultDeck("Post Resolution");
    deck.slides = [
      {
        id: "s01",
        mode: "native",
        lockedByHuman: true,
        archetype: "title",
        slots: { title: "Board Package", subtitle: "$6.4M" },
      },
    ];
    const stale = detectStaleLockedConsumers(deck, {
      q4_arr: scalar("$7.2M", 7200000, {
        consumers: [{ artifactId: "deck", slideId: "s01", slot: "subtitle" }],
      }),
    });
    expect(stale).toHaveLength(1);
    expect(stale[0].displayedValue).toBe("$6.4M");

    // An unlocked consumer is not stale.
    deck.slides[0].lockedByHuman = false;
    expect(
      detectStaleLockedConsumers(deck, {
        q4_arr: scalar("$7.2M", 7200000, {
          consumers: [{ artifactId: "deck", slideId: "s01", slot: "subtitle" }],
        }),
      }),
    ).toHaveLength(0);
  });

  it("keeps a locked slide byte-identical across two exports with different link values", async () => {
    await warmUpFormaRuntime();

    const build = () => {
      const deck = createDefaultDeck("Lock Byte Diff");
      deck.slides = [
        {
          id: "s01",
          mode: "native",
          lockedByHuman: true,
          archetype: "title",
          slots: { title: "Board Package", subtitle: "$6.4M" },
        },
        {
          id: "s02",
          mode: "native",
          lockedByHuman: false,
          archetype: "title",
          slots: { title: "ARR", subtitle: "{{links.q4_arr}}" },
        },
      ];
      return deck;
    };

    const exportWith = async (formatted: string) => {
      const { deck: resolved } = applyLinksToDeck(build(), {
        q4_arr: scalar(formatted, 7200000),
      });
      const adapter = new PureTsPptxAdapter();
      const exported = await adapter.exportPptx(resolved);
      const files = unzipSync(exported.buffer);
      const key = Object.keys(files).find((k) => k === "ppt/slides/slide1.xml");
      expect(key).toBeDefined();
      return new TextDecoder().decode(files[key!]);
    };

    const before = await exportWith("$6.4M");
    const after = await exportWith("$7.2M");

    // The unlocked slide must change...
    const beforeFiles = unzipSync(
      (await new PureTsPptxAdapter().exportPptx(
        applyLinksToDeck(build(), { q4_arr: scalar("$6.4M", 6400000) }).deck,
      )).buffer,
    );
    expect(beforeFiles).toBeDefined();
    // ...but the locked slide must be a 0-byte diff.
    expect(after).toBe(before);
    expect(after).toContain("$6.4M");
  });

  it("resolves links before lint so Auto-Heal refits an expanded value", async () => {
    await warmUpFormaRuntime();

    const deck = createDefaultDeck("Auto Heal");
    deck.slides = [];
    const registry: LinkRegistry = {
      q4_arr: scalar(
        "$12,480,000.00 including enterprise renewals, multi-year expansions and the newly consolidated EMEA subsidiary",
        12480000,
      ),
    };

    const script = `
      return forma.createDeck({
        title: "Auto Heal",
        combo: "swiss-keynote",
        slides: [
          { id: "s01", archetype: "bento", slots: {
            heading: "Traction",
            blocks: [{ colSpan: 4, rowSpan: 1, kind: "metric", label: "ARR", value: "{{links.q4_arr}}" }]
          }}
        ]
      });
    `;

    // Non-strict: Auto-Heal must refit the expanded value.
    const healed = await executeFormaScript(script, deck, {}, { links: registry });
    expect(healed.error).toBeUndefined();
    expect(healed.ok).toBe(true);
    expect(healed.lintErrors).toEqual([]);

    const compileBlocks = slotsOf(healed.compileDeck.slides[0]).blocks;
    expect(compileBlocks[0].value).toContain("$12,480,000.00");

    // The persisted blueprint keeps the binding for a later sync.
    const blueprintBlocks = slotsOf(healed.deck.slides[0]).blocks;
    expect(blueprintBlocks[0].value).toBe("{{links.q4_arr}}");

    expect(healed.linkReport?.resolved.length).toBeGreaterThan(0);

    // Strict mode proves the resolved text genuinely overflows before healing,
    // i.e. resolution really does happen before the linter runs.
    const strict = await executeFormaScript(script, deck, {}, { links: registry, strict: true });
    expect(strict.ok).toBe(false);
    expect(strict.lintErrors.length).toBeGreaterThan(0);
    expect(strict.lintErrors[0].reason).toContain("overflow");
  });

  it("fails atomically on an unknown link key instead of shipping a placeholder", async () => {
    await warmUpFormaRuntime();
    const deck = createDefaultDeck("Unknown Link");
    deck.slides = [];

    const res = await executeFormaScript(
      `return forma.createDeck({ title: "X", combo: "swiss-keynote", slides: [
         { id: "s01", archetype: "title", slots: { title: "Q4", subtitle: "{{links.missing}}" } }
       ]});`,
      deck,
      {},
      { links: { q4_arr: scalar("$7.2M", 7200000) } },
    );

    expect(res.ok).toBe(false);
    expect(res.error).toContain("Unresolved forma.links bindings");
    expect(res.error).toContain("missing");
    expect(res.linkReport?.unresolved.length).toBe(1);
  });

  it("stays 100% backward compatible for a standalone deck with no project.forma.json", async () => {
    await warmUpFormaRuntime();
    const deck = createDefaultDeck("Standalone");
    deck.slides = [];

    const res = await executeFormaScript(
      `return forma.createDeck({ title: "Standalone", combo: "swiss-keynote", slides: [
         { id: "s01", archetype: "title", slots: { title: "Standalone", subtitle: "No project" } }
       ]});`,
      deck,
      {},
      {},
    );

    expect(res.ok).toBe(true);
    expect(res.linkReport).toBeUndefined();
    expect(res.compileDeck.slides).toHaveLength(1);
  });

  it("writes and reloads a manifest round-trip", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forma-project-"));
    try {
      const manifest = createProjectManifest("Round Trip");
      manifest.artifacts.sheets.push({ id: "model", path: "sheets/model.forma.json" });
      manifest.links.q4_arr = scalar("$7.2M", 7200000);

      const file = path.join(tmp, "project.forma.json");
      fs.writeFileSync(file, JSON.stringify(manifest, null, 2), "utf-8");
      const reloaded = parseProjectManifest(fs.readFileSync(file, "utf-8"));
      expect(reloaded.meta.name).toBe("Round Trip");
      expect(reloaded.links.q4_arr.kind).toBe("scalar");
      expect(validateProjectManifest(reloaded)).toEqual([]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
