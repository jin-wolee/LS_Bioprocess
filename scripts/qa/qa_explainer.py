"""The checks of scripts/qa/qa_infographic.py that hold the rework of 2026-12-23 (docs/design/explainer_ui.md section 1): the opening, the folds by keyboard, the three doors, motion and story mode.

Checks take (browser, url) and return a Result; they never exit or print. The pure helpers are unit-tested in tests/test_qa_infographic.py.
"""
from __future__ import annotations

from qa_checks import RING_JS, VIEWPORTS, Result, apply_state, open_page

DOORS = {"door-sample": "lab/#/lineage", "door-records": "lab/#/home", "door-plant": "lab/#/plant"}  # the route of each door; tests/test_explainer_rework.py holds the query of the first
OPENING = ["h1", "#timeline .tl-body", "#timeline figcaption", "#join-result", ".notice", "#doors"]  # the parts of the opening, from the top; the fold of the steps lies between the readings and the notice


# ---- pure helpers ------------------------------------------------------------------------------------------


def stacked(parts: list[tuple[str, float, float]]) -> list[str]:
    """What is wrong with the order of (name, top, bottom) from the top of the page down: a part that starts more than a pixel above the end of the one before it."""
    return [f"{b[0]} starts at {b[1]:g}, above the end of {a[0]} ({a[2]:g})" for a, b in zip(parts, parts[1:]) if b[1] < a[2] - 1]


def thumb_centre(left: float, width: float, thumb: float, value: float, lo: float, hi: float) -> float:
    """Where the centre of the thumb of a range control stands: it runs from half a thumb inside the left end to half a thumb inside the right end."""
    return left + thumb / 2 + (width - thumb) * (value - lo) / (hi - lo)


def door_problems(found: dict, base: str) -> list[str]:
    problems = []
    for ident, route in DOORS.items():
        d = found.get(ident)
        if d is None:
            problems.append(f"{ident} is missing")
            continue
        path = d["href"].removeprefix(base).split("?")[0]
        if path != route:
            problems.append(f"{ident} leads to {path}, not {route}")
        if not d["shown"]:
            problems.append(f"{ident} is not on screen")
        if ident == "door-plant" and "WebGL" not in d["line"]:
            problems.append("the line of door-plant does not say what happens without WebGL")
    return problems


# ---- the opening ---------------------------------------------------------------------------------------------

BOXES_JS = """sels => sels.map(s => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.height > 0 ? [s, r.top + scrollY, r.bottom + scrollY] : [s, null, null]; })"""
SLIDER_JS = """() => {
  const s = document.querySelector('#timeline-slider'), r = s.getBoundingClientRect();
  const mark = [...document.querySelectorAll('svg.tl .tl-move circle')].map(c => c.getBoundingClientRect()).find(b => b.width > 0);
  const shown = [...document.querySelectorAll('#join-result p')].filter(p => p.getClientRects().length).map(p => p.dataset.i18n);
  return {left: r.left, width: r.width, thumb: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--thumb')), lo: +s.min, hi: +s.max,
          mark: mark ? mark.left + mark.width / 2 : null, shown, drawings: [...document.querySelectorAll('svg.tl')].filter(x => x.getClientRects().length).length};
}"""


