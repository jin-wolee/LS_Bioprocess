"""What the reworked explainer does in a browser (docs/design/explainer_ui.md section 1): the source references in words, the preset switch over the table of the one sample, and story mode with its folds.

Headless Chromium, skipped where it is not installed. The texts and sets are typed by hand from the design note. The opening, the folds by keyboard, the doors and motion are checks of scripts/qa/qa_infographic.py.
"""
from __future__ import annotations

import sys

import pytest

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
from qa_build import serve  # noqa: E402


@pytest.fixture(scope="module")
def site():
    from playwright.sync_api import sync_playwright

    with serve(REPO / "site" / "infographic") as url, sync_playwright() as pw:
        try:
            browser = pw.chromium.launch(headless=True)
        except Exception as e:  # browser binary missing
            pytest.skip(f"headless chromium not available: {e}")
        yield browser, url
        browser.close()


@pytest.fixture
def visit(site):
    browser, url = site
    contexts = []

    def go(width=1280, **options):
        ctx = browser.new_context(viewport={"width": width, "height": 800}, locale="en-US", **options)
        contexts.append(ctx)
        page = ctx.new_page()
        page.goto(url, wait_until="load")
        return page

    yield go
    for ctx in contexts:
        ctx.close()


def ref(page, selector: str) -> str:
    return " ".join(page.text_content(f"{selector} .ref").split())


def test_a_reference_gives_the_ids_and_the_weakest_grade_in_words_and_says_provisional_after_the_weak_id_only(visit):
    page = visit()
    assert ref(page, "#timeline figcaption") == "A102, assumed"  # the reference of a figure ends its caption
    assert ref(page, '[data-i18n="c.load"]') == "A074, A001, A014 provisional, A015, assumed"
    assert ref(page, '[data-i18n="s.vend"]') == "S042 provisional, S043 provisional"
    assert ref(page, '[data-i18n="t.ph"]') == "S013"  # a source has no grade of its own
    assert ref(page, "#load caption") == "A074, A098, assumed"


def test_the_references_follow_the_language_and_leave_no_trace_in_the_text_that_is_kept(visit):
    page = visit()
    count, text = page.locator(".ref").count(), page.text_content('[data-i18n="c.load"]')
    page.click("#lang-toggle")
    assert ref(page, '[data-i18n="c.load"]') == "A074, A001, A014 잠정, A015, 가정" and page.locator(".ref").count() == count
    page.click("#lang-toggle")
    assert page.text_content('[data-i18n="c.load"]') == text and page.locator(".ref").count() == count


def test_every_element_with_a_source_shows_one_reference_with_its_ids_and_none_of_them_is_a_box(visit):
    page = visit()
    wrong = page.evaluate("""() => [...document.querySelectorAll('[data-src]:not(.nochip)')].filter(el => {
      const own = [...el.querySelectorAll('.ref')].filter(r => r.parentElement.closest('[data-src]') === el || r.parentElement === el);
      return own.length !== 1 || el.dataset.src.split(' ').some(id => !own[0].textContent.includes(id));
    }).map(el => el.dataset.src)""")
    assert wrong == []
    styles = page.evaluate("[...document.querySelectorAll('.ref')].map(r => { const c = getComputedStyle(r); return [c.borderTopWidth, c.backgroundColor]; }).filter((s, i, a) => a.findIndex(o => o.join() === s.join()) === i)")
    assert styles == [["0px", "rgba(0, 0, 0, 0)"]]


def test_without_the_script_the_style_sheet_prints_the_same_ids_and_words(visit):
    page = visit(java_script_enabled=False)
    # with scripts off the page cannot be asked for a computed style, so the rule is read through a page that has them: the attribute that switches the rule off is taken away
    assert page.locator(".ref").count() == 0
    page = visit()
    page.evaluate("document.documentElement.removeAttribute('data-refs')")
    after = lambda s: page.evaluate("s => getComputedStyle(document.querySelector(s), '::after').content", s)
    assert after('[data-i18n="c.hyp"]') == '" A016, assumed"'
    assert after('[data-i18n="t.proxy"]') == '" A046, proxy, provisional"'
    assert after('[data-i18n="t.ph"]') == '" S013"'
    assert after('[data-i18n="s.vend"]') == '" S042 S043, provisional"'


COLUMNS = "() => [...document.querySelectorAll('#rec-table thead th')].filter(t => t.getClientRects().length).map(t => t.textContent)"


