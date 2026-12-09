# Benchmark 05 v0.2 - Arm B (WITHOUT Forma): raw python-pptx baseline.
# Builds a 10-slide 16:9 editorial deck with native charts, glued connectors,
# vector icons, morph transition and eased entrance animations.
import copy, os, sys
from lxml import etree
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION, XL_MARKER_STYLE
from pptx.chart.data import CategoryChartData
from pptx.oxml.ns import qn

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "deck.pptx")

# ---------------------------------------------------------------- palette
BG      = RGBColor(0xFA, 0xF9, 0xF6)
WHITE   = RGBColor(0xFF, 0xFF, 0xFF)
INK     = RGBColor(0x11, 0x12, 0x14)
MUTED   = RGBColor(0x6B, 0x6A, 0x66)
HAIR    = RGBColor(0xE7, 0xE5, 0xDF)
CORAL   = RGBColor(0xE8, 0x4D, 0x37)
DEEP    = RGBColor(0xB9, 0x32, 0x20)
TINT    = RGBColor(0xFD, 0xF0, 0xEC)
TINT2   = RGBColor(0xF5, 0xF4, 0xEF)
GRID    = RGBColor(0xEE, 0xEC, 0xE6)
FONT = "Inter"

SW, SH = 13.333, 7.5
M = 0.62
CW = SW - 2 * M

prs = Presentation()
prs.slide_width = Inches(SW)
prs.slide_height = Inches(SH)
BLANK = prs.slide_layouts[6]
prs.core_properties.title = "ApexCloud v3.0: Autonomous Inference Platform"
prs.core_properties.author = "Benchmark 05 - without-forma baseline"
prs.core_properties.subject = "Board & VP Engineering Review - Dec 2026"

# ---------------------------------------------------------------- helpers
def slide_new(bg=BG):
    s = prs.slides.add_slide(BLANK)
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = bg
    return s

def _style(sh, fill, line, lw):
    sh.shadow.inherit = False
    if fill is None:
        sh.fill.background()
    else:
        sh.fill.solid(); sh.fill.fore_color.rgb = fill
    if line is None:
        sh.line.fill.background()
    else:
        sh.line.color.rgb = line; sh.line.width = Pt(lw)

def rect(slide, kind, x, y, w, h, fill=None, line=None, lw=1.0, adj=None, rot=None):
    sh = slide.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
    _style(sh, fill, line, lw)
    if adj is not None:
        try: sh.adjustments[0] = adj
        except Exception: pass
    if rot is not None: sh.rotation = rot
    return sh

def line(slide, x1, y1, x2, y2, color=INK, lw=1.0, dash=None, arrow=False):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.shadow.inherit = False
    c.line.color.rgb = color; c.line.width = Pt(lw)
    if dash: c.line.dash_style = dash
    if arrow:
        ln = c.line._get_or_add_ln()
        tail = etree.SubElement(ln, qn('a:tailEnd'))
        tail.set('type', 'triangle'); tail.set('w', 'med'); tail.set('len', 'med')
    return c

def _run(p, text, size, color, bold, italic, font, spc=None):
    r = p.add_run(); r.text = text
    f = r.font
    f.name = font; f.size = Pt(size); f.bold = bold; f.italic = italic
    f.color.rgb = color
    if spc is not None:
        f._rPr.set('spc', str(int(spc * 100)))
    return r

def text(slide, x, y, w, h, content, size=12, color=INK, bold=False, italic=False,
         align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spc=None, line_spacing=None,
         space_after=0, font=FONT, wrap=True, margins=(0, 0, 0, 0)):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = wrap
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.vertical_anchor = anchor
    tf.margin_left, tf.margin_right, tf.margin_top, tf.margin_bottom = [Inches(v) for v in margins]
    paras = content if isinstance(content, list) else [content]
    for i, para in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        if line_spacing: p.line_spacing = line_spacing
        if space_after: p.space_after = Pt(space_after)
        runs = para if isinstance(para, list) else [(para, {})]
        for txt, opt in runs:
            _run(p, txt, opt.get('size', size), opt.get('color', color),
                 opt.get('bold', bold), opt.get('italic', italic),
                 opt.get('font', font), opt.get('spc', spc))
    return tb

def card(slide, x, y, w, h, fill=WHITE, border=HAIR, lw=0.75, radius=0.06):
    return rect(slide, MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h, fill=fill, line=border, lw=lw, adj=radius)

def header(slide, eyebrow, title, subtitle, page, total=10):
    text(slide, M, 0.44, CW, 0.24, eyebrow, size=9, color=CORAL, bold=True, spc=1.6)
    text(slide, M, 0.64, CW, 0.58, title, size=29, color=INK, bold=True, line_spacing=0.95)
    text(slide, M, 1.22, CW, 0.3, subtitle, size=11.5, color=MUTED)
    footer(slide, page, total)

def footer(slide, page, total=10):
    line(slide, M, 7.06, SW - M, 7.06, color=HAIR, lw=0.75)
    text(slide, M, 7.12, 7.5, 0.2, "ApexCloud v3.0  ·  Board & VP Engineering Review  ·  Dec 2026", size=7.5, color=MUTED)
    text(slide, SW - M - 1.2, 7.12, 1.2, 0.2, f"{page:02d} / {total}", size=7.5, color=MUTED, align=PP_ALIGN.RIGHT)

