"""Pure helpers of scripts/qa/qa_lab_pool_helpers.py (the headless QA of the pool lineage view and the downstream lists of the Break-out screen, docs/design/lab_ui.md section 27).

Expected values are typed by hand from the design (spec 12.4 FX12p, 12.5 SC10), never taken from the code under test. The browser checks run through `uv run python scripts/qa/qa_lab.py`.
"""
from __future__ import annotations

import copy
import sys

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
import qa_lab_pool_helpers as pool  # noqa: E402


INPUTS = ["A230", "A231", "A232", "A233", "A234"]  # typed by hand: the pool truth map, the size of the plan and the delay of the draw


def test_the_inputs_the_check_expects_are_read_from_the_files_and_are_the_five_of_the_pool_block():
    assert pool.pool_inputs() == INPUTS


def test_the_chip_is_expected_on_a231_alone_which_rests_on_an_abstract_only():
    assert pool.pool_provisional(INPUTS) == ["A231"]


def good_lineage():
    """What the page shows of P1-S1 per record, in the shape of qa_lab_pool.LINEAGE_JS, equal to the typed table."""
    tables_off = {"batch": 2, "sample": 1, "analysis_request": 1, "run": 2, "result": 2}
    tables_on = {**tables_off, "harvest": 2, "chromatography_cycle": 3, "pool": 1}
    off = {"relations": {}, "stubs": ["drawn_as"]}
    on = {"relations": {"harvested_from": 2, "split_into": 3, "pooled_into": 3, "drawn_as": 1}, "stubs": []}
    answer = lambda q, v, a=None: {"question": q, "verdict": v, "answer": a}  # noqa: E731
    return {
        "sample": "P1-S1", "origin": ["B-U01", "B-U02"], "unit_shown": False, "context_shown": False,
        "columns": {
            "a_manual": {"tables": tables_off, **off, "answers": [answer("origin", "unanswerable"), answer("sampled_at", "unanswerable")], "notes": {"B-U01": "P1: H-B-U01, H-B-U02", "B-U02": "P1: H-B-U01, H-B-U02; P2: H-B-U02, H-B-U03"}},
            "b_lims_lite": {"tables": tables_off, **off, "answers": [answer("origin", "unanswerable"), answer("sampled_at", "unanswerable")], "notes": {"B-U01": "P1: H-B-U01, H-B-U02", "B-U02": "P1: H-B-U01, H-B-U02; P2: H-B-U02, H-B-U03"}},
            "c_context": {"tables": tables_on, **on, "answers": [answer("origin", "correct", ["B-U01", "B-U02"]), answer("sampled_at", "correct", 1327500)], "notes": {}},
            "c_context_minus_derivation_links": {"tables": tables_off, **off, "answers": [answer("origin", "unanswerable"), answer("sampled_at", "correct", 1327500)], "notes": {"B-U01": "P1: H-B-U01, H-B-U02", "B-U02": "P1: H-B-U01, H-B-U02; P2: H-B-U02, H-B-U03"}},
        },
        "inputs": list(INPUTS), "provisional": ["A231"], "message_inputs": list(INPUTS),
    }


def test_the_typed_table_covers_the_four_records_of_the_view():
    assert list(pool.LINEAGE_EXPECTED) == ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"]


def test_a_page_equal_to_the_table_has_no_problem():
    assert pool.lineage_problems(good_lineage()) == []


def test_a_derivation_node_in_a_record_without_the_flag_is_a_problem():
    found = good_lineage()
    found["columns"]["a_manual"]["tables"]["harvest"] = 1
    assert any("a_manual" in p and "harvest" in p for p in pool.lineage_problems(found))


def test_an_edge_in_a_record_without_the_flag_and_a_missing_gap_are_problems():
    found = good_lineage()
    found["columns"]["b_lims_lite"]["relations"] = {"drawn_as": 1}
    found["columns"]["b_lims_lite"]["stubs"] = []
    problems = pool.lineage_problems(found)
    assert any("b_lims_lite" in p and "relations" in p for p in problems)
    assert any("b_lims_lite" in p and "gap" in p for p in problems)


