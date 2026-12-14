import { useState } from "react";
import type { AiKeyConfig } from "../lib/aiKeys.js";
import type { ComboInfo, ExecutionRecord, SlideModel } from "../types.js";
import { ByokKeyVault } from "./ByokKeyVault.js";
import { SlideCanvas } from "./SlideCanvas.js";

interface AiDirectorProps {
  executions: ExecutionRecord[];
  running: boolean;
  activeStep: number; // 0..3 while streaming
  combos: ComboInfo[];
  activeComboId: string;
  slides: SlideModel[];
  sources: string[];
  selectedSlideId: string;
  canRevert: boolean;
  byokConfig: AiKeyConfig;
  onChangeByok: (next: AiKeyConfig) => void;
  onSelectSlide: (slideId: string) => void;
  onSelectCombo: (comboId: string) => void;
  onRevert: () => void;
  onRunPrompt: (opts: {
    prompt: string;
    mode: "create" | "surgical";
    comboId: string;
    contextRefs: string[];
    forceLocalFallback?: boolean;
  }) => void;
}

const STARTER_CHIPS = [
  "Turn notes into 8-slide Keynote",
  "Import & restyle .pptx",
  "Build architecture diagram slide",
];

function FormaSparkIcon({ color = "#FFFFFF", size = 14 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2L14.6 9.4L22 12L14.6 14.6L12 22L9.4 14.6L2 12L9.4 9.4L12 2Z"
        fill={color}
      />
    </svg>
  );
}

