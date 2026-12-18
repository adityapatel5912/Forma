import { useState } from "react";
import type { CompiledElement, CompiledSlide, SlideModel } from "../types.js";

const SCALE = 72; // 13.333 * 72 = 960, 7.5 * 72 = 540

interface SlideCanvasProps {
  compiled?: CompiledSlide;
  sourceCompiled?: CompiledSlide;
  slide?: SlideModel;
  interactive?: boolean;
  scrubberProgress?: number; // 0..1 (1 = fully revealed)
  selectedElementName?: string | null;
  onSelectElement?: (el: CompiledElement, clientRect: { x: number; y: number }) => void;
  onRequestInlineEdit?: (el: CompiledElement, rect: DOMRect) => void;
  onRemaster?: () => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function SlideCanvas({
  compiled,
  sourceCompiled,
  slide,
  interactive = false,
  scrubberProgress = 1,
  selectedElementName,
  onSelectElement,
  onRequestInlineEdit,
  onRemaster,
}: SlideCanvasProps) {
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const [hoverStage, setHoverStage] = useState(false);

  if (!compiled) {
    if (slide?.mode === "passthrough") {
      return (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: 24,
            background: "var(--card-bg)",
            color: "var(--ink-primary)",
            textAlign: "center",
          }}
        >
          <span className="forma-pill" style={{ borderColor: "var(--lock-gold)", color: "var(--lock-gold)" }}>
            Passthrough · {slide.id}
          </span>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Original Corporate Slide Preserved 100%</div>
          <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
            {slide.sourceSlidePath ?? "ppt/slides/slide.xml"}
          </div>
          {onRemaster && (
            <button
              className="forma-btn"
              onClick={onRemaster}
              style={{
                marginTop: 6,
                background: "var(--lock-gold)",
                borderColor: "var(--lock-gold)",
                color: "#111214",
                fontWeight: 600,
              }}
            >
              Remaster to Native Archetype
            </button>
          )}
        </div>
      );
    }
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--card-bg)",
          color: "var(--ink-muted)",
        }}
      >
        Select or create a slide
      </div>
    );
  }

  // Build morph source lookup if morphFrom is active & scrubbing
  const sourceByMorphKey = new Map<string, CompiledElement>();
  if (sourceCompiled && slide?.morphFrom && scrubberProgress < 1) {
    for (const se of sourceCompiled.elements) {
      if (se.morphKey) sourceByMorphKey.set(se.morphKey, se);
    }
  }

  // Compute grouped stagger beats so card + icon + label move together, and connectors arrive after nodes
  const beatKeyFor = (el: CompiledElement): string => {
    if (el.kind === "connector") return `edge_${el.name}`;
    if (/(_heading|_title|_subtitle|_footer)(?:_|$)/.test(el.name) && !el.name.includes("_card_") && !el.name.includes("_bento_") && !el.name.includes("_node_")) {
      return "head";
    }
    const numMatch = /_(\d+)$/.exec(el.name);
    if (numMatch) return `grp_${numMatch[1]}`;
    const colMatch = /_(left|right)(?:_|$)/.exec(el.name);
    if (colMatch) return `grp_${colMatch[1]}`;
    return `item_${el.name}`;
  };

  const nonChromeEls = compiled.elements.filter((e) => e.targetGroup !== "chrome");
  const beatOrder = new Map<string, number>();
  for (const el of nonChromeEls) {
    if (el.kind === "connector") continue;
    const k = beatKeyFor(el);
    if (!beatOrder.has(k)) beatOrder.set(k, beatOrder.size);
  }
  for (const el of nonChromeEls) {
    if (el.kind !== "connector") continue;
    const k = beatKeyFor(el);
    if (!beatOrder.has(k)) beatOrder.set(k, beatOrder.size);
  }
  const totalBeats = Math.max(1, beatOrder.size);

  return (
    <svg
      viewBox="0 0 960 540"
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        background: compiled.background,
      }}
      onMouseEnter={() => interactive && setHoverStage(true)}
      onMouseLeave={() => {
        setHoverStage(false);
        setHoveredName(null);
      }}
    >
      <defs>
        <marker
          id={`arrow-${compiled.slideId}`}
          markerWidth="8"
          markerHeight="8"
          refX="6"
          refY="4"
          orient="auto"
        >
          <path d="M0,1 L7,4 L0,7 Z" fill={compiled.elements.find((e) => e.kind === "connector")?.stroke ?? "#111214"} />
        </marker>
      </defs>

      {compiled.elements.map((el) => {
        // Motion scrubber interpolation
        let xIn = el.x;
        let yIn = el.y;
        let wIn = el.w;
        let hIn = el.h;
        let opacity = 1;
        let translateY = 0;

        if (scrubberProgress < 1) {
          const morphSrc = el.morphKey ? sourceByMorphKey.get(el.morphKey) : undefined;
          if (morphSrc) {
            const mt = Math.min(1, scrubberProgress * 1.15);
            const eased = 1 - Math.pow(1 - mt, 3);
            xIn = lerp(morphSrc.x, el.x, eased);
            yIn = lerp(morphSrc.y, el.y, eased);
            wIn = lerp(morphSrc.w, el.w, eased);
            hIn = lerp(morphSrc.h, el.h, eased);
          } else if (el.targetGroup !== "chrome") {
            const idx = beatOrder.get(beatKeyFor(el)) ?? 0;
            const stepStart = (idx / totalBeats) * 0.65;
            const localT = Math.max(0, Math.min(1, (scrubberProgress - stepStart) / 0.35));
            const eased = 1 - Math.pow(1 - localT, 3.2);
            opacity = eased;
            translateY = el.kind === "connector" ? 0 : (1 - eased) * 11;
          }
        }

        const x = xIn * SCALE;
        const y = yIn * SCALE + translateY;
        const w = wIn * SCALE;
        const h = hIn * SCALE;
        const isSelected = interactive && selectedElementName === el.name;
        const isHovered = interactive && hoveredName === el.name;

        const handleClick = (evt: React.MouseEvent<SVGElement>) => {
          if (!interactive || !onSelectElement) return;
          evt.stopPropagation();
          onSelectElement(el, { x: evt.clientX, y: evt.clientY });
        };

        let rendered: React.ReactNode = null;

        if (el.kind === "rect") {
          if (el.shapePreset === "chevron") {
            const tip = Math.min(22, w * 0.16);
            const pts = `${x},${y} ${x + w - tip},${y} ${x + w},${y + h / 2} ${x + w - tip},${y + h} ${x},${y + h} ${x + tip},${y + h / 2}`;
            rendered = (
              <polygon
                points={pts}
                fill={el.fill}
                stroke={el.stroke ?? "none"}
                strokeWidth={el.strokeWidthPt ?? 0}
              />
            );
          } else {
            rendered = (
              <rect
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
        } else if (el.kind === "svg") {
          const vbW = el.viewBoxW ?? el.viewBox ?? 24;
          const vbH = el.viewBoxH ?? el.viewBox ?? 24;
          const sx = w / vbW;
          const sy = h / vbH;
          rendered = (
            <g transform={`translate(${x}, ${y}) scale(${sx}, ${sy})`}>
              {(el.layers ?? []).map((layer, lIdx) => {
                const fill = layer.fill && layer.fill !== "none" && layer.fill !== "transparent" ? layer.fill : "none";
                const fillOp = layer.fillOpacity ?? 1;
                const stroke = layer.stroke && layer.stroke !== "none" && layer.stroke !== "transparent" ? layer.stroke : "none";
                const sw = layer.strokeWidthPt ?? 1.5;
                const dash =
                  layer.strokeDash === "dashed"
                    ? "6 4"
                    : layer.strokeDash === "dotted"
                      ? "2 3"
                      : undefined;
                if (layer.kind === "rect") {
                  return (
                    <rect
                      key={lIdx}
                      x={layer.x ?? 0}
                      y={layer.y ?? 0}
                      width={layer.w ?? 0}
                      height={layer.h ?? 0}
                      rx={layer.rx ?? 0}
                      fill={fill}
                      fillOpacity={fillOp}
                      stroke={stroke}
                      strokeWidth={sw}
                      strokeDasharray={dash}
                    />
                  );
                }
                if (layer.kind === "circle") {
                  return (
                    <circle
                      key={lIdx}
                      cx={layer.cx ?? 0}
                      cy={layer.cy ?? 0}
                      r={layer.r ?? 0}
                      fill={fill}
                      fillOpacity={fillOp}
                      stroke={stroke}
                      strokeWidth={sw}
                      strokeDasharray={dash}
                    />
                  );
                }
                if (layer.kind === "line") {
                  return (
                    <line
                      key={lIdx}
                      x1={layer.x1 ?? 0}
                      y1={layer.y1 ?? 0}
                      x2={layer.x2 ?? 0}
                      y2={layer.y2 ?? 0}
                      stroke={stroke !== "none" ? stroke : el.color ?? "#111214"}
                      strokeWidth={sw}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                    />
                  );
                }
                if (layer.kind === "polygon") {
                  const pts = Array.isArray(layer.points) ? layer.points.join(",") : (layer.points ?? "");
                  return (
                    <polygon
                      key={lIdx}
                      points={pts}
                      fill={fill}
                      fillOpacity={fillOp}
                      stroke={stroke}
                      strokeWidth={sw}
                      strokeLinejoin="round"
                    />
                  );
                }
                if (layer.kind === "polyline") {
                  const pts = Array.isArray(layer.points) ? layer.points.join(",") : (layer.points ?? "");
                  return (
                    <polyline
                      key={lIdx}
                      points={pts}
                      fill="none"
                      stroke={stroke !== "none" ? stroke : el.color ?? "#111214"}
                      strokeWidth={sw}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                }
                if (layer.kind === "path" && layer.d) {
                  return (
                    <path
                      key={lIdx}
                      d={layer.d}
                      fill={fill}
                      fillOpacity={fillOp}
                      stroke={stroke !== "none" ? stroke : el.color ?? "#111214"}
                      strokeWidth={sw}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                }
                return null;
              })}
              {(el.paths ?? []).map((d, pIdx) => (
                <path
                  key={`p-${pIdx}`}
                  d={d}
                  fill="none"
                  stroke={el.color ?? "#111214"}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </g>
          );
        } else if (el.kind === "connector") {
          const sx = el.rot90 ? (el.flipV ? x : x + w) : (el.flipH ? x + w : x);
          const sy = el.rot90 ? (el.flipH ? y + h : y) : (el.flipV ? y + h : y);
          const ex = el.rot90 ? (el.flipV ? x + w : x) : (el.flipH ? x : x + w);
          const ey = el.rot90 ? (el.flipH ? y : y + h) : (el.flipV ? y : y + h);
          const stroke = el.stroke ?? "#111214";
          const sw = (el.strokeWidthPt ?? 1.5) * 1.15;
          const marker = el.arrowEnd !== false ? `url(#arrow-${compiled.slideId})` : undefined;

          if (el.route === "elbow" && w > 1 && h > 1) {
            const horiz = !el.rot90 && (el.fromSite === 1 || el.fromSite === 3);
            const pts = horiz
              ? `${sx},${sy} ${(sx + ex) / 2},${sy} ${(sx + ex) / 2},${ey} ${ex},${ey}`
              : `${sx},${sy} ${sx},${(sy + ey) / 2} ${ex},${(sy + ey) / 2} ${ex},${ey}`;
            rendered = (
              <polyline
                points={pts}
                fill="none"
                stroke={stroke}
                strokeWidth={sw}
                strokeLinejoin="round"
                markerEnd={marker}
              />
            );
          } else {
            rendered = (
              <line
                x1={sx}
                y1={sy}
                x2={ex}
                y2={ey}
                stroke={stroke}
                strokeWidth={sw}
                markerEnd={marker}
              />
            );
          }
        } else if (el.kind === "text") {
          const pxFont = el.fontSizePt ?? 16;
          rendered = (
            <foreignObject x={x} y={y} width={w} height={h}>
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  boxSizing: "border-box",
                  padding: "3px 6px",
                  color: el.color,
                  fontFamily: `"${el.fontFace ?? "Inter"}", var(--font-sans)`,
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
                  lineHeight: el.lineSpacingMultiple ?? 1.15,
                  overflow: "hidden",
                }}
              >
                {(el.runs ?? []).map((r, i) => (
                  <div
                    key={i}
                    style={{
                      color: r.color ?? el.color,
                      fontSize: r.fontSizePt ? `${r.fontSizePt}px` : undefined,
                      fontWeight: r.bold ? 700 : r.bold === false ? 400 : undefined,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {r.bullet ? `• ${r.text}` : r.text}
                  </div>
                ))}
              </div>
            </foreignObject>
          );
        } else if (el.kind === "table") {
          rendered = (
            <foreignObject x={x} y={y} width={w} height={h}>
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: `${Math.round((el.fontSizePt ?? 14) * 1.12)}px`,
                  color: el.textColor,
                  fontFamily: `"${el.fontFace ?? "Inter"}", var(--font-sans)`,
                }}
              >
                <thead>
                  <tr>
                    {(el.headers ?? []).map((hdr, idx) => (
                      <th
                        key={idx}
                        style={{
                          background: el.headerBg,
                          color: el.headerColor,
                          padding: "7px 10px",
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
                  {(el.rows ?? []).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          style={{
                            background: rIdx % 2 === 0 ? el.rowBg : el.altRowBg,
                            padding: "7px 10px",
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
        } else if (el.kind === "chart") {
          const labels = el.labels ?? [];
          const series = el.series ?? [];
          const maxVal = Math.max(1, ...series.flatMap((s) => s.values));
          const colors = el.colors ?? ["#E84D37", "#111214"];
          const plotX = x + 32;
          const plotW = Math.max(40, w - 56);
          const plotH = Math.max(40, h - 82);
          const baseY = y + h - 32;

          rendered = (
            <g>
              <rect x={x} y={y} width={w} height={h} rx={8} fill={el.bgColor ?? "#FFFFFF"} />
              <text x={x + 16} y={y + 26} fill={el.textColor} fontSize={14} fontWeight={700}>
                {el.title ?? "Chart"}
              </text>
              {el.chartType === "line" && series[0] ? (
                <g>
                  {series.map((ser, sIdx) => {
                    const pts = labels
                      .map((_, idx) => {
                        const px = plotX + (idx / Math.max(1, labels.length - 1)) * plotW;
                        const val = ser.values[idx] ?? 0;
                        const py = baseY - (val / maxVal) * plotH;
                        return `${px},${py}`;
                      })
                      .join(" ");
                    return (
                      <g key={ser.name}>
                        <polyline
                          fill="none"
                          stroke={colors[sIdx % colors.length]}
                          strokeWidth={3}
                          points={pts}
                        />
                        {labels.map((lbl, idx) => {
                          const px = plotX + (idx / Math.max(1, labels.length - 1)) * plotW;
                          const val = ser.values[idx] ?? 0;
                          const py = baseY - (val / maxVal) * plotH;
                          return (
                            <g key={lbl}>
                              <circle cx={px} cy={py} r={4} fill={colors[sIdx % colors.length]} />
                              {sIdx === 0 && (
                                <text x={px} y={y + h - 12} fill={el.textColor} fontSize={11} textAnchor="middle">
                                  {lbl}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              ) : (
                labels.map((lbl, idx) => {
                  const val = series[0]?.values[idx] ?? 0;
                  const slotW = plotW / Math.max(1, labels.length);
                  const barW = Math.max(14, slotW - 14);
                  const barH = (plotH * val) / maxVal;
                  const bx = plotX + idx * slotW + 7;
                  const by = baseY - barH;
                  return (
                    <g key={lbl}>
                      <rect
                        x={bx}
                        y={by}
                        width={barW}
                        height={barH}
                        fill={colors[idx % Math.min(2, colors.length)]}
                        rx={4}
                      />
                      <text x={bx + barW / 2} y={y + h - 12} fill={el.textColor} fontSize={11} textAnchor="middle">
                        {lbl}
                      </text>
                    </g>
                  );
                })
              )}
            </g>
          );
        }

        const showHoverGuide =
          interactive &&
          el.targetGroup !== "chrome" &&
          (isSelected || isHovered || (hoverStage && el.kind === "rect" && el.name.includes("bento_card")));

        return (
          <g
            key={el.name}
            style={{ opacity, cursor: interactive ? "pointer" : "default" }}
            onMouseEnter={() => interactive && setHoveredName(el.name)}
            onClick={handleClick}
            onDoubleClick={(e) => {
              if (interactive && el.kind === "text" && el.slotPath && onRequestInlineEdit) {
                e.stopPropagation();
                onRequestInlineEdit(el, e.currentTarget.getBoundingClientRect());
              }
            }}
          >
            {rendered}
            {showHoverGuide && (
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={4}
                fill="none"
                stroke="#E84D37"
                strokeWidth={isSelected ? 2 : 1}
                strokeDasharray={isSelected ? undefined : "4 3"}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