# ---------------------------------------------------------------- icons (all vector shapes)
def icon(slide, name, x, y, s, color=INK, accent=CORAL, lw=1.4):
    u = s
    def E(v): return x + v * u
    def F(v): return y + v * u
    def o(kind, a, b, c, d, fill=None, ln=color, w=lw, adj=None, rot=None):
        return rect(slide, kind, E(a), F(b), c * u, d * u, fill=fill, line=ln, lw=w, adj=adj, rot=rot)
    def ln(a, b, c, d, col=color, w=lw):
        return line(slide, E(a), F(b), E(c), F(d), color=col, lw=w)

    if name == 'gauge':
        o(MSO_SHAPE.OVAL, .06, .12, .88, .88)
        ln(.5, .56, .73, .30, accent, lw * 1.6)
        o(MSO_SHAPE.OVAL, .44, .50, .12, .12, fill=accent, ln=accent)
        ln(.16, .46, .24, .40); ln(.76, .38, .84, .44); ln(.5, .1, .5, .18)
    elif name == 'chip':
        o(MSO_SHAPE.ROUNDED_RECTANGLE, .14, .14, .72, .72, adj=.18)
        o(MSO_SHAPE.RECTANGLE, .34, .34, .32, .32, ln=accent, w=lw * 1.4)
        for v in (.3, .5, .7):
            ln(v, .02, v, .14); ln(v, .86, v, .98)
        ln(.02, .3, .14, .3); ln(.02, .5, .14, .5); ln(.02, .7, .14, .7)
        ln(.86, .3, .98, .3); ln(.86, .5, .98, .5); ln(.86, .7, .98, .7)
    elif name == 'trend':
        ln(.08, .76, .34, .46); ln(.34, .46, .6, .6); ln(.6, .6, .88, .26)
        o(MSO_SHAPE.ISOSCELES_TRIANGLE, .74, .12, .2, .2, fill=accent, ln=accent, rot=90)
    elif name == 'globe':
        o(MSO_SHAPE.OVAL, .06, .06, .88, .88)
        ln(.06, .5, .94, .5)
        o(MSO_SHAPE.OVAL, .32, .06, .36, .88)
    elif name == 'layers':
        o(MSO_SHAPE.ROUNDED_RECTANGLE, .16, .14, .68, .22, adj=.2)
        o(MSO_SHAPE.ROUNDED_RECTANGLE, .08, .39, .84, .22, adj=.2, ln=accent, w=lw * 1.5)
        o(MSO_SHAPE.ROUNDED_RECTANGLE, .16, .64, .68, .22, adj=.2)
    elif name == 'cube':
        o(MSO_SHAPE.CUBE, .1, .1, .8, .8, adj=.22)
    elif name == 'pulse':
        pts = [(.02, .55), (.24, .55), (.34, .3), (.5, .78), (.62, .44), (.72, .55), (.98, .55)]
        for (a, b), (c, d) in zip(pts, pts[1:]):
            ln(a, b, c, d, accent if (a, b) == (.34, .3) else color, lw * 1.4)
    elif name == 'tray':
        o(MSO_SHAPE.DOWN_ARROW, .33, .04, .34, .48, fill=accent, ln=accent)
        ln(.12, .66, .12, .84); ln(.12, .84, .88, .84); ln(.88, .84, .88, .66)
    elif name == 'stack':
        o(MSO_SHAPE.RECTANGLE, .1, .1, .5, .5)
        o(MSO_SHAPE.RECTANGLE, .25, .25, .5, .5)
        o(MSO_SHAPE.RECTANGLE, .4, .4, .5, .5, ln=accent, w=lw * 1.4)
    elif name == 'play':
        o(MSO_SHAPE.OVAL, .05, .05, .9, .9)
        o(MSO_SHAPE.ISOSCELES_TRIANGLE, .34, .3, .34, .4, fill=accent, ln=accent, rot=90)
    elif name == 'check':
        o(MSO_SHAPE.OVAL, .05, .05, .9, .9)
        ln(.25, .53, .43, .71, accent, lw * 1.8); ln(.43, .71, .76, .32, accent, lw * 1.8)
    elif name == 'hexhub':
        o(MSO_SHAPE.HEXAGON, .05, .05, .9, .9)
        o(MSO_SHAPE.OVAL, .38, .38, .24, .24, fill=accent, ln=accent)
    elif name == 'flame':
        o(MSO_SHAPE.TEAR, .16, .1, .68, .78, rot=45, ln=accent, w=lw * 1.5)
        o(MSO_SHAPE.OVAL, .38, .52, .22, .22, fill=accent, ln=accent)
    elif name == 'bolt':
        o(MSO_SHAPE.LIGHTNING_BOLT, .26, .05, .5, .9, fill=accent, ln=accent)
    elif name == 'wheel':
        o(MSO_SHAPE.OVAL, .06, .06, .88, .88)
        import math
        for k in range(6):
            a = math.pi / 3 * k
            ln(.5, .5, .5 + .4 * math.cos(a), .5 + .4 * math.sin(a))
        o(MSO_SHAPE.OVAL, .42, .42, .16, .16, fill=accent, ln=accent)
    elif name == 'signal':
        o(MSO_SHAPE.OVAL, .12, .68, .12, .12, fill=accent, ln=accent)
        o(MSO_SHAPE.OVAL, .33, .5, .18, .18, ln=accent, w=lw * 1.4)
        o(MSO_SHAPE.OVAL, .58, .28, .26, .26, ln=accent, w=lw * 1.4)
        ln(.1, .9, .9, .9, color, lw)
    elif name == 'lock':
        o(MSO_SHAPE.ROUNDED_RECTANGLE, .2, .44, .6, .44, adj=.18)
        ln(.32, .44, .32, .28); ln(.32, .28, .68, .28); ln(.68, .28, .68, .44)
        o(MSO_SHAPE.OVAL, .45, .58, .1, .1, fill=accent, ln=accent)
    elif name == 'doc':
        o(MSO_SHAPE.RECTANGLE, .2, .06, .6, .88, adj=None)
        ln(.34, .3, .66, .3); ln(.34, .46, .66, .46); ln(.34, .62, .56, .62, accent, lw * 1.5)
    else:
        o(MSO_SHAPE.OVAL, .1, .1, .8, .8)

