"""Pure helpers of scripts/qa/qa_lab_results_helpers.py (the check `results`: the comparison by metric, docs/design/lab_ui.md section 29).

Expected values are typed by hand from the design, never taken from the code under test. The browser check itself runs through `uv run python scripts/qa/qa_lab.py`.
"""
from __future__ import annotations

import copy
import sys

import pytest

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
import qa_lab_results_helpers as rh  # noqa: E402

IDS = ["a_manual", "c_context"]
KEY = ["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", "hold_limit.availability_limit_lifted"]


def _cell(arch, status="reported", value="median 0.5, range 0.25–0.75", **box):
    return {"id": arch, "status": status, "value": value, "visible": True, "top": 10, "left": 0 if arch == IDS[0] else 170, "right": 160 if arch == IDS[0] else 330, **box}


def _table():
    rows = [{"metric": m, "cells": [_cell(a) for a in IDS]} for m in KEY]
    rows[3]["cells"][0] = _cell("a_manual", "not_evaluable", "not evaluable")
    return {"columns": list(IDS), "rows": rows}


def _paired():
    rows = [{"metric": m, "status": "reported", "value": "median +12.3 percentage points, range -7 to +40", "pairs": "pairs of seeds: 2 of 2", "excluded": []} for m in KEY]
    rows[3] = {"metric": KEY[3], "status": "no_valid_pair", "value": "no valid pair", "pairs": "pairs of seeds: 0 of 2", "excluded": ["not_evaluable"]}
    return [{"comparison": "c_context", "baseline": "a_manual", "rows": rows}]


def test_the_rows_at_the_top_are_those_of_the_design():
    assert rh.KEY_ROWS == KEY


def test_a_table_as_the_design_says_has_no_problem():
    assert rh.table_problems(_table(), IDS) == []


def test_columns_in_another_order_than_the_run_are_named():
    table = _table()
    table["columns"].reverse()
    assert rh.table_problems(table, IDS) == ["the columns are ['c_context', 'a_manual'], the run is ['a_manual', 'c_context']"]


def test_a_missing_or_moved_row_is_named():
    table = _table()
    table["rows"].pop(1)
    assert len(rh.table_problems(table, IDS)) == 1
    assert "alignment_error.context_mismatch" not in rh.table_problems(table, IDS)[0].split("the design")[0]


def test_a_cell_out_of_its_column_is_named():
    table = _table()
    table["rows"][0]["cells"].reverse()
    assert rh.table_problems(table, IDS) == ["alignment_error.joined: the cells are of ['c_context', 'a_manual']"]


@pytest.mark.parametrize(("status", "value"), [("not_evaluable", "0"), ("missing", "median 0, range 0–0"), ("none_occurred", "")])
def test_a_cell_with_no_number_holds_words_and_no_digit(status, value):
    table = _table()
    table["rows"][2]["cells"][1] = _cell("c_context", status, value)
    problems = rh.table_problems(table, IDS)
    assert len(problems) == 1 and "availability.available c_context" in problems[0] and status in problems[0]


def test_a_reported_cell_without_a_figure_is_named():
    table = _table()
    table["rows"][2]["cells"][1] = _cell("c_context", "reported", "reported")
    assert len(rh.table_problems(table, IDS)) == 1


def test_two_values_side_by_side_inside_the_screen_are_read_at_once():
    assert rh.side_by_side_problems(_table()["rows"], IDS, 390) == []


@pytest.mark.parametrize("box", [{"top": 90}, {"right": 400}, {"left": 100}, {"visible": False}])
def test_a_value_below_beyond_the_screen_over_the_other_or_hidden_is_a_problem(box):
    rows = _table()["rows"]
    rows[1]["cells"][1].update(box)
    problems = rh.side_by_side_problems(rows, IDS, 390)
    assert len(problems) == 1 and "alignment_error.context_mismatch" in problems[0]


def test_a_third_value_on_a_narrow_screen_is_a_problem():
    rows = _table()["rows"]
    rows[0]["cells"].append(_cell("b_lims_lite", left=340, right=380))
    assert len(rh.side_by_side_problems(rows, IDS, 390)) == 1


# the flags whose field a metric needs, by hand from the table of section 29, item 4: A keeps none of them, C all
ZEROS = [
    {"id": "a_manual", "metric": "exact_reconstruction", "zero": True, "note": "two_clocks instrument_state_snapshot"},
    {"id": "a_manual", "metric": "attributable", "zero": True, "note": "audit_trail"},
    {"id": "c_context", "metric": "exact_reconstruction", "zero": False, "note": None},
    {"id": "a_manual", "metric": "misattribution.no_result", "zero": True, "note": None},
]


def test_the_notes_of_a_zero_by_construction_stand_where_the_design_says():
    assert rh.zero_note_problems(ZEROS) == []


def test_a_zero_by_construction_without_its_note_and_a_note_beside_another_figure_are_problems():
    without, extra = copy.deepcopy(ZEROS), copy.deepcopy(ZEROS)
    without[0]["note"] = None
    extra[2]["note"] = "two_clocks"
    observed = copy.deepcopy(ZEROS)
    observed[3]["note"] = "two_clocks"
    assert len(rh.zero_note_problems(without)) == 1
    assert len(rh.zero_note_problems(extra)) == 1
    assert len(rh.zero_note_problems(observed)) == 1


def test_no_exact_reconstruction_of_a_to_read_is_a_problem_not_a_pass():
    assert rh.zero_note_problems([]) == ["no exact reconstruction of a_manual to read the note of"]


def test_paired_differences_as_the_design_says_have_no_problem():
    assert rh.paired_problems(_paired(), [("c_context", "a_manual")]) == []


def test_a_pair_with_the_roles_exchanged_is_a_problem():
    assert len(rh.paired_problems(_paired(), [("a_manual", "c_context")])) == 1


def test_a_paired_row_the_design_leaves_out_is_a_problem():
    entries = _paired()
    entries[0]["rows"].append({**entries[0]["rows"][0], "metric": "detection.by_type.label_error.recall"})
    assert len(rh.paired_problems(entries, [("c_context", "a_manual")])) == 1


def test_no_valid_pair_carries_no_number_and_says_why():
    number, silent = _paired(), _paired()
    number[0]["rows"][3]["value"] = "median 0 percentage points"
    silent[0]["rows"][3]["excluded"] = []
    assert len(rh.paired_problems(number, [("c_context", "a_manual")])) == 1
    assert len(rh.paired_problems(silent, [("c_context", "a_manual")])) == 1


def test_a_reported_difference_names_its_unit():
    entries = _paired()
    entries[0]["rows"][0]["value"] = "median +12.3, range -7 to +40"
    assert len(rh.paired_problems(entries, [("c_context", "a_manual")])) == 1
