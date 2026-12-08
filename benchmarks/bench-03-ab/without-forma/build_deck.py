#!/usr/bin/env python3
"""
Benchmark 03 - Arm B (WITHOUT Forma).
Builds the 10-slide "Q4 Cloud Reliability & AI Platform Review" deck from
scratch with python-pptx and hand-authored OOXML for slide transitions and
entrance animations.

No Forma MCP / Forma CLI / @forma/sdk is used.

Usage:  python build_deck.py [--no-motion] [outfile]
"""

from __future__ import annotations

import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.oxml.ns import nsdecls, qn
from pptx.oxml import parse_xml
from pptx.util import Inches, Pt

# --------------------------------------------------------------------------
# Design tokens - clean light executive theme
# --------------------------------------------------------------------------
SW, SH = 13.333, 7.5           # 16:9 widescreen, inches
MX = 0.75                     # side margin
CONTENT_W = SW - 2 * MX       # 11.833

BG = "F7F8FA"                 # off-white canvas
CARD = "FFFFFF"
INK = "102A43"                # deep navy headings
BODY = "52606D"               # muted slate body
MUTED = "7B8794"
ACCENT = "2B6CB0"             # restrained cobalt
ACCENT_DARK = "1F4F85"
TINT = "EAF2FA"               # accent tint
TINT_GREEN = "EAF4EF"
GREEN = "2F7D5D"
BORDER = "E1E7EE"
RULE = "D9E2EC"
GHOST = "E8EEF5"
TAG_GRAY = "EDF0F3"

FONT = "Segoe UI"
SERIF = "Georgia"

SLIDE_COUNT = 10


def rgb(hexstr: str) -> RGBColor:
    return RGBColor.from_string(hexstr)


# --------------------------------------------------------------------------
# Shape helpers
# --------------------------------------------------------------------------
def set_bg(slide, color: str) -> None:
    bg = slide.background
    bg.fill.solid()
    bg.fill.fore_color.rgb = rgb(color)


def add_rect(slide, x, y, w, h, fill, line=None, line_w=0.75,
             shape=MSO_SHAPE.RECTANGLE, radius=None):
    s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    s.fill.solid()
    s.fill.fore_color.rgb = rgb(fill)
    if line:
        s.line.color.rgb = rgb(line)
        s.line.width = Pt(line_w)
    else:
        s.line.fill.background()
    s.shadow.inherit = False
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = radius
    return s


def add_text(slide, x, y, w, h, text, size=13, color=BODY, bold=False,
             italic=False, font=FONT, align=PP_ALIGN.LEFT,
             anchor=MSO_ANCHOR.TOP, line_spacing=None, space_after=0,
             spc=None, shrink=False):
    """Add a textbox. `text` is a string (\\n = new paragraph) or a list of
    (text, style-dict) tuples rendered as runs of one paragraph."""
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = tf.margin_right = 0
    tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor

    def style_run(run, overrides):
        st = dict(size=size, color=color, bold=bold, italic=italic,
                  font=font, spc=spc)
        st.update(overrides or {})
        run.font.size = Pt(st["size"])
        run.font.bold = st["bold"]
        run.font.italic = st["italic"]
        run.font.name = st["font"]
        run.font.color.rgb = rgb(st["color"])
        if st["spc"] is not None:
            run.font._rPr.set("spc", str(st["spc"]))

    if isinstance(text, list):           # single paragraph, multiple runs
        p = tf.paragraphs[0]
        p.alignment = align
        if line_spacing:
            p.line_spacing = line_spacing
        for chunk, overrides in text:
            r = p.add_run()
            r.text = chunk
            style_run(r, overrides)
    else:
        for i, line in enumerate(text.split("\n")):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align
            p.space_after = Pt(space_after)
            if line_spacing:
                p.line_spacing = line_spacing
            r = p.add_run()
            r.text = line
            style_run(r, None)
    return box


def add_rule(slide, x, y, w, color=RULE, h=0.012):
    return add_rect(slide, x, y, w, h, color)


def add_footer(slide, page: int) -> None:
    add_rule(slide, MX, 6.99, CONTENT_W, RULE)
    add_text(slide, MX, 7.1, 8.5, 0.22,
             "Nimbus Systems · Q4 Cloud Reliability & AI Platform Review",
             size=8, color=MUTED)
    add_text(slide, SW - MX - 1.3, 7.1, 1.3, 0.22, f"{page:02d} / {SLIDE_COUNT:02d}",
             size=8, color=MUTED, align=PP_ALIGN.RIGHT)


