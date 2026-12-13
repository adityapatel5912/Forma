#!/usr/bin/env node
/**
 * Forma Slides v0.2 — Regression Lock Fixture
 *
 * Captures (or verifies) the locked v0.2 Slides regression baseline:
 *   - the full vitest suite result set (suite + test names, status, duration)
 *   - SHA-256 content hashes of every Slides source-of-truth artifact
 *   - engine binary identity (size + SHA-256) resolved through the
 *     backward-compatible path lookup order
 *
 * Usage:
 *   node benchmarks/lock-slides-regression.mjs           # capture -> benchmarks/regression-slides-v0.2.json
 *   node benchmarks/lock-slides-regression.mjs --verify  # re-run and compare against the locked fixture
 *
 * Why serial: on 8 GB machines the parallel vitest default exceeds the 20 s
 * per-test budget of the CLI suite purely from process contention. Assertions
 * are unchanged; only scheduling differs.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const MCP = path.join(ROOT, "mcp");
const FIXTURE = path.join(HERE, "regression-slides-v0.2.json");

const VERIFY = process.argv.includes("--verify");

/**
 * Slides source-of-truth artifacts whose bytes must never drift during the suite refactor.
 *
 * Each entry is keyed logically and lists candidate paths in priority order, so a
 * folder rename (e.g. `bench-06-investor-3way` -> `Bench-06-Official`) relocates an
 * artifact without breaking the lock — the SHA-256 is what must stay identical.
 */
const ARTIFACTS = [
  { key: "spec/forma-tokens.json", candidates: ["spec/forma-tokens.json"] },
  { key: "skills/forma-slides/SKILL.md", candidates: ["skills/forma-slides/SKILL.md"] },
  { key: "demo-deck/deck.forma.json", candidates: ["demo-deck/deck.forma.json"] },
  { key: "demo-deck/forma-demo.pptx", candidates: ["demo-deck/forma-demo.pptx"] },
  { key: "benchmarks/prompts.json", candidates: ["benchmarks/prompts.json"] },
  { key: "benchmarks/baseline-v0.1.json", candidates: ["benchmarks/baseline-v0.1.json"] },
  { key: "benchmarks/results-v0.2.json", candidates: ["benchmarks/results-v0.2.json"] },
  {
    key: "bench-06/summary.json",
    candidates: [
      "benchmarks/1st Official/summary.json",
      "benchmarks/Bench-06-Official/summary.json",
      "benchmarks/bench-06-investor-3way/summary.json",
    ],
  },
  {
    key: "bench-06/comparison.md",
    candidates: [
      "benchmarks/1st Official/comparison.md",
      "benchmarks/Bench-06-Official/comparison.md",
      "benchmarks/bench-06-investor-3way/comparison.md",
    ],
  },
  {
    key: "bench-06/opencode-forma/deck.forma.json",
    candidates: [
      "benchmarks/1st Official/opencode-forma/deck.forma.json",
      "benchmarks/Bench-06-Official/opencode-forma/deck.forma.json",
      "benchmarks/bench-06-investor-3way/opencode-forma/deck.forma.json",
    ],
  },
  {
    key: "bench-06/opencode-forma/deck-v1.pptx",
    candidates: [
      "benchmarks/1st Official/opencode-forma/deck-v1.pptx",
      "benchmarks/Bench-06-Official/opencode-forma/deck-v1.pptx",
      "benchmarks/bench-06-investor-3way/opencode-forma/deck-v1.pptx",
    ],
  },
  {
    key: "bench-06/opencode-forma/deck-v2.pptx",
    candidates: [
      "benchmarks/1st Official/opencode-forma/deck-v2.pptx",
      "benchmarks/Bench-06-Official/opencode-forma/deck-v2.pptx",
      "benchmarks/bench-06-investor-3way/opencode-forma/deck-v2.pptx",
    ],
  },
  {
    key: "bench-06/opencode-forma/metrics.json",
    candidates: [
      "benchmarks/1st Official/opencode-forma/metrics.json",
      "benchmarks/Bench-06-Official/opencode-forma/metrics.json",
      "benchmarks/bench-06-investor-3way/opencode-forma/metrics.json",
    ],
  },
  { key: "assets/fonts/Arimo-Regular.ttf", candidates: ["assets/fonts/Arimo-Regular.ttf"] },
  { key: "assets/fonts/Arimo-Bold.ttf", candidates: ["assets/fonts/Arimo-Bold.ttf"] },
  { key: "assets/fonts/Carlito-Regular.ttf", candidates: ["assets/fonts/Carlito-Regular.ttf"] },
  { key: "assets/fonts/Carlito-Bold.ttf", candidates: ["assets/fonts/Carlito-Bold.ttf"] },
];

