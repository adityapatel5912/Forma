import { useEffect } from "react";
import type { SlideModel } from "../types.js";

interface MotionScrubberProps {
  slide?: SlideModel;
  progress: number; // 0..1
  playing: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onTogglePlay: () => void;
  onSeek: (val: number) => void;
}

export function MotionScrubber({
  slide,
  progress,
  playing,
  collapsed,
  onToggleCollapse,
  onTogglePlay,
  onSeek,
}: MotionScrubberProps) {
  const totalSec = 1.4;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      onSeek(Math.min(1, progress + dt / totalSec));
      if (progress + dt / totalSec < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, progress, onSeek]);

  if (collapsed) {
    return (
      <div
        style={{
          height: 28,
          borderTop: "1px solid var(--card-border)",
          background: "var(--chrome-bg)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 14px",
        }}
      >
        <span className="forma-mono" style={{ color: "var(--ink-muted)" }}>
          Motion Scrubber · {slide?.motion?.transition ?? "none"}
        </span>
        <button className="forma-btn" style={{ padding: "2px 8px", fontSize: 11 }} onClick={onToggleCollapse}>
          Expand
        </button>
      </div>
    );
  }

  const steps = slide?.motion?.steps ?? [];
  const currentSec = (progress * totalSec).toFixed(1);

  return (
    <div
      style={{
        height: 48,
        minHeight: 48,
        borderTop: "1px solid var(--card-border)",
        background: "var(--chrome-bg)",
        display: "flex",
        alignItems: "center",
        padding: "0 14px",
        gap: 12,
      }}
    >
      <button
        className="forma-btn"
        onClick={onTogglePlay}
        aria-label={playing ? "Pause Motion" : "Play Motion"}
        style={{ padding: "4px 10px" }}
      >
        {playing ? "❚❚" : "▶"}
      </button>

      <span className="forma-mono" style={{ color: "var(--ink-secondary)", minWidth: 34 }}>
        {currentSec}s
      </span>

      <div style={{ flex: 1, position: "relative", display: "flex", alignItems: "center" }}>
        <input
          type="range"
          aria-label="Motion Timeline Scrubber"
          min={0}
          max={1}
          step={0.01}
          value={progress}
          onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
          style={{ width: "100%", accentColor: "#E84D37", cursor: "pointer" }}
        />
      </div>

      <span className="forma-mono" style={{ color: "var(--ink-muted)", minWidth: 32 }}>
        {totalSec.toFixed(1)}s
      </span>

      {slide?.morphFrom && (
        <span
          className="forma-pill"
          style={{
            background: "var(--accent-coral-soft)",
            color: "var(--accent-coral)",
            borderColor: "transparent",
          }}
        >
          ↕ Morph ← {slide.morphFrom}
        </span>
      )}

      <span className="forma-pill forma-mono">
        {slide?.motion?.transition ?? "none"} · {steps.length} step{steps.length === 1 ? "" : "s"}
      </span>

      <button
        className="forma-btn"
        onClick={onToggleCollapse}
        style={{ padding: "3px 7px", fontSize: 11 }}
        title="Collapse Motion Bar"
      >
        ▾
      </button>
    </div>
  );
}
