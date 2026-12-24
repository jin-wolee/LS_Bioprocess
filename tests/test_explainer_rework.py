"""The explainer's rework of 2026-12-23 (docs/design/explainer_ui.md section 1): what the sources and the built page must hold.

Expected values are typed by hand from the design note. The content of the page before the rework is pinned in tests/fixtures/infographic/page_2026-12-22.json (read once from commit d798ca9), so a sentence, an id, a
figure or a table that a fold was meant to keep cannot be lost. What a reader sees and does in a browser is in tests/test_explainer_behaviour.py and scripts/qa/qa_infographic.py.
"""
from __future__ import annotations

import html
import json
import re
import urllib.parse
from collections import Counter

import pytest

from helpers import REPO
from test_explainer_numbers import Walk, korean_texts

INFOGRAPHIC = REPO / "site" / "infographic"
BODY = (INFOGRAPHIC / "src" / "body.html").read_text(encoding="utf-8")
CSS = (INFOGRAPHIC / "src" / "style.css").read_text(encoding="utf-8")
KO = korean_texts((INFOGRAPHIC / "src" / "i18n.js").read_text(encoding="utf-8"))
PAGE = (INFOGRAPHIC / "index.html").read_text(encoding="utf-8")
BEFORE = json.loads((REPO / "tests" / "fixtures" / "infographic" / "page_2026-12-22.json").read_text(encoding="utf-8"))

GONE = {"p.eyebrow", "p.cta.lab", "ui.opts"}  # section 1.9
RENAMED = {"nav.premise", "nav.capacity", "nav.timeline", "nav.architectures", "nav.lineage", "nav.systems", "nav.method"}
REWORDED = {"p.k.readd", "fig.grade", "l.p1", "l.p2", "ly.truth"}


