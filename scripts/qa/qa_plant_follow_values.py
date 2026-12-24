"""The check `plant_follow_values` of the headless QA of the plant (docs/design/plant_ui.md section 15): a feed the reader adds, how much the reactor changed, a hold over its limit, and three small flaws.

Given the feed-in-gap run (seed 1) and a sample with nothing between its draw and its measurement, followed: "Add a feed" is entered from the bar, by the keyboard, at an instant between the two; the run is made
again, the sample is still followed, the rail lists the feed from its instant on and the sentence of each record says what its card in the new plan says. With the switch of the simulation's view off the page asks
nothing about the reactor and shows nothing; with it on the block of the reactor reads what the Worker's message holds, the value at the run only once the run has started. A sample that waited longer than the limit
says so in the rail, in the timeline and on the floor, in both languages and themes and on a phone, and one within it does not. Just after the opening instant of the default run, where a tube rides behind the name of a
bay, no colour of a pen shows inside a name. In the last two steps of the guided scene no name is broken inside a word and the label of the placeholders is inside the scene.

The screenshots go to `polish/` under the output directory. The pure rules are in qa_plant_follow_values_helpers.py. A check takes the browser and the URL of the served build and returns a Result; it never exits or
prints.
"""
from __future__ import annotations

from base64 import b64encode
from pathlib import Path

import qa_plant_follow_helpers as h
import qa_plant_follow_values_helpers as v
from qa_checks import Result, first_line, fmt_ratio
from qa_infographic import CONTRAST_JS, contrast_rows
from qa_lab_helpers import number_offenders
from qa_plant_a11y_helpers import contrast_problems
from qa_plant_act_browser import apply, fill_form, open_form, wait_epoch
from qa_plant_browser import NUMBERS_IN_JS, RECORD_PLANT_JS, apply_plant_state, blank_page, hud_click, plant_messages, settle, settle_camera, wait_scene
from qa_plant_drill import open_link
from qa_plant_follow import PHONE, ROWS_JS, SECTION, TRAIL_JS, WIDE, at_instant, plan_of
from qa_plant_helpers import DEFAULT_OPENING_S, PLANT_VIEWPORTS
from qa_plant_tour_flow import landed_on, settle_on_target
from qa_plant_tour_helpers import STEP_IDS

# Forty seconds of the run after the opening instant of the default run, a third of a second of a visit: a tube rides behind the name of the first bay.
OPENING = f"#/plant?scenario=default&arch=a_manual,b_lims_lite,c_context&seed=1&schema=1&t={DEFAULT_OPENING_S + 40}"
BLOCK = f"{SECTION} [data-reactor]"
CELLS_JS = "(root) => Object.fromEntries([...document.querySelectorAll(root + ' [data-reactor-row]')].map((r) => [r.dataset.reactorRow, [...r.querySelectorAll('td')].map((c) => c.textContent.trim())]))"
ASKED_JS = "() => window.__plantSent.filter((m) => m.type === 'plant_truth' && m.pick && m.pick.reactor_of !== undefined).map((m) => m.pick.reactor_of)"
OVER_JS = "() => ({hatch: document.querySelectorAll('[data-trail-over]').length, stroke: document.querySelectorAll('[data-trail-limit]').length})"
# The names of the heads of a table and the lines they are drawn in: a new line begins where the next letter stands lower.
NAMES_JS = """(table) => [...document.querySelectorAll(table + ' th[scope=col] [data-label]')].map((e) => { const lines = ['']; let top = null; const range = document.createRange();
  for (const node of [...e.childNodes].filter((n) => n.nodeType === 3)) for (let i = 0; i < node.length; i++) { range.setStart(node, i); range.setEnd(node, i + 1); const y = range.getBoundingClientRect().top;
    if (top !== null && y > top + 4) lines.push(''); top = y; lines[lines.length - 1] += node.data[i]; }
  return {text: e.textContent, lines}; })"""
