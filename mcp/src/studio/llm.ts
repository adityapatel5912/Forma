import { SUITE_CONTRACT } from "../mcp/contracts.js";
import type { AiProviderId, RepairErrorKind } from "./protocol.js";

/**
 * Zero-dependency Node `fetch()` BYOK LLM bridge for Forma Studio.
 *
 * Keys arrive solely in-memory via `X-Forma-Api-Key` and are NEVER persisted or logged.
 * Implements provider-specific hardening (Gemini `x-goog-api-key`, OpenAI reasoning
 * `max_completion_tokens`, OpenRouter HTTP-200 error inspection, Anthropic `system`
 * field, and Ollama 90s timeout + TS-syntax pre-check).
 */

export interface LlmCallOptions {
  readonly provider: AiProviderId;
  readonly apiKey?: string;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly prompt: string;
  readonly contextSummary: string;
  readonly signal?: AbortSignal;
}

export interface LlmSynthesisResult {
  readonly ok: boolean;
  readonly script?: string;
  readonly llmMs: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly errorCode?: "LLM_AUTH_ERROR" | "LLM_RATE_LIMIT" | "LLM_TIMEOUT" | "SANDBOX_EXECUTION_ERROR";
  readonly errorMessage?: string;
}

export function validateLlmBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid LLM base URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported LLM base URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials in LLM base URL are not allowed.");
  }
  const host = parsed.hostname.toLowerCase();
  const bareHost = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (
    bareHost === "0.0.0.0" ||
    bareHost === "::" ||
    bareHost === "0:0:0:0:0:0:0:0" ||
    bareHost.startsWith("169.254.") ||
    bareHost.startsWith("::ffff:169.254.") ||
    bareHost === "::ffff:0.0.0.0" ||
    /^fe[89ab][0-9a-f]:/i.test(bareHost) ||
    bareHost === "metadata.google.internal" ||
    bareHost.endsWith(".metadata.google.internal") ||
    bareHost === "metadata.goog" ||
    bareHost.endsWith(".metadata.goog")
  ) {
    throw new Error(`Blocked SSRF host in LLM base URL: ${parsed.hostname}`);
  }
  return trimmed.replace(/\/+$/, "");
}

function defaultModelFor(provider: AiProviderId): string {
  switch (provider) {
    case "gemini":
      return "gemini-2.5-flash";
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-3-5-sonnet-latest";
    case "openrouter":
      return "google/gemini-2.5-flash";
    case "ollama":
      return "qwen2.5-coder:7b";
    default:
      return "gpt-4o-mini";
  }
}

