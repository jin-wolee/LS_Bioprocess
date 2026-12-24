"""The check `plant_layout` of the headless QA of the plant (docs/design/plant_ui.md section 13): the scene owns the screen.

Given a first visit at 1440 by 900, in both languages, the plant entered from Home: the page is at its top, the header is one row, the interface takes at most the limit of what is under it and nothing of
its middle third; at 1280 and 1440 the bar is one row whose parts stand apart, in the faces of the page and in Arial; the rail closes to a strip that gives the scene its room; at 390 by 844 the header is one row and the scene is at least as tall as the screen is
wide; the interface is set in Archivo from the files of the page, which the first load brings for every screen and entering the plant does not ask for again, and the header, the first paint and the bar are the same in shape while that file has not come and when it never comes; Tab reaches every control of the header (behind Menu on a phone), of the rail and of the bar, in that order; a vessel wears its id while its button has the focus or the pointer is on it, and at rest only in a state worth reading; and with every section of the rail open no text is below AA in any theme or language. The
screenshots go to `layout/` under the output directory. The pure rules are in qa_plant_layout_helpers.py. A check takes a browser and the URL of the served build and returns a Result; it never exits or prints.
"""
from __future__ import annotations

from pathlib import Path

from qa_checks import Result, first_line, fmt_ratio
from qa_infographic import CONTRAST_JS, contrast_rows
from qa_lab_browser import open_lab
from qa_lab_helpers import LANGS
from qa_plant_a11y_helpers import contrast_problems
from qa_plant_a11y_layout import THEMES
from qa_plant_browser import apply_plant_state, open_plant, pause, seek, settle, settle_camera, wait_scene
from qa_plant_helpers import PLANT_VIEWPORTS, SHOT_INSTANTS
from qa_plant_layout_helpers import BAR, HEADER, RAIL, STRIP_LIMIT, archivo_problems, bar_problems, first_paint_problems, phone_problems, reach_problems, share

WIDE = (1440, 900)
PHONE = PLANT_VIEWPORTS["390"]
# Points over what is under the header, 48 by 48: whether something other than the scene (its canvas or its labels) is on top. `third` keeps the middle third both ways.
COVER_JS = """(third) => { const top = Math.max(0, document.querySelector('header.top').getBoundingClientRect().bottom), n = 48, out = [];
  for (let i = third ? n / 3 : 0; i < (third ? 2 * n / 3 : n); i++) for (let j = third ? n / 3 : 0; j < (third ? 2 * n / 3 : n); j++) {
    const e = document.elementFromPoint((i + 0.5) * innerWidth / n, top + (j + 0.5) * (innerHeight - top) / n); out.push(!(e && e.closest('#plant'))); }
  return out; }"""
CENTRES_JS = "() => [...document.querySelectorAll('header.top :is(a, button, select, strong, .mark)')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 2 && r.height > 2).map((r) => (r.top + r.bottom) / 2)"
# The part of the scene that is in the view and that nothing covers: from the first to the last row of points over the middle of the scene where the scene itself is on top.
IN_VIEW_JS = """() => { const r = document.querySelector('#plant')?.getBoundingClientRect(); if (!r) return null; let h = 0;
  for (let y = Math.max(0, Math.ceil(r.top)); y < Math.min(innerHeight, r.bottom); y++) { const e = document.elementFromPoint((r.left + r.right) / 2, y); if (e && e.closest('#plant')) h++; }
  return {x: r.x, y: r.y, w: r.width, h}; }"""
BAR_JS = """() => ['.plant-time-buttons', '.plant-speeds', '.plant-scrub-box', '.plant-bar'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return {name: s, x: r.x, y: r.y, w: r.width, h: r.height}; })"""
TAGGED_JS = "() => [...document.querySelectorAll('.plant-label-vessel')].filter((e) => e.style.visibility === 'visible').map((e) => e.textContent)"
MET_JS = "(wanted) => { const e = document.activeElement; return e ? wanted.filter((s) => e.matches(s)) : []; }"
FACES_JS = "() => [...document.fonts].map((f) => ({family: f.family.replaceAll('\"', ''), status: f.status}))"
OPEN_ALL_JS = "() => document.querySelectorAll('.plant-rail details').forEach((d) => { d.open = true; })"


