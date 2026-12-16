import { useEffect, useState } from "react";
import { studioFetch, type AiKeyConfig } from "../lib/aiKeys.js";
import type {
  GridCellSnapshot,
  SheetChartSnapshot,
  SheetComboInfo,
  SheetExecutionRecord,
  SheetGridView,
  SheetsStatePayload,
} from "../types.js";
import { BrandMark } from "./BrandMark.js";
import { ByokKeyVault } from "./ByokKeyVault.js";

interface SheetsStudioProps {
  state: SheetsStatePayload;
  byokConfig: AiKeyConfig;
  onChangeByok: (next: AiKeyConfig) => void;
  onUpdateState: (next: SheetsStatePayload) => void;
  onSyncTrigger?: () => void;
  onJumpToSlide?: (slideId: string) => void;
  onToast: (msg: string) => void;
}

function colIndexToLetter(col: number): string {
  let n = col;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function SheetChartCard({ chart }: { chart: SheetChartSnapshot }) {
  const allVals = chart.series.flatMap((s) => s.values);
  const maxVal = Math.max(1, ...allVals.map((v) => Math.abs(v)));
  const cats = chart.categories;
  const w = 340;
  const h = 190;
  const padL = 36;
  const padR = 14;
  const padT = 26;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const groupW = plotW / Math.max(1, cats.length);
  const barW = Math.max(6, (groupW * 0.68) / Math.max(1, chart.series.length));

  return (
    <div
      style={{
        background: "var(--card-bg)",
        border: "1px solid var(--card-border)",
        borderRadius: 10,
        padding: 12,
        boxShadow: "var(--card-shadow)",
        minWidth: 340,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink-primary)" }}>
          {chart.title ?? "Chart"}
        </span>
        <span className="forma-pill forma-mono" style={{ fontSize: 10 }}>
          {chart.type} @ {chart.anchor}
        </span>
      </div>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} style={{ display: "block" }}>
        {[0, 0.5, 1].map((t, i) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#E7E5DF" strokeDasharray={t === 0 ? undefined : "3 3"} />
              <text x={padL - 5} y={y + 3} fontSize="9" textAnchor="end" fill="#858894">
                {(maxVal * t).toFixed(1)}
              </text>
            </g>
          );
        })}

        {chart.type === "line" || chart.type === "area" ? (
          chart.series.map((s, si) => {
            const color = chart.colors[si % chart.colors.length] ?? "#16A34A";
            const pts = s.values.map((v, ci) => {
              const x = padL + groupW * ci + groupW / 2;
              const y = padT + plotH * (1 - Math.max(0, v) / maxVal);
              return `${x},${y}`;
            });
            return (
              <g key={s.name}>
                <polyline fill="none" stroke={color} strokeWidth="2.5" points={pts.join(" ")} />
                {s.values.map((v, ci) => {
                  const x = padL + groupW * ci + groupW / 2;
                  const y = padT + plotH * (1 - Math.max(0, v) / maxVal);
                  return <circle key={ci} cx={x} cy={y} r="3.5" fill={color} />;
                })}
              </g>
            );
          })
        ) : (
          cats.map((cat, ci) =>
            chart.series.map((s, si) => {
              const val = Math.max(0, s.values[ci] ?? 0);
              const bh = (val / maxVal) * plotH;
              const bx = padL + ci * groupW + (groupW - barW * chart.series.length) / 2 + si * barW;
              const by = padT + plotH - bh;
              const color = chart.colors[si % chart.colors.length] ?? "#16A34A";
              return <rect key={`${cat}-${si}`} x={bx} y={by} width={Math.max(4, barW - 2)} height={bh} rx="2" fill={color} />;
            }),
          )
        )}

        {cats.map((cat, ci) => (
          <text
            key={cat}
            x={padL + ci * groupW + groupW / 2}
            y={h - 12}
            fontSize="10"
            textAnchor="middle"
            fill="#52555E"
          >
            {cat.slice(0, 10)}
          </text>
        ))}
      </svg>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
        {chart.series.map((s, si) => (
          <div key={s.name} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--ink-secondary)" }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: chart.colors[si % chart.colors.length] }} />
            {s.name}
          </div>
        ))}
      </div>
    </div>
  );
}

const SHEET_STARTER_CHIPS = [
  "Build SaaS ARR model with Assumptions & chart",
  "Switch to Wall Street Model",
  "Update growth driver to 28%",
];