def add_header(slide, kicker: str, title: str):
    k = add_text(slide, MX, 0.5, CONTENT_W, 0.24, kicker, size=9, color=ACCENT,
                 bold=True, spc=180)
    t = add_text(slide, MX, 0.75, CONTENT_W, 0.62, title, size=27, color=INK,
                 bold=True)
    r = add_rect(slide, MX, 1.46, 0.7, 0.045, ACCENT)
    return k, t, r


def add_card(slide, x, y, w, h, fill=CARD, border=BORDER, radius=0.055):
    return add_rect(slide, x, y, w, h, fill, line=border,
                    shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=radius)


def add_pill(slide, x, y, w, h, text, fill, text_color, size=10, bold=True):
    p = add_rect(slide, x, y, w, h, fill, shape=MSO_SHAPE.ROUNDED_RECTANGLE,
                 radius=0.5)
    tf = p.text_frame
    tf.word_wrap = False
    tf.margin_left = tf.margin_right = Inches(0.08)
    tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    para = tf.paragraphs[0]
    para.alignment = PP_ALIGN.CENTER
    r = para.add_run()
    r.text = text
    r.font.size = Pt(size)
    r.font.bold = bold
    r.font.name = FONT
    r.font.color.rgb = rgb(text_color)
    return p


def pill_width(text: str, size=10, pad=0.34) -> float:
    # rough but generous metric for Segoe UI
    return pad + len(text) * (0.0655 if size == 10 else 0.072)


# --------------------------------------------------------------------------
# OOXML motion (transition + entrance animation timing tree)
# --------------------------------------------------------------------------
EFFECT_TMPL = """
<p:par>
  <p:cTn id="{eid}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="{node}">
    <p:stCondLst><p:cond delay="0"/></p:stCondLst>
    <p:childTnLst>
      <p:set>
        <p:cBhvr>
          <p:cTn id="{sid}" dur="1" fill="hold">
            <p:stCondLst><p:cond delay="0"/></p:stCondLst>
          </p:cTn>
          <p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl>
          <p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>
        </p:cBhvr>
        <p:to><p:strVal val="visible"/></p:to>
      </p:set>
      <p:animEffect transition="in" filter="fade">
        <p:cBhvr>
          <p:cTn id="{aid}" dur="450"/>
          <p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl>
        </p:cBhvr>
      </p:animEffect>
    </p:childTnLst>
  </p:cTn>
</p:par>"""

GROUP_TMPL = """
<p:par>
  <p:cTn id="{gid}" fill="hold">
    <p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>
    <p:childTnLst>
      <p:par>
        <p:cTn id="{mid}" fill="hold">
          <p:stCondLst><p:cond delay="0"/></p:stCondLst>
          <p:childTnLst>{effects}
          </p:childTnLst>
        </p:cTn>
      </p:par>
    </p:childTnLst>
  </p:cTn>
</p:par>"""

TIMING_TMPL = """
<p:timing {ns}><p:tnLst>
<p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>
<p:seq concurrent="1" nextAc="seek">
  <p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{groups}
  </p:childTnLst></p:cTn>
  <p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>
  <p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>
</p:seq>
</p:childTnLst></p:cTn></p:par>
</p:tnLst></p:timing>"""

TRANSITION_TMPL = '<p:transition {ns} spd="med"><p:fade/></p:transition>'


def add_motion(slide, steps) -> None:
    """steps: list of click groups; each group is a list of shapes that fade in
    together on one click."""
    sld = slide._element
    for tag in ("p:transition", "p:timing"):
        for el in sld.findall(qn(tag)):
            sld.remove(el)

    groups_xml = []
    next_id = 3
    for step in steps:
        gid, mid = next_id, next_id + 1
        next_id += 2
        effects = []
        for j, shape in enumerate(step):
            eid, sid, aid = next_id, next_id + 1, next_id + 2
            next_id += 3
            effects.append(EFFECT_TMPL.format(
                eid=eid, sid=sid, aid=aid, spid=shape.shape_id,
                node="clickEffect" if j == 0 else "withEffect"))
        groups_xml.append(GROUP_TMPL.format(gid=gid, mid=mid,
                                            effects="".join(effects)))

    timing = parse_xml(TIMING_TMPL.format(ns=nsdecls("p"),
                                         groups="".join(groups_xml)))
    transition = parse_xml(TRANSITION_TMPL.format(ns=nsdecls("p")))

    anchor = sld.find(qn("p:clrMapOvr"))
    if anchor is not None:
        anchor.addnext(timing)
        anchor.addnext(transition)
    else:  # pragma: no cover - every python-pptx slide has clrMapOvr
        sld.append(transition)
        sld.append(timing)


