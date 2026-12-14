import type { ColumnType, SheetComboId } from "./schema.js";

/**
 * The 6 4D Sheet Combo Presets.
 *
 * A combo is four dimensions — palette, type, number grammar and modeling
 * grammar — so an agent picks one id instead of hand-picking hex colours and
 * formats. Each is paired with a Forma Slides combo so a workbook and its deck
 * read as one system.
 *
 * Pure core: no React / Vite / DOM imports, erasable TypeScript only.
 */

export interface SheetComboPreset {
  id: SheetComboId;
  label: string;
  pairedSlidesCombo: string;
  bestFor: string;
  fontFamily?: string;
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
  /** Excel number formats per semantic column type. */
  numberFormats: Record<ColumnType, string>;
  modeling: {
    /** Hidden gridlines on dashboard tabs. */
    hideDashboardGridlines: boolean;
    zebra: boolean;
    accountingTotals: boolean;
    freezeBelowHeader: boolean;
    fitToWidth: number;
  };
  charts: string[];
}

const BASE_FORMATS: Record<ColumnType, string> = {
  text: "General",
  currency: '$#,##0.00;($#,##0.00)',
  currency_k: '$#,##0"K";($#,##0"K")',
  currency_m: '$#,##0.0"M";($#,##0.0"M")',
  percent: "0.0%;(0.0%)",
  integer: "#,##0;(#,##0)",
  decimal: "#,##0.00;(#,##0.00)",
  date: "yyyy-mm-dd",
  multiple: '0.0"x"',
};

export type CoreSheetComboId =
  | "emerald-executive"
  | "wall-street-model"
  | "swiss-clean"
  | "obsidian-ledger"
  | "boardroom-financial"
  | "ops-warroom";

