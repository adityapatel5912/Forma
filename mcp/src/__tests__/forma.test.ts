import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { lintDeck } from "../core/slides/linter.js";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { importPptxToCache } from "../core/slides/splicer.js";
import { executeFormaScript } from "../sandbox/executor.js";

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("Forma Core & Guardrails", () => {
  it("enforces zero React/Vite/DOM imports in src/core/", () => {
    const coreDir = path.resolve(process.cwd(), "src/core");
    const files = collectTsFiles(coreDir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf-8");
      expect(content).not.toMatch(/from\s+["']react["']/);
      expect(content).not.toMatch(/from\s+["']react-dom["']/);
      expect(content).not.toMatch(/from\s+["']vite["']/);
      expect(content).not.toMatch(/\bdocument\./);
      expect(content).not.toMatch(/\bwindow\./);
    }
  });

  it("passes Node stripTypeScriptTypes() on SDK and sandbox files", () => {
    for (const rel of [
      "src/core/slides/sdk.ts",
      "src/sandbox/executor.ts",
      "src/core/slides/schema.ts",
    ]) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), "utf-8");
      const stripped = stripTypeScriptTypes(code, { mode: "strip" });
      expect(stripped.length).toBeGreaterThan(100);
    }
  });
});

describe("Linter, Auto-Fit & OpenCode DX Fixes", () => {
  it("passes valid slides in < 50ms, has zero false-positive warnings on two-column titles, and rejects WCAG violations", () => {
    const deck = createDefaultDeck("Linter Test");
    deck.slides.push(
      {
        id: "s01",
        mode: "native",
        lockedByHuman: false,
        archetype: "title",
        slots: { title: "Forma Q4", subtitle: "Deterministic Polish" },
      },
      {
        id: "s02",
        mode: "native",
        lockedByHuman: false,
        archetype: "two-column",
        slots: {
          heading: "Where We Won",
          left: { title: "Wins", bullets: ["Fast setup", "Zero overflow"] },
          right: { title: "Regressions", bullets: ["None reported"] },
        },
      },
    );

    lintDeck(deck);
    const t0 = performance.now();
    const res = lintDeck(deck);
    const elapsed = performance.now() - t0;

    expect(res.ok).toBe(true);
    expect(res.warnings).toHaveLength(0);
    expect(elapsed).toBeLessThan(50);

    const badDeck = structuredClone(deck);
    badDeck.theme.colors.background = "#18181B";
    badDeck.theme.colors.textPrimary = "#27272A";
    const badRes = lintDeck(badDeck);
    expect(badRes.ok).toBe(false);
    expect(badRes.errors.some((e) => e.reason.includes("WCAG contrast"))).toBe(true);
  });

  it("rejects Tier 3 text overflow with maxLines, actualLines, and maxChars", () => {
    const deck = createDefaultDeck("Overflow Test");
    deck.slides.push({
      id: "s01",
      mode: "native",
      lockedByHuman: false,
      archetype: "two-column",
      slots: {
        heading: "Dense Text Test",
        left: {
          title: "Overflowing Column",
          body: "Word ".repeat(260),
        },
        right: {
          title: "Normal Column",
          bullets: ["Short point 1", "Short point 2"],
        },
      },
    });
    const res = lintDeck(deck);
    expect(res.ok).toBe(false);
    expect(res.errors[0]?.maxChars).toBeGreaterThan(20);
    expect(res.errors[0]?.maxLines).toBeGreaterThan(0);
    expect(res.errors[0]?.actualLines).toBeGreaterThan(res.errors[0]?.maxLines ?? 0);
  });

  it("supports top-level returnValue, discovery helpers, dryRun, and rejects invalid motion targets", async () => {
    const deck = createDefaultDeck("DX Probe");
    const okRes = await executeFormaScript(
      `
      const schema = forma.describeArchetype("metric-cards");
      const targets = forma.listTargets("metric-cards");
      const dry = forma.lintSlide({
        archetype: "title",
        slots: { title: "Dry Run Title" }
      });
      forma.addSlide({
        archetype: "title",
        slots: { title: "Dry Only" },
        dryRun: true
      });
      const addedId = forma.addSlide({
        archetype: "title",
        slots: { title: "Real Slide" },
        motion: { transition: "fade", steps: [{ target: "title", preset: "fade" }] }
      });
      const lintOut = forma.lint();
      const ir = forma.describeSlide(addedId);
      return {
        hasSchema: Boolean(schema),
        targets,
        dryOk: dry.ok,
        addedId,
        warningCount: lintOut.warnings.length,
        elementCount: ir.elements.length
      };
      `,
      deck,
    );

    expect(okRes.ok).toBe(true);
    expect(okRes.deck.slides).toHaveLength(1);
    expect(okRes.returnValue).toMatchObject({
      hasSchema: true,
      targets: ["heading", "cards", "chrome"],
      dryOk: true,
      addedId: "s01",
      warningCount: 0,
    });

    const badTarget = await executeFormaScript(
      `
      forma.addSlide({
        archetype: "metric-cards",
        slots: {
          heading: "Bad Target",
          cards: [{ label: "A", value: "1" }, { label: "B", value: "2" }]
        },
        motion: { transition: "fade", steps: [{ target: "nonexistent", preset: "fade" }] }
      });
      `,
      createDefaultDeck("Target Guard"),
    );
    expect(badTarget.ok).toBe(false);
    expect(badTarget.lintErrors[0]?.reason).toContain("matched 0 shapes");
  });
});

describe("OOXML Spacing, Special Characters, Timing & Splicer", () => {
  it("separates bold headings/descriptions and bullets into distinct <a:p> paragraphs and encodes non-ASCII symbols cleanly", async () => {
    const deck = createDefaultDeck("Typography & Encoding");
    const execRes = await executeFormaScript(
      `
      forma.addSlide({
        archetype: "title",
        slots: { title: "Q4 Review", footer: "Confidential · Forma · Dec 2026" }
      });
      forma.addSlide({
        archetype: "agenda",
        slots: {
          heading: "Agenda",
          items: [
            { title: "Growth", description: "ARR, pipeline and expansion" },
            { title: "Retention", description: "NRR, churn and adoption" }
          ]
        }
      });
      forma.addSlide({
        archetype: "two-column",
        slots: {
          heading: "Split",
          left: { title: "Wins", bullets: ["Self-serve up 46%", "Activation 71%"] },
          right: { title: "Focus", bullets: ["Enterprise NRR", "Payback < 8 mo"] }
        }
      });
      forma.addSlide({
        archetype: "quote",
        slots: { quote: "Truth beats polish.", attribution: "Forma Team", role: "Board" }
      });
      `,
      deck,
    );
    expect(execRes.ok).toBe(true);

    const exported = await new PureTsPptxAdapter().exportPptx(execRes.deck);
    const files = unzipSync(exported.buffer);

    for (let i = 1; i <= 4; i++) {
      const xml = new TextDecoder("utf-8").decode(files[`ppt/slides/slide${i}.xml`]);
      expect(validateSlideXml(xml).ok).toBe(true);
      // Every slide XML must be pure 7-bit ASCII (all non-ASCII encoded as &#x...;)
      expect(/[^\x00-\x7E]/.test(xml)).toBe(false);
    }

    const slide1Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide1.xml"]);
    expect(slide1Xml).toContain("&#xB7;");

    const slide2Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide2.xml"]);
    expect(slide2Xml).toMatch(/<a:t>Growth<\/a:t><\/a:r>.*?<\/a:p><a:p>.*?<a:t>ARR, pipeline and expansion<\/a:t>/);

    const slide4Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide4.xml"]);
    expect(slide4Xml).toContain("&#x201C;");
    expect(slide4Xml).toContain("&#x201D;");
    expect(slide4Xml).toContain("&#x2014;");
  });

  it("exports all 8 archetypes with flicker-free <p:timing> (fill=hold on animEffect, single click/auto sequence)", async () => {
    const deck = createDefaultDeck("8 Archetype Animated Deck");
    const script = `
      forma.addSlide({
        archetype: "title",
        slots: { title: "Forma Platform", subtitle: "All 8 Archetypes + Motion", footer: "v0.2" },
        motion: { transition: "fade", steps: [{ target: "title", preset: "zoom" }, { target: "subtitle", preset: "float_in", trigger: "after-previous" }] }
      });
      forma.addSlide({
        archetype: "agenda",
        slots: { heading: "Agenda", items: [{ title: "Core" }, { title: "Linter" }, { title: "Motion" }] },
        motion: { transition: "wipe", steps: [{ target: "items", preset: "fly_in", trigger: "stagger", direction: "from-left" }] }
      });
      forma.addSlide({
        archetype: "two-column",
        slots: { heading: "Two Column", left: { title: "Left", bullets: ["Point A", "Point B"] }, right: { title: "Right", body: "Structured narrative." } },
        motion: { transition: "push", steps: [{ target: "left", preset: "stagger_bullets" }, { target: "right", preset: "wipe" }] }
      });
      forma.addSlide({
        archetype: "metric-cards",
        slots: { heading: "KPIs", cards: [{ label: "ARR", value: "$4.2M", delta: "+38%" }, { label: "NRR", value: "124%", delta: "+6pts" }] },
        motion: { transition: "split", steps: [{ target: "cards", preset: "bounce", trigger: "stagger" }] }
      });
      forma.addSlide({
        archetype: "comparison",
        slots: { heading: "Comparison", columns: ["Old", "Forma"], rows: [{ label: "Speed", values: ["12s", "15ms"] }, { label: "Safety", values: ["Low", "High"] }] },
        motion: { transition: "cover", steps: [{ target: "table", preset: "appear" }] }
      });
      forma.addSlide({
        archetype: "timeline",
        slots: { heading: "Timeline", milestones: [{ date: "W1", title: "Core" }, { date: "W2", title: "MCP" }, { date: "W3", title: "Studio" }] },
        motion: { transition: "uncover", steps: [{ target: "milestones", preset: "wheel", trigger: "stagger" }] }
      });
      forma.addSlide({
        archetype: "chart-takeaway",
        slots: { heading: "Growth", chart: { type: "bar", labels: ["Q1", "Q2", "Q3"], series: [{ name: "ARR", values: [10, 20, 35] }] }, takeaways: ["Strong Q3 surge", "Zero churn"] },
        motion: { transition: "zoom", steps: [{ target: "chart", preset: "split" }, { target: "takeaways", preset: "stagger_bullets" }] }
      });
      forma.addSlide({
        archetype: "quote",
        slots: { quote: "Math beats screenshot loops.", attribution: "Forma Team", role: "Engineering" },
        motion: { transition: "fade", steps: [{ target: "quote", preset: "fade" }] }
      });
    `;

    const execRes = await executeFormaScript(script, deck);
    expect(execRes.ok).toBe(true);
    expect(execRes.deck.slides.length).toBe(8);

    const adapter = new PureTsPptxAdapter();
    const exported = await adapter.exportPptx(execRes.deck);
    expect(exported.validatedSlides).toBe(8);
    expect(exported.motionMatchedSteps).toBeGreaterThanOrEqual(11);

    const files = unzipSync(exported.buffer);
    for (let i = 1; i <= 8; i++) {
      const xmlBytes = files[`ppt/slides/slide${i}.xml`];
      expect(xmlBytes).toBeDefined();
      const xml = new TextDecoder("utf-8").decode(xmlBytes);
      const val = validateSlideXml(xml);
      expect(val.ok, `slide${i}.xml failed: ${val.errors.join(", ")}`).toBe(true);

      // Every <p:animEffect> cTn must specify fill="hold" and must NOT use invalid filter="fly" or filter="zoom(in)"
      for (const eff of xml.matchAll(/<p:animEffect\b[^>]*>[\s\S]*?<\/p:animEffect>/g)) {
        expect(eff[0]).toContain('fill="hold"');
        expect(eff[0]).not.toContain('filter="fly"');
        expect(eff[0]).not.toContain('filter="zoom(in)"');
      }
    }
  });

  it("splices passthrough + locked + remastered + native slides with 0 byte-diff on untouched slides", async () => {
    const baseDeck = createDefaultDeck("Corporate Base");
    const initExec = await executeFormaScript(
      `
      forma.addSlide({ archetype: "title", slots: { title: "Corp Cover" } });
      forma.addSlide({ archetype: "quote", slots: { quote: "Locked quote", attribution: "CEO" } });
      forma.addSlide({ archetype: "two-column", slots: { heading: "Old Slide", left: { body: "A" }, right: { body: "B" } } });
      `,
      baseDeck,
    );
    expect(initExec.ok).toBe(true);

    const adapter = new PureTsPptxAdapter();
    const baseExport = await adapter.exportPptx(initExec.deck);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-splice-"));
    const cacheDir = path.join(tmpDir, ".forma-cache", "base-deck");
    const imported = importPptxToCache(baseExport.buffer, cacheDir);
    expect(imported.slides.length).toBe(3);

    const originalSlide1Xml = fs.readFileSync(
      path.join(cacheDir, imported.slides[0].sourceSlidePath),
      "utf-8",
    );

    const hybridDeck = createDefaultDeck("Hybrid Deck");
    hybridDeck.meta.sourcePptxCache = ".forma-cache/base-deck";
    hybridDeck.theme = imported.theme;
    hybridDeck.slides = imported.slides;
    hybridDeck.slides[1].lockedByHuman = true;

    const lockedAttempt = await executeFormaScript(
      `forma.remasterSlide("s02", "quote", { quote: "Hacked", attribution: "AI" });`,
      hybridDeck,
    );
    expect(lockedAttempt.ok).toBe(false);
    expect(lockedAttempt.error).toContain("lockedByHuman");

    const validAttempt = await executeFormaScript(
      `
      forma.remasterSlide("s03", "metric-cards", {
        heading: "Remastered KPIs",
        cards: [{ label: "ARR", value: "$5M" }, { label: "NRR", value: "130%" }]
      });
      forma.addSlide({
        archetype: "quote",
        slots: { quote: "Spliced cleanly", attribution: "Forma" }
      });
      `,
      hybridDeck,
    );
    expect(validAttempt.ok).toBe(true);

    const spliced = await adapter.exportPptx(validAttempt.deck, { projectDir: tmpDir });
    const splicedFiles = unzipSync(spliced.buffer);
    const outSlide1Xml = new TextDecoder("utf-8").decode(
      splicedFiles[imported.slides[0].sourceSlidePath],
    );
    expect(outSlide1Xml).toBe(originalSlide1Xml);

    const presXml = new TextDecoder("utf-8").decode(splicedFiles["ppt/presentation.xml"]);
    const sldIds = [...presXml.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map((m) =>
      Number.parseInt(m[1], 10),
    );
    expect(sldIds.every((id) => id >= 256)).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("auto-fits 4 KPI cards with multi-word labels, supports target:all motion, and enforces forma.lockSlide", async () => {
    const deck = createDefaultDeck("KPI & Lock Test");
    const res = await executeFormaScript(
      `
      const id = forma.addSlide({
        archetype: "metric-cards",
        slots: {
          heading: "Key Q4 Metrics",
          cards: [
            { label: "Core API Availability", value: "99.98%", delta: "+0.14% vs Q3" },
            { label: "P95 Gateway Latency", value: "42 ms", delta: "-31% YoY" },
            { label: "Quarterly Cloud Spend", value: "$1.42M", delta: "-28% per 1M req" },
            { label: "Sev-1 Customer Outages", value: "0", delta: "Down from 3 in Q2" }
          ]
        },
        motion: {
          transition: "fade",
          steps: [{ target: "all", preset: "fade", trigger: "stagger" }]
        }
      });
      forma.lockSlide(id);
      return id;
      `,
      deck,
    );

    expect(res.ok).toBe(true);
    expect(res.returnValue).toBe("s01");
    expect(res.deck.slides[0]?.lockedByHuman).toBe(true);

    const mutateLocked = await executeFormaScript(
      `forma.updateSlide("s01", { slots: { heading: "Mutated" } });`,
      res.deck,
    );
    expect(mutateLocked.ok).toBe(false);
    expect(mutateLocked.error).toContain("lockedByHuman");

    const adapter = new PureTsPptxAdapter();
    const exported = await adapter.exportPptx(res.deck);
    expect(exported.motionMatchedShapes).toBeGreaterThanOrEqual(16);
    const files = unzipSync(exported.buffer);
    const xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide1.xml"]);
    expect(xml).toContain('grpId="0"');
    expect(validateSlideXml(xml).ok).toBe(true);
  });
});