# --------------------------------------------------------------------------
# Slide builders - each returns (slide, steps)
# --------------------------------------------------------------------------
def slide_title(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)

    # brand mark
    add_rect(s, MX, 0.62, 0.16, 0.16, ACCENT)
    add_text(s, MX + 0.26, 0.58, 6.0, 0.26, "NIMBUS SYSTEMS", size=10,
             color=INK, bold=True, spc=220)

    kicker = add_text(s, MX, 1.95, 9.0, 0.26, "QUARTERLY EXECUTIVE REVIEW",
                      size=11, color=ACCENT, bold=True, spc=200)
    title = add_text(s, MX, 2.32, 10.9, 1.75,
                     "Q4 Cloud Reliability & AI Platform Review",
                     size=44, color=INK, bold=True, line_spacing=0.98)
    accent = add_rect(s, MX, 4.22, 1.5, 0.05, ACCENT)
    subtitle = add_text(s, MX, 4.48, 10.5, 0.4,
                        "Nimbus Systems · Infrastructure & Platform Engineering",
                        size=18, color=BODY)
    footer = add_text(s, MX, 4.98, 9.0, 0.3,
                      "Prepared for Executive Leadership · Q4 2026",
                      size=12, color=MUTED)

    # bottom meta strip
    add_rule(s, MX, 6.35, CONTENT_W, RULE)
    meta = []

    def meta_col(x, label, value):
        meta.append(add_text(s, x, 6.52, 3.2, 0.22, label, size=8, color=MUTED,
                             bold=True, spc=160))
        meta.append(add_text(s, x, 6.76, 3.6, 0.26, value, size=11, color=INK))

    meta_col(MX, "PREPARED FOR", "Executive Leadership")
    meta_col(MX + 3.9, "PERIOD", "Q4 2026")
    meta_col(MX + 7.8, "MEETING", "Platform & Infrastructure Review")

    steps = [[title], [accent, subtitle], [footer], meta]
    return s, steps


def slide_agenda(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "Agenda")
    add_footer(s, 2)

    rows = [
        ("01", "Q4 Reliability & Cost",
         "99.98% uptime and 28% unit-cost reduction"),
        ("02", "Architecture Migration",
         "Moving from legacy monolith to event mesh"),
        ("03", "2026 Rollout Roadmap",
         "Multi-region failover and AI copilot GA"),
        ("04", "Next Steps & Sign-Off",
         "Q1 budget and headcount priorities"),
    ]
    steps = []
    y = 1.88
    row_h = 1.13
    for i, (num, name, desc) in enumerate(rows):
        if i:
            add_rule(s, MX, y - 0.06, CONTENT_W, RULE)
        n = add_text(s, MX, y + 0.24, 0.6, 0.45, num, size=20, color=ACCENT,
                     bold=True)
        t = add_text(s, MX + 0.85, y + 0.24, 4.3, 0.4, name, size=17,
                     color=INK, bold=True)
        d = add_text(s, MX + 5.35, y + 0.27, 6.4, 0.35, desc, size=12.5,
                     color=BODY)
        steps.append([n, t, d])
        y += row_h
    return s, steps


def slide_divider(prs, page, part, title, quote, ghost):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, "F2F5F9")
    add_rect(s, 0, 0, 0.14, SH, ACCENT)
    add_text(s, 10.6, 0.9, 2.3, 5.6, ghost, size=300, color=GHOST,
             bold=True, font=SERIF, align=PP_ALIGN.RIGHT)
    add_footer(s, page)

    kicker = add_text(s, MX + 0.25, 2.15, 8.0, 0.26, part, size=12,
                      color=ACCENT, bold=True, spc=220)
    t = add_text(s, MX + 0.25, 2.52, 9.3, 1.65, title, size=36, color=INK,
                 bold=True, line_spacing=1.0)
    accent = add_rect(s, MX + 0.25, 4.4, 1.2, 0.05, ACCENT)
    q = add_text(s, MX + 0.25, 4.72, 9.0, 0.6, quote, size=20, color=BODY,
                 italic=True, font=SERIF)
    steps = [[kicker], [t], [accent, q]]
    return s, steps