PLATES_JS = "() => [...document.querySelectorAll('.plant-label-bay, .plant-label-analyzer')].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => { const r = e.getBoundingClientRect(); return {name: e.textContent, x: r.x, y: r.y, width: r.width, height: r.height}; })"
PIXELS_JS = """async (b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const bmp = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
  return Array.from({length: d.length / 4}, (_, i) => [d[4 * i], d[4 * i + 1], d[4 * i + 2]]); }"""


def in_lang(lang: str) -> str:
    return f"try {{ localStorage.setItem('sll.lang', '{lang}'); }} catch (e) {{}}\n" + RECORD_PLANT_JS


def go_to(page, which: str) -> None:
    page.click(f"[data-trail-go={which}]", timeout=5_000)
    settle(page, 4)


def message_of(page, sample: str) -> list[dict]:
    """The values of the newest answer about the reactor of a sample."""
    views = [m["data"]["view"] for m in plant_messages(page) if m["data"]["type"] == "plant_truth_view" and m["data"]["view"]["kind"] == "reactor" and m["data"]["view"]["sample_id"] == sample]
    return views[-1]["values"] if views else []


def added_feed(browser, url, out: Path) -> list[str]:
    """The reader follows a sample, adds a feed to its reactor between its draw and its measurement, and then turns the simulation's view on and off."""
    problems: list[str] = []
    with open_link(browser, url, h.link(v.FED_AT, v.FED), WIDE, reduced_motion="reduce") as (page, errors):
        wait_scene(page)
        page.wait_for_selector(SECTION, timeout=10_000)
        if h.instants(plan_of(page), v.FED)["between"]:
            problems.append("the run has an event in between before the reader adds one: the check needs a quiet sample")
        open_form(page, "add_feed")
        fill_form(page, {"unit": v.FED_UNIT})
        apply(page)
        wait_epoch(page, 2)
        settle(page, 4)
        plan = plan_of(page)
        if [list(e) for e in h.instants(plan, v.FED)["between"]] != [[v.FED_AT, "feed"]]:
            problems.append(f"the new plan has {h.instants(plan, v.FED)['between']} in between, expected the feed at {v.FED_AT}")
        if page.evaluate(TRAIL_JS)["trail"] != v.FED:
            return problems + ["the sample is no longer followed after the action"]
        problems += at_instant(page, plan, v.FED, "the feed just added")
        if v.FED_AT != int(page.evaluate(TRAIL_JS)["t"]) or "feed" not in (page.evaluate(ROWS_JS, SECTION)["between"] or ""):
            problems.append("the rail does not list the feed at the instant it was added")
        go_to(page, "measurement")
        problems += at_instant(page, plan, v.FED, "after the measurement, with the added feed")
        if page.query_selector(BLOCK) is not None or page.evaluate(ASKED_JS):
            problems.append("with the switch off the page asks about the reactor or shows it")
        hud_click(page, "[data-truth-switch]")
        try:
            page.wait_for_selector(BLOCK, timeout=10_000)
        except Exception as e:  # noqa: BLE001 - the timeout is the finding, and what was found before it is kept
            return problems + [f"with the switch on the block of the reactor does not come: {first_line(e)}"]
        values = message_of(page, v.FED)
        glucose = next((x for x in values if x["analyte"] == "glucose"), None)
        if glucose is None or glucose["at_run"] <= glucose["at_draw"]:
            problems.append(f"the message has no glucose that rose with the feed: {glucose}")
        problems += v.reactor_problems(page.evaluate(CELLS_JS, BLOCK), values, True, "after the run")
        if page.query_selector(f"{BLOCK}[data-overlay] [data-note=label]") is None or page.query_selector(f"{SECTION} [data-trail-record] [data-reactor-row]") is not None:
            problems.append("the block of the reactor is not marked as the simulation's own view, or stands in the row of a record")
        problems += [f"an unmarked figure in the section: '{n['text']}'" for n in number_offenders(page.evaluate(NUMBERS_IN_JS, SECTION))]
        _, _, rows = contrast_rows(page.evaluate(CONTRAST_JS))
        problems += contrast_problems([{"cell": "the reactor", "low": [f"{fmt_ratio(r['ratio'])} {r['sel']} '{r['text']}'" for r in rows if r["ratio"] < r["need"]]}])
        page.evaluate("window.scrollTo(0, 0); document.querySelector('.plant-rail').scrollTop = 0")  # the switch stands at the foot of the rail, the section at its head
        page.screenshot(path=str(out / "polish" / "added_feed_1440x900_en_light.png"))
        go_to(page, "draw")
        problems += v.reactor_problems(page.evaluate(CELLS_JS, BLOCK), values, False, "at the draw")
        hud_click(page, "[data-truth-switch]")
        page.wait_for_selector("#plant[data-plant-truth=off]", timeout=10_000)
        if page.query_selector(BLOCK) is not None:
            problems.append("the block of the reactor stays when the switch is turned off")
        problems += [f"console: {e[:140]}" for e in errors]
    return problems