def check_opening(browser, url) -> Result:
    """The question, then the timeline with its slider on the first screen at both widths and in both languages; the thumb under the mark; the second reading follows the slider."""
    problems, data = [], {}
    for vp, size in VIEWPORTS.items():
        for lang in ("en", "ko"):
            with open_page(browser, url, size) as (page, _):
                apply_state(page, "light", lang)
                page.evaluate("document.fonts.ready")
                boxes = page.evaluate(BOXES_JS, OPENING)
                where = f"{vp}/{lang}"
                problems += [f"{where}: {s} is not drawn" for s, top, _ in boxes if top is None]
                problems += [f"{where}: {p}" for p in stacked([tuple(b) for b in boxes if b[1] is not None])]
                if boxes[1][2] is not None and boxes[1][2] > size[1]:
                    problems.append(f"{where}: the timeline with its slider ends at {boxes[1][2]:.0f}, below the first screen ({size[1]})")
                off = []
                for value, reading in ((525, "r.agree"), (539, "r.agree"), (540, "r.gap"), (565, "r.gap"), (615, "r.gap")):
                    page.fill("#timeline-slider", str(value))
                    s = page.evaluate(SLIDER_JS)
                    if s["shown"] != ["r.draw", reading]:
                        problems.append(f"{where}: at minute {value} the readings shown are {s['shown']}")
                    if s["drawings"] != 1 or s["mark"] is None:
                        problems.append(f"{where}: {s['drawings']} drawings of the timeline are shown")
                        break
                    off.append(abs(s["mark"] - thumb_centre(s["left"], s["width"], s["thumb"], value, s["lo"], s["hi"])))
                if off and max(off) > 1.5:
                    problems.append(f"{where}: the thumb stands {max(off):.1f} px off the mark of the measurement")
                data[where] = {"boxes": boxes, "off": off}
    ends = ", ".join(f"{k} {v['boxes'][1][2]:.0f}" for k, v in data.items() if v["boxes"][1][2] is not None)
    worst = max((o for v in data.values() for o in v["off"]), default=0)
    return Result("opening", not problems, "; ".join(problems[:4]) or f"question, timeline, readings, notice, doors in order; the timeline ends at {ends} px; thumb at most {worst:.1f} px off the mark", {**data, "problems": problems})


# ---- the folds -------------------------------------------------------------------------------------------------


def check_folds(browser, url) -> Result:
    """Every fold is closed when the page opens; Tab reaches each summary with a visible focus, Enter opens it, its content is drawn, and Space closes it."""
    with open_page(browser, url) as (page, _):
        ids = page.eval_on_selector_all("details", "els => els.map(d => d.id)")
        problems = [f"#{i} is open when the page opens" for i in page.eval_on_selector_all("details[open]", "els => els.map(d => d.id)")]
        flat = page.evaluate("() => {" + RING_JS + " return Object.fromEntries([...document.querySelectorAll('summary')].map(s => [s.parentElement.id, ring(s)])); }")
        reached, tabs = [], 0
        while len(reached) < len(ids) and tabs < 200:
            page.keyboard.press("Tab")
            tabs += 1
            here = page.evaluate("() => {" + RING_JS + " const e = document.activeElement; return e && e.tagName === 'SUMMARY' ? [e.parentElement.id, ring(e)] : null; }")
            if not here or here[0] in reached:
                continue
            ident = here[0]
            reached.append(ident)
            if here[1] == flat[ident]:
                problems.append(f"#{ident}: no visible focus on its summary")
            page.keyboard.press("Enter")
            state = page.evaluate("id => { const d = document.getElementById(id), kids = [...d.children].slice(1); return [d.open, kids.length > 0 && kids.some(k => k.getClientRects().length > 0)]; }", ident)
            if state != [True, True]:
                problems.append(f"#{ident}: Enter leaves it open={state[0]}, content drawn={state[1]}")
            page.keyboard.press("Space")
            if page.evaluate("id => document.getElementById(id).open", ident):
                problems.append(f"#{ident}: Space does not close it")
    problems += [f"#{i}: Tab does not reach its summary" for i in ids if i not in reached]
    return Result("folds", bool(ids) and not problems, "; ".join(problems[:4]) or f"{len(ids)} folds closed at first, each reached by Tab, opened by Enter and closed by Space", {"folds": ids, "reached": reached, "problems": problems})


# ---- the doors ---------------------------------------------------------------------------------------------------

DOORS_JS = """() => Object.fromEntries([...document.querySelectorAll('#doors a')].map(a => [a.id, {href: a.href, shown: a.getClientRects().length > 0, text: a.textContent.trim(), line: (a.parentElement.querySelector('p') || {textContent: ''}).textContent.trim()}]))"""


