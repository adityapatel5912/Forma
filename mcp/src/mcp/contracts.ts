/**
 * Progressive-disclosure MCP contracts for the Forma Suite.
 *
 * Kept in a dependency-free module (no MCP SDK, no server bootstrap) so the
 * token-budget and pre-flight unit tests can import them without starting a
 * stdio server.
 *
 * `FORMA_SDK_CONTRACT` is the frozen v0.2 Slides contract: its bytes are part of
 * the v0.2 regression lock and MUST NOT change.
 */

export const FORMA_SDK_CONTRACT = `
// Sync erasable TS only (no enum/namespace/import/export). Call ONCE on Turn 1 with projectDir+exportPptx:true.
declare const forma: {
  createDeck(spec: {
    title: string;
    combo?: "swiss-keynote"|"obsidian-architect"|"boardroom-editorial"|"venture-pitch"|"academic-clarity"|"blueprint-spec"|"minimal-story"|"data-warroom";
    themeOverrides?: Record<string, unknown>;
    slides: Array<{ id?: string; archetype: "title"|"agenda"|"two-column"|"metric-cards"|"comparison"|"timeline"|"chart-takeaway"|"quote"|"bento"|"diagram"; slots: Record<string, unknown>; motion?: { transition?: string; steps: Array<{ target: string; preset: string; trigger?: string }> }; morphFrom?: string }>;
  }): { ok: boolean; combo: string; slideCount: number; autoHeals: number; warnings: unknown[]; slideIds: string[]; durationMs: number };
  applyCombo(comboId: string): { ok: boolean; combo: string; slideCount: number };
  getOutline(): Array<{ id: string; mode: "passthrough"|"native"; lockedByHuman: boolean; archetype?: string; heading?: string }>;
  patchSlide(slideId: string, patch: { archetype?: string; slots?: Record<string, unknown>; motion?: unknown; morphFrom?: string }): void;
  morphFrom(sourceSlideId: string, overrides: { archetype?: string; slots: Record<string, unknown> }): string;
  reorderSlides(ids: string[]): void;
  deleteSlide(slideId: string): void;
  getSourceMaterial(name?: string): string;
};

// GOLDEN EXAMPLE (Combo + Bento + Glued Diagram + Icon + Morph):
const report = forma.createDeck({
  title: "Q4 Architecture & Growth",
  combo: "swiss-keynote",
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Forma v0.2", subtitle: "Deterministic Slides", footer: "Q4 2026" } },
    { id: "s02", archetype: "bento", slots: {
      heading: "Platform Traction",
      blocks: [
        { colSpan: 4, rowSpan: 1, kind: "metric", label: "Compile", value: "142ms", delta: "1-Turn", icon: "zap", morphKey: "kpi" },
        { colSpan: 8, rowSpan: 1, kind: "bullets", title: "Core Moat", icon: "layers", items: ["Warm QuickJS", "Glued connectors"] },
        { colSpan: 12, rowSpan: 1, kind: "chart", title: "ARR ($M)", chart: { type: "bar", labels: ["Q1", "Q2", "Q3"], series: [{ name: "ARR", values: [1.2, 2.6, 4.2] }] } }
      ]
    }},
    { id: "s03", archetype: "diagram", slots: {
      heading: "Compiler Pipeline", diagramType: "architecture",
      nodes: [{ id: "n1", label: "SDK", icon: "code" }, { id: "n2", label: "Solver", icon: "cpu", highlight: true }, { id: "n3", label: "PPTX", icon: "check-circle" }],
      edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n3" }]
    }}
  ]
});
forma.morphFrom("s02", { slots: { heading: "Platform Traction - Deep Dive" } });
return report;
`.trim();

export const LINKS_CONTRACT = `
// Cross-app data bus. Sheets publish verified values; Slides bind to them.
// Bindings resolve at COMPILE time, before the opentype Auto-Heal linter, so a
// value that grows ("$900K" -> "$12.4M") is re-fitted automatically.
declare const forma: {
  links: {
    publishScalar(key: string, ref: { sheet: string; cell: string; formatType?: "text"|"currency"|"currency_k"|"currency_m"|"percent"|"integer"|"decimal"|"date"|"multiple"; artifactId?: string }): void;
    publishSeries(key: string, ref: { sheet: string; range: string; artifactId?: string; numberFormat?: string }): void;
    sync(): { ok: boolean; changedLinks: string[]; unchangedLinks: string[]; mutatedSlideIds: string[]; staleLockedConsumers: unknown[]; sheetFormulaCount: number };
    list(): Array<
      | { key: string; kind: "scalar"; raw: number | string | boolean | null; formatted: string | null; formatType: string | null; hash: string; consumers: number }
      | { key: string; kind: "series"; categories: string[]; series: Array<{ name: string; values: number[] }>; numberFormat: string | null; hash: string; consumers: number }
    >;
  };
};

// BINDING SYNTAX (author it inside createDeck slots, never copy numbers by hand):
//   any string slot:  "{{links.q4_arr}}"      -> formatted ("$7.2M")
//                     "{{links.q4_arr.raw}}"  -> raw ("7200000")
//   any chart object: { type: "bar", dataLink: "arr_by_quarter" }
//                     -> labels/series/numberFormat injected from the verified link
// Locked (lockedByHuman) and passthrough slides are NEVER rewritten; they are
// reported as staleLockedConsumers instead.
`.trim();

