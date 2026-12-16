import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { startStudioServer } from "../studio/server.js";

describe("Phase 4: Browser Studio Daemon, AI Director, Combo Preview, Revert & PPTX Download", () => {
  it("serves built studio UI, supports live combo hover-preview, AI Director execution + 1-click Revert, and .pptx download", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-studio-v02-"));
    const srv = await startStudioServer(tmpDir, 0);
    const addr = srv.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Serves built HTML + design tokens
      const htmlRes = await fetch(base);
      expect(htmlRes.status).toBe(200);
      const html = await htmlRes.text();
      expect(html).toContain("Forma Slides Studio v0.2");
      const sessMatch = /window\.__FORMA_SESSION__\s*=\s*"([^"]+)"/.exec(html);
      expect(sessMatch).not.toBeNull();
      const sessionToken = sessMatch![1];
      const authHeaders = { "Content-Type": "application/json", "X-Forma-Session": sessionToken };

      const stateRes = await fetch(`${base}/api/deck`);
      const state = (await stateRes.json()) as {
        combos: Array<{ id: string }>;
        tokens: { themes: { light: { stageBackdrop: string }; dark: { stageBackdrop: string } } };
      };
      expect(state.combos).toHaveLength(8);
      expect(state.tokens.themes.light.stageBackdrop).toBe("#F3F1EC");
      expect(state.tokens.themes.dark.stageBackdrop).toBe("#09090B");

      // 2. AI Director creates 8-slide Keynote in 1 call (Execution Card + touchedSlides + timings + script)
      const dirRes = await fetch(`${base}/api/director`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          prompt: "Turn notes into 8-slide Keynote",
          mode: "create",
          comboId: "swiss-keynote",
          contextRefs: [],
        }),
      });
      const dirJson = (await dirRes.json()) as {
        ok: boolean;
        deck: { slides: Array<{ id: string }> };
        canRevert: boolean;
        execution: {
          status: string;
          durationMs: number;
          script: string;
          touchedSlides: Array<{ id: string; badges: string[] }>;
          phaseTimings: { planningMs: number; shapesMs: number; lintingMs: number; motionMs: number };
        };
      };
      expect(dirJson.ok).toBe(true);
      expect(dirJson.deck.slides).toHaveLength(8);
      expect(dirJson.canRevert).toBe(true);
      expect(dirJson.execution.touchedSlides).toHaveLength(8);
      expect(dirJson.execution.script).toContain("forma.createDeck");
      expect(dirJson.execution.phaseTimings.planningMs).toBeGreaterThanOrEqual(1);

      // 3. Combo hover-preview does NOT mutate deck on disk; commit DOES
      const prevRes = await fetch(`${base}/api/combo`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ comboId: "obsidian-architect", preview: true }),
      });
      const prevJson = (await prevRes.json()) as { preview: boolean; combo: string };
      expect(prevJson.preview).toBe(true);
      expect(prevJson.combo).toBe("obsidian-architect");

      const afterPrevDeck = JSON.parse(
        fs.readFileSync(path.join(tmpDir, "deck.forma.json"), "utf-8"),
      ) as { combo?: string };
      expect(afterPrevDeck.combo).toBe("swiss-keynote");

      // 4. Surgical Ctrl+K edit on s02 + 1-click Revert restores exact 8-slide deck
      await fetch(`${base}/api/director`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          prompt: "Convert to 3-step chevron",
          mode: "surgical",
          selectedSlideId: "s02",
          contextRefs: ["@s02"],
        }),
      });
      const patchedDeck = JSON.parse(
        fs.readFileSync(path.join(tmpDir, "deck.forma.json"), "utf-8"),
      ) as { slides: Array<{ id: string; archetype: string }> };
      expect(patchedDeck.slides.find((s) => s.id === "s02")?.archetype).toBe("diagram");

      const revRes = await fetch(`${base}/api/revert`, {
        method: "POST",
        headers: { "X-Forma-Session": sessionToken },
      });
      const revJson = (await revRes.json()) as { ok: boolean; deck: { slides: Array<{ id: string; archetype: string }> } };
      expect(revJson.ok).toBe(true);
      expect(revJson.deck.slides.find((s) => s.id === "s02")?.archetype).toBe("bento");

      // 5. Export & binary .pptx download passes strict XML validation
      const expRes = await fetch(`${base}/api/export`, {
        method: "POST",
        headers: { "X-Forma-Session": sessionToken },
      });
      expect(expRes.status).toBe(200);
      const dlRes = await fetch(`${base}/api/export/download`);
      expect(dlRes.status).toBe(200);
      const pptxBuf = new Uint8Array(await dlRes.arrayBuffer());
      const files = unzipSync(pptxBuf);
      for (let i = 1; i <= 8; i++) {
        const xml = new TextDecoder("utf-8").decode(files[`ppt/slides/slide${i}.xml`]);
        expect(validateSlideXml(xml).ok).toBe(true);
      }
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