def icon_chip(slide, name, x, y, d=0.46, fill=TINT):
    rect(slide, MSO_SHAPE.OVAL, x, y, d, d, fill=fill, line=None)
    icon(slide, name, x + d * 0.22, y + d * 0.22, d * 0.56)

# ---------------------------------------------------------------- glued connectors
def anchor(sh, idx):
    x, y, w, h = sh.left / 914400, sh.top / 914400, sh.width / 914400, sh.height / 914400
    return {0: (x + w / 2, y), 1: (x, y + h / 2), 2: (x + w / 2, y + h),
            3: (x + w, y + h / 2)}[idx]

def glued(slide, src, s_idx, dst, d_idx, color=INK, lw=1.25, arrow=True, dash=None):
    x1, y1 = anchor(src, s_idx); x2, y2 = anchor(dst, d_idx)
    c = line(slide, x1, y1, x2, y2, color=color, lw=lw, arrow=arrow, dash=dash)
    cxn = c._element.nvCxnSpPr.cNvCxnSpPr
    st = etree.SubElement(cxn, qn('a:stCxn')); st.set('id', str(src.shape_id)); st.set('idx', str(s_idx))
    en = etree.SubElement(cxn, qn('a:endCxn')); en.set('id', str(dst.shape_id)); en.set('idx', str(d_idx))
    return c

# ---------------------------------------------------------------- OOXML: transitions + timing
P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
P159_NS = 'http://schemas.microsoft.com/office/powerpoint/2015/09/main'
P14_NS = 'http://schemas.microsoft.com/office/powerpoint/2010/main'

def add_transition(slide, kind='fade', direction='l'):
    sld = slide._element
    if kind == 'morph':
        xml = (f'<mc:AlternateContent xmlns:mc="{MC_NS}">'
               f'<mc:Choice xmlns:p159="{P159_NS}" Requires="p159">'
               f'<p:transition xmlns:p="{P_NS}" xmlns:p14="{P14_NS}" spd="slow" p14:dur="1800">'
               f'<p159:morph option="byObject"/></p:transition></mc:Choice>'
               f'<mc:Fallback><p:transition xmlns:p="{P_NS}" xmlns:p14="{P14_NS}" spd="slow" p14:dur="1800">'
               f'<p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')
    elif kind == 'wipe':
        xml = f'<p:transition xmlns:p="{P_NS}" spd="med"><p:wipe dir="{direction}"/></p:transition>'
    else:
        xml = f'<p:transition xmlns:p="{P_NS}" spd="med"><p:fade/></p:transition>'
    el = etree.fromstring(xml)
    clr = sld.find(qn('p:clrMapOvr'))
    if clr is not None:
        clr.addnext(el)
    else:
        sld.append(el)

def add_timing(slide, specs, base_delay=0):
    """specs: list of (shape, delay_ms, duration_ms) - staggered fade-in with deceleration."""
    effs, blds = [], []
    for i, (sh, delay, dur) in enumerate(specs):
        spid = sh.shape_id
        e, s_, a_ = 5 + i * 3, 6 + i * 3, 7 + i * 3
        node = 'clickEffect' if i == 0 else 'withEffect'
        d = delay if i else 0
        effs.append(
            f'<p:par><p:cTn id="{e}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="{node}">'
            f'<p:stCondLst><p:cond delay="{d}"/></p:stCondLst><p:childTnLst>'
            f'<p:set><p:cBhvr><p:cTn id="{s_}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>'
            f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>'
            f'</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>'
            f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{a_}" dur="{dur}" decel="25000"/>'
            f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cBhvr></p:animEffect>'
            f'</p:childTnLst></p:cTn></p:par>')
        blds.append(f'<p:bldP spid="{spid}" grpId="0" animBg="1"/>')
    xml = (f'<p:timing xmlns:p="{P_NS}" xmlns:a="{A_NS}"><p:tnLst><p:par>'
           f'<p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
           f'<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
           f'<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>'
           f'<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
           f'{"".join(effs)}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'
           f'</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
           f'<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>'
           f'</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst>{"".join(blds)}</p:bldLst></p:timing>')
    slide._element.append(etree.fromstring(xml))

def finish(slide, transition='fade', anims=None):
    add_transition(slide, transition)
    if anims:
        add_timing(slide, anims)

# ================================================================ SLIDE 1 - Cover
s = slide_new()
rect(s, MSO_SHAPE.RECTANGLE, M, 0.6, 0.14, 0.14, fill=CORAL, line=None)
text(s, M + 0.24, 0.54, 4, 0.26, "APEXCLOUD", size=10, bold=True, spc=2.2)
text(s, 4.6, 0.56, SW - 4.6 - M, 0.24, "CONFIDENTIAL  ·  BOARD REVIEW", size=8, color=MUTED, align=PP_ALIGN.RIGHT, spc=1.4)