export const PROJECT_CONTRACT = `
// The Forma project manifest (project.forma.json) wraps Sheets + Slides
// artifacts around one verified link registry.
declare const forma: {
  project: {
    // null for a standalone deck with no project.forma.json.
    get(): null | {
      name: string;
      activeComboFamily: string | null;
      sheets: string[];   // artifact ids
      slides: string[];   // artifact ids
      linkKeys: string[]; // keys available to {{links.*}} and dataLink
    };
    // Declarative export targets. Turn 1 -> v1.xlsx / v1.pptx, Turn 2 -> v2.xlsx / v2.pptx.
    setOutputs(outputs: { workbook?: string; deck?: string }): { workbook?: string; deck?: string };
    getOutputs(): { workbook?: string; deck?: string };
  };
};
`.trim();

export const SHEETS_CONTRACT = `
// Sync erasable TS only (no enum/namespace/import/export). Build workbooks in ONE forma.sheets.createWorkbook() call.
declare const forma: {
  sheets: {
    createWorkbook(spec: {
      title: string;
      combo?: "emerald-executive"|"wall-street-model"|"swiss-clean"|"obsidian-ledger"|"boardroom-financial"|"ops-warroom"|"swiss-editorial-sheet"|"ib-navy-model";
      sheets: Array<
        | { name: string; mode?: "native"; hideGridlines?: boolean; freeze?: string; printArea?: string; lockedRanges?: string[]; cellOverrides?: Record<string, string|number|boolean|null>; blocks: Array<
            | { kind: "kpi-banner"; items: Array<{ label: string; formula?: string; value?: string|number; format?: "currency"|"currency_k"|"currency_m"|"percent"|"integer"|"decimal"|"multiple"; delta?: string }> }
            | { kind: "assumptions"; id?: string; headers?: string[]; extraColumns?: Array<{ key: string; header: string }>; columnWidths?: Record<string, number>; rows: Array<{ key: string; label: string; value: number|string; unit?: string; format?: string; formulaName?: string; extra?: Record<string, string|number|boolean|null>; lockedByHuman?: boolean }> }
            | { kind: "table"; name: string; columns: Array<{ key: string; label: string; type?: string; formula?: string; isRowKey?: boolean; width?: number }>; rows: Array<Record<string, string|number|boolean|null>>; summaryRow?: { label?: string; ops: Record<string, "SUM"|"AVERAGE"|"NONE"|{ op: "RATIO"; numerator: string; denominator: string; fallback?: number }> } }
            | { kind: "chart"; type?: "bar"|"column"|"line"|"area"|"pie"|"combo"; title?: string; table?: string; source?: string; categories?: string[]; series?: Array<{ name: string; values: number[] }>; categoriesRef?: string; seriesRefs?: string[]; anchor?: string | { col: string|number; row: number; widthCols?: number; heightRows?: number } }
            | { kind: "conditionalRules"; rules: Array<{ type: "variance-rag"|"threshold"|"data-bars"|"top-n"; range: string }> }
          > }
        | { name: string; mode: "passthrough"; sourcePath: string; lockedByHuman?: boolean }
      >;
    }): { ok: boolean; combo: string; sheetCount: number; autoHeals: number; formulaCount: number; warnings: unknown[]; errors: unknown[]; durationMs: number };
    applyCombo(comboId: string): { ok: boolean; combo: string; sheetCount: number };
    getSummary(): { title: string; combo: string; sheets: Array<{ name: string; mode: string; lockedByHuman: boolean; lockedRanges: string[]; tables: string[] }> };
    patchCells(sheet: string, updates: Record<string, string|number>): void;
    addTable(sheet: string, table: Record<string, unknown>): void;
    addChart(sheet: string, chart: Record<string, unknown>): void;
    lockRange(sheet: string, range: string, locked?: boolean): void;
    audit(): { ok: boolean; errors: unknown[]; warnings: unknown[]; formulaCount: number };
  };
};
`.trim();

