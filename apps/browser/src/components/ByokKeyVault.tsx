import { useState } from "react";
import {
  clearAiKeyConfig,
  maskApiKey,
  PROVIDER_DEFAULTS,
  saveAiKeyConfig,
  type AiKeyConfig,
  type AiProviderId,
} from "../lib/aiKeys.js";

interface ByokKeyVaultProps {
  config: AiKeyConfig;
  onChange: (next: AiKeyConfig) => void;
}

export function ByokKeyVault({ config, onChange }: ByokKeyVaultProps) {
  const [open, setOpen] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const meta = PROVIDER_DEFAULTS[config.provider];
  const hasKey = config.apiKey.trim().length > 0;
  const pillLabel =
    config.provider === "local-deterministic"
      ? "$0 Local"
      : config.provider === "ollama"
        ? `Ollama · ${config.model || "local"}`
        : `${config.provider} · ${hasKey ? maskApiKey(config.apiKey) : "No Key"}`;

  const handleProviderChange = (provider: AiProviderId) => {
    const def = PROVIDER_DEFAULTS[provider];
    const next: AiKeyConfig = {
      ...config,
      provider,
      model: def.model,
      baseUrl: def.baseUrl,
    };
    saveAiKeyConfig(next);
    onChange(next);
    if (provider === "ollama") {
      void fetchOllamaModels();
    }
  };

  const fetchOllamaModels = async () => {
    setLoadingModels(true);
    try {
      const r = await fetch("/api/llm/ollama-models");
      const j = (await r.json()) as { models?: string[] };
      if (j.models && j.models.length > 0) setOllamaModels(j.models);
    } catch {
      // Ignore if Ollama isn't running
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        data-testid="byok-key-pill"
        className="forma-btn forma-mono"
        onClick={() => setOpen((v) => !v)}
        style={{
          fontSize: 10.5,
          padding: "3px 8px",
          background: config.provider === "local-deterministic" ? "var(--control-fill)" : "var(--accent-coral-soft)",
          color: config.provider === "local-deterministic" ? "var(--ink-secondary)" : "var(--accent-coral)",
          borderColor: "transparent",
        }}
        title="Configure AI API Key (stored strictly in browser memory)"
      >
        🔑 {pillLabel}
      </button>

      {open && (
        <div
          data-testid="byok-key-popover"
          style={{
            position: "absolute",
            right: 0,
            top: 30,
            width: 304,
            background: "var(--card-bg)",
            border: "1px solid var(--card-border)",
            borderRadius: 10,
            boxShadow: "var(--card-shadow)",
            padding: 12,
            zIndex: 80,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--ink-primary)" }}>AI Provider &amp; Key Vault</span>
            <button
              type="button"
              className="forma-btn"
              onClick={() => setOpen(false)}
              style={{ padding: "2px 6px", fontSize: 10 }}
            >
              Done
            </button>
          </div>

          <div
            className="forma-mono"
            style={{
              fontSize: 10,
              padding: "5px 7px",
              borderRadius: 6,
              background: "var(--health-emerald-soft)",
              color: "var(--health-emerald)",
            }}
          >
            Stored in browser {config.persist ? "localStorage" : "session memory"} only — never written to disk.
          </div>

          <label style={{ fontSize: 11, color: "var(--ink-secondary)", display: "flex", flexDirection: "column", gap: 3 }}>
            Provider
            <select
              data-testid="byok-provider-select"
              value={config.provider}
              onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
              style={{
                padding: "5px 7px",
                borderRadius: 6,
                border: "1px solid var(--card-border)",
                background: "var(--chrome-bg)",
                color: "var(--ink-primary)",
                fontSize: 11.5,
              }}
            >
              {(Object.keys(PROVIDER_DEFAULTS) as AiProviderId[]).map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_DEFAULTS[id].label}
                </option>
              ))}
            </select>
          </label>

          {meta.needsKey && (
            <label style={{ fontSize: 11, color: "var(--ink-secondary)", display: "flex", flexDirection: "column", gap: 3 }}>
              API Key
              <input
                type="password"
                data-testid="byok-api-key-input"
                placeholder="Paste key (e.g. AIza... or sk-...)"
                value={config.apiKey}
                onChange={(e) => {
                  const next = { ...config, apiKey: e.target.value };
                  saveAiKeyConfig(next);
                  onChange(next);
                }}
                className="forma-mono"
                style={{
                  padding: "5px 7px",
                  borderRadius: 6,
                  border: "1px solid var(--card-border)",
                  background: "var(--chrome-bg)",
                  color: "var(--ink-primary)",
                  fontSize: 11,
                }}
              />
            </label>
          )}

          {config.provider !== "local-deterministic" && (
            <label style={{ fontSize: 11, color: "var(--ink-secondary)", display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ display: "flex", justifyContent: "space-between" }}>
                Model
                {config.provider === "ollama" && (
                  <button
                    type="button"
                    onClick={() => void fetchOllamaModels()}
                    style={{ border: "none", background: "none", color: "var(--accent-coral)", fontSize: 10, cursor: "pointer" }}
                  >
                    {loadingModels ? "Scanning..." : "Refresh local models"}
                  </button>
                )}
              </span>
              {config.provider === "ollama" && ollamaModels.length > 0 ? (
                <select
                  value={config.model}
                  onChange={(e) => {
                    const next = { ...config, model: e.target.value };
                    saveAiKeyConfig(next);
                    onChange(next);
                  }}
                  style={{
                    padding: "5px 7px",
                    borderRadius: 6,
                    border: "1px solid var(--card-border)",
                    background: "var(--chrome-bg)",
                    color: "var(--ink-primary)",
                    fontSize: 11,
                  }}
                >
                  {ollamaModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => {
                    const next = { ...config, model: e.target.value };
                    saveAiKeyConfig(next);
                    onChange(next);
                  }}
                  className="forma-mono"
                  style={{
                    padding: "5px 7px",
                    borderRadius: 6,
                    border: "1px solid var(--card-border)",
                    background: "var(--chrome-bg)",
                    color: "var(--ink-primary)",
                    fontSize: 11,
                  }}
                />
              )}
            </label>
          )}

          {(config.provider === "ollama" || config.provider === "custom-openai") && (
            <label style={{ fontSize: 11, color: "var(--ink-secondary)", display: "flex", flexDirection: "column", gap: 3 }}>
              Base URL
              <input
                type="text"
                value={config.baseUrl}
                onChange={(e) => {
                  const next = { ...config, baseUrl: e.target.value };
                  saveAiKeyConfig(next);
                  onChange(next);
                }}
                className="forma-mono"
                style={{
                  padding: "5px 7px",
                  borderRadius: 6,
                  border: "1px solid var(--card-border)",
                  background: "var(--chrome-bg)",
                  color: "var(--ink-primary)",
                  fontSize: 11,
                }}
              />
            </label>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 2 }}>
            <label style={{ fontSize: 10.5, color: "var(--ink-secondary)", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={config.persist}
                onChange={(e) => {
                  const next = { ...config, persist: e.target.checked };
                  saveAiKeyConfig(next);
                  onChange(next);
                }}
              />
              Remember in browser
            </label>
            <button
              type="button"
              data-testid="byok-clear-btn"
              className="forma-btn"
              onClick={() => {
                const cleared = clearAiKeyConfig();
                onChange(cleared);
              }}
              style={{ padding: "2px 7px", fontSize: 10 }}
            >
              Clear Key
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