text(s, M, 2.28, 11.5, 1.0, "ApexCloud v3.0", size=54, bold=True, line_spacing=0.95)
text(s, M, 3.34, 10.4, 0.55, "Sub-40ms Distributed Inference & Deterministic Governance", size=18, color=MUTED)
rect(s, MSO_SHAPE.RECTANGLE, M, 4.18, 1.15, 0.05, fill=CORAL, line=None)

line(s, M, 5.5, SW - M, 5.5, color=HAIR, lw=0.75)
meta = [("AUDIENCE", "Board & VP Engineering"), ("DATE", "December 2026"), ("DOCUMENT", "Platform launch & architecture")]
for i, (k, v) in enumerate(meta):
    x = M + i * 4.0
    text(s, x, 5.72, 3.4, 0.2, k, size=7.5, color=CORAL, bold=True, spc=1.6)
    text(s, x, 5.96, 3.4, 0.26, v, size=11, color=INK)

text(s, M, 6.78, 7.5, 0.24, "Board & VP Engineering Review · Dec 2026", size=9.5, color=MUTED)
text(s, SW - M - 1.2, 6.78, 1.2, 0.24, "01 / 10", size=9.5, color=MUTED, align=PP_ALIGN.RIGHT)
finish(s, 'fade', [(s.shapes[-1], 0, 500)])

# ================================================================ SLIDE 2 - Bento grid + bar chart
s = slide_new()
header(s, "PERFORMANCE SNAPSHOT", "Momentum at a glance",
       "Three numbers that define the year  ·  measured on the production fleet", 2)
kpis = [
    ("gauge", "P99 LATENCY", "38ms", "-64% YoY", "down from 106ms"),
    ("chip",  "GPU UTILIZATION", "86%", "+29 pts", "continuous batching"),
    ("trend", "ANNUALIZED ARR", "$14.8M", "+112% YoY", "net retention 138%"),
]
kw = (CW - 0.4) / 3
anims = []
for i, (ic, label, val, delta, sub) in enumerate(kpis):
    x = M + i * (kw + 0.2)
    c = card(s, x, 1.75, kw, 1.72)
    icon_chip(s, ic, x + 0.3, 1.99, 0.46)
    text(s, x + 0.92, 2.0, kw - 1.15, 0.22, label, size=8.5, color=MUTED, bold=True, spc=1.2)
    text(s, x + 0.3, 2.46, kw - 0.6, 0.52, val, size=27, bold=True)
    text(s, x + 0.3, 2.99, kw - 0.6, 0.24, [[(delta, {'color': CORAL, 'bold': True}), ("  " + sub, {'color': MUTED, 'size': 8.5})]], size=9.5)
    anims.append((c, 120 + i * 120, 450))

wide = card(s, M, 3.63, CW, 2.98)
text(s, M + 0.3, 3.83, 6.0, 0.26, "Inference Volume (B tokens)", size=12, bold=True)
text(s, SW - M - 4.1, 3.85, 3.8, 0.22, "Quarterly tokens served  ·  6.3× across the year", size=8.5, color=MUTED, align=PP_ALIGN.RIGHT)

cd = CategoryChartData()
cd.categories = ["Q1", "Q2", "Q3", "Q4"]
cd.add_series("Inference Volume (B tokens)", (1.8, 3.4, 6.1, 11.4))
chart = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(M + 0.25), Inches(4.18), Inches(CW - 0.5), Inches(2.28), cd).chart
chart.has_title = False; chart.has_legend = False
chart.font.name = FONT; chart.font.size = Pt(9); chart.font.color.rgb = MUTED
chart.format.fill.background()
plot = chart.plots[0]; plot.gap_width = 62
ser = plot.series[0]
ser.format.fill.solid(); ser.format.fill.fore_color.rgb = CORAL
ser.format.line.fill.background()
plot.has_data_labels = True
dl = plot.data_labels
dl.font.size = Pt(10); dl.font.bold = True; dl.font.color.rgb = INK; dl.font.name = FONT
dl.position = XL_LABEL_POSITION.OUTSIDE_END
ca = chart.category_axis
ca.format.line.color.rgb = HAIR; ca.has_major_gridlines = False
ca.tick_labels.font.size = Pt(9); ca.tick_labels.font.color.rgb = MUTED; ca.tick_labels.font.name = FONT
va = chart.value_axis
va.minimum_scale = 0; va.maximum_scale = 13; va.major_unit = 3
va.has_major_gridlines = True
va.major_gridlines.format.line.color.rgb = GRID
va.format.line.fill.background()
va.tick_labels.font.size = Pt(8); va.tick_labels.font.color.rgb = MUTED; va.tick_labels.font.name = FONT
anims += [(wide, 480, 500), (chart, 600, 550)]
finish(s, 'fade', anims)

# ================================================================ SLIDE 3 - Architecture
s = slide_new()
header(s, "PLATFORM ARCHITECTURE", "Deterministic by design",
       "Edge → scheduler → engine, with telemetry on the same signed path  ·  every hop traced", 3)
# column labels
for x, lab in [(0.9, "EDGE"), (4.62, "SCHEDULING"), (8.3, "COMPUTE  /  OBSERVABILITY")]:
    text(s, x, 1.95, 3.6, 0.2, lab, size=7.5, color=MUTED, bold=True, spc=1.6)