def slide_kpis(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "Key Q4 Metrics")
    add_footer(s, 4)

    kpis = [
        ("99.98%", "Core API Availability", "+0.14% vs Q3"),
        ("42 ms", "P95 Gateway Latency", "-31% YoY"),
        ("$1.42M", "Quarterly Cloud Spend", "-28% per 1M req"),
        ("0", "Sev-1 Customer Outages", "Down from 3 in Q2"),
    ]
    positions = [(MX, 1.82), (MX + 6.0, 1.82), (MX, 4.22), (MX + 6.0, 4.22)]
    card_w, card_h = 5.83, 2.12
    steps = []
    for (value, label, delta), (x, y) in zip(kpis, positions):
        card = add_card(s, x, y, card_w, card_h)
        add_rect(s, x, y, 0.055, card_h, ACCENT)
        v = add_text(s, x + 0.42, y + 0.3, card_w - 0.8, 0.72, value, size=38,
                     color=INK, bold=True)
        l = add_text(s, x + 0.42, y + 1.06, card_w - 0.8, 0.32, label,
                     size=13, color=BODY)
        pw = pill_width(delta)
        p = add_pill(s, x + 0.42, y + 1.52, pw, 0.34, delta, TINT_GREEN, GREEN)
        steps.append([card, v, l, p])
    return s, steps


def slide_architecture(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "Architecture Split")
    add_footer(s, 5)

    columns = [
        ("CURRENT STATE", "Legacy Monolith", TAG_GRAY, BODY, MUTED,
         ["Shared PostgreSQL bottleneck", "18-minute deploy freezes",
          "Manual failover runbooks", "Tightly coupled billing worker"]),
        ("TARGET STATE", "Event-Driven Mesh", TINT, ACCENT, ACCENT,
         ["Isolated domain read-replicas", "< 90s zero-downtime rollouts",
          "Automated regional circuit breakers", "Async Kafka billing pipeline"]),
    ]
    steps = []
    for i, (tag, name, tag_fill, tag_color, bar, items) in enumerate(columns):
        x = MX + i * 6.0
        y = 1.82
        w, h = 5.83, 4.55
        shapes = [add_card(s, x, y, w, h)]
        shapes.append(add_rect(s, x, y, w, 0.06, bar))
        shapes.append(add_pill(s, x + 0.38, y + 0.36, 1.62, 0.3, tag,
                               tag_fill, tag_color, size=9))
        shapes.append(add_text(s, x + 0.38, y + 0.8, w - 0.76, 0.4, name,
                               size=19, color=INK, bold=True))
        shapes.append(add_rule(s, x + 0.38, y + 1.34, w - 0.76, RULE))
        iy = y + 1.62
        for item in items:
            shapes.append(add_rect(s, x + 0.4, iy + 0.09, 0.09, 0.09, bar))
            shapes.append(add_text(s, x + 0.68, iy - 0.02, w - 1.1, 0.5,
                                   item, size=13.5, color=BODY))
            iy += 0.7
        steps.append(shapes)
    return s, steps


