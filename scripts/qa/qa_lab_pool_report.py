"""The checks `results_pool` and `pool_public` for scripts/qa/qa_lab.py (docs/design/lab_ui.md sections 12 and 27, item 8).

`results_pool`: Given SC10 over A, B, C and C without derivation_links at one seed, the SC10 section of Results holds the cells typed by hand in S4 batch 4 (C 3 of 3 exact; the other three records 0 of 3, all
in no origin), every share prints its denominator and the count after the horizon prints none, the inputs of the pool block carry their ids and the chip on exactly those that follow to a source below
main-reread, and the SC15 card runs only on the reader's button (no request on load) and then holds the six cases of its config with the changeover time as an input with its id, the denominators counted by
hand (3 SEC visits, 19 staffed days) and no word that ranks; every digit of both tables is inside a data-ref, data-result or data-label, in both languages, with no horizontal scroll at the narrow viewport.
`pool_public`: Given the public build (built with no VITE_LAB_LOCAL), then, while the rule says the sources are not re-read, the Worker holds none of the SC10 files and the page chunk none of the table texts, the
Setup picker has no SC10, `ready.pool` is null, Setup and Results say why in both languages, no section or card is drawn, and a `shared_hplc` request sent to the built Worker is refused as invalid_spec.
"""
from __future__ import annotations

import re
import tempfile
from pathlib import Path

from qa_checks import Result
from qa_infographic import serve
from qa_lab_breakout import build_public
from qa_lab_browser import RECORD_JS, go, open_lab, set_lang, wait_final, wait_run
from qa_lab_helpers import keys_deep, number_offenders, ordering_words
from qa_lab_pool_helpers import pool_inputs, pool_provisional
from qa_lab_pool_report_helpers import (
    POOL_ARCHS, POOL_SCENARIO, dictionary_texts, pool_public_rule, present, sc10_problems, sc15_ledger_id, sc15_problems, worker_names,
)

SC10_JS = """() => [...document.querySelectorAll('[data-pool-architecture]')].map(a => ({
  id: a.dataset.poolArchitecture,
  figures: Object.fromEntries([...a.querySelectorAll('.figure')].map(f => [f.dataset.metric, {
    status: f.dataset.status,
    median: (f.querySelector('.figure-value strong [data-label]') || {}).textContent ?? null,
    labels: [...f.querySelectorAll('.figure-meta [data-label]')].map(x => x.textContent.trim()),
  }])),
}))"""

SC15_JS = """() => [...document.querySelectorAll('[data-shared-hplc-case]')].map(c => {
  const items = [...c.querySelectorAll('ul.inputs > li')];
  const refOf = li => li && li.querySelector('[data-ref]');
  return {
    id: c.dataset.sharedHplcCase,
    policy: ((items[0] || {querySelector: () => null}).querySelector('[data-label]') || {}).textContent ?? null,
    setup: refOf(items[1]) ? {refs: refOf(items[1]).dataset.ref.split(' '), value: refOf(items[1]).querySelector('.ref-value').textContent.trim()} : null,
    figures: [...c.querySelectorAll('.figure')].map(f => ({
      metric: f.dataset.metric, status: f.dataset.status,
      median: (f.querySelector('.figure-value strong [data-label]') || {}).textContent ?? null,
      labels: [...f.querySelectorAll('.figure-meta [data-label]')].map(x => x.textContent.trim()),
    })),
  };
})"""

INPUTS_JS = """(sel) => {
  const refs = [...document.querySelectorAll(sel + ' [data-pool-inputs] [data-ref]')];
  return {refs: [...new Set(refs.flatMap(r => r.dataset.ref.split(' ')))], provisional: [...new Set(refs.filter(r => r.dataset.status === 'provisional').flatMap(r => r.dataset.ref.split(' ')))]};
}"""

# the words of the page, not the engine strings (lang="en" data, such as "nearest rank" in the rule of the percentile and the wording of a denominator)
PAGE_TEXT_JS = """(sel) => { const copy = document.querySelector(sel).cloneNode(true); copy.querySelectorAll('[lang=en]').forEach(x => x.remove()); return copy.textContent; }"""

# NUMBERS_JS of qa_lab_browser.py over the two tables only: every text node with a digit, and whether it sits under a data-ref, data-result or data-label element
TABLE_NUMBERS_JS = """() => {
  const out = [];
  for (const root of document.querySelectorAll('[data-pool-report], [data-shared-hplc]')) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !/\\d/.test(n.textContent)) continue;
      out.push({text: (n.textContent.match(/.{0,30}\\d+.{0,30}/s) || [n.textContent])[0].trim(), marked: !!el.closest('[data-ref],[data-result],[data-label]'), where: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(/\\s+/)[0] : '')});
    }
  }
  return out;
}"""


