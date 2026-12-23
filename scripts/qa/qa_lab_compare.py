"""The comparison by metric on Results as the check `results` reads it in a browser (docs/design/lab_ui.md section 29): the table at the top, its two folds, the paired differences, and the two records of a
narrow screen. The judgements are the pure functions of qa_lab_results_helpers.py; the run and everything else of the screen are in qa_lab_results.py.
"""
from __future__ import annotations

from qa_checks import VIEWPORTS
from qa_lab_browser import apply_state, go, open_lab, set_architectures, set_lang, wait_final, wait_run
from qa_lab_helpers import ordering_words
from qa_lab_oneflag import REQUESTS_JS, contrast_low
from qa_lab_oneflag_helpers import ordering_found
from qa_lab_results_helpers import paired_problems, side_by_side_problems, table_problems, zero_note_problems


# the comparison by metric (section 29): the table at the top and the tables of the detail with the box of each cell, the figures of the detail with their note, the paired differences, the folds and the pick
COMPARE_JS = """() => {
  const clean = e => e ? e.innerText.replace(/\\s+/g, ' ').trim() : '';
  const box = e => { const b = e.getBoundingClientRect(); return {visible: e.checkVisibility() && b.width > 0, top: b.top, left: b.left, right: b.right}; };
  const compare = document.querySelector('[data-compare]');
  const rows = t => [...t.querySelectorAll('tbody tr')].map(r => ({metric: r.dataset.metric, cells: [...r.querySelectorAll('[data-record-id]')].map(c => ({
    id: c.dataset.recordId, status: c.querySelector('[data-status]').dataset.status, value: clean(c.querySelector('.figure-value')) || c.querySelector('.figure-value').textContent, ...box(c)}))}));
  const fold = s => { const d = compare.querySelector(s); return {open: d.open, tab: d.querySelector(':scope > summary').tabIndex}; };
  const detail = compare.querySelector('[data-results-detail]');
  return {
    top: {columns: [...compare.querySelector('table').querySelectorAll('[data-column-id]')].map(c => c.dataset.columnId), rows: rows(compare.querySelector('table'))},
    detail: [...detail.querySelectorAll('table')].flatMap(rows),
    folds: {detail: fold('[data-results-detail]'), flags: fold('[data-results-flags]')},
    zeros: [...detail.querySelectorAll('[data-record-id] .figure')].map(f => ({id: f.closest('[data-record-id]').dataset.recordId, metric: f.dataset.metric,
      zero: f.dataset.status === 'reported' && [...f.querySelectorAll('.figure-value [data-label]')].every(x => x.textContent === '0'),
      note: (f.querySelector('[data-zero-by-construction]') || {dataset: {}}).dataset.zeroByConstruction ?? null})),
    paired: [...compare.querySelectorAll('.paired-pair')].map(p => ({comparison: p.dataset.comparison, baseline: p.dataset.baseline, rows: [...p.querySelectorAll('li[data-metric]')].map(r => ({
      metric: r.dataset.metric, status: r.dataset.status, value: clean(r.querySelector('.figure-value')), excluded: [...r.querySelectorAll('[data-reason]')].map(x => x.dataset.reason)}))})),
    pick: [...compare.querySelectorAll('[data-record-pick] select')].filter(s => s.checkVisibility()).map(s => s.value),
    text: clean(compare),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
}"""


def read_comparison(page) -> dict:
    return page.evaluate(COMPARE_JS)


def open_folds(page) -> list[str]:
    """Open the two folds of the comparison as a reader without a pointer does (the summary is in the tab order; Enter opens it); what is wrong on the way. An open fold stays as it is."""
    problems = []
    for name, state in read_comparison(page)["folds"].items():
        fold = f"[data-results-{name}]"
        if state["tab"] < 0:
            problems.append(f"the summary of the fold {name} is not in the tab order")
        if not state["open"]:
            page.focus(f"{fold} > summary")
            page.keyboard.press("Enter")
            page.wait_for_function("s => document.querySelector(s).open", arg=fold, timeout=10_000)
    return problems


