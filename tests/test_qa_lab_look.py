"""Unit tests for scripts/qa/qa_lab_look_helpers.py (the check `lab_look`, docs/design/lab_ui.md section 31), each rule with a planted defect, and one page laid out in headless Chromium from the style sheets of the
lab, clean and with each defect planted by a rule of its own, so that what the check reads from a page is seen to catch it."""
import re
import sys
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "qa"))
import qa_lab_look as look  # noqa: E402
import qa_lab_look_helpers as h  # noqa: E402

BG, INK, BLUE = [255, 255, 255], [16, 28, 27], [10, 90, 168]
TOKENS = {**{name: [i, i, i] for i, name in enumerate(h.TOKENS)}, "bg": BG, "fg": INK, "pen1": BLUE}
WORD = {"sel": "p", "text": "Choose a run", "family": 'Archivo, "Helvetica Neue", sans-serif', "literal": False, "words": True, "caps": False}
LITERAL = {"sel": "code", "text": "two_clocks", "family": '"IBM Plex Mono", monospace', "literal": True, "words": False, "caps": False}
BOX = {"sel": "div.result", "control": False, "shadow": False, "radius": 0, "sides": 1, "ground": None}
PART = {"part": "a#nav-home", "shown": True, "top": 10, "height": 28, "size": "13px", "face": "Archivo"}
HEADER = {"centres": [22, 23, 22.5], "height": 45, "current_shown": True, "parts": [PART, {**PART, "part": "button#header-menu", "shown": False}]}


# ---- the pure rules -----------------------------------------------------------------------------------------


def test_the_first_family_of_a_stack_is_read_with_or_without_quotes():
    assert h.first_family(WORD["family"]) == "Archivo" and h.first_family(LITERAL["family"]) == "IBM Plex Mono"


def test_words_in_archivo_and_literals_in_the_mono_face_pass():
    assert h.family_problems([WORD, LITERAL]) == []


@pytest.mark.parametrize("planted,said", [
    ({**WORD, "family": "system-ui, sans-serif"}, "is in system-ui"),
    ({**LITERAL, "family": WORD["family"]}, "the literal code 'two_clocks' is in Archivo"),
    ({**WORD, "family": LITERAL["family"]}, "is text and is in IBM Plex Mono"),
    ({**WORD, "caps": True}, "in capitals or spaced out"),
])
def test_a_wrong_face_or_capitals_are_found(planted, said):
    problems = h.family_problems([WORD, LITERAL, planted])
    assert len(problems) == 1 and said in problems[0]


def test_a_screen_without_a_literal_was_not_looked_at():
    assert h.family_problems([WORD]) == ["no literal was found on the screen: the check looked at nothing"]


def test_a_rule_at_one_side_or_two_is_no_frame_and_a_control_may_have_one():
    control = {**BOX, "sel": "button", "control": True, "radius": 3, "sides": 4, "ground": INK}
    assert h.box_problems([BOX, {**BOX, "sides": 2}, {**BOX, "ground": BG}, control], BG) == []


@pytest.mark.parametrize("planted,said", [
    ({"shadow": True}, "has a shadow"), ({"radius": 8}, "corners of 8 px and is no control"), ({"sides": 3}, "has a frame (3 sides)"), ({"ground": [244, 246, 248]}, "a ground of its own"),
    ({"control": True, "radius": 6, "sides": 4}, "the control div.result has corners of 6 px"), ({"control": True, "shadow": True}, "has a shadow"),
])
def test_a_box_that_decorates_is_found(planted, said):
    problems = h.box_problems([BOX, {**BOX, **planted}], BG)
    assert len(problems) == 1 and said in problems[0]


def test_a_colour_is_a_token_of_the_theme_or_a_problem():
    known = {"sel": "a", "what": "text", "rgb": INK}
    assert h.colour_problems([known, {**known, "rgb": BLUE}], TOKENS) == []
    assert h.colour_problems([known, {**known, "rgb": [10, 88, 173]}], TOKENS) == ["a text is rgb (10, 88, 173), the value of no token"]
    assert h.colour_problems([known], {**TOKENS, "pen2": None}) == ["the page has no token --pen2"]
    assert h.state_names([known, {**known, "rgb": BLUE}], TOKENS) == {"pen1"}


def test_a_screen_has_one_heading_of_the_first_level_and_it_comes_first():
    assert h.heading_problems(["H1", "H2", "H3"]) == []
    assert h.heading_problems(["H2", "H1"]) == ["the first heading of the screen is H2"]
    assert h.heading_problems(["H1", "H2", "H1"]) == ["the screen has 2 headings of the first level"]
    assert len(h.heading_problems([])) == 2