def slide_comparison(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "Before vs After Migration")
    add_footer(s, 6)

    headers = ["Metric", "Legacy (Q1)", "Platform v2 (Q4)"]
    rows = [
        ("Deploy Frequency", "2x / week", "18x / day"),
        ("Mean Time to Recovery", "47 min", "4.5 min"),
        ("Cross-AZ Egress Cost", "$410k / qtr", "$165k / qtr"),
        ("Onboarding Time", "3 weeks", "2 days"),
    ]
    x, y, w = MX, 1.95, CONTENT_W
    col_w = [4.23, 3.8, 3.8]
    row_h = [0.58, 0.82, 0.82, 0.82, 0.82]
    gfx = s.shapes.add_table(5, 3, Inches(x), Inches(y), Inches(w),
                             Inches(sum(row_h)))
    table = gfx.table
    table.first_row = False
    table.horz_banding = False
    style_el = table._tbl.tblPr.find(qn("a:tableStyleId"))
    if style_el is not None:
        style_el.text = "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"
    for i, cw in enumerate(col_w):
        table.columns[i].width = Inches(cw)
    for i, rh in enumerate(row_h):
        table.rows[i].height = Inches(rh)

    def cell(r, c, text, size, bold, color, fill, align=PP_ALIGN.LEFT):
        cl = table.cell(r, c)
        cl.fill.solid()
        cl.fill.fore_color.rgb = rgb(fill)
        cl.margin_left = Inches(0.24)
        cl.margin_right = Inches(0.16)
        cl.margin_top = Inches(0.04)
        cl.margin_bottom = Inches(0.04)
        cl.vertical_anchor = MSO_ANCHOR.MIDDLE
        tf = cl.text_frame
        tf.word_wrap = True
        p = tf.paragraphs[0]
        p.alignment = align
        run = p.add_run()
        run.text = text
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.name = FONT
        run.font.color.rgb = rgb(color)

    for c, htxt in enumerate(headers):
        cell(0, c, htxt, 11.5, True, "FFFFFF", INK)
    for r, (metric, legacy, v2) in enumerate(rows, start=1):
        fill = CARD if r % 2 else "F2F5F9"
        cell(r, 0, metric, 12.5, True, INK, fill)
        cell(r, 1, legacy, 12.5, False, BODY, fill)
        cell(r, 2, v2, 12.5, True, ACCENT, fill)

    note = add_text(s, MX, 6.15, CONTENT_W, 0.3,
                    "Platform v2 figures measured across the Q4 production fleet; legacy figures from the Q1 baseline.",
                    size=9, color=MUTED)
    return s, [[gfx], [note]]


def slide_timeline(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "2026 Execution Timeline")
    add_footer(s, 7)

    milestones = [
        ("Jan 2026", "Multi-Region Active-Active",
         "EU-Central & US-East automated DNS steering"),
        ("Mar 2026", "AI Copilot Internal Beta",
         "Incident triage assistant in Slack & PagerDuty"),
        ("May 2026", "Zero-Trust Service Mesh",
         "mTLS enforced across 100% of internal RPCs"),
        ("Jul 2026", "Enterprise AI GA",
         "Customer-facing workflow automation launch"),
    ]
    line_y = 3.32
    add_rect(s, MX + 0.2, line_y, CONTENT_W - 0.4, 0.02, RULE)
    steps = []
    col_w = 2.75
    for i, (date, name, desc) in enumerate(milestones):
        x = MX + i * 3.02
        shapes = []
        shapes.append(add_pill(s, x, line_y - 0.62, 1.06, 0.34, date, TINT,
                               ACCENT, size=10))
        shapes.append(add_rect(s, x + 0.03, line_y - 0.07, 0.18, 0.18, ACCENT,
                               shape=MSO_SHAPE.OVAL))
        shapes.append(add_text(s, x, line_y + 0.28, col_w, 0.62, name, size=15,
                               color=INK, bold=True, line_spacing=0.95))
        shapes.append(add_text(s, x, line_y + 0.92, col_w, 0.8, desc, size=10.5,
                               color=BODY))
        steps.append(shapes)

    band = add_rect(s, MX, 5.45, CONTENT_W, 0.82, TINT,
                    shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12)
    label = add_text(s, MX + 0.35, 5.63, 1.4, 0.24, "HEADLINE", size=8.5,
                     color=ACCENT, bold=True, spc=160)
    text = add_text(s, MX + 0.35, 5.9, CONTENT_W - 0.7, 0.3,
                    "Multi-region failover and AI copilot GA are the two headline deliveries for 2026.",
                    size=11.5, color=INK)
    steps.append([band, label, text])
    return s, steps