export const SHEET_COMBOS: Record<CoreSheetComboId, SheetComboPreset> = {
  "emerald-executive": {
    id: "emerald-executive",
    label: "Emerald Executive",
    pairedSlidesCombo: "swiss-keynote",
    bestFor: "Board packs, investor updates, executive dashboards",
    palette: {
      headerWash: "#FAF9F6",
      headerInk: "#111214",
      ink: "#111214",
      inkMuted: "#52555E",
      zebra: "#F6F5F1",
      border: "#E7E5DF",
      accent: "#16A34A",
      accentSoft: "#DCFCE7",
      totalRule: "#111214",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: true,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#16A34A", "#111214", "#52555E", "#C9A961"],
  },
  "wall-street-model": {
    id: "wall-street-model",
    label: "Wall Street Model",
    pairedSlidesCombo: "boardroom-editorial",
    bestFor: "IB/PE models, audited forecasts, covenant analysis",
    palette: {
      headerWash: "#0F172A",
      headerInk: "#FFFFFF",
      ink: "#000000",
      inkMuted: "#475569",
      zebra: "#F8FAFC",
      border: "#CBD5E1",
      accent: "#0F172A",
      accentSoft: "#E2E8F0",
      totalRule: "#000000",
      // Classic IB convention: blue inputs, black formulas, green cross-sheet links.
      inputInk: "#0000FF",
      formulaInk: "#000000",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: false,
      zebra: false,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#0F172A", "#2563EB", "#64748B", "#B48A3E"],
  },
  "swiss-clean": {
    id: "swiss-clean",
    label: "Swiss Clean",
    pairedSlidesCombo: "swiss-keynote",
    bestFor: "Editorial reports, product metrics, design-led reviews",
    palette: {
      headerWash: "#FFFFFF",
      headerInk: "#111214",
      ink: "#111214",
      inkMuted: "#858894",
      zebra: "#FAF9F6",
      border: "#E7E5DF",
      accent: "#E84D37",
      accentSoft: "#FDECE8",
      totalRule: "#111214",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: true,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#E84D37", "#111214", "#858894", "#C9A961"],
  },
  "obsidian-ledger": {
    id: "obsidian-ledger",
    label: "Obsidian Ledger",
    pairedSlidesCombo: "obsidian-architect",
    bestFor: "Dark-mode leadership reviews, engineering/infra reporting",
    palette: {
      headerWash: "#18181B",
      headerInk: "#F4F4F5",
      ink: "#111214",
      inkMuted: "#52555E",
      zebra: "#F4F4F5",
      border: "#27272A",
      accent: "#00E5FF",
      accentSoft: "#E0F7FA",
      totalRule: "#C9A961",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: true,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#00E5FF", "#C9A961", "#18181B", "#52555E"],
  },
  "boardroom-financial": {
    id: "boardroom-financial",
    label: "Boardroom Financial",
    pairedSlidesCombo: "boardroom-editorial",
    bestFor: "Quarterly board materials, audited financials, lender packages",
    palette: {
      headerWash: "#0F172A",
      headerInk: "#FFFFFF",
      ink: "#111214",
      inkMuted: "#475569",
      zebra: "#F8FAFC",
      border: "#E2E8F0",
      accent: "#B48A3E",
      accentSoft: "#F5EBD9",
      totalRule: "#B48A3E",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: true,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#0F172A", "#B48A3E", "#64748B", "#16A34A"],
  },
  "ops-warroom": {
    id: "ops-warroom",
    label: "Ops Warroom",
    pairedSlidesCombo: "data-warroom",
    bestFor: "Operational telemetry, incident review, dense KPI grids",
    palette: {
      headerWash: "#111214",
      headerInk: "#F4F4F5",
      ink: "#111214",
      inkMuted: "#52555E",
      zebra: "#F6F5F1",
      border: "#E7E5DF",
      accent: "#059669",
      accentSoft: "#D1FAE5",
      totalRule: "#111214",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: false,
      zebra: true,
      accountingTotals: false,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#059669", "#DC2626", "#111214", "#52555E"],
  },
};

export const EXTENDED_SHEET_COMBOS: Record<
  "swiss-editorial-sheet" | "ib-navy-model",
  SheetComboPreset
> = {
  "swiss-editorial-sheet": {
    id: "swiss-editorial-sheet",
    label: "Swiss Editorial Sheet",
    pairedSlidesCombo: "editorial-serif",
    bestFor: "Editorial board packs pairing #FAF9F6/#E84D37 with Swiss Keynote & Editorial Serif",
    fontFamily: "Inter",
    palette: {
      headerWash: "#FAF9F6",
      headerInk: "#111214",
      ink: "#111214",
      inkMuted: "#52555E",
      zebra: "#FAF9F6",
      border: "#E5E1D8",
      accent: "#E84D37",
      accentSoft: "#FDECE8",
      totalRule: "#111214",
      inputInk: "#2563EB",
      formulaInk: "#111214",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: true,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#E84D37", "#111214", "#52555E", "#C9A961"],
  },
  "ib-navy-model": {
    id: "ib-navy-model",
    label: "IB Navy Model",
    pairedSlidesCombo: "boardroom-editorial",
    bestFor: "Institutional investment banking models with #0F2942 navy banners and classic IB ink",
    fontFamily: "Inter",
    palette: {
      headerWash: "#0F2942",
      headerInk: "#FFFFFF",
      ink: "#0F172A",
      inkMuted: "#475569",
      zebra: "#F8FAFC",
      border: "#CBD5E1",
      accent: "#0F2942",
      accentSoft: "#E2E8F0",
      totalRule: "#0F2942",
      inputInk: "#0000FF",
      formulaInk: "#000000",
      linkInk: "#008000",
    },
    numberFormats: BASE_FORMATS,
    modeling: {
      hideDashboardGridlines: false,
      zebra: true,
      accountingTotals: true,
      freezeBelowHeader: true,
      fitToWidth: 1,
    },
    charts: ["#0F2942", "#2563EB", "#64748B", "#B48A3E"],
  },
};

export const SHEET_COMBO_IDS = Object.keys(SHEET_COMBOS) as CoreSheetComboId[];

export function getSheetCombo(id: string | undefined): SheetComboPreset {
  if (id && id in SHEET_COMBOS) return SHEET_COMBOS[id as CoreSheetComboId];
  if (id && id in EXTENDED_SHEET_COMBOS) {
    return EXTENDED_SHEET_COMBOS[id as "swiss-editorial-sheet" | "ib-navy-model"];
  }
  return SHEET_COMBOS["emerald-executive"];
}

/** Returns the 6 canonical 4D Sheet Combo Presets. */
export function listSheetCombos(): SheetComboPreset[] {
  return SHEET_COMBO_IDS.map((id) => SHEET_COMBOS[id]);
}

/** Returns all v0.3 + v0.4 extended Sheet Combo Presets. */
export function listAllSheetCombos(): SheetComboPreset[] {
  return [...listSheetCombos(), ...Object.values(EXTENDED_SHEET_COMBOS)];
}
