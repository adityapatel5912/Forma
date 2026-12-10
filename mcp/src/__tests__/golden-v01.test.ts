import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { lintDeck } from "../core/slides/linter.js";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { DeckDocumentSchema } from "../core/slides/schema.js";

/**
 * Golden v0.1 Regression Test
 * Captured from the working animated 8-slide demo-deck pipeline before any v0.2 edits.
 * Every v0.2 phase must keep this pipeline passing with zero PowerPoint repair dialogs.
 */
describe("Golden v0.1 Animated PPTX Regression", () => {
  it("exports demo-deck/deck.forma.json with identical XML structure invariants and strict namespace-aware validation", async () => {
    const deckPath = path.resolve(process.cwd(), "../demo-deck/deck.forma.json");
    const raw = JSON.parse(fs.readFileSync(deckPath, "utf-8"));
    const deck = DeckDocumentSchema.parse(raw);

    const lint = lintDeck(deck);
    expect(lint.ok).toBe(true);
    expect(lint.errors).toHaveLength(0);

    const adapter = new PureTsPptxAdapter();
    const exported = await adapter.exportPptx(deck);

    expect(exported.validatedSlides).toBe(8);
    expect(exported.motionMatchedSteps).toBe(11);
    expect(exported.motionMatchedShapes).toBeGreaterThanOrEqual(60);

    const files = unzipSync(exported.buffer);
    expect(files["ppt/presentation.xml"]).toBeDefined();
    expect(files["[Content_Types].xml"]).toBeDefined();

    const expectedTransitions = [
      "<p:fade",
      "<p:wipe",
      "<p:split",
      "<p:push",
      "<p:cover",
      "<p:uncover",
      "<p:zoom",
      "<p:fade",
    ];

    for (let i = 1; i <= 8; i++) {
      const xmlBytes = files[`ppt/slides/slide${i}.xml`];
      expect(xmlBytes).toBeDefined();
      const xml = new TextDecoder("utf-8").decode(xmlBytes);
      const val = validateSlideXml(xml);
      expect(val.ok, `slide${i}.xml validation failed: ${val.errors.join("; ")}`).toBe(true);

      // Must remain 7-bit ASCII XML (non-ASCII encoded via &#xHEX;)
      expect(/[^\x00-\x7E]/.test(xml)).toBe(false);

      // Must contain expected transition and timing blocks and valid top-level child order
      expect(xml).toContain(expectedTransitions[i - 1]);
      expect(xml).toContain("<p:timing>");
      const cSldIdx = xml.indexOf("<p:cSld");
      const clrMapIdx = xml.indexOf("<p:clrMapOvr");
      expect(cSldIdx).toBeGreaterThan(-1);
      expect(clrMapIdx).toBeGreaterThan(cSldIdx);
      if (i !== 5) {
        // Note: v0.1 baseline has table <p:extLst> inside slide5 <p:graphicFrame>; fixed in v0.2 Phase 2
        const transIdx = xml.indexOf("<p:transition");
        const timingIdx = xml.indexOf("<p:timing");
        expect(transIdx).toBeGreaterThan(clrMapIdx);
        expect(timingIdx).toBeGreaterThan(transIdx);
      }
    }
  });
});
