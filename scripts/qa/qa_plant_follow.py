"""The check `plant_follow` of the headless QA of the plant (docs/design/plant_ui.md section 14): the path of one sample, and the three findings of batch 1.

Given the feed-in-gap run (seed 1) at an instant when sample U03-D10-2 is on its way, under reduced motion: Tab reaches its button in the list of the tubes, Enter begins to follow it, the clock does not move and
the focus is in the section "This sample"; the two buttons of the clock land on its draw and its measurement; after the measurement the path has both pens, the vessel, the analyzer and the feed are marked, the
times of the rail equal the plan's and the sentence of each record says what its card says, in both languages; Escape leaves, and the scene is the picture it was before, pixel for pixel. The panel of a sample has
the same entry; a sample not yet drawn has no path and the rail says when it will be drawn; one with nothing in between says so; a link with an id the run does not hold says so. On a phone the scene and the section
are inside the screen. Without WebGL the same rows are a table. The text is at AA in each theme and no figure is unmarked. And: the canvas is floor to its edges by day and by night, the names of the halls, the
analyzers and the bays stand apart and none is missing at 390 px, and the head plate of a vessel stands out from the floor.

The screenshots go to `follow/` under the output directory. The pure rules are in qa_plant_follow_helpers.py. A check takes the browsers and the URL of the served build and returns a Result; it never exits or prints.
"""
from __future__ import annotations

from base64 import b64encode
from pathlib import Path

import qa_plant_follow_helpers as h
from qa_checks import Result, first_line, fmt_ratio
from qa_infographic import CONTRAST_JS, contrast_rows
from qa_lab_helpers import LANGS, number_offenders
from qa_plant_a11y_helpers import contrast_problems
from qa_plant_a11y_layout import THEMES
from qa_plant_browser import NUMBERS_IN_JS, RECORD_PLANT_JS, apply_plant_state, blank_page, open_plant, pause, pixel_diff, plant_messages, seek, settle, settle_camera, state, wait_scene
from qa_plant_drill import open_link
from qa_plant_helpers import PLANT_VIEWPORTS, SHOT_INSTANTS, plan_from_messages, split_requests

WIDE = (1440, 900)
PHONE = PLANT_VIEWPORTS["390"]
SECTION = "[data-trail-section]"
START = f"[data-trail-start='{h.SAMPLE}']"
# The rows of the section or of the table: the text of each, and for each record what it is marked with and its sentence.
ROWS_JS = """(root) => { const e = document.querySelector(root); if (!e) return null; const f = {};
  for (const n of e.querySelectorAll('[data-trail-field]')) f[n.dataset.trailField] = n.textContent.trim();
  f.records = Object.fromEntries([...e.querySelectorAll('[data-trail-record]')].map((n) => [n.dataset.trailRecord, {says: n.dataset.says, text: n.textContent.trim()}]));
  return f; }"""
TRAIL_JS = "() => { const d = document.querySelector('#plant')?.dataset; return d ? {trail: d.plantTrail ?? null, path: d.plantTrailPath ? JSON.parse(d.plantTrailPath) : null, t: d.plantT, playing: d.plantPlaying} : null; }"
NAMES_JS = """() => [...document.querySelectorAll('.plant-label-hall, .plant-label-analyzer, .plant-label-bay')].filter((e) => getComputedStyle(e).visibility === 'visible' && getComputedStyle(e).display !== 'none')
  .map((e) => { const r = e.getBoundingClientRect(); return {name: (e.querySelector('.plant-hall-id') ?? e).textContent, x: r.x, y: r.y, w: r.width, h: r.height}; })"""