def check_doors(browser, url) -> Result:
    """The three doors with their routes at both widths and in both languages. This server holds the explainer alone, so the check reads the addresses and does not follow them into the lab."""
    problems, texts = [], []
    for vp, size in VIEWPORTS.items():
        for lang in ("en", "ko"):
            with open_page(browser, url, size) as (page, _):
                apply_state(page, "light", lang)
                found = page.evaluate(DOORS_JS)
            problems += [f"{vp}/{lang}: {p}" for p in door_problems(found, url)]
            texts.append([d["text"] for d in found.values()])
    return Result("doors", not problems, "; ".join(problems[:4]) or f"three doors: {', '.join(texts[0])} ({', '.join(texts[1])})", {"texts": texts, "problems": problems})


# ---- motion and story mode ------------------------------------------------------------------------------------------

STORY_JS = """() => ({on: document.querySelector('#story-toggle').getAttribute('aria-pressed') === 'true', disabled: document.querySelector('#story-toggle').getAttribute('aria-disabled') === 'true',
  note: !document.querySelector('#story-note').hidden, steps: [...document.querySelectorAll('[data-step-li]')].filter(x => x.getClientRects().length).length, all: document.querySelectorAll('[data-step-li]').length,
  open: [...document.querySelectorAll('details[open]')].map(d => d.id), running: document.getAnimations().length, smooth: getComputedStyle(document.documentElement).scrollBehavior})"""


def check_motion(browser, url) -> Result:
    """Under reduced motion story mode is off and says why, and nothing moves. Otherwise story mode opens the folds of its steps, the figure of the timeline stays above the active step, and turning it off closes them."""
    problems = []
    with open_page(browser, url) as (page, _):
        page.emulate_media(reduced_motion="reduce")
        page.reload(wait_until="load")
        page.focus("#story-toggle")  # the button says aria-disabled and can take the focus, so a reader can press it and hear why
        page.keyboard.press("Enter")
        s = page.evaluate(STORY_JS)
        if s["on"] or not s["disabled"] or not s["note"] or s["running"] or s["smooth"] != "auto":
            problems.append(f"reduced motion: {s}")
    overlaps = []
    with open_page(browser, url, (1280, 720)) as (page, _):
        if page.evaluate("document.getAnimations().length"):
            problems.append("something moves when the page opens")
        page.click("#story-toggle")
        s = page.evaluate(STORY_JS)
        if not s["on"] or s["steps"] != s["all"] or s["open"] != ["steps", "graph"]:
            problems.append(f"story mode on: {s}")
        for n in range(1, 5):  # bring each step of the timeline to the middle of the band in which it is active
            page.evaluate("n => { const r = document.querySelector('#steps [data-step-li=\"' + n + '\"]').getBoundingClientRect(); scrollBy({top: r.top + r.height / 2 - innerHeight * .68, behavior: 'instant'}); }", n)
            page.wait_for_timeout(200)
            at = page.evaluate("""() => { const a = document.querySelector('#steps .is-active'), f = document.querySelector('#timeline').getBoundingClientRect();
                return {step: a ? a.dataset.stepLi : null, top: a ? a.getBoundingClientRect().top : 0, figTop: f.top, figEnd: f.bottom}; }""")
            if at["step"] != str(n):
                problems.append(f"story mode: step {n} is not the active one ({at['step']})")
            overlaps.append(max(0, at["figEnd"] - at["top"]))
            if overlaps[-1] > 0 or at["figEnd"] <= 0:
                problems.append(f"story mode: at step {n} the figure ends at {at['figEnd']:.0f} and the step starts at {at['top']:.0f}")
        page.click("#story-toggle")
        if page.evaluate(STORY_JS)["open"]:
            problems.append("story mode off: its folds stay open")
    return Result("motion", not problems, "; ".join(problems[:3]) or "reduced motion: story mode off with its note, nothing runs; story mode opens its two folds, the figure never covers the active step, off closes them", {"problems": problems, "overlaps": overlaps})
