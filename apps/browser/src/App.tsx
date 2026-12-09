import { useCallback, useEffect, useState } from "react";
import { AiDirector } from "./components/AiDirector.js";
import { ComboGallery } from "./components/ComboGallery.js";
import { MotionScrubber } from "./components/MotionScrubber.js";
import { SlideCanvas } from "./components/SlideCanvas.js";
import type {
  CompiledElement,
  CompiledSlide,
  ExecutionRecord,
  SlideModel,
  StudioState,
} from "./types.js";

const QUICK_PROMPT_CHIPS = [
  "Convert to 3-step chevron",
  "Add Morph zoom to next slide",
  "Make punchier",
];

export function App() {
  const [state, setState] = useState<StudioState | null>(null);
  const [previewState, setPreviewState] = useState<{
    comboId: string;
    compiledSlides: Record<string, CompiledSlide>;
  } | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [themeMode, setThemeMode] = useState<"light" | "dark">("light");
  const [inspectorTab, setInspectorTab] = useState<"director" | "design" | "motion">("director");
  const [filmstripCollapsed, setFilmstripCollapsed] = useState(false);
  const [showComboGallery, setShowComboGallery] = useState(false);
  const [zoomPct, setZoomPct] = useState<"fit" | "75" | "100" | "125">("fit");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [slotsDraft, setSlotsDraft] = useState("");
  const [statusToast, setStatusToast] = useState("");

  // Motion Scrubber & Present Mode
  const [scrubberCollapsed, setScrubberCollapsed] = useState(false);
  const [scrubberProgress, setScrubberProgress] = useState(1);
  const [scrubberPlaying, setScrubberPlaying] = useState(false);
  const [presentMode, setPresentMode] = useState(false);

  // Editorial AI Director State
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [directorRunning, setDirectorRunning] = useState(false);
  const [directorStep, setDirectorStep] = useState(0);

  // Canvas-Anchored Ctrl+K Floating Prompt
  const [selectedElement, setSelectedElement] = useState<CompiledElement | null>(null);
  const [quickPromptOpen, setQuickPromptOpen] = useState(false);
  const [quickPromptPos, setQuickPromptPos] = useState<{ x: number; y: number }>({ x: 320, y: 180 });
  const [quickPromptDraft, setQuickPromptDraft] = useState("");

  const syncState = useCallback(
    (data: StudioState, preferSlideId?: string) => {
      setState(data);
      setTitleDraft(data.deck.meta.title);
      const nextId =
        preferSlideId && data.deck.slides.some((s) => s.id === preferSlideId)
          ? preferSlideId
          : selectedId && data.deck.slides.some((s) => s.id === selectedId)
            ? selectedId
            : data.deck.slides[0]?.id ?? "";
      setSelectedId(nextId);
      const slide = data.deck.slides.find((s) => s.id === nextId);
      setSlotsDraft(slide?.mode === "native" && slide.slots ? JSON.stringify(slide.slots, null, 2) : "");
    },
    [selectedId],
  );

  useEffect(() => {
    void fetch("/api/deck")
      .then((r) => r.json())
      .then((d: StudioState) => syncState(d));
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", themeMode);
  }, [themeMode]);

  // Global Ctrl+K shortcut & Esc handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickPromptPos({ x: Math.max(240, window.innerWidth / 2 - 180), y: 130 });
        setQuickPromptOpen((v) => !v);
      } else if (e.key === "Escape") {
        setQuickPromptOpen(false);
        setShowComboGallery(false);
        setPresentMode(false);
      } else if (presentMode && state) {
        const idx = state.deck.slides.findIndex((s) => s.id === selectedId);
        if (e.key === "ArrowRight" || e.key === " ") {
          const next = state.deck.slides[Math.min(state.deck.slides.length - 1, idx + 1)];
          if (next) {
            setSelectedId(next.id);
            setScrubberProgress(0);
            setScrubberPlaying(true);
          }
        } else if (e.key === "ArrowLeft") {
          const prev = state.deck.slides[Math.max(0, idx - 1)];
          if (prev) setSelectedId(prev.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [presentMode, selectedId, state]);

  useEffect(() => {
    if (scrubberPlaying && scrubberProgress >= 1) {
      setScrubberPlaying(false);
    }
  }, [scrubberPlaying, scrubberProgress]);

  if (!state) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", color: "var(--ink-secondary)" }}>
        Warming Forma Studio v0.2…
      </div>
    );
  }

  const activeComboId = previewState?.comboId ?? state.deck.combo ?? "swiss-keynote";
  const activeCombo = state.combos.find((c) => c.id === activeComboId) ?? state.combos[0];
  const selectedSlide = state.deck.slides.find((s) => s.id === selectedId);
  const compiledMap = previewState?.compiledSlides ?? state.compiledSlides;
  const compiled = selectedSlide ? compiledMap[selectedSlide.id] : undefined;
  const morphSourceCompiled =
    selectedSlide?.morphFrom ? compiledMap[selectedSlide.morphFrom] : undefined;

  const selectSlide = (s: SlideModel) => {
    setSelectedId(s.id);
    setSelectedElement(null);
    setSlotsDraft(s.mode === "native" && s.slots ? JSON.stringify(s.slots, null, 2) : "");
  };

  const handlePreviewCombo = async (comboId: string | null) => {
    if (!comboId) {
      setPreviewState(null);
      return;
    }
    const res = await fetch("/api/combo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comboId, preview: true }),
    });
    const data = (await res.json()) as { combo: string; compiledSlides: Record<string, CompiledSlide> };
    setPreviewState({ comboId: data.combo, compiledSlides: data.compiledSlides });
  };

  const handleApplyCombo = async (comboId: string) => {
    setPreviewState(null);
    const res = await fetch("/api/combo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comboId, preview: false }),
    });
    const data = (await res.json()) as StudioState;
    syncState(data);
    setStatusToast(`Applied ${comboId}`);
  };

  const handleToggleLock = async (s: SlideModel) => {
    const res = await fetch(`/api/slide/${encodeURIComponent(s.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lockedByHuman: !s.lockedByHuman }),
    });
    const data = (await res.json()) as StudioState;
    syncState(data, s.id);
  };

  const handleRemaster = async (s: SlideModel) => {
    const defaultSlots = {
      heading: `Remastered ${s.id}`,
      left: { title: "Context", bullets: ["Preserved legacy content", "Applied Forma 4D Combo"] },
      right: { title: "Impact", bullets: ["Zero overflow guaranteed", "Editable native shapes"] },
    };
    const res = await fetch(`/api/slide/${encodeURIComponent(s.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remasterArchetype: "two-column", slots: defaultSlots }),
    });
    const data = (await res.json()) as StudioState;
    syncState(data, s.id);
  };

  const handleRunDirector = async (opts: {
    prompt: string;
    mode: "create" | "surgical";
    comboId: string;
    contextRefs: string[];
  }) => {
    setDirectorRunning(true);
    setDirectorStep(0);
    const stepTimer = window.setInterval(() => {
      setDirectorStep((prev) => Math.min(3, prev + 1));
    }, 65);

    try {
      const res = await fetch("/api/director", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...opts,
          selectedSlideId: selectedId,
        }),
      });
      const data = (await res.json()) as StudioState & { execution: ExecutionRecord };
      window.clearInterval(stepTimer);
      setDirectorStep(3);
      if (data.execution) {
        setExecutions((prev) => [...prev, data.execution]);
        const firstTouched = data.execution.touchedSlides[0]?.id;
        syncState(data, firstTouched);
      }
    } finally {
      window.clearInterval(stepTimer);
      setDirectorRunning(false);
    }
  };

  const handleRevert = async () => {
    const res = await fetch("/api/revert", { method: "POST" });
    const data = (await res.json()) as StudioState & { ok: boolean };
    if (data.ok) {
      syncState(data);
      setStatusToast("Reverted last change");
    }
  };

  const handleSaveSlots = async () => {
    if (!selectedSlide || selectedSlide.mode !== "native") return;
    try {
      const parsed = JSON.parse(slotsDraft) as Record<string, unknown>;
      const res = await fetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slots: parsed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusToast(`Error: ${data.error}`);
        return;
      }
      syncState(data as StudioState, selectedSlide.id);
      setStatusToast("Updated slide slots");
    } catch (err) {
      setStatusToast(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExport = async () => {
    const res = await fetch("/api/export", { method: "POST" });
    const data = (await res.json()) as { ok: boolean; outPath?: string; error?: string };
    if (data.ok) {
      setStatusToast(`Exported ${data.outPath ?? "deck.pptx"}`);
      const a = document.createElement("a");
      a.href = "/api/export/download";
      a.download = "deck.pptx";
      a.click();
    } else {
      setStatusToast(`Export failed: ${data.error}`);
    }
  };

  const handleImportFile = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const contentBase64 = btoa(binary);
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: file.name, contentBase64 }),
    });
    const data = (await res.json()) as StudioState;
    syncState(data);
    setStatusToast(`Imported ${file.name}`);
  };

  const issueCount = state.lint.errors.length;
  const zoomScale =
    zoomPct === "75" ? 0.75 : zoomPct === "100" ? 1 : zoomPct === "125" ? 1.25 : 1;

  return (
    <div
      className="forma-studio"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) void handleImportFile(file);
      }}
    >
      {/* 44px Floating Top Header */}
      <header className="forma-header" style={{ position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          {/* Forma Mark */}
          <svg
            width={26}
            height={26}
            viewBox="0 0 64 64"
            fill="none"
            style={{ flexShrink: 0, display: "block" }}
            aria-label="Forma v0.2"
          >
            <rect width="64" height="64" rx="14" fill="#E84D37" />
            <rect x="16" y="15" width="32" height="9" rx="3.5" fill="#FFFFFF" />
            <rect x="16" y="28" width="24" height="9" rx="3.5" fill="#FAF9F6" fillOpacity="0.88" />
            <rect x="16" y="41" width="11" height="9" rx="3.5" fill="#FFFFFF" />
            <circle cx="43" cy="45.5" r="4.5" fill="#C9A961" />
          </svg>

          {editingTitle ? (
            <input
              aria-label="Deck Title"
              value={titleDraft}
              autoFocus
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={async () => {
                setEditingTitle(false);
                const res = await fetch("/api/deck/meta", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ title: titleDraft }),
                });
                syncState((await res.json()) as StudioState);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              style={{
                border: "1px solid var(--accent-coral)",
                borderRadius: 6,
                padding: "3px 7px",
                background: "var(--card-bg)",
                color: "var(--ink-primary)",
                fontSize: 13,
                fontWeight: 600,
              }}
            />
          ) : (
            <button
              onClick={() => setEditingTitle(true)}
              style={{
                border: "none",
                background: "none",
                color: "var(--ink-primary)",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
                padding: "3px 6px",
                borderRadius: 6,
              }}
              title="Click to rename deck"
            >
              {state.deck.meta.title}
            </button>
          )}

          <span style={{ color: "var(--ink-muted)" }}>·</span>

          {/* Combo Preset Switcher Pill */}
          <button
            className="forma-pill"
            onClick={() => setShowComboGallery((v) => !v)}
            style={{ cursor: "pointer", padding: "4px 10px" }}
            aria-label="Open Combo Gallery"
          >
            <span style={{ width: 7, height: 7, borderRadius: 999, background: activeCombo?.colors.primary }} />
            <span style={{ width: 7, height: 7, borderRadius: 999, background: activeCombo?.colors.accent }} />
            <span style={{ width: 7, height: 7, borderRadius: 999, background: activeCombo?.colors.background, border: "1px solid rgba(128,128,128,0.3)" }} />
            <span style={{ fontWeight: 600, color: "var(--ink-primary)" }}>
              {activeCombo?.name ?? "Swiss Keynote"} ▾
            </span>
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {statusToast && (
            <span className="forma-mono" style={{ color: "var(--ink-secondary)" }}>
              {statusToast}
            </span>
          )}

          {/* Live Health Indicator */}
          <span
            className="forma-pill"
            style={{
              background: issueCount === 0 ? "var(--health-emerald-soft)" : "var(--accent-coral-soft)",
              color: issueCount === 0 ? "var(--health-emerald)" : "var(--accent-coral)",
              borderColor: "transparent",
              fontWeight: 600,
            }}
          >
            <span>{issueCount === 0 ? "● ✓" : "● !"}</span>
            <span>{issueCount === 0 ? "0 issues" : `${issueCount} issues`}</span>
          </span>

          {/* Zoom Control */}
          <select
            aria-label="Zoom"
            value={zoomPct}
            onChange={(e) => setZoomPct(e.target.value as typeof zoomPct)}
            className="forma-btn"
            style={{ padding: "4px 7px" }}
          >
            <option value="fit">Fit</option>
            <option value="75">75%</option>
            <option value="100">100%</option>
            <option value="125">125%</option>
          </select>

          <button
            className="forma-btn"
            onClick={() => setThemeMode((t) => (t === "light" ? "dark" : "light"))}
            title="Toggle Warm Paper & Ink / Obsidian Studio"
          >
            {themeMode === "light" ? "Obsidian" : "Paper"}
          </button>

          <button
            className="forma-btn"
            onClick={() => {
              setScrubberProgress(0);
              setScrubberPlaying(true);
              setPresentMode(true);
            }}
          >
            ▶ Present
          </button>

          <button className="forma-btn forma-btn-coral" onClick={handleExport}>
            Export .pptx
          </button>
        </div>

        {showComboGallery && (
          <ComboGallery
            combos={state.combos}
            activeComboId={activeComboId}
            onPreview={handlePreviewCombo}
            onSelect={handleApplyCombo}
            onClose={() => {
              setPreviewState(null);
              setShowComboGallery(false);
            }}
          />
        )}
      </header>

      {/* 3-Pane Workspace */}
      <div className={`forma-workspace ${filmstripCollapsed ? "filmstrip-collapsed" : ""}`}>
        {/* 204px Left Filmstrip */}
        <aside className="forma-filmstrip">
          <div
            style={{
              padding: "8px 10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid var(--card-border)",
            }}
          >
            {!filmstripCollapsed && (
              <span className="forma-mono" style={{ fontWeight: 600, color: "var(--ink-secondary)" }}>
                SLIDES ({state.deck.slides.length})
              </span>
            )}
            <button
              className="forma-btn"
              onClick={() => setFilmstripCollapsed((c) => !c)}
              style={{ padding: "2px 6px", fontSize: 11 }}
              title="Toggle Filmstrip"
            >
              {filmstripCollapsed ? "▸" : "◂"}
            </button>
          </div>

          {!filmstripCollapsed && (
            <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 0 }}>
              {state.deck.slides.map((s, idx) => {
                const c = compiledMap[s.id];
                const isActive = s.id === selectedId;
                const nextSlide = state.deck.slides[idx + 1];
                const hasMorphBridge = nextSlide?.morphFrom === s.id;

                return (
                  <div key={s.id} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div
                      className="thumb-card"
                      onClick={() => selectSlide(s)}
                      style={{
                        width: "100%",
                        borderRadius: 8,
                        border: isActive
                          ? "2px solid var(--accent-coral)"
                          : s.lockedByHuman
                            ? "1.5px solid var(--lock-gold)"
                            : "1px solid var(--card-border)",
                        background: "var(--card-bg)",
                        overflow: "hidden",
                        cursor: "pointer",
                        position: "relative",
                      }}
                    >
                      <div style={{ aspectRatio: "16 / 9", width: "100%", pointerEvents: "none" }}>
                        <SlideCanvas compiled={c} slide={s} />
                      </div>

                      {/* Slide Index + Mode Badge */}
                      <div
                        style={{
                          padding: "4px 7px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          borderTop: "1px solid var(--card-border)",
                          fontSize: 10.5,
                        }}
                      >
                        <span className="forma-mono" style={{ fontWeight: 600 }}>
                          {idx + 1} · {s.id}
                        </span>
                        {s.lockedByHuman ? (
                          <span style={{ color: "var(--lock-gold)", fontWeight: 600 }}>Locked</span>
                        ) : (
                          <span style={{ color: "var(--ink-muted)" }}>{s.archetype ?? s.mode}</span>
                        )}
                      </div>

                      {/* Hover Gold Lock + Remaster Controls */}
                      <div
                        className="thumb-hover-actions"
                        style={{
                          position: "absolute",
                          top: 5,
                          right: 5,
                          display: "flex",
                          gap: 4,
                        }}
                      >
                        {s.mode === "passthrough" && !s.lockedByHuman && (
                          <button
                            className="forma-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRemaster(s);
                            }}
                            style={{ padding: "2px 6px", fontSize: 10, background: "var(--card-bg)" }}
                          >
                            Remaster
                          </button>
                        )}
                        <button
                          className="forma-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleLock(s);
                          }}
                          style={{
                            padding: "2px 6px",
                            fontSize: 10,
                            background: s.lockedByHuman ? "var(--lock-gold)" : "var(--card-bg)",
                            color: s.lockedByHuman ? "#111214" : "var(--ink-primary)",
                            borderColor: s.lockedByHuman ? "var(--lock-gold)" : "var(--card-border)",
                          }}
                        >
                          {s.lockedByHuman ? "Unlock" : "Lock"}
                        </button>
                      </div>
                    </div>

                    {/* Morph Bridge Indicator or 12px spacer */}
                    {hasMorphBridge ? (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          margin: "2px 0",
                        }}
                      >
                        <div style={{ width: 1.5, height: 6, background: "var(--accent-coral)" }} />
                        <span
                          className="forma-mono"
                          style={{
                            fontSize: 9.5,
                            padding: "1px 7px",
                            borderRadius: 999,
                            background: "var(--accent-coral)",
                            color: "#FFF",
                            fontWeight: 600,
                          }}
                        >
                          ↕ Morph
                        </span>
                        <div style={{ width: 1.5, height: 6, background: "var(--accent-coral)" }} />
                      </div>
                    ) : (
                      <div style={{ height: 12 }} />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Center Dot-Grid Stage + 48px Bottom Motion Scrubber */}
        <section className="forma-stage-col">
          <main className="forma-stage" onClick={() => setQuickPromptOpen(false)}>
            <div
              className="forma-slide-board"
              style={{
                transform: zoomPct === "fit" ? undefined : `scale(${zoomScale})`,
                transformOrigin: "center center",
              }}
            >
              <SlideCanvas
                compiled={compiled}
                sourceCompiled={morphSourceCompiled}
                slide={selectedSlide}
                interactive
                scrubberProgress={scrubberProgress}
                selectedElementName={selectedElement?.name ?? null}
                onSelectElement={(el, rect) => {
                  setSelectedElement(el);
                  setQuickPromptPos({
                    x: Math.min(window.innerWidth - 380, Math.max(220, rect.x + 12)),
                    y: Math.min(window.innerHeight - 180, Math.max(60, rect.y - 24)),
                  });
                  setQuickPromptOpen(true);
                }}
                onRemaster={() => selectedSlide && void handleRemaster(selectedSlide)}
              />
            </div>

            {/* Canvas-Anchored Ctrl+K Floating Prompt (360px) */}
            {quickPromptOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: "fixed",
                  left: quickPromptPos.x,
                  top: quickPromptPos.y,
                  width: 360,
                  background: "var(--card-bg)",
                  border: "1px solid var(--accent-coral)",
                  borderRadius: 12,
                  boxShadow: "0 12px 32px rgba(17,18,20,0.16)",
                  padding: 10,
                  zIndex: 70,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="forma-mono" style={{ color: "var(--accent-coral)", fontWeight: 600 }}>
                    ✦ Quick Direct · {selectedSlide?.id ?? "slide"}
                    {selectedElement ? ` · ${selectedElement.targetGroup}` : ""}
                  </span>
                  <button
                    className="forma-btn"
                    onClick={() => setQuickPromptOpen(false)}
                    style={{ padding: "1px 6px", fontSize: 10 }}
                  >
                    Esc
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!quickPromptDraft.trim()) return;
                    void handleRunDirector({
                      prompt: quickPromptDraft,
                      mode: "surgical",
                      comboId: activeComboId,
                      contextRefs: selectedId ? [`@${selectedId}`] : [],
                    });
                    setQuickPromptDraft("");
                    setQuickPromptOpen(false);
                  }}
                  style={{ display: "flex", gap: 6 }}
                >
                  <input
                    aria-label="Canvas Quick Prompt"
                    autoFocus
                    value={quickPromptDraft}
                    onChange={(e) => setQuickPromptDraft(e.target.value)}
                    placeholder="Edit selection or slide…"
                    style={{
                      flex: 1,
                      border: "1px solid var(--card-border)",
                      borderRadius: 6,
                      padding: "6px 9px",
                      background: "var(--chrome-bg)",
                      color: "var(--ink-primary)",
                      fontSize: 12,
                    }}
                  />
                  <button type="submit" className="forma-btn forma-btn-coral">
                    Run
                  </button>
                </form>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  {QUICK_PROMPT_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      className="forma-pill"
                      onClick={() => {
                        void handleRunDirector({
                          prompt: chip,
                          mode: "surgical",
                          comboId: activeComboId,
                          contextRefs: selectedId ? [`@${selectedId}`] : [],
                        });
                        setQuickPromptOpen(false);
                      }}
                      style={{ cursor: "pointer", fontSize: 10.5 }}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </main>

          <MotionScrubber
            slide={selectedSlide}
            progress={scrubberProgress}
            playing={scrubberPlaying}
            collapsed={scrubberCollapsed}
            onToggleCollapse={() => setScrubberCollapsed((c) => !c)}
            onTogglePlay={() => {
              if (scrubberProgress >= 1) setScrubberProgress(0);
              setScrubberPlaying((p) => !p);
            }}
            onSeek={(v) => setScrubberProgress(v)}
          />
        </section>

        {/* 340px Right Contextual Inspector */}
        <aside className="forma-inspector">
          <div style={{ padding: "10px 12px 6px", borderBottom: "1px solid var(--card-border)" }}>
            <div className="forma-segmented">
              {(["director", "design", "motion"] as const).map((tab) => (
                <button
                  key={tab}
                  className={inspectorTab === tab ? "active" : ""}
                  onClick={() => setInspectorTab(tab)}
                  style={{ textTransform: "capitalize" }}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {inspectorTab === "director" && (
            <AiDirector
              executions={executions}
              running={directorRunning}
              activeStep={directorStep}
              combos={state.combos}
              activeComboId={activeComboId}
              slides={state.deck.slides}
              sources={state.sources}
              selectedSlideId={selectedId}
              canRevert={state.canRevert}
              onSelectSlide={(id) => {
                const s = state.deck.slides.find((x) => x.id === id);
                if (s) selectSlide(s);
              }}
              onSelectCombo={(id) => void handleApplyCombo(id)}
              onRevert={() => void handleRevert()}
              onRunPrompt={(opts) => void handleRunDirector(opts)}
            />
          )}

          {inspectorTab === "design" && (
            <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  background: "var(--card-bg)",
                  border: "1px solid var(--card-border)",
                  borderRadius: 10,
                  padding: 10,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>Lint & Health</div>
                <div style={{ fontSize: 12, color: state.lint.ok ? "var(--health-emerald)" : "var(--accent-coral)" }}>
                  {state.lint.ok
                    ? "All slides pass opentype.js glyph & WCAG AA checks."
                    : `${state.lint.errors.length} error(s) detected`}
                </div>
                {state.lint.warnings.map((w, i) => (
                  <div key={i} style={{ marginTop: 6, fontSize: 11, color: "var(--lock-gold)" }}>
                    {w.slideId}: {w.message}
                  </div>
                ))}
              </div>

              {selectedSlide?.mode === "native" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 600, fontSize: 12 }}>
                      Slots ({selectedSlide.archetype})
                    </span>
                    {selectedSlide.lockedByHuman && (
                      <span className="forma-pill" style={{ color: "var(--lock-gold)", borderColor: "var(--lock-gold)" }}>
                        Human Locked
                      </span>
                    )}
                  </div>
                  <textarea
                    aria-label="Slot JSON Editor"
                    value={slotsDraft}
                    onChange={(e) => setSlotsDraft(e.target.value)}
                    className="forma-mono"
                    style={{
                      flex: 1,
                      minHeight: 240,
                      padding: 10,
                      borderRadius: 8,
                      border: "1px solid var(--card-border)",
                      background: "var(--card-bg)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <button
                    className="forma-btn forma-btn-coral"
                    disabled={selectedSlide.lockedByHuman}
                    onClick={handleSaveSlots}
                    style={{ justifyContent: "center" }}
                  >
                    {selectedSlide.lockedByHuman ? "Locked by Human" : "Apply Slot Changes"}
                  </button>
                </div>
              )}

              <label
                style={{
                  border: "1px dashed var(--card-border)",
                  borderRadius: 8,
                  padding: 10,
                  textAlign: "center",
                  fontSize: 11.5,
                  color: "var(--ink-secondary)",
                  cursor: "pointer",
                }}
              >
                Import `.pptx`, `.md`, or `.txt`
                <input
                  type="file"
                  accept=".pptx,.md,.txt,.docx,.pdf"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                  }}
                />
              </label>
            </div>
          )}

          {inspectorTab === "motion" && selectedSlide?.mode === "native" && (
            <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  background: "var(--card-bg)",
                  border: "1px solid var(--card-border)",
                  borderRadius: 10,
                  padding: 10,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <label style={{ fontSize: 11.5, fontWeight: 600 }}>Slide Transition</label>
                <select
                  value={selectedSlide.motion?.transition ?? "none"}
                  disabled={selectedSlide.lockedByHuman}
                  onChange={async (e) => {
                    const res = await fetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        motion: {
                          transition: e.target.value,
                          steps: selectedSlide.motion?.steps ?? [],
                        },
                      }),
                    });
                    syncState((await res.json()) as StudioState, selectedSlide.id);
                  }}
                  className="forma-btn"
                >
                  {["none", "fade", "wipe", "push", "split", "cover", "uncover", "zoom", "morph"].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                <label style={{ fontSize: 11.5, fontWeight: 600, marginTop: 4 }}>Morph Source (`morphFrom`)</label>
                <select
                  value={selectedSlide.morphFrom ?? ""}
                  disabled={selectedSlide.lockedByHuman}
                  onChange={async (e) => {
                    const res = await fetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        morphFrom: e.target.value || null,
                        motion: {
                          transition: e.target.value ? "morph" : (selectedSlide.motion?.transition ?? "fade"),
                          steps: selectedSlide.motion?.steps ?? [],
                        },
                      }),
                    });
                    syncState((await res.json()) as StudioState, selectedSlide.id);
                  }}
                  className="forma-btn"
                >
                  <option value="">None</option>
                  {state.deck.slides
                    .filter((s) => s.id !== selectedSlide.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} ({s.archetype ?? s.mode})
                      </option>
                    ))}
                </select>
              </div>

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
                <div style={{ fontSize: 11.5, fontWeight: 600 }}>Choreography Steps</div>
                {(selectedSlide.motion?.steps ?? []).length === 0 ? (
                  <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                    No step animations (uses slide transition only).
                  </div>
                ) : (
                  (selectedSlide.motion?.steps ?? []).map((st, idx) => (
                    <div
                      key={idx}
                      className="forma-mono"
                      style={{
                        padding: "6px 8px",
                        borderRadius: 6,
                        background: "var(--control-fill)",
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>{st.target}</span>
                      <span>
                        {st.preset} · {st.trigger}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Fullscreen Present Mode */}
      {presentMode && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "#09090B",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: 32,
          }}
        >
          <div style={{ width: "100%", maxWidth: 1120, aspectRatio: "16 / 9" }}>
            <SlideCanvas
              compiled={compiled}
              sourceCompiled={morphSourceCompiled}
              slide={selectedSlide}
              scrubberProgress={scrubberProgress}
            />
          </div>
          <div style={{ marginTop: 14, display: "flex", gap: 10, alignItems: "center" }}>
            <button
              className="forma-btn"
              onClick={() => {
                const idx = state.deck.slides.findIndex((s) => s.id === selectedId);
                const prev = state.deck.slides[Math.max(0, idx - 1)];
                if (prev) setSelectedId(prev.id);
              }}
            >
              ← Prev
            </button>
            <span className="forma-mono" style={{ color: "#F4F4F5" }}>
              {selectedId}
            </span>
            <button
              className="forma-btn"
              onClick={() => {
                const idx = state.deck.slides.findIndex((s) => s.id === selectedId);
                const next = state.deck.slides[Math.min(state.deck.slides.length - 1, idx + 1)];
                if (next) {
                  setSelectedId(next.id);
                  setScrubberProgress(0);
                  setScrubberPlaying(true);
                }
              }}
            >
              Next →
            </button>
            <button className="forma-btn forma-btn-coral" onClick={() => setPresentMode(false)}>
              Exit (Esc)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
