"""The check `lab_feedback` of the headless QA of the lab (docs/design/lab_ui.md section 32): what the hands-on sweep of 2026-12-24 found on the lab's screens by operating them, each as the reader met it. What a
press brings is where the reader looks next: in the challenge a guess, a give-up and an opened sample bring their result to the top of the window with the focus on its heading, and from the opened rows one
button leads back to the row. The theme is kept over a reload and is one with the explainer's. Setup names what it could not use of a link, and Lineage names the records it shows. A flow takes a browser and the URL of the served build and appends its findings to `problems`; the check returns a Result and never exits or prints.
"""
from __future__ import annotations

from urllib.parse import quote

from qa_checks import Result, first_line
from qa_lab_browser import open_lab, start_challenge

RUN_TIMEOUT = 180_000

# Where the focus is: the id and the tag of the element that has it, and the top of its box in the window.
FOCUS_JS = """() => { const e = document.activeElement; const b = e.getBoundingClientRect(); return {id: e.id, tag: e.tagName, row: (e.closest('tr[data-row]') || {dataset: {}}).dataset.row || null, top: Math.round(b.top), window: innerHeight}; }"""


def brought(page, heading: str, what: str, problems: list[str]) -> None:
    """The heading has the focus and stands in the window."""
    try:
        page.wait_for_function("(id) => document.activeElement && document.activeElement.id === id", arg=heading, timeout=10_000)
    except Exception:
        at = page.evaluate("(id) => { const e = document.getElementById(id); return e ? Math.round(e.getBoundingClientRect().top) : null; }", heading)
        return problems.append(f"{what}: the focus is on {page.evaluate(FOCUS_JS)['tag']} and the result is at {at} px of the window")
    page.wait_for_timeout(300)
    f = page.evaluate(FOCUS_JS)
    if not 0 <= f["top"] < f["window"] / 2:
        problems.append(f"{what}: the heading of the result is at {f['top']} px of a window of {f['window']}")


def challenge_results(browser, url, problems: list[str]) -> None:
    with open_lab(browser, url, (1440, 900)) as (page, errors, _):
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        start_challenge(page, "sample", shown="a_manual", seed=1, timeout=RUN_TIMEOUT)
        row = page.locator("[data-table=samples] tr[data-row]").nth(60)
        sample = row.get_attribute("data-row")
        row.locator(".row-open").click()
        page.wait_for_selector("#challenge-opened svg", timeout=20_000)
        brought(page, "challenge-opened-heading", "Open on a row in the middle of the table", problems)
        if page.query_selector("[data-opened-back]") is None:
            problems.append("the opened rows have no way back to the row they were opened from")
        else:
            page.click("[data-opened-back]")
            page.wait_for_timeout(300)
            f = page.evaluate(FOCUS_JS)
            if f["row"] != sample or not 0 <= f["top"] < f["window"]:
                problems.append(f"back from the opened rows: the focus is on the row {f['row']} at {f['top']} px, expected {sample} in the window")
        page.locator("[data-table=samples] tr[data-row] .row-guess").nth(3).click()
        page.wait_for_selector("[data-reveal]", timeout=RUN_TIMEOUT)
        brought(page, "reveal-heading", "Guess this one", problems)
        # the reader comes back to the screen: nothing was pressed, so the focus stays with the heading of the screen
        page.click("#nav-notes")
        page.wait_for_selector("#main[data-screen=notes]", timeout=10_000)
        page.click("#nav-challenge")
        page.wait_for_selector("[data-reveal]", timeout=10_000)
        page.wait_for_timeout(300)
        if page.evaluate(FOCUS_JS)["tag"] != "H1":
            problems.append(f"entering the challenge again moves the focus to {page.evaluate(FOCUS_JS)}")
        page.click("#challenge-new")
        page.wait_for_selector("#challenge-start:not([disabled])", timeout=30_000)
        start_challenge(page, "sample", shown="a_manual", seed=1, timeout=RUN_TIMEOUT)
        page.click("#challenge-giveup")
        page.wait_for_selector("[data-reveal]", timeout=RUN_TIMEOUT)
        brought(page, "reveal-heading", "Give up", problems)
        problems += [f"challenge: console: {e[:140]}" for e in errors][:2]


THEME_JS = "() => ({page: document.documentElement.dataset.theme || 'auto', select: document.querySelector('#theme-select').value, kept: localStorage.getItem('sll.theme')})"


