import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listAllCombos } from "../core/slides/combos/index.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { normalizeSlideInput } from "../core/slides/normalizer/index.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { getLucideIconCount, resolveLucideIcon } from "../core/slides/shapes/lucide.js";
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

describe("Phase 1: Warm Daemon, 8 Combos, Normalizer, Auto-Heal & Slim MCP/Skill", () => {
  it("enforces zero DOM/React/Vite imports and erasable TS across all core/ subdirectories", () => {
    const coreFiles = collectTsFiles(path.resolve(process.cwd(), "src/core"));
    expect(coreFiles.length).toBeGreaterThanOrEqual(11);
    for (const file of coreFiles) {
      const content = fs.readFileSync(file, "utf-8");
      expect(content).not.toMatch(/from\s+["']react["']/);
      expect(content).not.toMatch(/from\s+["']vite["']/);
      expect(content).not.toMatch(/\bdocument\./);
      expect(content).not.toMatch(/\bwindow\./);
      const stripped = stripTypeScriptTypes(content, { mode: "strip" });
      expect(stripped.length).toBeGreaterThan(20);
    }
  });

  it("pre-warms fonts, 150+ Lucide icons, 8 combos, and compiles an 8-slide deck in < 300ms", async () => {
    const stats = await warmUpFormaRuntime();
    expect(stats.warm).toBe(true);
    expect(stats.quickJsReady).toBe(true);
    expect(stats.combosCount).toBeGreaterThanOrEqual(8);
    expect(getLucideIconCount()).toBeGreaterThanOrEqual(150);
    expect(listAllCombos()).toHaveLength(8);

    const script = `
      const report = forma.createDeck({
        title: "Forma v0.2 Speed Gate",
        combo: "swiss-keynote",
        slides: [
          { id: "s01", archetype: "title", slots: { title: "Forma v0.2 Launch", subtitle: "1-Turn Editorial Decks", footer: "Dec 2026" } },
          { id: "s02", archetype: "agenda", slots: { heading: "Agenda", items: [{ title: "Speed", description: "<300ms warm compile" }, { title: "Shapes", description: "Glued diagrams & SVG" }, { title: "Motion", description: "Morph + easing" }] } },
          { id: "s03", archetype: "bento", slots: {
            heading: "Platform Velocity",
            blocks: [
              { colSpan: 4, rowSpan: 1, kind: "metric", label: "Warm Compile", value: "140ms", delta: "0 retries", icon: "zap", morphKey: "kpi" },
              { colSpan: 8, rowSpan: 1, kind: "bullets", title: "Highlights", icon: "layers", items: ["Pre-warmed QuickJS", "150 Lucide vectors", "4-stage auto-heal"] },
              { colSpan: 12, rowSpan: 1, kind: "chart", title: "Turns Needed", chart: { type: "bar", labels: ["Raw AI", "v0.1", "v0.2"], series: [{ name: "Turns", values: [5, 2, 1] }] } }
            ]
          }},
          { id: "s04", archetype: "diagram", slots: {
            heading: "Glued Architecture",
            diagramType: "architecture",
            nodes: [
              { id: "n1", label: "MCP", icon: "plug" },
              { id: "n2", label: "Normalizer", icon: "wand-2", highlight: true },
              { id: "n3", label: "PPTX", icon: "check-circle" }
            ],
            edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }]
          }},
          { id: "s05", archetype: "metric-cards", slots: { heading: "Key Benchmarks", cards: [{ label: "Visual Pass", value: "100%", delta: "0 overlaps" }, { label: "Clean Opens", value: "100%", delta: "0 repairs" }, { label: "Lock Diff", value: "0 B", delta: "Host guard" }] } },
          { id: "s06", archetype: "two-column", slots: { heading: "Editorial Focus", left: { title: "Before", bullets: ["Chat bubbles", "Manual retries"] }, right: { title: "After", bullets: ["AI Director", "1-turn commit"] } } },
          { id: "s07", archetype: "timeline", slots: { heading: "Rollout", milestones: [{ date: "P1", title: "Warm Core" }, { date: "P2", title: "Shapes & Morph" }, { date: "P3", title: "CLI & Studio" }] } },
          { id: "s08", archetype: "quote", slots: { quote: "Design grammar + math beats screenshot loops.", attribution: "Forma v0.2", role: "Lead Systems" } }
        ]
      });
      return report;
    `;

    // Prime V8 + QuickJS bridge once, then time warm 8-slide execute()
    await executeFormaScript(`return forma.getOutline().length;`, createDefaultDeck("Prime"));
    const res = await executeFormaScript(script, createDefaultDeck("Warm Gate"));
    expect(res.ok, `${res.error} :: ${JSON.stringify(res.lintErrors)}`).toBe(true);
    expect(res.deck.slides).toHaveLength(8);
    expect(res.durationMs).toBeLessThan(300);
    console.log(`[Phase 1 Gate] Warm 8-slide execute() durationMs = ${res.durationMs.toFixed(2)} ms`);
  });

  it("restyles unlocked slides with applyCombo in < 100ms while preserving locked & passthrough slides", async () => {
    await warmUpFormaRuntime();
    const deck = createDefaultDeck("Combo Switch");
    deck.slides.push({
      id: "s01",
      mode: "passthrough",
      lockedByHuman: true,
      sourceSlidePath: "ppt/slides/slide1.xml",
      textOverrides: [],
    });

    const buildRes = await executeFormaScript(
      `
      forma.addSlide({ id: "s02", archetype: "title", slots: { title: "Locked Native" } });
      forma.lockSlide("s02");
      forma.addSlide({ id: "s03", archetype: "metric-cards", slots: { heading: "KPIs", cards: [{ label: "ARR", value: "$4M" }, { label: "NRR", value: "124%" }] } });
      `,
      deck,
    );
    expect(buildRes.ok).toBe(true);

    const restyleRes = await executeFormaScript(
      `return forma.applyCombo("obsidian-architect");`,
      buildRes.deck,
    );
    expect(restyleRes.ok).toBe(true);
    const report = restyleRes.returnValue as { combo: string; skippedLocked: number; durationMs: number };
    expect(report.combo).toBe("obsidian-architect");
    expect(report.skippedLocked).toBe(2);
    expect(report.durationMs).toBeLessThan(100);
    expect(restyleRes.deck.slides[0]?.mode).toBe("passthrough");
    expect(restyleRes.deck.slides[1]?.lockedByHuman).toBe(true);
    expect((restyleRes.deck.slides[2] as { combo?: string }).combo).toBe("obsidian-architect");
  });

  it("normalizes LLM alias drift, fuzzy icons, variety streaks, and 4-stage auto-heal", async () => {
    await warmUpFormaRuntime();
    expect(resolveLucideIcon("growth-chart").name).toBe("trending-up");
    expect(resolveLucideIcon("ai-brain").name).toBe("brain");

    const norm = normalizeSlideInput({
      layout: "metric-cards",
      title: "Q4 KPIs",
      kpi: [{ name: "ARR", value: "$4.2M", change: "+38%" }, { name: "NRR", value: "124%" }],
    });
    expect(norm.archetype).toBe("metric-cards");
    expect(norm.slots.heading).toBe("Q4 KPIs");
    expect(Array.isArray(norm.slots.cards)).toBe(true);

    // Variety enforcer + 4-stage auto-heal on >35% overflow
    const res = await executeFormaScript(
      `
      return forma.createDeck({
        title: "Auto-Heal & Variety",
        combo: "swiss-keynote",
        slides: [
          { archetype: "two-column", slots: { heading: "Dense Slide", left: { title: "Long", bullets: Array.from({ length: 28 }, (_, i) => "Strategic initiative item #" + (i + 1) + " delivering measurable revenue impact across enterprise accounts") }, right: { title: "Short", bullets: ["Clean summary"] } } },
          { archetype: "two-column", slots: { heading: "Streak 2", left: { body: "Alpha" }, right: { body: "Beta" } } }
        ]
      });
      `,
      createDefaultDeck("Heal Test"),
    );
    expect(res.ok, `${res.error} :: ${JSON.stringify(res.lintErrors)}`).toBe(true);
    const report = res.returnValue as { autoHeals: number; varietyUpgrades: unknown[]; slideCount: number };
    expect(report.autoHeals).toBeGreaterThanOrEqual(1);
    expect(report.slideCount).toBeGreaterThanOrEqual(3); // Dense slide split onto s01b!
    expect(report.varietyUpgrades.length).toBeGreaterThanOrEqual(1); // Streak 2 upgraded to bento!
  });

  it("enforces slim MCP (<=800 tokens) and slim SKILL.md (<=350 tokens) budgets", () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), "src/mcp/contracts.ts"), "utf-8");
    const match = /const FORMA_SDK_CONTRACT = `([\s\S]*?)`\.trim\(\);/.exec(serverSrc);
    expect(match).not.toBeNull();
    const contractText = match![1];
    // Conservative token estimate (~chars / 3.8 or words * 1.35)
    const approxMcpTokens = Math.ceil(contractText.length / 3.6);
    expect(approxMcpTokens).toBeLessThanOrEqual(800);

    const skillPath = path.resolve(process.cwd(), "../skills/forma-slides/SKILL.md");
    const skillText = fs.readFileSync(skillPath, "utf-8");
    const approxSkillTokens = Math.ceil(skillText.length / 3.6);
    expect(approxSkillTokens).toBeLessThanOrEqual(350);
    console.log(`[Phase 1 Gate] MCP contract ~${approxMcpTokens} tokens (${contractText.length} chars), SKILL.md ~${approxSkillTokens} tokens (${skillText.length} chars)`);
  });
});