def comparison_problems(page, ids, pairs) -> list[str]:
    """The comparison of the run just shown, wide: the folds arrive closed and open from the keyboard, the table, the notes of a zero by construction and the paired differences are as the design says."""
    first = read_comparison(page)
    problems = [f"the fold {name} is open on arrival" for name, state in first["folds"].items() if state["open"]] + open_folds(page)
    found = read_comparison(page)
    problems += table_problems(found["top"], ids) + zero_note_problems(found["zeros"]) + paired_problems(found["paired"], pairs)
    if found["pick"]:
        problems.append(f"the lists that pick two records are shown on a wide screen: {found['pick']}")
    return problems


def narrow_problems(browser, url, record: dict | None = None, probe=None) -> list[str]:
    """Given A, B, C and C without two_clocks at 390 px, Then each metric shows two values side by side, the first two of the run; When the reader picks C in the second list and changes the language,
    Then A and C stay side by side with the same statuses, the folds stay open, nothing scrolls sideways, and no text is below AA contrast in the light and the dark theme.
    `record` and `probe(page, screen)` serve the periodic check of Firefox and WebKit (qa_lab_engines.py): `record` is filled with what each language read and the runs the page posted."""
    problems: list[str] = []
    size = VIEWPORTS["390"]
    with open_lab(browser, url, size, init_script=REQUESTS_JS if record is not None else None) as (page, errors, _):
        wait_final(page)
        go(page, "setup")
        page.wait_for_selector("#run:not([disabled])", timeout=30_000)
        page.fill("#seed-count", "1")
        set_architectures(page, ["a_manual", "b_lims_lite", "c_context"])
        page.select_option("#ablation", "c_context_minus_two_clocks")
        page.click("#run")
        wait_run(page)
        page.wait_for_selector("[data-result][data-report]", timeout=10_000)
        first = read_comparison(page)
        problems += table_problems(first["top"], ["a_manual", "b_lims_lite", "c_context", "c_context_minus_two_clocks"])
        problems += side_by_side_problems(first["top"]["rows"], ["a_manual", "b_lims_lite"], size[0])
        page.select_option("#cmp-pick-1", "c_context")
        problems += open_folds(page)
        seen = {}
        for lang in ("en", "ko"):
            set_lang(page, lang)
            seen[lang] = found = read_comparison(page)
            if probe:
                probe(page, f"compare_390_{lang}")
            if found["pick"] != ["a_manual", "c_context"]:
                problems.append(f"{lang}: the pick reads {found['pick']} after A and C were picked")
            problems += [f"{lang}: {p}" for p in side_by_side_problems(found["top"]["rows"] + found["detail"], ["a_manual", "c_context"], size[0])]
            if not all(state["open"] for state in found["folds"].values()):
                problems.append(f"{lang}: a fold closed with the change of language")
            words = ordering_words(found["text"]) if lang == "en" else ordering_found(found["text"], lang)  # the English comparatives of ordering_found hold "at least one rerun", a denominator
            if words:
                problems.append(f"{lang}: words that rank or compare the records: {words}")
            if found["overflow"] > 0:
                problems.append(f"{lang}: horizontal overflow {found['overflow']} px with the folds open")
        statuses = {lang: [(r["metric"], c["id"], c["status"]) for r in f["top"]["rows"] + f["detail"] for c in r["cells"]] for lang, f in seen.items()}
        if statuses["en"] != statuses["ko"]:
            problems.append("the cells differ between the languages")
        if record is not None:
            for lang, f in seen.items():
                record[f"cells_{lang}"] = [(r["metric"], c["id"], c["status"], c["value"]) for r in f["top"]["rows"] + f["detail"] for c in r["cells"]]
                record[f"pick_{lang}"], record[f"paired_{lang}"] = f["pick"], f["paired"]
            record["runs_posted"] = sum(r.get("type") == "run" for r in page.evaluate("window.__labRequests"))
        for theme in ("light", "dark"):
            problems += apply_state(page, theme, "en") + [f"contrast ({theme}): {p}" for p in contrast_low(page)]
        problems += [f"console: {e[:100]}" for e in errors if "HTTP 4" not in e]
    return [f"390 px: {p}" for p in problems]