def check_results_pool(browser, url, out: Path | None = None) -> Result:
    problems: list[str] = []
    with open_lab(browser, url, init_script=RECORD_JS) as (page, errors, _):
        wait_final(page)
        go(page, "setup")
        page.wait_for_selector("#run:not([disabled])", timeout=30_000)
        if page.query_selector("[data-note=pool-refused]") is not None:
            return Result("results_pool", False, "the build does not offer the pool tables (a local build does: VITE_LAB_LOCAL=1 npm run build:lab)")
        page.select_option("#scenario", POOL_SCENARIO)
        page.fill("#seed-count", "1")
        for arch in ("a_manual", "b_lims_lite", "c_context"):
            page.set_checked(f"#arch-{arch}", True)
        page.select_option("#ablation", "c_context_minus_derivation_links")
        page.wait_for_selector("#run:not([disabled])", timeout=30_000)
        page.click("#run")
        wait_run(page, timeout=120_000)
        page.wait_for_selector("[data-pool-report]", timeout=30_000)
        problems += sc10_problems(page.evaluate(SC10_JS))
        # the inputs of the pool block, with the chip on exactly those that rest on a source below main-reread
        printed = page.evaluate(INPUTS_JS, "[data-pool-report]")
        expected = pool_inputs()
        if sorted(printed["refs"]) != sorted(expected):
            problems.append(f"SC10 prints the inputs {sorted(printed['refs'])}, expected {sorted(expected)}")
        if sorted(printed["provisional"]) != sorted(pool_provisional(expected)):
            problems.append(f"SC10 chips {sorted(printed['provisional'])}, expected {sorted(pool_provisional(expected))}")
        # the Worker's message carries the report beside the run's own, and nothing of the truth or a rank
        carried = [m for m in page.evaluate("window.__labMessages") if m["type"] == "result" and m.get("pool_genealogy")]
        if not carried:
            problems.append("the result message carries no pool_genealogy")
        elif any(k in ("contamination_onset", "true_state", "true_value", "answer_key", "ranks") for k in keys_deep(carried[-1]["pool_genealogy"])):
            problems.append("the pool_genealogy of the result holds a key of the truth or a rank")
        # the SC15 card: nothing was asked on load or by the run; the button asks, with the seeds of the run on screen
        if any(m["type"] == "shared_hplc_result" for m in page.evaluate("window.__labMessages")) or page.query_selector("[data-shared-hplc-case]") is not None:
            problems.append("the SC15 cases were asked for or drawn before the reader pressed the button")
        page.click("#shared-hplc-run")
        page.wait_for_selector("[data-shared-hplc] [data-result]", timeout=120_000)
        problems += sc15_problems(page.evaluate(SC15_JS), sc15_ledger_id())
        shared = page.evaluate(INPUTS_JS, "[data-shared-hplc]")
        if not shared["refs"]:
            problems.append("the SC15 card prints no input of the shared profile")
        if sorted(shared["provisional"]) != sorted(pool_provisional(shared["refs"])):
            problems.append(f"SC15 chips {sorted(shared['provisional'])}, expected {sorted(pool_provisional(shared['refs']))} (the inputs that follow to a source below main-reread)")
        # no word that ranks and no composite in either table, and the local notice on both
        text = page.evaluate(PAGE_TEXT_JS, "[data-pool-report]") + page.evaluate(PAGE_TEXT_JS, "[data-shared-hplc]")
        if ordering_words(text):
            problems.append(f"the tables use ranking words: {ordering_words(text)}")
        if len(page.query_selector_all("[data-note=not-for-publication]")) < 2:
            problems.append("the SC10 section and the SC15 card are not both marked not for publication in the local build")
        answered = [m for m in page.evaluate("window.__labMessages") if m["type"] == "shared_hplc_result"]
        if len(answered) != 1 or any(k in ("ranks", "rank", "score") for k in keys_deep(answered[-1]["report"])):
            problems.append(f"{len(answered)} shared_hplc_result messages, or a rank in one")
        # the numbers rule (invariant 3) over both tables in both languages, and the narrow viewport
        for lang in ("en", "ko"):
            set_lang(page, lang)
            nodes = page.evaluate(TABLE_NUMBERS_JS)
            if not nodes:
                problems.append(f"{lang}: the tables show no number")
            problems += [f"{lang}: '{o['text']}' ({o['where']}) sits outside a data-ref, data-result or data-label" for o in number_offenders(nodes)][:3]
        for key, word in (("pool.heading", "계보"), ("hplc.heading", "공유")):
            if word not in (page.text_content(f"[data-i18n='{key}']") or ""):
                problems.append(f"the heading {key} is not in Korean on the Korean page")
        if out is not None:
            (out / "shots").mkdir(parents=True, exist_ok=True)
            set_lang(page, "ko")
            page.screenshot(path=str(out / "shots" / "results_pool_ko.png"), full_page=True)
        set_lang(page, "en")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(150)
        overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        if overflow > 0:
            problems.append(f"the page scrolls sideways by {overflow}px at the narrow viewport")
        problems += [f"console: {e[:100]}" for e in errors]
    detail = f"{POOL_SCENARIO} at one seed: {len(POOL_ARCHS)} records against the typed SC10 cells, the six SC15 cases against the config and the hand-counted denominators"
    return Result("results_pool", not problems, detail + (f" | {problems[0]}" if problems else ""), {"problems": problems})


