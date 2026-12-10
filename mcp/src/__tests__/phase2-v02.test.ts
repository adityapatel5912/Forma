import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PureTsPptxAdapter } from "../core/slides/adapter.js";
import { warmUpFormaRuntime } from "../daemon/index.js";
import { lintDeck } from "../core/slides/linter.js";
import { validateSlideXml } from "../core/slides/ooxml-motion.js";
import { createDefaultDeck, type DiagramType } from "../core/slides/schema.js";
import { resolveCollisions } from "../core/slides/shapes/bento.js";
import { compileSvgPathToDrawingMlCommands } from "../core/slides/shapes/svg.js";
import { executeFormaScript } from "../sandbox/executor.js";

describe("Phase 2: Shape Moat (8 Glued Diagrams, SVG-to-DrawingML, 12-Col Bento) & Keynote Motion", () => {
  it("compiles all 8 diagram types with 0 overlaps and valid glued <p:cxnSp> (<a:stCxn>/<a:endCxn>) XML", async () => {
    await warmUpFormaRuntime();
    const types: DiagramType[] = [
      "flow",
      "architecture",
      "cycle",
      "funnel",
      "hub-spoke",
      "matrix2x2",
      "chevron-process",
      "layered-stack",
    ];

    const deck = createDefaultDeck("All 8 Diagrams");
    const slides = types.map((diagramType, i) => ({
      id: `d${i + 1}`,
      archetype: "diagram",
      slots: {
        heading: `Diagram: ${diagramType}`,
        diagramType,
        nodes: [
          { id: "n1", label: "Ingest", sublabel: "Sources", icon: "inbox", layer: 0 },
          { id: "n2", label: "Solve", sublabel: "Geometry", icon: "cpu", layer: 1, highlight: true },
          { id: "n3", label: "Lint", sublabel: "Metrics", icon: "shield-check", layer: 1 },
          { id: "n4", label: "Export", sublabel: "OOXML", icon: "check-circle", layer: 2 },
        ],
      },
    }));

    const exec = await executeFormaScript(
      `return forma.createDeck({ title: "8 Diagrams", combo: "obsidian-architect", slides: ${JSON.stringify(slides)} });`,
      deck,
    );
    expect(exec.ok, `${exec.error} :: ${JSON.stringify(exec.lintErrors)}`).toBe(true);

    const exported = await new PureTsPptxAdapter().exportPptx(exec.deck);
    expect(exported.validatedSlides).toBe(8);

    const files = unzipSync(exported.buffer);
    for (let i = 1; i <= 8; i++) {
      const xml = new TextDecoder("utf-8").decode(files[`ppt/slides/slide${i}.xml`]);
      const val = validateSlideXml(xml);
      expect(val.ok, `slide${i}.xml failed: ${val.errors.join("; ")}`).toBe(true);
      expect(xml).toContain("<a:custGeom>"); // Lucide icons compiled natively
      expect(xml).not.toContain("<p:pic>"); // Zero PNG icon fallbacks

      if (types[i - 1] !== "matrix2x2") {
        expect(xml).toContain("<p:cxnSp>");
        expect(xml).toContain("<a:stCxn");
        expect(xml).toContain("<a:endCxn");
      }
    }
  });

  it("compiles SVG path primitives (M/L/H/V/C/S/Q/A/Z) to DrawingML and resolves Bento collisions on 12-col grid", () => {
    const cmds = compileSvgPathToDrawingMlCommands("M2 12A10 10 0 1 0 22 12L18 12H10V6C10 4 12 4 12 6Q16 8 18 12Z");
    expect(cmds).toContain("<a:moveTo>");
    expect(cmds).toContain("<a:cubicBezTo>");
    expect(cmds).toContain("<a:quadBezTo>");
    expect(cmds).toContain("<a:lnTo>");
    expect(cmds).toContain("<a:close/>");

    // Deliberately pack >12 columns across multiple rows and verify zero overlaps
    const rects = resolveCollisions([
      { id: "b1", colSpan: 8, rowSpan: 1 },
      { id: "b2", colSpan: 6, rowSpan: 1 },
      { id: "b3", colSpan: 6, rowSpan: 1 },
      { id: "b4", colSpan: 4, rowSpan: 2 },
      { id: "b5", colSpan: 8, rowSpan: 1 },
    ]);
    expect(rects).toHaveLength(5);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const overlap = !(
          a.x + a.w <= b.x + 0.001 ||
          b.x + b.w <= a.x + 0.001 ||
          a.y + a.h <= b.y + 0.001 ||
          b.y + b.h <= a.y + 0.001
        );
        expect(overlap, `Bento collision between ${a.id} and ${b.id}`).toBe(false);
      }
    }
  });

  it("exports Phase 2 Gate 8-slide mixed Bento + Glued Diagram + Lucide Vector + Morph + Eased Motion deck cleanly", async () => {
    await warmUpFormaRuntime();
    const script = `
      const report = forma.createDeck({
        title: "Phase 2 Shape & Motion Gate",
        combo: "swiss-keynote",
        slides: [
          {
            id: "s01",
            archetype: "title",
            slots: { title: "Forma v0.2 Architecture", subtitle: "Glued Diagrams, Vector Icons & Morph", footer: "Phase 2 Gate" },
            motion: { transition: "fade", steps: [{ target: "title", preset: "zoom" }, { target: "subtitle", preset: "fly_in", trigger: "after-previous" }] }
          },
          {
            id: "s02",
            archetype: "bento",
            slots: {
              heading: "Executive Bento Grid",
              blocks: [
                { colSpan: 4, rowSpan: 1, kind: "metric", label: "Warm Latency", value: "180ms", delta: "0 retries", icon: "zap", morphKey: "latency" },
                { colSpan: 4, rowSpan: 1, kind: "callout", title: "Vector Icons", icon: "ai-brain", body: "150 native DrawingML paths" },
                { colSpan: 4, rowSpan: 1, kind: "svg", title: "Forma Engine", icon: "cpu" },
                { colSpan: 8, rowSpan: 1, kind: "chart", title: "ARR ($M)", chart: { type: "bar", labels: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "ARR", values: [1.4, 2.3, 3.4, 4.8] }] } },
                { colSpan: 4, rowSpan: 1, kind: "quote", body: "Zero PNG icon fallbacks.", attribution: "Forma" }
              ]
            },
            motion: {
              transition: "wipe",
              steps: [
                { target: "blocks", preset: "fly_in", trigger: "stagger", chartBuild: "byCategory" }
              ]
            }
          },
          {
            id: "s03",
            archetype: "diagram",
            slots: {
              heading: "System Architecture",
              diagramType: "architecture",
              nodes: [
                { id: "mcp", label: "MCP Host", icon: "plug", layer: 0, morphKey: "arch_mcp" },
                { id: "qjs", label: "QuickJS", icon: "shield-check", layer: 0 },
                { id: "solver", label: "Diagram Solver", icon: "workflow", layer: 1, highlight: true, morphKey: "arch_solver" },
                { id: "ooxml", label: "OOXML Export", icon: "code-xml", layer: 1 }
              ],
              edges: [
                { from: "mcp", to: "solver" },
                { from: "qjs", to: "solver" },
                { from: "solver", to: "ooxml" }
              ]
            },
            motion: {
              transition: "fade",
              steps: [
                { target: "nodes", preset: "wipe", trigger: "stagger" },
                { target: "edges", preset: "fade", trigger: "after-previous" }
              ]
            }
          },
          {
            id: "s04",
            archetype: "diagram",
            slots: {
              heading: "End-to-End Flow",
              diagramType: "flow",
              nodes: [
                { id: "f1", label: "Prompt", icon: "sparkles" },
                { id: "f2", label: "Normalize", icon: "wand-2" },
                { id: "f3", label: "Auto-Heal", icon: "activity" },
                { id: "f4", label: "Deliver", icon: "rocket" }
              ]
            }
          },
          {
            id: "s05",
            archetype: "chart-takeaway",
            slots: {
              heading: "Series Build & Dim-Others",
              chart: {
                type: "line",
                title: "Adoption (%)",
                labels: ["W1", "W2", "W3", "W4"],
                series: [{ name: "Forma", values: [22, 48, 76, 94] }, { name: "Baseline", values: [18, 25, 31, 35] }]
              },
              takeaways: ["94% 1-turn success rate", "Zero repair dialogs"]
            },
            motion: {
              transition: "fade",
              steps: [
                { target: "chart", preset: "fade", chartBuild: "bySeries" },
                { target: "takeaways", preset: "dim-others", trigger: "after-previous" }
              ]
            }
          },
          {
            id: "s06",
            archetype: "bento",
            slots: {
              heading: "Embedded Bento Diagram",
              blocks: [
                { colSpan: 8, rowSpan: 2, kind: "diagram", title: "3-Stage Funnel", diagramType: "funnel", nodes: [{ id: "a", label: "Draft" }, { id: "b", label: "Lint" }, { id: "c", label: "Ship" }] },
                { colSpan: 4, rowSpan: 1, kind: "metric", label: "Overlaps", value: "0", delta: "Verified", icon: "target" },
                { colSpan: 4, rowSpan: 1, kind: "bullets", title: "Guarantees", items: ["8pt snapped", "Glued edges"] }
              ]
            }
          },
          {
            id: "s07",
            archetype: "comparison",
            slots: {
              heading: "OOXML Safety Matrix",
              columns: ["Raw Script", "Forma v0.2"],
              rows: [
                { label: "Connectors", values: ["Unattached lines", "Glued <p:cxnSp>"] },
                { label: "Icons", values: ["Blurry PNG", "<a:custGeom> vectors"] }
              ]
            }
          }
        ]
      });

      // Slide 8 via morphFrom linked to s03
      forma.morphFrom("s03", {
        id: "s08",
        slots: {
          heading: "System Architecture — Solver Focus",
          diagramType: "architecture",
          nodes: [
            { id: "mcp", label: "MCP Host", icon: "plug", layer: 0, morphKey: "arch_mcp" },
            { id: "solver", label: "Diagram Solver", sublabel: "Glued <p:cxnSp>", icon: "workflow", layer: 1, highlight: true, morphKey: "arch_solver" }
          ],
          edges: [{ from: "mcp", to: "solver" }]
        }
      });

      return report;
    `;

    const exec = await executeFormaScript(script, createDefaultDeck("Phase 2 Gate"));
    expect(exec.ok, `${exec.error} :: ${JSON.stringify(exec.lintErrors)}`).toBe(true);
    expect(exec.deck.slides).toHaveLength(8);

    const lint = lintDeck(exec.deck);
    expect(lint.ok).toBe(true);
    expect(lint.errors).toHaveLength(0);

    const exported = await new PureTsPptxAdapter().exportPptx(exec.deck);
    expect(exported.validatedSlides).toBe(8);

    const files = unzipSync(exported.buffer);
    for (let i = 1; i <= 8; i++) {
      const xml = new TextDecoder("utf-8").decode(files[`ppt/slides/slide${i}.xml`]);
      const val = validateSlideXml(xml);
      expect(val.ok, `slide${i}.xml failed: ${val.errors.join("; ")}`).toBe(true);
    }

    // Slide 1: decel="80000" on fly_in/zoom
    const s1Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide1.xml"]);
    expect(s1Xml).toContain('decel="80000"');

    // Slide 2: Bento + Lucide <a:custGeom> + byCategory chart build
    const s2Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide2.xml"]);
    expect(s2Xml).toContain("<a:custGeom>");
    expect(s2Xml).toContain('<a:bldChart bld="category"/>');

    // Slide 3 & Slide 8 (inserted right after s03 by morphFrom? Wait: morphFrom inserts after s03 -> slide4!)
    const s3Xml = new TextDecoder("utf-8").decode(files["ppt/slides/slide3.xml"]);
    expect(s3Xml).toContain("<p:cxnSp>");
    expect(s3Xml).toContain("!!forma_arch_solver");

    // morphFrom("s03", ...) inserts s08 right after s03 (slide4.xml)
    const morphTargetXml = new TextDecoder("utf-8").decode(files["ppt/slides/slide4.xml"]);
    expect(morphTargetXml).toContain("p159:morph");
    expect(morphTargetXml).toContain("!!forma_arch_solver");

    // Verify s05 (now slide6) has bySeries chart build & dim-others emphasis
    const allXmls = Array.from({ length: 8 }, (_, idx) =>
      new TextDecoder("utf-8").decode(files[`ppt/slides/slide${idx + 1}.xml`]),
    );
    expect(allXmls.some((x) => x.includes('<a:bldChart bld="series"/>'))).toBe(true);
    expect(allXmls.some((x) => x.includes('presetClass="emph"') && x.includes("style.opacity"))).toBe(true);

    // Verify Slide 5 (comparison table) <p:transition>/<p:timing> is after </p:clrMapOvr> (Phase 0 bug fixed!)
    const compXml = allXmls.find((x) => x.includes("OOXML Safety Matrix"))!;
    expect(compXml).toBeDefined();
    expect(compXml.indexOf("<p:transition")).toBeGreaterThan(compXml.indexOf("</p:clrMapOvr>"));

    // Verify hub-spoke flipH="1" / flipV="1" outward connectors, zero-drop straight edges, and comparison label-column dedup
    const hubArchDeck = createDefaultDeck("Arrow & Table Regression");
    const arrowExec = await executeFormaScript(
      `return forma.createDeck({
        title: "Arrows & Tables",
        combo: "swiss-keynote",
        slides: [
          {
            id: "s1",
            archetype: "diagram",
            slots: {
              heading: "DAG Architecture",
              diagramType: "architecture",
              nodes: [
                { id: "edge", label: "Edge" },
                { id: "sched", label: "Sched" },
                { id: "tensor", label: "Tensor" },
                { id: "tel", label: "Telemetry" }
              ],
              edges: [
                { from: "edge", to: "sched" },
                { from: "sched", to: "tensor" },
                { from: "sched", to: "tel" }
              ]
            },
            motion: { transition: "fade", steps: [{ target: "all", preset: "float_in", trigger: "after-previous" }] }
          },
          {
            id: "s2",
            archetype: "diagram",
            slots: {
              heading: "Hub & Spokes",
              diagramType: "hub-spoke",
              nodes: [
                { id: "hub", label: "Core", highlight: true },
                { id: "top", label: "Top" },
                { id: "right", label: "Right" },
                { id: "bottom", label: "Bottom" },
                { id: "left", label: "Left" }
              ]
            }
          },
          {
            id: "s3",
            archetype: "comparison",
            slots: {
              heading: "No Duplicate Column",
              columns: ["Metric", "Legacy", "Forma"],
              rows: [{ label: "Latency", values: ["2s", "38ms"] }]
            }
          }
        ]
      });`,
      hubArchDeck,
    );
    expect(arrowExec.ok, arrowExec.error).toBe(true);
    const arrowExport = await new PureTsPptxAdapter().exportPptx(arrowExec.deck);
    const arrowFiles = unzipSync(arrowExport.buffer);
    const s1ArrowXml = new TextDecoder("utf-8").decode(arrowFiles["ppt/slides/slide1.xml"]);
    const s2ArrowXml = new TextDecoder("utf-8").decode(arrowFiles["ppt/slides/slide2.xml"]);
    const s3CompXml = new TextDecoder("utf-8").decode(arrowFiles["ppt/slides/slide3.xml"]);

    expect(s1ArrowXml).toContain("bentConnector3"); // branching edges use elbow connector
    expect(s1ArrowXml).toContain('presetID="42"'); // float_in native Keynote lift
    expect(s1ArrowXml).toContain("#ppt_y");
    expect(s2ArrowXml).toContain('flipH="1"'); // center->left arrow points LEFT
    expect(s2ArrowXml).toContain('flipV="1"'); // center->top arrow points UP
    expect((s3CompXml.match(/>Metric</g) ?? []).length).toBe(1);
    expect(s3CompXml).not.toContain(">Criteria<");
  });
});
