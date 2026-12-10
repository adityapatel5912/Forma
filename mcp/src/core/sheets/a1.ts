/**
 * A1 coordinate, range, and 2D bounding-box geometry helpers for Forma Sheets.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface SheetRect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export function colIndexToLetter(col: number): string {
  let n = col;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function letterToColIndex(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col;
}

export function parseCellRef(
  ref: string,
): { col: number; row: number; colStr: string; rowStr: string } | null {
  const clean = ref.replaceAll("$", "").trim();
  const m = /^([A-Za-z]{1,3})(\d+)$/.exec(clean);
  if (!m) return null;
  const colStr = m[1].toUpperCase();
  const row = Number(m[2]);
  if (!Number.isFinite(row) || row < 1) return null;
  return { col: letterToColIndex(colStr), row, colStr, rowStr: m[2] };
}

export function normalizeRangeRef(range: string): string {
  const trimmed = range.trim();
  const parts = trimmed.split(":");
  if (parts.length === 1) {
    const p = parseCellRef(parts[0]);
    return p ? `${p.colStr}${p.row}` : trimmed.toUpperCase();
  }
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return trimmed.toUpperCase();
  const r1 = Math.min(a.row, b.row);
  const r2 = Math.max(a.row, b.row);
  const c1 = Math.min(a.col, b.col);
  const c2 = Math.max(a.col, b.col);
  return `${colIndexToLetter(c1)}${r1}:${colIndexToLetter(c2)}${r2}`;
}

export function expandCellRange(range: string): Array<{ col: number; row: number; a1: string }> {
  const parts = range.split(":");
  const start = parseCellRef(parts[0]);
  const end = parts[1] ? parseCellRef(parts[1]) : start;
  if (!start || !end) return [];
  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);
  const out: Array<{ col: number; row: number; a1: string }> = [];
  for (let r = r1; r <= r2; r += 1) {
    for (let c = c1; c <= c2; c += 1) {
      out.push({ col: c, row: r, a1: `${colIndexToLetter(c)}${r}` });
    }
  }
  return out;
}

export function cellInRange(cellA1: string, rangeA1: string): boolean {
  const cell = parseCellRef(cellA1);
  if (!cell) return false;
  const parts = rangeA1.split(":");
  const start = parseCellRef(parts[0]);
  const end = parts[1] ? parseCellRef(parts[1]) : start;
  if (!start || !end) return false;
  const r1 = Math.min(start.row, end.row);
  const r2 = Math.max(start.row, end.row);
  const c1 = Math.min(start.col, end.col);
  const c2 = Math.max(start.col, end.col);
  return cell.row >= r1 && cell.row <= r2 && cell.col >= c1 && cell.col <= c2;
}

export function rectsOverlap(a: SheetRect, b: SheetRect, gutter = 0): boolean {
  return !(
    a.r2 + gutter < b.r1 ||
    b.r2 + gutter < a.r1 ||
    a.c2 + gutter < b.c1 ||
    b.c2 + gutter < a.c1
  );
}