def over_the_limit(browser, url, out: Path) -> list[str]:
    """A sample that waited longer than the limit, in both languages and themes and on a phone; and one within the limit."""
    problems: list[str] = []
    cells = []
    limit = v.hold_limit()
    for lang, size, theme in (("en", WIDE, "light"), ("ko", WIDE, "light"), ("ko", PHONE, "dark")):
        where = f"{size[0]}/{lang}/{theme}"
        with open_link(browser, url, h.link(None, v.LATE), size, init_script=in_lang(lang), reduced_motion="reduce") as (page, errors):
            wait_scene(page)
            page.wait_for_selector(SECTION, timeout=10_000)
            apply_plant_state(page, theme, lang)
            settle(page, 4)
            i = h.instants(plan_of(page), v.LATE)
            text = page.evaluate(ROWS_JS, SECTION)["hold"]
            if lang == "en":
                problems += v.over_problems(text, i["run"] - i["drawn"], limit, where)
            elif limit[1] not in text or f"{(i['run'] - i['drawn']) / 60 - limit[0]:.1f}" not in text:
                problems.append(f"{where}: the hold reads '{text}', without the limit's entry or the minutes over it")
            line, path = page.evaluate(OVER_JS), page.evaluate(TRAIL_JS)["path"]
            if line != {"hatch": 1, "stroke": 1}:
                problems.append(f"{where}: the timeline has {line} for the time over the limit, expected one of each")
            if not path.get("over") and not path.get("over_waits"):
                problems.append(f"{where}: nothing on the floor is drawn as over the limit ({path})")
            _, _, rows = contrast_rows(page.evaluate(CONTRAST_JS))
            cells.append({"cell": where, "low": [f"{fmt_ratio(r['ratio'])} {r['sel']} '{r['text']}'" for r in rows if r["ratio"] < r["need"]]})
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=str(out / "polish" / f"over_limit_{size[0]}x{size[1]}_{lang}_{theme}.png"))
            problems += [f"console: {e[:140]}" for e in errors]
    with open_link(browser, url, h.link(None, v.FED), WIDE, reduced_motion="reduce") as (page, _):
        wait_scene(page)
        page.wait_for_selector(SECTION, timeout=10_000)
        i = h.instants(plan_of(page), v.FED)
        problems += v.over_problems(page.evaluate(ROWS_JS, SECTION)["hold"], i["run"] - i["drawn"], limit, "within the limit")
        line, path = page.evaluate(OVER_JS), page.evaluate(TRAIL_JS)["path"]
        if line != {"hatch": 0, "stroke": 0} or path.get("over") or path.get("over_waits"):
            problems.append(f"a sample within the limit is drawn as over it: {line}, {path}")
    return problems + contrast_problems(cells)


