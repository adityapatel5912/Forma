#!/usr/bin/env python3
"""Structural validation of the generated deck: ZIP integrity, XML well-formedness,
OOXML parts, transitions/timings, native chart, reopen via python-pptx."""
import sys
import zipfile

from lxml import etree
from pptx import Presentation
from pptx.oxml.ns import qn

PATH = sys.argv[1] if len(sys.argv) > 1 else "deck.pptx"


def main():
    with zipfile.ZipFile(PATH) as z:
        bad = z.testzip()
        assert bad is None, f"corrupt zip member: {bad}"
        names = z.namelist()
        xml_parts = [n for n in names if n.endswith(".xml") or n.endswith(".rels")]
        for n in xml_parts:
            etree.fromstring(z.read(n))
        chart_parts = [n for n in names if n.startswith("ppt/charts/chart")]
        slide_parts = sorted(n for n in names
                             if n.startswith("ppt/slides/slide")
                             and n.endswith(".xml"))
        assert len(slide_parts) == 10, slide_parts
        assert chart_parts, "no chart part"
        chart_xml = z.read(chart_parts[0]).decode("utf-8")
        assert "<c:barChart>" in chart_xml, "chart is not a bar chart"
        for n in slide_parts:
            xml = z.read(n).decode("utf-8")
            assert "<p:transition" in xml, f"{n}: no transition"
            assert "<p:timing>" in xml, f"{n}: no timing/animation"
            # child order: cSld -> clrMapOvr -> transition -> timing
            root = etree.fromstring(z.read(n))
            local = [etree.QName(c).localname for c in root]
            assert local == ["cSld", "clrMapOvr", "transition", "timing"], \
                f"{n}: bad child order {local}"

    prs = Presentation(PATH)
    assert len(prs.slides) == 10
    print(f"OK  {PATH}")
    print(f"slides={len(prs.slides)} xmlParts={len(xml_parts)} "
          f"charts={len(chart_parts)} bytes={__import__('os').path.getsize(PATH)}")


if __name__ == "__main__":
    main()