export function AiDirector({
  executions,
  running,
  activeStep,
  combos,
  activeComboId,
  slides,
  sources,
  selectedSlideId,
  canRevert,
  byokConfig,
  onChangeByok,
  onSelectSlide,
  onSelectCombo,
  onRevert,
  onRunPrompt,
}: AiDirectorProps) {
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"create" | "surgical">("create");
  const [composerCombo, setComposerCombo] = useState(activeComboId);
  const [contextRefs, setContextRefs] = useState<string[]>(
    selectedSlideId ? [`@${selectedSlideId}`] : [],
  );
  const [showAtMenu, setShowAtMenu] = useState(false);
  const [openScripts, setOpenScripts] = useState<Record<string, boolean>>({});
  const [hoveredThumb, setHoveredThumb] = useState<string | null>(null);
  const [showComboDropdown, setShowComboDropdown] = useState(false);

  const currentCombo = combos.find((c) => c.id === composerCombo) ?? combos[0];

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (val.endsWith("@")) {
      setShowAtMenu(true);
    } else if (!val.includes("@")) {
      setShowAtMenu(false);
    }
  };

  const attachRef = (ref: string) => {
    if (!contextRefs.includes(ref)) {
      setContextRefs((prev) => [...prev, ref]);
    }
    setDraft((prev) => (prev.endsWith("@") ? prev.slice(0, -1) : prev));
    setShowAtMenu(false);
  };

  const send = (customPrompt?: string) => {
    const text = (customPrompt ?? draft).trim();
    if (!text || running) return;
    onRunPrompt({
      prompt: text,
      mode,
      comboId: composerCombo,
      contextRefs,
    });
    if (!customPrompt) setDraft("");
    setShowAtMenu(false);
  };

  const atOptions: Array<{ label: string; tag: string; locked?: boolean }> = [
    ...slides.map((s) => ({
      label: s.lockedByHuman ? `locked: ${s.id}` : `${s.id} (${s.archetype ?? s.mode})`,
      tag: s.lockedByHuman ? `@locked:${s.id}` : `@${s.id}`,
      locked: s.lockedByHuman,
    })),
    ...sources.map((src) => ({
      label: `source: ${src}`,
      tag: `@${src}`,
    })),
  ];

  const stepLabels = ["Planning", "Solving Shapes", "Linting", "Building Motion"];

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, padding: 12, gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink-secondary)" }}>AI Director</span>
        <ByokKeyVault config={byokConfig} onChange={onChangeByok} />
      </div>
      {/* Action Feed or High-Craft Empty State */}
      <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, paddingRight: 2 }}>
        {executions.length === 0 && !running ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-primary)", marginBottom: 4 }}>
                Quick-Start Aesthetics
              </div>
              <div style={{ fontSize: 11, color: "var(--ink-secondary)" }}>
                Pick a 4D Combo or start from one click below.
              </div>
            </div>

            {/* 2x2 Quick-Start Combo Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {combos.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setComposerCombo(c.id);
                    onSelectCombo(c.id);
                  }}
                  style={{
                    textAlign: "left",
                    padding: 10,
                    borderRadius: 8,
                    border: c.id === activeComboId ? "2px solid var(--accent-coral)" : "1px solid var(--card-border)",
                    background: c.colors.background,
                    color: c.colors.textPrimary,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: c.colors.primary }} />
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: c.colors.accent }} />
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{c.name}</div>
                  <div style={{ fontSize: 10, color: c.colors.textMuted, marginTop: 2 }}>{c.motionProfile.name}</div>
                </button>
              ))}
            </div>

            {/* 3 Starter Chips */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--ink-secondary)" }}>
                Starter Actions
              </div>
              {STARTER_CHIPS.map((chip) => (
                <button
                  key={chip}
                  className="forma-btn"
                  onClick={() => send(chip)}
                  style={{
                    justifyContent: "space-between",
                    padding: "8px 10px",
                    borderRadius: 8,
                    textAlign: "left",
                  }}
                >
                  <span>{chip}</span>
                  <FormaSparkIcon color="var(--accent-coral)" size={12} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {executions.map((ex, idx) => {
              const isLatest = idx === executions.length - 1;
              const scriptOpen = Boolean(openScripts[ex.id]);
              const lineCount = ex.script.split("\n").length;

              return (
                <div key={ex.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {/* Hairline User Prompt Header (No Bubbles) */}
                  <div
                    style={{
                      borderLeft: "2px solid var(--accent-coral)",
                      paddingLeft: 9,
                      fontSize: 13,
                      fontWeight: 500,
                      color: "var(--ink-primary)",
                      lineHeight: 1.35,
                    }}
                  >
                    {ex.prompt}
                  </div>

                  {/* Structured White Execution Card */}
                  <div
                    style={{
                      background: "var(--card-bg)",
                      border: `1px solid ${ex.status === "error" ? "var(--accent-coral)" : "var(--card-border)"}`,
                      borderRadius: 10,
                      padding: 10,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    {/* Top Status Bar */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span
                          className="forma-mono"
                          style={{
                            color: ex.status === "error" ? "var(--accent-coral)" : "var(--health-emerald)",
                            fontWeight: 600,
                          }}
                        >
                          {ex.status === "error" ? "[!]" : "[✓]"}
                        </span>
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink-primary)" }}>
                          {ex.status === "error"
                            ? "Blocked"
                            : `Updated ${ex.touchedSlides.length} slide${ex.touchedSlides.length === 1 ? "" : "s"}`}
                        </span>
                        <span className="forma-mono" style={{ color: "var(--ink-muted)" }}>
                          · {ex.durationMs}ms · {ex.lintErrors.length} err
                        </span>
                      </div>

                      {isLatest && canRevert && ex.status !== "error" && (
                        <button
                          className="forma-btn"
                          onClick={onRevert}
                          style={{ padding: "2px 8px", fontSize: 11, borderRadius: 999 }}
                        >
                          Revert
                        </button>
                      )}
                    </div>

                    <div style={{ fontSize: 12, color: "var(--ink-secondary)", lineHeight: 1.4 }}>
                      {ex.summary}
                    </div>

                    {ex.status === "error" && (
                      <div>
                        <button
                          type="button"
                          data-testid="run-local-fallback-btn"
                          className="forma-btn"
                          onClick={() =>
                            onRunPrompt({
                              prompt: ex.prompt,
                              mode,
                              comboId: composerCombo,
                              contextRefs,
                              forceLocalFallback: true,
                            })
                          }
                          style={{ padding: "3px 8px", fontSize: 11, color: "var(--accent-coral)" }}
                        >
                          Run in $0 Local Mode instead
                        </button>
                      </div>
                    )}

                    {/* Timing Bar */}
                    <div
                      className="forma-mono"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 6,
                        fontSize: 10,
                        color: "var(--ink-muted)",
                      }}
                    >
                      <span>Plan {ex.phaseTimings.planningMs}ms</span>
                      <span>→ Shapes {ex.phaseTimings.shapesMs}ms</span>
                      <span>→ Lint {ex.phaseTimings.lintingMs}ms</span>
                      <span>→ Motion {ex.phaseTimings.motionMs}ms</span>
                    </div>

                    {/* Visual Diff Strip (Clickable Mini 16:9 Thumbnails with Hover Before/After) */}
                    {ex.touchedSlides.length > 0 && (
                      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
                        {ex.touchedSlides.map((ts) => {
                          const thumbKey = `${ex.id}_${ts.id}`;
                          const showBefore = hoveredThumb === thumbKey && ts.beforeCompiled !== null;
                          const displayCompiled = showBefore ? ts.beforeCompiled! : ts.afterCompiled ?? undefined;

                          return (
                            <div
                              key={ts.id}
                              onClick={() => onSelectSlide(ts.id)}
                              onMouseEnter={() => setHoveredThumb(thumbKey)}
                              onMouseLeave={() => setHoveredThumb(null)}
                              style={{
                                width: 118,
                                flexShrink: 0,
                                cursor: "pointer",
                                display: "flex",
                                flexDirection: "column",
                                gap: 4,
                              }}
                            >
                              <div
                                style={{
                                  width: "100%",
                                  aspectRatio: "16 / 9",
                                  borderRadius: 6,
                                  overflow: "hidden",
                                  border: "1px solid var(--card-border)",
                                  position: "relative",
                                }}
                              >
                                <SlideCanvas compiled={displayCompiled} />
                                {ts.beforeCompiled && (
                                  <span
                                    className="forma-mono"
                                    style={{
                                      position: "absolute",
                                      top: 3,
                                      left: 3,
                                      background: "rgba(17,18,20,0.72)",
                                      color: "#FFF",
                                      padding: "1px 4px",
                                      borderRadius: 4,
                                      fontSize: 9,
                                    }}
                                  >
                                    {showBefore ? "BEFORE" : "AFTER"}
                                  </span>
                                )}
                              </div>

                              <div style={{ display: "flex", alignItems: "center", gap: 3, flexWrap: "wrap" }}>
                                <span className="forma-mono" style={{ fontSize: 10, fontWeight: 600 }}>
                                  {ts.id}
                                </span>
                                {ts.badges.map((b) => (
                                  <span
                                    key={b}
                                    style={{
                                      fontSize: 9.5,
                                      padding: "1px 5px",
                                      borderRadius: 999,
                                      background: "var(--accent-coral-soft)",
                                      color: "var(--accent-coral)",
                                      fontWeight: 600,
                                    }}
                                  >
                                    {b}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Collapsible Code Drawer */}
                    <div>
                      <button
                        onClick={() =>
                          setOpenScripts((prev) => ({ ...prev, [ex.id]: !prev[ex.id] }))
                        }
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          fontSize: 11,
                          color: "var(--ink-secondary)",
                          cursor: "pointer",
                          fontFamily: "var(--font-mono)",
                        }}
                      >
                        {scriptOpen ? "▾" : "▸"} View Script ({lineCount} line{lineCount === 1 ? "" : "s"})
                      </button>
                      {scriptOpen && (
                        <pre
                          className="forma-mono"
                          style={{
                            marginTop: 6,
                            padding: 8,
                            borderRadius: 6,
                            background: "var(--control-fill)",
                            color: "var(--ink-primary)",
                            overflowX: "auto",
                            fontSize: 10.5,
                            lineHeight: 1.4,
                          }}
                        >
                          {ex.script}
                        </pre>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Live 4-Step Timing Stepper while running */}
            {running && (
              <div
                style={{
                  background: "var(--card-bg)",
                  border: "1px solid var(--card-border)",
                  borderRadius: 10,
                  padding: 10,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 600, color: "var(--accent-coral)" }}>
                  Executing in Warm Core…
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
                  {stepLabels.map((lbl, i) => (
                    <div
                      key={lbl}
                      style={{
                        padding: "4px 5px",
                        borderRadius: 6,
                        background: i <= activeStep ? "var(--accent-coral-soft)" : "var(--control-fill)",
                        color: i <= activeStep ? "var(--accent-coral)" : "var(--ink-muted)",
                        fontSize: 10,
                        fontWeight: 600,
                        textAlign: "center",
                      }}
                    >
                      {lbl}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Floating Smart Composer Bar */}
      <div className="composer-box" style={{ position: "relative" }}>
        {showAtMenu && (
          <div
            style={{
              position: "absolute",
              bottom: "100%",
              left: 0,
              right: 0,
              marginBottom: 6,
              background: "var(--card-bg)",
              border: "1px solid var(--card-border)",
              borderRadius: 8,
              boxShadow: "var(--card-shadow)",
              maxHeight: 150,
              overflowY: "auto",
              padding: 4,
              zIndex: 40,
            }}
          >
            {atOptions.map((opt) => (
              <button
                key={opt.tag}
                onClick={() => attachRef(opt.tag)}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "5px 8px",
                  border: "none",
                  background: "transparent",
                  color: opt.locked ? "var(--lock-gold)" : "var(--ink-primary)",
                  fontSize: 11.5,
                  cursor: "pointer",
                  borderRadius: 5,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Context Chips Row */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6, alignItems: "center" }}>
          {contextRefs.map((chip) => (
            <span
              key={chip}
              className="forma-pill forma-mono"
              style={{
                padding: "2px 7px",
                fontSize: 10.5,
                background: chip.includes("locked") ? "var(--lock-gold-soft)" : "var(--control-fill)",
                color: chip.includes("locked") ? "var(--lock-gold)" : "var(--ink-primary)",
                borderColor: "transparent",
              }}
            >
              {chip}
              <button
                onClick={() => setContextRefs((prev) => prev.filter((c) => c !== chip))}
                style={{
                  border: "none",
                  background: "none",
                  color: "inherit",
                  cursor: "pointer",
                  padding: 0,
                  marginLeft: 2,
                }}
              >
                ×
              </button>
            </span>
          ))}
          <button
            onClick={() => setShowAtMenu((v) => !v)}
            className="forma-mono"
            style={{
              border: "none",
              background: "none",
              color: "var(--ink-muted)",
              fontSize: 10.5,
              cursor: "pointer",
              padding: "2px 4px",
            }}
          >
            + @context
          </button>
        </div>

        <textarea
          aria-label="Ask Forma Director"
          placeholder="Direct slides, diagrams, or Morph (@ for context)…"
          rows={2}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          style={{
            width: "100%",
            border: "none",
            outline: "none",
            resize: "none",
            background: "transparent",
            color: "var(--ink-primary)",
            fontFamily: "var(--font-sans)",
            fontSize: 12.5,
            lineHeight: 1.4,
          }}
        />

        {/* Bottom Controls Inside Composer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 6,
            gap: 6,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative" }}>
            <button
              className="forma-pill"
              onClick={() => setShowComboDropdown((v) => !v)}
              style={{ cursor: "pointer", fontSize: 11 }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: currentCombo?.colors.primary ?? "#E84D37",
                }}
              />
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: currentCombo?.colors.accent ?? "#111214",
                }}
              />
              <span>{currentCombo?.name ?? "Swiss Keynote"} ▾</span>
            </button>

            {showComboDropdown && (
              <div
                style={{
                  position: "absolute",
                  bottom: "100%",
                  left: 0,
                  marginBottom: 6,
                  background: "var(--card-bg)",
                  border: "1px solid var(--card-border)",
                  borderRadius: 8,
                  boxShadow: "var(--card-shadow)",
                  padding: 4,
                  width: 190,
                  zIndex: 50,
                }}
              >
                {combos.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setComposerCombo(c.id);
                      setShowComboDropdown(false);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "5px 8px",
                      border: "none",
                      background: c.id === composerCombo ? "var(--control-fill)" : "transparent",
                      color: "var(--ink-primary)",
                      fontSize: 11.5,
                      borderRadius: 5,
                      cursor: "pointer",
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            {/* Create vs Surgical Toggle */}
            <div
              style={{
                display: "inline-flex",
                background: "var(--control-fill)",
                borderRadius: 999,
                padding: 2,
              }}
            >
              {(["create", "surgical"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "2px 8px",
                    fontSize: 10.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    background: mode === m ? "var(--card-bg)" : "transparent",
                    color: mode === m ? "var(--ink-primary)" : "var(--ink-secondary)",
                    textTransform: "capitalize",
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            aria-label="Send to AI Director"
            onClick={() => send()}
            disabled={running || !draft.trim()}
            style={{
              width: 30,
              height: 30,
              borderRadius: 999,
              border: "none",
              background: !draft.trim() || running ? "var(--control-fill)" : "var(--accent-coral)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: !draft.trim() || running ? "not-allowed" : "pointer",
            }}
          >
            <FormaSparkIcon color={!draft.trim() || running ? "var(--ink-muted)" : "#FFFFFF"} size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
