#!/usr/bin/env python3
"""Static + visual validation for deck.pptx (no Forma involved).

Checks:
  1. ZIP integrity and every XML part parses.
  2. python-pptx can reopen it with 10 slides.
  3. Required special characters survive in slide text.
  4. Rough text-overflow + text/text overlap heuristics (PIL font metrics).
  5. Optional --render: open in real PowerPoint via COM, count slides,
     export every slide to PNG for visual inspection.
"""

from __future__ import annotations

import io
import sys
import zipfile
from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.util import Emu

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

HERE = Path(__file__).resolve().parent
DECK = HERE / "deck.pptx"
PNG_DIR = HERE / "preview"

FONTS = {
    ("Segoe UI", False, False): "C:/Windows/Fonts/segoeui.ttf",
    ("Segoe UI", True, False): "C:/Windows/Fonts/segoeuib.ttf",
    ("Segoe UI", False, True): "C:/Windows/Fonts/segoeuii.ttf",
    ("Segoe UI", True, True): "C:/Windows/Fonts/segoeuiz.ttf",
    ("Georgia", False, False): "C:/Windows/Fonts/georgia.ttf",
    ("Georgia", True, False): "C:/Windows/Fonts/georgiab.ttf",
    ("Georgia", False, True): "C:/Windows/Fonts/georgiai.ttf",
    ("Georgia", True, True): "C:/Windows/Fonts/georgiaz.ttf",
}

SPECIAL = ["—", "·", "“", "”", "→"]

REQUIRED = [
    "Q4 Cloud Reliability & AI Platform Review",
    "Nimbus Systems · Infrastructure & Platform Engineering",
    "Prepared for Executive Leadership · Q4 2026",
    "Q4 Reliability & Cost", "99.98% uptime and 28% unit-cost reduction",
    "Architecture Migration", "Moving from legacy monolith to event mesh",
    "2026 Rollout Roadmap", "Multi-region failover and AI copilot GA",
    "Next Steps & Sign-Off", "Q1 budget and headcount priorities",
    "Part I — Reliability & Infrastructure Economics",
    "“Resilience is cheaper than downtime.”",
    "Core API Availability", "+0.14% vs Q3", "42 ms", "P95 Gateway Latency",
    "-31% YoY", "$1.42M", "Quarterly Cloud Spend", "-28% per 1M req",
    "Sev-1 Customer Outages", "Down from 3 in Q2",
    "Legacy Monolith", "Shared PostgreSQL bottleneck", "18-minute deploy freezes",
    "Manual failover runbooks", "Tightly coupled billing worker",
    "Event-Driven Mesh", "Isolated domain read-replicas",
    "< 90s zero-downtime rollouts", "Automated regional circuit breakers",
    "Async Kafka billing pipeline",
    "Legacy (Q1)", "Platform v2 (Q4)", "Deploy Frequency", "2x / week",
    "18x / day", "Mean Time to Recovery", "47 min", "4.5 min",
    "Cross-AZ Egress Cost", "$410k / qtr", "$165k / qtr", "Onboarding Time",
    "3 weeks", "2 days",
    "Jan 2026", "Multi-Region Active-Active",
    "EU-Central & US-East automated DNS steering", "Mar 2026",
    "AI Copilot Internal Beta", "Incident triage assistant in Slack & PagerDuty",
    "May 2026", "Zero-Trust Service Mesh",
    "mTLS enforced across 100% of internal RPCs", "Jul 2026", "Enterprise AI GA",
    "Customer-facing workflow automation launch",
    "Part II — AI Copilot & Developer Velocity",
    "From manual runbooks → autonomous root-cause drafts",
    "Engineering Impact", "64% faster incident triage drafts",
    "410+ PR review summaries/week", "91% engineer satisfaction score",
    "Zero PII leaks in audit", "Guardrails & Governance",
    "Read-only production telemetry scope", "Deterministic JSON schema validation",
    "Full audit trail per tool call", "Human approval gate for rollbacks",
    "Ready for Q1 Sign-Off", "Approve multi-region failover budget & 4 platform hires",
    "Questions? platform-eng@nimbussystems.example",
]


def font_path(name, bold, italic):
    return FONTS.get((name, bool(bold), bool(italic)),
                     FONTS[("Segoe UI", False, False)])


