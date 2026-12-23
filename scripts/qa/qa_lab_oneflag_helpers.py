"""Pure helpers of the check `one_flag` (scripts/qa/qa_lab_oneflag.py): the card "What one stored timestamp changes" on Home (A3, docs/design/lab_ui.md section 26).

Unit-tested in tests/test_qa_lab_oneflag.py with expected values typed by hand. This module never opens a browser. The facts it judges are what `ONE_FLAG_JS` (qa_lab_oneflag.py) reads off the page:
the card, its Run button, its answer (one result block, three questions, two records each, the figures with their status), the requests the page sent to the Worker, and the form that the link of
the card fills on Setup. Times are not judged here: no budget exists for the run (the check reports it).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from qa_lab_helpers import ordering_words

REPO = Path(__file__).resolve().parents[2]

ONE_FLAG_SCENARIO = "sc03_feed_in_gap"
ONE_FLAG_ARCHS = ["c_context", "c_context_minus_two_clocks"]
ONE_FLAG_FLAG = "two_clocks"
# the rows of each question, in the order the card shows them (the design note, section 26 as section 28 replaces its table); `exact_reconstruction` is not among them on purpose
ONE_FLAG_QUESTIONS = {
    "mismatch": ["alignment_error.context_mismatch", "alignment_error.joined"],
    "detection": [f"detection.by_type.feed_in_gap.{f}" for f in ("recall", "precision", "false_alarm", "realised")],
    "cost": ["hold_limit.rejected", "hold_limit.availability_limit_lifted", "availability.available"],
}
FIGURE_STATUSES = ("reported", "none_occurred", "not_evaluable", "not_modelled", "not_applicable")
# words that rank or compare records, in Korean (tests/test_readme_ko.py has the list of the README; the comparatives are added)
KOREAN_ORDERING = ["더 낫", "더 좋", "우수", "최고", "최악", "승자", "이긴", "앞선", "뛰어난", "우월", "열등", "우승", "순위", "더 높", "더 낮", "더 많", "더 적", "가장", "제일"]
COMPARATIVES = re.compile(r"\b(higher|lower|more|less|fewer|greater|larger|smaller|most|least|beats?|ahead)\b", re.I)


def one_flag_seeds() -> list[int]:
    """The first 20 seeds of the list of experiment 1, read from the file the lab bundles."""
    return json.loads((REPO / "data" / "scenarios" / "experiments" / "experiment1.json").read_text(encoding="utf-8"))["seeds"][:20]


def ordering_found(text: str, lang: str) -> list[str]:
    """Words of a text that rank the records or compare them, each once."""
    if lang == "ko":
        return [w for w in KOREAN_ORDERING if w in text]
    return list(dict.fromkeys([*ordering_words(text), *(m.group(0).lower() for m in COMPARATIVES.finditer(text))]))


def one_flag_load_problems(requests) -> list[str]:
    """Given the requests the page sent to the Worker before any click, then none of them is a run with an architecture: the card never runs on page load (Home's own request has none)."""
    runs = [r for r in requests if r.get("type") == "run" and r.get("architectures")]
    return [f"the page asked for a run with {r['architectures']} before any click" for r in runs]


def one_flag_request_problems(request) -> list[str]:
    """The `run` request of a click on the card is exactly the run of the design: the scenario, the two records in order, the first 20 seeds, no setting and no actions."""
    if request is None:
        return ["no run request was sent by the click"]
    problems = []
    if request.get("scenario") != ONE_FLAG_SCENARIO:
        problems.append(f"the card ran scenario {request.get('scenario')}, not {ONE_FLAG_SCENARIO}")
    if request.get("architectures") != ONE_FLAG_ARCHS:
        problems.append(f"the card ran {request.get('architectures')}, not {ONE_FLAG_ARCHS} in this order")
    if request.get("seeds") != one_flag_seeds():
        problems.append(f"the card ran seeds {request.get('seeds')}, not the first 20 of the list")
    if request.get("settings") != {} or request.get("has_actions"):
        problems.append(f"the card changed settings {request.get('settings')} or carried actions")
    if request.get("keys") != ["schema_version", "scenario", "settings", "architectures", "seeds"]:
        problems.append(f"the spec of the card has the keys {request.get('keys')}: no list of profiles and no capture path belongs to it")
    return problems


def one_flag_problems(found: dict, lang: str = "en") -> list[str]:
    """What is wrong with the answer of the card as a reader meets it. `found` is what ONE_FLAG_JS reads: {card, answer, results_in_card, facts, questions: [{id, title, columns: [{arch, head, figures:
    [{metric, status, value, in_block, in_fold}]}], note_cost, folds: [{open, summary}]}], figures_outside, text, overflow}. One result block holds everything; the questions come in order; the two
    records stand in the order of the run; each question holds the rows of the design (the detection group whole, inside the one fold of the second question; no other question has a fold), every
    figure with a status and inside the block; a figure that is reported shows a number; only the third question carries its note as a notice (`note_cost`); no word ranks or compares; nothing
    scrolls sideways."""
    if not found.get("card"):
        return ["Home has no card #one-flag"]
    if not found.get("answer"):
        return ["the card shows no answer"]
    problems: list[str] = []
    if found["results_in_card"] != 1:
        problems.append(f"the card holds {found['results_in_card']} result blocks, not one")
    facts = found.get("facts") or {}
    expected_facts = {"scenario": ONE_FLAG_SCENARIO, "seeds": ", ".join(str(s) for s in one_flag_seeds()), "architectures": ", ".join(ONE_FLAG_ARCHS)}
    for key, want in expected_facts.items():
        if facts.get(key) != want:
            problems.append(f"the result block says {key} '{facts.get(key)}', the run was '{want}'")
    questions = found.get("questions", [])
    if [q["id"] for q in questions] != list(ONE_FLAG_QUESTIONS):
        problems.append(f"the questions are {[q['id'] for q in questions]}, expected {list(ONE_FLAG_QUESTIONS)} in this order")
    for q in questions:
        wanted = ONE_FLAG_QUESTIONS.get(q["id"], [])
        if [c["arch"] for c in q["columns"]] != ONE_FLAG_ARCHS:
            problems.append(f"{q['id']}: the records stand in the order {[c['arch'] for c in q['columns']]}, the run's order is {ONE_FLAG_ARCHS}")
        folds = 1 if q["id"] == "detection" else 0
        if len(q.get("folds", [])) != folds:
            problems.append(f"{q['id']}: {len(q.get('folds', []))} folds, expected {folds}")
        for c in q["columns"]:
            metrics = [f["metric"] for f in c["figures"]]
            if metrics != wanted:
                problems.append(f"{q['id']} / {c['arch']}: figures {metrics}, expected {wanted}")
            for f in c["figures"]:
                if f["status"] not in FIGURE_STATUSES:
                    problems.append(f"{q['id']} / {c['arch']} / {f['metric']}: status '{f['status']}' is not one of the report's")
                if not f["in_block"]:
                    problems.append(f"{q['id']} / {c['arch']} / {f['metric']}: the figure is outside the result block")
                if q["id"] == "detection" and not f.get("in_fold"):
                    problems.append(f"{q['id']} / {c['arch']} / {f['metric']}: the figure is outside the fold")
                if f["status"] == "reported" and not re.search(r"\d", f["value"]):
                    problems.append(f"{q['id']} / {c['arch']} / {f['metric']}: reported, but the figure shows no number: '{f['value']}'")
            head = c.get("head", "")
            if c["arch"] not in head or (c["arch"] != ONE_FLAG_ARCHS[0]) != (ONE_FLAG_FLAG in head):
                problems.append(f"{q['id']} / {c['arch']}: the head of the record reads '{head}' (it names its id, and the flag for the one with a flag off)")
    if [q["id"] for q in questions if q.get("note_cost")] != ["cost"]:
        problems.append(f"the notice of the third question is in {[q['id'] for q in questions if q.get('note_cost')]}, it belongs to the question 'cost' alone")
    if found.get("figures_outside"):
        problems.append(f"{found['figures_outside']} figures of the card are outside its result block")
    words = ordering_found(found.get("text", ""), lang)
    if words:
        problems.append(f"{lang}: words that rank or compare the records: {words}")
    if found.get("overflow", 0) > 0:
        problems.append(f"horizontal overflow {found['overflow']} px with the answer open")
    return problems


def fold_closed_problems(found: dict) -> list[str]:
    """When the answer arrives the second question holds one fold, and it is closed (docs/design/lab_ui.md section 28)."""
    folds = [f for q in found.get("questions", []) if q["id"] == "detection" for f in q.get("folds", [])]
    if len(folds) != 1:
        return [f"the second question has {len(folds)} folds when the answer arrives, expected 1"]
    return ["the fold of the second question is open when the answer arrives"] if folds[0]["open"] else []


def statuses(found: dict) -> list[tuple[str, str, str, str]]:
    """(question, record, metric, status) of every figure, in the order shown: what two languages, or two builds, must have in common."""
    return [(q["id"], c["arch"], f["metric"], f["status"]) for q in found.get("questions", []) for c in q["columns"] for f in c["figures"]]


def signature(found: dict) -> list[tuple[str, str, str, str, str]]:
    """The statuses with the text of each figure: what a build must give the same as another, since both run the same engine on the same seeds."""
    return [(q["id"], c["arch"], f["metric"], f["status"], f["value"]) for q in found.get("questions", []) for c in q["columns"] for f in c["figures"]]


def rerun_problems(requests, where: str) -> list[str]:
    """Given the requests the page posted while the card's answer was already held, then none of them is a run of any kind (docs/design/lab_ui.md section 30, item 3)."""
    return [f"{where}: the page posted a run ({r.get('architectures')}, seeds {r.get('seeds')})" for r in requests if r.get("type") == "run"]


CARD_RESULTS_HASH = "#/results?from=card"


def card_results_problems(found: dict, card_facts: dict, lang: str = "en") -> list[str]:
    """Results on the card's address is the card's run (section 30, items 2 and 3). `found` is what RESULTS_JS reads: {hash, reports, facts, note, gone, restore, empty, running, overflow};
    `card_facts` are the facts of the card's result block in the same language: scenario, seeds, engine, architectures and check."""
    problems = []
    if found.get("hash") != CARD_RESULTS_HASH:
        problems.append(f"the link led to the address '{found.get('hash')}', not {CARD_RESULTS_HASH}")
    if found.get("reports") != 1:
        problems.append(f"Results shows {found.get('reports')} reports of the card's run, not one")
    else:
        for key, want in card_facts.items():
            if (found.get("facts") or {}).get(key) != want:
                problems.append(f"Results says {key} '{(found.get('facts') or {}).get(key)}', the card said '{want}'")
    if not found.get("note"):
        problems.append("no line on Results says it is the card's run")
    elif lang == "ko" and not re.search(r"[가-힣]", found["note"]):
        problems.append(f"the line that says it is the card's run is not in Korean: '{found['note']}'")
    if found.get("running"):
        problems.append("Results shows a run in progress on the card's address after the card has its answer")
    if found.get("overflow", 0) > 0:
        problems.append(f"horizontal overflow {found['overflow']} px on the card's results")
    return problems


def card_gone_problems(found: dict, setup_link: str, lang: str = "en") -> list[str]:
    """After a reload the card's address says in words that the result is no longer held, with the link that restores the settings in Setup, and shows no result (section 30, item 5)."""
    problems = []
    if found.get("reports"):
        problems.append("after a reload the card's address shows a report")
    if found.get("running"):
        problems.append("after a reload the card's address shows a run in progress")
    if not found.get("gone"):
        problems.append("after a reload nothing says the card's result is no longer held")
    elif lang == "ko" and not re.search(r"[가-힣]", found["gone"]):
        problems.append(f"the words of a reload are not in Korean: '{found['gone']}'")
    if found.get("restore") != setup_link:
        problems.append(f"the link that restores the settings is '{found.get('restore')}', not the card's '{setup_link}'")
    if found.get("empty"):
        problems.append("after a reload the card's address shows the words of a page that never ran")
    return problems


def setup_problems(form: dict) -> list[str]:
    """The link of the card opens Setup with the settings of the run filled and starts nothing: `form` is {scenario, archs: {id: checked}, ablation, seeds, running}."""
    problems = []
    if form.get("scenario") != ONE_FLAG_SCENARIO:
        problems.append(f"Setup opened with scenario {form.get('scenario')}")
    checked = sorted(a for a, on in form.get("archs", {}).items() if on)
    if checked != ["c_context"]:
        problems.append(f"Setup opened with the presets {checked} ticked, expected c_context alone")
    if form.get("ablation") != ONE_FLAG_ARCHS[1]:
        problems.append(f"Setup opened with the ablation '{form.get('ablation')}'")
    if form.get("seeds") != ", ".join(str(s) for s in one_flag_seeds()):
        problems.append(f"Setup opened with the seeds '{form.get('seeds')}'")
    if form.get("running"):
        problems.append("Setup started a run on arrival")
    return problems
