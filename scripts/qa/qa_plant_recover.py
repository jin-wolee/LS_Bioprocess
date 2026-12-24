"""The check `plant_recover` of the headless QA of the plant (docs/design/plant_ui.md section 16): what the hands-on sweep of 2026-12-24 found by operating the page, each as the reader met it. A request that
did not stand leaves nothing behind: after a refused action a card still opens with its rows and the next action lands on its own instant; the guided scene opens on the first press after an action; a
refusal that no form is open for is said on the bar. A run that does not open says why in the first screen, and the plant opens when the reader enters it again: after a link with a seed the Worker refuses,
and after the challenge that locked the run is given up. A flow takes a browser and the URL of the served build and appends its findings to `problems`; the check returns a Result and never exits or prints.
"""
from __future__ import annotations

from qa_checks import Result, first_line
from qa_lab_browser import go, open_lab, start_challenge
from qa_plant_act import AT, INIT, enter
from qa_plant_act_browser import act_state, apply, fill_form, open_form, undo, wait_epoch, wait_refusal
from qa_plant_browser import hud_click, open_plant, pause, seek, settle, wait_scene
from qa_plant_helpers import PLANT_VIEWPORTS, TOUR_SEEN_JS

RUN_TIMEOUT = 180_000
FEED = {"kind": "add_feed", "at": AT, "unit_id": "U10"}
LATER = {"kind": "add_feed", "at": AT, "unit_id": "U11"}
SIZE = PLANT_VIEWPORTS["1280"]

# Whether an element is on the screen as it stands, with no scrolling: its box is inside the window, it has a size and it is what is found at its middle.
IN_VIEW_JS = """(s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect();
  if (b.width === 0 || b.height === 0 || b.top < 0 || b.left < 0 || b.top + Math.min(b.height, 40) > innerHeight || b.right > innerWidth + 1) return false;
  const at = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height, 40) / 2); return at !== null && (e.contains(at) || at.contains(e)); }"""


def in_view(page, selector: str) -> bool:
    return page.evaluate(IN_VIEW_JS, selector) is True


def after_a_refusal(browser, url, problems: list[str]) -> None:
    """A duplicate feed is refused; then a card opens with its rows, the overlay is answered, and another feed lands on its own instant."""
    with open_plant(browser, url, SIZE, init_script=INIT) as (page, errors, _):
        wait_scene(page)
        pause(page)
        seek(page, AT)
        enter(page, FEED, None)
        wait_epoch(page, 2)
        open_form(page, "add_feed")
        fill_form(page, {"unit": "U10"})
        apply(page)
        wait_refusal(page)
        page.keyboard.press("Escape")
        page.click("[data-card-sample] >> nth=0")
        try:
            page.wait_for_selector("[data-plant-record=ready]", timeout=15_000)
        except Exception:
            problems.append(f"after a refused action a card stays '{page.get_attribute('[data-plant-record]', 'data-plant-record')}': its rows never come")
        page.keyboard.press("Escape")
        epoch = int(act_state(page)["epoch"])
        enter(page, LATER, None)
        page.wait_for_function("(e) => Number(document.querySelector('#plant').dataset.plantEpoch) > e", arg=epoch, timeout=RUN_TIMEOUT)
        if act_state(page)["t"] != str(AT):
            problems.append(f"the action after a refused one lands on {act_state(page)['t']}, expected {AT}")
        problems += [f"after a refusal: console: {e[:140]}" for e in errors][:2]


def tour_after_an_action(browser, url, problems: list[str]) -> None:
    with open_plant(browser, url, SIZE, init_script=INIT) as (page, errors, _):
        wait_scene(page)
        pause(page)
        seek(page, AT)
        enter(page, FEED, None)
        wait_epoch(page, 2)
        hud_click(page, "[data-tour-start]")
        try:
            page.wait_for_selector("[data-tour-step=draw]", timeout=30_000)
        except Exception:
            problems.append("the guided scene does not open on the first press after an action")
        problems += [f"tour: console: {e[:140]}" for e in errors][:2]


