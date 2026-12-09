#!/usr/bin/env python3
"""Benchmark 04 - Arm B (WITHOUT Forma): build the 10-slide Meridian Bank deck
from scratch with python-pptx, injecting PowerPoint transitions and entrance
animations as raw OOXML."""

import os
import sys

from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import (XL_CHART_TYPE, XL_LABEL_POSITION, XL_LEGEND_POSITION,
                            XL_TICK_MARK)
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.oxml import parse_xml
from pptx.oxml.ns import nsdecls, qn
from pptx.util import Emu, Inches, Pt

# ---------------------------------------------------------------------------
# Design system
# ---------------------------------------------------------------------------
NAVY = "12304F"
NAVY_SOFT = "1E4266"
STEEL = "4C6E96"
STEEL_LIGHT = "8FA6BF"
AMBER = "C08A2E"
AMBER_LIGHT = "E5C48A"
SLATE = "4E5A66"
MUTED = "7C8794"
BG = "F7F8FA"
PANEL = "EDF1F5"
PANEL_BLUE = "EAF0F6"
LINE = "D8E0E8"
WHITE = "FFFFFF"
INK_ON_NAVY = "E9EFF5"

BODY = "Calibri"
QUOTE_FONT = "Georgia"

SW, SH = 13.333, 7.5
M = 0.65
CW = SW - 2 * M

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "deck.pptx")


def rgb(hex_str):
    return RGBColor.from_string(hex_str)


def bg(slide, color=BG):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb(color)


def rect(slide, x, y, w, h, fill, line=None, line_w=0.75, rounded=False,
         radius=0.06):
    shape_type = MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE
    s = slide.shapes.add_shape(shape_type, Inches(x), Inches(y), Inches(w),
                              Inches(h))
    s.fill.solid()
    s.fill.fore_color.rgb = rgb(fill)
    if line:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(line_w)
    else:
        s.line.fill.background()
    s.shadow.inherit = False
    if rounded:
        s.adjustments[0] = radius
    return s