def test_the_header_is_the_plants():
    assert h.header_problems(HEADER, HEADER) == []
    assert h.header_problems({**HEADER, "parts": [{**PART, "top": 11}, HEADER["parts"][1]]}, HEADER) == []  # the rounding of a line of text


@pytest.mark.parametrize("planted,said", [
    ({"centres": [22, 60]}, "the header has 2 rows"), ({"height": 98}, "98 px high, the plant's 45 px"), ({"parts": [PART]}, "the header has the parts"),
    ({"parts": [{**PART, "height": 32}, HEADER["parts"][1]]}, "a#nav-home in the header is 10 px down, 32 px high"), ({"parts": [{**PART, "size": "16px"}, HEADER["parts"][1]]}, "16px Archivo, on the plant"),
    ({"parts": [PART, {**HEADER["parts"][1], "shown": True}]}, "on the plant not shown"), ({"current_shown": False}, "not in the part of the navigation that shows"),
])
def test_a_header_of_its_own_is_found(planted, said):
    problems = h.header_problems({**HEADER, **planted}, HEADER)
    assert len(problems) == 1 and said in problems[0]


def test_an_overflow_is_found():
    facts = {"tokens": TOKENS, "texts": [WORD, LITERAL], "boxes": [BOX], "colours": [], "headings": ["H1"], "overflow": 0}
    assert h.look_problems(facts) == [] and h.look_problems({**facts, "overflow": 14}) == ["the page is 14 px wider than the window"]


# ---- what the check reads from a page ------------------------------------------------------------------------

SHEETS = ("src/ui/tokens.css", "src/ui/style.css", "src/ui/comparison.css", "src/plant/entry.css")
PAGE = """<header class="top"><strong class="brand">Lab</strong></header><main data-screen="setup"><section><h1>Choose what to run</h1><p>Pick a scenario.</p><p class="notice">A notice.</p><p class="warn">A warning.</p></section>
<section><h2>Inputs</h2><div class="result" data-result><p class="result-label">Simulation result</p><dl class="facts"><dt>Scenario</dt><dd><span data-label>default</span></dd></dl>
<ul class="inputs"><li><code class="input-name">hold_limit_min</code><span class="ref"><span class="ref-value">30 min</span><span class="ref-id">A046</span><span class="grade">proxy</span><span class="chip chip-provisional">provisional</span></span></li></ul>
<div class="figures"><div class="figure" data-status="reported"><div class="figure-name">Share joined</div></div></div></div>
<label class="check-option"><input type="checkbox" checked> one</label><button class="primary">Run</button> <button>Cancel</button> <select id="scenario" data-label><option>default</option></select>
<details class="cmp-fold" open><summary>All metrics</summary><p>Detail.</p></details></section></main><footer class="foot"><p>Synthetic data.</p></footer>"""


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        yield browser
        browser.close()


def problems_of(browser, planted: str = "", scheme: str = "light") -> list[str]:
    context = browser.new_context(viewport={"width": 390, "height": 844}, color_scheme=scheme)
    try:
        page = context.new_page()
        page.set_content(PAGE)
        for sheet in SHEETS:
            page.add_style_tag(path=str(ROOT / sheet))
        page.add_style_tag(content=planted or ":root {}")
        return h.look_problems(look.screen_facts(page)) + look.low_contrast(page)
    finally:
        context.close()


@pytest.mark.parametrize("scheme", ["light", "dark"])
def test_a_page_in_the_labs_own_sheets_is_clean(browser, scheme):
    assert problems_of(browser, scheme=scheme) == []


@pytest.mark.parametrize("planted,said", [
    ("body { font-family: system-ui, sans-serif; }", r"is in system-ui"),
    (".input-name { font-family: var(--font-text); }", r"the literal .*input-name.* is in Archivo"),
    (".result { border: 1px solid var(--line); }", r"div\.result has a frame \(4 sides\)"),
    (".figure { border-radius: 6px; }", r"div\.figure has corners of 6 px"),
    (".notice { background: var(--surface-2); }", r"p\.notice has a ground of its own"),
    (".figure { box-shadow: 0 1px 3px var(--line); }", r"div\.figure has a shadow"),
    ("button { border-radius: 8px; }", r"the control button.* has corners of 8 px"),
    ("h2 { color: #0a58ad; }", r"h2 text is rgb \(10, 88, 173\)"),
    ("html { accent-color: auto; }", r"input tick is rgb"),
    (".result-label { text-transform: uppercase; }", r"in capitals or spaced out"),
    (".notice { color: var(--line-2); }", r"contrast .* of p\.notice"),
    ("h1 { width: 900px; }", r"px wider than the window"),
])
def test_a_planted_defect_on_the_page_is_caught(browser, planted, said):
    problems = problems_of(browser, planted)
    assert any(re.search(said, p) for p in problems), problems