# The colours of the points of a PNG, each given as a share of its width and height.
POINTS_JS = """async ([b64, points]) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const bmp = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  return points.map(([x, y]) => [...g.getImageData(Math.min(bmp.width - 1, Math.round(x * bmp.width)), Math.min(bmp.height - 1, Math.round(y * bmp.height)), 1, 1).data].slice(0, 3)); }"""
BARE = ".plant-labels { display: none !important; }"
EDGE = [(x, y) for x in (0.005, 0.25, 0.5, 0.75, 0.995) for y in (0.005, 0.995)] + [(x, y) for x in (0.005, 0.995) for y in (0.3, 0.6, 0.85)]


def canvas_shot(page) -> bytes:
    """The picture of the scene alone: the canvas at the top of the window, without the labels over it."""
    page.evaluate("window.scrollTo(0, 0)")
    style = page.add_style_tag(content=BARE)
    settle(page, 2)
    png = page.locator("#plant").screenshot()
    style.evaluate("(e) => e.remove()")
    return png


def tab_to(page, selector: str, limit: int = 200) -> bool:
    """Tab from where the focus is until it is on the first element of `selector`."""
    for _ in range(limit):
        page.keyboard.press("Tab")
        if page.evaluate("(s) => !!document.activeElement?.matches(s)", selector):
            return True
    return False


def plan_of(page) -> dict:
    return plan_from_messages(plant_messages(page), int(state(page)["epoch"]))


def at_instant(page, plan: dict, sample: str, where: str, english: bool = True) -> list[str]:
    """The rail and the path at the clock instant against the plan. In Korean the sentences are other words, so there the marks and the figures are compared."""
    got, trail = page.evaluate(ROWS_JS, SECTION), page.evaluate(TRAIL_JS)
    t = int(trail["t"])
    if got is None:
        return [f"{where}: the rail has no section of the sample"]
    want = h.expected_rail(plan, sample, t)
    problems = h.path_problems(trail["path"], plan, sample, t, where)
    if english:
        return problems + h.rail_problems(got, want, where)
    said = {hall: row["says"] for hall, row in got["records"].items()}
    problems += [] if said == want["records"] else [f"{where}: the records are marked {said}, their cards give {want['records']}"]
    return problems + [f"{where}: {name} reads '{got.get(name)}', without {want[name].split()[-1]}" for name in ("sampled_at", "measured_at") if want[name] != "not yet" and want[name].split()[-1] not in got.get(name, "")]