def undo_while_locked(browser, url, problems: list[str]) -> None:
    """No form is open for an undo or for the tour: the refusal is said on the bar, in the first screen, and Escape takes it away."""
    with open_plant(browser, url, SIZE, init_script=INIT) as (page, _, _):
        wait_scene(page)
        pause(page)
        seek(page, AT)
        enter(page, FEED, None)
        wait_epoch(page, 2)
        start_challenge(page, "sample", shown="a_manual", seed=1, timeout=RUN_TIMEOUT)
        go(page, "plant")
        wait_scene(page)
        undo(page)
        try:
            page.wait_for_selector("[data-plant-refusal=locked]", timeout=15_000)
        except Exception:
            return problems.append("an undo that is refused says nothing")
        if not in_view(page, "[data-plant-refusal=locked]"):
            problems.append("the refusal of an undo is not in the first screen")
        page.keyboard.press("Escape")
        if page.query_selector("[data-plant-refusal]") is not None:
            problems.append("Escape does not take the refusal of an undo away")


def challenge_then_plant(browser, url, problems: list[str]) -> None:
    """Challenge on the run the plant opens with, before the plant was ever entered; then the plant; then the give-up and the plant again."""
    with open_lab(browser, url, SIZE, init_script=TOUR_SEEN_JS + INIT) as (page, _, _):
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        start_challenge(page, "sample", shown="a_manual", seed=1, timeout=RUN_TIMEOUT)
        go(page, "plant")
        stopped(page, problems, "a run locked by a challenge", "locked")
        if page.query_selector("[data-plant-stopped] a[href='#/challenge']") is None:
            problems.append("a run locked by a challenge: the plant has no link to the challenge")
        go(page, "challenge")
        page.click("#challenge-giveup")
        page.wait_for_selector("#reveal-heading", timeout=RUN_TIMEOUT)
        go(page, "plant")
        opens(page, problems, "after the challenge is given up")


def stopped(page, problems: list[str], tag: str, code: str) -> None:
    try:
        page.wait_for_selector(f"[data-plant-stopped] [data-problem={code}]", timeout=20_000)
    except Exception:
        return problems.append(f"{tag}: the plant does not say why it has no plan (the box of the scene says '{(page.inner_text('.plant-boot') if page.query_selector('.plant-boot') else '')[:60]}')")
    if not in_view(page, "[data-plant-stopped] [data-problem]"):
        problems.append(f"{tag}: the reason is not in the first screen")
    if page.get_attribute("#plant-status", "data-plant-status") == "loading":
        problems.append(f"{tag}: the status still says that the plant is loading")


def opens(page, problems: list[str], tag: str) -> None:
    try:
        wait_scene(page, timeout=45_000)
    except Exception:
        problems.append(f"{tag}: the plant does not open")


def bad_links(browser, url, problems: list[str]) -> None:
    """A link the Worker refuses, in a fresh page and over a plan that is on screen; the navigation then opens the plant the page has, or the default one. A link that is read with changes says so in the rail."""
    with open_lab(browser, f"{url}#/plant?seed=20260101", SIZE, init_script=TOUR_SEEN_JS + INIT) as (page, _, _):
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        stopped(page, problems, "a link with a seed the Worker refuses", "invalid_spec")
        go(page, "plant")
        opens(page, problems, "the navigation after a refused link")
        page.evaluate("location.hash = '#/plant?set.n_reactors=9999'")
        try:
            page.wait_for_selector(".plant-rail [data-problem]", timeout=20_000)
            if not in_view(page, ".plant-rail [data-problem]"):
                problems.append("a refused link over a plan on screen: the reason is not in the first screen")
        except Exception:
            problems.append("a refused link over a plan on screen: the rail does not say it")
        go(page, "plant")
        settle(page)
        if page.query_selector("[data-problem]") is not None:
            problems.append("the problem of a refused link stays after the reader has left the link")
    for size in ("1280", "390"):
        with open_lab(browser, f"{url}#/plant?follow=NOPE&t=378978", PLANT_VIEWPORTS[size], init_script=TOUR_SEEN_JS + INIT) as (page, _, _):
            wait_scene(page)
            page.wait_for_selector("[data-link-note=follow]", timeout=20_000)
            if not in_view(page, "[data-link-note=follow]"):
                problems.append(f"at {size} px the notice of a link that names no sample of the run is not in the first screen")