# A request sent to the built Worker itself, as the page would send it: the Worker chunk of the build is found among the files the page fetched, a second Worker is started on it and asked for SC15.
ASK_WORKER_JS = """async () => {
  const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /\\/assets\\/worker-[^/]*\\.js$/.test(n));
  if (!url) return {type: 'no_worker_url'};
  const worker = new Worker(url, {type: 'module'});
  return await new Promise((resolve) => {
    worker.onmessage = (e) => { if (e.data.type === 'error' || e.data.type === 'shared_hplc_result') { worker.terminate(); resolve(e.data); } };
    worker.onerror = (e) => { worker.terminate(); resolve({type: 'worker_error', message: String(e.message)}); };
    worker.postMessage({type: 'shared_hplc', id: 77, seeds: [31]});
  });
}"""

READY_POOL_JS = "() => (window.__labMessages.find(m => m.type === 'ready') || {}).pool"


def check_pool_public(browser) -> Result:
    """Builds the public build and checks it against the rule of src/pool_offer.ts (docs/design/lab_ui.md section 27, item 8)."""
    with tempfile.TemporaryDirectory(prefix="lab-public-pool-") as tmp:
        out = Path(tmp)
        built = build_public(out)
        if built.returncode != 0:
            return Result("pool_public", False, f"the public build failed: {(built.stderr or built.stdout)[-200:]}")
        with serve(out) as url:
            return pool_public_result(browser, url, out)


def pool_public_result(browser, url, out: Path, name="pool_public") -> Result:
    """The page of a public build, served at `url` from the folder `out`, against the rule of the pool reports."""
    expected = pool_public_rule()
    problems: list[str] = []
    worker = "".join(p.read_text(encoding="utf-8") for p in (out / "assets").glob("worker-*.js"))
    others = "".join(p.read_text(encoding="utf-8") for p in (out / "assets").glob("*.js") if not p.name.startswith("worker-"))
    held = present(worker, worker_names())
    texts = dictionary_texts()
    leaked = [key for key, value in texts.items() if value in worker + others]
    if bool(held) != expected or (held and set(held) != set(worker_names())):
        problems.append(f"the Worker of the public build holds {held or 'none of'} the SC10 and SC15 names; the rule says {'public' if expected else 'not public'}")
    if bool(leaked) != expected:
        problems.append(f"the public build {'holds' if leaked else 'lacks'} the texts of the two tables ({leaked}); the rule says {'public' if expected else 'not public'}")
    with open_lab(browser, url, init_script=RECORD_JS) as (page, errors, _):
        page.wait_for_selector("#main[data-ready=true]", timeout=60_000)
        offered = page.evaluate(READY_POOL_JS)
        if (offered is not None) != expected:
            problems.append(f"ready.pool is {'set' if offered is not None else 'null'} in the public build")
        go(page, "setup")
        scenarios = page.eval_on_selector_all("#scenario option", "els => els.map(e => e.value)")
        if (POOL_SCENARIO in scenarios) != expected:
            problems.append(f"the Setup picker {'lists' if POOL_SCENARIO in scenarios else 'does not list'} {POOL_SCENARIO}; the rule says {'public' if expected else 'not public'}")
        for lang in ("en", "ko"):
            set_lang(page, lang)
            for screen in ("setup", "results"):
                go(page, screen)
                noted = page.query_selector("[data-note=pool-refused]")
                if (noted is not None) == expected:
                    problems.append(f"{lang} {screen}: the refusal notice is {'shown' if noted is not None else 'absent'}; the rule says {'public' if expected else 'not public'}")
                elif noted is not None and (lang == "ko") != bool(re.search(r"[가-힣]", noted.text_content() or "")):
                    problems.append(f"{lang} {screen}: the refusal notice is not in the language of the page")
        set_lang(page, "en")
        go(page, "results")
        if page.query_selector("[data-pool-report], [data-shared-hplc], [data-note=not-for-publication]") is not None:
            problems.append("the public build draws a pool section, an SC15 card or a not-for-publication mark on Results")
        answer = page.evaluate(ASK_WORKER_JS)
        if expected:
            if answer.get("type") != "shared_hplc_result":
                problems.append(f"the public Worker did not answer the shared_hplc request: {str(answer)[:120]}")
        elif answer.get("type") != "error" or answer.get("code") != "invalid_spec" or "does not offer" not in answer.get("message", ""):
            problems.append(f"the public Worker answers a shared_hplc request with {str(answer)[:160]}, expected invalid_spec and the sentence of the build")
        problems += [f"console: {e[:100]}" for e in errors]
    state = "offered (every source re-read)" if expected else "refused (a source is below main-reread)"
    return Result(name, not problems, f"public build: the pool reports {state}; the Worker " + ("holds" if held else "holds none of") + " the SC10 files and the SC15 config" + (f" | {problems[0]}" if problems else ""), {"problems": problems})