def tab_through(page, wanted: list[str], limit: int = 160) -> list[str]:
    """The selectors of `wanted` that Tab met, in the order it first met them, from the top of the page."""
    met: list[str] = []
    page.evaluate("() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }")
    page.focus(".skip")
    for _ in range(limit):
        page.keyboard.press("Tab")
        met += [s for s in page.evaluate(MET_JS, wanted) if s not in met]
        if len(met) == len(wanted):
            break
    return met


def wide(browser, url, out: Path, lang: str, shares: dict) -> list[str]:
    """The first paint of a first visit at 1440 by 900."""
    with open_plant(browser, url, WIDE, lang=lang, seen=False) as (page, errors, _):
        wait_scene(page)
        page.wait_for_selector("[data-tour=offer]", timeout=15_000)
        settle(page, 3)
        covered = page.evaluate(COVER_JS, False)
        shares[lang] = round(share(covered), 3)
        problems = first_paint_problems(page.evaluate("scrollY"), page.evaluate(CENTRES_JS), covered, page.evaluate(COVER_JS, True))
        page.screenshot(path=str(out / "layout" / f"first_{WIDE[0]}x{WIDE[1]}_{lang}.png"))
        return problems + [f"console: {e[:140]}" for e in errors]


def rail(browser, url, out: Path, lang: str, shares: dict) -> list[str]:
    """Tab meets the header, the rail and the bar in that order; the rail closes to a strip and gives the scene its room."""
    with open_plant(browser, url, WIDE, lang=lang) as (page, _, _):
        wait_scene(page)
        problems = reach_problems(tab_through(page, HEADER + RAIL + BAR), HEADER + RAIL + BAR)
        page.click("[data-sheet-toggle][aria-expanded=true]", timeout=5_000)
        settle(page, 3)
        covered = page.evaluate(COVER_JS, False)
        shares[f"{lang} closed"] = round(share(covered), 3)
        if share(covered) > STRIP_LIMIT:
            problems.append(f"with the rail closed the interface takes {share(covered):.0%}, over {STRIP_LIMIT:.0%}")
        page.screenshot(path=str(out / "layout" / f"closed_{WIDE[0]}x{WIDE[1]}_{lang}.png"))
        return problems


def labels(browser, url) -> list[str]:
    """At an instant of the night when no vessel is in a state worth reading none wears its id; the button of a reactor in the objects list puts it on while it has the focus, and so does the pointer on the vessel."""
    problems: list[str] = []
    with open_plant(browser, url, WIDE) as (page, _, _):
        wait_scene(page)
        pause(page)
        seek(page, SHOT_INSTANTS["night"])
        settle(page, 4)
        seen = [page.evaluate(TAGGED_JS)]
        page.focus("[data-object-key='reactor:U05']")
        settle(page, 3)
        seen.append(page.evaluate(TAGGED_JS))
        page.evaluate("document.activeElement.blur()")
        settle(page, 3)
        seen.append(page.evaluate(TAGGED_JS))
        page.click("[data-object-key='reactor:U05']")
        page.wait_for_function("() => !!document.activeElement?.closest('[data-plant-panel=reactor]')", timeout=10_000)  # the panel listens for Escape from the moment it has the focus
        page.keyboard.press("Escape")
        page.wait_for_selector("[data-plant-panel=reactor]", state="detached", timeout=5_000)
        page.wait_for_function("() => document.activeElement?.dataset.objectKey === 'reactor:U05'", timeout=5_000)  # the focus goes back to the button when the panel is gone, and the page scrolls to it
        page.evaluate("() => { document.activeElement.blur(); window.scrollTo(0, 0); }")
        settle_camera(page)
        box = page.locator("canvas.plant-canvas").bounding_box()
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        settle(page, 4)
        seen.append(page.evaluate(TAGGED_JS))
        if page.evaluate("document.querySelector('canvas.plant-canvas').style.cursor") != "pointer":
            problems.append("the pointer on a vessel does not say that it can be picked")
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + 4)
        settle(page, 4)
        seen.append(page.evaluate(TAGGED_JS))
    if seen != [[], ["U05"], [], ["U05"], []]:
        problems.append(f"the vessels that wear their id at rest, with the focus on U05, without it, with the pointer on it and off it are {seen}, expected none, U05, none, U05, none")
    return problems