def norm(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def english(key: str) -> str:
    found = {norm(t) for t in Walk(BODY).english[key]}
    assert len(found) == 1, (key, found)
    return found.pop()


def rules() -> list[tuple[str, str]]:
    """(selector list, declarations) of every style rule, those inside @media included; comments, @media lines and @font-face are left out."""
    css = re.sub(r"/\*.*?\*/", "", CSS, flags=re.S)
    return [(norm(s), d) for s, d in re.findall(r"([^{}]+)\{([^{}]*)\}", css) if not norm(s).startswith("@")]


def selectors(declaration: str) -> set[str]:
    """Each selector whose rule holds the declaration (a regular expression)."""
    return {norm(one) for s, d in rules() if re.search(declaration, d) for one in re.split(r",(?![^()]*\))", s)}


# ---- the opening and the main line ------------------------------------------------------------------------


def test_the_page_opens_on_the_question_then_the_timeline_then_the_two_readings_the_notice_and_the_doors():
    main = BODY[BODY.index("<main>"):]
    marks = ['<section id="premise"', "<h1", '<figure id="timeline"', 'id="timeline-slider"', "</figure>", 'id="join-result"', 'data-i18n="p.notice"', 'id="doors"', "</section>"]
    at = [main.index(m) for m in marks]
    assert at == sorted(at), dict(zip(marks, at))
    between = main[main.index("</h1>") + 5:main.index('<figure id="timeline"')]
    assert re.sub(r"<div data-story-root=\"tl\">", "", between).strip() == "", "nothing stands between the question and the figure"
    assert main.index("<section") == main.index('<section id="premise"')


def test_the_main_line_has_four_sections_and_the_reference_part_in_this_order():
    assert re.findall(r'<section id="([\w-]+)"', BODY) == ["premise", "capacity", "cost", "architectures", "lineage", "reference"]
    links = re.findall(r'<a href="#([\w-]+)" data-i18n="(nav\.\w+)">([^<]+)</a>', BODY[BODY.index('<nav class="toc"'):BODY.index("</nav>")])
    assert [(a, t) for a, _, t in links] == [
        ("capacity", "Why the gap exists"), ("cost", "What the gap costs"), ("architectures", "Three ways to record it"), ("lineage", "When samples merge"), ("reference", "Reference")]
    for anchor, _, text in links:  # the link says what the heading it leads to says
        heading = norm(re.search(rf'<section id="{anchor}".*?<h2[^>]*>(.*?)</h2>', BODY, re.S).group(1))
        assert text.lower() in heading.lower(), (text, heading)


def test_the_two_readings_name_the_join_the_state_and_the_sample_and_hold_no_digit():
    assert english("r.draw") == "Joined by the draw time, the result gets the pre-feed state, the one the sample came from."
    assert english("r.gap") == "Joined by the measurement time, it gets the post-feed state, which the sample never saw."
    assert english("r.agree") == "Joined by the measurement time, it gets the pre-feed state as well, because the feed comes after the measurement."
    block = BODY[BODY.index('id="join-result"'):]
    block = block[:block.index("</div>")]
    assert [k for k in re.findall(r'data-i18n="([^"]+)"', block)] == ["r.draw", "r.gap", "r.agree"] and 'aria-live="polite"' in block
    assert 'data-show="gap" data-i18n="r.gap"' in block and 'data-show="agree" data-i18n="r.agree"' in block
    for key in ("r.draw", "r.gap", "r.agree"):
        assert not re.search(r"\d", english(key) + KO[key])


# ---- the three doors ----------------------------------------------------------------------------------------


def door(ident: str) -> tuple[str, str]:
    m = re.search(rf'<a id="{ident}" href="([^"]+)" data-i18n="([^"]+)">([^<]+)</a>', BODY)
    assert m, f"no door {ident}"
    return html.unescape(m.group(1)), m.group(3)


def test_the_three_doors_lead_to_one_sample_the_records_and_the_plant():
    assert re.findall(r'<a id="(door-[\w-]+)"', BODY) == ["door-sample", "door-records", "door-plant"]
    assert [door(d)[1] for d in ("door-sample", "door-records", "door-plant")] == ["Follow one sample", "Compare the records", "Walk the plant"]
    assert door("door-records")[0] == "lab/#/home" and door("door-plant")[0] == "lab/#/plant"
    assert "Without WebGL, a text version takes its place." in english("p.cta") and "WebGL" in KO["p.cta"]
    doors = BODY[BODY.index('id="doors"'):BODY.index("</ul>", BODY.index('id="doors"'))]
    assert [norm(k) for k in re.findall(r'<p data-i18n="([^"]+)">', doors)] == ["d.sample.line", "d.records.line", "p.cta"], "one line under each door"
    for key in ("d.records", "d.plant", "d.sample.line", "d.records.line"):
        assert not re.search(r"\d", english(key) + KO[key])


def test_the_first_door_names_the_sample_of_the_case_and_the_run_of_the_guided_tour():
    href, _ = door("door-sample")
    path, query = href.split("?", 1)
    q = urllib.parse.parse_qs(query)
    trace = json.loads((REPO / "tests" / "fixtures" / "trace" / "single_sample_trace.json").read_text(encoding="utf-8"))
    tour = (REPO / "src" / "plant" / "tour.ts").read_text(encoding="utf-8")
    spec = re.search(r'scenario: "(\w+)", settings: \{\}, architectures: \[([^\]]*)\], seeds: \[(\d+)\]', tour)
    assert path == "lab/#/plant" and set(q) == {"scenario", "arch", "seed", "follow"}  # the plant opens following the sample (plant_ui.md section 14.6)
    assert q["follow"] == ["U03-D10-2"] and '"U03-D10-2"' in json.dumps(trace)
    assert "`U03-D10-2`" in (REPO / "docs" / "case" / "sc03_feed_in_gap.md").read_text(encoding="utf-8")
    assert {k: q[k] for k in ("scenario", "arch", "seed")} == {"scenario": [spec.group(1)], "arch": [",".join(re.findall(r'"(\w+)"', spec.group(2)))], "seed": [spec.group(3)]}
    assert q["scenario"] == ["sc03_feed_in_gap"] and q["arch"] == ["a_manual,b_lims_lite,c_context"] and q["seed"] == ["1"]


# ---- type ---------------------------------------------------------------------------------------------------


def test_only_the_classes_for_a_literal_carry_the_mono_face():
    assert selectors(r"--font-mono\)") == {"code", ".mono", ".fn", ".sid", "svg .m"}
    assert "monospace" not in "".join(d for s, d in rules() if s != ":root")


def test_no_element_that_names_an_action_a_label_or_a_caption_is_marked_as_a_literal():
    for tag in ("button", "label", "summary", "figcaption", "caption", "nav", "legend", "h1", "h2"):
        assert not re.search(rf'<{tag}\b[^>]*class="[^"]*\b(?:mono|m|fn|sid)\b', BODY), tag
    marked = re.findall(r'<text class="([^"]*)"[^>]*data-i18n="([^"]+)"', BODY)
    assert [k for c, k in marked if "m" in c.split()] == [], "a translated text of a figure is a label, not a literal"


def test_no_capitals_no_letter_spacing_and_one_scale_of_five_sizes():
    assert "text-transform" not in CSS and "letter-spacing" not in CSS and "font-variant-caps" not in CSS
    sizes = {"--t-h1", "--t-h2", "--t-h3", "--t-body", "--t-small"}
    assert set(re.findall(r"(--t-[\w-]+)\s*:", CSS)) == sizes
    for selector, body in rules():
        for value in re.findall(r"font-size:\s*([^;]+)", body) + re.findall(r"(?<![\w-])font:\s*([^;]+)", body):
            ok = re.search(r"var\(--t-[\w-]+\)|inherit", value) or (selector.startswith("svg") and value.strip().endswith("px")) or re.fullmatch(r"\.\d+em", value.strip()) or value.strip() == "100%"
            assert ok, (selector, value)
    prose = re.sub(r"<[^>]+>", "\n", BODY)
    assert set(re.findall(r"\b[A-Z]{3,}(?:[ -][A-Z]{2,})+\b", prose)) == {"OPC UA LADS"}, "the name of a standard is the one run of capitals"


def test_the_headline_is_not_expanded_and_small_print_of_tables_and_captions_is_condensed():
    h1 = next(d for s, d in rules() if s == "h1")
    assert re.search(r"font-weight:\s*(6[5-9]\d|700)\b", h1) and "font-stretch" not in h1
    condensed = selectors(r"font-stretch:\s*(8[89]|9[0-2])%")
    assert {"thead th", "figcaption", "caption"} <= condensed
    assert not re.search(r"font-stretch:\s*1[01]\d%", CSS)


# ---- colour and boxes ---------------------------------------------------------------------------------------


def test_the_figures_stand_on_the_ground_of_the_page_in_every_theme():
    for opening in (":root", ':root[data-theme="dark"]', ':root:not([data-theme="light"])', ':root[data-skin="neon"]'):
        tokens = dict(re.findall(r"(--[\w-]+):\s*([^;]+);", next(d for s, d in rules() if s == opening)))
        assert tokens["--bg"] == tokens["--surface"] != tokens["--surface-2"], opening
    assert re.search(r"--bg:\s*#ffffff", CSS)


def test_each_pen_is_used_for_its_clock_and_for_nothing_else():
    first = {".brand .lm-l", ".r1 b", "svg .p1", "svg .p1f", "svg .p1t", "svg .reg1"}
    second = {".r2 b", "svg .p2", "svg .p2f", "svg .p2t", "svg .reg2", "#tl-out", 'input[type="range"]::-webkit-slider-thumb', 'input[type="range"]::-moz-range-thumb'}
    assert selectors(r"var\(--pen1") == first
    assert selectors(r"var\(--pen2") == second
    # and the marks with a pen stand in the two figures about the clocks only
    others = BODY[BODY.index('<section id="capacity"'):]
    assert re.findall(r'class="(?:[\w -]* )?(?:p1|p1f|p1t|p2|p2f|p2t|reg1|reg2)(?: [\w -]*)?"', others) == []


def test_links_and_the_primary_action_are_ink():
    assert re.search(r"color:\s*(?:inherit|var\(--fg\))", next(d for s, d in rules() if s == "a"))
    cta = next(d for s, d in rules() if s == ".btn.solid, .btn[aria-pressed=\"true\"]")
    assert "background: var(--fg)" in cta and "color: var(--bg)" in cta
    assert re.search(r'<a class="btn solid" id="lab-link" href="lab/"', BODY)


def test_figures_tables_and_references_have_no_box():
    for selector in (".fig", "figure", ".tablewrap", "table", ".ref", ".hyp", ".flags", ".defs > div"):
        for s, d in rules():
            if selector in [norm(x) for x in s.split(",")]:
                assert not re.search(r"(?<![\w-])(?:border|outline|box-shadow):(?!\s*(?:0|none)\b)", d), (s, d)
                assert not re.search(r"background(?:-color)?:\s*var\(--surface-2", d), (s, d)
    assert "dashed" not in CSS and "dotted" not in CSS
    cells = next(d for s, d in rules() if s == "th, td")
    assert "border-bottom: 1px solid var(--line)" in cells and "border-left" not in cells


def test_the_template_chrome_is_gone():
    for text in (BODY, PAGE):
        for word in ('class="eyebrow"', 'class="rail"', 'class="ruler"', "Interactive explainer"):
            assert word not in text, word
    assert not re.search(r"\.(?:eyebrow|rail|ruler|card|hero[\w-]*)\b", CSS)


# ---- the folds ------------------------------------------------------------------------------------------------

FOLDS = ["steps", "load", "offsets", "flags", "graph", "systems", "method", "profiles", "scenarios", "grading", "sources", "built"]


def fold(ident: str) -> str:
    m = re.search(rf'<details id="{ident}"[^>]*>.*?</details>', BODY, re.S)
    assert m, f"no fold {ident}"
    return m.group(0)


def test_the_folds_are_closed_when_the_page_opens_and_each_starts_with_its_summary():
    assert re.findall(r'<details id="([\w-]+)"', BODY) == FOLDS
    assert BODY.count("<details") == len(FOLDS) and not re.search(r"<details[^>]*\bopen\b", BODY)
    for ident in FOLDS:
        assert re.match(r"<details[^>]*>\s*<summary>", fold(ident)), ident
        assert "<details" not in fold(ident)[8:], f"{ident} holds a fold of its own"
    reference = BODY[BODY.index('<section id="reference"'):]
    assert re.findall(r'<details id="([\w-]+)"', reference) == FOLDS[5:]


def test_every_table_but_the_one_of_the_same_sample_is_in_a_fold():
    held = {"load": "c.t.cap", "offsets": "ph.t.cap", "flags": "a.m.cap", "profiles": "m.pr.cap", "scenarios": "m.sc.cap", "grading": "m.g.h1"}
    for ident, key in held.items():
        assert fold(ident).count("<table") == 1 and f'data-i18n="{key}"' in fold(ident), ident
    main_line = re.sub(r"<details.*?</details>", "", BODY, flags=re.S)
    assert main_line.count("<table") == 1 and 'data-i18n="a.rec.cap"' in main_line
    assert 'id="flag-toggles"' in fold("flags") and 'id="flag-presets"' in main_line
    assert "<!--SOURCES-->" in fold("sources")
    assert 'data-step-li="1"' in fold("steps") and 'data-step-li="5"' in fold("graph")


def test_the_headings_go_down_one_level_at_a_time():
    levels = [int(n) for n in re.findall(r"<h([1-6])\b", BODY)]
    assert levels[0] == 1 and levels.count(1) == 1
    assert [(a, b) for a, b in zip(levels, levels[1:]) if b > a + 1] == []


def test_theme_and_story_mode_stand_at_the_end_of_the_page_under_display():
    foot = BODY[BODY.index('<footer class="foot">'):BODY.index("</footer>")]
    assert BODY.index("</main>") < BODY.index('<footer class="foot">')
    for ident in ("theme-select", "story-toggle", "story-note"):
        assert f'id="{ident}"' in foot, ident
    assert re.search(r'role="group" aria-labelledby="h-display"', foot) and english("ui.display") == "Display"
    header = BODY[BODY.index('<header class="top">'):BODY.index("</header>")]
    assert re.findall(r'<(?:a|button|select)\b[^>]*\bid="([\w-]+)"', header) == ["lab-link", "lang-toggle"]


# ---- nothing left the page ---------------------------------------------------------------------------------------


def test_every_text_of_the_page_before_the_rework_is_still_on_it_word_for_word():
    now = {k: norm(v[0]) for k, v in Walk(BODY).english.items()}
    kept = {k: t for k, t in BEFORE["texts"].items() if k not in GONE | RENAMED | REWORDED}
    assert len(kept) > 370
    assert {k: (t, now.get(k)) for k, t in kept.items() if now.get(k) != t} == {}
    assert GONE & set(now) == set() and REWORDED <= set(now)


def test_every_source_id_every_reference_and_every_provisional_mark_is_still_on_the_page():
    src = Counter(re.findall(r'data-src="([^"]+)"', BODY))
    assert Counter(BEFORE["data_src"]) - src == Counter(), "a data-src was dropped"
    assert Counter(BEFORE["provisional_refs"]) - Counter(re.findall(r'data-provisional-refs="([^"]+)"', BODY)) == Counter()
    built = re.findall(r'data-src="([^"]+)"', PAGE)
    assert set(BEFORE["ids"]) <= set(re.findall(r"\b[SA]\d{3}\b", " ".join(built)))
    assert re.findall(r'<li data-src="(S\d{3})"', PAGE) == BEFORE["sources"]


def test_every_figure_and_every_table_is_still_on_the_page():
    titles = Counter(re.findall(r'<title id="[^"]+"[^>]*>(.*?)</title>', BODY))
    assert Counter(BEFORE["figures"]) - titles == Counter()
    assert BODY.count("<table") == BEFORE["tables"]
    assert 'src="media/plant.jpg"' in BODY


@pytest.mark.parametrize("key, text", [
    ("p.k.readd", "every figure carries a ledger id and a grade: sourced, proxy, derived or assumed. The word provisional after an id marks a provisional figure."),
    ("fig.grade", "id, grade"), ("l.p1", "One in-process sample"), ("l.p2", "Cross-batch pool (many-to-many)"), ("ly.truth", "Truth world (hidden state, true times)")])
def test_the_reworded_texts_describe_what_is_drawn_now(key, text):
    assert english(key) == text
    assert "칩" not in KO[key] and "점선" not in KO[key]
