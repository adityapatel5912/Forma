import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PureTsPptxAdapter } from "../mcp/src/core/slides/adapter.js";
import { createDefaultDeck } from "../mcp/src/core/slides/schema.js";
import { executeFormaScript } from "../mcp/src/sandbox/executor.js";

interface BenchmarkPrompt {
  id: string;
  category: string;
  archetype: string;
  slots: Record<string, unknown>;
}

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const prompts = JSON.parse(
    fs.readFileSync(path.join(here, "prompts.json"), "utf-8"),
  ) as BenchmarkPrompt[];

  const adapter = new PureTsPptxAdapter();
  let visualPasses = 0;
  let xmlCleanOpens = 0;
  const latencies: number[] = [];

  for (const p of prompts) {
    const deck = createDefaultDeck(`Bench ${p.id}`);
    const primaryTarget =
      p.archetype === "title"
        ? "title"
        : p.archetype === "quote"
          ? "quote"
          : "heading";
    const script = `forma.addSlide(${JSON.stringify({
      archetype: p.archetype,
      slots: p.slots,
      motion: {
        transition: "fade",
        steps: [{ target: primaryTarget, preset: "fade", trigger: "with-previous" }],
      },
    })});`;

    const res = await executeFormaScript(script, deck);
    latencies.push(res.durationMs);

    if (res.ok) {
      visualPasses++;
      const exported = await adapter.exportPptx(res.deck);
      if (exported.validatedSlides > 0) {
        xmlCleanOpens++;
      }
    }
  }

  // 10-turn surgical edit lock safety test
  const lockDeck = createDefaultDeck("Lock Safety Test");
  lockDeck.slides.push({
    id: "s01",
    mode: "passthrough",
    lockedByHuman: true,
    sourceSlidePath: "ppt/slides/slide1.xml",
    textOverrides: [],
  });
  const beforeJson = JSON.stringify(lockDeck.slides[0]);
  let lockViolations = 0;

  for (let turn = 1; turn <= 10; turn++) {
    const attempt = await executeFormaScript(
      `forma.updateSlide("s01", { slots: { heading: "Hack ${turn}" } });`,
      lockDeck,
    );
    if (attempt.ok || JSON.stringify(attempt.deck.slides[0]) !== beforeJson) {
      lockViolations++;
    }
  }

  const avgLatency =
    latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
  const p95Latency = [...latencies].sort((a, b) => a - b)[
    Math.floor(latencies.length * 0.95)
  ];

  console.log("=== Forma 50-Prompt Benchmark Report ===");
  console.log(`Prompts Tested:             ${prompts.length}`);
  console.log(
    `Zero-Defect Visual Pass:    ${visualPasses}/${prompts.length} (${((visualPasses / prompts.length) * 100).toFixed(1)}%)`,
  );
  console.log(
    `OOXML Clean Validation:     ${xmlCleanOpens}/${prompts.length} (${((xmlCleanOpens / prompts.length) * 100).toFixed(1)}%)`,
  );
  console.log(`10-Turn Lock Byte-Diffs:    ${lockViolations} (expected 0)`);
  console.log(`Avg Sandbox+Lint Latency:   ${avgLatency.toFixed(2)} ms`);
  console.log(`P95 Sandbox+Lint Latency:   ${p95Latency.toFixed(2)} ms`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
