import { useCallback, useEffect, useState } from "react";
import { loadAiKeyConfig, studioFetch, type AiKeyConfig } from "./lib/aiKeys.js";
import { AiDirector } from "./components/AiDirector.js";
import { BrandMark } from "./components/BrandMark.js";
import { ComboGallery } from "./components/ComboGallery.js";
import { LinksDrawer } from "./components/LinksDrawer.js";
import { MotionScrubber } from "./components/MotionScrubber.js";
import { SheetsStudio } from "./components/SheetsStudio.js";
import { SlideCanvas } from "./components/SlideCanvas.js";
import type {
  CompiledElement,
  CompiledSlide,
  ExecutionRecord,
  SheetsStatePayload,
  SlideModel,
  StudioState,
  SuiteStatePayload,
} from "./types.js";

const QUICK_PROMPT_CHIPS = [
  "Convert to 3-step chevron",
  "Add Morph zoom to next slide",
  "Make punchier",
];

export function App() {
  const [activeApp, setActiveApp] = useState<"slides" | "sheets" | "links">("slides");
  const [state, setState] = useState<StudioState | null>(null);
  const [sheetsState, setSheetsState] = useState<SheetsStatePayload | null>(null);
  const [suiteState, setSuiteState] = useState<SuiteStatePayload | null>(null);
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

  // Editorial AI Director & BYOK State
  const [byokConfig, setByokConfig] = useState<AiKeyConfig>(() => loadAiKeyConfig());
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [directorRunning, setDirectorRunning] = useState(false);
  const [directorStep, setDirectorStep] = useState(0);

  // Google Slides-like Filmstrip CRUD, HTML Overlay Portal Inline Editor & Presenter Notes
  const [showAddSlideMenu, setShowAddSlideMenu] = useState(false);
  const [inlineEdit, setInlineEdit] = useState<{
    slideId: string;
    slotPath: string;
    rawTemplate: string;
    resolvedText: string;
    draft: string;
    rect: { left: number; top: number; width: number; height: number };
    fontSizePx: number;
    fontFace: string;
    color: string;
  } | null>(null);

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

  const refreshSuite = useCallback(async () => {
    const res = await fetch("/api/suite");
    if (!res.ok) return;
    const data = (await res.json()) as SuiteStatePayload & {
      deckState?: StudioState;
      sheetsState?: SheetsStatePayload;
    };
    setSuiteState(data);
    if (data.sheetsState) setSheetsState(data.sheetsState);
    if (data.deckState) syncState(data.deckState);
  }, [syncState]);

  useEffect(() => {
    void fetch("/api/suite")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data:
            | (SuiteStatePayload & {
                deckState?: StudioState;
                sheetsState?: SheetsStatePayload;
              })
            | null,
        ) => {
          if (!data) return;
          setSuiteState(data);
          if (data.sheetsState) setSheetsState(data.sheetsState);
          if (data.deckState) syncState(data.deckState);
        },
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        Warming Forma Slides Studio v0.2…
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

  const readErrorMessage = (data: unknown, fallback: string): string => {
    if (data && typeof data === "object" && "error" in data) {
      const err = (data as { error?: unknown }).error;
      if (typeof err === "string") return err;
      if (err && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
        return (err as { message: string }).message;
      }
    }
    return fallback;
  };

  const handlePreviewCombo = async (comboId: string | null) => {
    if (!comboId) {
      setPreviewState(null);
      return;
    }
    const res = await studioFetch("/api/combo", {
      method: "POST",
      body: JSON.stringify({ comboId, preview: true }),
    });
    const data = (await res.json().catch(() => ({}))) as { combo: string; compiledSlides: Record<string, CompiledSlide> };
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Preview failed (${res.status})`));
      return;
    }
    setPreviewState({ comboId: data.combo, compiledSlides: data.compiledSlides });
  };

  const handleApplyCombo = async (comboId: string) => {
    setPreviewState(null);
    const res = await studioFetch("/api/combo", {
      method: "POST",
      body: JSON.stringify({ comboId, preview: false }),
    });
    const data = (await res.json().catch(() => ({}))) as StudioState;
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Failed to apply ${comboId}`));
      return;
    }
    syncState(data);
    setStatusToast(`Applied ${comboId}`);
  };

  const handleToggleLock = async (s: SlideModel) => {
    const res = await studioFetch(`/api/slide/${encodeURIComponent(s.id)}`, {
      method: "PUT",
      body: JSON.stringify({ lockedByHuman: !s.lockedByHuman }),
    });
    const data = (await res.json().catch(() => ({}))) as StudioState;
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Lock toggle failed (${res.status})`));
      return;
    }
    syncState(data, s.id);
  };

  const handleRemaster = async (s: SlideModel) => {
    const defaultSlots = {
      heading: `Remastered ${s.id}`,
      left: { title: "Context", bullets: ["Preserved legacy content", "Applied Forma 4D Combo"] },
      right: { title: "Impact", bullets: ["Zero overflow guaranteed", "Editable native shapes"] },
    };
    const res = await studioFetch(`/api/slide/${encodeURIComponent(s.id)}`, {
      method: "PUT",
      body: JSON.stringify({ remasterArchetype: "two-column", slots: defaultSlots }),
    });
    const data = (await res.json().catch(() => ({}))) as StudioState;
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Remaster failed (${res.status})`));
      return;
    }
    syncState(data, s.id);
  };

  const handleRunDirector = async (opts: {
    prompt: string;
    mode: "create" | "surgical";
    comboId: string;
    contextRefs: string[];
    forceLocalFallback?: boolean;
  }) => {
    setDirectorRunning(true);
    setDirectorStep(0);
    const stepTimer = window.setInterval(() => {
      setDirectorStep((prev) => Math.min(3, prev + 1));
    }, 65);

    const activeCfg = opts.forceLocalFallback
      ? { ...byokConfig, provider: "local-deterministic" as const, apiKey: "" }
      : byokConfig;

    try {
      const res = await studioFetch("/api/director", {
        method: "POST",
        includeApiKey: true,
        byok: activeCfg,
        body: JSON.stringify({
          prompt: opts.prompt,
          mode: opts.mode,
          comboId: opts.comboId,
          contextRefs: opts.contextRefs,
          selectedSlideId: selectedId,
          expectedRevision: state?.revision,
          provider: activeCfg.provider,
          model: activeCfg.model,
          baseUrl: activeCfg.baseUrl,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as StudioState & { execution?: ExecutionRecord };
      window.clearInterval(stepTimer);
      setDirectorStep(3);
      if (!res.ok) {
        setStatusToast(readErrorMessage(data, `Director request failed (${res.status})`));
        return;
      }
      if (data.execution) {
        setExecutions((prev) => [...prev, data.execution!]);
        const firstTouched = data.execution.touchedSlides[0]?.id;
        syncState(data, firstTouched);
      }
    } finally {
      window.clearInterval(stepTimer);
      setDirectorRunning(false);
    }
  };

  const handleRevert = async () => {
    const res = await studioFetch("/api/revert", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as StudioState & { ok: boolean };
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Revert failed (${res.status})`));
      return;
    }
    if (data.ok) {
      syncState(data);
      setStatusToast("Reverted last change");
    }
  };

  const handleSaveSlots = async () => {
    if (!selectedSlide || selectedSlide.mode !== "native") return;
    try {
      const parsed = JSON.parse(slotsDraft) as Record<string, unknown>;
      const res = await studioFetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
        method: "PUT",
        body: JSON.stringify({ slots: parsed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusToast(`Error: ${readErrorMessage(data, `HTTP ${res.status}`)}`);
        return;
      }
      syncState(data as StudioState, selectedSlide.id);
      setStatusToast("Updated slide slots");
    } catch (err) {
      setStatusToast(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExport = async () => {
    const res = await studioFetch("/api/export", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; outPath?: string; error?: string };
    if (!res.ok || !data.ok) {
      setStatusToast(`Export failed: ${readErrorMessage(data, `HTTP ${res.status}`)}`);
      return;
    }
    setStatusToast(`Exported ${data.outPath ?? "deck.pptx"}`);
    const a = document.createElement("a");
    a.href = "/api/export/download";
    a.download = "deck.pptx";
    a.click();
  };

  const handleImportFile = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const contentBase64 = btoa(binary);
    const res = await studioFetch("/api/import", {
      method: "POST",
      body: JSON.stringify({ fileName: file.name, contentBase64 }),
    });
    const data = (await res.json().catch(() => ({}))) as StudioState;
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Import failed (${res.status})`));
      return;
    }
    syncState(data);
    setStatusToast(`Imported ${file.name}`);
  };

  const handleSyncAll = async () => {
    const res = await studioFetch("/api/links/sync", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      suiteState?: SuiteStatePayload;
      deckState?: StudioState;
      sheetsState?: SheetsStatePayload;
      syncReport?: { changedLinks?: unknown[]; updatedSlides?: string[]; staleLockedConsumers?: unknown[] };
    };
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Sync failed (${res.status})`));
      return;
    }
    if (data.suiteState) setSuiteState(data.suiteState);
    if (data.deckState) syncState(data.deckState);
    if (data.sheetsState) setSheetsState(data.sheetsState);
    setStatusToast(
      data.ok
        ? `Synced ${data.syncReport?.changedLinks?.length ?? 0} links · ${data.syncReport?.updatedSlides?.length ?? 0} slides updated`
        : "Sync blocked by formula error",
    );
  };

  const handleUnlockAndSync = async (slideId: string) => {
    const res = await studioFetch("/api/links/unlock-and-sync", {
      method: "POST",
      body: JSON.stringify({ slideId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      suiteState?: SuiteStatePayload;
      deckState?: StudioState;
    };
    if (!res.ok) {
      setStatusToast(readErrorMessage(data, `Unlock & sync failed (${res.status})`));
      return;
    }
    if (data.suiteState) setSuiteState(data.suiteState);
    if (data.deckState) syncState(data.deckState, slideId);
    setStatusToast(`Unlocked ${slideId} & synced`);
  };

  const issueCount = state.lint.errors.length;
  const staleCount = suiteState?.staleLockedConsumers.length ?? 0;
  const linkCount = suiteState?.linkCount ?? 0;
  const zoomScale =
    zoomPct === "75" ? 0.75 : zoomPct === "100" ? 1 : zoomPct === "125" ? 1.25 : 1;

  return (
    <div className="forma-hub-shell">
      {/* 44px Suite Switcher Rail */}
      <nav className="forma-rail" aria-label="Forma Suite Switcher" data-testid="suite-rail">
        <div style={{ marginBottom: 4 }} title="Forma Suite Hub">
          <BrandMark app="forma" size={26} />
        </div>

        <button
          data-testid="rail-slides"
          aria-label="Forma Slides"
          title="Forma Slides"
          className={`forma-rail-btn ${activeApp === "slides" ? "active" : ""}`}
          style={{
            borderLeft: activeApp === "slides" ? "3px solid var(--accent-coral)" : "3px solid transparent",
          }}
          onClick={() => setActiveApp("slides")}
        >
          <BrandMark app="slides" size={20} />
        </button>

        <button
          data-testid="rail-sheets"
          aria-label="Forma Sheets"
          title="Forma Sheets"
          className={`forma-rail-btn ${activeApp === "sheets" ? "active" : ""}`}
          style={{
            borderLeft: activeApp === "sheets" ? "3px solid var(--accent-sheets)" : "3px solid transparent",
          }}
          onClick={() => setActiveApp("sheets")}
        >
          <BrandMark app="sheets" size={20} />
        </button>

        <button
          data-testid="rail-links"
          aria-label="Forma Links"
          title="Links & Data Bus"
          className={`forma-rail-btn ${activeApp === "links" ? "active" : ""}`}
          style={{
            borderLeft: activeApp === "links" ? "3px solid var(--lock-gold)" : "3px solid transparent",
          }}
          onClick={() => setActiveApp("links")}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          {(staleCount > 0 || linkCount > 0) && (
            <span
              style={{
                position: "absolute",
                top: 2,
                right: 2,
                width: 7,
                height: 7,
                borderRadius: 999,
                background: staleCount > 0 ? "var(--lock-gold)" : "var(--accent-sheets)",
              }}
            />
          )}
        </button>

        <div style={{ flex: 1 }} />

        <button
          aria-label="Toggle Theme"
          title="Toggle Light/Dark Theme"
          className="forma-rail-btn"
          onClick={() => setThemeMode((t) => (t === "light" ? "dark" : "light"))}
        >
          {themeMode === "light" ? "◐" : "☀"}
        </button>
      </nav>

      <div className="forma-hub-main">
        {activeApp === "sheets" && sheetsState ? (
          <SheetsStudio
            state={sheetsState}
            byokConfig={byokConfig}
            onChangeByok={setByokConfig}
            onUpdateState={(next) => {
              setSheetsState(next);
              void refreshSuite();
            }}
            onSyncTrigger={() => void handleSyncAll()}
            onJumpToSlide={(slideId) => {
              setActiveApp("slides");
              setSelectedId(slideId);
            }}
            onToast={(m) => setStatusToast(m)}
          />
        ) : activeApp === "links" && suiteState ? (
          <LinksDrawer
            suite={suiteState}
            onSyncAll={handleSyncAll}
            onUnlockAndSync={handleUnlockAndSync}
            onJumpToSheet={() => setActiveApp("sheets")}
            onJumpToSlide={(slideId) => {
              setActiveApp("slides");
              setSelectedId(slideId);
            }}
          />
        ) : (
          <div
            className="forma-studio"
            style={{ height: "100%" }}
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
                <BrandMark app="slides" size={26} />

          {editingTitle ? (
            <input
              aria-label="Deck Title"
              value={titleDraft}
              autoFocus
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={async () => {
                setEditingTitle(false);
                const res = await studioFetch("/api/deck/meta", {
                  method: "POST",
                  body: JSON.stringify({ title: titleDraft }),
                });
                const data = (await res.json().catch(() => ({}))) as StudioState;
                if (!res.ok) {
                  setStatusToast(readErrorMessage(data, `Rename failed (${res.status})`));
                  return;
                }
                syncState(data);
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
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span className="forma-mono" style={{ fontWeight: 600, color: "var(--ink-secondary)" }}>
                  SLIDES ({state.deck.slides.length})
                </span>
                <button
                  type="button"
                  data-testid="add-slide-btn"
                  className="forma-btn"
                  onClick={() => setShowAddSlideMenu((v) => !v)}
                  style={{ padding: "1px 6px", fontSize: 10.5 }}
                  title="Add New Slide"
                >
                  + New
                </button>
              </div>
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

          {showAddSlideMenu && !filmstripCollapsed && (
            <div
              data-testid="add-slide-menu"
              style={{
                padding: 8,
                borderBottom: "1px solid var(--card-border)",
                background: "var(--chrome-bg)",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 4,
              }}
            >
              {(["two-column", "canvas", "metric-cards", "comparison", "diagram", "title"] as const).map((arch) => (
                <button
                  key={arch}
                  type="button"
                  className="forma-btn"
                  style={{ fontSize: 10, padding: "4px 6px", justifyContent: "center" }}
                  onClick={async () => {
                    setShowAddSlideMenu(false);
                    const res = await studioFetch("/api/slides", {
                      method: "POST",
                      body: JSON.stringify({ archetype: arch, afterSlideId: selectedId }),
                    });
                    const data = (await res.json().catch(() => ({}))) as StudioState & { createdId?: string };
                    if (!res.ok) {
                      setStatusToast(readErrorMessage(data, `Add slide failed (${res.status})`));
                      return;
                    }
                    syncState(data, data.createdId);
                    setStatusToast(`Added ${arch} slide`);
                  }}
                >
                  + {arch}
                </button>
              ))}
            </div>
          )}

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
                          onClick={async (e) => {
                            e.stopPropagation();
                            const res = await studioFetch(`/api/slides/${encodeURIComponent(s.id)}/duplicate`, {
                              method: "POST",
                            });
                            const data = (await res.json().catch(() => ({}))) as StudioState & { createdId?: string };
                            if (!res.ok) {
                              setStatusToast(readErrorMessage(data, `Duplicate failed (${res.status})`));
                              return;
                            }
                            syncState(data, data.createdId);
                            setStatusToast(`Duplicated ${s.id}`);
                          }}
                          style={{ padding: "2px 5px", fontSize: 10, background: "var(--card-bg)" }}
                          title="Duplicate slide"
                        >
                          ⧉
                        </button>
                        {state.deck.slides.length > 1 && (
                          <button
                            className="forma-btn"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const res = await studioFetch(`/api/slides/${encodeURIComponent(s.id)}`, {
                                method: "DELETE",
                              });
                              const data = (await res.json().catch(() => ({}))) as StudioState;
                              if (!res.ok) {
                                setStatusToast(readErrorMessage(data, `Delete failed (${res.status})`));
                                return;
                              }
                              syncState(data);
                              setStatusToast(`Deleted ${s.id}`);
                            }}
                            style={{ padding: "2px 5px", fontSize: 10, background: "var(--card-bg)" }}
                            title="Delete slide"
                          >
                            ×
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
                onRequestInlineEdit={(el, rect) => {
                  if (!selectedSlide || selectedSlide.mode !== "native" || !el.slotPath) return;
                  const cleanPath = el.slotPath.replace(/^slots\./, "");
                  let rawVal: unknown = selectedSlide.slots;
                  for (const seg of cleanPath.split(".")) {
                    const m = /^([a-zA-Z0-9_]+)\[(\d+)\]$/.exec(seg);
                    if (m && rawVal && typeof rawVal === "object") {
                      rawVal = (rawVal as Record<string, unknown[]>)[m[1]]?.[Number(m[2])];
                    } else if (rawVal && typeof rawVal === "object") {
                      rawVal = (rawVal as Record<string, unknown>)[seg];
                    } else {
                      rawVal = undefined;
                    }
                  }
                  const resolvedText = (el.runs ?? []).map((r) => r.text).join("\n");
                  const rawTemplate = typeof rawVal === "string" ? rawVal : resolvedText;
                  setInlineEdit({
                    slideId: selectedSlide.id,
                    slotPath: el.slotPath,
                    rawTemplate,
                    resolvedText,
                    draft: rawTemplate,
                    rect: { left: rect.left, top: rect.top, width: Math.max(160, rect.width), height: Math.max(40, rect.height) },
                    fontSizePx: Math.round((el.fontSizePt ?? 16) * 1.25),
                    fontFace: el.fontFace ?? "IBM Plex Sans",
                    color: el.color ?? "#111214",
                  });
                }}
                onRemaster={() => selectedSlide && void handleRemaster(selectedSlide)}
              />
            </div>

            {inlineEdit && (
              <div
                data-testid="inline-slot-editor"
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: "fixed",
                  left: Math.max(16, inlineEdit.rect.left),
                  top: Math.max(52, inlineEdit.rect.top),
                  width: Math.min(window.innerWidth - 32, inlineEdit.rect.width + 24),
                  zIndex: 90,
                  background: "var(--card-bg)",
                  border: "2px solid var(--accent-coral)",
                  borderRadius: 8,
                  boxShadow: "0 12px 32px rgba(17,18,20,0.22)",
                  padding: 8,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="forma-mono" style={{ fontSize: 10, color: "var(--accent-coral)", fontWeight: 600 }}>
                    Edit {inlineEdit.slotPath}
                  </span>
                  {inlineEdit.draft.includes("{{links.") && (
                    <button
                      type="button"
                      className="forma-btn"
                      onClick={() => setInlineEdit((prev) => (prev ? { ...prev, draft: prev.resolvedText } : null))}
                      style={{ padding: "1px 6px", fontSize: 10 }}
                    >
                      Unlink
                    </button>
                  )}
                </div>
                <textarea
                  autoFocus
                  rows={2}
                  value={inlineEdit.draft}
                  onChange={(e) => setInlineEdit((prev) => (prev ? { ...prev, draft: e.target.value } : null))}
                  style={{
                    width: "100%",
                    fontFamily: `"${inlineEdit.fontFace}", var(--font-sans)`,
                    fontSize: Math.min(22, Math.max(13, inlineEdit.fontSizePx * 0.72)),
                    color: "var(--ink-primary)",
                    background: "var(--chrome-bg)",
                    border: "1px solid var(--card-border)",
                    borderRadius: 6,
                    padding: 6,
                    resize: "vertical",
                  }}
                />
                {inlineEdit.draft.includes("{{links.") && (
                  <div className="forma-mono" style={{ fontSize: 10, color: "var(--ink-secondary)" }}>
                    Preview: {inlineEdit.resolvedText}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                  <button type="button" className="forma-btn" onClick={() => setInlineEdit(null)} style={{ padding: "3px 8px", fontSize: 11 }}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="inline-slot-save-btn"
                    className="forma-btn forma-btn-coral"
                    style={{ padding: "3px 10px", fontSize: 11 }}
                    onClick={async () => {
                      const cur = inlineEdit;
                      setInlineEdit(null);
                      const res = await studioFetch(`/api/slides/${encodeURIComponent(cur.slideId)}`, {
                        method: "PATCH",
                        body: JSON.stringify({
                          expectedRevision: state?.revision,
                          origin: "human",
                          ops: [{ kind: "patch-slot", slotPath: cur.slotPath, rawTemplate: cur.draft }],
                        }),
                      });
                      const data = (await res.json().catch(() => ({}))) as StudioState;
                      if (!res.ok) {
                        setStatusToast(readErrorMessage(data, `Save failed (${res.status})`));
                        return;
                      }
                      syncState(data, cur.slideId);
                      setStatusToast(`Saved ${cur.slotPath}`);
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>
            )}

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
              byokConfig={byokConfig}
              onChangeByok={setByokConfig}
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
                    const res = await studioFetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
                      method: "PUT",
                      body: JSON.stringify({
                        motion: {
                          transition: e.target.value,
                          steps: selectedSlide.motion?.steps ?? [],
                        },
                      }),
                    });
                    const data = (await res.json().catch(() => ({}))) as StudioState;
                    if (!res.ok) {
                      setStatusToast(readErrorMessage(data, `Transition update failed (${res.status})`));
                      return;
                    }
                    syncState(data, selectedSlide.id);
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
                    const res = await studioFetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
                      method: "PUT",
                      body: JSON.stringify({
                        morphFrom: e.target.value || null,
                        motion: {
                          transition: e.target.value ? "morph" : (selectedSlide.motion?.transition ?? "fade"),
                          steps: selectedSlide.motion?.steps ?? [],
                        },
                      }),
                    });
                    const data = (await res.json().catch(() => ({}))) as StudioState;
                    if (!res.ok) {
                      setStatusToast(readErrorMessage(data, `Morph update failed (${res.status})`));
                      return;
                    }
                    syncState(data, selectedSlide.id);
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
        )}
      </div>
    </div>
  );
}