def theme_kept(browser, url, problems: list[str]) -> None:
    """The theme chosen in the lab is there after a reload; the one the explainer keeps (the same key on the same origin) is the lab's when it opens; a theme only the explainer has is left alone."""
    with open_lab(browser, url, (1440, 900)) as (page, _, _):
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        page.select_option("#theme-select", "dark")
        page.reload(wait_until="load")
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        got = page.evaluate(THEME_JS)
        if got != {"page": "dark", "select": "dark", "kept": "dark"}:
            problems.append(f"Dark chosen in the lab, then a reload: {got}")
        page.select_option("#theme-select", "auto")
        if page.evaluate(THEME_JS)["kept"] != "auto":
            problems.append("the choice to follow the system is not kept")
    for kept, shown in (("dark", "dark"), ("neon", "auto")):
        with open_lab(browser, url, (1440, 900), init_script=f"if (!localStorage.getItem('sll.theme')) localStorage.setItem('sll.theme', '{kept}');") as (page, _, _):
            page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
            got = page.evaluate(THEME_JS)
            if got != {"page": shown, "select": shown, "kept": kept}:
                problems.append(f"the explainer kept {kept}: the lab opens with {got}")


NOTES_JS = "() => { const e = document.querySelector('[data-link-notes]'); return e ? {fields: [...e.querySelectorAll('[data-link-note]')].map((x) => x.dataset.linkNote), bottom: e.getBoundingClientRect().bottom, window: innerHeight} : null; }"


def setup_link(browser, url, problems: list[str]) -> None:
    """What the page could not use of a Setup link is named on the first screen; a link that is read as it stands has no notes."""
    for query, expected in (("scenario=nope&arch=zzz&seeds=1009", ["scenario", "arch"]), ("scenario=default&bays=foo&analyzers=bar&capture=xyz", ["bays", "analyzers", "capture"]), ("scenario=default&seeds=1", None)):
        with open_lab(browser, f"{url}#/setup?{query}", (1440, 900)) as (page, _, _):
            page.wait_for_selector("#run-section", timeout=60_000)
            got = page.evaluate(NOTES_JS)
            if (got and got["fields"]) != expected:
                problems.append(f"Setup opened with {query}: the notes name {got and got['fields']}, expected {expected}")
            elif got and got["bottom"] > got["window"]:
                problems.append(f"Setup opened with {query}: the notes end at {got['bottom']:.0f} px of a window of {got['window']}")


def lineage_of_a_switched_flag(browser, url, problems: list[str]) -> None:
    """Lineage opened from a plant whose c_context has two_clocks switched off: the summary names the records the columns show."""
    actions = '[{"kind":"set_flag","at":900900,"architecture":"c_context","flag":"two_clocks","on":false}]'
    plant = quote(f"scenario=sc03_feed_in_gap&arch=a_manual,b_lims_lite,c_context&seed=1&actions={quote(actions, safe='')}&t=901200", safe="")
    with open_lab(browser, f"{url}#/lineage?from=plant&sample=U03-D10-2&plant={plant}", (1440, 900)) as (page, _, _):
        page.wait_for_selector("#lineage-view", timeout=RUN_TIMEOUT)
        columns = page.eval_on_selector_all(".lg-column", "els => els.map((e) => e.dataset.architecture)")
        summary = page.inner_text("[data-result] dl.facts")
        if ", ".join(columns) not in summary:
            problems.append(f"the columns are {columns} and the summary says '{' / '.join(summary.split())[:160]}'")


FLOWS = (("the results of the challenge", challenge_results), ("the theme", theme_kept), ("a Setup link", setup_link), ("the records of Lineage", lineage_of_a_switched_flag))


def check_lab_feedback(browser, url) -> Result:
    problems: list[str] = []
    for name, flow in FLOWS:
        try:
            flow(browser, url, problems)
        except Exception as e:  # a page that crashed is a finding
            problems.append(f"{name}: {first_line(e)}")
    detail = ("in the challenge a guess, a give-up and an opened sample bring their result into the window with the focus on its heading, and one button leads back to the row; the theme is kept over a reload and shared with the "
              "explainer; Setup names what it could not use of a link; the summary of Lineage names the records of its columns")
    return Result("lab_feedback", not problems, detail + (f" | {problems[0]}" if problems else ""), {"problems": problems})
