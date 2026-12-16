import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createProjectManifest, saveProjectManifest } from "../core/shared/project.js";
import { auditXlsxBuffer } from "../core/sheets/linter.js";
import { createDefaultDeck } from "../core/slides/schema.js";
import { startStudioServer } from "../studio/server.js";

describe("Phase 5: Unified Forma Hub, Sheets Studio, Links Drawer & Brand Assets", () => {
  it("serves Unified Hub UI, brand assets, Sheets grid/combo/lock/director/revert/xlsx download & Links sync", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-studio-hub-"));
    fs.mkdirSync(path.join(tmpDir, "slides"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "sheets"), { recursive: true });

    const deck = createDefaultDeck("Q4 Hub Deck");
    deck.slides.push({
      id: "s01",
      mode: "native",
      lockedByHuman: false,
      archetype: "title",
      slots: { title: "Q4 Package", subtitle: "Exit ARR: {{links.q4_arr}}" },
    });
    fs.writeFileSync(path.join(tmpDir, "slides/deck.forma.json"), JSON.stringify(deck, null, 2));

    const manifest = createProjectManifest("Q4 Hub Package", {
      activeComboFamily: "emerald-executive",
    });
    manifest.artifacts.sheets.push({
      id: "model",
      path: "sheets/model.forma.json",
      exportPath: "exports/model.xlsx",
    });
    manifest.artifacts.slides.push({
      id: "deck",
      path: "slides/deck.forma.json",
      exportPath: "exports/deck.pptx",
    });
    manifest.links.q4_arr = {
      kind: "scalar",
      source: { artifactId: "model", sheet: "Summary", ref: "D10" },
      formula: "=B10+C10",
      raw: 7.2,
      formatted: "$7.2M",
      formatType: "currency_m",
      hash: "sha256:seed",
      verifiedBy: "static-fallback",
      consumers: [{ artifactId: "deck", slideId: "s01", slot: "subtitle" }],
    };
    saveProjectManifest(tmpDir, manifest);

    const srv = await startStudioServer(tmpDir, 0);
    const addr = srv.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Serves built Unified Hub HTML & per-app brand assets
      const htmlRes = await fetch(base);
      expect(htmlRes.status).toBe(200);
      const html = await htmlRes.text();
      expect(html).toContain("Forma Slides Studio v0.2");
      const sessMatch = /window\.__FORMA_SESSION__\s*=\s*"([^"]+)"/.exec(html);
      expect(sessMatch).not.toBeNull();
      const sessionToken = sessMatch![1];
      const authHeaders = { "Content-Type": "application/json", "X-Forma-Session": sessionToken };

      const sheetsIcon = await fetch(`${base}/brand/sheets/icon.png`);
      expect(sheetsIcon.status).toBe(200);
      const slidesIcon = await fetch(`${base}/brand/slides/icon.png`);
      expect(slidesIcon.status).toBe(200);
      // forma/icon.png is absent (triggers UI vector fallback)
      const formaIcon = await fetch(`${base}/brand/forma/icon.png`);
      expect(formaIcon.status).toBe(404);

      // 2. Unified /api/suite & tokens.apps
      const suiteRes = await fetch(`${base}/api/suite`);
      expect(suiteRes.status).toBe(200);
      const suite = (await suiteRes.json()) as {
        isProject: boolean;
        sheetsState: {
          combos: Array<{ id: string }>;
          grids: Array<{ name: string; charts: unknown[] }>;
          audit: { ok: boolean; formulaCount: number };
        };
        deckState: {
          tokens: { apps?: { slides?: { accent: string }; sheets?: { accent: string } } };
        };
      };
      expect(suite.isProject).toBe(true);
      expect(suite.sheetsState.combos).toHaveLength(6);
      expect(suite.sheetsState.grids).toHaveLength(2);
      expect(suite.sheetsState.audit.ok).toBe(true);
      expect(suite.sheetsState.audit.formulaCount).toBeGreaterThanOrEqual(8);
      expect(suite.deckState.tokens.apps?.slides?.accent).toBe("#E84D37");
      expect(suite.deckState.tokens.apps?.sheets?.accent).toBe("#16A34A");

      // 3. Sheet Combo preview does NOT mutate disk; commit persists
      const prevCombo = await fetch(`${base}/api/sheets/combo`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ comboId: "wall-street-model", preview: true }),
      });
      const prevComboJson = (await prevCombo.json()) as { preview: boolean; combo: { id: string } };
      expect(prevComboJson.preview).toBe(true);
      expect(prevComboJson.combo.id).toBe("wall-street-model");

      const commitCombo = await fetch(`${base}/api/sheets/combo`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ comboId: "boardroom-financial", preview: false }),
      });
      expect(commitCombo.status).toBe(200);
      const savedBook = JSON.parse(
        fs.readFileSync(path.join(tmpDir, "sheets/model.forma.json"), "utf-8"),
      ) as { combo: string };
      expect(savedBook.combo).toBe("boardroom-financial");

      // 4. Host-enforced lock & cell patch
      const lockRes = await fetch(`${base}/api/sheets/lock`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ sheet: "Assumptions", range: "B2", locked: true }),
      });
      expect(lockRes.status).toBe(200);

      const blockedPatch = await fetch(`${base}/api/sheets/cell`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ sheet: "Assumptions", cell: "B2", value: 99.9 }),
      });
      expect(blockedPatch.status).toBe(400);

      // 5. Editorial AI Director Sheets action + 1-click Revert
      const dirRes = await fetch(`${base}/api/sheets/director`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          prompt: "Switch to emerald-executive combo",
          selectedSheet: "Summary",
        }),
      });
      const dirJson = (await dirRes.json()) as {
        ok: boolean;
        execution: { status: string; formulaCount: number; changedTabs: string[] };
        sheetsState: { combo: { id: string }; canRevert: boolean };
      };
      expect(dirJson.ok).toBe(true);
      expect(dirJson.execution.formulaCount).toBeGreaterThanOrEqual(8);
      expect(dirJson.sheetsState.combo.id).toBe("emerald-executive");
      expect(dirJson.sheetsState.canRevert).toBe(true);

      const revRes = await fetch(`${base}/api/sheets/revert`, {
        method: "POST",
        headers: { "X-Forma-Session": sessionToken },
      });
      const revJson = (await revRes.json()) as { ok: boolean; combo: { id: string } };
      expect(revJson.ok).toBe(true);
      expect(revJson.combo.id).toBe("boardroom-financial");

      // 6. Export & download .xlsx passes auditXlsxBuffer
      const dlRes = await fetch(`${base}/api/sheets/export/download`);
      expect(dlRes.status).toBe(200);
      const xlsxBytes = new Uint8Array(await dlRes.arrayBuffer());
      const auditOut = await auditXlsxBuffer(xlsxBytes);
      expect(auditOut.ok).toBe(true);

      // 7. Links Sync All + Unlock & Sync endpoints work end-to-end
      const syncRes = await fetch(`${base}/api/links/sync`, {
        method: "POST",
        headers: { "X-Forma-Session": sessionToken },
      });
      expect(syncRes.status).toBe(200);
      const syncJson = (await syncRes.json()) as { ok: boolean };
      expect(syncJson.ok).toBe(true);

      const unlockRes = await fetch(`${base}/api/links/unlock-and-sync`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ slideId: "s01" }),
      });
      expect(unlockRes.status).toBe(200);
      const unlockJson = (await unlockRes.json()) as {
        ok: boolean;
        suiteState: { staleLockedConsumers: unknown[] };
      };
      expect(unlockJson.ok).toBe(true);
      expect(unlockJson.suiteState.staleLockedConsumers).toEqual([]);
    } finally {
      srv.closeAllConnections?.();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20000);
});
