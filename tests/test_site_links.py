"""The links from the infographic to the lab (docs/design/lab_ui.md section 13; the S3a ruling, Open item 6: a link-only change under site/infographic/; docs/design/explainer_ui.md section 1.8 for the three doors).

The Pages site holds the infographic at its root and the lab under lab/, so a link is the relative address `lab/` and works under any Pages path. The page has one link to the lab as such, in the header
(`#lab-link`, which scripts/qa/qa_site.py clicks), and three doors to a screen of it (the rework of 2026-12-23; they took the place of the call to action of P10 and P11 and are tested in
tests/test_explainer_visit.py and tests/test_explainer_rework.py). The lab's way back (`../`) is tested in src/ui/site_link.test.ts. qa_site.py clicks the header link and the way back on the assembled folder.
"""
from __future__ import annotations

import re

from helpers import REPO

INFOGRAPHIC = REPO / "site" / "infographic"
LINK = re.compile(r'<a\b[^>]*\bhref="lab/"[^>]*>(.*?)</a>', re.S)


def test_the_source_page_has_one_link_to_the_lab_in_the_header_with_a_relative_address():
    body = (INFOGRAPHIC / "src" / "body.html").read_text(encoding="utf-8")
    links = re.findall(r'<a\b[^>]*\bhref="(?!#)[^"]*"[^>]*>', body)
    to_lab = [a for a in links if 'href="lab/"' in a]
    assert len(to_lab) == 1  # the second one, beside the old call to action, said the same thing twice
    assert 'id="lab-link"' in to_lab[0] and 'data-i18n="ui.lab"' in to_lab[0] and "target=" not in to_lab[0]
    assert body.index('<header class="top">') < body.index('id="lab-link"') < body.index("<main>")


def test_the_link_text_is_in_english_in_the_page_and_in_korean_in_the_dictionary():
    body = (INFOGRAPHIC / "src" / "body.html").read_text(encoding="utf-8")
    assert [t for t in LINK.findall(body)] == ["Open the lab"]
    ko = (INFOGRAPHIC / "src" / "i18n.js").read_text(encoding="utf-8")
    assert '"ui.lab": "랩 열기",' in ko


def test_the_committed_page_carries_the_link_and_its_korean_text():
    page = (INFOGRAPHIC / "index.html").read_text(encoding="utf-8")
    assert len(LINK.findall(page)) == 1
    assert '"ui.lab": "랩 열기"' in page


def test_the_page_has_no_other_address_than_its_anchors_the_cited_sources_the_repository_and_the_lab():
    page = (INFOGRAPHIC / "src" / "body.html").read_text(encoding="utf-8")
    others = {h.split("?")[0] for h in re.findall(r'<a\b[^>]*\bhref="([^"]*)"', page) if not h.startswith(("#", "https://", "http://"))}
    assert others == {"lab/", "lab/#/lineage", "lab/#/home", "lab/#/plant"}
