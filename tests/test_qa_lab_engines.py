"""Pure helpers of scripts/qa/qa_lab_engines_helpers.py: the periodic check of Firefox and WebKit on the core paths (docs/design/lab_ui.md section 12, "The periodic check of Firefox and WebKit").

Expected values are typed by hand from the design. Where a test needs the words of a problem, it takes them from the helper of the check that writes them, so a change of wording fails here and not in
silence. The browser run itself is `uv run --frozen python scripts/qa/qa_lab_engines.py`.
"""
from __future__ import annotations

import sys

import pytest

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
import qa_lab_engines_helpers as eh  # noqa: E402
import qa_lab_oneflag_helpers as ofh  # noqa: E402
import qa_lab_results_helpers as rh  # noqa: E402


def _cell(arch, **box):
    return {"id": arch, "status": "reported", "value": "median 0.5, range 0.25–0.75", "visible": True, "top": 10, "left": 0, "right": 160, **box}


def test_the_paths_are_the_five_of_the_review():
    assert [p for p, _ in eh.PATHS] == ["home_to_results", "cancel_retry", "language_compare", "table_390", "no_webgl"]
    assert eh.REFERENCE == "chromium"
    assert eh.ENGINES == ("firefox", "webkit")


# ---- result or rendering -------------------------------------------------------------------------------------------------

def test_layout_problems_of_the_existing_checks_are_rendering():
    apart = rh.side_by_side_problems([{"metric": "m", "cells": [_cell("a", top=10), _cell("b", top=40, left=170, right=330)]}], ["a", "b"], 390)
    hidden = rh.side_by_side_problems([{"metric": "m", "cells": [_cell("a"), _cell("b", visible=False)]}], ["a", "b"], 390)
    for problem in apart + hidden:
        assert eh.kind_of(f"390 px: {problem}") == "rendering", problem
    assert len(apart + hidden) == 2
    for problem in ("horizontal overflow 12 px with the answer open", "390 px: ko: horizontal overflow 4 px with the folds open", "contrast (dark): 3.1 p 'x'",
                    "390 px: contrast (light): --fg/--bg 3.0", "the lists that pick two records are shown on a wide screen: ['a', 'b']", "horizontal overflow 3 px on the card's results"):
        assert eh.kind_of(problem) == "rendering", problem


def test_figures_statuses_runs_and_a_path_that_stops_are_results():
    rerun = ofh.rerun_problems([{"type": "run", "architectures": ["c_context"], "seeds": [1]}], "from the card")
    gone = ofh.card_gone_problems({"reports": 1, "running": False, "gone": None, "restore": None, "empty": False}, "#/setup?x")
    assert rerun and gone
    for problem in rerun + gone + ["cancel: the run did not stop between seeds: 'x'", "390 px: ko: the pick reads ['a_manual'] after A and C were picked", "console: pageerror: stack overflow",
                                   "did not complete: Timeout 30000ms exceeded.", "the cells differ between the languages"]:
        assert eh.kind_of(problem) == "result", problem


def test_the_narrow_check_is_split_into_the_table_and_the_change_of_language():
    table, language = eh.split_narrow(["390 px: a metric: the two values are not side by side inside 390 px: []", "390 px: en: the pick reads ['a'] after A and C were picked",
                                       "390 px: ko: a fold closed with the change of language", "390 px: the cells differ between the languages", "390 px: contrast (light): x"])
    assert table == ["390 px: a metric: the two values are not side by side inside 390 px: []", "390 px: contrast (light): x"]
    assert language == ["390 px: en: the pick reads ['a'] after A and C were picked", "390 px: ko: a fold closed with the change of language", "390 px: the cells differ between the languages"]


# ---- cross-engine comparison ---------------------------------------------------------------------------------------------

def test_equal_facts_have_no_difference():
    facts = {"figures": [("q", "a", "m", "reported", "0.5")], "runs_after_answer": 0}
    assert eh.fact_differences(facts, dict(facts)) == []


def test_a_number_a_status_and_a_count_that_differ_are_named_with_both_values():
    reference = {"figures": [("q", "a", "m", "reported", "0.5"), ("q", "b", "m", "none_occurred", "none occurred")], "runs_after_answer": 0}
    other = {"figures": [("q", "a", "m", "reported", "0.6"), ("q", "b", "m", "none_occurred", "none occurred")], "runs_after_answer": 1}
    found = eh.fact_differences(reference, other)
    assert len(found) == 2
    assert found[0].startswith("figures: ") and "0.5" in found[0] and "0.6" in found[0]
    assert found[1] == "runs_after_answer: chromium 0, here 1"


def test_a_shorter_list_and_a_missing_fact_are_differences():
    found = eh.fact_differences({"cells": [1, 2, 3], "pick": ["a"]}, {"cells": [1, 2]})
    assert found == ["cells: 3 items in chromium, 2 here, first difference at 2: chromium 3, here nothing", "pick: chromium ['a'], here nothing"]


def _layout(overflow=0, clipped=(), focus=None):
    return {"overflow": overflow, "clipped": list(clipped), "focus": focus or {"#run": "ring", "#lang-toggle": "ring"}}


