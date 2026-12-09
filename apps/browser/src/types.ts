export interface TextRunSpec {
  text: string;
  bullet?: boolean;
  breakLine?: boolean;
  bold?: boolean;
  color?: string;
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
  paths?: string[];
  iconName?: string;
  // connector
  fromSite?: number;
  toSite?: number;
  flipH?: boolean;
  flipV?: boolean;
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