def names_on_plates(browser, url, out: Path) -> list[str]:
    """Just after the opening instant of the default run: a tube rides behind the name of a bay, and no colour of it shows inside a name."""
    problems: list[str] = []
    with open_link(browser, url, OPENING, WIDE, reduced_motion="reduce") as (page, _), blank_page(browser) as blank:
        wait_scene(page)
        apply_plant_state(page, "light", "en")
        settle(page, 4)
        page.evaluate("window.scrollTo(0, 0)")
        page.screenshot(path=str(out / "polish" / "opening_1440x900_en_light.png"))
        plates = page.evaluate(PLATES_JS)

        def pens() -> dict[str, int]:
            # a pixel inside the edge of each plate, which need not fall on whole pixels
            shots = {p["name"]: page.screenshot(clip={"x": p["x"] + 1, "y": p["y"] + 1, "width": p["width"] - 2, "height": p["height"] - 2}) for p in plates}
            return {name: v.coloured(blank.evaluate(PIXELS_JS, b64encode(png).decode())) for name, png in shots.items()}

        problems += [f"{n} pixels in the colour of a pen show inside the name {name}" for name, n in pens().items() if n > 0]
        page.add_style_tag(content=".plant-labels { display: none !important; }")
        settle(page, 2)
        if not any(pens().values()):
            problems.append("nothing passes behind a name at this instant: the check looks at nothing")
    return problems


def guided_tables(browser, url, out: Path) -> list[str]:
    """The last two steps of the guided scene, at two sizes and in both languages, and at the width where its box is narrower."""
    problems: list[str] = []
    for lang, size in (("en", WIDE), ("ko", PLANT_VIEWPORTS["1280"]), ("en", (1000, 720))):
        where = f"{size[0]}/{lang}"
        with open_link(browser, url, h.link(follow=None), size, init_script=in_lang(lang), reduced_motion="reduce") as (page, errors):
            wait_scene(page)
            apply_plant_state(page, "light", lang)
            hud_click(page, "[data-tour-start]")
            for step in STEP_IDS:
                landed_on(page, step)
                if step in ("records", "truth"):
                    table = "[data-tour-table=cards]" if step == "records" else "[data-tour-table=verdicts]"
                    page.wait_for_selector(f"{table} th[scope=col]", timeout=30_000)
                    settle_on_target(page)
                    settle_camera(page)
                    names = page.evaluate(NAMES_JS, table)
                    problems += [f"{where}, {step}: a name breaks inside a word: {b}" for b in v.broken_words(names)]
                    if len(names) != 3 or (size[0] >= 1280 and any(len(n["lines"]) > 1 for n in names)):
                        problems.append(f"{where}, {step}: the names of the three records are {[n['lines'] for n in names]}, expected one line each")
                    page.evaluate("window.scrollTo(0, 0)")
                    page.screenshot(path=str(out / "polish" / f"tour_{step}_{size[0]}x{size[1]}_{lang}.png"))
                if step != "truth":
                    page.click("[data-tour-next]")
            page.wait_for_selector(".plant-label-absence [data-label]", timeout=30_000)
            settle(page, 4)
            scene = page.locator("#plant").bounding_box()
            for label in page.locator(".plant-label-absence:not([hidden])").all():
                box = label.bounding_box()
                if label.is_visible() and v.outside(box, scene):
                    problems.append(f"{where}: the label of the placeholders is cut at the edge of the scene ({box} in {scene})")
            problems += [f"console: {e[:140]}" for e in errors]
    return problems


def check_plant_follow_values(browser, url, out: Path) -> Result:
    (out / "polish").mkdir(parents=True, exist_ok=True)
    parts = [("added feed", added_feed), ("over the limit", over_the_limit), ("names", names_on_plates), ("guided scene", guided_tables)]
    problems: list[str] = []
    for name, part in parts:
        try:
            problems += [f"{name}: {p}" for p in part(browser, url, out)]
        except Exception as e:  # noqa: BLE001 - a part that crashed is a failure of the check
            problems.append(f"{name}: {first_line(e)}")
    detail = "a feed the reader adds while a sample is followed, the reactor at its two instants on the switch alone, a hold over the limit, the names in the scene and in the tables of the guided scene: " + (
        "all as they must be" if not problems else f"{len(problems)} problems | {problems[0]}")
    return Result("plant_follow_values", not problems, detail, {"problems": problems})
