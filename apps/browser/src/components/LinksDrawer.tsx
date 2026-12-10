import { useState } from "react";
import type { SuiteStatePayload } from "../types.js";
import { BrandMark } from "./BrandMark.js";

interface LinksDrawerProps {
  suite: SuiteStatePayload;
  onSyncAll: () => Promise<void>;
  onUnlockAndSync: (slideId: string) => Promise<void>;
  onJumpToSheet: (sheetName: string) => void;
  onJumpToSlide: (slideId: string) => void;
}

export function LinksDrawer({
  suite,
  onSyncAll,
  onUnlockAndSync,
  onJumpToSheet,
  onJumpToSlide,
}: LinksDrawerProps) {
  const [syncing, setSyncing] = useState(false);
  const entries = Object.entries(suite.manifest.links);

  const triggerSync = async () => {
    setSyncing(true);
    try {
      await onSyncAll();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, background: "var(--stage-bg)" }}>
      <header className="forma-header">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <BrandMark app="forma" size={24} />
          <span style={{ fontWeight: 600, fontSize: 13.5 }}>
            {suite.manifest.meta.name} — Data Bus & Links
          </span>
          <span className="forma-pill forma-mono">
            {entries.length} link(s)
          </span>
          {suite.staleLockedConsumers.length > 0 && (
            <span
              className="forma-pill forma-mono"
              style={{
                color: "var(--lock-gold)",
                background: "var(--lock-gold-soft)",
                borderColor: "var(--lock-gold)",
              }}
            >
              ⚠ {suite.staleLockedConsumers.length} stale locked
            </span>
          )}
        </div>

        <button
          data-testid="sync-all-btn"
          className="forma-btn forma-btn-emerald"
          disabled={syncing}
          onClick={triggerSync}
        >
          {syncing ? "Syncing…" : "↻ Sync All"}
        </button>
      </header>

      <div style={{ flex: 1, overflowY: "auto", padding: 20, maxWidth: 960, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Stale-Lock Alerts */}
        {suite.staleLockedConsumers.length > 0 && (
          <div
            style={{
              background: "var(--card-bg)",
              border: "1px solid var(--lock-gold)",
              borderRadius: 10,
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--lock-gold)" }}>
              Stale Human-Locked Slides Detected
            </div>
            {suite.staleLockedConsumers.map((s, idx) => (
              <div
                key={`${s.slideId}-${idx}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "6px 10px",
                  borderRadius: 8,
                  background: "var(--lock-gold-soft)",
                }}
              >
                <span style={{ fontSize: 12 }}>{s.message}</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="forma-btn" onClick={() => onJumpToSlide(s.slideId)}>
                    Inspect {s.slideId}
                  </button>
                  <button
                    className="forma-btn forma-btn-coral"
                    onClick={() => void onUnlockAndSync(s.slideId)}
                  >
                    Unlock & Sync
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Dependency Graph */}
        {entries.length === 0 ? (
          <div
            style={{
              background: "var(--card-bg)",
              border: "1px solid var(--card-border)",
              borderRadius: 10,
              padding: 24,
              textAlign: "center",
              color: "var(--ink-secondary)",
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 14, color: "var(--ink-primary)", marginBottom: 6 }}>
              No cross-app links published yet
            </div>
            <div style={{ fontSize: 12 }}>
              Publish verified Sheets cells via <code>forma.links.publishScalar()</code> or{" "}
              <code>publishSeries()</code> and bind Slides with <code>{"{{links.key}}"}</code>.
            </div>
          </div>
        ) : (
          entries.map(([key, entry]) => {
            const sourceLabel =
              entry.kind === "scalar"
                ? `${entry.source.sheet}!${entry.source.ref ?? ""}`
                : `${entry.source.sheet}!${entry.source.range ?? ""}`;
            const displayVal =
              entry.kind === "scalar"
                ? entry.formatted ?? String(entry.raw ?? "")
                : `${entry.categories?.length ?? 0} categories × ${entry.series?.length ?? 0} series`;
            return (
              <div
                key={key}
                style={{
                  background: "var(--card-bg)",
                  border: "1px solid var(--card-border)",
                  borderRadius: 10,
                  padding: 14,
                  boxShadow: "var(--card-shadow)",
                  display: "grid",
                  gridTemplateColumns: "1fr auto 1fr auto 1fr",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                {/* Source Sheet Cell */}
                <button
                  className="forma-btn"
                  style={{ justifyContent: "space-between", borderColor: "var(--accent-sheets-soft)" }}
                  onClick={() => onJumpToSheet(entry.source.sheet)}
                >
                  <span style={{ color: "var(--accent-sheets)", fontWeight: 600 }}>Sheets</span>
                  <span className="forma-mono">{sourceLabel}</span>
                </button>

                <span style={{ color: "var(--ink-muted)" }}>→</span>

                {/* Link Key & Verified Value */}
                <div
                  style={{
                    border: "1px solid var(--card-border)",
                    borderRadius: 8,
                    padding: "6px 10px",
                    background: "var(--chrome-bg)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="forma-mono" style={{ fontWeight: 700 }}>{key}</span>
                    <span className="forma-mono" style={{ color: "var(--accent-sheets)", fontWeight: 600 }}>
                      {displayVal}
                    </span>
                  </div>
                  <div className="forma-mono" style={{ fontSize: 9.5, color: "var(--ink-muted)", marginTop: 3 }}>
                    {entry.hash.slice(0, 18)}… · {entry.verifiedBy ?? "static-fallback"}
                  </div>
                </div>

                <span style={{ color: "var(--ink-muted)" }}>→</span>

                {/* Slide Consumers */}
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {entry.consumers.length === 0 ? (
                    <span className="forma-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      No consumers bound yet
                    </span>
                  ) : (
                    entry.consumers.map((c, ci) => (
                      <button
                        key={ci}
                        className="forma-btn"
                        style={{
                          justifyContent: "space-between",
                          borderColor: c.locked ? "var(--lock-gold)" : "var(--accent-coral-soft)",
                        }}
                        onClick={() => onJumpToSlide(c.slideId)}
                      >
                        <span style={{ color: c.locked ? "var(--lock-gold)" : "var(--accent-coral)", fontWeight: 600 }}>
                          {c.locked ? "🔒 " : ""}{c.slideId}
                        </span>
                        <span className="forma-mono" style={{ fontSize: 10.5 }}>{c.slot}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