def by_keyboard(browser, url, out: Path) -> list[str]:
    """The whole mode by the keyboard under reduced motion, and the picture before it and after it."""
    problems: list[str] = []
    with open_link(browser, url, h.link(h.ON_THE_WAY, follow=None), WIDE, reduced_motion="reduce") as (page, errors):
        wait_scene(page)
        plan = plan_of(page)
        settle(page, 5)
        before = canvas_shot(page)
        page.focus("[data-tube-sample]", timeout=5_000)
        if not page.evaluate("(s) => !!document.activeElement?.matches(s)", START) and not tab_to(page, START, 40):
            return problems + ["Tab does not reach the button that follows the sample in the list of the tubes"]
        page.keyboard.press("Enter")
        page.wait_for_selector(f"#plant[data-plant-trail='{h.SAMPLE}']", timeout=10_000)
        settle(page, 3)
        if page.evaluate(TRAIL_JS)["t"] != str(h.ON_THE_WAY):
            problems.append(f"entering the mode moved the clock to {page.evaluate(TRAIL_JS)['t']}")
        if not page.evaluate("(s) => !!document.activeElement?.closest(s)", SECTION):
            problems.append("the focus is not in the section of the sample")
        first = canvas_shot(page)
        page.wait_for_timeout(600)
        if canvas_shot(page) != first:
            problems.append("under reduced motion the scene still moves after the mode is entered")
        if first == before:
            problems.append("the scene does not change when the mode is entered")
        problems += at_instant(page, plan, h.SAMPLE, "on its way")
        for go, t in (("measurement", h.MEASURED), ("draw", h.DRAWN)):
            if not tab_to(page, f"[data-trail-go={go}]", 60):
                problems.append(f"Tab does not reach the button that goes to its {go}")
                page.focus(f"[data-trail-go={go}]", timeout=5_000)
            page.keyboard.press("Enter")
            page.wait_for_function("(t) => document.querySelector('#plant').dataset.plantT === t", arg=str(t), timeout=10_000)
            settle(page, 3)
            problems += at_instant(page, plan, h.SAMPLE, f"at its {go}")
            page.focus(SECTION, timeout=5_000)
        seek(page, h.AFTER)
        settle(page, 3)
        problems += at_instant(page, plan, h.SAMPLE, "after its measurement")
        problems += [f"an unmarked figure in the section: '{n['text']}'" for n in number_offenders(page.evaluate(NUMBERS_IN_JS, SECTION))]
        if page.locator(f"{SECTION} [data-drill=lineage]").count() != 1:
            problems.append("the section has no link to Lineage")
        page.keyboard.press("Escape")
        page.wait_for_selector("#plant:not([data-plant-trail])", timeout=10_000)
        settle(page, 3)  # the scene is told after the page has drawn
        if page.evaluate(TRAIL_JS)["t"] != str(h.AFTER // 60 * 60) or page.evaluate(TRAIL_JS)["path"] is not None or page.query_selector(SECTION) is not None:
            problems.append("leaving moved the clock, or left the path or the section")
        seek(page, h.ON_THE_WAY)
        settle(page, 5)
        after = canvas_shot(page)
        with blank_page(browser) as blank:
            diff = pixel_diff(blank, before, after)
        if diff["differing"] != 0:
            problems.append(f"after leaving, {diff['differing']} of {diff['total']} pixels of the scene are not as they were")
        problems += [f"console: {e[:140]}" for e in errors]
    return problems


def entries(browser, url) -> list[str]:
    """The panel of a sample has the entry; a sample not yet drawn, one with nothing in between, and an id the run does not hold."""
    problems: list[str] = []
    with open_link(browser, url, h.link(h.ON_THE_WAY, follow=None), WIDE, reduced_motion="reduce") as (page, _):
        wait_scene(page)
        plan = plan_of(page)
        page.click(f"[data-tube-sample='{h.SAMPLE}']", timeout=5_000)
        page.click("[data-plant-panel=sample] [data-panel-action=trail]", timeout=5_000)
        page.wait_for_selector(f"#plant[data-plant-trail='{h.SAMPLE}']", timeout=10_000)
        if page.query_selector("[data-plant-panel]") is not None:
            problems.append("the panel is still open beside the section of the sample it was about")
        page.click("[data-trail-leave]", timeout=5_000)
        page.wait_for_selector("#plant:not([data-plant-trail])", timeout=10_000)
        settle(page, 3)
        if "follow=" in page.evaluate("location.hash"):
            problems.append("the address still follows the sample after the mode is left")
    quiet = h.first_quiet(plan)
    measured = h.instants(plan, quiet)["measured"]
    for name, href, sample in (("not yet drawn", h.link(h.DRAWN - 900), h.SAMPLE), ("nothing in between", h.link(measured + 600, quiet), quiet), ("the whole way", h.link(), h.SAMPLE)):
        with open_link(browser, url, href, WIDE) as (page, _):
            wait_scene(page)
            page.wait_for_selector(f"#plant[data-plant-trail='{sample}']", timeout=10_000)
            settle(page, 3)
            problems += at_instant(page, plan, sample, name)
            if page.evaluate(TRAIL_JS)["playing"] != "false":
                problems.append(f"{name}: a link that follows a sample opens playing")
            if f"follow={sample}" not in page.evaluate("location.hash"):
                problems.append(f"{name}: the address lost the sample")
    with open_link(browser, url, h.link(h.AFTER, "U99-D99-9"), WIDE) as (page, _):
        wait_scene(page)
        if page.query_selector("[data-link-note=follow]") is None or page.evaluate(TRAIL_JS)["trail"] is not None:
            problems.append("a link with an id the run does not hold says nothing of it, or follows it")
    return problems


def pictures(browser, url, out: Path) -> list[str]:
    """After the measurement, in both languages and themes, at both sizes: the rail and the path against the plan, contrast, the room on the phone, and a screenshot of each."""
    problems: list[str] = []
    cells = []
    for size in (WIDE, PHONE):
        for lang in LANGS:
            with open_link(browser, url, h.link(h.AFTER), size, init_script=f"try {{ localStorage.setItem('sll.lang', '{lang}'); }} catch (e) {{}}\n" + RECORD_PLANT_JS, reduced_motion="reduce") as (page, errors):
                wait_scene(page)
                page.wait_for_selector(SECTION, timeout=10_000)
                plan = plan_of(page)
                for label, theme, scheme in THEMES:
                    page.emulate_media(color_scheme=scheme, reduced_motion="reduce")
                    apply_plant_state(page, theme, lang)
                    settle(page, 4)
                    page.evaluate("window.scrollTo(0, 0)")
                    where = f"{size[0]}/{lang}/{label}"
                    problems += at_instant(page, plan, h.SAMPLE, where, english=lang == "en")
                    _, _, rows = contrast_rows(page.evaluate(CONTRAST_JS))
                    low = sorted((r for r in rows if r["ratio"] < r["need"]), key=lambda r: r["ratio"])
                    cells.append({"cell": where, "low": [f"{fmt_ratio(r['ratio'])} {r['sel']} '{r['text']}'" for r in low]})
                    if label != "auto-dark":
                        page.screenshot(path=str(out / "follow" / f"after_{size[0]}x{size[1]}_{lang}_{label}.png"))
                if size == PHONE:
                    box, scene = (page.locator(s).bounding_box() for s in (SECTION, "#plant"))
                    if box["x"] < -1 or box["x"] + box["width"] > size[0] + 1:
                        problems.append(f"{lang}: the section runs outside the width of the phone")
                    if scene["y"] < 0 or scene["y"] + scene["height"] > box["y"] + 1 or scene["height"] < 200:
                        problems.append(f"{lang}: on the phone the scene is not over the section ({scene['height']:.0f} px tall)")
                    problems += h.label_problems(page.evaluate(NAMES_JS), ["AN-1", "AN-2", "a_manual", "b_lims_lite", "c_context"], f"phone {lang}, following")
                problems += [f"console: {e[:140]}" for e in errors]
    return problems + contrast_problems(cells)


def findings(browser, url, out: Path) -> list[str]:
    """The three findings of batch 1 at the first paint: the canvas is floor to its edges, in both themes, by day and by night; the vessels stand out; every name is there at 390 px."""
    problems: list[str] = []
    for theme in ("light", "dark"):
        with open_plant(browser, url, WIDE, theme=theme) as (page, _, _), blank_page(browser) as blank:
            wait_scene(page)
            pause(page)
            settle(page, 4)
            page.screenshot(path=str(out / "follow" / f"first_{WIDE[0]}x{WIDE[1]}_{theme}.png"))
            points = blank.evaluate(POINTS_JS, [b64encode(canvas_shot(page)).decode(), EDGE])
            problems += h.ground_problems(points, h.FLOOR[theme], f"{theme}, by day")
            seek(page, SHOT_INSTANTS["night"])
            settle(page, 4)
            points = blank.evaluate(POINTS_JS, [b64encode(canvas_shot(page)).decode(), EDGE])
            problems += h.ground_problems(points, points[1], f"{theme}, by night")
            seek(page, SHOT_INSTANTS["rush"])
            page.click("[data-object-key='reactor:U05']", timeout=5_000)
            settle_camera(page)
            size = page.locator("#plant").bounding_box()
            box = [(0.5 + dx / size["width"], 0.5 + dy / size["height"]) for dx in range(-30, 31, 3) for dy in range(-20, 21, 2)]
            problems += h.vessel_problems(blank.evaluate(POINTS_JS, [b64encode(canvas_shot(page)).decode(), box]), h.FLOOR[theme], theme)
    names = ["AN-1", "AN-2", "a_manual", "b_lims_lite", "c_context", "U01 – U12", "U13 – U24"]
    for lang in LANGS:
        with open_plant(browser, url, PHONE, lang=lang) as (page, _, _):
            wait_scene(page)
            pause(page)
            settle(page, 4)
            problems += h.label_problems(page.evaluate(NAMES_JS), names, f"phone {lang}, first paint")
            page.screenshot(path=str(out / "follow" / f"first_{PHONE[0]}x{PHONE[1]}_{lang}.png"))
            page.click("[data-sheet-toggle]", timeout=5_000)
            settle(page, 6)
            problems += h.label_problems(page.evaluate(NAMES_JS), names, f"phone {lang}, the details open")
            page.screenshot(path=str(out / "follow" / f"details_{PHONE[0]}x{PHONE[1]}_{lang}.png"))
    return problems


def without_webgl(pw, url) -> list[str]:
    """WebGL off: the link opens the text version with the table of the sample at the instant its way is whole; the buttons move the clock and leave; the plant chunk is never requested."""
    problems: list[str] = []
    browser = pw.chromium.launch(headless=True, args=["--disable-3d-apis"])
    table = "[data-trail-table]"
    try:
        with open_link(browser, url, h.link(), WIDE) as (page, errors):
            requests: list[str] = page.evaluate("performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.replace(/^\\//, ''))")
            page.wait_for_selector(f"{table} [data-trail-record=c_context][data-says=before]", timeout=90_000)
            plan = next(m["data"] for m in reversed(plant_messages(page)) if m["data"]["type"] == "plant_ready")
            plan = plan_from_messages(plant_messages(page), plan["epoch"])
            problems += h.rail_problems(page.evaluate(ROWS_JS, table), h.expected_rail(plan, h.SAMPLE, h.AFTER), "text version")
            page.focus(f"{table} ~ * [data-trail-go=draw], {table} [data-trail-go=draw]", timeout=5_000)
            page.keyboard.press("Enter")
            page.wait_for_selector(f"{table} [data-trail-record=c_context][data-says=no_row]", timeout=10_000)
            problems += h.rail_problems(page.evaluate(ROWS_JS, table), h.expected_rail(plan, h.SAMPLE, h.DRAWN), "text version at the draw")
            page.click("[data-trail-leave]", timeout=5_000)
            page.wait_for_selector(table, state="detached", timeout=10_000)
            requests += page.evaluate("performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.replace(/^\\//, ''))")
            if split_requests(requests)["plant"]:
                problems.append("the plant chunk was requested without WebGL")
            problems += [f"console: {e[:140]}" for e in errors]
    finally:
        browser.close()
    return problems


def check_plant_follow(pw, browser, url, out: Path) -> Result:
    (out / "follow").mkdir(parents=True, exist_ok=True)
    parts = [("keyboard", lambda: by_keyboard(browser, url, out)), ("entries", lambda: entries(browser, url)), ("pictures", lambda: pictures(browser, url, out)), ("findings", lambda: findings(browser, url, out)),
             ("text version", lambda: without_webgl(pw, url))]
    problems: list[str] = []
    for name, part in parts:
        try:
            problems += [f"{name}: {p}" for p in part()]
        except Exception as e:  # noqa: BLE001 - a part that crashed is a failure of the check
            problems.append(f"{name}: {first_line(e)}")
    detail = "one sample followed by the keyboard, its path, its rail against the plan and the cards, the ways in and out, the phone, the text version, the ground, the names and the vessels: " + (
        "all as they must be" if not problems else f"{len(problems)} problems | {problems[0]}")
    return Result("plant_follow", not problems, detail, {"problems": problems})
