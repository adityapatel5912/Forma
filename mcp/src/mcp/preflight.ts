/**
 * Pre-flight guard for the `execute` MCP tool.
 *
 * Runs BEFORE QuickJS is created, so the two failure modes that cost the most
 * agent time never reach the sandbox:
 *
 *  1. **Double-wrapped scripts.** Code Mode already calls
 *     `tools.forma.execute({ formaScript })`; passing the *call itself* as the
 *     script body produces `ReferenceError: Unknown identifier 'forma'` with a
 *     stack that names neither tool.
 *  2. **Missing scripts.** An `execute` call with no `formaScript`/`code` used to
 *     fail deep inside the sandbox instead of at the boundary.
 *
 * Pure module: no MCP SDK / QuickJS imports, erasable TypeScript only.
 */

export interface PreflightInput {
  formaScript?: unknown;
  code?: unknown;
}

export interface PreflightOk {
  ok: true;
  script: string;
  /** Which argument supplied the script (`formaScript` wins, `code` is the legacy alias). */
  source: "formaScript" | "code";
}

export interface PreflightError {
  ok: false;
  code: "MISSING_SCRIPT" | "DOUBLE_WRAPPED" | "INVALID_SCRIPT";
  error: string;
  hint: string;
}

export type PreflightResult = PreflightOk | PreflightError;

const WRAPPER_RE = /\b(?:tools|mcp|tool|forma_mcp)\s*\.\s*forma\s*\.\s*execute\s*\(/;
const BARE_TOOLS_RE = /^\s*(?:await\s+)?(?:tools|mcp)\s*\./m;

const CALL_HINT =
  'Call it as tools.forma.execute({ formaScript: "<your script>" }) and pass ONLY the script body - never the tools.forma.execute(...) call itself.';

/**
 * Validates and resolves the script argument of `execute`.
 *
 * `formaScript` is the advertised parameter; `code` is accepted silently for
 * 100% backward compatibility with v0.2/v0.3 callers.
 */
export function preflightExecuteArgs(args: PreflightInput): PreflightResult {
  const raw = args.formaScript ?? args.code;
  const source: "formaScript" | "code" = args.formaScript !== undefined ? "formaScript" : "code";

  if (raw === undefined || raw === null) {
    return {
      ok: false,
      code: "MISSING_SCRIPT",
      error: "execute() received no script: neither `formaScript` nor the legacy `code` argument was supplied.",
      hint: CALL_HINT,
    };
  }

  if (typeof raw !== "string") {
    return {
      ok: false,
      code: "INVALID_SCRIPT",
      error: `execute() expects a string script, received ${typeof raw}.`,
      hint: CALL_HINT,
    };
  }

  if (raw.trim().length === 0) {
    return {
      ok: false,
      code: "MISSING_SCRIPT",
      error: "execute() received an empty script.",
      hint: CALL_HINT,
    };
  }

  if (WRAPPER_RE.test(raw) || BARE_TOOLS_RE.test(raw)) {
    return {
      ok: false,
      code: "DOUBLE_WRAPPED",
      error:
        "execute() received a double-wrapped script: the body contains a tools.forma.execute(...) / mcp.forma.execute(...) call. The Forma script must be the bare body only.",
      hint: CALL_HINT,
    };
  }

  return { ok: true, script: raw, source };
}
