export interface TextRunSpec {
  text: string;
  bullet?: boolean;
  breakLine?: boolean;
  bold?: boolean;
  fontSizePt?: number;
  color?: string;
}

export interface CompiledSvgLayer {
  kind: "path" | "rect" | "circle" | "line" | "polygon" | "polyline" | "text";
  d?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rx?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: string | number[];
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidthPt?: number;
  strokeDash?: "solid" | "dashed" | "dotted";
}

export interface CompiledElement {
  kind: "text" | "rect" | "svg" | "connector" | "table" | "chart";
  name: string;
  targetGroup: string;
  slotPath?: string;
  morphKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  // rect
  fill?: string;
  stroke?: string;
  strokeWidthPt?: number;
  radiusIn?: number;
  shapePreset?: "rect" | "roundRect" | "chevron" | "trapezoid" | "ellipse";
  // text
  fontFace?: string;
  fontSizePt?: number;
  color?: string;
  bgColor?: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  lineSpacingMultiple?: number;
  runs?: TextRunSpec[];
  // svg
  viewBox?: number;
  viewBoxW?: number;
  viewBoxH?: number;
  paths?: string[];
  layers?: CompiledSvgLayer[];
  iconName?: string;
  // connector
  fromSite?: number;
  toSite?: number;
  flipH?: boolean;
  flipV?: boolean;
  rot90?: boolean;
  route?: "straight" | "elbow";
  arrowEnd?: boolean;
  label?: string;
  // table
  headerBg?: string;
  headerColor?: string;
  rowBg?: string;
  altRowBg?: string;
  textColor?: string;
  borderColor?: string;
  headers?: string[];
  rows?: string[][];
  // chart
  chartType?: "bar" | "line";
  title?: string;
  labels?: string[];
  series?: Array<{ name: string; values: number[] }>;
  colors?: string[];
}

export interface CompiledSlide {
  slideId: string;
  archetype: string;
  background: string;
  elements: CompiledElement[];
}

export interface SlideModel {
  id: string;
  mode: "passthrough" | "native";
  lockedByHuman: boolean;
  archetype?: string;
  slots?: Record<string, unknown>;
  morphFrom?: string;
  combo?: string;
  sourceSlidePath?: string;
  motion?: {
    transition: string;
    steps: Array<{
      target: string;
      preset: string;
      trigger: string;
      durationMs?: number;
      delayMs?: number;
    }>;
  };
}

export interface ComboInfo {
  id: string;
  name: string;
  tagline: string;
  bestFor: string;
  colors: {
    background: string;
    surface: string;
    primary: string;
    accent: string;
    textPrimary: string;
    textMuted: string;
  };
  fontFamily: string;
  shapeLanguage: {
    cardRadiusIn: number;
    borderWidthPt: number;
    borderColor: string;
  };
  motionProfile: {
    name: string;
    defaultTransition: string;
    durationMs: number;
  };
}

export interface StudioState {
  revision?: string;
  undoDepth?: number;
  redoDepth?: number;
  deck: {
    version: string;
    combo?: string;
    meta: { title: string; aspectRatio: string; sourcePptxCache?: string };
    theme: {
      fontFamily: string;
      colors: Record<string, string>;
      typeScalePt: Record<string, number>;
    };
    slides: SlideModel[];
  };
  lint: {
    ok: boolean;
    errors: Array<{ slideId: string; slot: string; reason: string }>;
    warnings: Array<{ slideId: string; slot: string; message: string }>;
  };
  compiledSlides: Record<string, CompiledSlide>;
  combos: ComboInfo[];
  sources: string[];
  historyCount: number;
  canRevert: boolean;
}

export interface TouchedSlideDiff {
  id: string;
  beforeCompiled: CompiledSlide | null;
  afterCompiled: CompiledSlide | null;
  badges: string[];
}

export interface ExecutionRecord {
  id: string;
  prompt: string;
  status: "success" | "healed" | "error";
  summary: string;
  durationMs: number;
  phaseTimings: {
    planningMs: number;
    shapesMs: number;
    lintingMs: number;
    motionMs: number;
  };
  script: string;
  touchedSlides: TouchedSlideDiff[];
  lintErrors: Array<{ slideId: string; slot: string; reason: string }>;
  lintWarnings: Array<{ slideId: string; slot: string; message: string }>;
}