# Holds back the halls that come after the first answer until the test lets them go (window.__halls()): a listener of the Worker class itself, which is there before the page's own.
HOLD_HALLS_JS = """(() => {
  const held = []; let hold = true;
  const Original = window.Worker;
  window.Worker = class extends Original {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (e) => { if (hold && e.data && e.data.type === 'plant_halls') { e.stopImmediatePropagation(); held.push(e.data); } });
      window.__halls = () => { hold = false; for (const data of held.splice(0)) this.dispatchEvent(new MessageEvent('message', {data})); };
    }
  };
})();"""
FOLLOWED = "U03-D10-2"
FOLLOW_LINK = f"#/plant?scenario=sc03_feed_in_gap&arch=a_manual,b_lims_lite,c_context&seed=1&follow={FOLLOWED}"


def flag_before_its_record(browser, url, problems: list[str]) -> None:
    """The flag form opened before the record of its hall is there offers no state; when the record comes it offers the opposite of what the hall has."""
    with open_lab(browser, f"{url}#/plant?t=378978", SIZE, init_script=TOUR_SEEN_JS + HOLD_HALLS_JS) as (page, _, _):
        page.wait_for_selector("#plant[data-plant-scene=ready]", timeout=90_000)
        open_form(page, "set_flag")
        fill_form(page, {"architecture": "c_context", "flag": "two_clocks"})
        early = page.evaluate("() => { const e = document.querySelector('[data-action-form] [name=on]'); return e ? e.value : null; }")
        if early is not None or page.query_selector("[data-act-apply]:not([disabled])") is not None:
            problems.append(f"the flag form offers '{early}' for a hall whose record has not arrived")
        page.evaluate("window.__halls()")
        try:
            page.wait_for_function("() => { const e = document.querySelector('[data-action-form] [name=on]'); return e && e.value === 'false'; }", timeout=10_000)
        except Exception:
            problems.append(f"two_clocks is on in c_context and the flag form offers '{page.evaluate('document.querySelector(`[data-action-form] [name=on]`)?.value')}' after its record has arrived, expected off")


def follow_and_back(browser, url, problems: list[str]) -> None:
    """A link that follows a sample: the event log is not of another day than the clock; and Back to the plant from Lineage still follows it."""
    with open_lab(browser, f"{url}{FOLLOW_LINK}", SIZE, init_script=TOUR_SEEN_JS + INIT) as (page, _, _):
        wait_scene(page)
        page.wait_for_selector(f"[data-trail-section='{FOLLOWED}']", timeout=20_000)
        clock, said = page.inner_text("[data-plant-clock]"), page.inner_text("#plant-live")
        if not said.startswith(" ".join(clock.split()[:2]) + " "):
            problems.append(f"the clock reads '{clock}' and the event log says '{said[:60]}'")
        page.click(f"[data-trail-section='{FOLLOWED}'] a[data-drill=lineage]")
        page.wait_for_selector("#lineage-view", timeout=RUN_TIMEOUT)
        page.click("#back-to-plant")
        wait_scene(page)
        if page.query_selector(f"[data-trail-section='{FOLLOWED}']") is None or f"follow={FOLLOWED}" not in page.evaluate("location.hash"):
            problems.append(f"Back to the plant drops the sample that was followed (the address is {page.evaluate('location.hash')[:120]})")


def focus_after_undo(browser, url, problems: list[str]) -> None:
    """Undo with the keyboard: the focus goes to the undo that takes its place, and, when the list is empty, to the line of the section."""
    with open_plant(browser, url, SIZE, init_script=INIT) as (page, _, _):
        wait_scene(page)
        pause(page)
        seek(page, AT)
        for i, action in enumerate((FEED, LATER)):
            enter(page, action, None)
            wait_epoch(page, i + 2)
        where = "() => { const e = document.activeElement; return e.matches('[data-undo]') ? 'undo' : e.closest('[data-plant-hud=actions]') && e.tagName === 'SUMMARY' ? 'section' : e.tagName; }"
        for epoch, expected in ((4, "undo"), (5, "section")):
            undo(page)
            wait_epoch(page, epoch)
            page.wait_for_timeout(200)
            got = page.evaluate(where)
            if got != expected:
                problems.append(f"after an undo that leaves {5 - epoch} actions the focus is on {got}, expected the {expected}")