edge = card(s, 0.9, 2.5, 2.7, 1.5)
edge.name = "!!edge-router"
icon_chip(s, 'globe', 1.15, 2.75, 0.44)
text(s, 1.7, 2.72, 1.7, 0.26, "Edge Router", size=13, bold=True)
text(s, 1.7, 3.0, 1.75, 0.6, "Anycast ingress · 12 regions · TLS termination", size=8.5, color=MUTED, line_spacing=1.1)
text(s, 1.15, 3.55, 2.2, 0.2, "38ms P99", size=8.5, color=CORAL, bold=True)

sched = card(s, 4.55, 2.22, 2.95, 2.05, fill=WHITE, border=CORAL, lw=1.5)
sched.name = "!!warm-scheduler"
rect(s, MSO_SHAPE.RECTANGLE, 4.55, 2.22, 2.95, 0.07, fill=CORAL, line=None)
icon_chip(s, 'layers', 4.8, 2.52, 0.44)
text(s, 5.35, 2.48, 1.9, 0.26, "Warm Scheduler", size=13, bold=True)
text(s, 5.35, 2.76, 1.95, 0.6, "Predictive batching · session affinity", size=8.5, color=MUTED, line_spacing=1.1)
text(s, 4.8, 3.35, 2.4, 0.22, "HOT PATH", size=7.5, color=CORAL, bold=True, spc=1.4)
text(s, 4.8, 3.62, 2.45, 0.4, "0 cold starts at 38ms P99", size=9.5, bold=True)

tensor = card(s, 8.3, 2.05, 3.5, 1.42)
tensor.name = "!!tensor-engine"
icon_chip(s, 'cube', 8.55, 2.28, 0.42)
text(s, 9.1, 2.25, 2.5, 0.26, "Tensor Engine", size=13, bold=True)
text(s, 9.1, 2.53, 2.5, 0.6, "Paged attention · FP8 kernels · 86% GPU util", size=8.5, color=MUTED, line_spacing=1.1)

tel = card(s, 8.3, 3.62, 3.5, 1.42)
tel.name = "!!telemetry-store"
icon_chip(s, 'pulse', 8.55, 3.85, 0.42)
text(s, 9.1, 3.82, 2.5, 0.26, "Telemetry Store", size=13, bold=True)
text(s, 9.1, 4.1, 2.5, 0.6, "OpenTelemetry native · 100% trace capture", size=8.5, color=MUTED, line_spacing=1.1)

c1 = glued(s, edge, 3, sched, 1)
c2 = glued(s, sched, 3, tensor, 1)
c3 = glued(s, sched, 3, tel, 1, dash=None)

# legend
line(s, M, 5.85, SW - M, 5.85, color=HAIR, lw=0.75)
leg = [("Request path", INK, False), ("Signed telemetry", CORAL, True), ("Glued connectors · 3 hops", MUTED, False)]
for i, (lab, col, dashed) in enumerate(leg):
    x = M + i * 4.0
    line(s, x, 6.15, x + 0.4, 6.15, color=col, lw=1.5, dash=(3 if dashed else None))
    text(s, x + 0.52, 6.05, 3.3, 0.22, lab, size=9, color=MUTED)
anims = [(s.shapes[4], 0, 450), (edge, 150, 450), (sched, 300, 500), (tensor, 450, 450), (tel, 550, 450)]
finish(s, 'fade', anims)

# ================================================================ SLIDE 4 - Morph focus
s = slide_new()
header(s, "MORPH FOCUS  ·  04", "Zero-Cold-Start Routing",
       "Zooming into Edge Router and Warm Scheduler from the architecture view  ·  morph transition", 4)

edge4 = card(s, 0.62, 2.35, 4.1, 1.95)
edge4.name = "!!edge-router"
icon_chip(s, 'globe', 0.92, 2.62, 0.5)
text(s, 1.55, 2.6, 2.9, 0.3, "Edge Router", size=16, bold=True)
text(s, 1.55, 2.95, 2.9, 0.7, "Anycast ingress across 12 regions, terminating TLS at the edge.", size=9.5, color=MUTED, line_spacing=1.12)
text(s, 0.92, 3.62, 3.4, 0.22, "38ms P99  ·  0 cold starts", size=10, color=CORAL, bold=True)

sched4 = card(s, 5.15, 2.35, 7.0, 2.5, border=CORAL, lw=1.5)
sched4.name = "!!warm-scheduler"
rect(s, MSO_SHAPE.RECTANGLE, 5.15, 2.35, 7.0, 0.08, fill=CORAL, line=None)
icon_chip(s, 'layers', 5.45, 2.65, 0.5)
text(s, 6.1, 2.62, 3.0, 0.3, "Warm Scheduler", size=16, bold=True)
text(s, 6.1, 2.97, 5.7, 0.5, "Route tables are pre-warmed and keyed by session affinity, so every request lands on a hot worker.", size=9.5, color=MUTED, line_spacing=1.12)
text(s, 5.45, 3.55, 6.3, 0.22, "HOT PATH  ·  PREDICTIVE BATCHING", size=7.5, color=CORAL, bold=True, spc=1.4)
text(s, 5.45, 3.85, 6.3, 0.5, "0 cold starts  ·  38ms P99  ·  86% GPU utilization", size=12, bold=True)