def bar(browser, url, lang: str) -> list[str]:
    """The bar is one row with its parts apart at 1280 and at 1440, in the faces the page asks for and in Arial, which a reader may get until they have come."""
    problems: list[str] = []
    for size in (PLANT_VIEWPORTS["1280"], WIDE):
        with open_plant(browser, url, size, lang=lang) as (page, _, _):
            wait_scene(page)
            for face, css in (("its own faces", ":root {}"), ("Arial", "body:has(main[data-screen=plant]) { --font-text: Arial, sans-serif !important; --font-mono: 'Courier New', monospace !important; }")):
                page.add_style_tag(content=css)
                settle(page, 2)
                problems += bar_problems(page.evaluate(BAR_JS), f"{size[0]} in {face}")
                over = page.evaluate("() => { const b = document.querySelector('.plant-bottom').getBoundingClientRect(), a = document.querySelector('.plant-bar').getBoundingClientRect(); return a.right - b.right; }")
                if over > 0:
                    problems.append(f"{size[0]} in {face}: the actions run {over:.0f} px past the window")
    return problems


def phone(browser, url, out: Path, lang: str) -> list[str]:
    """The first paint of a first visit at 390 by 844."""
    with open_plant(browser, url, PHONE, lang=lang, seen=False) as (page, errors, _):
        wait_scene(page)
        page.wait_for_selector("[data-tour=offer]", timeout=15_000)
        settle(page, 3)
        problems = phone_problems(page.evaluate("scrollY"), page.evaluate(CENTRES_JS), page.evaluate(IN_VIEW_JS), PHONE[0])
        page.screenshot(path=str(out / "layout" / f"first_{PHONE[0]}x{PHONE[1]}_{lang}.png"))
        return problems + [f"console: {e[:140]}" for e in errors]


def fonts(browser, url) -> list[str]:
    """Home asks for the one Archivo file, once, and is set in it, before the plant and after it; entering the plant does not ask for it again. While the file has not come to Home, and when it never does, the header of
    Home is one row at both widths (the plant's is held by `without_archivo`)."""
    problems: list[str] = []
    with open_lab(browser, url, WIDE) as (page, _, requests):
        files = lambda: [u.rsplit("/", 1)[-1] for u in requests if u.endswith(".woff2")]  # noqa: E731 - the log grows, so it is read again after each part
        settled = lambda: page.evaluate("document.fonts.ready.then(() => getComputedStyle(document.body).fontFamily)")  # noqa: E731
        page.wait_for_selector("#main[data-ready=true][data-screen=home]", timeout=60_000)
        families, home = [settled()], files()
        page.click("#enter-plant")
        wait_scene(page)
        settled()
        problems += archivo_problems(home, files()[len(home):], page.evaluate(FACES_JS))
        page.click("#nav-home")
        page.wait_for_selector("#main[data-screen=home]", timeout=10_000)
        families.append(settled())
        problems += [f"Home is set in {f}" for f in families if not f.lstrip('"').startswith("Archivo")]
    for size in (WIDE, PHONE):
        for how in ("failed", "late"):
            ctx, held = browser.new_context(viewport={"width": size[0], "height": size[1]}, locale="en-US"), []
            try:
                page = ctx.new_page()
                page.route("**/archivo*.woff2", (lambda route: route.abort()) if how == "failed" else (lambda route: held.append(route)))
                page.goto(url, wait_until="domcontentloaded")
                page.wait_for_selector("#main[data-ready=true][data-screen=home]", timeout=60_000)
                away = not any(f["family"] == "Archivo" and f["status"] == "loaded" for f in page.evaluate(FACES_JS))
                found = first_paint_problems(page.evaluate("scrollY"), page.evaluate(CENTRES_JS), [False], [False]) + ([] if away else ["Archivo was loaded: the check did not keep it away"])
                problems += [f"Home at {size[0]} with Archivo {how}: {p}" for p in found]
            finally:
                for route in held:
                    route.abort()
                ctx.close()
    return problems