export const SLIDES_EXAMPLE = `
const report = forma.createDeck({
  title: "Q4 Board Package",
  combo: "swiss-keynote",
  slides: [
    { id: "s01", archetype: "title", slots: { title: "Q4 Board Package", subtitle: "{{links.q4_arr}}" } },
    { id: "s02", archetype: "chart-takeaway", slots: {
      heading: "ARR by Quarter",
      chart: { type: "bar", dataLink: "arr_by_quarter" },
      takeaways: ["Enterprise is now {{links.enterprise_share}} of ARR"]
    }}
  ]
});
return report;
`.trim();

export const LINKS_EXAMPLE = `
const links = forma.links.list();
const project = forma.project.get();
return {
  project: project?.name ?? null,
  scalars: links.filter((l) => l.kind === "scalar").map((l) => l.key),
  series: links.filter((l) => l.kind === "series").map((l) => l.key),
};
`.trim();

export const PROJECT_EXAMPLE = `
const project = forma.project.get();
if (!project) return { standalone: true };
return { name: project.name, sheets: project.sheets, slides: project.slides, links: project.linkKeys };
`.trim();

export const SHEETS_EXAMPLE = `
const report = forma.sheets.createWorkbook({
  title: "Q4 Financial Model",
  combo: "emerald-executive",
  sheets: [
    { name: "Assumptions", blocks: [
      { kind: "assumptions", rows: [{ key: "GrowthRate", label: "QoQ Growth", value: 0.22, format: "percent" }] }
    ]},
    { name: "Summary", blocks: [
      { kind: "kpi-banner", items: [{ label: "Total ARR", formula: "=@ARR.arr[summary]", format: "currency_m", delta: "+22% QoQ" }] },
      { kind: "table", name: "ARR", columns: [
          { key: "q", label: "Quarter", type: "text", isRowKey: true },
          { key: "arr", label: "ARR ($M)", type: "currency_m" }
        ],
        rows: [{ q: "Q1", arr: 1.8 }, { q: "Q2", arr: "=@this.arr*(1+@Assumptions.GrowthRate)" }],
        summaryRow: { label: "Total", ops: { arr: "SUM" } } },
      { kind: "chart", type: "column", title: "ARR Trajectory", table: "ARR" }
    ]}
  ]
});
return report;
`.trim();

/**
 * `describe("suite")` — the zero-archaeology contract.
 *
 * Everything an agent needs to author a correct Turn 1 + Turn 2 script without
 * reading a single repo file: the mandatory call order, the semantic `@` ref
 * grammar (so no A1 coordinate guessing is ever required), the sheet/project
 * flags that were previously undocumented, and both golden examples.
 */