link = glued(s, edge4, 3, sched4, 1, color=CORAL, lw=1.75)
link.name = "!!route-link"

# detail strip
line(s, M, 5.28, SW - M, 5.28, color=HAIR, lw=0.75)
details = [("01", "Pre-warm", "Route tables replicated before traffic shifts."),
           ("02", "Affinity", "Session keys pin requests to hot workers."),
           ("03", "Verify", "Signed spans confirm zero cold starts.")]
dw = (CW - 0.5) / 3
for i, (n, t, d) in enumerate(details):
    x = M + i * (dw + 0.25)
    text(s, x, 5.5, 0.5, 0.22, n, size=8, color=CORAL, bold=True)
    text(s, x, 5.72, dw, 0.26, t, size=12, bold=True)
    text(s, x, 6.0, dw, 0.4, d, size=9, color=MUTED)
s.notes_slide.notes_text_frame.text = ("LOCKED SLIDE · lockedByHuman = true (Forma metadata; raw PPTX has no lock flag). "
                                      "Morph transition from slide 3 matches shapes named !!edge-router and !!warm-scheduler.")
anims = [(edge4, 0, 500), (sched4, 150, 500), (link, 300, 400)]
finish(s, 'morph', anims)

# ================================================================ SLIDE 5 - Chevron pipeline
s = slide_new()
header(s, "REQUEST LIFECYCLE", "Four stages, one deterministic path",
       "Ingest → Batch → Execute → Verify  ·  every stage emits a signed checkpoint", 5)
steps = [("Ingest", "tray", "Validate, authenticate and enrich every request at the edge."),
         ("Batch", "stack", "Group by shape and deadline; continuous batching."),
         ("Execute", "play", "Run on warm workers with paged attention."),
         ("Verify", "check", "Check outputs, log spans and seal the trace.")]
cw = (CW - 0.24) / 4
for i, (name, ic, desc) in enumerate(steps):
    x = M + i * (cw + 0.08)
    ch = rect(s, MSO_SHAPE.CHEVRON, x, 1.9, cw, 1.05,
              fill=(CORAL if i == 3 else WHITE), line=(CORAL if i == 3 else HAIR), lw=1.0, adj=0.28)
    text(s, x + 0.22, 2.13, cw - 0.5, 0.22, f"0{i + 1}", size=8, color=(WHITE if i == 3 else CORAL), bold=True, spc=1.2)
    text(s, x + 0.22, 2.34, cw - 0.5, 0.3, name, size=14, bold=True, color=(WHITE if i == 3 else INK))
    card(s, x, 3.25, cw, 2.55)
    icon_chip(s, ic, x + 0.28, 3.5, 0.5)
    text(s, x + 0.28, 4.2, cw - 0.56, 0.3, name, size=13, bold=True)
    text(s, x + 0.28, 4.52, cw - 0.56, 1.0, desc, size=9.5, color=MUTED, line_spacing=1.15)
    # small stage connector between chevrons
    if i < 3:
        line(s, x + cw + 0.01, 2.42, x + cw + 0.07, 2.42, color=CORAL, lw=1.25)
text(s, M, 6.1, CW, 0.24, "Every checkpoint is replayable  ·  deterministic by construction", size=9, color=MUTED)
anims = []
for i in range(4):
    anims.append((s.shapes[3 + i * 5], 0 if i == 0 else 120 * i, 400))
finish(s, 'wipe', anims)

# ================================================================ SLIDE 6 - Hub and spoke
s = slide_new()
header(s, "ECOSYSTEM", "Built on the stack you already run",
       "ApexCloud Core integrates natively with four production ecosystems", 6)
