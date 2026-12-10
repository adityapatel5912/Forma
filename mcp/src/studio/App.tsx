import { useEffect, useState } from "react";
import type { CompiledElement, CompiledSlide } from "../core/slides/archetypes.js";
import type { DeckDocument, Slide } from "../core/slides/schema.js";

interface StudioState {
  deck: DeckDocument;
  lint: {
    ok: boolean;
    errors: Array<{ slideId: string; slot: string; reason: string; maxChars?: number }>;
    warnings: Array<{ slideId: string; slot: string; message: string }>;
  };
  compiledSlides: Record<string, CompiledSlide>;
}

const SCALE = 72; // 13.333 in * 72 = 960 px, 7.5 in * 72 = 540 px

function renderElementSvg(el: CompiledElement) {
  const x = el.x * SCALE;
  const y = el.y * SCALE;
  const w = el.w * SCALE;
  const h = el.h * SCALE;

  if (el.kind === "rect") {
    return (
      <rect
        key={el.name}
        x={x}
        y={y}
        width={w}
        height={h}
        rx={(el.radiusIn ?? 0) * SCALE}
        fill={el.fill}
        stroke={el.stroke ?? "none"}
        strokeWidth={el.strokeWidthPt ?? 0}
      />
    );
  }

  if (el.kind === "text") {
    const pxFont = Math.round(el.fontSizePt * 1.25);
    return (
      <foreignObject key={el.name} x={x} y={y} width={w} height={h}>
        <div
          style={{
            width: "100%",
            height: "100%",
            padding: "6px 8px",
            color: el.color,
            fontFamily: `${el.fontFace}, sans-serif`,
            fontSize: `${pxFont}px`,
            fontWeight: el.bold ? 700 : 400,
            fontStyle: el.italic ? "italic" : "normal",
            textAlign: el.align ?? "left",
            display: "flex",
            flexDirection: "column",
            justifyContent:
              el.valign === "middle"
                ? "center"
                : el.valign === "bottom"
                  ? "flex-end"
                  : "flex-start",
            lineHeight: el.lineSpacingMultiple ?? 1.18,
            overflow: "hidden",
          }}
        >
          {el.runs.map((r, i) => (
            <div
              key={i}
              style={{
                color: r.color ?? el.color,
                fontWeight: r.bold ? 700 : undefined,
                whiteSpace: "pre-wrap",
              }}
            >
              {r.bullet ? `• ${r.text}` : r.text}
            </div>
          ))}
        </div>
      </foreignObject>
    );
  }

  if (el.kind === "table") {
    return (
      <foreignObject key={el.name} x={x} y={y} width={w} height={h}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            fontSize: `${Math.round(el.fontSizePt * 1.15)}px`,
            color: el.textColor,
          }}
        >
          <thead>
            <tr>
              {el.headers.map((hdr, idx) => (
                <th
                  key={idx}
                  style={{
                    background: el.headerBg,
                    color: el.headerColor,
                    padding: "8px 10px",
                    textAlign: "left",
                    border: `1px solid ${el.borderColor}`,
                  }}
                >
                  {hdr}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {el.rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    style={{
                      background: rIdx % 2 === 0 ? el.rowBg : el.altRowBg,
                      padding: "8px 10px",
                      border: `1px solid ${el.borderColor}`,
                      fontWeight: cIdx === 0 ? 700 : 400,
                    }}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </foreignObject>
    );
  }

  if (el.kind === "chart") {
    const maxVal = Math.max(1, ...el.series.flatMap((s) => s.values));
    return (
      <g key={el.name}>
        <rect x={x} y={y} width={w} height={h} rx={8} fill={el.bgColor} />
        <text x={x + 18} y={y + 28} fill={el.textColor} fontSize={16} fontWeight={700}>
          {el.title ?? "Chart"}
        </text>
        {el.labels.map((lbl, idx) => {
          const val = el.series[0]?.values[idx] ?? 0;
          const barW = (w - 60) / el.labels.length - 12;
          const barH = ((h - 90) * val) / maxVal;
          const bx = x + 36 + idx * (barW + 12);
          const by = y + h - 36 - barH;
          return (
            <g key={lbl}>
              <rect
                x={bx}
                y={by}
                width={barW}
                height={barH}
                fill={el.colors[0] ?? "#00E5FF"}
                rx={4}
              />
              <text
                x={bx + barW / 2}
                y={y + h - 14}
                fill={el.textColor}
                fontSize={12}
                textAnchor="middle"
              >
                {lbl}
              </text>
            </g>
          );
        })}
      </g>
    );
  }

  return null;
}

export function App() {
  const [state, setState] = useState<StudioState | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [slotsDraft, setSlotsDraft] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");

  const fetchState = async () => {
    const res = await fetch("/api/deck");
    const data = (await res.json()) as StudioState;
    setState(data);
    if (!selectedId && data.deck.slides.length > 0) {
      const first = data.deck.slides[0];
      setSelectedId(first.id);
      if (first.mode === "native") {
        setSlotsDraft(JSON.stringify(first.slots, null, 2));
      }
    }
  };

  useEffect(() => {
    void fetchState();
  }, []);

  if (!state) {
    return <div style={{ padding: 24 }}>Loading Forma Inspector Studio...</div>;
  }

  const selectedSlide: Slide | undefined = state.deck.slides.find(
    (s) => s.id === selectedId,
  );
  const compiled = selectedSlide ? state.compiledSlides[selectedSlide.id] : undefined;
  const slideErrors = state.lint.errors.filter((e) => e.slideId === selectedId);
  const slideWarnings = state.lint.warnings.filter((w) => w.slideId === selectedId);

  const selectSlide = (s: Slide) => {
    setSelectedId(s.id);
    setStatusMsg("");
    if (s.mode === "native") {
      setSlotsDraft(JSON.stringify(s.slots, null, 2));
    } else {
      setSlotsDraft("");
    }
  };

  const toggleLock = async (s: Slide) => {
    const res = await fetch(`/api/slide/${encodeURIComponent(s.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lockedByHuman: !s.lockedByHuman }),
    });
    const data = (await res.json()) as StudioState;
    setState(data);
    setStatusMsg(`Slide ${s.id} ${!s.lockedByHuman ? "locked" : "unlocked"}.`);
  };

  const saveSlots = async () => {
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
        setStatusMsg(`Error: ${data.error}`);
        return;
      }
      setState(data as StudioState);
      setStatusMsg("Saved slots and re-ran linter.");
    } catch (err) {
      setStatusMsg(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const remasterSlide = async () => {
    if (!selectedSlide || selectedSlide.mode !== "passthrough") return;
    const defaultSlots = {
      heading: `Remastered ${selectedSlide.id}`,
      left: { title: "Key Context", bullets: ["Preserved legacy intent", "Upgraded to Forma theme"] },
      right: { title: "Next Actions", bullets: ["Review metrics", "Confirm sign-off"] },
    };
    const res = await fetch(`/api/slide/${encodeURIComponent(selectedSlide.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ remasterArchetype: "two-column", slots: defaultSlots }),
    });
    const data = (await res.json()) as StudioState;
    setState(data);
    setSlotsDraft(JSON.stringify(defaultSlots, null, 2));
    setStatusMsg(`Remastered ${selectedSlide.id} to native two-column.`);
  };

  const exportDeck = async () => {
    const res = await fetch("/api/export", { method: "POST" });
    const data = (await res.json()) as { ok?: boolean; outPath?: string; error?: string };
    setStatusMsg(data.ok ? `Exported ${data.outPath}` : `Export failed: ${data.error}`);
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "260px 1fr 340px", height: "100vh" }}>
      {/* Left Sidebar: Slide List */}
      <aside style={{ borderRight: "1px solid #27272a", padding: 16, overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <strong>Forma Studio</strong>
          <button
            onClick={exportDeck}
            style={{
              background: "#00E5FF",
              color: "#09090b",
              border: "none",
              borderRadius: 6,
              padding: "6px 10px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Export .pptx
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {state.deck.slides.map((s) => (
            <div
              key={s.id}
              onClick={() => selectSlide(s)}
              style={{
                padding: 10,
                borderRadius: 8,
                border: s.id === selectedId ? "1px solid #00E5FF" : "1px solid #27272a",
                background: s.id === selectedId ? "#18181b" : "#09090b",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 700 }}>{s.id}</span>
                <span style={{ fontSize: 11, color: "#a1a1aa" }}>
                  {s.mode === "native" ? s.archetype : "passthrough"}
                </span>
              </div>
              <div style={{ marginTop: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={s.lockedByHuman}
                    onChange={(e) => {
                      e.stopPropagation();
                      void toggleLock(s);
                    }}
                  />
                  Locked
                </label>
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Center: Deterministic 16:9 SVG Preview */}
      <main style={{ padding: 24, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#050507" }}>
        {compiled ? (
          <svg
            viewBox="0 0 960 540"
            style={{
              width: "100%",
              maxWidth: 920,
              aspectRatio: "16 / 9",
              borderRadius: 10,
              border: "1px solid #27272a",
              background: compiled.background,
            }}
          >
            {compiled.elements.map(renderElementSvg)}
          </svg>
        ) : selectedSlide?.mode === "passthrough" ? (
          <div style={{ textAlign: "center", padding: 32, border: "1px dashed #3f3f46", borderRadius: 12 }}>
            <h3>Passthrough Slide ({selectedSlide.id})</h3>
            <p style={{ color: "#a1a1aa" }}>Preserved 100% intact from {selectedSlide.sourceSlidePath}</p>
            <button
              onClick={remasterSlide}
              style={{
                background: "#C9A961",
                color: "#09090b",
                border: "none",
                borderRadius: 6,
                padding: "8px 14px",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Remaster Slide
            </button>
          </div>
        ) : (
          <div style={{ color: "#71717a" }}>Select a slide to preview</div>
        )}
        {statusMsg && (
          <div style={{ marginTop: 12, fontSize: 13, color: "#00E5FF" }}>{statusMsg}</div>
        )}
      </main>

      {/* Right Panel: Linter Inspector + Structured Slot Editor */}
      <aside style={{ borderLeft: "1px solid #27272a", padding: 16, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <h3 style={{ margin: "0 0 8px" }}>Linter Inspector</h3>
          <div style={{ fontSize: 13, color: state.lint.ok ? "#4ade80" : "#f87171" }}>
            {state.lint.ok ? "All slides pass deterministic layout & WCAG checks" : `${state.lint.errors.length} error(s)`}
          </div>
          {slideErrors.map((err, i) => (
            <div key={i} style={{ marginTop: 8, padding: 8, background: "#3f1d1d", borderRadius: 6, fontSize: 12 }}>
              <strong>{err.slot}:</strong> {err.reason}
            </div>
          ))}
          {slideWarnings.map((w, i) => (
            <div key={i} style={{ marginTop: 8, padding: 8, background: "#3f321d", borderRadius: 6, fontSize: 12 }}>
              <strong>{w.slot}:</strong> {w.message}
            </div>
          ))}
        </div>

        {selectedSlide?.mode === "native" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
            <h3 style={{ margin: 0 }}>Slot Editor ({selectedSlide.archetype})</h3>
            <textarea
              aria-label="Slot JSON Editor"
              value={slotsDraft}
              onChange={(e) => setSlotsDraft(e.target.value)}
              style={{
                flex: 1,
                minHeight: 280,
                background: "#18181b",
                color: "#f4f4f5",
                border: "1px solid #27272a",
                borderRadius: 6,
                padding: 10,
                fontFamily: "monospace",
                fontSize: 12,
              }}
            />
            <button
              onClick={saveSlots}
              disabled={selectedSlide.lockedByHuman}
              style={{
                background: selectedSlide.lockedByHuman ? "#27272a" : "#00E5FF",
                color: selectedSlide.lockedByHuman ? "#71717a" : "#09090b",
                border: "none",
                borderRadius: 6,
                padding: "8px 12px",
                fontWeight: 700,
                cursor: selectedSlide.lockedByHuman ? "not-allowed" : "pointer",
              }}
            >
              {selectedSlide.lockedByHuman ? "Locked by Human" : "Apply Slot Changes"}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
