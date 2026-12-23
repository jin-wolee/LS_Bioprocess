"""Pure helpers of the periodic check of Firefox and WebKit on the core paths (scripts/qa/qa_lab_engines.py; docs/design/lab_ui.md section 12, "The periodic check of Firefox and WebKit").

Unit-tested in tests/test_qa_lab_engines.py. This module never opens a browser. It says which problems of the existing checks are of a result and which of the rendering, compares what an engine read with
what Chromium read, gives each path of each engine its verdict and writes the report. A browser that did not run is `not verified`, never `pass`.
"""
from __future__ import annotations

import re

# the core paths of the review of 2026-12-15 (item 17), with what each covers
PATHS = [
    ("home_to_results", "the Home card to all its results, with no second run"),
    ("cancel_retry", "a run cancelled after its first seed, then tried again"),
    ("language_compare", "a change of language that keeps the comparison"),
    ("table_390", "the comparison table at 390 px"),
    ("no_webgl", "the plant as text where the browser has no WebGL"),
]
REFERENCE = "chromium"
ENGINES = ("firefox", "webkit")
NOT_VERIFIED = "not verified"

# the words of the existing checks that speak of layout; every other problem is of a result (the safer side for a word not listed)
RENDERING = re.compile(r"horizontal overflow|side by side|the narrow screen shows|contrast \(|wide screen")
# the problems of the narrow check that were met while the language was changed
LANGUAGE = re.compile(r"^390 px: (en: |ko: |the cells differ between the languages)")


def kind_of(problem: str) -> str:
    """"rendering" or "result" for a problem of a check. What the page wrote to its console and a path that stopped are results, whatever words they hold."""
    if problem.startswith(("console:", "did not complete:")):
        return "result"
    return "rendering" if RENDERING.search(problem) else "result"


def split_narrow(problems) -> tuple[list[str], list[str]]:
    """The problems of the narrow check as (those of the table at 390 px, those of the change of language)."""
    language = [p for p in problems if LANGUAGE.match(p)]
    return [p for p in problems if p not in language], language


def _short(value, limit: int = 160) -> str:
    text = repr(value) if not isinstance(value, str) else value
    return text if len(text) <= limit else text[:limit] + "..."


def fact_differences(reference: dict, other: dict) -> list[str]:
    """The numbers, statuses, words and counts that another engine read differently from Chromium: one line for each fact, with both values (for a list, the first item that differs)."""
    found = []
    for key in dict.fromkeys([*reference, *other]):
        a, b = reference.get(key), other.get(key)
        if key in reference and key in other and a == b:
            continue
        if isinstance(a, list) and isinstance(b, list):
            at = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
            here, there = (_short(v[at]) if at < len(v) else "nothing" for v in (b, a))
            found.append(f"{key}: {len(a)} items in chromium, {len(b)} here, first difference at {at}: chromium {there}, here {here}")
        else:
            found.append(f"{key}: chromium {_short(a) if key in reference else 'nothing'}, here {_short(b) if key in other else 'nothing'}")
    return found


def layout_differences(reference: dict, other: dict) -> list[str]:
    """Where the layout of another engine differs from Chromium's, screen by screen. A screen: {overflow: px of sideways scroll, clipped: elements that cut their content, focus: {control: ring state}}."""
    found = []
    for screen in dict.fromkeys([*reference, *other]):
        a, b = reference.get(screen), other.get(screen)
        if a is None or b is None:
            found.append(f"{screen}: not measured {'here' if b is None else 'in chromium'}")
            continue
        if (a["overflow"] > 0) != (b["overflow"] > 0):
            found.append(f"{screen}: horizontal overflow {b['overflow']} px here, {a['overflow']} px in chromium")
        extra = [e for e in b["clipped"] if e not in a["clipped"]]
        gone = [e for e in a["clipped"] if e not in b["clipped"]]
        if extra:
            found.append(f"{screen}: clipped here and not in chromium: {', '.join(extra)}")
        if gone:
            found.append(f"{screen}: clipped in chromium and not here: {', '.join(gone)}")
        for control in dict.fromkeys([*a["focus"], *b["focus"]]):
            here, there = b["focus"].get(control, "absent"), a["focus"].get(control, "absent")
            if here != there:
                found.append(f"{screen}: focus ring of {control}: {here} here, {there} in chromium")
    return found


def verdict(*, started: bool, reference_crashed: bool, result: list, rendering: list, shared: list = ()) -> str:
    """The verdict of one path in an engine. `result` and `rendering` are what differs from Chromium; `shared` the problems that Chromium has too, which are a failure and no difference. An engine that
    did not start, and a path that Chromium did not complete (nothing to compare with), are `not verified`."""
    if not started or reference_crashed:
        return NOT_VERIFIED
    kinds = [name for name, problems in (("result difference", result), ("rendering difference", rendering)) if problems]
    return ", ".join(kinds) or ("fail (as chromium)" if shared else "pass")


def reference_verdict(*, started: bool, problems: list) -> str:
    """Chromium is the reference: it passes its check or fails it."""
    if not started:
        return NOT_VERIFIED
    return "fail" if problems else "pass"


def exit_code(statuses) -> int:
    """0: every path of every engine passed. 1: a difference or a failed reference. 2: something was not verified (or nothing ran) and nothing differed."""
    if any(s.startswith("fail") or "difference" in s for s in statuses):
        return 1
    return 0 if statuses and all(s == "pass" for s in statuses) else 2


def conditions_line(load_start, load_end, cpus: int, machine: str, versions: dict, renderers: dict) -> str:
    """The conditions of the times: the load of the machine at the start and the end, the machine, and the version and the renderer of each browser."""
    def load(x):
        return "/".join(f"{v:g}" for v in x)

    browsers = "; ".join(f"{name} {version} (renderer {renderers.get(name) or 'missing'})" for name, version in versions.items())
    return f"conditions: load {load(load_start)} to {load(load_end)} (1, 5 and 15 min) on {cpus} CPUs, {machine}; {browsers}"


def _seconds(value) -> str:
    return "-" if value is None else f"{value:.1f} s"


def report_text(rows: list[dict], errors: dict, conditions: str, notes: list) -> str:
    """The report: a table of verdicts (path by engine), what did not start and why, every difference under its kind, and the times with their conditions. `rows`: {engine, path, status, result,
    rendering, seconds}."""
    engines = list(dict.fromkeys(r["engine"] for r in rows))
    by_cell = {(r["engine"], r["path"]): r for r in rows}
    heads = [f"{e} (reference)" if e == REFERENCE else e for e in engines]
    lines = ["| path | " + " | ".join(heads) + " |", "|---" * (len(engines) + 1) + "|"]
    lines += [f"| {path} | " + " | ".join(by_cell[(e, path)]["status"] if (e, path) in by_cell else NOT_VERIFIED for e in engines) + " |" for path, _ in PATHS]
    lines += [""] + [f"- {path}: {what}" for path, what in PATHS]
    lines += [""] + [f"{name} did not start: {error}" for name, error in errors.items()]
    for r in rows:
        if not (r["result"] or r["rendering"]):
            continue
        lines += [f"{r['engine']} / {r['path']}"]
        lines += [f"  result: {p}" for p in r["result"]] + [f"  rendering: {p}" for p in r["rendering"]]
    lines += ["", "| times (reported, not judged) | " + " | ".join(engines) + " |", "|---" * (len(engines) + 1) + "|"]
    lines += [f"| {path} | " + " | ".join(_seconds((by_cell.get((e, path)) or {}).get("seconds")) for e in engines) + " |" for path, _ in PATHS]
    return "\n".join([*lines, "", conditions, *notes]) + "\n"