function extractFormaScript(rawText: string): string {
  const fences = [...rawText.matchAll(/```(?:js|javascript|ts|typescript)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1].trim());
  if (fences.length > 0) {
    const preferred = fences.find((f) => /\b(forma|deck|sheets|addSlide|createDeck|createWorkbook)\b/.test(f));
    return preferred ?? fences[0];
  }
  return rawText.trim();
}

export function classifySandboxError(errMsg: string): RepairErrorKind {
  const lower = errMsg.toLowerCase();
  if (lower.includes("locked")) return "LOCK_VIOLATION";
  if (lower.includes("unexpected token") || lower.includes("syntaxerror")) {
    if (/\binterface\b|\btype\b|:\s*(string|number|boolean)\b/.test(errMsg)) return "TYPESCRIPT_SYNTAX_IN_JS";
    return "SYNTAX_ERROR";
  }
  if (lower.includes("timeout") || lower.includes("memory")) return "SANDBOX_TIMEOUT_OR_OOM";
  if (lower.includes("schema") || lower.includes("zod") || lower.includes("lint")) return "SCHEMA_VALIDATION_ERROR";
  return "CONTRACT_VIOLATION";
}

function mapHttpError(status: number, msg: string): LlmSynthesisResult["errorCode"] {
  if (status === 401 || status === 403 || /invalid.*key|unauthorized|api key/i.test(msg)) return "LLM_AUTH_ERROR";
  if (status === 429 || /rate limit|quota|overloaded/i.test(msg)) return "LLM_RATE_LIMIT";
  if (status === 408 || status === 504 || /timeout|aborted/i.test(msg)) return "LLM_TIMEOUT";
  return "SANDBOX_EXECUTION_ERROR";
}

async function callProviderRaw(
  opts: LlmCallOptions,
  systemPrompt: string,
  userPrompt: string,
): Promise<{ ok: true; text: string; inputTokens?: number; outputTokens?: number } | { ok: false; code: LlmSynthesisResult["errorCode"]; message: string }> {
  const model = opts.model?.trim() || defaultModelFor(opts.provider);
  const isLocal = opts.provider === "ollama" || (opts.baseUrl ?? "").includes("localhost") || (opts.baseUrl ?? "").includes("127.0.0.1");
  const timeoutMs = isLocal ? 90_000 : 45_000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onParentAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    if (opts.provider === "gemini") {
      if (!opts.apiKey) return { ok: false, code: "LLM_AUTH_ERROR", message: "Gemini API key is required." };
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": opts.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { maxOutputTokens: 4096, temperature: 0.2 },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      if (!res.ok || json.error) {
        const msg = json.error?.message ?? `Gemini HTTP ${res.status}`;
        return { ok: false, code: mapHttpError(res.status, msg), message: msg };
      }
      const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("\n") ?? "";
      return {
        ok: true,
        text,
        inputTokens: json.usageMetadata?.promptTokenCount,
        outputTokens: json.usageMetadata?.candidatesTokenCount,
      };
    }

    if (opts.provider === "anthropic") {
      if (!opts.apiKey) return { ok: false, code: "LLM_AUTH_ERROR", message: "Anthropic API key is required." };
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": opts.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok || json.error) {
        const msg = json.error?.message ?? `Anthropic HTTP ${res.status}`;
        return { ok: false, code: mapHttpError(res.status, msg), message: msg };
      }
      return {
        ok: true,
        text: json.content?.map((c) => c.text ?? "").join("\n") ?? "",
        inputTokens: json.usage?.input_tokens,
        outputTokens: json.usage?.output_tokens,
      };
    }

    // OpenAI, OpenRouter, Ollama (/v1), or Custom OpenAI-compatible
    const rawBase =
      opts.provider === "openrouter"
        ? "https://openrouter.ai/api/v1"
        : opts.provider === "ollama"
          ? opts.baseUrl?.trim() || "http://127.0.0.1:11434/v1"
          : opts.provider === "custom-openai"
            ? opts.baseUrl?.trim() || "http://127.0.0.1:11434/v1"
            : "https://api.openai.com/v1";
    const base = validateLlmBaseUrl(rawBase);

    if (opts.provider !== "ollama" && opts.provider !== "custom-openai" && !opts.apiKey) {
      return { ok: false, code: "LLM_AUTH_ERROR", message: `${opts.provider} API key is required.` };
    }

    const isReasoning = /\b(o1|o3|o4)\b/i.test(model);
    const payload: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
    if (isReasoning) {
      payload.max_completion_tokens = 4096;
    } else {
      payload.max_tokens = 4096;
      payload.temperature = 0.2;
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (opts.apiKey) headers.Authorization = `Bearer ${opts.apiKey}`;

    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers,
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      const msg = json.error?.message ?? `${opts.provider} HTTP ${res.status}`;
      return { ok: false, code: mapHttpError(res.status, msg), message: msg };
    }
    return {
      ok: true,
      text: json.choices?.[0]?.message?.content ?? "",
      inputTokens: json.usage?.prompt_tokens,
      outputTokens: json.usage?.completion_tokens,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, code: /abort/i.test(msg) ? "LLM_TIMEOUT" : "SANDBOX_EXECUTION_ERROR", message: msg };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onParentAbort);
  }
}

export async function generateDirectorScriptWithByok(
  opts: LlmCallOptions,
  repairFrom?: { script: string; errorKind: RepairErrorKind; errorMessage: string },
): Promise<LlmSynthesisResult> {
  const t0 = performance.now();
  const systemPrompt = [
    "You are Forma Director generating synchronous ES2023 JavaScript (no TypeScript types, no import/export) for the 32 MB QuickJS sandbox.",
    "Return ONLY one ```js fenced block calling the synchronous `forma` API.",
    "",
    SUITE_CONTRACT,
  ].join("\n");

  const userPrompt = repairFrom
    ? [
        `Original request: ${opts.prompt}`,
        `Previous script failed with ${repairFrom.errorKind}: ${repairFrom.errorMessage}`,
        "Previous script:",
        "```js",
        repairFrom.script,
        "```",
        "Fix ONLY the failing contract/syntax/lock issue and return the corrected ```js script.",
      ].join("\n")
    : [`Workspace context:\n${opts.contextSummary}`, `\nUser request:\n${opts.prompt}`].join("\n");

  const raw = await callProviderRaw(opts, systemPrompt, userPrompt);
  const llmMs = Math.max(1, Math.round(performance.now() - t0));
  if (!raw.ok) {
    return { ok: false, llmMs, errorCode: raw.code, errorMessage: raw.message };
  }
  const script = extractFormaScript(raw.text);
  if (!script) {
    return { ok: false, llmMs, errorCode: "SANDBOX_EXECUTION_ERROR", errorMessage: "Model returned empty script." };
  }
  return {
    ok: true,
    script,
    llmMs,
    inputTokens: raw.inputTokens,
    outputTokens: raw.outputTokens,
  };
}