hub = rect(s, MSO_SHAPE.OVAL, 5.567, 2.9, 2.2, 2.2, fill=CORAL, line=None)
text(s, 5.75, 3.62, 1.85, 0.3, "ApexCloud", size=15, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
text(s, 5.75, 3.94, 1.85, 0.3, "Core", size=15, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
text(s, 5.75, 4.26, 1.85, 0.22, "v3.0  ·  inference OS", size=7.5, color=WHITE, align=PP_ALIGN.CENTER, spc=0.6)
spokes = [("PyTorch", "flame", "Training & fine-tuning", 0.62, 2.3, 3),
          ("vLLM", "bolt", "Paged attention serving", 9.13, 2.3, 1),
          ("Kubernetes", "wheel", "Elastic scheduling", 0.62, 4.95, 3),
          ("OpenTelemetry", "signal", "Traces, metrics & logs", 9.13, 4.95, 1)]
for name, ic, sub, x, y, side in spokes:
    c = card(s, x, y, 3.2, 1.15)
    icon(s, ic, x + 0.22, y + 0.3, 0.42)
    text(s, x + 0.78, y + 0.22, 2.2, 0.26, name, size=12, bold=True)
    text(s, x + 0.78, y + 0.5, 2.25, 0.4, sub, size=8.5, color=MUTED, line_spacing=1.05)
    if side == 3:
        glued(s, hub, 1, c, 3)
    else:
        glued(s, hub, 3, c, 1)
anims = [(hub, 0, 500), (s.shapes[3], 150, 400), (s.shapes[6], 250, 400), (s.shapes[9], 350, 400), (s.shapes[12], 450, 400)]
finish(s, 'fade', anims)

# ================================================================ SLIDE 7 - Two-column comparison
s = slide_new()
header(s, "OPERATIONAL RISK", "What the legacy stack costs you",
       "Same workload, two operating models  ·  five differences that compound", 7)
left = card(s, M, 1.75, 5.92, 4.8)
right = card(s, 6.79, 1.75, 5.92, 4.8)
rect(s, MSO_SHAPE.RECTANGLE, 6.79, 1.75, 5.92, 0.08, fill=CORAL, line=None)
text(s, M + 0.32, 2.0, 4.6, 0.26, "Legacy Inference Stack", size=15, bold=True)
text(s, M + 0.32, 2.32, 2.0, 0.2, "STATUS QUO", size=7.5, color=MUTED, bold=True, spc=1.4)
text(s, 7.11, 2.0, 4.6, 0.26, "ApexCloud v3.0", size=15, bold=True)
text(s, 7.11, 2.32, 2.0, 0.2, "RECOMMENDED", size=7.5, color=CORAL, bold=True, spc=1.4)
lb = ["Cold starts of 4.2s on every scale event",
      "GPU islands at 57% average utilization",
      "Manual capacity reviews every sprint",
      "Sampled logs; incidents replayed by hand",
      "Per-token cost 2.8× the v3.0 baseline"]
rb = ["38ms P99 routing with pre-warmed pools",
      "86% GPU utilization via continuous batching",
      "Autoscaling on queue depth and SLO burn",
      "100% trace capture with deterministic replay",
      "$0.86 per 1M tokens at current mix"]
for i, (a, b) in enumerate(zip(lb, rb)):
    y = 2.78 + i * 0.7
    text(s, M + 0.32, y, 0.3, 0.24, "—", size=11, color=MUTED)
    text(s, M + 0.62, y - 0.02, 4.9, 0.5, a, size=11, color=INK)
    text(s, 7.11, y, 0.3, 0.24, "→", size=11, color=CORAL)
    text(s, 7.41, y - 0.02, 4.9, 0.5, b, size=11, color=INK)
text(s, M, 6.75, CW, 0.2, "Read: 2026 production telemetry  ·  cost normalized to a 70B-class workload", size=8, color=MUTED)
anims = [(left, 0, 450), (right, 150, 450)]
finish(s, 'fade', anims)

# ================================================================ SLIDE 8 - Compliance matrix
s = slide_new()
header(s, "SECURITY & COMPLIANCE", "Governance you can audit",
       "Legacy cluster vs ApexCloud v3.0  ·  four criteria that matter to the board", 8)
rows = [("Criteria", "Legacy Cluster", "ApexCloud v3.0"),
        ("Cold Start", "4.2s (model load)", "38ms (warm pool)"),
        ("Tenant Isolation", "Shared namespace", "Per-tenant sandbox"),
        ("Audit Trail", "Sampled logs", "Deterministic replay"),
        ("Cost / 1M Tok", "$2.40", "$0.86")]
colw = [3.3, 4.2, 4.59]
gf = s.shapes.add_table(5, 3, Inches(M), Inches(1.85), Inches(CW), Inches(3.55))
table = gf.table
table.first_row = False; table.horz_banding = False
for i, w in enumerate(colw):
    table.columns[i].width = Inches(w)
heights = [0.62, 0.73, 0.73, 0.73, 0.73]
for i, h in enumerate(heights):
    table.rows[i].height = Inches(h)

def cell_fmt(cell, txt, size=11, bold=False, color=INK, fill=WHITE, align=PP_ALIGN.LEFT, border=HAIR):
    cell.fill.solid(); cell.fill.fore_color.rgb = fill
    cell.margin_left = Inches(0.16); cell.margin_right = Inches(0.12)
    cell.margin_top = Inches(0.06); cell.margin_bottom = Inches(0.06)
    cell.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf = cell.text_frame; tf.word_wrap = True
    p = tf.paragraphs[0]; p.alignment = align
    for r in list(p.runs):
        r._r.getparent().remove(r._r)
    run = p.add_run(); run.text = txt
    run.font.name = FONT; run.font.size = Pt(size); run.font.bold = bold; run.font.color.rgb = color
    tcPr = cell._tc.get_or_add_tcPr()
    for tag in ('a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'):
        for el in tcPr.findall(qn(tag)): tcPr.remove(el)
    for tag in reversed(('a:lnL', 'a:lnR', 'a:lnT', 'a:lnB')):
        ln = etree.SubElement(tcPr, qn(tag), w='9525', cap='flat', cmpd='sng', algn='ctr')
        tcPr.remove(ln); tcPr.insert(0, ln)
        sf = etree.SubElement(ln, qn('a:solidFill'))
        etree.SubElement(sf, qn('a:srgbClr'), val=str(border))
        etree.SubElement(ln, qn('a:prstDash'), val='solid')

for c, txt in enumerate(rows[0]):
    cell_fmt(table.cell(0, c), txt, size=9.5, bold=True, color=(WHITE if c == 2 else MUTED),
             fill=(CORAL if c == 2 else TINT2), align=PP_ALIGN.LEFT)
for r in range(1, 5):
    for c in range(3):
        cell_fmt(table.cell(r, c), rows[r][c], size=(11.5 if c == 0 else 11),
                 bold=(c == 0), color=(CORAL if c == 2 else INK),
                 fill=(WHITE if c != 2 else TINT))
# compliance strip
rect(s, MSO_SHAPE.ROUNDED_RECTANGLE, M, 5.75, CW, 0.62, fill=WHITE, line=HAIR, lw=0.75, adj=0.25)
icon(s, 'lock', M + 0.2, 5.86, 0.4)
text(s, M + 0.75, 5.9, 6.5, 0.24, "SOC 2 Type II  ·  ISO 27001  ·  GDPR ready  ·  annual pen test", size=10, bold=True)
text(s, SW - M - 4.3, 5.9, 4.1, 0.24, "Evidence pack available in the data room →", size=9, color=MUTED, align=PP_ALIGN.RIGHT)
anims = [(table, 0, 500), (s.shapes[5], 250, 400)]
finish(s, 'fade', anims)

# ================================================================ SLIDE 9 - Line chart + takeaways
s = slide_new()
header(s, "ADOPTION", "Compounding enterprise pull",
       "Enterprise tenants by quarter  ·  the curve is the strategy", 9)
chartcard = card(s, M, 1.75, 7.42, 4.75)
text(s, M + 0.3, 1.97, 5.6, 0.26, "Enterprise Tenants", size=12, bold=True)
text(s, M + 0.3, 2.23, 6.6, 0.2, "Quarterly active enterprise accounts  ·  2026", size=8.5, color=MUTED)
cd = CategoryChartData()
cd.categories = ["Q1", "Q2", "Q3", "Q4"]
cd.add_series("Enterprise Tenants", (18, 42, 89, 164))
chart = s.shapes.add_chart(XL_CHART_TYPE.LINE_MARKERS, Inches(M + 0.2), Inches(2.5), Inches(7.0), Inches(3.8), cd).chart
chart.has_title = False; chart.has_legend = False
chart.font.name = FONT; chart.font.size = Pt(9); chart.font.color.rgb = MUTED
chart.format.fill.background()
plot = chart.plots[0]
ser = plot.series[0]
ser.smooth = False
ser.format.line.color.rgb = CORAL; ser.format.line.width = Pt(2.5)
ser.marker.style = XL_MARKER_STYLE.CIRCLE; ser.marker.size = 9
ser.marker.format.fill.solid(); ser.marker.format.fill.fore_color.rgb = CORAL
ser.marker.format.line.color.rgb = WHITE; ser.marker.format.line.width = Pt(1.5)
plot.has_data_labels = True
dl = plot.data_labels
dl.font.size = Pt(10); dl.font.bold = True; dl.font.color.rgb = INK; dl.font.name = FONT
dl.position = XL_LABEL_POSITION.ABOVE
ca = chart.category_axis
ca.format.line.color.rgb = HAIR; ca.has_major_gridlines = False
ca.tick_labels.font.size = Pt(9); ca.tick_labels.font.color.rgb = MUTED; ca.tick_labels.font.name = FONT
va = chart.value_axis
va.minimum_scale = 0; va.maximum_scale = 200; va.major_unit = 50
va.has_major_gridlines = True
va.major_gridlines.format.line.color.rgb = GRID
va.format.line.fill.background()
va.tick_labels.font.size = Pt(8); va.tick_labels.font.color.rgb = MUTED; va.tick_labels.font.name = FONT

takeaways = [("9.1×", "tenant growth across 2026", "18 → 164 enterprise accounts"),
             ("138%", "net revenue retention", "expansion beats churn 3:1"),
             ("$22M", "enterprise pipeline", "committed for Q1 2027")]
for i, (big, lab, sub) in enumerate(takeaways):
    y = 1.75 + i * 1.64
    card(s, 8.32, y, 4.39, 1.46)
    text(s, 8.6, y + 0.18, 1.6, 0.42, big, size=22, bold=True, color=CORAL)
    text(s, 8.6, y + 0.66, 3.8, 0.24, lab, size=11, bold=True)
    text(s, 8.6, y + 0.94, 3.8, 0.24, sub, size=8.5, color=MUTED)
finish(s, 'wipe', [(chartcard, 0, 500), (chart, 200, 550)])

# ================================================================ SLIDE 10 - Closing quote
s = slide_new()
rect(s, MSO_SHAPE.RECTANGLE, M, 0.6, 0.14, 0.14, fill=CORAL, line=None)
text(s, M + 0.24, 0.54, 4, 0.26, "APEXCLOUD", size=10, bold=True, spc=2.2)
text(s, M, 2.1, 1.2, 0.8, "“", size=90, bold=True, color=CORAL)
text(s, M + 0.4, 2.55, 11.3, 1.7, "Latency is a feature; determinism is the moat.", size=38, bold=True, line_spacing=1.02)
rect(s, M + 0.42, 4.42, 0.9, 0.05, fill=CORAL, line=None)
text(s, M + 0.42, 4.62, 6.0, 0.3, "Elena Vance, CTO", size=13, bold=True)
text(s, M + 0.42, 4.9, 6.0, 0.24, "ApexCloud  ·  Board & VP Engineering Review, Dec 2026", size=9, color=MUTED)
line(s, M, 5.8, SW - M, 5.8, color=HAIR, lw=0.75)
text(s, M, 5.98, 7.0, 0.22, "Next:  Q1 2027 roadmap deep-dive", size=9, color=MUTED)
text(s, SW - M - 1.2, 5.98, 1.2, 0.22, "10 / 10", size=9, color=MUTED, align=PP_ALIGN.RIGHT)
anims = [(s.shapes[3], 0, 600), (s.shapes[4], 150, 700), (s.shapes[5], 300, 400)]
finish(s, 'fade', anims)

prs.save(OUT)
print("saved", OUT, os.path.getsize(OUT), "bytes")