def test_a_wrong_verdict_of_the_origin_question_is_a_problem():
    found = good_lineage()
    found["columns"]["c_context"]["answers"][0]["verdict"] = "wrong"
    assert any("c_context" in p and "origin" in p for p in pool.lineage_problems(found))


def test_the_unit_and_the_process_context_of_a_pool_sample_are_not_shown():
    found = good_lineage()
    found["unit_shown"] = True
    found["context_shown"] = True
    problems = pool.lineage_problems(found)
    assert any("unit" in p for p in problems) and any("context" in p for p in problems)


def test_the_inputs_of_the_pool_block_are_printed_and_a231_carries_the_chip():
    found = good_lineage()
    found["inputs"] = ["A230", "A232", "A233", "A234"]
    found["provisional"] = []
    problems = pool.lineage_problems(found)
    assert any("A231" in p for p in problems) and any("provisional" in p for p in problems)


def good_breakout():
    kinds_c = {"batch": 1, "chromatography_cycle": 1, "harvest": 1, "material_lot": 2, "pool": 1, "result": 2, "sample": 1}
    cell = lambda n, d: (n, d)  # noqa: E731
    base = lambda **kw: {"d2": None, "d3": None, "downstream_warning": False, "pool_holds": 0, "pool_contained": cell(0, 1), "d2_false_alarm": cell(0, 2), **kw}  # noqa: E731
    return {
        "a_manual": base(),
        "b_lims_lite": base(d3={}, downstream_warning=True),
        "c_context": base(d2=0, d3=kinds_c, pool_holds=1, pool_contained=cell(1, 1), reflagged=16),
        "c_context_minus_material_lot_links": base(d2=0, d3={}),
        "c_context_minus_equipment_links": base(d2=0, d3=kinds_c, pool_holds=1, pool_contained=cell(1, 1)),
        "c_context_minus_derivation_links": base(d3={"batch": 1, "material_lot": 2}, downstream_warning=True, reflagged=14),
    }


def test_the_typed_breakout_table_has_the_six_default_records_of_the_pool_case():
    assert list(pool.BREAKOUT_POOL_EXPECTED) == pool.BREAKOUT_POOL_ARCHS
    assert pool.BREAKOUT_POOL_ARCHS[-1] == "c_context_minus_derivation_links" and len(pool.BREAKOUT_POOL_ARCHS) == 6


def test_a_page_equal_to_the_breakout_table_has_no_problem():
    assert pool.breakout_problems(good_breakout()) == []


def test_a_downstream_item_reaching_a_record_without_the_flag_is_a_problem():
    found = copy.deepcopy(good_breakout())
    found["c_context_minus_derivation_links"]["d3"] = {"batch": 1, "material_lot": 2, "pool": 1}
    assert any("c_context_minus_derivation_links" in p and "direction 3" in p for p in pool.breakout_problems(found))


def test_direction_two_not_reachable_where_the_flag_is_off_and_never_an_empty_set():
    found = copy.deepcopy(good_breakout())
    found["a_manual"]["d2"] = 0
    assert any("a_manual" in p and "direction 2" in p for p in pool.breakout_problems(found))


def test_the_warning_that_the_downstream_is_not_reachable_comes_only_with_a_set_and_no_flag():
    found = copy.deepcopy(good_breakout())
    found["c_context"]["downstream_warning"] = True
    found["b_lims_lite"]["downstream_warning"] = False
    problems = pool.breakout_problems(found)
    assert any("c_context" in p and "warning" in p for p in problems) and any("b_lims_lite" in p and "warning" in p for p in problems)


def test_the_hold_on_the_pool_and_the_retro_flag_of_its_results_are_checked():
    found = copy.deepcopy(good_breakout())
    found["c_context"]["pool_holds"] = 0
    found["c_context"]["reflagged"] = 14
    problems = pool.breakout_problems(found)
    assert any("c_context" in p and "pool" in p and "hold" in p for p in problems)
    assert any("re-flagged" in p for p in problems)