def test_the_preset_switch_marks_its_record_and_on_a_phone_shows_that_record_alone(visit):
    wide, phone = visit(), visit(width=390)
    assert wide.evaluate(COLUMNS) == ["Field", "A", "B", "C"] and phone.evaluate(COLUMNS) == ["Field", "C"]
    for preset in ("A", "B", "C"):
        for page in (wide, phone):
            page.click(f'#flag-presets [data-preset="{preset}"]')
        assert wide.get_attribute("#rec-table", "data-now") == preset and wide.evaluate(COLUMNS) == ["Field", "A", "B", "C"]
        assert phone.evaluate(COLUMNS) == ["Field", preset]
        assert phone.evaluate("document.documentElement.scrollWidth <= innerWidth && (e => e.scrollWidth <= e.clientWidth + 1)(document.querySelector('#rec-table').parentElement)")
    wide.evaluate("document.querySelector('#flags').open = true")
    wide.uncheck("#flag-two_clocks")  # a set of flags of the reader's own has no column: the last record stays marked, no preset is pressed
    assert wide.get_attribute("#rec-table", "data-now") == "C" and wide.locator('#flag-presets [aria-pressed="true"]').count() == 0


def test_a_status_keeps_its_colour_in_the_marked_record_and_in_the_others(visit):
    page = visit()
    colour = "s => getComputedStyle(document.querySelector(s)).color"
    want = {t: page.evaluate("t => { const s = document.body.appendChild(document.createElement('span')); s.style.color = `var(${t})`; const c = getComputedStyle(s).color; s.remove(); return c; }", t) for t in ("--ok", "--dev")}
    for preset in ("A", "C"):
        page.click(f'#flag-presets [data-preset="{preset}"]')
        assert page.evaluate(colour, "#rec-table .cell-ok") == want["--ok"] and page.evaluate(colour, "#rec-table .cell-dev") == want["--dev"]


# The cells of the load table: the text as the reader sees it (a no-break space reads as a space) and the number of lines it takes.
LOAD_CELLS = """() => [...document.querySelectorAll('#load tbody td')].map(td => {
  const r = document.createRange(); r.selectNodeContents(td);
  return [td.textContent.replace(/\\u00a0/g, ' '), new Set([...r.getClientRects()].map(b => Math.round(b.bottom))).size];
})"""


@pytest.mark.parametrize("width", [390, 1280])
def test_a_number_of_the_load_table_stays_on_one_line_with_its_unit_and_the_korean_writes_the_unit_as_its_text_does(visit, width):
    page = visit(width)
    page.evaluate("document.querySelector('#load').open = true")
    english = [["1200 min", 1], ["172.8 min", 1], ["14.4 %", 1], ["2880 min", 1], ["172.8 min", 1], ["6.0 %", 1]]
    assert page.evaluate(LOAD_CELLS) == english
    page.click("#lang-toggle")
    # the paragraph over the table says 172.8분 (c.load), and a share is written 65% (c.hyp)
    assert page.evaluate(LOAD_CELLS) == [["1200분", 1], ["172.8분", 1], ["14.4%", 1], ["2880분", 1], ["172.8분", 1], ["6.0%", 1]]
    page.click("#lang-toggle")
    assert page.evaluate(LOAD_CELLS) == english


OPEN = "() => [...document.querySelectorAll('details[open]')].map(d => d.id)"


def test_story_mode_opens_the_folds_of_its_steps_and_closes_only_the_ones_it_opened(visit):
    page = visit()
    page.evaluate("document.querySelector('#graph').open = true")  # the reader opened this one
    page.click("#story-toggle")
    assert page.evaluate(OPEN) == ["steps", "graph"]
    page.click("#story-toggle")
    assert page.evaluate(OPEN) == ["graph"]


def test_the_readings_of_the_step_fold_follow_the_slider(visit):
    page = visit()
    page.evaluate("document.querySelector('#steps').open = true")
    shown = "() => [...document.querySelectorAll('#readings [data-show]')].filter(e => e.getClientRects().length).map(e => e.dataset.show)"
    # hold_time = measurement - 4.5 min run - 08:40; 08:45 gives 0.5, 09:25 gives 40.5, 10:15 gives 90.5 (thresholds 30 and 55)
    for minute, hold, states in ((525, "0.5 min", ["agree", "within"]), (565, "40.5 min", ["gap", "over30"]), (615, "90.5 min", ["gap", "over55"])):
        page.fill("#timeline-slider", str(minute))
        assert page.text_content("#r-hold") == hold and page.evaluate(shown) == states