export interface GridCellSnapshot {
  a1: string;
  row: number;
  col: number;
  raw: string | number | boolean | null;
  evaluated: string | number | boolean | null;
  formatted: string;
  isFormula: boolean;
  isCrossSheet: boolean;
  isInput: boolean;
  locked: boolean;
  bold: boolean;
  fillColor?: string;
  fontColor?: string;
  numberFormat?: string;
  borderTop?: "thin" | "medium";
  borderBottom?: "thin" | "medium" | "double";
  colSpan?: number;
  rowSpan?: number;
  mergedSkip?: boolean;
  mergeAnchor?: { row: number; col: number };
  dataBarPct?: number;
  dataBarColor?: string;
  monospace?: boolean;
  evalStatus?: "ok" | "error" | "cached" | "cycle";
  publishedLinkKeys?: string[];
}

export interface SheetChartSnapshot {
  type: string;
  title?: string;
  anchor: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
  colors: string[];
}

export interface SheetGridView {
  name: string;
  mode: "native" | "passthrough";
  lockedByHuman: boolean;
  lockedRanges: string[];
  maxRow: number;
  maxCol: number;
  freezeCell: string;
  hideGridlines: boolean;
  columnWidths: Record<string, number>;
  cells: Record<string, GridCellSnapshot>;
  charts: SheetChartSnapshot[];
}

export interface SheetComboInfo {
  id: string;
  label: string;
  pairedSlidesCombo: string;
  bestFor: string;
  palette: {
    headerWash: string;
    headerInk: string;
    ink: string;
    inkMuted: string;
    zebra: string;
    border: string;
    accent: string;
    accentSoft: string;
    totalRule: string;
    inputInk: string;
    formulaInk: string;
    linkInk: string;
  };
  charts: string[];
}

export interface SheetsStatePayload {
  workbook: {
    title: string;
    combo: string;
    sheets: Array<{ name: string; mode: "native" | "passthrough"; lockedByHuman?: boolean }>;
  };
  combo: SheetComboInfo;
  combos: SheetComboInfo[];
  audit: {
    ok: boolean;
    formulaCount: number;
    errors: Array<{ sheet: string; ref?: string; code: string; message: string }>;
    warnings: Array<{ sheet: string; ref?: string; code: string; message: string }>;
  };
  chartCount: number;
  grids: SheetGridView[];
  historyCount: number;
  canRevert: boolean;
}

export interface SheetExecutionRecord {
  id: string;
  prompt: string;
  status: "success" | "healed" | "error";
  summary: string;
  durationMs: number;
  formulaCount: number;
  autoHeals: number;
  changedTabs: string[];
  badges: string[];
  script: string;
  errors: Array<{ sheet: string; ref?: string; message: string }>;
  warnings: Array<{ sheet: string; ref?: string; message: string }>;
}

export interface SuiteLinkEntry {
  kind: "scalar" | "series";
  source: { artifactId: string; sheet: string; ref?: string; range?: string };
  formula?: string;
  raw?: string | number | boolean;
  formatted?: string;
  formatType?: string;
  numberFormat?: string;
  categories?: string[];
  series?: Array<{ name: string; values: number[] }>;
  hash: string;
  verifiedBy?: string;
  consumers: Array<{ artifactId: string; slideId: string; slot: string; locked?: boolean }>;
}

export interface StaleLockedConsumer {
  linkKey: string;
  slideId: string;
  slot: string;
  displayedValue?: string;
  currentValue: string;
  message: string;
}

export interface SuiteStatePayload {
  isProject: boolean;
  manifestPath?: string;
  manifest: {
    version: string;
    meta: { name: string; activeComboFamily?: string };
    artifacts: {
      sheets: Array<{ id: string; path: string; exportPath?: string }>;
      slides: Array<{ id: string; path: string; exportPath?: string }>;
    };
    links: Record<string, SuiteLinkEntry>;
  };
  staleLockedConsumers: StaleLockedConsumer[];
  linkCount: number;
}

export type SheetsState = SheetsStatePayload;
export type SuiteState = SuiteStatePayload;