def check_zip():
    with zipfile.ZipFile(DECK) as z:
        bad = z.testzip()
        assert bad is None, f"corrupt member: {bad}"
        names = z.namelist()
        assert "[Content_Types].xml" in names
        assert "ppt/presentation.xml" in names
        xml_count = 0
        for name in names:
            if name.endswith((".xml", ".rels")):
                etree.fromstring(z.read(name))
                xml_count += 1
        slides = [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml")]
        print(f"zip ok: {len(names)} parts, {xml_count} XML parts parsed, {len(slides)} slide parts")


def check_reopen():
    prs = Presentation(str(DECK))
    assert len(prs.slides) == 10, len(prs.slides)
    print(f"reopen ok: {len(prs.slides)} slides, {prs.slide_width / 914400:.3f}x{prs.slide_height / 914400:.3f} in")


def all_text(prs):
    out = []
    for slide in prs.slides:
        for shape in slide.shapes:
            if shape.has_text_frame:
                out.append(shape.text_frame.text)
            if shape.has_table:
                for row in shape.table.rows:
                    for cell in row.cells:
                        out.append(cell.text)
    return "\n".join(out)


def check_specials(prs):
    text = all_text(prs)
    missing = [ch for ch in SPECIAL if ch not in text]
    assert not missing, f"missing special chars: {missing}"
    print("special chars ok:", " ".join(SPECIAL))


def check_brief(prs):
    text = " ".join(all_text(prs).split())
    missing = [s for s in REQUIRED if " ".join(s.split()) not in text]
    assert not missing, f"missing brief content: {missing}"
    print(f"brief content ok: {len(REQUIRED)}/{len(REQUIRED)} required strings present")


def shape_text_boxes(slide):
    boxes = []
    for sh in slide.shapes:
        if not sh.has_text_frame or not sh.text_frame.text.strip():
            continue
        boxes.append(sh)
    return boxes


def first_font(sh):
    size, name, bold, italic = 13.0, "Segoe UI", False, False
    for p in sh.text_frame.paragraphs:
        for r in p.runs:
            if r.font.size:
                size = r.font.size.pt
            if r.font.name:
                name = r.font.name
            bold = bool(r.font.bold)
            italic = bool(r.font.italic)
            return size, name, bold, italic
    return size, name, bold, italic


def estimate_needed_height(sh):
    from PIL import ImageFont
    tf = sh.text_frame
    w_pt = Emu(sh.width).inches * 72 - (Emu(tf.margin_left).inches + Emu(tf.margin_right).inches) * 72
    h_pt = Emu(sh.height).inches * 72
    needed = 0.0
    for p in tf.paragraphs:
        ptext = "".join(r.text for r in p.runs)
        if not ptext:
            needed += 8
            continue
        size, name, bold, italic = 13.0, "Segoe UI", False, False
        for r in p.runs:
            if r.font.size:
                size = r.font.size.pt
            if r.font.name:
                name = r.font.name
            bold = bool(r.font.bold)
            italic = bool(r.font.italic)
            break
        try:
            f = ImageFont.truetype(font_path(name, bold, italic), int(round(size * 4)))
            scale = 1 / 4
        except OSError:
            f, scale = ImageFont.load_default(), 1
        words, lines, cur = ptext.split(), 1, ""
        for word in words:
            trial = (cur + " " + word).strip()
            wpx = f.getlength(trial) * scale
            if wpx > w_pt and cur:
                lines += 1
                cur = word
            else:
                cur = trial
        ls = p.line_spacing if isinstance(p.line_spacing, float) else 1.0
        needed += lines * size * 1.22 * ls
        if p.space_after:
            needed += p.space_after.pt
    return needed, h_pt


def check_overflow(prs):
    issues = []
    for idx, slide in enumerate(prs.slides, 1):
        for sh in shape_text_boxes(slide):
            needed, have = estimate_needed_height(sh)
            if needed > have + 6:
                issues.append(f"slide {idx}: '{sh.text_frame.text[:40]}' needs ~{needed:.0f}pt, box {have:.0f}pt")
    if issues:
        print("possible text overflow:")
        for i in issues:
            print("  -", i)
    else:
        print("no text overflow estimated")
    return issues


def check_overlaps(prs):
    issues = []
    for idx, slide in enumerate(prs.slides, 1):
        boxes = shape_text_boxes(slide)
        for i in range(len(boxes)):
            a = boxes[i]
            for b in boxes[i + 1:]:
                ax, ay = Emu(a.left).inches, Emu(a.top).inches
                bx, by = Emu(b.left).inches, Emu(b.top).inches
                ox = min(ax + Emu(a.width).inches, bx + Emu(b.width).inches) - max(ax, bx)
                oy = min(ay + Emu(a.height).inches, by + Emu(b.height).inches) - max(ay, by)
                if ox > 0.05 and oy > 0.05 and ox * oy > 0.02:
                    issues.append(f"slide {idx}: '{a.text_frame.text[:28]}' <-> '{b.text_frame.text[:28]}' ({ox:.2f}x{oy:.2f} in)")
    if issues:
        print("text/text overlaps:")
        for i in issues:
            print("  -", i)
    else:
        print("no text/text overlaps")
    return issues


def render():
    import win32com.client
    PNG_DIR.mkdir(exist_ok=True)
    for old in PNG_DIR.glob("*.png"):
        old.unlink()
    app = win32com.client.Dispatch("PowerPoint.Application")
    pres = None
    try:
        pres = app.Presentations.Open(str(DECK.resolve()), True, False, False)
        n = pres.Slides.Count
        print(f"PowerPoint opened deck cleanly: {n} slides")
        for i in range(1, n + 1):
            out = str((PNG_DIR / f"slide{i:02d}.png").resolve())
            pres.Slides(i).Export(out, "PNG", 1600, 900)
        print(f"exported {n} PNGs to {PNG_DIR}")
    finally:
        if pres is not None:
            pres.Close()
        app.Quit()


def main():
    assert DECK.exists(), DECK
    check_zip()
    check_reopen()
    prs = Presentation(str(DECK))
    check_specials(prs)
    check_brief(prs)
    check_overflow(prs)
    check_overlaps(prs)
    if "--render" in sys.argv:
        render()


if __name__ == "__main__":
    main()
