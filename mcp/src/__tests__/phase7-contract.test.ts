import { describe, expect, it } from "vitest";
import {
  DOMAINS,
  DOMAIN_IDS,
  FORMA_SDK_CONTRACT,
  SHEETS_CONTRACT,
  SUITE_CONTRACT,
  estimateContractTokens,
} from "../mcp/contracts.js";
import { preflightExecuteArgs } from "../mcp/preflight.js";

describe("Phase 7 (v0.3.1): Zero-archaeology contracts & pre-flight guard", () => {
  it("keeps every describe(domain) contract inside its token budget", () => {
    expect(DOMAIN_IDS).toEqual(["suite", "slides", "sheets", "links", "project"]);

    expect(estimateContractTokens(SUITE_CONTRACT)).toBeLessThanOrEqual(1100);
    expect(estimateContractTokens(SHEETS_CONTRACT)).toBeLessThanOrEqual(700);
    expect(estimateContractTokens(FORMA_SDK_CONTRACT)).toBeLessThanOrEqual(800);
    expect(estimateContractTokens(DOMAINS.links.contract)).toBeLessThanOrEqual(700);
    expect(estimateContractTokens(DOMAINS.project.contract)).toBeLessThanOrEqual(700);

    // The frozen v0.2 Slides contract must never drift.
    expect(FORMA_SDK_CONTRACT.startsWith("// Sync erasable TS only")).toBe(true);
    expect(FORMA_SDK_CONTRACT).toContain("createDeck(spec: {");
    expect(FORMA_SDK_CONTRACT).toContain("themeOverrides?: Record<string, unknown>;");
  });

  it("documents the suite contract an agent needs to write Turn 1 + Turn 2 blind", () => {
    // Mandatory call order.
    expect(SUITE_CONTRACT).toContain("MANDATORY ORDER");
    expect(SUITE_CONTRACT).toContain("project.setOutputs -> sheets.createWorkbook -> links.publish* -> createDeck -> links.sync()");

    // Semantic @ ref grammar.
    for (const ref of [
      "@<AssumptionsId>.<key>",
      "@this.<colKey>",
      '@<TableId>.<colKey>["<rowKey>"]',
      "@<TableId>.<colKey>[summary]",
      "@<TableId>.<colKey>[*]",
      "@<TableId>.<colKey>[header:*]",
      "@<TableId>.(c1,c2)[*]",
      "@<BlockId>[all]",
    ]) {
      expect(SUITE_CONTRACT).toContain(ref);
    }

    // Previously undocumented flags.
    for (const flag of [
      "hideGridlines",
      "freeze",
      "printArea",
      "lockedRanges",
      "cellOverrides",
      "extraColumns",
      "formulaName",
      "isRowKey",
      "categoriesRef",
      "seriesRefs",
      "anchor",
      "themeOverrides",
      '"RATIO"',
    ]) {
      expect(SUITE_CONTRACT).toContain(flag);
    }

    // Both golden examples.
    expect(SUITE_CONTRACT).toContain("// TURN 1");
    expect(SUITE_CONTRACT).toContain("// TURN 2");
    expect(SUITE_CONTRACT).toContain("exports/v1.xlsx");
    expect(SUITE_CONTRACT).toContain("exports/v2.pptx");

    // Sheets contract must expose the schema additions too.
    expect(SHEETS_CONTRACT).toContain("printArea?");
    expect(SHEETS_CONTRACT).toContain("isRowKey?");
    expect(SHEETS_CONTRACT).toContain("formulaName?");
    expect(SHEETS_CONTRACT).toContain('op: "RATIO"');
    expect(SHEETS_CONTRACT).not.toContain('"MARGIN"');
  });

  it("accepts formaScript and the legacy code parameter identically", () => {
    const script = 'return forma.createDeck({ title: "X", slides: [] });';

    const viaFormaScript = preflightExecuteArgs({ formaScript: script });
    expect(viaFormaScript.ok).toBe(true);
    if (viaFormaScript.ok) {
      expect(viaFormaScript.script).toBe(script);
      expect(viaFormaScript.source).toBe("formaScript");
    }

    const viaCode = preflightExecuteArgs({ code: script });
    expect(viaCode.ok).toBe(true);
    if (viaCode.ok) {
      expect(viaCode.script).toBe(script);
      expect(viaCode.source).toBe("code");
    }

    // formaScript wins when both are supplied.
    const both = preflightExecuteArgs({ formaScript: script, code: "return 1;" });
    expect(both.ok).toBe(true);
    if (both.ok) expect(both.script).toBe(script);
  });

  it("rejects double-wrapped and missing scripts before QuickJS starts", () => {
    const wrapped = preflightExecuteArgs({
      formaScript: 'await tools.forma.execute({ formaScript: "return 1;" });',
    });
    expect(wrapped.ok).toBe(false);
    if (!wrapped.ok) {
      expect(wrapped.code).toBe("DOUBLE_WRAPPED");
      expect(wrapped.error).toContain("double-wrapped");
      expect(wrapped.hint).toContain("tools.forma.execute({ formaScript");
    }

    const mcpWrapped = preflightExecuteArgs({
      code: 'return mcp.forma.execute({ code: "return 1;" });',
    });
    expect(mcpWrapped.ok).toBe(false);
    if (!mcpWrapped.ok) expect(mcpWrapped.code).toBe("DOUBLE_WRAPPED");

    const bareTools = preflightExecuteArgs({ formaScript: "tools.forma.describe({ domain: 'suite' })" });
    expect(bareTools.ok).toBe(false);
    if (!bareTools.ok) expect(bareTools.code).toBe("DOUBLE_WRAPPED");

    const missing = preflightExecuteArgs({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe("MISSING_SCRIPT");
      expect(missing.hint).toContain("tools.forma.execute({ formaScript");
    }

    const empty = preflightExecuteArgs({ formaScript: "   \n  " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("MISSING_SCRIPT");

    const wrongType = preflightExecuteArgs({ formaScript: { not: "a string" } });
    expect(wrongType.ok).toBe(false);
    if (!wrongType.ok) expect(wrongType.code).toBe("INVALID_SCRIPT");

    // A legitimate script that merely mentions the word "tools" in a string must pass.
    const legit = preflightExecuteArgs({
      formaScript: 'return { note: "do not call tools.forma from here" };',
    });
    expect(legit.ok).toBe(true);
  });
});
