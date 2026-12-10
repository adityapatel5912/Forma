import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { runV03SuiteBenchmark } from "../core/shared/bench-suite.js";

const execFileAsync = promisify(execFile);

describe("Phase 6: Benchmark 07 (Suite Moat Proof)", () => {
  it("builds a 3-tab SaaS model (40+ formulas, 2 charts) + 6-slide linked deck and syncs locked Turn 2 edits cleanly", async () => {
    const repoRoot = path.resolve(process.cwd(), "..");
    const suiteDir = path.join(repoRoot, "benchmarks", "bench-07-suite-model-sync");

    const metrics = await runV03SuiteBenchmark(suiteDir, { writeReport: false });

    expect(metrics.version).toBe("0.3.0");
    expect(metrics.turn1.sheetCount).toBe(3);
    expect(metrics.turn1.formulaCount).toBeGreaterThanOrEqual(40);
    expect(metrics.turn1.sheetChartCount).toBeGreaterThanOrEqual(2);
    expect(metrics.turn1.slideCount).toBe(6);
    expect(metrics.turn1.slideOverflows).toBe(0);
    expect(metrics.turn1.slideOverlaps).toBe(0);
    expect(metrics.turn1.formulaErrors).toBe(0);
    expect(metrics.turn1.hardcodedTotals).toBe(0);
    expect(metrics.turn1.truncationViolations).toBe(0);

    expect(metrics.turn2.lockBlockedHostMutation).toBe(true);
    expect(metrics.turn2.changedLinks.length).toBeGreaterThanOrEqual(3);
    expect(metrics.turn2.updatedSlides).toEqual(expect.arrayContaining(["s02", "s03", "s05", "s06"]));
    expect(metrics.turn2.updatedSlides).not.toContain("s01");
    expect(metrics.turn2.staleLockedConsumers.some((entry) => entry.startsWith("s01 "))).toBe(true);
    expect(metrics.turn2.lockedRangeByteDiffs).toBe(0);
    expect(metrics.turn2.lockedSlideByteDiffs).toBe(0);
    expect(metrics.turn2.crossAppMismatches).toBe(0);
    expect(metrics.turn2.formulaErrors).toBe(0);
    expect(metrics.turn2.hardcodedTotals).toBe(0);
    expect(metrics.turn2.truncationViolations).toBe(0);
    expect(metrics.totals.passed).toBe(true);
  }, 25_000);

  it("supports `forma bench --suite benchmarks/bench-07-suite-model-sync --json` from the built CLI", async () => {
    const repoRoot = path.resolve(process.cwd(), "..");
    const cliEntry = path.join(process.cwd(), "dist", "cli", "index.js");
    expect(fs.existsSync(cliEntry)).toBe(true);

    const { stdout } = await execFileAsync(
      process.execPath,
      [cliEntry, "bench", "--suite", path.join(repoRoot, "benchmarks", "bench-07-suite-model-sync"), "--no-write", "--json"],
      { cwd: process.cwd(), timeout: 25_000 },
    );

    const parsed = JSON.parse(stdout) as {
      benchmark: string;
      totals: {
        formulaCount: number;
        formulaErrors: number;
        hardcodedTotals: number;
        truncationViolations: number;
        crossAppMismatches: number;
        lockedRangeByteDiffs: number;
        lockedSlideByteDiffs: number;
        passed: boolean;
      };
    };

    expect(parsed.benchmark).toBe("bench-07-suite-model-sync");
    expect(parsed.totals.passed).toBe(true);
    expect(parsed.totals.formulaCount).toBeGreaterThanOrEqual(40);
    expect(parsed.totals.formulaErrors).toBe(0);
    expect(parsed.totals.hardcodedTotals).toBe(0);
    expect(parsed.totals.truncationViolations).toBe(0);
    expect(parsed.totals.crossAppMismatches).toBe(0);
    expect(parsed.totals.lockedRangeByteDiffs).toBe(0);
    expect(parsed.totals.lockedSlideByteDiffs).toBe(0);
  }, 25_000);
});
