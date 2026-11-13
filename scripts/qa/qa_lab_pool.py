"""The checks of the pool genealogy for scripts/qa/qa_lab.py: `lineage_pool` and `sc12_pool` (docs/design/lab_ui.md sections 12 and 27).

`lineage_pool`: Given SC10 at seed 1 and the pool pick, the Lineage screen draws the pool sample P1-S1 for A, B, C and C without derivation_links as the typed table says
(qa_lab_pool_helpers.LINEAGE_EXPECTED): C the provenance of two batches, two harvests, three cycles and the pool joined by nine edges; the others the batch rows named by the free-text note, no edge
and a gap where the link to the pool would be; the origin question correct only in C; no unit and no process context for a pool sample; the inputs of the pool block printed in the result block with the
provisional chip on exactly those that follow to a source below main-reread, and carried by the Worker's message; the question and the truth in Korean.
`sc12_pool`: Given the pool case at its first seed, choosing the case swaps the default records to the six (C without derivation_links added), and the downstream lists on the page equal the typed
FX12p table (qa_lab_pool_helpers.BREAKOUT_POOL_EXPECTED): direction 2 not reachable where the flag is off and a set where it is on, direction 3 with the downstream kinds, the line that the downstream
is not reachable, the hold on the pool, the retro-flag of the pool results. A case with no downstream block shows no direction 2. Screenshots go to <out>/shots (not tracked).
"""
from __future__ import annotations

import json
from pathlib import Path

from qa_checks import Result
from qa_lab_browser import RECORD_JS, go, open_lab, set_lang, wait_final
from qa_lab_breakout import run_case
from qa_lab_helpers import keys_deep
from qa_lab_pool_helpers import (
    BREAKOUT_POOL_ARCHS, BREAKOUT_POOL_CASE, LINEAGE_ARCHS, POOL_SCENARIO, breakout_problems, lineage_problems,
)

LINEAGE_JS = """() => {
  const DERIVATION = ['harvested_from', 'split_into', 'pooled_into', 'drawn_as'];
  const view = document.querySelector('[data-lineage-view]');
  const labels = (el) => [...el.querySelectorAll('[data-label]')].map(x => x.textContent.trim());
  const origin = view.querySelector('[data-truth=origin]');
  const refs = [...document.querySelectorAll('[data-result] [data-ref]')];
  return {
    sample: view.dataset.sample,
    origin: origin ? labels(origin) : [],
    unit_shown: view.querySelector('[data-truth=unit] [data-label]') !== null,
    context_shown: view.querySelector('[data-truth=process_context]') !== null,
    columns: Object.fromEntries([...view.querySelectorAll('svg[data-lineage-column]')].map(svg => {
      const count = (sel, key) => [...svg.querySelectorAll(sel)].reduce((o, e) => ({...o, [e.dataset[key]]: (o[e.dataset[key]] ?? 0) + 1}), {});
      return [svg.dataset.lineageColumn, {
        tables: count('g[data-table]', 'table'),
        relations: count(DERIVATION.map(r => 'path.lg-edge[data-relation=' + r + ']').join(','), 'relation'),
        stubs: [...svg.querySelectorAll('g.lg-stub')].map(g => g.dataset.stub).filter(r => DERIVATION.includes(r)),
        answers: [...svg.querySelectorAll('[data-answer]')].map(a => ({question: a.dataset.question, verdict: a.dataset.verdict, answer: JSON.parse(a.dataset.answer)})),
        notes: Object.fromEntries([...svg.querySelectorAll('g[data-table=batch]')].map(g => [g.dataset.node.split(':')[1], (g.querySelector('g[data-field=downstream_note] text.lg-value') || {}).textContent || ''])
          .filter(([, t]) => t !== '')),
      }];
    })),
    inputs: [...new Set(refs.flatMap(r => r.dataset.ref.split(' ')))],
    provisional: [...new Set(refs.filter(r => r.dataset.status === 'provisional').flatMap(r => r.dataset.ref.split(' ')))],
  };
}"""

FOUND_POOL_JS = """() => [...document.querySelectorAll('[data-breakout-arch]')].map(a => {
  const kinds = (sel) => Object.fromEntries([...a.querySelectorAll(sel + ' li')].map(li => [li.dataset.kind, Number(li.querySelector('[data-label]').textContent)]));
  const d2 = a.querySelector('[data-direction-set="2"]');
  const d3 = a.querySelector('[data-direction-set="3"]');
  const cell = (metric) => { const c = a.querySelector('.bo-cell[data-metric="' + metric + '"]'); return c && c.dataset.num !== undefined ? [Number(c.dataset.num), Number(c.dataset.den)] : null; };
  const events = [...a.querySelectorAll('table[data-events] tr[data-event=hold_placed]')];
  return {
    id: a.dataset.breakoutArch,
    d2: d2 === null ? undefined : (d2.dataset.d2 === 'not_reachable' ? null : Number(d2.dataset.count)),
    d3: d3.dataset.d3 === 'not_reachable' ? null : kinds('[data-items="direction_3"]'),
    downstream_warning: a.querySelector('[data-warn=d3-downstream-unreachable]') !== null,
    pool_holds: events.filter(r => r.cells[2].textContent.includes('pool P1')).length,
    pool_contained: cell('containment.pool.contained'),
    d2_false_alarm: cell('identification.direction_2.false_alarm'),
    reflagged: Number(a.querySelector('[data-reflagged]').dataset.reflagged),
  };
})"""