export const SUITE_CONTRACT = `
// FORMA SUITE v0.3.5 (v0.4 Craft) - ONE execute() builds Sheets + Links + Slides. Sync erasable TS only.
// MANDATORY ORDER: project.setOutputs -> sheets.createWorkbook -> links.publish* -> createDeck -> links.sync()
declare const forma: {
  project: { setOutputs(o:{workbook?:string;deck?:string}):{workbook?:string;deck?:string}; getOutputs():{workbook?:string;deck?:string}; get():{name:string;sheets:string[];slides:string[];linkKeys:string[]}|null };
  sheets: { createWorkbook(spec:{title:string;combo?:string;sheets:Array<Record<string,unknown>>}):{ok:boolean;formulaCount:number}; patchCells(sheet:string,updates:Record<string,string|number>):void; lockRange(sheet:string,rangeOrSemanticRef:string,locked?:boolean):void; applyCombo(id:string):{ok:boolean}; audit():{ok:boolean;formulaCount:number} };
  links: { publishScalar(key:string,ref:{sheet:string;cell:string;formatType?:string}):void; publishSeries(key:string,ref:{sheet:string;range:string;numberFormat?:string}):void; sync():{ok:boolean;changedLinks:string[]}; list():Array<Record<string,unknown>> };
  createDeck(spec:{title:string;combo?:string;slides:Array<Record<string,unknown>>}):{ok:boolean;slideCount:number}; lockSlide(slideId:string,locked?:boolean):void; applyCombo?(id:string):{ok:boolean};
};
// SEMANTIC @ REFS (preferred over deprecated raw A1 coords; unknown keys fail loudly):
//   @<AssumptionsId>.<key> | @this.<colKey> | @<TableId>.<colKey>["<rowKey>"]
//   @<TableId>.<colKey>[summary] | @<TableId>.<colKey>[*] | @<TableId>.<colKey>[header:*]
//   @<TableId>.(c1,c2)[*] | @<TableId>.(c1,c2)[header:*] | @<BlockId>[all]
// SHEETS (combos: emerald-executive|wall-street-model|swiss-clean|obsidian-ledger|boardroom-financial|ops-warroom|swiss-editorial-sheet|ib-navy-model):
//   sheet flags: title, subtitle, hideGridlines, freeze ("B3"), fitToWidth, fitToHeight (false/0), printArea, lockedRanges, cellOverrides, cellFormats, showZerosAsDash
//   assumptions: id, headers, extraColumns, columnWidths, rows[].{key,label,value,unit?,format?,formulaName?,extra?}
//   kpi-banner: { kind: "kpi-banner", spanCols?, items: [{ label, formula, delta?, format?, spanCols? }] } (MUST use formula, never value, for @-refs)
//   table cols: isRowKey, width, dataBars ; summaryRow.ops: "SUM"|"AVERAGE"|"NONE"|{ op:"RATIO", numerator, denominator, fallback? } (never bare "MARGIN")
//   chart: type, title, source (preferred over table; never pass both), categoriesRef, seriesRefs, anchor ("G2"|{col,row,widthCols,heightRows})
// SLIDES (11 archetypes; optional eyebrow, subheadline, sourceFootnote, cardStyle:"cards"|"hairline"|"borderless", surfaceMode:"light"|"dark", variant):
//   title:{title,subtitle?,footer?,variant?:"centered"|"split-hero"|"editorial-ledger"|"dark-statement",heroStats?,heroVisual?}
//   agenda:{heading,items:[{title,description?}]} | quote:{quote,attribution,role?}
//   two-column:{heading,variant?:"split-cards"|"before-after"|"stat-led"|"hairline-editorial",left:{title?,stats?,bullets?|body?},right:{...}}
//   metric-cards:{heading,variant?:"grid"|"hairline-strip"|"hero-plus-two"|"tiered-dark",cards:[{label,value,delta?}]}
//   comparison:{heading,variant?:"table"|"split-kpi-table"|"spotlight-column",heroMetrics?,columns,rows:[{label,values}],highlightColumn?}
//   timeline:{heading,milestones:[{date,title,description?}]}
//   chart-takeaway:{heading,variant?:"left-chart"|"right-chart"|"top-wide-chart"|"headline-kpi-split",chart:{type,title?,spotlightSeries?,dataLink?,labels?,series?},takeaways:[...]}
//   diagram:{heading,variant?:"flow"|"numbered-pillars"|"hub-and-spoke"|"layered-stack"|"swimlane"|"flywheel",diagramType,flowSpec?,groups?,nodes:[{id,label,sublabel?,stepBadge?,icon?,morphKey?}],edges:[{from,to}]}
//   bento:{heading,blocks:[{colSpan:3|4|6|8|12,rowSpan?:1|2,kind:"metric"|"bullets"|"chart"|"callout"|"quote"|"diagram"|"vector"|"svg"|"sparkline"|"progress-bar"|"stat-row"|"divider"|"pill",...}]}
//   canvas:{eyebrow?,heading?,blocks:[{col:1..12,row:1..6,colSpan:1..12,rowSpan:1..6,kind:"headline"|"metric"|"bullets"|"callout"|"chart"|"diagram"|"vector"|"table"|"sparkline"|"progress-bar"|"divider"|"pill"|"stat-row",style?:"card"|"hairline"|"dark"|"accent"|"plain",layers?,viewBoxW?,viewBoxH?,flowSpec?,morphKey?,...}]}
//   createDeck({ title, combo ("editorial-serif"|...), styleVersion?:"editorial"|"classic", autoDarkPacing?, themeOverrides:{ fontFamily?, fontFamilyDisplay?, fontFamilyMono?, colors:{...,accentText?}, typeScalePt:{display,heading,kpi,body} }, slides })
//   execute({ formaScript, outputs?:{workbook,deck}, dryRun?:boolean })
// TURN 1:
forma.project.setOutputs({ workbook: "exports/v1.xlsx", deck: "exports/v1.pptx" });
forma.sheets.createWorkbook({
  title: "Acme Model", combo: "swiss-editorial-sheet",
  sheets: [
    { name: "Assumptions", blocks: [{ kind: "assumptions", id: "Assumptions", rows: [
      { key: "Growth", label: "QoQ Growth", value: 0.25, unit: "%", format: "percent", formulaName: "Assump_Growth" }]}]},
    { name: "ARR_Model", title: "ACME MODEL", subtitle: "Quarterly Drivers", blocks: [
      { kind: "table", name: "QuarterlyARR", columns: [
        { key: "q", label: "Quarter", type: "text", isRowKey: true },
        { key: "begin", label: "Begin", type: "currency_m" },
        { key: "ending", label: "Ending", type: "currency_m", formula: "=ROUND(@this.begin*(1+@Assumptions.Growth),2)" }],
        rows: [{ q: "2026 Q1", begin: 4.8 }, { q: "2026 Q2", begin: "=@QuarterlyARR.ending[\"2026 Q1\"]" }],
        summaryRow: { label: "Total / Avg", ops: { begin: "AVERAGE", ending: "AVERAGE" } } },
      { kind: "chart", type: "column", title: "Ending ARR", source: "@QuarterlyARR.(q,ending)[header:*]" }]}
  ]
});
forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: "@QuarterlyARR.ending[\"2026 Q2\"]", formatType: "currency_m" });
forma.links.publishSeries("arr_by_quarter", { sheet: "ARR_Model", range: "@QuarterlyARR.(q,ending)[header:*]" });
forma.createDeck({ title: "Acme", combo: "editorial-serif", slides: [
  { id: "s01", archetype: "title", variant: "split-hero", slots: { eyebrow: "01 / COVER", title: "Acme", subtitle: "{{links.q4_arr}}", heroStats: [{ label: "Q2 ARR", value: "{{links.q4_arr}}", accent: true }] } },
  { id: "s02", archetype: "canvas", cardStyle: "hairline", slots: { eyebrow: "02 / METRICS", heading: "ARR", blocks: [
    { col: 1, row: 1, colSpan: 4, rowSpan: 6, kind: "metric", style: "dark", label: "Q2 ARR", value: "{{links.q4_arr}}", morphKey: "arr" },
    { col: 5, row: 1, colSpan: 8, rowSpan: 6, kind: "chart", style: "hairline", title: "Trajectory", chart: { type: "bar", dataLink: "arr_by_quarter" } }
  ] } }
]});
return forma.links.sync();
// TURN 2:
forma.project.setOutputs({ workbook: "exports/v2.xlsx", deck: "exports/v2.pptx" });
forma.sheets.lockRange("Assumptions", "@Assumptions.Growth", true);
forma.lockSlide("s01", true);
forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: "@QuarterlyARR.ending[\"2026 Q2\"]", formatType: "currency_m" });
return forma.links.sync();
`.trim();