def tbox(slide, x, y, w, h, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    return tb, tf


def para(tf, first=False, align=PP_ALIGN.LEFT, space_before=None,
         space_after=None, line_spacing=None, level_margin=None):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment = align
    if space_before is not None:
        p.space_before = Pt(space_before)
    if space_after is not None:
        p.space_after = Pt(space_after)
    if line_spacing is not None:
        p.line_spacing = line_spacing
    if level_margin is not None:
        p._p.get_or_add_pPr().set("marL", str(Inches(level_margin)))
    return p


def run(p, text, size=12, color=NAVY, bold=False, italic=False, font=BODY,
        spc=None):
    r = p.add_run()
    r.text = text
    f = r.font
    f.name = font
    f.size = Pt(size)
    f.bold = bold
    f.italic = italic
    f.color.rgb = rgb(color)
    if spc is not None:
        r.font._rPr.set("spc", str(int(spc)))
    return r


def bullet_para(tf, first, text, size, color, bullet_color, space_after=12,
                bullet="\u2022", line_spacing=1.05):
    p = tf.paragraphs[0] if first else tf.add_paragraph()
    p.space_after = Pt(space_after)
    p.line_spacing = line_spacing
    pPr = p._p.get_or_add_pPr()
    pPr.set("marL", str(Inches(0.22)))
    pPr.set("indent", str(-Inches(0.22)))
    bu_clr = etree.SubElement(pPr, qn("a:buClr"))
    etree.SubElement(bu_clr, qn("a:srgbClr"), val=bullet_color)
    etree.SubElement(pPr, qn("a:buFont"), typeface="Arial")
    etree.SubElement(pPr, qn("a:buChar"), char=bullet)
    run(p, text, size, color)
    return p


def header(slide, kicker, title):
    add_text(slide, M, 0.40, 9.0, 0.24, kicker, 9.5, STEEL, bold=True, spc=170)
    add_text(slide, M, 0.63, 11.6, 0.58, title, 27, NAVY, bold=True)
    rect(slide, M, 1.34, 0.8, 0.05, AMBER)


def add_text(slide, x, y, w, h, text, size=12, color=NAVY, bold=False,
             italic=False, font=BODY, align=PP_ALIGN.LEFT,
             anchor=MSO_ANCHOR.TOP, spc=None, line_spacing=None):
    tb, tf = tbox(slide, x, y, w, h, anchor=anchor)
    p = para(tf, first=True, align=align, line_spacing=line_spacing)
    run(p, text, size, color, bold=bold, italic=italic, font=font, spc=spc)
    return tb


def footer(slide, num):
    rect(slide, M, 6.98, CW, 0.008, LINE)
    add_text(slide, M, 7.08, 9.5, 0.22,
             "Meridian Bank \u00b7 2026 Enterprise AI Security & FinOps Strategy",
             8.5, MUTED)
    add_text(slide, 11.95, 7.08, 0.73, 0.22, f"{num:02d}", 9, AMBER,
             bold=True, align=PP_ALIGN.RIGHT)


# ---------------------------------------------------------------------------
# Motion: transitions + entrance animation (raw OOXML, python-pptx has no API)
# ---------------------------------------------------------------------------
def add_transition(slide, kind="fade", direction=None):
    dir_attr = f' dir="{direction}"' if direction else ""
    tr = parse_xml(
        f'<p:transition {nsdecls("p")} spd="med" advClick="1">'
        f"<p:{kind}{dir_attr}/></p:transition>"
    )
    clr = slide._element.find(qn("p:clrMapOvr"))
    if clr is not None:
        clr.addnext(tr)
    else:
        slide._element.append(tr)


def add_animations(slide, effects, dur=500):
    """effects: list of (shape, delay_ms). First plays on slide entry, the rest
    are staggered 'after previous' fade-ins."""
    if not effects:
        return
    parts = []
    eid = 5
    for i, (shape, delay) in enumerate(effects):
        sid, aid = eid + 1, eid + 2
        d = 0 if i == 0 else delay
        parts.append(
            f'<p:par><p:cTn id="{eid}" presetID="10" presetClass="entr" '
            f'presetSubtype="0" fill="hold" nodeType="afterEffect">'
            f'<p:stCondLst><p:cond delay="{d}"/></p:stCondLst>'
            f"<p:childTnLst>"
            f'<p:set><p:cBhvr><p:cTn id="{sid}" dur="1" fill="hold">'
            f'<p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>'
            f'<p:tgtEl><p:spTgt spid="{shape.shape_id}"/></p:tgtEl>'
            f"<p:attrNameLst><p:attrName>style.visibility</p:attrName>"
            f"</p:attrNameLst></p:cBhvr>"
            f'<p:to><p:strVal val="visible"/></p:to></p:set>'
            f'<p:animEffect transition="in" filter="fade"><p:cBhvr>'
            f'<p:cTn id="{aid}" dur="{dur}"/>'
            f'<p:tgtEl><p:spTgt spid="{shape.shape_id}"/></p:tgtEl>'
            f"</p:cBhvr></p:animEffect>"
            f"</p:childTnLst></p:cTn></p:par>"
        )
        eid += 3

    xml = (
        f'<p:timing {nsdecls("p")}><p:tnLst><p:par>'
        f'<p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">'
        f"<p:childTnLst><p:seq concurrent=\"1\" nextAc=\"seek\">"
        f'<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
        f'<p:par><p:cTn id="3" fill="hold">'
        f'<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
        f'<p:par><p:cTn id="4" fill="hold">'
        f'<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
        + "".join(parts)
        + f"</p:childTnLst></p:cTn></p:par>"
        f"</p:childTnLst></p:cTn></p:par>"
        f"</p:childTnLst></p:cTn>"
        f'<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/>'
        f"</p:tgtEl></p:cond></p:prevCondLst>"
        f'<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/>'
        f"</p:tgtEl></p:cond></p:nextCondLst></p:seq>"
        f"</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>"
    )
    timing = parse_xml(xml)
    tr = slide._element.find(qn("p:transition"))
    if tr is not None:
        tr.addnext(timing)
    else:
        slide._element.append(timing)


# ---------------------------------------------------------------------------
# Slides
# ---------------------------------------------------------------------------
def slide_01_title(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)

    rect(s, M, 1.55, 0.10, 3.55, NAVY)
    rect(s, M, 1.55, 0.10, 0.62, AMBER)

    rect(s, M, 0.66, 0.34, 0.34, NAVY)
    mt, mtf = tbox(s, M, 0.70, 0.34, 0.27, anchor=MSO_ANCHOR.MIDDLE)
    p = para(mtf, first=True, align=PP_ALIGN.CENTER)
    run(p, "M", 13, WHITE, bold=True)

    add_text(s, 1.12, 0.71, 5.0, 0.25, "MERIDIAN BANK", 10.5, STEEL,
             bold=True, spc=220)

    # abstract signal bars, bottom-aligned
    rect(s, 12.05, 2.90, 0.09, 2.20, NAVY)
    rect(s, 12.22, 3.70, 0.09, 1.40, STEEL)
    rect(s, 12.39, 4.40, 0.09, 0.70, AMBER)

    add_text(s, 1.05, 2.15, 10.4, 0.26, "ENTERPRISE TECHNOLOGY STRATEGY",
             10.5, AMBER, bold=True, spc=200)
    title = add_text(s, 1.05, 2.44, 10.6, 1.70,
                     "2026 Enterprise AI Security & FinOps Strategy",
                     40, NAVY, bold=True, line_spacing=1.0)
    rect(s, 1.05, 4.30, 0.75, 0.05, AMBER)
    sub = add_text(s, 1.05, 4.52, 10.6, 0.45,
                   "Meridian Bank \u00b7 Global Infrastructure & Risk Engineering",
                   18.5, SLATE)

    rect(s, M, 6.55, CW, 0.008, LINE)
    foot = add_text(s, M, 6.68, 8.0, 0.25,
                    "Board Technology Committee \u00b7 Q1 2026", 11, NAVY,
                    bold=True)
    add_text(s, 11.95, 6.68, 0.73, 0.25, "01", 10, AMBER, bold=True,
             align=PP_ALIGN.RIGHT)

    return [(title, 0), (sub, 250), (foot, 200)]


def slide_02_agenda(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "TODAY \u00b7 GOVERNANCE", "Agenda")

    items = [
        ("01", "Baseline Audit & Spend",
         "$4.8M annual GPU spend and 14 shadow AI tools"),
        ("02", "Zero-Trust AI Gateway",
         "Centralized PII redaction and token rate-limiting"),
        ("03", "FinOps Model Routing",
         "Routing 68% of simple prompts \u2192 compact models"),
        ("04", "2026 Rollout & Sign-Off",
         "Quarterly compliance milestones and budget lock"),
    ]
    effects = []
    y = 1.75
    for num, title, desc in items:
        rect(s, M, y, CW, 1.0, WHITE, line=LINE, rounded=True, radius=0.05)
        tb, tf = tbox(s, 0.95, y + 0.18, 10.45, 0.68)
        p1 = para(tf, first=True, space_after=2)
        run(p1, num, 13, AMBER, bold=True)
        run(p1, "     " + title, 16, NAVY, bold=True)
        p2 = para(tf, level_margin=0.52)
        run(p2, desc, 11.5, SLATE)
        add_text(s, 11.78, y + 0.33, 0.5, 0.35, "\u2192", 17, STEEL_LIGHT,
                 bold=True, align=PP_ALIGN.CENTER)
        effects.append((tb, 140))
        y += 1.18

    footer(s, 2)
    return effects


def slide_03_quote(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    add_text(s, M, 0.55, 9.0, 0.26, "EXECUTIVE QUOTE", 9.5, STEEL,
             bold=True, spc=170)
    rect(s, M, 0.95, 0.8, 0.05, AMBER)

    add_text(s, 0.82, 1.72, 0.9, 1.3, "\u201c", 96, AMBER, font=QUOTE_FONT,
             bold=True)
    quote = add_text(
        s, 1.62, 2.02, 10.35, 2.25,
        "\u201cAI velocity without FinOps and zero-trust guardrails is just "
        "unpriced operational risk.\u201d",
        29, NAVY, italic=True, font=QUOTE_FONT, line_spacing=1.15)
    rect(s, 1.62, 4.60, 0.8, 0.045, AMBER)
    attr = add_text(s, 1.62, 4.82, 6.0, 0.4, "Elena Rostova", 17, NAVY,
                    bold=True)
    role = add_text(s, 1.62, 5.20, 8.0, 0.35,
                    "Chief Information Security Officer \u00b7 Meridian Bank",
                    12.5, SLATE)
    footer(s, 3)
    return [(quote, 0), (attr, 250), (role, 150)]


def slide_04_kpis(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "Q4 2025 AUDIT", "Baseline Metrics")

    cards = [
        ("$4.80M", "Annualized AI Inference Spend", "+62% YoY growth"),
        ("14", "Unsanctioned Shadow AI Apps", "Found in Q4 audit"),
        ("118 ms", "Gateway Policy Overhead", "Target: < 25 ms"),
        ("99.95%", "Audit Log Completeness", "SOC2 & PCI-DSS"),
    ]
    effects = []
    for i, (value, label, sub) in enumerate(cards):
        x = M + (i % 2) * 6.18
        y = 1.70 + (i // 2) * 2.45
        rect(s, x, y, 5.85, 2.28, WHITE, line=LINE, rounded=True, radius=0.05)
        rect(s, x + 0.32, y + 0.30, 0.50, 0.055, AMBER)
        tb, tf = tbox(s, x + 0.32, y + 0.50, 5.15, 1.55)
        p1 = para(tf, first=True, space_after=2)
        run(p1, value, 30, NAVY, bold=True)
        p2 = para(tf, space_after=4)
        run(p2, label, 12, SLATE)
        p3 = para(tf)
        run(p3, sub, 10.5, MUTED)
        effects.append((tb, 120))

    footer(s, 4)
    return effects


def slide_05_architecture(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "ARCHITECTURE", "Gateway Architecture")

    left = [
        "Unaudited team API keys",
        "Zero prompt PII scrubbing",
        "Duplicate model subscriptions",
        "No per-desk cost attribution",
    ]
    right = [
        "Short-lived OIDC workload tokens",
        "Real-time regex + NER redaction",
        "Unified chargeback per cost center",
        "Deterministic failover across regions",
    ]

    rect(s, M, 1.70, 5.85, 4.75, PANEL, line=LINE, rounded=True, radius=0.03)
    add_text(s, 1.0, 2.02, 5.1, 0.35, "Legacy Direct API Calls", 15.5, NAVY,
             bold=True)
    ltb, ltf = tbox(s, 1.0, 2.62, 5.15, 3.5)
    for i, t in enumerate(left):
        bullet_para(ltf, i == 0, t, 12.8, SLATE, STEEL, space_after=15)

    rect(s, 6.83, 1.70, 5.85, 4.75, NAVY, rounded=True, radius=0.03)
    add_text(s, 7.18, 2.02, 5.1, 0.35, "Meridian Zero-Trust Gateway", 15.5,
             WHITE, bold=True)
    rtb, rtf = tbox(s, 7.18, 2.62, 5.15, 3.5)
    for i, t in enumerate(right):
        bullet_para(rtf, i == 0, t, 12.8, INK_ON_NAVY, AMBER, space_after=15)

    footer(s, 5)
    return [(ltb, 0), (rtb, 220)]


def style_chart(chart):
    chart.has_title = True
    chart.chart_title.text_frame.text = \
        "Monthly Inference Cost ($k) by Routing Tier"
    for p in chart.chart_title.text_frame.paragraphs:
        for r in p.runs:
            r.font.name = BODY
            r.font.size = Pt(12.5)
            r.font.bold = True
            r.font.color.rgb = rgb(NAVY)

    chart.font.name = BODY
    chart.font.size = Pt(10)
    chart.font.color.rgb = rgb(SLATE)

    chart.has_legend = True
    chart.legend.position = XL_LEGEND_POSITION.BOTTOM
    chart.legend.include_in_layout = False
    chart.legend.font.size = Pt(9.5)
    chart.legend.font.color.rgb = rgb(SLATE)

    plot = chart.plots[0]
    plot.gap_width = 70
    plot.overlap = -8
    plot.has_data_labels = True
    dl = plot.data_labels
    dl.font.size = Pt(9)
    dl.font.color.rgb = rgb(SLATE)
    dl.number_format = "0"
    dl.number_format_is_linked = False
    dl.position = XL_LABEL_POSITION.OUTSIDE_END

    for series, color in zip(plot.series, (NAVY, AMBER)):
        series.format.fill.solid()
        series.format.fill.fore_color.rgb = rgb(color)
        series.format.line.fill.background()

    va = chart.value_axis
    va.minimum_scale = 0
    va.maximum_scale = 450
    va.has_major_gridlines = True
    va.major_gridlines.format.line.color.rgb = rgb(LINE)
    va.major_gridlines.format.line.width = Pt(0.5)
    va.format.line.fill.background()
    va.major_tick_mark = XL_TICK_MARK.NONE
    va.tick_labels.font.size = Pt(9)
    va.tick_labels.font.color.rgb = rgb(MUTED)

    ca = chart.category_axis
    ca.format.line.color.rgb = rgb(LINE)
    ca.major_tick_mark = XL_TICK_MARK.NONE
    ca.tick_labels.font.size = Pt(10)
    ca.tick_labels.font.color.rgb = rgb(SLATE)


def slide_06_chart(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "FINOPS MODEL ROUTING", "Model Tiering Economics")

    rect(s, M, 1.70, 7.55, 4.85, WHITE, line=LINE, rounded=True, radius=0.03)

    data = CategoryChartData()
    data.categories = ["Q1 Baseline", "Q2 Gateway", "Q3 Tiered", "Q4 Target"]
    data.add_series("Frontier Models", (410, 340, 195, 140))
    data.add_series("Compact Models", (35, 85, 130, 145))
    gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.90),
                           Inches(1.98), Inches(7.05), Inches(4.35), data)
    style_chart(gf.chart)

    takeaways = [
        [("68%", True), (" of classification & summary traffic shifts to "
                         "compact models", False)],
        [("Net monthly inference bill drops from ", False),
         ("$445k \u2192 $285k", True), (" (-36%)", False)],
        [("Zero degradation on internal accuracy evals (", False),
         ("97.4%", True), (" pass rate)", False)],
    ]
    effects = []
    y = 1.70
    for runs in takeaways:
        rect(s, 8.50, y, 4.18, 1.45, WHITE, line=LINE, rounded=True,
             radius=0.05)
        rect(s, 8.50, y + 0.18, 0.055, 1.09, AMBER)
        tb, tf = tbox(s, 8.75, y + 0.22, 3.70, 1.05)
        p = para(tf, first=True, line_spacing=1.08)
        for text, strong in runs:
            run(p, text, 11.5, AMBER if strong else SLATE, bold=strong)
        effects.append((tb, 140))
        y += 1.70

    footer(s, 6)
    return [(gf, 0)] + effects


def set_cell(cell, text, size, color, bold=False, fill=None,
             align=PP_ALIGN.LEFT):
    if fill:
        cell.fill.solid()
        cell.fill.fore_color.rgb = rgb(fill)
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    cell.margin_left = Inches(0.16)
    cell.margin_right = Inches(0.12)
    cell.margin_top = Inches(0.04)
    cell.margin_bottom = Inches(0.04)
    tf = cell.text_frame
    tf.word_wrap = True
    tf.clear()
    p = tf.paragraphs[0]
    p.alignment = align
    run(p, text, size, color, bold=bold)


def slide_07_table(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "VENDOR CONTROLS", "Vendor & Control Comparison")

    rows = [
        ("Data Residency", "US Multi-Tenant", "EU/US Dedicated VPC"),
        ("PII Redaction", "Manual / None", "Inline < 15 ms"),
        ("Cost Attribution", "Monthly Invoice", "Real-Time Per-Team"),
        ("Model Lock-In", "Single Vendor", "Multi-Provider Failover"),
    ]
    x, y, w = M, 1.75, CW
    height = 0.62 + 4 * 0.95
    gf = s.shapes.add_table(5, 3, Inches(x), Inches(y), Inches(w),
                           Inches(height))
    table = gf.table
    table.columns[0].width = Inches(2.85)
    table.columns[1].width = Inches(4.59)
    table.columns[2].width = Inches(4.59)
    table.rows[0].height = Inches(0.62)
    for r in range(1, 5):
        table.rows[r].height = Inches(0.95)

    # strip the default banded style; fills are set per cell
    style_id = table._tbl.tblPr.find(qn("a:tableStyleId"))
    if style_id is not None:
        style_id.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"

    set_cell(table.cell(0, 0), "Control Area", 11.5, WHITE, bold=True,
             fill=NAVY)
    set_cell(table.cell(0, 1), "Uncontrolled SaaS", 11.5, WHITE, bold=True,
             fill=NAVY)
    set_cell(table.cell(0, 2), "Meridian AI Gateway", 11.5, WHITE, bold=True,
             fill=NAVY)

    for i, (label, saas, gateway) in enumerate(rows, start=1):
        row_fill = WHITE if i % 2 else "F8FAFC"
        set_cell(table.cell(i, 0), label, 11.5, NAVY, bold=True,
                 fill=PANEL_BLUE)
        set_cell(table.cell(i, 1), saas, 11.5, SLATE, fill=row_fill)
        set_cell(table.cell(i, 2), gateway, 11.5, NAVY, bold=True,
                 fill=row_fill)

    footer(s, 7)
    return [(gf, 0)]


def slide_08_timeline(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "IMPLEMENTATION PLAN", "2026 Rollout Timeline")

    rect(s, 2.32, 1.75, 0.016, 4.60, "C9D4DF")

    milestones = [
        ("Feb 2026", "Gateway Shadow Mode",
         "Observe 100% of egress LLM traffic", "Q1 2026"),
        ("Apr 2026", "PII Redaction Enforced",
         "Block raw PAN/SSN payloads at proxy", "Q2 2026"),
        ("Jul 2026", "FinOps Auto-Routing",
         "Tiered compact model routing live", "Q3 2026"),
        ("Oct 2026", "Full Regulatory Audit",
         "SOC2 Type II & DORA attestation", "Q4 2026"),
    ]
    effects = []
    y = 1.85
    for date, title, desc, quarter in milestones:
        chip = rect(s, M, y + 0.05, 1.35, 0.36, NAVY, rounded=True,
                    radius=0.18)
        ctf = chip.text_frame
        ctf.margin_left = ctf.margin_right = 0
        ctf.margin_top = ctf.margin_bottom = 0
        ctf.vertical_anchor = MSO_ANCHOR.MIDDLE
        cp = ctf.paragraphs[0]
        cp.alignment = PP_ALIGN.CENTER
        run(cp, date, 10.5, WHITE, bold=True)

        rect(s, 2.21, y + 0.12, 0.22, 0.22, AMBER, rounded=False)

        tb, tf = tbox(s, 2.70, y, 8.5, 0.95)
        p1 = para(tf, first=True, space_after=3)
        run(p1, title, 15, NAVY, bold=True)
        p2 = para(tf)
        run(p2, desc, 11.5, SLATE)

        rect(s, 11.33, y + 0.06, 1.35, 0.32, WHITE, line=LINE, rounded=True,
             radius=0.25)
        add_text(s, 11.33, y + 0.105, 1.35, 0.24, quarter, 9, STEEL,
                 bold=True, align=PP_ALIGN.CENTER)

        effects.append((tb, 160))
        y += 1.15

    footer(s, 8)
    return effects


def slide_09_governance(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)
    header(s, "OPERATING MODEL", "Governance & Developer Experience")

    left = [
        "Automated prompt-injection scoring",
        "Immutable WORM audit logs",
        "Strict allowlist for external MCP tools",
        "Instant kill-switch per API key",
    ]
    right = [
        "Drop-in OpenAI-compatible base URL",
        "Sub-25 ms P95 proxy latency",
        "Self-serve sandbox quota dashboard",
        "Zero ticket wait for approved models",
    ]

    for (x, title, items, accent, marker) in (
        (M, "Security Guardrails", left, AMBER, AMBER),
        (6.83, "Developer Productivity", right, STEEL, STEEL),
    ):
        rect(s, x, 1.70, 5.85, 4.75, WHITE, line=LINE, rounded=True,
             radius=0.03)
        rect(s, x + 0.35, 2.10, 0.055, 0.30, accent)
        add_text(s, x + 0.52, 2.02, 5.0, 0.35, title, 15.5, NAVY, bold=True)
        tb, tf = tbox(s, x + 0.35, 2.62, 5.15, 3.5)
        for i, t in enumerate(items):
            bullet_para(tf, i == 0, t, 12.8, SLATE, marker, space_after=15)
        if x == M:
            ltb = tb
        else:
            rtb = tb

    footer(s, 9)
    return [(ltb, 0), (rtb, 220)]


def slide_10_closing(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    bg(s)

    rect(s, 1.55, 1.65, 10.23, 4.35, WHITE, line=LINE, rounded=True,
         radius=0.03)

    kicker = add_text(s, 1.85, 2.12, 9.6, 0.26, "Q1 2026 \u00b7 PHASE 1 SIGN-OFF",
                      10.5, STEEL, bold=True, spc=200, align=PP_ALIGN.CENTER)
    title = add_text(s, 1.85, 2.48, 9.6, 0.75,
                     "Approve Phase 1 Gateway Rollout", 36, NAVY, bold=True,
                     align=PP_ALIGN.CENTER)
    rect(s, 6.29, 3.62, 0.75, 0.05, AMBER)
    sub = add_text(
        s, 1.85, 3.90, 9.6, 0.45,
        "$620k capex request \u00b7 Projected $1.92M annual FinOps savings",
        17, SLATE, align=PP_ALIGN.CENTER)

    contact = add_text(
        s, 1.55, 6.42, 10.23, 0.30,
        "Contact: ai-platform@meridianbank.example \u00b7 Board Packet v1.0",
        10.5, MUTED, align=PP_ALIGN.CENTER)

    return [(kicker, 0), (title, 150), (sub, 220)]


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------
def build():
    prs = Presentation()
    prs.slide_width = Emu(12192000)
    prs.slide_height = Emu(6858000)
    prs.core_properties.title = \
        "2026 Enterprise AI Security & FinOps Strategy"
    prs.core_properties.author = "Benchmark 04 - Arm B (python-pptx)"
    prs.core_properties.subject = "Meridian Bank board packet"

    builders = [
        (slide_01_title, "fade", None),
        (slide_02_agenda, "push", "u"),
        (slide_03_quote, "fade", None),
        (slide_04_kpis, "wipe", "l"),
        (slide_05_architecture, "push", "l"),
        (slide_06_chart, "fade", None),
        (slide_07_table, "wipe", "u"),
        (slide_08_timeline, "push", "u"),
        (slide_09_governance, "fade", None),
        (slide_10_closing, "fade", None),
    ]

    for fn, transition, direction in builders:
        slide = None
        before = len(prs.slides)
        effects = fn(prs)
        slide = prs.slides[before]
        add_transition(slide, transition, direction)
        add_animations(slide, effects)

    prs.save(OUT)
    print(f"saved {OUT} ({os.path.getsize(OUT)} bytes)")


if __name__ == "__main__":
    build()
