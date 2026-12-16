import type { AiProviderId } from "../../../../mcp/src/studio/protocol.js";

export type { AiProviderId };

export interface AiKeyConfig {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  persist: boolean;
}

const STORAGE_KEY = "forma_studio_byok_v1";

export const PROVIDER_DEFAULTS: Record<AiProviderId, { label: string; model: string; baseUrl: string; needsKey: boolean }> = {
  "local-deterministic": { label: "$0 Local Mode", model: "built-in", baseUrl: "", needsKey: false },
  gemini: { label: "Google AI Studio (Gemini)", model: "gemini-2.5-flash", baseUrl: "", needsKey: true },
  openai: { label: "OpenAI", model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1", needsKey: true },
  anthropic: { label: "Anthropic (Claude)", model: "claude-3-5-sonnet-latest", baseUrl: "", needsKey: true },
  openrouter: { label: "OpenRouter", model: "google/gemini-2.5-flash", baseUrl: "https://openrouter.ai/api/v1", needsKey: true },
  ollama: { label: "Local Ollama ($0)", model: "qwen2.5-coder:7b", baseUrl: "http://127.0.0.1:11434/v1", needsKey: false },
  "custom-openai": { label: "Custom OpenAI-Compatible", model: "gpt-4o-mini", baseUrl: "http://127.0.0.1:11434/v1", needsKey: false },
};

export function defaultAiKeyConfig(): AiKeyConfig {
  return {
    provider: "local-deterministic",
    apiKey: "",
    model: PROVIDER_DEFAULTS["local-deterministic"].model,
    baseUrl: "",
    persist: false,
  };
}

export function loadAiKeyConfig(): AiKeyConfig {
  try {
    const sess = window.sessionStorage.getItem(STORAGE_KEY);
    if (sess) return { ...defaultAiKeyConfig(), ...JSON.parse(sess) };
    const local = window.localStorage.getItem(STORAGE_KEY);
    if (local) return { ...defaultAiKeyConfig(), ...JSON.parse(local), persist: true };
  } catch {
    // Ignore storage errors in restricted environments
  }
  return defaultAiKeyConfig();
}

export function saveAiKeyConfig(cfg: AiKeyConfig): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
    const payload = JSON.stringify(cfg);
    if (cfg.persist) {
      window.localStorage.setItem(STORAGE_KEY, payload);
    } else {
      window.sessionStorage.setItem(STORAGE_KEY, payload);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAiKeyConfig(): AiKeyConfig {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return defaultAiKeyConfig();
}

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return "";
  if (k.length <= 6) return "••••";
  return `••••${k.slice(-4)}`;
}

export function getSessionToken(): string {
  return (window as unknown as { __FORMA_SESSION__?: string }).__FORMA_SESSION__ ?? "";
}

async function ensureSessionToken(): Promise<string> {
  const existing = getSessionToken();
  if (existing) return existing;
  try {
    const res = await fetch("/api/session");
    if (res.ok) {
      const data = (await res.json()) as { sessionToken?: string };
      if (data.sessionToken) {
        (window as unknown as { __FORMA_SESSION__?: string }).__FORMA_SESSION__ = data.sessionToken;
        return data.sessionToken;
      }
    }
  } catch {
    // Ignore bootstrap fetch errors
  }
  return "";
}

export function buildStudioHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getSessionToken();
  if (token) headers["X-Forma-Session"] = token;
  return headers;
}

export function buildDirectorHeaders(byok?: AiKeyConfig): Record<string, string> {
  const headers = buildStudioHeaders();
  if (byok && byok.provider !== "local-deterministic" && byok.apiKey.trim()) {
    headers["X-Forma-Api-Key"] = byok.apiKey.trim();
  }
  return headers;
}

export interface StudioFetchInit extends RequestInit {
  byok?: AiKeyConfig;
  includeApiKey?: boolean;
}

export async function studioFetch(url: string, init: StudioFetchInit = {}): Promise<Response> {
  const { byok, includeApiKey, headers: customHeaders, ...rest } = init;
  const method = (rest.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD") {
    return fetch(url, { ...rest, ...(customHeaders ? { headers: customHeaders } : {}) });
  }
  await ensureSessionToken();
  const baseHeaders = includeApiKey ? buildDirectorHeaders(byok) : buildStudioHeaders();
  const merged = new Headers(baseHeaders);
  if (customHeaders) {
    new Headers(customHeaders).forEach((value, key) => merged.set(key, value));
  }
  return fetch(url, { ...rest, headers: merged });
}
