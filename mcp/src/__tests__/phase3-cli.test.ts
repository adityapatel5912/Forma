import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { startStudioServer } from "../studio/server.js";

const execFileAsync = promisify(execFile);
const CLI_ENTRY = path.resolve(process.cwd(), "dist/cli/index.js");

async function runCli(args: string[], cwd = process.cwd()): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [CLI_ENTRY, ...args], { cwd });
}

describe("Phase 3: Forma CLI v0.2 Commands & 3-Track Bench", () => {
  it("executes init, exec, build, restyle, preview, clone-brand, diff, and bench cleanly", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "forma-cli-v02-"));

    try {
      // 1. forma init [name] --combo <id>
      const projDir = path.join(tmpDir, "launch-deck");
      const initOut = await runCli(["init", projDir, "--combo", "swiss-keynote", "--json"]);
      const initJson = JSON.parse(initOut.stdout);
      expect(initJson.ok).toBe(true);
      expect(initJson.combo).toBe("swiss-keynote");
      expect(fs.existsSync(path.join(projDir, "deck.forma.json"))).toBe(true);

      // 2. forma exec + forma build (with 1-line telemetry bar)
      await runCli([
        "exec",
        "-d",
        projDir,
        "-e",
        `forma.createDeck({ title: "CLI Smoke", combo: "swiss-keynote", slides: [
          { id: "s01", archetype: "title", slots: { title: "CLI v0.2", subtitle: "Telemetry" } },
          { id: "s02", archetype: "bento", slots: { heading: "Bento", blocks: [{ colSpan: 6, kind: "metric", label: "Speed", value: "180ms", icon: "zap" }, { colSpan: 6, kind: "callout", title: "Safe", body: "0 overflows" }] } }
        ]}); forma.lockSlide("s01");`,
      ]);

      const pptxV1 = path.join(projDir, "out-v1.pptx");
      const buildOut = await runCli(["build", path.join(projDir, "deck.forma.json"), "-o", pptxV1]);
      expect(buildOut.stdout).toMatch(/2 slides · \d+ms · 0 overflows · \d+ auto-heals/);
      expect(fs.existsSync(pptxV1)).toBe(true);

      // 3. forma restyle <file> --combo <id> (preserves locked s01!)
      const pptxV2 = path.join(projDir, "out-v2.pptx");
      const restyleOut = await runCli([
        "restyle",
        path.join(projDir, "deck.forma.json"),
        "--combo",
        "obsidian-architect",
        "-o",
        pptxV2,
        "--json",
      ]);
      const restyleJson = JSON.parse(restyleOut.stdout);
      expect(restyleJson.ok).toBe(true);
      expect(restyleJson.combo).toBe("obsidian-architect");
      expect(restyleJson.skippedLocked).toBe(1);
      expect(restyleJson.updatedSlides).toBe(1);

      // 4. forma diff <old.pptx> <new.pptx> (verifies 0 byte-diff on locked s01!)
      const diffOut = await runCli(["diff", pptxV1, pptxV2, "-d", projDir, "--json"]);
      const diffJson = JSON.parse(diffOut.stdout);
      expect(diffJson.ok).toBe(true);
      expect(diffJson.protectedSlides).toBe(1);
      expect(diffJson.protectedViolations).toHaveLength(0);
      expect(diffJson.xmlErrors).toHaveLength(0);

      // 5. forma preview <out.pptx> --slides 1,2 --png
      const previewDir = path.join(projDir, "preview-out");
      const prevOut = await runCli([
        "preview",
        pptxV2,
        "--slides",
        "1,2",
        "--png",
        "-o",
        previewDir,
        "--json",
      ]);
      const prevJson = JSON.parse(prevOut.stdout);
      expect(prevJson.ok).toBe(true);
      expect(prevJson.files).toHaveLength(2);
      expect(fs.existsSync(prevJson.files[0])).toBe(true);

      // 6. forma clone-brand <corp.pptx> --save-combo <name>
      const cloneOut = await runCli([
        "clone-brand",
        pptxV2,
        "--save-combo",
        "acme-corp",
        "-d",
        projDir,
        "--json",
      ]);
      const cloneJson = JSON.parse(cloneOut.stdout);
      expect(cloneJson.ok).toBe(true);
      expect(cloneJson.comboId).toBe("acme-corp");
      expect(fs.existsSync(cloneJson.savedPath)).toBe(true);

      // Apply cloned combo via build --combo acme-corp
      const buildCloned = await runCli([
        "build",
        projDir,
        "--combo",
        "acme-corp",
        "-o",
        path.join(projDir, "out-acme.pptx"),
        "--json",
      ]);
      expect(JSON.parse(buildCloned.stdout).combo).toBe("acme-corp");

      // 7. forma bench --suite benchmarks/
      const benchDir = path.resolve(process.cwd(), "../benchmarks");
      const benchOut = await runCli(["bench", "--suite", benchDir, "--json"]);
      const benchJson = JSON.parse(benchOut.stdout);
      expect(benchJson.passed).toBe(true);
      expect(benchJson.tracks).toHaveLength(3);
      expect(benchJson.tracks.every((t: { passed: boolean }) => t.passed)).toBe(true);
      expect(benchJson.tracks[2].protectedByteDiffs).toBe(0);
      console.log("[Phase 3 Gate] 3-Track Bench:", JSON.stringify(benchJson.tracks));

      // 8. forma serve warm daemon + HTTP bridge smoke test
      const srv = await startStudioServer(projDir, 0);
      const addr = srv.address() as { port: number };
      const resp = await fetch(`http://127.0.0.1:${addr.port}/api/deck`);
      expect(resp.status).toBe(200);
      const body = (await resp.json()) as { deck: { slides: unknown[] } };
      expect(body.deck.slides).toHaveLength(2);
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20000);
});
