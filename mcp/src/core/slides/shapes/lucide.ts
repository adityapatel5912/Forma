export interface LucideIconEntry {
  name: string;
  paths: string[]; // SVG path `d` strings in 24x24 viewBox
  aliases: string[];
}

// 150 curated Lucide-compatible vector icon paths (24x24 viewBox)
const ICON_DEFS: Array<[string, string[], string[]?]> = [
  ["activity", ["M22 12h-4l-3 9L9 3l-3 9H2"], ["pulse", "health", "telemetry", "monitor"]],
  ["airplay", ["M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1", "M12 15l5 6H7l5-6z"], ["cast", "stream"]],
  ["alarm-clock", ["M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 9v4l2 2", "M5 3L2 6", "M22 6l-3-3"], ["timer", "schedule"]],
  ["alert-circle", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v4", "M12 16h.01"], ["warning", "error", "issue"]],
  ["alert-triangle", ["M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z", "M12 9v4", "M12 17h.01"], ["caution", "risk"]],
  ["anchor", ["M12 22V8", "M5 12H2a10 10 0 0 0 20 0h-3", "M12 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"], ["stability", "link"]],
  ["aperture", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M14.31 8l5.74 9.94", "M9.69 8h11.48", "M7.38 12l5.74-9.94", "M9.69 16L3.95 6.06", "M14.31 16H2.83", "M16.62 12l-5.74 9.94"], ["camera", "lens"]],
  ["archive", ["M21 8v13H3V8", "M1 3h22v5H1z", "M10 12h4"], ["box", "storage"]],
  ["arrow-down", ["M12 5v14", "M19 12l-7 7-7-7"], ["down"]],
  ["arrow-left", ["M19 12H5", "M12 19l-7-7 7-7"], ["back", "prev"]],
  ["arrow-right", ["M5 12h14", "M12 5l7 7-7 7"], ["next", "forward"]],
  ["arrow-up", ["M12 19V5", "M5 12l7-7 7 7"], ["up"]],
  ["arrow-up-right", ["M7 17L17 7", "M7 7h10v10"], ["launch", "external", "growth"]],
  ["at-sign", ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"], ["mention", "context"]],
  ["award", ["M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M8.21 13.89L7 23l5-3 5 3-1.21-9.12"], ["medal", "trophy", "win"]],
  ["bar-chart-2", ["M18 20V10", "M12 20V4", "M6 20v-6"], ["chart", "analytics", "metrics", "kpi"]],
  ["bar-chart-3", ["M3 3v18h18", "M18 17V9", "M13 17V5", "M8 17v-3"], ["stats", "report"]],
  ["battery-charging", ["M5 18H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.19", "M15 6h2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3.19", "M23 13v-2", "M11 6l-4 6h6l-4 6"], ["power", "energy"]],
  ["bell", ["M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9", "M13.73 21a2 2 0 0 1-3.46 0"], ["alert", "notify"]],
  ["blocks", ["M14 2h6v6h-6z", "M4 14h6v6H4z", "M4 2h8v8H4z", "M14 14h6v6h-6z"], ["bento", "grid", "modules"]],
  ["bluetooth", ["M6.5 6.5l11 11L12 23V1l5.5 5.5-11 11"], ["wireless"]],
  ["book-open", ["M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z", "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"], ["docs", "guide", "learn"]],
  ["bookmark", ["M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"], ["save", "pin"]],
  ["bot", ["M12 8V4H8", "M4 8h16v12H4z", "M2 14h2", "M20 14h2", "M15 13v2", "M9 13v2"], ["ai", "agent", "assistant"]],
  ["box", ["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.27 6.96L12 12.01l8.73-5.05", "M12 22.08V12"], ["package", "container", "cube"]],
  ["brain", ["M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.54z", "M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.54z"], ["ai-brain", "intelligence", "neural", "ml"]],
  ["briefcase", ["M2 7h20v14H2z", "M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"], ["business", "enterprise", "work"]],
  ["bug", ["M8 2l1.88 1.88", "M14.12 3.88L16 2", "M9 7.13v-1a3 3 0 1 1 6 0v1", "M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6z", "M6 13H2", "M22 13h-4"], ["defect", "debug"]],
  ["building-2", ["M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18z", "M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2", "M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2", "M10 6h4", "M10 10h4", "M10 14h4", "M10 18h4"], ["company", "office", "corp"]],
  ["calendar", ["M3 4h18v18H3z", "M16 2v4", "M8 2v4", "M3 10h18"], ["date", "timeline", "roadmap"]],
  ["camera", ["M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z", "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"], ["photo", "snapshot"]],
  ["check", ["M20 6L9 17l-5-5"], ["done", "ok", "pass"]],
  ["check-circle", ["M22 11.08V12a10 10 0 1 1-5.93-9.14", "M22 4L12 14.01l-3-3"], ["success", "verified", "valid"]],
  ["chevron-down", ["M6 9l6 6 6-6"], ["expand"]],
  ["chevron-left", ["M15 18l-6-6 6-6"], ["prev"]],
  ["chevron-right", ["M9 18l6-6-6-6"], ["next", "step"]],
  ["chevron-up", ["M18 15l-6-6-6 6"], ["collapse"]],
  ["circle", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z"], ["dot", "node"]],
  ["clipboard", ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", "M8 2h8v4H8z"], ["paste", "tasks"]],
  ["clock", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 6v6l4 2"], ["time", "latency", "speed"]],
  ["cloud", ["M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"], ["saas", "infra"]],
  ["cloud-lightning", ["M19 16.9A5 5 0 0 0 18 7h-1.26a8 8 0 1 0-11.62 9", "M13 11l-4 6h6l-4 6"], ["serverless"]],
  ["code", ["M16 18l6-6-6-6", "M8 6l-6 6 6 6"], ["dev", "sdk", "api"]],
  ["code-2", ["M18 16l4-4-4-4", "M6 8l-4 4 4 4", "M14.5 4l-5 16"], ["script", "typescript"]],
  ["coins", ["M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12z", "M18.09 10.37A6 6 0 1 1 10.34 18", "M7 6h1v4"], ["revenue", "finance", "money"]],
  ["compass", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M16.24 7.76l-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z"], ["strategy", "direction", "explore"]],
  ["copy", ["M9 9h13v13H9z", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"], ["duplicate", "clone"]],
  ["cpu", ["M4 4h16v16H4z", "M9 9h6v6H9z", "M9 1v3", "M15 1v3", "M9 20v3", "M15 20v3", "M20 9h3", "M20 14h3", "M1 9h3", "M1 14h3"], ["engine", "compute", "chip", "processor"]],
  ["credit-card", ["M1 4h22v16H1z", "M1 10h22"], ["billing", "payment", "pricing"]],
  ["crosshair", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M22 12h-4", "M6 12H2", "M12 6V2", "M12 22v-4"], ["focus", "target"]],
  ["crown", ["M2 4l3 12h14l3-12-6 7-4-7-4 7-6-7z", "M3 20h18"], ["leader", "enterprise", "king"]],
  ["database", ["M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3z", "M21 12c0 1.66-4 3-9 3s-9-1.34-9-3", "M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"], ["db", "sql", "storage", "data"]],
  ["dollar-sign", ["M12 1v22", "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"], ["arr", "price", "cost", "currency"]],
  ["download", ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"], ["export", "save"]],
  ["edit-3", ["M12 20h9", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"], ["write", "pencil", "author"]],
  ["eye", ["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"], ["preview", "vision", "watch"]],
  ["file", ["M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M13 2v7h7"], ["doc"]],
  ["file-code", ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M10 13l-2 2 2 2", "M14 17l2-2-2-2"], ["xml", "json"]],
  ["file-text", ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8", "M10 9H8"], ["brief", "document", "notes"]],
  ["filter", ["M22 3H2l8 9.46V19l4 2v-8.54L22 3z"], ["funnel", "sort"]],
  ["flag", ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"], ["milestone", "goal"]],
  ["flame", ["M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"], ["hot", "fire", "streak"]],
  ["folder", ["M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"], ["project", "dir"]],
  ["gauge", ["M12 14l4-4", "M3.34 19a10 10 0 1 1 17.32 0"], ["speed", "performance", "meter"]],
  ["git-branch", ["M6 3v12", "M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M18 9a9 9 0 0 1-9 9"], ["version", "fork"]],
  ["git-commit", ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M1.05 12H7", "M17.01 12h5.95"], ["node", "step"]],
  ["git-merge", ["M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 21V9a9 9 0 0 0 9 9"], ["splice", "combine"]],
  ["globe", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M2 12h20", "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"], ["world", "web", "global"]],
  ["grid", ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M14 14h7v7h-7z", "M3 14h7v7H3z"], ["matrix", "layout"]],
  ["hard-drive", ["M22 12H2", "M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z", "M6 16h.01", "M10 16h.01"], ["server", "disk"]],
  ["hash", ["M4 9h16", "M4 15h16", "M10 3L8 21", "M16 3l-2 18"], ["tag", "number"]],
  ["heart", ["M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"], ["love", "nps", "csat"]],
  ["help-circle", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"], ["faq", "question"]],
  ["home", ["M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M9 22V12h6v10"], ["start", "main"]],
  ["image", ["M3 3h18v18H3z", "M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z", "M21 15l-5-5L5 21"], ["picture", "media"]],
  ["inbox", ["M22 12h-6l-2 3h-4l-2-3H2", "M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"], ["input", "queue"]],
  ["info", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 16v-4", "M12 8h.01"], ["details", "about"]],
  ["key", ["M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"], ["auth", "secret"]],
  ["layers", ["M12 2L2 7l10 5 10-5-10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"], ["stack", "architecture", "tier"]],
  ["layout", ["M3 3h18v18H3z", "M3 9h18", "M9 21V9"], ["grid", "template"]],
  ["layout-dashboard", ["M3 3h7v9H3z", "M14 3h7v5h-7z", "M14 12h7v9h-7z", "M3 16h7v5H3z"], ["dashboard", "bento"]],
  ["life-buoy", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4.93 4.93l4.24 4.24", "M14.83 14.83l4.24 4.24", "M14.83 9.17l4.24-4.24", "M4.93 19.07l4.24-4.24"], ["support", "help"]],
  ["lightbulb", ["M9 18h6", "M10 22h4", "M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"], ["idea", "insight", "tip"]],
  ["line-chart", ["M3 3v18h18", "M19 9l-5 5-4-4-3 3"], ["trend", "growth-chart"]],
  ["link", ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"], ["connect", "glue"]],
  ["list", ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"], ["items", "bullets"]],
  ["list-checks", ["M10 6h11", "M10 12h11", "M10 18h11", "M3 6l1 1 2-2", "M3 12l1 1 2-2", "M3 18l1 1 2-2"], ["checklist", "todo"]],
  ["loader", ["M12 2v4", "M12 18v4", "M4.93 4.93l2.83 2.83", "M16.24 16.24l2.83 2.83", "M2 12h4", "M18 12h4", "M4.93 19.07l2.83-2.83", "M16.24 7.76l2.83-2.83"], ["sync", "spinner"]],
  ["lock", ["M3 11h18v11H3z", "M7 11V7a5 5 0 0 1 10 0v4"], ["security", "human-lock", "protected"]],
  ["mail", ["M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z", "M22 6l-10 7L2 6"], ["email", "message"]],
  ["map", ["M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z", "M8 2v16", "M16 6v16"], ["geography", "region"]],
  ["map-pin", ["M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z", "M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"], ["location", "place"]],
  ["maximize-2", ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"], ["scale", "expand"]],
  ["megaphone", ["M3 11l18-5v12L3 14v-3z", "M11.6 16.8a3 3 0 1 1-5.8-1.6"], ["launch", "marketing", "announce"]],
  ["menu", ["M3 12h18", "M3 6h18", "M3 18h18"], ["nav"]],
  ["message-square", ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"], ["comment", "feedback"]],
  ["mic", ["M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z", "M19 10v2a7 7 0 0 1-14 0v-2", "M12 19v4", "M8 23h8"], ["voice", "podcast"]],
  ["minimize-2", ["M4 14h6v6", "M20 10h-6V4", "M14 10l7-7", "M3 21l7-7"], ["shrink", "compact"]],
  ["minus", ["M5 12h14"], ["remove", "line"]],
  ["monitor", ["M2 3h20v14H2z", "M8 21h8", "M12 17v4"], ["desktop", "screen"]],
  ["moon", ["M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"], ["dark", "night"]],
  ["more-horizontal", ["M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"], ["dots"]],
  ["mouse-pointer", ["M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z", "M13 13l6 6"], ["cursor", "click"]],
  ["network", ["M12 6a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M5 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M12 6v6", "M12 12l-5 3", "M12 12l5 3"], ["graph", "hub", "mesh", "nodes"]],
  ["package", ["M16.5 9.4l-9-5.19", "M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z", "M3.27 6.96L12 12.01l8.73-5.05", "M12 22.08V12"], ["bundle", "sdk", "deliverable"]],
  ["palette", ["M12 2a10 10 0 0 0-1 19.95c1.1.08 1.5-.8 1.5-1.5v-1.2c0-.7.5-1.2 1.2-1.2h1.3A5 5 0 0 0 22 13c0-5.5-4.5-11-10-11z"], ["theme", "combo", "color", "design"]],
  ["paperclip", ["M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"], ["attach"]],
  ["pause", ["M6 4h4v16H6z", "M14 4h4v16h-4z"], ["stop"]],
  ["pen-tool", ["M12 19l7-7 3 3-7 7-3-3z", "M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z", "M2 2l7.586 7.586"], ["vector", "draw", "craft"]],
  ["percent", ["M19 5L5 19", "M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"], ["rate", "ratio", "margin"]],
  ["phone", ["M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"], ["call", "contact"]],
  ["pie-chart", ["M21.21 15.89A10 10 0 1 1 8 2.83", "M22 12A10 10 0 0 0 12 2v10z"], ["share", "split"]],
  ["play", ["M5 3l14 9-14 9V3z"], ["present", "run", "start"]],
  ["plus", ["M12 5v14", "M5 12h14"], ["add", "new"]],
  ["plus-circle", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 8v8", "M8 12h8"], ["create"]],
  ["power", ["M18.36 6.64a9 9 0 1 1-12.73 0", "M12 2v10"], ["boot", "on"]],
  ["presentation", ["M2 3h20", "M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3", "M7 21l5-5 5 5"], ["deck", "slides", "keynote"]],
  ["printer", ["M6 9V2h12v7", "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2", "M6 14h12v8H6z"], ["print", "pdf"]],
  ["radio", ["M4.9 19.1C1 15.2 1 8.8 4.9 4.9", "M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5", "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5", "M19.1 4.9C23 8.8 23 15.1 19.1 19"], ["broadcast", "signal"]],
  ["refresh-cw", ["M23 4v6h-6", "M1 20v-6h6", "M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"], ["cycle", "loop", "retry", "reload"]],
  ["repeat", ["M17 1l4 4-4 4", "M3 11V9a4 4 0 0 1 4-4h14", "M7 23l-4-4 4-4", "M21 13v2a4 4 0 0 1-4 4H3"], ["iterate", "cycle"]],
  ["rocket", ["M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z", "M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z", "M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0", "M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"], ["ship", "launch", "startup", "fast"]],
  ["rotate-ccw", ["M1 4v6h6", "M3.51 15a9 9 0 1 0 2.13-9.36L1 10"], ["revert", "undo"]],
  ["save", ["M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z", "M17 21v-8H7v8", "M7 3v5h8"], ["disk", "commit"]],
  ["scale", ["M16 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1z", "M2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1z", "M7 21h10", "M12 3v18", "M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"], ["balance", "compliance", "legal"]],
  ["search", ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.35-4.35"], ["find", "inspect"]],
  ["send", ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"], ["submit", "deploy"]],
  ["server", ["M2 2h20v8H2z", "M2 14h20v8H2z", "M6 6h.01", "M6 18h.01"], ["backend", "host", "daemon"]],
  ["settings", ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"], ["config", "gear", "cog"]],
  ["share-2", ["M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M8.59 13.51l6.83 3.98", "M15.41 6.51l-6.82 3.98"], ["social", "distribute"]],
  ["shield", ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"], ["security", "protect", "guard"]],
  ["shield-check", ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "M9 12l2 2 4-4"], ["safe", "verified", "trust"]],
  ["shopping-bag", ["M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z", "M3 6h18", "M16 10a4 4 0 0 1-8 0"], ["commerce", "retail"]],
  ["sliders", ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"], ["controls", "tune"]],
  ["smartphone", ["M5 2h14v20H5z", "M12 18h.01"], ["mobile", "app"]],
  ["sparkles", ["M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"], ["magic", "ai", "forma", "director"]],
  ["star", ["M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"], ["favorite", "rating", "highlight"]],
  ["sun", ["M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M12 1v2", "M12 21v2", "M4.22 4.22l1.42 1.42", "M18.36 18.36l1.42 1.42", "M1 12h2", "M21 12h2", "M4.22 19.78l1.42-1.42", "M18.36 5.64l1.42-1.42"], ["light", "day"]],
  ["table", ["M3 3h18v18H3z", "M3 9h18", "M3 15h18", "M12 3v18"], ["comparison", "sheet"]],
  ["tag", ["M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z", "M7 7h.01"], ["label", "badge"]],
  ["target", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z", "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"], ["goal", "kpi", "okr"]],
  ["terminal", ["M4 17l6-6-6-6", "M12 19h8"], ["cli", "shell", "command"]],
  ["thumbs-up", ["M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"], ["approve", "like"]],
  ["trash-2", ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", "M10 11v6", "M14 11v6"], ["delete", "remove"]],
  ["trending-down", ["M23 18l-9.5-9.5-5 5L1 6", "M17 18h6v-6"], ["churn", "decline"]],
  ["trending-up", ["M23 6l-9.5 9.5-5-5L1 18", "M17 6h6v6"], ["growth", "growth-chart", "arr", "up"]],
  ["truck", ["M1 3h15v13H1z", "M16 8h4l3 3v5h-7V8z", "M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"], ["shipping", "delivery", "logistics"]],
  ["unlock", ["M3 11h18v11H3z", "M7 11V7a5 5 0 0 1 9.9-1"], ["open", "unlocked"]],
  ["upload", ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M17 8l-5-5-5 5", "M12 3v12"], ["import", "push"]],
  ["user", ["M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2", "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"], ["person", "customer"]],
  ["users", ["M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M23 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"], ["team", "org", "customers"]],
  ["video", ["M23 7l-7 5 7 5V7z", "M1 5h15v14H1z"], ["demo", "record"]],
  ["wallet", ["M21 12V7H5a2 2 0 0 1 0-4h14v4", "M3 5v14a2 2 0 0 0 2 2h16v-5", "M18 12a2 2 0 0 0 0 4h4v-4h-4z"], ["budget", "cash"]],
  ["wand-2", ["M21.64 3.64l-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72z", "M14 7l3 3"], ["magic", "polish", "auto"]],
  ["wifi", ["M5 12.55a11 11 0 0 1 14.08 0", "M1.42 9a16 16 0 0 1 21.16 0", "M8.53 16.11a6 6 0 0 1 6.95 0", "M12 20h.01"], ["connectivity", "online"]],
  ["workflow", ["M3 3h6v6H3z", "M9 6h4a2 2 0 0 1 2 2v4", "M15 15h6v6h-6z", "M3 15h6v6H3z", "M6 9v6"], ["pipeline", "flow", "automation"]],
  ["wrench", ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"], ["build", "tool", "fix"]],
  ["x", ["M18 6L6 18", "M6 6l12 12"], ["close", "cancel"]],
  ["x-circle", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M15 9l-6 6", "M9 9l6 6"], ["fail", "reject"]],
  ["zap", ["M13 2L3 14h9l-1 8 10-12h-9l1-8z"], ["fast", "speed", "instant", "bolt"]],
  ["zoom-in", ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.35-4.35", "M11 8v6", "M8 11h6"], ["magnify"]],
  ["zoom-out", ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M21 21l-4.35-4.35", "M8 11h6"], ["shrink"]],
  ["briefcase-business", ["M12 12h.01", "M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2", "M22 13a18.15 18.15 0 0 1-20 0", "M2 6h20v14H2z"], ["enterprise"]],
  ["chart-area", ["M3 3v18h18", "M7 12l4-4 4 4 5-5v9H7z"], ["area-chart"]],
  ["chart-pie", ["M21.21 15.89A10 10 0 1 1 8 2.83", "M22 12A10 10 0 0 0 12 2v10z"], ["pie"]],
  ["circle-dollar-sign", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8", "M12 18V6"], ["revenue", "budget"]],
  ["cloud-upload", ["M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "M12 12v9", "M16 16l-4-4-4 4"], ["sync"]],
  ["columns", ["M3 3h18v18H3z", "M12 3v18"], ["split", "two-column"]],
  ["command", ["M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"], ["shortcut", "ctrl-k"]],
  ["component", ["M5.5 8.5L9 12l-3.5 3.5L2 12l3.5-3.5z", "M12 2l3.5 3.5L12 9 8.5 5.5 12 2z", "M18.5 8.5L22 12l-3.5 3.5L15 12l3.5-3.5z", "M12 15l3.5 3.5L12 22l-3.5-3.5L12 15z"], ["widget", "block"]],
  ["container", ["M22 7.7c0-.6-.4-1.2-.8-1.5l-6.3-3.9a1.72 1.72 0 0 0-1.7 0l-10.3 6c-.5.2-.9.8-.9 1.4v6.6c0 .5.4 1.2.8 1.5l6.3 3.9a1.72 1.72 0 0 0 1.7 0l10.3-6c.5-.3.9-1 .9-1.5z"], ["docker", "sandbox"]],
  ["corner-down-right", ["M15 10l5 5-5 5", "M4 4v7a4 4 0 0 0 4 4h12"], ["reply", "branch"]],
  ["diamond", ["M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41l-7.59-7.59a2.41 2.41 0 0 0-3.41 0z"], ["gem", "quality"]],
  ["external-link", ["M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", "M15 3h6v6", "M10 14L21 3"], ["open"]],
  ["fast-forward", ["M13 19l9-7-9-7v14z", "M2 19l9-7-9-7v14z"], ["speed", "turbo"]],
  ["feather", ["M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z", "M16 8L2 22", "M17.5 15H9"], ["lightweight", "editorial"]],
  ["file-check", ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M9 15l2 2 4-4"], ["validated"]],
  ["file-spreadsheet", ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M8 13h2", "M14 13h2", "M8 17h2", "M14 17h2"], ["csv", "excel", "table"]],
  ["film", ["M2 2h20v20H2z", "M7 2v20", "M17 2v20", "M2 12h20", "M2 7h5", "M2 17h5", "M17 17h5", "M17 7h5"], ["motion", "timeline", "scrubber"]],
  ["focus", ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2"], ["dim-others", "center"]],
  ["folder-git-2", ["M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z", "M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"], ["repo"]],
  ["framer", ["M5 16V9h14V2H5l14 14h-7m-7 0l7 7v-7m-7 0h7"], ["studio"]],
  ["gift", ["M20 12v10H4V12", "M2 7h20v5H2z", "M12 22V7", "M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z", "M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"], ["bonus", "reward"]],
  ["git-compare", ["M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M13 6h3a2 2 0 0 1 2 2v7", "M11 18H8a2 2 0 0 1-2-2V9"], ["diff"]],
  ["graduation-cap", ["M22 10v6M2 10l10-5 10 5-10 5z", "M6 12v5c3 3 9 3 12 0v-5"], ["academic", "research", "teach"]],
  ["hammer", ["M15 12l-8.5 8.5c-.83.83-2.17.83-3 0 0 0 0 0 0 0a2.12 2.12 0 0 1 0-3L12 9", "M17.64 15L22 10.64", "M20.91 11.7l-1.25-1.25c-.6-.6-.93-1.4-.93-2.25v-.86L16.01 4.6a5.56 5.56 0 0 0-3.94-1.64H9l.92.82A6.18 6.18 0 0 1 12 8.4v1.56l2 2h2.47l2.26 1.91"], ["compile", "build"]],
  ["hand-metal", ["M18 12.5V10a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v1.4", "M14 11V9a2 2 0 1 0-4 0v2", "M10 10.5V5a2 2 0 1 0-4 0v9"], ["rock"]],
  ["headphones", ["M3 18v-6a9 9 0 0 1 18 0v6", "M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"], ["audio"]],
  ["history", ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5", "M12 7v5l4 2"], ["undo", "changelog"]],
  ["hourglass", ["M5 22h14", "M5 2h14", "M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22", "M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"], ["wait", "duration"]],
  ["infinity", ["M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z"], ["loop", "continuous"]],
  ["landmark", ["M3 22h18", "M6 18v-7", "M10 18v-7", "M14 18v-7", "M18 18v-7", "M12 2l9 5H3l9-5z"], ["bank", "enterprise", "governance"]],
  ["laptop", ["M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0l1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"], ["computer", "client"]],
  ["layout-grid", ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M14 14h7v7h-7z", "M3 14h7v7H3z"], ["bento", "cards"]],
  ["layout-list", ["M3 14h7v7H3z", "M3 3h7v7H3z", "M14 4h7", "M14 9h7", "M14 15h7", "M14 20h7"], ["agenda"]],
  ["leaf", ["M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z", "M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"], ["eco", "green", "sustainability"]],
  ["library", ["M16 6l4 14", "M12 6v14", "M8 8v12", "M4 4v16"], ["knowledge", "archive"]],
  ["magnet", ["M6 15l-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15z"], ["attract", "retention"]],
  ["microscope", ["M6 18h8", "M3 22h18", "M14 22a7 7 0 1 0 0-14h-1", "M9 14h2", "M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2z", "M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3"], ["science", "research", "lab"]],
  ["milestone", ["M18 6H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h13l4-3.5L18 6z", "M12 13v8", "M12 3v3"], ["roadmap", "stage"]],
  ["orbit", ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M20 4a2 2 0 1 0-4 0 2 2 0 0 0 4 0z", "M8 20a2 2 0 1 0-4 0 2 2 0 0 0 4 0z", "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"], ["ecosystem", "hub-spoke"]],
  ["paper-plane", ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"], ["send"]],
  ["plug", ["M12 22v-5", "M9 8V2", "M15 8V2", "M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"], ["plugin", "integration", "mcp"]],
  ["puzzle", ["M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02z"], ["extension", "fit"]],
  ["quote", ["M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z", "M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"], ["testimonial", "callout"]],
  ["radar", ["M19.07 4.93A10 10 0 0 0 6.99 3.34", "M4 6h.01", "M2.29 9.62A10 10 0 1 0 21.31 8.35", "M16.24 7.76A6 6 0 1 0 8.23 16.67", "M12 18h.01", "M17.99 11.66A6 6 0 0 1 15.77 16.67", "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M13.41 10.59l5.66-5.66"], ["scan", "telemetry"]],
  ["receipt", ["M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z", "M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8", "M12 17V7"], ["invoice", "cost"]],
  ["route", ["M6 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15", "M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"], ["journey", "path"]],
  ["scan-line", ["M3 7V5a2 2 0 0 1 2-2h2", "M17 3h2a2 2 0 0 1 2 2v2", "M21 17v2a2 2 0 0 1-2 2h-2", "M7 21H5a2 2 0 0 1-2-2v-2", "M7 12h10"], ["ocr", "inspect"]],
  ["shield-alert", ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "M12 8v4", "M12 16h.01"], ["risk", "compliance"]],
  ["sigma", ["M18 7V4H6l6 8-6 8h12v-3"], ["sum", "math"]],
  ["split", ["M16 3h5v5", "M8 3H3v5", "M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3", "M15 9l6-6"], ["branch", "fork"]],
  ["square-check", ["M3 3h18v18H3z", "M9 12l2 2 4-4"], ["verified", "done"]],
  ["square-stack", ["M4 10c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2", "M10 16c-1.1 0-2-.9-2-2v-4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2", "M14 14h8v8h-8z"], ["layered-stack", "cards"]],
  ["tablet", ["M4 2h16v20H4z", "M12 18h.01"], ["device"]],
  ["telescope", ["M10.065 12.493l-6.18 1.318a.934.934 0 0 1-1.108-.702l-.537-2.15a1.07 1.07 0 0 1 .691-1.265l13.504-4.44", "M13.56 11.747l4.332-.924", "M16 21l-3.105-6.21", "M16.485 5.94a2 2 0 0 1 1.455-2.425l1.09-.272a1 1 0 0 1 1.212.727l1.515 6.06a1 1 0 0 1-.727 1.213l-1.09.272a2 2 0 0 1-2.425-1.455z", "M6.158 8.633l1.114 4.456", "M8 21l3.105-6.21"], ["vision", "future"]],
  ["timer", ["M10 2h4", "M12 14l3-3", "M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"], ["latency", "ms"]],
  ["triangle", ["M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"], ["delta"]],
  ["trophy", ["M6 9H4.5a2.5 2.5 0 0 1 0-5H6", "M18 9h1.5a2.5 2.5 0 0 0 0-5H18", "M4 22h16", "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22", "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22", "M18 2H6v7a6 6 0 0 0 12 0V2z"], ["winner", "1st"]],
  ["umbrella", ["M22 12a10.06 10.06 0 0 0-20 0z", "M12 12v8a2 2 0 0 0 4 0", "M12 2v1"], ["coverage", "protection"]],
  ["user-check", ["M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2", "M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M17 11l2 2 4-4"], ["verified-user", "onboarding"]],
  ["verified", ["M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76z", "M9 12l2 2 4-4"], ["badge", "check"]],
  ["view", ["M5 12s2.545-5 7-5c4.454 0 7 5 7 5s-2.546 5-7 5c-4.455 0-7-5-7-5z", "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z", "M21 17v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2", "M21 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2"], ["inspect"]],
  ["volume-2", ["M11 5L6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14"], ["sound", "announce"]],
  ["waypoints", ["M12 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M10.2 6.3L6.3 10.2", "M4.5 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M7 12h10", "M19.5 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M13.8 17.7l3.9-3.9", "M12 22a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"], ["nodes", "mesh"]],
  ["webhook", ["M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2", "M6 17l3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06", "M12 6l3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8"], ["event", "trigger"]],
  ["bar-chart", ["M12 20V10", "M18 20V4", "M6 20v-4"], ["metrics", "bars"]],
  ["bell-ring", ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0", "M4 2C2.8 3.7 2 5.7 2 8", "M22 8c0-2.3-.8-4.3-2-6"], ["alarm"]],
  ["book", ["M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"], ["manual", "spec"]],
  ["calculator", ["M4 2h16v20H4z", "M8 6h8", "M8 10h.01", "M12 10h.01", "M16 10h.01", "M8 14h.01", "M12 14h.01", "M16 14h.01", "M8 18h.01", "M12 18h.01", "M16 18h.01"], ["roi", "finance"]],
  ["check-check", ["M18 6L7 17l-5-5", "M22 10l-7.5 7.5L13 16"], ["double-check", "confirmed"]],
  ["circle-dot", ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"], ["active", "radio"]],
  ["cloud-cog", ["M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z", "M12 15a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"], ["cloud-ops"]],
  ["code-xml", ["M18 16l4-4-4-4", "M6 8l-4 4 4 4", "M14.5 4l-5 16"], ["ooxml", "xml"]],
  ["folder-open", ["M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"], ["workspace"]],
  ["key-round", ["M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z", "M16.5 7.5h.01"], ["token", "credentials"]],
  ["list-ordered", ["M10 6h11", "M10 12h11", "M10 18h11", "M4 6h1v4", "M4 10h2", "M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"], ["steps", "numbered"]],
  ["shield-plus", ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "M9 12h6", "M12 9v6"], ["secure-add"]],
];

export const LUCIDE_ICONS: Map<string, LucideIconEntry> = new Map(
  ICON_DEFS.map(([name, paths, aliases]) => [
    name,
    { name, paths, aliases: aliases ?? [] },
  ]),
);

const ALIAS_INDEX = new Map<string, string>();
for (const entry of LUCIDE_ICONS.values()) {
  ALIAS_INDEX.set(entry.name, entry.name);
  for (const alias of entry.aliases) {
    ALIAS_INDEX.set(alias.toLowerCase(), entry.name);
  }
}

export function getLucideIconCount(): number {
  return LUCIDE_ICONS.size;
}

/**
 * Resolves exact or fuzzy icon names (e.g. "growth-chart", "ai-brain", "database_node")
 * silently to the nearest bundled Lucide icon so LLM typos never trigger retries.
 */
export function resolveLucideIcon(query?: string): LucideIconEntry {
  const fallback = LUCIDE_ICONS.get("sparkles")!;
  if (!query || !query.trim()) return fallback;

  const norm = query
    .trim()
    .toLowerCase()
    .replaceAll("_", "-")
    .replace(/\s+/g, "-");

  const direct = LUCIDE_ICONS.get(norm);
  if (direct) return direct;

  const aliased = ALIAS_INDEX.get(norm);
  if (aliased) return LUCIDE_ICONS.get(aliased) ?? fallback;

  // Token-overlap fuzzy match across icon names + aliases
  const tokens = norm.split("-").filter(Boolean);
  let bestEntry = fallback;
  let bestScore = 0;

  for (const entry of LUCIDE_ICONS.values()) {
    const haystack = [entry.name, ...entry.aliases].join(" ");
    let score = 0;
    for (const tok of tokens) {
      if (entry.name === tok) score += 5;
      else if (entry.name.includes(tok)) score += 3;
      else if (haystack.includes(tok)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestScore > 0 ? bestEntry : fallback;
}