export const SUITE_EXAMPLE = `
// Full Turn 1 (see the SUITE contract above for the complete script).
forma.project.setOutputs({ workbook: "exports/v1.xlsx", deck: "exports/v1.pptx" });
forma.sheets.createWorkbook({ title: "Acme Model", combo: "emerald-executive", sheets: [ /* ... */ ] });
forma.links.publishScalar("q4_arr", { sheet: "ARR_Model", cell: "@QuarterlyARR.ending[\"2026 Q2\"]", formatType: "currency_m" });
forma.createDeck({ title: "Acme", combo: "swiss-keynote", slides: [ /* ... */ ] });
return forma.links.sync();
`.trim();

export type Domain = "suite" | "slides" | "sheets" | "links" | "project";

export const DOMAINS: Record<Domain, { contract: string; example: string }> = {
  suite: { contract: SUITE_CONTRACT, example: SUITE_EXAMPLE },
  slides: { contract: FORMA_SDK_CONTRACT, example: SLIDES_EXAMPLE },
  sheets: { contract: SHEETS_CONTRACT, example: SHEETS_EXAMPLE },
  links: { contract: LINKS_CONTRACT, example: LINKS_EXAMPLE },
  project: { contract: PROJECT_CONTRACT, example: PROJECT_EXAMPLE },
};

export const DOMAIN_IDS = Object.keys(DOMAINS) as Domain[];

export const SUITE_EXECUTE_DESCRIPTION = `Run ONE synchronous erasable-TypeScript script in the 32 MB QuickJS sandbox.
Globals: forma (Slides flat API: createDeck, applyCombo, patchSlide, morphFrom, lockSlide, ...),
forma.sheets (createWorkbook, patchCells, addTable, addChart, lockRange, audit),
forma.links, and forma.project. Call describe("suite") first: it is the only
contract you need for a full Sheets + Links + Slides turn. "slides" | "sheets" |
"links" | "project" return the narrower per-domain contracts.
One execute() call must do the whole job; there is no second turn of geometry.`;

/** Rough token estimate used by the contract budget tests. */
export function estimateContractTokens(text: string): number {
  return Math.ceil(text.trim().split(/\s+/).length * 1.35);
}