# The form of an action: whether the focus ring of the control that has the focus is cut by the box that scrolls, and whether the name and the value of the instant stand in one row.
FORM_JS = """() => {
  const e = document.activeElement, body = document.querySelector('.plant-act-body').getBoundingClientRect(), b = e.getBoundingClientRect(), s = getComputedStyle(e);
  const ring = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
  const value = document.querySelector('[data-act-instant]'), name = value && value.previousElementSibling;
  const box = (sel) => { const x = document.querySelector(sel); return x ? getComputedStyle(x).border : null; };
  return {cut: b.bottom + ring > body.bottom + 0.5 || b.left - ring < body.left - 0.5 || b.top - ring < body.top - 0.5 || b.right + ring > body.right + 0.5,
          apart: value ? Math.abs(value.getBoundingClientRect().bottom - name.getBoundingClientRect().bottom) : 0, number: box('.plant-act input[type=number]'), time: box('.plant-act input[type=time]')};
}"""
# The ring of the time slider against the texts around it.
SCRUB_JS = """() => {
  const e = document.querySelector('[data-time=scrub]'), s = getComputedStyle(e), b = e.getBoundingClientRect(), ring = s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
  return ['.plant-scrub-name', '.plant-scrub-reading', '.plant-tick-label'].filter((q) => { const t = document.querySelector(q).getBoundingClientRect(); return b.top - ring < t.bottom - 1 && b.bottom + ring > t.top + 1; });
}"""


def forms_and_ring(browser, url, problems: list[str]) -> None:
    with open_plant(browser, url, (1440, 900), init_script=INIT) as (page, _, _):
        wait_scene(page)
        pause(page)
        for kind in ("raise_alarm", "analyzer_down", "change_lot"):
            open_form(page, kind)
            page.wait_for_function("() => document.activeElement.closest('.plant-act') !== null", timeout=10_000)
            f = page.evaluate(FORM_JS)
            if f["cut"]:
                problems.append(f"{kind}: the focus ring of the first control is cut by the box of the form")
            if f["apart"] > 2:
                problems.append(f"{kind}: the name of the instant and its value stand {f['apart']:.0f} px apart in height")
            if f["time"] is not None and f["number"] is not None and f["time"] != f["number"]:
                problems.append(f"{kind}: the time field has the border '{f['time']}', the number field '{f['number']}'")
            page.keyboard.press("Escape")
        clip = page.locator(".plant-scrub").bounding_box()
        before = page.screenshot(clip=clip)
        page.focus("[data-time=scrub]")
        page.keyboard.press("ArrowRight")
        page.keyboard.press("ArrowLeft")
        crossed = page.evaluate(SCRUB_JS)
        if crossed:
            problems.append(f"the focus ring of the time slider crosses {crossed}")
        if page.screenshot(clip=clip) == before:
            problems.append("the time slider does not show that it has the focus")


FLOWS = (("after a refusal", after_a_refusal), ("a flag form before its record", flag_before_its_record), ("a followed sample", follow_and_back), ("an undo by the keyboard", focus_after_undo), ("the forms", forms_and_ring), ("the tour after an action", tour_after_an_action), ("an undo while locked", undo_while_locked), ("a challenge, then the plant", challenge_then_plant), ("bad links", bad_links))


def check_plant_recover(browser, url) -> Result:
    problems: list[str] = []
    for name, flow in FLOWS:
        try:
            flow(browser, url, problems)
        except Exception as e:  # a page that crashed is a finding
            problems.append(f"{name}: {first_line(e)}")
    detail = ("after a refused action a card opens with its rows and the next action lands on its instant; the guided scene opens on the first press after an action; a refused undo is said on the bar; a run that does "
              "not open says why in the first screen and the plant opens at the next entry (a refused link, a challenge given up); the notice of a bad link is in the first screen at both sizes")
    return Result("plant_recover", not problems, detail + (f" | {problems[0]}" if problems else ""), {"problems": problems})
