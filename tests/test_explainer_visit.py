"""What a first visit to the explainer leads to (P11, an outside review the author shared on 2026-11-04; item 10 of the review of 2026-12-15): three doors under the opening, the first of them to one sample, the case the
page makes said in one sentence, and a footer that links to the source code instead of a placeholder.

The expected texts are typed by hand from the brief, not read from the page. The numbers rule (invariant 3) is in tests/test_explainer_numbers.py: the case sentence holds no digit, so it needs no ledger
id, and the Korean may not add one. The header's link to the lab and the other addresses of the page are in tests/test_site_links.py, the query of the first door in tests/test_explainer_rework.py, the first screen in
tests/test_explainer_first_screen.py, and the status note's promises in tests/test_status_line.py. The link to github.com is a link the reader follows, never a request the page makes (the origin rule of
qa_infographic.py `origin` and qa_site.py `infographic_origin` count requests, and the page makes none there).
"""
from __future__ import annotations

import re
import sys

import pytest

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
import qa_infographic as qa  # noqa: E402

INFOGRAPHIC = REPO / "site" / "infographic"

REPO_URL = "https://github.com/jin-wolee/LS_Bioprocess"
FOOTER_EN = "Source code on GitHub"
FOOTER_KO = "GitHub에서 소스 코드 보기"
FOLLOW_EN, FOLLOW_KO = "Follow one sample", "시료 하나 따라가기"
RECORDS_EN, RECORDS_KO = "Compare the records", "기록 비교하기"
PLANT_EN, PLANT_KO = "Walk the plant", "플랜트 걸어 다니기"
CASE_EN = "Join a result to the process by the time it was measured, and a sample drawn before a feed lands on the post-feed state it never saw."
CASE_KO = "결과를 측정 시각으로 공정에 붙이면, 피드 전에 채취한 시료가 자신이 보지 못한 피드 이후 상태에 놓입니다."


def source() -> str:
    return (INFOGRAPHIC / "src" / "body.html").read_text(encoding="utf-8")


def dictionary() -> str:
    return (INFOGRAPHIC / "src" / "i18n.js").read_text(encoding="utf-8")


def page() -> str:
    return (INFOGRAPHIC / "index.html").read_text(encoding="utf-8")


def korean(js: str, key: str) -> str:
    m = re.search(rf'^"{re.escape(key)}": "(.*)",?$', js, re.M)
    assert m, f"{key} not found"
    return m.group(1)


def anchor(html: str, ident: str) -> re.Match:
    m = re.search(rf'<a\b([^>]*\bid="{ident}"[^>]*)>(.*?)</a>', html, re.S)
    assert m, f"no link {ident}"
    return m


def attr(tag_attrs: str, name: str) -> str | None:
    m = re.search(rf'\b{name}="([^"]*)"', tag_attrs)
    return m.group(1) if m else None


# ---- the footer -------------------------------------------------------------------------------------


def test_the_footer_links_to_the_source_code_on_github_in_both_languages():
    for html in (source(), page()):
        foot = html[html.index('<footer class="foot">'):html.index("</footer>")]
        m = anchor(foot, "repo-link")
        assert attr(m.group(1), "href") == REPO_URL
        assert attr(m.group(1), "data-i18n") == "m.repo"
        assert attr(m.group(1), "rel") == "noopener"
        assert m.group(2) == FOOTER_EN
    assert korean(dictionary(), "m.repo") == FOOTER_KO
    assert f'"m.repo": "{FOOTER_KO}"' in page()


def test_no_text_of_the_placeholder_is_left_in_either_language_and_nothing_styles_a_placeholder():
    texts = {p: (INFOGRAPHIC / p).read_text(encoding="utf-8") for p in ("src/body.html", "src/i18n.js", "src/style.css", "build.py", "index.html")}
    gone = ("added at publication", "repository link", "공개 시점에 추가", "저장소 링크", 'class="placeholder"', ".placeholder")
    assert [(p, w) for p, t in texts.items() for w in gone if w in t] == []


def test_the_link_to_github_is_an_anchor_the_reader_follows_and_not_a_resource_the_page_loads():
    # nothing the page fetches by itself (a script, a style sheet, a picture, a frame, a preload) names github.com
    for html in (source(), page()):
        loads = re.findall(r'<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href|srcset)="([^"]*)"', html)
        assert not [u for u in loads if "github.com" in u], loads
        assert re.findall(r'href="(https://github\.com[^"]*)"', html) == [REPO_URL]


# ---- the doors ----------------------------------------------------------------------------------------


def test_the_three_doors_are_plain_links_to_routes_of_the_lab_with_their_texts_in_both_languages():
    # they take the place of the large button into the plant and the small link to the lab beside it (P11): a first visit starts with one sample
    want = {"door-sample": ("lab/#/lineage?", "p.cta.follow", FOLLOW_EN, FOLLOW_KO), "door-records": ("lab/#/home", "d.records", RECORDS_EN, RECORDS_KO), "door-plant": ("lab/#/plant", "d.plant", PLANT_EN, PLANT_KO)}
    for html in (source(), page()):
        at = [html.index(f'id="{ident}"') for ident in want]
        assert at == sorted(at)
        for ident, (href, key, en, _) in want.items():
            m = anchor(html, ident)
            assert attr(m.group(1), "href").startswith(href) and attr(m.group(1), "data-i18n") == key and m.group(2) == en
            assert attr(m.group(1), "class") is None and "target=" not in m.group(1), "a plain text link"
        assert 'id="hero-follow"' not in html and 'id="hero-lab"' not in html
    for _, key, _, ko in want.values():
        assert korean(dictionary(), key) == ko and f'"{key}": "{ko}"' in page()


