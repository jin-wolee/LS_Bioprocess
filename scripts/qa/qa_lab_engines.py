#!/usr/bin/env python3
"""The periodic check of Firefox and WebKit on the core paths of the lab (docs/design/lab_ui.md section 12, "The periodic check of Firefox and WebKit"). Run by hand before a deploy; part of no gate.

    uv run --frozen playwright install firefox webkit
    uv run --frozen python scripts/qa/qa_lab_engines.py [--root dist/lab] [--out qa_out/lab_engines] [--no-build] [--engines firefox webkit]

Runs `npm run build:lab` first unless --no-build, serves --root, and runs each core path in Chromium (the reference) and in each engine, headless, on the same build. Every path is a check that exists,
run in another browser: `check_one_flag` (the Home card), the cancel and the retry of that card, `narrow_problems` (the comparison at 390 px and its change of language) and `check_plant_fallback` (the
plant without WebGL). This file is the CLI, the browser runs and the comparison of what they read; the judgements and the report are the pure functions of qa_lab_engines_helpers.py. Writes
results.json and summary.md to --out; exit 0 all passed, 1 a difference or a failure, 2 something was not verified. Times are printed with their conditions and never judged.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import sys
import time
from pathlib import Path
from types import SimpleNamespace

from playwright.sync_api import sync_playwright

import qa_lab_engines_helpers as eh
from qa_build import build_local_lab
from qa_checks import first_line
from qa_infographic import serve
from qa_lab_browser import open_lab, wait_final
from qa_lab_compare import narrow_problems
from qa_lab_conditions import NO_WEBGL, RENDERER_JS, load_average
from qa_lab_oneflag import REQUESTS_JS, cancel_problems, check_one_flag, last_run, open_fold, press_run, read
from qa_lab_oneflag_helpers import one_flag_problems, one_flag_request_problems, signature
from qa_plant_checks import check_plant_fallback
from qa_plant_helpers import DEFAULT_OBJECTS, PLANT_VIEWPORTS

REPO = Path(__file__).resolve().parents[2]

# horizontal scroll of the page and the elements that cut their own content (overflow hidden or clip with more inside than shown)
LAYOUT_JS = """() => {
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/)[0] : '');
  const cut = v => v === 'hidden' || v === 'clip';
  const clipped = [...document.querySelectorAll('body *')].filter(e => {
    if (!e.checkVisibility()) return false;
    const s = getComputedStyle(e);
    return (cut(s.overflowX) && e.scrollWidth > e.clientWidth + 2) || (cut(s.overflowY) && e.scrollHeight > e.clientHeight + 2);
  }).map(name);
  return {overflow: document.documentElement.scrollWidth - window.innerWidth, clipped: [...new Set(clipped)].sort()};
}"""

# whether each control shows a focus ring when it is focused (an outline or a shadow). The focus is taken off first: a button that a click of the mouse left focused is not judged again by Firefox when it
# is focused a second time, and would read as having no ring. It is taken off again afterwards, so the check that goes on finds the page as it left it
FOCUS_JS = """selectors => Object.fromEntries(selectors.map(s => {
  const e = document.querySelector(s);
  if (!e || !e.checkVisibility()) return [s, 'absent'];
  if (document.activeElement) document.activeElement.blur();
  e.focus({focusVisible: true, preventScroll: true});
  const c = getComputedStyle(e);
  const ring = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none';
  const state = document.activeElement !== e ? 'not focusable' : ring ? 'ring' : 'no ring';
  e.blur();
  return [s, state];
}))"""

COMPARE_CONTROLS = ["#lang-toggle", "#cmp-pick-0", "#cmp-pick-1", "[data-results-detail] > summary", "[data-results-flags] > summary"]
CARD_CONTROLS = ["#lang-toggle", "#one-flag-run", "#one-flag-results", "#one-flag-setup", "#one-flag section[data-question=detection] details > summary"]
# in a narrow window the language is behind the button Menu of the header (docs/design/lab_ui.md section 31.6), so the button stands for it there
NARROW = {"#lang-toggle": "#header-menu"}
CARD_390, COMPARE_390 = ([NARROW.get(c, c) for c in controls] for controls in (CARD_CONTROLS, COMPARE_CONTROLS))
# the controls of each screen whose focus ring is read
CONTROLS = {
    "card": CARD_CONTROLS, "card_390": CARD_390, "retried": CARD_CONTROLS, "card_results": ["#lang-toggle", "[data-results-detail] > summary", "[data-results-flags] > summary"],
    "compare_390_en": COMPARE_390, "compare_390_ko": COMPARE_390, "plant_text": ["#lang-toggle", "#nav-home"],
}

# WebKit has no switch for WebGL: the page's canvas is made to answer nothing for a WebGL kind, before any page code runs
NO_WEBGL_JS = """(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : original.call(this, kind, ...rest); };
})();"""
NO_WEBGL_HOW = {"chromium": "the browser switch --disable-3d-apis", "firefox": "the preference webgl.disabled", "webkit": "simulated, getContext answers nothing for WebGL (WebKit has no switch)"}


def prober(screens: dict):
    """The probe that the checks call on a screen: its layout and the focus ring of its controls go into `screens`."""
    def probe(page, screen: str) -> None:
        page.keyboard.press("Shift")  # the last input is a key, so that a focus shows its ring as for a reader at the keyboard
        screens[screen] = {**page.evaluate(LAYOUT_JS), "focus": page.evaluate(FOCUS_JS, CONTROLS[screen])}
    return probe


class _NoWebGLByScript:
    """A browser whose every new context stubs WebGL out; enough of the Browser interface for `open_lab` and the plant check."""
    def __init__(self, browser):
        self.browser = browser

    def new_context(self, **kwargs):
        context = self.browser.new_context(**kwargs)
        context.add_init_script(NO_WEBGL_JS)
        return context

    def close(self):
        self.browser.close()


def no_webgl_browser(pw, engine: str):
    if engine == "chromium":
        return pw.chromium.launch(headless=True, args=["--disable-3d-apis"])
    if engine == "firefox":
        return pw.firefox.launch(headless=True, firefox_user_prefs={"webgl.disabled": True})
    return _NoWebGLByScript(pw.webkit.launch(headless=True))


# Each run takes (pw, engine, browser, url, out) and returns {path: (problems, facts, screens)}: what the existing checks found, what was read (numbers, statuses, counts) and the layout.

def run_card(pw, engine, browser, url, out):
    record, screens = {}, {}
    result = check_one_flag(browser, url, record=record, probe=prober(screens))
    record["_card_answer_s"] = result.data.get("seconds")
    return {"home_to_results": (result.data.get("problems", [result.detail]), record, screens)}


def run_cancel_retry(pw, engine, browser, url, out):
    screens = {}
    with open_lab(browser, url, init_script=REQUESTS_JS) as (page, errors, _):
        wait_final(page)
        problems, _ = cancel_problems(page)
        press_run(page)
        problems += one_flag_request_problems(last_run(page))
        open_fold(page)
        found = read(page)
        problems += one_flag_problems(found, "en")
        posted = [r for r in page.evaluate("window.__labRequests") if r.get("type") == "run" and r.get("architectures")]
        if len(posted) != 2:
            problems.append(f"a run, its cancel and the retry posted {len(posted)} runs of the card, not 2")
        prober(screens)(page, "retried")
        problems += [f"console: {e[:100]}" for e in errors if "HTTP 4" not in e]
    return {"cancel_retry": (problems, {"figures": signature(found), "card_runs_posted": len(posted)}, screens)}


def run_narrow(pw, engine, browser, url, out):
    record, screens = {}, {}
    table, language = eh.split_narrow(narrow_problems(browser, url, record=record, probe=prober(screens)))
    return {
        "language_compare": (language, {k: record[k] for k in ("cells_ko", "pick_en", "pick_ko", "paired_ko", "runs_posted")}, {"compare_390_ko": screens["compare_390_ko"]}),
        "table_390": (table, {k: record[k] for k in ("cells_en", "paired_en")}, {"compare_390_en": screens["compare_390_en"]}),
    }


def run_no_webgl(pw, engine, browser, url, out):
    screens = {}
    (out / engine).mkdir(parents=True, exist_ok=True)
    # the check of the plant QA as it is: it launches "chromium" with a switch, so it is handed a launcher that gives this engine with WebGL off
    result = check_plant_fallback(SimpleNamespace(chromium=SimpleNamespace(launch=lambda **_: no_webgl_browser(pw, engine))), url, out / engine)
    off = no_webgl_browser(pw, engine)
    try:
        with open_lab(off, url, PLANT_VIEWPORTS["1280"]) as (page, _, _):
            page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
            page.click("#enter-plant")
            page.wait_for_selector("#plant-text", timeout=60_000)
            page.wait_for_function("(n) => document.querySelectorAll('[data-plant-table=halls] tbody tr').length >= n", arg=DEFAULT_OBJECTS["hall"], timeout=60_000)
            prober(screens)(page, "plant_text")
    finally:
        off.close()
    return {"no_webgl": (result.data["problems"], {"fallback": result.detail.split(" | ")[0]}, screens)}


RUNS = [(("home_to_results",), run_card), (("cancel_retry",), run_cancel_retry), (("language_compare", "table_390"), run_narrow), (("no_webgl",), run_no_webgl)]


def renderer_of(browser) -> str:
    context = browser.new_context()
    try:
        return context.new_page().evaluate(RENDERER_JS) or NO_WEBGL
    finally:
        context.close()


def run_engine(pw, engine: str, url: str, out: Path) -> dict:
    """{error} when the engine did not start, else {version, renderer, paths: {path: {problems, facts, screens, crashed, seconds}}}. A run of two paths has its time in the first."""
    try:
        browser = getattr(pw, engine).launch(headless=True)
    except Exception as e:  # not installed, or it cannot start on this machine: not verified, never passed
        return {"error": first_line(e)}
    try:
        outcome = {"version": browser.version, "renderer": renderer_of(browser), "paths": {}}
        for ids, run in RUNS:
            began, trace = time.perf_counter(), None
            try:
                found, crashed = run(pw, engine, browser, url, out), False
            except Exception as e:
                found, crashed, trace = {p: ([f"did not complete: {first_line(e)}"], {}, {}) for p in ids}, True, str(e)[:1500]
            seconds = time.perf_counter() - began
            for at, path in enumerate(ids):
                problems, facts, screens = found[path]
                outcome["paths"][path] = {"problems": problems, "facts": facts, "screens": screens, "crashed": crashed, "trace": trace, "seconds": seconds if at == 0 else None}
            print(f"{engine}: {', '.join(ids)} read in {seconds:.1f} s", flush=True)
        return outcome
    finally:
        browser.close()


def _facts(data: dict) -> dict:
    return {k: v for k, v in data["facts"].items() if not k.startswith("_")}  # a key with an underscore is a time, never compared


def rows_of(outcomes: dict) -> list[dict]:
    """One row for each engine and path: Chromium judged by its own checks, another engine by what differs from Chromium (docs/design/lab_ui.md section 12)."""
    reference = outcomes[eh.REFERENCE]
    rows = []
    for engine, outcome in outcomes.items():
        for path, _ in eh.PATHS:
            data = outcome.get("paths", {}).get(path)
            row = {"engine": engine, "path": path, "result": [], "rendering": [], "seconds": data and data["seconds"]}
            if data is None:
                row["status"] = eh.NOT_VERIFIED
            elif engine == eh.REFERENCE:
                for problem in data["problems"]:
                    row[eh.kind_of(problem)].append(problem)
                row["status"] = eh.reference_verdict(started=True, problems=data["problems"])
            elif "paths" not in reference:
                row["status"], row["result"] = eh.NOT_VERIFIED, ["not compared: Chromium, the reference, did not start"]
            else:
                ref = reference["paths"][path]
                shared = [p for p in data["problems"] if p in ref["problems"]]
                for problem in data["problems"]:
                    if problem not in shared:
                        row[eh.kind_of(problem)].append(problem)
                if not (data["crashed"] or ref["crashed"]):
                    row["result"] += eh.fact_differences(_facts(ref), _facts(data))
                    row["rendering"] += eh.layout_differences(ref["screens"], data["screens"])
                row["status"] = eh.verdict(started=True, reference_crashed=ref["crashed"], result=row["result"], rendering=row["rendering"], shared=shared)
                row["result"] += [f"also in chromium: {p}" for p in shared]
            rows.append(row)
    return rows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=REPO / "dist" / "lab", help="directory served; the build output")
    ap.add_argument("--out", type=Path, default=REPO / "qa_out" / "lab_engines")
    ap.add_argument("--no-build", action="store_true", help="serve --root as it is")
    ap.add_argument("--engines", nargs="+", choices=eh.ENGINES, default=list(eh.ENGINES), help="the engines compared with Chromium")
    args = ap.parse_args(argv)
    if not args.no_build and build_local_lab() != 0:
        print("npm run build:lab failed", file=sys.stderr)
        return 1
    if not (args.root / "index.html").exists():
        print(f"missing {args.root / 'index.html'} (run npm run build:lab)", file=sys.stderr)
        return 1
    args.out.mkdir(parents=True, exist_ok=True)
    load_start = load_average()
    with serve(args.root) as url, sync_playwright() as pw:
        outcomes = {engine: run_engine(pw, engine, url, args.out) for engine in (eh.REFERENCE, *args.engines)}
    ran = {name: o for name, o in outcomes.items() if "paths" in o}
    conditions = eh.conditions_line(load_start, load_average(), os.cpu_count() or 0, f"{platform.system()} {platform.release()} {platform.machine()}",
                                    {n: o["version"] for n, o in ran.items()}, {n: o["renderer"] for n, o in ran.items()})
    answers = {n: o["paths"]["home_to_results"]["facts"].get("_card_answer_s") for n, o in ran.items()}
    notes = [
        "card answer (20 seeds, two records, click to answer): " + ", ".join(f"{n} {s:.1f} s" for n, s in answers.items() if s is not None),
        "language_compare and table_390 are one run: its time stands in language_compare. The time of home_to_results includes a public build made by the check.",
        "WebGL was turned off for no_webgl by: " + "; ".join(f"{n}: {NO_WEBGL_HOW[n]}" for n in ran),
        "Viewports 1440x900 and 390x844, the plant as text at 1280x720. The focus ring is read after element.focus(); the order of the Tab key is not checked.",
    ]
    rows = rows_of(outcomes)
    text = eh.report_text(rows, {n: o["error"] for n, o in outcomes.items() if "error" in o}, conditions, notes)
    (args.out / "summary.md").write_text(f"# Lab QA in other engines\n\n{text}", encoding="utf-8")
    (args.out / "results.json").write_text(json.dumps({"rows": rows, "conditions": conditions, "outcomes": outcomes}, indent=2, ensure_ascii=False), encoding="utf-8")
    print(text)
    return eh.exit_code([r["status"] for r in rows])


if __name__ == "__main__":
    sys.exit(main())
