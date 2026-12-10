import { useState } from "react";

interface BrandMarkProps {
  app: "forma" | "slides" | "sheets";
  size?: number;
}

export function BrandMark({ app, size = 24 }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src={`/brand/${app}/icon.png`}
        alt={`Forma ${app}`}
        width={size}
        height={size}
        onError={() => setImgFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          objectFit: "cover",
          display: "block",
          flexShrink: 0,
        }}
      />
    );
  }

  if (app === "slides") {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0, display: "block" }}>
        <rect width="64" height="64" rx="14" fill="#E84D37" />
        <rect x="16" y="15" width="32" height="9" rx="3.5" fill="#FFFFFF" />
        <rect x="16" y="28" width="24" height="9" rx="3.5" fill="#FAF9F6" fillOpacity="0.88" />
        <rect x="16" y="41" width="11" height="9" rx="3.5" fill="#FFFFFF" />
        <circle cx="43" cy="45.5" r="4.5" fill="#C9A961" />
      </svg>
    );
  }

  if (app === "sheets") {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0, display: "block" }}>
        <rect width="64" height="64" rx="14" fill="#16A34A" />
        <rect x="15" y="15" width="34" height="8" rx="3" fill="#FFFFFF" />
        <rect x="15" y="28" width="22" height="8" rx="3" fill="#DCFCE7" />
        <rect x="15" y="41" width="12" height="8" rx="3" fill="#FFFFFF" />
        <path d="M44 36L46.5 41.5L52 44L46.5 46.5L44 52L41.5 46.5L36 44L41.5 41.5L44 36Z" fill="#C9A961" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" style={{ flexShrink: 0, display: "block" }}>
      <rect width="64" height="64" rx="14" fill="#111214" />
      <rect x="16" y="16" width="32" height="8" rx="3" fill="#FAF9F6" />
      <rect x="16" y="29" width="22" height="8" rx="3" fill="#E84D37" />
      <rect x="16" y="42" width="12" height="8" rx="3" fill="#16A34A" />
      <circle cx="44" cy="46" r="4.5" fill="#C9A961" />
    </svg>
  );
}