def check_lineage_pool(browser, url, out: Path | None = None) -> Result:
    problems: list[str] = []
    with open_lab(browser, url, init_script=RECORD_JS) as (page, errors, _):
        wait_final(page)
        go(page, "lineage")
        page.wait_for_selector("#lineage-show:not([disabled])", timeout=30_000)
        page.select_option("#lineage-scenario", POOL_SCENARIO)
        page.check("#lineage-pick-pool")
        page.select_option("#lineage-ablation", "c_context_minus_derivation_links")
        page.click("#lineage-show")
        page.wait_for_selector("#lineage-view", timeout=90_000)
        found = page.evaluate(LINEAGE_JS)
        sent = [m for m in page.evaluate("window.__labMessages") if m["type"] == "lineage"]
        found["message_inputs"] = [i["ref"] for i in sent[-1].get("inputs", [])] if sent else []
        problems += lineage_problems(found)
        if sent:
            problems += [f"key {k} in the lineage message" for k in dict.fromkeys(keys_deep(sent[-1]["view"])) if k in ("contamination_onset", "true_state", "true_value", "answer_key")]
        else:
            problems.append("no lineage message")
        if out is not None:
            (out / "shots").mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out / "shots" / "pool_lineage_en.png"), full_page=True)
        set_lang(page, "ko")
        asked = page.text_content("svg[data-lineage-column=c_context] [data-question=origin] [data-i18n='lineage.q.origin']") or ""
        if "배치" not in asked:
            problems.append(f"the origin question is not in Korean on the page: {asked!r}")
        if "유닛이 없" not in (page.text_content("[data-truth=unit]") or ""):
            problems.append("the Korean truth column does not say that a pool sample has no unit")
        if out is not None:
            page.screenshot(path=str(out / "shots" / "pool_lineage_ko.png"), full_page=True)
        set_lang(page, "en")
        problems += [f"console: {e[:100]}" for e in errors]
    detail = f"{POOL_SCENARIO} seed 1, pool pick: {len(LINEAGE_ARCHS)} records against the typed table (sample {found['sample']}, origin {found['origin']})"
    return Result("lineage_pool", not problems, detail + (f" | {problems[0]}" if problems else ""), {"problems": problems})


def check_sc12_pool(browser, url, out: Path | None = None) -> Result:
    problems: list[str] = []
    with open_lab(browser, url, init_script=RECORD_JS) as (page, errors, _):
        wait_final(page)
        if page.query_selector("#nav-breakout") is None:
            return Result("sc12_pool", False, "the build does not offer the Break-out screen (a local build does: VITE_LAB_LOCAL=1 npm run build:lab)")
        go(page, "breakout")
        page.wait_for_selector("#breakout-run:not([disabled])", timeout=30_000)
        page.select_option("#breakout-case", BREAKOUT_POOL_CASE)
        ticked = [a for a in page.eval_on_selector_all("[id^=breakout-arch-]", "els => els.map(e => e.id.replace('breakout-arch-', ''))") if page.is_checked(f"#breakout-arch-{a}")]
        if ticked != BREAKOUT_POOL_ARCHS:
            problems.append(f"choosing the pool case ticks {ticked}, expected the six default records {BREAKOUT_POOL_ARCHS}")
        run_case(page, BREAKOUT_POOL_CASE, BREAKOUT_POOL_ARCHS)
        found = page.evaluate(FOUND_POOL_JS)
        problems += breakout_problems({f["id"]: {k: v for k, v in f.items() if k != "id"} for f in found})
        kind_words = page.eval_on_selector_all("[data-breakout-arch=c_context] [data-items=direction_3] li", "els => els.map(e => e.dataset.kind + ':' + e.textContent.trim())")
        for kind, word in (("harvest", "harvests"), ("pool", "pools"), ("chromatography_cycle", "Protein A cycles"), ("sample", "pool samples")):
            if not any(k.startswith(f"{kind}:") and word in k for k in kind_words):
                problems.append(f"direction 3 of C does not name the kind {kind} as {word!r}: {kind_words}")
        if out is not None:
            (out / "shots").mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out / "shots" / "sc12_pool_en.png"), full_page=True)
        sent = [m for m in page.evaluate("window.__labMessages") if m["type"] == "breakout_result"]
        if not sent or sent[-1]["result"].get("downstream") is not True or sent[-1]["result"]["needs"].get("derivation") != "derivation_links":
            problems.append("the breakout_result does not say that the case has a downstream block and name derivation_links")
        set_lang(page, "ko")
        if "도달할 수 없음" not in (page.text_content("[data-breakout-arch=a_manual] [data-d2=not_reachable]") or ""):
            problems.append("the Korean page does not say that direction 2 of A is not reachable")
        if out is not None:
            page.screenshot(path=str(out / "shots" / "sc12_pool_ko.png"), full_page=True)
        set_lang(page, "en")
        # a case with no downstream block shows nothing of direction 2 or of harvests and pools, though the report holds their rows
        run_case(page, "sc12_medium_lot", ["a_manual", "c_context"])
        if page.query_selector("[data-direction-set='2']") or page.query_selector("[data-containment=harvest]") or page.query_selector("[data-containment=pool]"):
            problems.append("the medium-lot case shows direction 2 or the containment of harvests and pools: it has no downstream block")
        problems += [f"console: {e[:100]}" for e in errors]
    detail = f"{BREAKOUT_POOL_CASE} seed 9013: {len(found)} records, direction 2 and the downstream kinds against the typed FX12p table"
    return Result("sc12_pool", not problems, detail + (f" | {problems[0]}" if problems else ""), {"problems": problems})
