import type { ComboInfo } from "../types.js";

interface ComboGalleryProps {
  combos: ComboInfo[];
  activeComboId: string;
  onPreview: (comboId: string | null) => void;
  onSelect: (comboId: string) => void;
  onClose: () => void;
}

export function ComboGallery({
  combos,
  activeComboId,
  onPreview,
  onSelect,
  onClose,
}: ComboGalleryProps) {
  return (
    <div
      style={{
        position: "absolute",
        top: 48,
        left: 170,
        width: 560,
        background: "var(--card-bg)",
        border: "1px solid var(--card-border)",
        borderRadius: 12,
        boxShadow: "var(--card-shadow)",
        padding: 14,
        zIndex: 60,
      }}
      onMouseLeave={() => onPreview(null)}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 10,
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>4D Combo Presets</div>
          <div style={{ fontSize: 11, color: "var(--ink-secondary)" }}>
            Hover to preview live on stage · Click to apply across unlocked slides
          </div>
        </div>
        <button className="forma-btn" onClick={onClose} style={{ padding: "3px 8px" }}>
          Esc
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: 8,
          maxHeight: 340,
          overflowY: "auto",
          paddingRight: 2,
        }}
      >
        {combos.map((combo) => {
          const isActive = combo.id === activeComboId;
          return (
            <button
              key={combo.id}
              onMouseEnter={() => onPreview(combo.id)}
              onClick={() => {
                onSelect(combo.id);
                onClose();
              }}
              style={{
                textAlign: "left",
                padding: 9,
                borderRadius: 8,
                cursor: "pointer",
                border: isActive
                  ? "2px solid var(--accent-coral)"
                  : "1px solid var(--card-border)",
                background: combo.colors.background,
                color: combo.colors.textPrimary,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                transition: "transform 0.12s ease",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: combo.colors.primary,
                    border: "1px solid rgba(128,128,128,0.25)",
                  }}
                />
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: combo.colors.accent,
                  }}
                />
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: combo.colors.surface,
                    border: "1px solid rgba(128,128,128,0.25)",
                  }}
                />
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 600, lineHeight: 1.2 }}>
                {combo.name}
              </div>
              <div
                style={{
                  fontSize: 10,
                  color: combo.colors.textMuted,
                  fontFamily: "var(--font-mono)",
                }}
              >
                {combo.motionProfile.name}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