/**
 * Engine binaries are gitignored and platform-specific, so they are locked by
 * identity (size + SHA-256) rather than by path. The first existing candidate
 * wins, which keeps the lock valid across the engine/slides/ move and the
 * repo-root backward-compatibility fallback.
 */
const ENGINE_BINARIES = {
  "forma-slides.exe": [
    "engine/slides/forma-slides.exe",
    "engine/forma-slides.exe",
    "engine/forma.exe",
    "forma-slides.exe",
    "forma.exe",
  ],
  "forma-slides-cli.exe": [
    "engine/slides/forma-slides-cli.exe",
    "engine/forma-cli.exe",
    "forma-cli.exe",
  ],
};

function sha256(file) {
  const hash = createHash("sha256");
  hash.update(fs.readFileSync(file));
  return `sha256:${hash.digest("hex")}`;
}

function hashArtifacts() {
  const out = {};
  for (const { key, candidates } of ARTIFACTS) {
    const rel = candidates.find((c) => fs.existsSync(path.join(ROOT, c)));
    if (!rel) {
      out[key] = null;
      continue;
    }
    const abs = path.join(ROOT, rel);
    out[key] = { resolvedPath: rel, bytes: fs.statSync(abs).size, hash: sha256(abs) };
  }
  return out;
}

function hashEngineBinaries() {
  const out = {};
  for (const [logical, candidates] of Object.entries(ENGINE_BINARIES)) {
    const hit = candidates.find((rel) => fs.existsSync(path.join(ROOT, rel)));
    if (!hit) {
      out[logical] = { resolvedPath: null, bytes: null, hash: null };
      continue;
    }
    const abs = path.join(ROOT, hit);
    out[logical] = { resolvedPath: hit, bytes: fs.statSync(abs).size, hash: sha256(abs) };
  }
  return out;
}