def without_archivo(browser, url, size, lang: str, how: str) -> list[str]:
    """The first paint with the file of Archivo not there: `late` (asked for and never answered while the check looks) or `failed`."""
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, locale="en-US")
    held: list = []
    try:
        ctx.add_init_script(f"try {{ localStorage.setItem('sll.lang', '{lang}'); }} catch (e) {{}}")
        page = ctx.new_page()
        page.route("**/archivo*.woff2", (lambda route: route.abort()) if how == "failed" else (lambda route: held.append(route)))
        page.goto(url.rstrip("/") + "/#/plant", wait_until="domcontentloaded")
        wait_scene(page)
        page.wait_for_selector("[data-tour=offer]", timeout=15_000)
        settle(page, 3)
        problems = [] if not [f for f in page.evaluate(FACES_JS) if f["family"] == "Archivo" and f["status"] == "loaded"] else ["Archivo was loaded: the check did not keep it away"]
        if size == PHONE:
            return problems + phone_problems(page.evaluate("scrollY"), page.evaluate(CENTRES_JS), page.evaluate(IN_VIEW_JS), PHONE[0])
        return problems + first_paint_problems(page.evaluate("scrollY"), page.evaluate(CENTRES_JS), page.evaluate(COVER_JS, False), page.evaluate(COVER_JS, True)) + bar_problems(page.evaluate(BAR_JS), f"{size[0]}")
    finally:
        for route in held:
            route.abort()
        ctx.close()


def menu(browser, url, lang: str) -> list[str]:
    """On a phone the button Menu opens the explainer link, the language and the theme, by the keyboard."""
    with open_plant(browser, url, PHONE, lang=lang) as (page, _, _):
        wait_scene(page)
        page.focus("#header-menu", timeout=5_000)
        page.keyboard.press("Enter")
        return reach_problems(tab_through(page, HEADER), HEADER)


def contrast(browser, url, lang: str) -> list[str]:
    """Every section of the rail open, with a legend, a switch and the key help on the page: no text below AA in light, dark and the system's dark."""
    cells = []
    for size in (WIDE, PHONE):
        with open_plant(browser, url, size, lang=lang) as (page, _, _):
            wait_scene(page)
            if page.get_attribute("[data-sheet-toggle]", "aria-expanded") == "false":
                page.click("[data-sheet-toggle]", timeout=5_000)
            page.evaluate(OPEN_ALL_JS)
            for label, theme, scheme in THEMES:
                page.emulate_media(color_scheme=scheme)
                apply_plant_state(page, theme, lang)
                settle(page, 2)
                _, _, rows = contrast_rows(page.evaluate(CONTRAST_JS))
                low = sorted((r for r in rows if r["ratio"] < r["need"]), key=lambda r: r["ratio"])
                cells.append({"cell": f"{size[0]}/{lang}/{label}", "low": [f"{fmt_ratio(r['ratio'])} {r['sel']} '{r['text']}'" for r in low]})
    return contrast_problems(cells)


def check_plant_layout(browser, url, out: Path) -> Result:
    (out / "layout").mkdir(parents=True, exist_ok=True)
    problems: list[str] = []
    shares: dict[str, float] = {}
    try:
        problems += [f"labels: {p}" for p in labels(browser, url)]
    except Exception as e:  # noqa: BLE001 - a part that crashed is a failure of the check
        problems.append(f"labels: {first_line(e)}")
    away = [(size, lang, how) for lang in LANGS for size, how in ((WIDE, "failed"), (WIDE, "late"), (PHONE, "failed"))]
    for name, part in [("fonts", lambda: fonts(browser, url))] + [(f"Archivo {how}, {size[0]} {lang}", lambda s=size, x=lang, h=how: without_archivo(browser, url, s, x, h)) for size, lang, how in away]:
        try:
            problems += [f"{name}: {p}" for p in part()]
        except Exception as e:  # noqa: BLE001 - a part that crashed is a failure of the check
            problems.append(f"{name}: {first_line(e)}")
    for lang in LANGS:
        for name, part in (("1440x900", lambda: wide(browser, url, out, lang, shares)), ("rail", lambda: rail(browser, url, out, lang, shares)), ("bar", lambda: bar(browser, url, lang)), ("390x844", lambda: phone(browser, url, out, lang)), ("menu", lambda: menu(browser, url, lang)),
                           ("contrast", lambda: contrast(browser, url, lang))):
            try:
                problems += [f"{name} {lang}: {p}" for p in part()]
            except Exception as e:  # noqa: BLE001 - a part that crashed is a failure of the check
                problems.append(f"{name} {lang}: {first_line(e)}")
    detail = f"interface share of what is under the header at 1440 by 900: {shares}; " + ("the first paint, the phone, the keyboard and the contrast are as they must be" if not problems else f"{len(problems)} problems | {problems[0]}")
    return Result("plant_layout", not problems, detail, {"problems": problems, "shares": shares})