export function SheetsStudio({ state, byokConfig, onChangeByok, onUpdateState, onSyncTrigger, onJumpToSlide, onToast }: SheetsStudioProps) {
  const [activeSheetName, setActiveSheetName] = useState<string>(
    state.grids[0]?.name ?? "Summary",
  );
  const [selectedCell, setSelectedCell] = useState<string>("B2");
  const [formulaDraft, setFormulaDraft] = useState<string>("");
  const [showComboGallery, setShowComboGallery] = useState(false);
  const [previewCombo, setPreviewCombo] = useState<SheetsStatePayload | null>(null);

  // Editorial AI Director state for Sheets
  const [promptDraft, setPromptDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [executions, setExecutions] = useState<SheetExecutionRecord[]>([]);
  const [openScripts, setOpenScripts] = useState<Record<string, boolean>>({});
  const [contextRefs, setContextRefs] = useState<string[]>([]);

  const effectiveState = previewCombo ?? state;
  const activeGrid: SheetGridView | undefined =
    effectiveState.grids.find((g) => g.name === activeSheetName) ?? effectiveState.grids[0];
  const cellData: GridCellSnapshot | undefined = activeGrid?.cells[selectedCell];

  useEffect(() => {
    if (!activeGrid) return;
    if (!effectiveState.grids.some((g) => g.name === activeSheetName)) {
      setActiveSheetName(activeGrid.name);
    }
  }, [activeGrid, activeSheetName, effectiveState.grids]);

  useEffect(() => {
    if (!cellData) {
      setFormulaDraft("");
    } else {
      setFormulaDraft(cellData.raw === null || cellData.raw === undefined ? "" : String(cellData.raw));
    }
  }, [cellData, selectedCell, activeSheetName]);

  const [selectedCells, setSelectedCells] = useState<string[]>(["B2"]);

  const handleSelectCell = (a1: string, extendSelection = false) => {
    const cell = activeGrid?.cells[a1];
    const targetA1 =
      cell?.mergedSkip && cell.mergeAnchor
        ? `${colIndexToLetter(cell.mergeAnchor.col)}${cell.mergeAnchor.row}`
        : a1;
    setSelectedCell(targetA1);
    setSelectedCells((prev) => (extendSelection ? (prev.includes(targetA1) ? prev : [...prev, targetA1]) : [targetA1]));
    if (activeGrid) {
      const chip = `@${activeGrid.name}!${targetA1}`;
      setContextRefs((prev) => (prev.includes(chip) ? prev : [...prev.slice(-2), chip]));
    }
  };

  const handleSheetMutate = async (op: Record<string, unknown>, force = false) => {
    const res = await studioFetch("/api/sheets/mutate", {
      method: "POST",
      body: JSON.stringify({ op, force }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      onToast(
        typeof data.error === "string"
          ? data.error
          : (data.error?.message ?? `Mutation blocked (${res.status})`),
      );
      return;
    }
    if (data.sheetsState) onUpdateState(data.sheetsState as SheetsStatePayload);
    if (onSyncTrigger) onSyncTrigger();
    onToast(`Applied ${String(op.kind)}`);
  };

  const handleImportXlsxFile = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    const res = await studioFetch("/api/sheets/import", {
      method: "POST",
      body: JSON.stringify({ fileName: file.name, base64: btoa(bin) }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      warnings?: string[];
      sheetsState?: SheetsStatePayload;
      error?: string | { message?: string };
    };
    if (!res.ok || !data.ok || !data.sheetsState) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? `Import failed (${res.status})`);
      return;
    }
    onUpdateState(data.sheetsState);
    onToast(data.warnings?.length ? `Imported ${file.name} (${data.warnings.length} notes)` : `Imported ${file.name}`);
  };

  const handleCommitCell = async () => {
    if (!activeGrid) return;
    const raw = formulaDraft.trim();
    const numeric = raw !== "" && !raw.startsWith("=") && Number.isFinite(Number(raw)) ? Number(raw) : raw;
    const res = await studioFetch("/api/sheets/cell", {
      method: "POST",
      body: JSON.stringify({ sheet: activeGrid.name, cell: selectedCell, value: numeric }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? "Cell locked by human");
      return;
    }
    onUpdateState(data as SheetsStatePayload);
    if (onSyncTrigger) onSyncTrigger();
    onToast(`Updated ${activeGrid.name}!${selectedCell}`);
  };

  const handleToggleCellOrTabLock = async () => {
    if (!activeGrid) return;
    const isLocked = cellData?.locked || activeGrid.lockedByHuman;
    const res = await studioFetch("/api/sheets/lock", {
      method: "POST",
      body: JSON.stringify({
        sheet: activeGrid.name,
        range: selectedCell,
        locked: !isLocked,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? `Lock toggle failed (${res.status})`);
      return;
    }
    onUpdateState(data as SheetsStatePayload);
    onToast(!isLocked ? `Locked ${activeGrid.name}!${selectedCell}` : `Unlocked ${activeGrid.name}!${selectedCell}`);
  };

  const handlePreviewCombo = async (comboId: string | null) => {
    if (!comboId) {
      setPreviewCombo(null);
      return;
    }
    const res = await studioFetch("/api/sheets/combo", {
      method: "POST",
      body: JSON.stringify({ comboId, preview: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? `Combo preview failed (${res.status})`);
      return;
    }
    setPreviewCombo(data as SheetsStatePayload);
  };

  const handleApplyCombo = async (comboId: string) => {
    setPreviewCombo(null);
    setShowComboGallery(false);
    const res = await studioFetch("/api/sheets/combo", {
      method: "POST",
      body: JSON.stringify({ comboId, preview: false }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? `Combo apply failed (${res.status})`);
      return;
    }
    onUpdateState(data as SheetsStatePayload);
    onToast(`Applied ${comboId} Sheet Combo`);
  };

  const handleExportXlsx = async () => {
    const res = await studioFetch("/api/sheets/export", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      verifiedBy?: string;
      error?: string | { message?: string };
    };
    if (!res.ok || !data.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(`Export failed: ${msg ?? `HTTP ${res.status}`}`);
      return;
    }
    onToast(`Exported .xlsx (${data.verifiedBy ?? "verified"})`);
    const a = document.createElement("a");
    a.href = "/api/sheets/export/download";
    a.download = "model.xlsx";
    a.click();
  };

  const handleRunDirector = async (customPrompt?: string) => {
    const text = (customPrompt ?? promptDraft).trim();
    if (!text || running) return;
    setRunning(true);
    try {
      const res = await studioFetch("/api/sheets/director", {
        method: "POST",
        includeApiKey: true,
        byok: byokConfig,
        body: JSON.stringify({
          prompt: text,
          comboId: state.combo.id,
          selectedSheet: activeGrid?.name,
          provider: byokConfig.provider,
          model: byokConfig.model,
          baseUrl: byokConfig.baseUrl,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        execution?: SheetExecutionRecord;
        sheetsState?: SheetsStatePayload;
        error?: string | { message?: string };
      };
      if (!res.ok) {
        const msg = typeof data.error === "string" ? data.error : data.error?.message;
        onToast(msg ?? `Director request failed (${res.status})`);
        return;
      }
      if (data.execution) {
        setExecutions((prev) => [...prev, data.execution!]);
      }
      if (data.sheetsState) {
        onUpdateState(data.sheetsState);
      }
      if (text.toLowerCase().includes("sync") && onSyncTrigger) {
        onSyncTrigger();
      }
      if (!customPrompt) setPromptDraft("");
    } finally {
      setRunning(false);
    }
  };

  const handleRevert = async () => {
    const res = await studioFetch("/api/sheets/revert", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as SheetsStatePayload & {
      ok?: boolean;
      error?: string | { message?: string };
    };
    if (!res.ok) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message;
      onToast(msg ?? `Revert failed (${res.status})`);
      return;
    }
    if (data.ok) {
      onUpdateState(data);
      onToast("Reverted last Sheets edit");
    }
  };

  const rowCount = Math.max(activeGrid?.maxRow ?? 10, 10);
  const colCount = Math.max(activeGrid?.maxCol ?? 5, 5);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* 44px Sheets Top Header */}
      <header className="forma-header" style={{ position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <BrandMark app="sheets" size={24} />
          <span style={{ fontWeight: 600, fontSize: 13.5, color: "var(--ink-primary)", whiteSpace: "nowrap" }}>
            {effectiveState.workbook.title}
          </span>
          <span className="forma-pill forma-mono" style={{ color: "var(--accent-sheets)", borderColor: "var(--accent-sheets-soft)", background: "var(--accent-sheets-soft)" }}>
            Sheets
          </span>
        </div>

        {/* 2x3 Sheet Combo Gallery Pill + Formula Health Badge */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            data-testid="sheet-combo-pill"
            className="forma-btn"
            onClick={() => setShowComboGallery((v) => !v)}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                background: effectiveState.combo.palette.accent,
              }}
            />
            <span>{effectiveState.combo.label}</span>
            <span style={{ fontSize: 10, color: "var(--ink-muted)" }}>▾</span>
          </button>

          <span
            data-testid="formula-health-badge"
            className="forma-pill forma-mono"
            style={{
              color: effectiveState.audit.ok ? "var(--accent-sheets)" : "var(--accent-coral)",
              background: effectiveState.audit.ok ? "var(--accent-sheets-soft)" : "var(--accent-coral-soft)",
              borderColor: "transparent",
            }}
          >
            {effectiveState.audit.ok
              ? `✓ ${effectiveState.audit.formulaCount} formulas · 0 errors`
              : `${effectiveState.audit.errors.length} formula error(s)`}
          </span>

          <label className="forma-btn" style={{ cursor: "pointer" }} title="Import .xlsx">
            Import .xlsx
            <input
              type="file"
              accept=".xlsx"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportXlsxFile(f);
                e.currentTarget.value = "";
              }}
            />
          </label>

          <button
            data-testid="export-xlsx-btn"
            className="forma-btn forma-btn-emerald"
            onClick={handleExportXlsx}
          >
            Export .xlsx
          </button>
        </div>

        {showComboGallery && (
          <div
            data-testid="sheet-combo-gallery"
            style={{
              position: "absolute",
              top: 48,
              right: 12,
              width: 520,
              background: "var(--card-bg)",
              border: "1px solid var(--card-border)",
              borderRadius: 10,
              boxShadow: "var(--card-shadow)",
              padding: 12,
              zIndex: 60,
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
            }}
            onMouseLeave={() => void handlePreviewCombo(null)}
          >
            {state.combos.map((c: SheetComboInfo) => {
              const active = c.id === state.combo.id;
              return (
                <button
                  key={c.id}
                  onMouseEnter={() => void handlePreviewCombo(c.id)}
                  onClick={() => void handleApplyCombo(c.id)}
                  style={{
                    textAlign: "left",
                    padding: 10,
                    borderRadius: 8,
                    border: active ? "2px solid var(--accent-sheets)" : "1px solid var(--card-border)",
                    background: "var(--chrome-bg)",
                    color: "var(--ink-primary)",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{c.label}</span>
                    <div style={{ display: "flex", gap: 3 }}>
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: c.palette.headerWash, border: "1px solid var(--card-border)" }} />
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: c.palette.accent }} />
                      <span style={{ width: 8, height: 8, borderRadius: 999, background: c.palette.inputInk }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 10.5, color: "var(--ink-secondary)" }}>{c.bestFor}</div>
                  <div className="forma-mono" style={{ fontSize: 9.5, color: "var(--ink-muted)", marginTop: 4 }}>
                    Pairs: {c.pairedSlidesCombo}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Main Workspace: Grid Stage + 340px Editorial AI Director */}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "1fr 340px" }}>
        {/* Left/Center Spreadsheet Stage */}
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, background: "var(--stage-bg)" }}>
          {/* Formula Bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "6px 12px",
              borderBottom: "1px solid var(--card-border)",
              background: "var(--card-bg)",
            }}
          >
            <span className="forma-pill forma-mono" style={{ minWidth: 112, justifyContent: "center" }}>
              {activeGrid?.name}!{selectedCell}
            </span>
            <span className="forma-mono" style={{ color: "var(--accent-sheets)", fontWeight: 700 }}>
              fx
            </span>
            <input
              aria-label="Formula Bar"
              className="forma-mono"
              value={formulaDraft}
              disabled={Boolean(cellData?.locked || activeGrid?.lockedByHuman || activeGrid?.mode === "passthrough")}
              onChange={(e) => setFormulaDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCommitCell();
              }}
              placeholder="Enter value or =FORMULA(...)"
              style={{
                flex: 1,
                padding: "5px 8px",
                borderRadius: 6,
                border: "1px solid var(--card-border)",
                background: "var(--chrome-bg)",
                color: "var(--ink-primary)",
              }}
            />
            {cellData?.isFormula && (
              <span className="forma-pill forma-mono" style={{ color: "var(--ink-secondary)" }}>
                = {cellData.formatted}
              </span>
            )}
            <button
              className="forma-btn"
              onClick={handleToggleCellOrTabLock}
              style={{
                borderColor: cellData?.locked ? "var(--lock-gold)" : "var(--card-border)",
                color: cellData?.locked ? "var(--lock-gold)" : "var(--ink-secondary)",
              }}
            >
              {cellData?.locked ? "🔒 Locked" : "Lock Cell"}
            </button>
            <button
              className="forma-btn forma-btn-emerald"
              disabled={Boolean(cellData?.locked || activeGrid?.lockedByHuman || activeGrid?.mode === "passthrough")}
              onClick={handleCommitCell}
            >
              Apply
            </button>
          </div>

          {/* Grid + Live Chart Cards */}
          <div style={{ flex: 1, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div
                style={{
                  background: "#FFFFFF",
                  border: "1px solid var(--card-border)",
                  borderRadius: 10,
                  boxShadow: "var(--card-shadow)",
                  overflow: "auto",
                  maxWidth: "100%",
                }}
              >
                <table
                  style={{
                    borderCollapse: "collapse",
                    fontSize: 12,
                    color: "#111214",
                    fontFamily: "var(--font-sans)",
                  }}
                >
                  <thead>
                    <tr>
                      <th
                        style={{
                          width: 34,
                          background: "#FAF9F6",
                          borderBottom: "1px solid #E7E5DF",
                          borderRight: "1px solid #E7E5DF",
                          padding: "4px 6px",
                          fontSize: 10,
                          color: "#858894",
                        }}
                      />
                      {Array.from({ length: colCount }, (_, ci) => {
                        const letter = colIndexToLetter(ci + 1);
                        return (
                          <th
                            key={letter}
                            className="forma-mono"
                            style={{
                              minWidth: 96,
                              background: "#FAF9F6",
                              borderBottom: "1px solid #E7E5DF",
                              borderRight: "1px solid #E7E5DF",
                              padding: "4px 8px",
                              fontSize: 10.5,
                              color: "#52555E",
                              fontWeight: 600,
                            }}
                          >
                            {letter}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: rowCount }, (_, ri) => {
                      const rowNum = ri + 1;
                      return (
                        <tr key={rowNum}>
                          <td
                            className="forma-mono"
                            style={{
                              background: "#FAF9F6",
                              borderBottom: "1px solid #E7E5DF",
                              borderRight: "1px solid #E7E5DF",
                              padding: "4px 6px",
                              fontSize: 10,
                              color: "#858894",
                              textAlign: "center",
                            }}
                          >
                            {rowNum}
                          </td>
                          {Array.from({ length: colCount }, (_, ci) => {
                            const a1 = `${colIndexToLetter(ci + 1)}${rowNum}`;
                            const cell = activeGrid?.cells[a1];
                            if (cell?.mergedSkip) return null;
                            const isSelected = selectedCell === a1 || selectedCells.includes(a1);
                            const textColor = cell?.isCrossSheet
                              ? effectiveState.combo.palette.linkInk
                              : cell?.isFormula
                                ? effectiveState.combo.palette.formulaInk
                                : cell?.isInput
                                  ? effectiveState.combo.palette.inputInk
                                  : cell?.fontColor ?? "#111214";
                            const baseBg = cell?.fillColor ?? "#FFFFFF";
                            const bg =
                              typeof cell?.dataBarPct === "number" && cell.dataBarPct > 0
                                ? `linear-gradient(90deg, ${cell.dataBarColor ?? "#16A34A"}26 ${cell.dataBarPct}%, ${baseBg} ${cell.dataBarPct}%)`
                                : baseBg;
                            return (
                              <td
                                key={a1}
                                colSpan={cell?.colSpan}
                                rowSpan={cell?.rowSpan}
                                onClick={(e) => handleSelectCell(a1, e.shiftKey)}
                                style={{
                                  padding: "5px 8px",
                                  minWidth: 96,
                                  background: bg,
                                  color: textColor,
                                  fontFamily: cell?.monospace ? "var(--font-mono)" : undefined,
                                  fontWeight: cell?.bold ? 700 : 400,
                                  textAlign: typeof cell?.evaluated === "number" ? "right" : "left",
                                  fontVariantNumeric: "tabular-nums",
                                  borderRight: activeGrid?.hideGridlines ? "none" : "1px solid #EFECE4",
                                  borderTop:
                                    cell?.borderTop === "medium"
                                      ? "2px solid #111214"
                                      : cell?.borderTop === "thin"
                                        ? "1px solid #111214"
                                        : undefined,
                                  borderBottom:
                                    cell?.borderBottom === "double"
                                      ? "3px double #111214"
                                      : cell?.borderBottom === "medium"
                                        ? "2px solid #111214"
                                        : cell?.borderBottom === "thin"
                                          ? "1px solid #111214"
                                          : activeGrid?.hideGridlines
                                            ? "none"
                                            : "1px solid #EFECE4",
                                  outline: isSelected
                                    ? "2px solid var(--accent-sheets)"
                                    : cell?.locked
                                      ? "1px solid var(--lock-gold)"
                                      : undefined,
                                  outlineOffset: -1,
                                  cursor: "pointer",
                                  position: "relative",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {cell?.locked && (
                                  <span style={{ fontSize: 9, color: "#C9A961", marginRight: 4 }} title="Locked by human">
                                    🔒
                                  </span>
                                )}
                                {cell?.publishedLinkKeys && cell.publishedLinkKeys.length > 0 && (
                                  <span
                                    style={{ fontSize: 9, color: "#E84D37", marginRight: 4, cursor: "pointer" }}
                                    title={`Linked to Slides: ${cell.publishedLinkKeys.join(", ")}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (onJumpToSlide) onJumpToSlide("s02");
                                    }}
                                  >
                                    🔗
                                  </span>
                                )}
                                {cell?.formatted ?? ""}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Live Chart Cards beside tables */}
              {activeGrid && activeGrid.charts.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {activeGrid.charts.map((ch, idx) => (
                    <SheetChartCard key={idx} chart={ch} />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Worksheet Tab Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 12px",
              borderTop: "1px solid var(--card-border)",
              background: "var(--chrome-bg)",
            }}
          >
            {effectiveState.grids.map((g) => {
              const active = g.name === activeGrid?.name;
              return (
                <button
                  key={g.name}
                  onClick={() => setActiveSheetName(g.name)}
                  className="forma-btn"
                  style={{
                    borderColor: active ? "var(--accent-sheets)" : g.lockedByHuman ? "var(--lock-gold)" : "var(--card-border)",
                    background: active ? "var(--card-bg)" : "transparent",
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {g.lockedByHuman && <span style={{ color: "var(--lock-gold)" }}>🔒</span>}
                  <span>{g.name}</span>
                  {g.mode === "passthrough" && (
                    <span className="forma-mono" style={{ fontSize: 9, color: "var(--lock-gold)" }}>
                      PASSTHROUGH
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="sheets-add-tab-btn"
              className="forma-btn"
              onClick={() => void handleSheetMutate({ kind: "add-tab", name: `Sheet${effectiveState.grids.length + 1}` })}
              style={{ padding: "3px 8px", fontSize: 11 }}
            >
              + Tab
            </button>
            {activeGrid && (
              <>
                <button
                  type="button"
                  className="forma-btn"
                  onClick={() => void handleSheetMutate({ kind: "insert-rows", tabId: activeGrid.name, atRow: activeGrid.maxRow, count: 1 })}
                  style={{ padding: "3px 8px", fontSize: 11 }}
                >
                  + Row
                </button>
                <button
                  type="button"
                  className="forma-btn"
                  onClick={() => void handleSheetMutate({ kind: "insert-cols", tabId: activeGrid.name, atCol: activeGrid.maxCol, count: 1 })}
                  style={{ padding: "3px 8px", fontSize: 11 }}
                >
                  + Col
                </button>
              </>
            )}
            {(() => {
              const nums = selectedCells
                .map((id) => activeGrid?.cells[id]?.evaluated)
                .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
              if (nums.length < 2) return null;
              const sum = nums.reduce((a, b) => a + b, 0);
              const avg = sum / nums.length;
              return (
                <span
                  data-testid="sheets-quick-agg"
                  className="forma-pill forma-mono"
                  style={{ marginLeft: "auto", fontSize: 10.5 }}
                >
                  SUM {sum.toFixed(2)} · AVG {avg.toFixed(2)} · COUNT {nums.length}
                </span>
              );
            })()}
          </div>
        </div>

        {/* Right Panel: 340px Editorial AI Director for Sheets */}
        <aside className="forma-inspector">
          <div
            style={{
              padding: "10px 12px",
              borderBottom: "1px solid var(--card-border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 6,
            }}
          >
            <span style={{ fontWeight: 600, fontSize: 12 }}>AI Director · Sheets</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <ByokKeyVault config={byokConfig} onChange={onChangeByok} />
              {state.canRevert && (
                <button className="forma-btn" style={{ padding: "3px 8px", fontSize: 11 }} onClick={handleRevert}>
                  ↺ Revert
                </button>
              )}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            {executions.length === 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                  1-turn model synthesis, driver updates, and formula audits. Zero chat bubbles.
                </div>
                {SHEET_STARTER_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    className="forma-btn"
                    style={{ justifyContent: "space-between", padding: "8px 10px" }}
                    onClick={() => void handleRunDirector(chip)}
                  >
                    <span>{chip}</span>
                    <span style={{ color: "var(--accent-sheets)" }}>→</span>
                  </button>
                ))}
              </div>
            ) : (
              executions.map((ex) => (
                <div
                  key={ex.id}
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
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span
                      className="forma-pill forma-mono"
                      style={{
                        color: ex.status === "error" ? "var(--accent-coral)" : "var(--accent-sheets)",
                        background: ex.status === "error" ? "var(--accent-coral-soft)" : "var(--accent-sheets-soft)",
                        borderColor: "transparent",
                      }}
                    >
                      {ex.status === "error"
                        ? "✕ Blocked"
                        : `✓ ${ex.changedTabs.length} tabs · ${ex.formulaCount} formulas · ${ex.errors.length} errors · ${ex.durationMs} ms`}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{ex.summary}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {ex.changedTabs.map((tab) => (
                      <button
                        key={tab}
                        className="forma-pill forma-mono"
                        style={{ cursor: "pointer" }}
                        onClick={() => setActiveSheetName(tab)}
                      >
                        {tab}
                      </button>
                    ))}
                    {ex.badges.map((b) => (
                      <span key={b} className="forma-pill" style={{ fontSize: 10 }}>
                        {b}
                      </span>
                    ))}
                  </div>
                  <button
                    className="forma-btn"
                    style={{ fontSize: 10.5, padding: "3px 8px", alignSelf: "flex-start" }}
                    onClick={() => setOpenScripts((p) => ({ ...p, [ex.id]: !p[ex.id] }))}
                  >
                    {openScripts[ex.id] ? "Hide Script" : "Inspect Script"}
                  </button>
                  {openScripts[ex.id] && (
                    <pre
                      className="forma-mono"
                      style={{
                        margin: 0,
                        padding: 8,
                        borderRadius: 6,
                        background: "var(--control-fill)",
                        overflowX: "auto",
                        fontSize: 10.5,
                      }}
                    >
                      {ex.script}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Composer */}
          <div style={{ padding: 12, borderTop: "1px solid var(--card-border)" }}>
            {contextRefs.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
                {contextRefs.map((ref) => (
                  <span key={ref} className="forma-pill forma-mono" style={{ fontSize: 10 }}>
                    {ref}
                    <button
                      style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, marginLeft: 3 }}
                      onClick={() => setContextRefs((p) => p.filter((x) => x !== ref))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="composer-box sheets">
              <textarea
                aria-label="Sheets AI Director Prompt"
                rows={2}
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleRunDirector();
                  }
                }}
                placeholder="Describe model, driver tweak, or combo…"
                style={{
                  width: "100%",
                  border: "none",
                  outline: "none",
                  resize: "none",
                  background: "transparent",
                  color: "var(--ink-primary)",
                  fontFamily: "var(--font-sans)",
                  fontSize: 12.5,
                }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                <span className="forma-mono" style={{ fontSize: 10, color: "var(--ink-muted)" }}>
                  {activeGrid?.name}!{selectedCell}
                </span>
                <button
                  className="forma-btn forma-btn-emerald"
                  disabled={running || !promptDraft.trim()}
                  onClick={() => void handleRunDirector()}
                >
                  {running ? "Running…" : "Run"}
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