def slide_copilot(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)
    add_header(s, "NIMBUS SYSTEMS · Q4 2026 REVIEW", "AI Copilot Pilot Results")
    add_footer(s, 9)

    columns = [
        ("Engineering Impact", ACCENT, TINT,
         [("64%", "faster incident triage drafts"),
          ("410+", "PR review summaries/week"),
          ("91%", "engineer satisfaction score"),
          ("Zero", "PII leaks in audit")]),
        ("Guardrails & Governance", GREEN, TINT_GREEN,
         [("", "Read-only production telemetry scope"),
          ("", "Deterministic JSON schema validation"),
          ("", "Full audit trail per tool call"),
          ("", "Human approval gate for rollbacks")]),
    ]
    steps = []
    for i, (name, bar, tag_fill, items) in enumerate(columns):
        x = MX + i * 6.0
        y = 1.82
        w, h = 5.83, 4.55
        shapes = [add_card(s, x, y, w, h)]
        shapes.append(add_rect(s, x, y, w, 0.06, bar))
        shapes.append(add_text(s, x + 0.38, y + 0.42, w - 0.76, 0.4, name,
                               size=19, color=INK, bold=True))
        shapes.append(add_rule(s, x + 0.38, y + 1.02, w - 0.76, RULE))
        iy = y + 1.32
        for value, label in items:
            shapes.append(add_rect(s, x + 0.4, iy + 0.14, 0.09, 0.09, bar))
            if value:
                shapes.append(add_text(
                    s, x + 0.68, iy, w - 1.1, 0.42,
                    [(value + "  ", dict(size=17, color=bar, bold=True)),
                     (label, dict(size=12.5, color=BODY))]))
            else:
                shapes.append(add_text(s, x + 0.68, iy + 0.03, w - 1.1, 0.42,
                                       label, size=12.5, color=BODY))
            iy += 0.76
        steps.append(shapes)
    return s, steps


def slide_closing(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    set_bg(s, BG)

    add_rect(s, MX, 0.62, 0.16, 0.16, ACCENT)
    add_text(s, MX + 0.26, 0.58, 6.0, 0.26, "NIMBUS SYSTEMS", size=10,
             color=INK, bold=True, spc=220)

    kicker = add_text(s, MX, 2.05, 8.0, 0.26, "DECISIONS REQUESTED", size=10,
                      color=ACCENT, bold=True, spc=200)
    title = add_text(s, MX, 2.42, 11.0, 1.0, "Ready for Q1 Sign-Off", size=46,
                     color=INK, bold=True)
    subtitle = add_text(s, MX, 3.55, 10.5, 0.45,
                        "Approve multi-region failover budget & 4 platform hires",
                        size=19, color=BODY)
    chips = []
    for i, txt in enumerate(["Multi-region failover budget", "4 platform hires"]):
        cw = pill_width(txt, size=11, pad=0.55)
        chips.append(add_pill(s, MX + i * 3.6, 4.35, cw, 0.44, txt, CARD,
                              INK, size=11, bold=False))

    add_rule(s, MX, 6.35, CONTENT_W, RULE)
    q_val = add_text(s, MX, 6.52, 7.5, 0.32, [
        ("Questions? ", dict(size=12, color=MUTED)),
        ("platform-eng@nimbussystems.example", dict(size=12, color=ACCENT, bold=True)),
    ])
    q_tail = add_text(s, SW - MX - 4.0, 6.6, 4.0, 0.28,
                      "Nimbus Systems · Infrastructure & Platform Engineering",
                      size=9, color=MUTED, align=PP_ALIGN.RIGHT)

    steps = [[title], [subtitle], chips, [q_val, q_tail]]
    return s, steps


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def build(outfile: Path, motion: bool = True) -> None:
    prs = Presentation()
    prs.slide_width = Inches(SW)
    prs.slide_height = Inches(SH)

    builders = [
        slide_title(prs),
        slide_agenda(prs),
        slide_divider(prs, 3, "SECTION 01",
                      "Part I — Reliability & Infrastructure Economics",
                      "“Resilience is cheaper than downtime.”", "I"),
        slide_kpis(prs),
        slide_architecture(prs),
        slide_comparison(prs),
        slide_timeline(prs),
        slide_divider(prs, 8, "SECTION 02",
                      "Part II — AI Copilot & Developer Velocity",
                      "From manual runbooks → autonomous root-cause drafts", "II"),
        slide_copilot(prs),
        slide_closing(prs),
    ]

    if motion:
        for slide, steps in builders:
            add_motion(slide, steps)

    outfile.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(outfile))
    print(f"wrote {outfile} ({outfile.stat().st_size} bytes, "
          f"{len(prs.slides.__iter__.__self__._sldIdLst)} slides)")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:]]
    motion = True
    if "--no-motion" in args:
        motion = False
        args.remove("--no-motion")
    out = Path(args[0]) if args else Path(__file__).with_name("deck.pptx")
    build(out, motion=motion)