def test_the_same_layout_has_no_rendering_difference():
    assert eh.layout_differences({"card": _layout(clipped=["span.sr"])}, {"card": _layout(clipped=["span.sr"])}) == []


def test_overflow_clipping_and_a_focus_ring_that_differ_are_named_by_screen():
    reference = {"card": _layout(), "narrow": _layout(clipped=["div.a"])}
    other = {"card": _layout(overflow=14, clipped=["select#cmp"], focus={"#run": "no ring", "#lang-toggle": "ring"}), "narrow": _layout()}
    assert eh.layout_differences(reference, other) == [
        "card: horizontal overflow 14 px here, 0 px in chromium",
        "card: clipped here and not in chromium: select#cmp",
        "card: focus ring of #run: no ring here, ring in chromium",
        "narrow: clipped in chromium and not here: div.a",
    ]


def test_a_screen_measured_on_one_side_only_is_named():
    assert eh.layout_differences({"card": _layout()}, {}) == ["card: not measured here"]


# ---- verdicts ------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("kwargs, status", [
    ({}, "pass"),
    ({"result": ["x"]}, "result difference"),
    ({"rendering": ["y"]}, "rendering difference"),
    ({"result": ["x"], "rendering": ["y"]}, "result difference, rendering difference"),
    ({"started": False}, "not verified"),
    ({"reference_crashed": True, "result": ["did not complete: x"]}, "not verified"),
    ({"result": ["did not complete: x"]}, "result difference"),
    ({"reference_crashed": True}, "not verified"),  # nothing to compare with: no pass without the reference
])
def test_verdict_of_an_engine(kwargs, status):
    args = {"started": True, "reference_crashed": False, "result": [], "rendering": [], **kwargs}
    assert eh.verdict(**args) == status


def test_a_failure_that_chromium_shares_is_a_failure_and_no_difference():
    args = {"started": True, "reference_crashed": False, "result": [], "rendering": [], "shared": ["the card shows no answer"]}
    assert eh.verdict(**args) == "fail (as chromium)"
    assert eh.verdict(**{**args, "rendering": ["card: clipped"]}) == "rendering difference"
    assert eh.exit_code(["pass", "fail (as chromium)"]) == 1


def test_an_engine_that_did_not_start_is_never_passed():
    assert eh.verdict(started=False, reference_crashed=False, result=[], rendering=[]) == "not verified"


def test_the_reference_fails_or_passes_and_has_no_difference_of_its_own():
    assert eh.reference_verdict(started=True, problems=[]) == "pass"
    assert eh.reference_verdict(started=True, problems=["x"]) == "fail"
    assert eh.reference_verdict(started=False, problems=[]) == "not verified"


@pytest.mark.parametrize("statuses, code", [
    (["pass", "pass"], 0),
    (["pass", "result difference"], 1),
    (["not verified", "rendering difference"], 1),
    (["fail", "not verified"], 1),
    (["pass", "not verified"], 2),
    ([], 2),
])
def test_exit_code(statuses, code):
    assert eh.exit_code(statuses) == code


# ---- the report ----------------------------------------------------------------------------------------------------------

def _rows():
    rows = [{"engine": e, "path": p, "status": "pass", "result": [], "rendering": [], "seconds": 1.25} for e in ("chromium", "firefox") for p, _ in eh.PATHS]
    rows += [{"engine": "webkit", "path": p, "status": "not verified", "result": [], "rendering": [], "seconds": None} for p, _ in eh.PATHS]
    return rows


def test_the_table_has_a_cell_for_each_engine_and_path_and_the_reason_of_what_did_not_run():
    text = eh.report_text(_rows(), {"webkit": "Executable doesn't exist"}, "conditions: x", ["webgl note"])
    for path, _ in eh.PATHS:
        assert f"| {path} | pass | pass | not verified |" in text
    assert "| path | chromium (reference) | firefox | webkit |" in text
    assert "webkit did not start: Executable doesn't exist" in text
    assert "conditions: x" in text and "webgl note" in text
    assert "reported, not judged" in text


def test_the_differences_of_a_cell_are_listed_under_their_kind():
    rows = _rows()
    rows[5] = {**rows[5], "status": "result difference, rendering difference", "result": ["figures: chromium 1, here 2"], "rendering": ["card: clipped"]}
    text = eh.report_text(rows, {}, "conditions: x", [])
    assert "firefox / home_to_results" in text
    assert "result: figures: chromium 1, here 2" in text
    assert "rendering: card: clipped" in text


def test_the_conditions_line_names_the_load_the_machine_and_each_browser():
    line = eh.conditions_line([1, 2, 3], [4, 5, 6], 8, "Darwin 27.3 arm64", {"chromium": "156.0", "firefox": "157.0"}, {"chromium": "SwiftShader"})
    assert line == ("conditions: load 1/2/3 to 4/5/6 (1, 5 and 15 min) on 8 CPUs, Darwin 27.3 arm64; chromium 156.0 (renderer SwiftShader); firefox 157.0 (renderer missing)")