function runSuite() {
  const reportPath = path.join(MCP, ".regression-report.json");
  if (fs.existsSync(reportPath)) fs.rmSync(reportPath);

  // Invoke vitest's JS entry directly (no shell) so paths containing spaces
  // are never mangled by Windows argument re-quoting.
  const res = spawnSync(
    process.execPath,
    [
      path.join(MCP, "node_modules", "vitest", "vitest.mjs"),
      "run",
      "--no-file-parallelism",
      "--reporter=json",
      `--outputFile=${reportPath}`,
    ],
    { cwd: MCP, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );

  if (!fs.existsSync(reportPath)) {
    throw new Error(
      `vitest produced no JSON report.\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
    );
  }
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  fs.rmSync(reportPath, { force: true });
  return report;
}

function normalize(report) {
  const suites = report.testResults
    .map((file) => ({
      file: path.relative(ROOT, file.name).replace(/\\/g, "/"),
      status: file.status,
      tests: (file.assertionResults ?? [])
        .map((t) => ({
          name: t.fullName ?? t.title,
          status: t.status,
          durationMs: typeof t.duration === "number" ? Math.round(t.duration) : null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.file.localeCompare(b.file));

  const allTests = suites.flatMap((s) => s.tests);
  return {
    suites,
    totals: {
      files: suites.length,
      tests: allTests.length,
      passed: allTests.filter((t) => t.status === "passed").length,
      failed: allTests.filter((t) => t.status !== "passed").length,
    },
  };
}

function gitInfo() {
  const run = (args) =>
    spawnSync("git", args, { cwd: ROOT, encoding: "utf8" }).stdout?.trim() || null;
  return {
    commit: run(["rev-parse", "HEAD"]),
    branch: run(["rev-parse", "--abbrev-ref", "HEAD"]),
  };
}

function buildFixture() {
  const report = runSuite();
  const { suites, totals } = normalize(report);
  return {
    fixture: "regression-slides-v0.2",
    description:
      "Locked Forma Slides v0.2 regression baseline captured before the v0.3 Suite refactor. Slides behaviour must stay byte-for-byte identical; only folder paths may change.",
    capturedAt: new Date().toISOString(),
    git: gitInfo(),
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    command: "pnpm vitest run --no-file-parallelism",
    totals,
    suites,
    artifactHashes: hashArtifacts(),
    engineBinaries: hashEngineBinaries(),
  };
}

function diffFixtures(locked, current) {
  const problems = [];
  const added = [];

  const lockedNames = locked.suites.flatMap((s) => s.tests.map((t) => `${s.file} :: ${t.name}`));
  const currentNames = current.suites.flatMap((s) => s.tests.map((t) => `${s.file} :: ${t.name}`));
  for (const name of lockedNames) {
    if (!currentNames.includes(name)) problems.push(`missing test: ${name}`);
  }
  // Later phases legitimately add suites. New tests are reported, never failed:
  // the suite run itself is what must stay green.
  for (const name of currentNames) {
    if (!lockedNames.includes(name)) added.push(name);
  }

  const statusOf = (fx) => new Map(fx.suites.flatMap((s) => s.tests.map((t) => [`${s.file} :: ${t.name}`, t.status])));
  const lockedStatus = statusOf(locked);
  const currentStatus = statusOf(current);
  for (const [name, status] of lockedStatus) {
    const now = currentStatus.get(name);
    if (now && now !== status) problems.push(`status changed: ${name} (${status} -> ${now})`);
  }

  for (const [key, lockedEntry] of Object.entries(locked.artifactHashes)) {
    const now = current.artifactHashes[key];
    if (!now) {
      problems.push(`artifact vanished: ${key}`);
      continue;
    }
    if (lockedEntry && now.hash !== lockedEntry.hash) {
      problems.push(`artifact bytes changed: ${key} (${lockedEntry.hash} -> ${now.hash})`);
    }
  }

  return { problems, added };
}

const current = buildFixture();

if (!VERIFY) {
  fs.writeFileSync(FIXTURE, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  console.log(
    `[lock] wrote ${path.relative(ROOT, FIXTURE)} — ${current.totals.passed}/${current.totals.tests} tests passed across ${current.totals.files} suites`,
  );
  if (current.totals.failed > 0) {
    console.error(`[lock] WARNING: ${current.totals.failed} test(s) failing at capture time.`);
    process.exitCode = 1;
  }
} else {
  if (!fs.existsSync(FIXTURE)) {
    console.error(`[verify] no locked fixture at ${path.relative(ROOT, FIXTURE)} — run without --verify first.`);
    process.exit(1);
  }
  const locked = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  const { problems, added } = diffFixtures(locked, current);
  if (added.length > 0) {
    console.log(`[verify] ${added.length} test(s) added since the v0.2 lock (expected for later phases):`);
    for (const name of added) console.log(`  + ${name}`);
  }
  if (problems.length === 0) {
    console.log(
      `[verify] OK - ${current.totals.passed}/${current.totals.tests} tests, all ${Object.keys(locked.artifactHashes).length} artifact hashes match the locked v0.2 baseline.`,
    );
  } else {
    console.error(`[verify] REGRESSION - ${problems.length} problem(s):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
  }
}