def test_the_header_link_is_as_it_was_and_no_door_reads_open_the_lab():
    for html in (source(), page()):
        header = anchor(html, "lab-link")
        assert attr(header.group(1), "href") == "lab/" and attr(header.group(1), "data-i18n") == "ui.lab" and header.group(2) == "Open the lab"
        assert "Open the lab" not in [anchor(html, d).group(2) for d in ("door-sample", "door-records", "door-plant")]
    assert korean(dictionary(), "ui.lab") == "랩 열기"


def test_the_texts_of_the_doors_hold_no_digit():
    assert not re.search(r"\d", FOLLOW_EN + FOLLOW_KO + RECORDS_EN + RECORDS_KO + PLANT_EN + PLANT_KO + FOOTER_EN + FOOTER_KO)


# ---- the case at the centre ----------------------------------------------------------------------------


def case_element(html: str) -> re.Match:
    m = re.search(r'<p\b([^>]*\bdata-i18n="p\.case"[^>]*)>(.*?)</p>', html, re.S)
    assert m, "no case sentence"
    return m


def test_the_case_is_one_sentence_in_both_languages_with_no_digit_and_no_source_id():
    for html in (source(), page()):
        m = case_element(html)
        assert m.group(2) == CASE_EN
        assert "data-src" not in m.group(1)  # no number, so no ledger id to cite
    assert korean(dictionary(), "p.case") == CASE_KO and f'"p.case": "{CASE_KO}"' in page()
    for text in (CASE_EN, CASE_KO):
        assert not re.search(r"\d", text), text
        assert len(re.findall(r"[.?!](?: |$)", text)) == 1, text
    assert not re.search(r"\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b", CASE_EN, re.I)  # a number word is a number the ledger would want an id for


def test_the_case_names_the_wrong_clock_and_the_state_the_sample_never_saw():
    assert "measured" in CASE_EN and "drawn before a feed" in CASE_EN and "post-feed state it never saw" in CASE_EN
    assert "측정 시각" in CASE_KO and "피드 전에 채취한 시료" in CASE_KO and "보지 못한 피드 이후 상태" in CASE_KO


def test_the_case_opens_the_section_on_what_the_gap_costs_and_the_figure_of_the_three_moments_is_in_the_fold_of_the_steps():
    # the two readings under the timeline say the case for the example, so the general sentence leads the section about its cost
    for html in (source(), page()):
        cost = html[html.index('<section id="cost"'):html.index("</section>", html.index('<section id="cost"'))]
        between = cost[cost.index("</h2>") + 5:cost.index('<p data-i18n="p.case"')]
        assert between.strip() == "", "the case is the first sentence under the heading"
        steps = html[html.index('<details id="steps">'):html.index("</details>", html.index('<details id="steps">'))]
        assert "One sample, three moments" in steps


# ---- what a reader sees (headless Chromium; skipped where it is not installed) --------------------------


@pytest.fixture(scope="module")
def browser():
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch(headless=True)
        except Exception as e:  # browser binary missing
            pytest.skip(f"headless chromium not available: {e}")
        yield b
        b.close()


GEOMETRY = """() => {
  const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return {top: b.top + scrollY, bottom: b.bottom + scrollY, left: b.left, right: b.right}; };
  const t = s => document.querySelector(s).textContent.trim();
  const doors = ['#door-sample', '#door-records', '#door-plant'];
  return {doors: doors.map(r), lines: doors.map(s => r(s + ' + p')), notice: r('.notice'), innerH: innerHeight, innerW: innerWidth, scrollW: document.documentElement.scrollWidth,
          hrefs: doors.map(s => document.querySelector(s).href), labHref: document.querySelector('#lab-link').href, repoHref: document.querySelector('#repo-link').href,
          texts: [...doors.map(t), t('[data-i18n="p.case"]'), t('#repo-link')]};
}"""


def look(browser, size, lang):
    with qa.serve(INFOGRAPHIC) as url:
        ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, locale="en-US")
        try:
            page_ = ctx.new_page()
            page_.goto(url, wait_until="load")
            if lang == "ko":
                page_.click("#lang-toggle")
                page_.wait_for_function("document.documentElement.lang === 'ko'")
            page_.evaluate("document.fonts.ready")
            page_.wait_for_timeout(300)
            return page_.evaluate(GEOMETRY), url
        finally:
            ctx.close()


@pytest.mark.parametrize("size", [(1280, 800), (390, 844)])
@pytest.mark.parametrize("lang, texts", [("en", [FOLLOW_EN, RECORDS_EN, PLANT_EN, CASE_EN, FOOTER_EN]), ("ko", [FOLLOW_KO, RECORDS_KO, PLANT_KO, CASE_KO, FOOTER_KO])])
def test_a_reader_sees_the_doors_the_case_and_the_footer_link_in_the_language_chosen(browser, size, lang, texts):
    g, url = look(browser, size, lang)
    assert g["texts"] == texts
    assert [h.split("?")[0] for h in g["hrefs"]] == [url + "lab/#/lineage", url + "lab/#/home", url + "lab/#/plant"]
    assert g["labHref"] == url + "lab/" and g["repoHref"] == REPO_URL
    assert g["scrollW"] <= g["innerW"], "horizontal scroll"
    # under the notice, one door under the other, each with its line directly below it
    tops = [g["notice"]["bottom"], *(b["top"] for b in g["doors"])]
    assert tops == sorted(tops)
    assert all(0 <= line["top"] - door["bottom"] < 20 for door, line in zip(g["doors"], g["lines"])), (g["doors"], g["lines"])
