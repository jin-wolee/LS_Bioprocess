"""The pure helpers of the check `plant_follow_values` (scripts/qa/qa_plant_follow_values_helpers.py, docs/design/plant_ui.md section 15), with values typed by hand; no browser."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "qa"))
import qa_plant_follow_values_helpers as v  # noqa: E402

VALUES = [{"analyte": "glucose", "unit": "g/L", "at_draw": 4.1234, "at_run": 6.3}, {"analyte": "vcd", "unit": "10*6/mL", "at_draw": 12.51, "at_run": 12.5}, {"analyte": "ph", "unit": "[pH]", "at_draw": 7, "at_run": 7}]
SHOWN = {"glucose": ["4.12 g/L", "6.3 g/L", "+2.18"], "vcd": ["12.5 ×10⁶/mL", "12.5 ×10⁶/mL", "−0.01"], "ph": ["7", "7", "0"]}


@pytest.mark.parametrize(("value", "text"), [(4.1234, "4.12"), (6.3, "6.3"), (7, "7"), (0, "0"), (0.82949, "0.829"), (26.6004, "26.6"), (1234.5, "1235"), (0.0099999, "0.01")])
def test_a_figure_has_three_significant_digits(value, text):
    assert v.figure(value) == text


def test_the_rows_of_the_message_are_accepted():
    assert v.reactor_problems(SHOWN, VALUES, True, "x") == []


def test_before_the_run_only_the_value_at_the_draw_is_there():
    before = {a: [cells[0], "not yet", ""] for a, cells in SHOWN.items()}
    assert v.reactor_problems(before, VALUES, False, "x") == []
    assert v.reactor_problems(SHOWN, VALUES, False, "x") != []


@pytest.mark.parametrize("broken", [
    {**SHOWN, "glucose": ["6.3 g/L", "4.12 g/L", "−2.18"]},  # the two instants changed places
    {**SHOWN, "glucose": ["4.12 g/L", "6.3 g/L", "2.18"]},  # the sign is gone
    {a: c for a, c in SHOWN.items() if a != "vcd"},  # a row is missing
    {**SHOWN, "titer": ["1 g/L", "1 g/L", "0"]},  # a row the message does not have
])
def test_a_wrong_row_is_a_problem(broken):
    assert v.reactor_problems(broken, VALUES, True, "x") != []


def test_the_limit_and_its_entry_are_those_of_the_evaluation_settings():
    assert v.hold_limit() == (30, "A046")


def test_the_hold_is_said_to_be_over_by_the_difference_to_the_limit():
    limit = (30, "A046")
    text = "34.5 min, over the 30 minA046proxyprovisional limit by 4.5 min"
    assert v.over_problems(text, 2070, limit, "x") == []
    assert v.over_problems("34.5 min", 2070, limit, "x") != []
    assert v.over_problems(text.replace("4.5 min", "5.4 min"), 2070, limit, "x") != []
    assert v.over_problems(text.replace("A046", ""), 2070, limit, "x") != []
    assert v.over_problems("28.9 min", 1736, limit, "x") == []
    assert v.over_problems(text, 1736, limit, "x") != []


def test_a_name_may_break_after_an_underscore_and_nowhere_else():
    assert v.broken_words([{"text": "b_lims_lite", "lines": ["b_lims_lite"]}, {"text": "b_lims_lite", "lines": ["b_lims_", "lite"]}]) == []
    assert v.broken_words([{"text": "b_lims_lite", "lines": ["b_lims_li", "te"]}]) == ["b_lims_li|te"]


def test_a_pixel_of_a_pen_is_told_from_the_ink_and_the_ground():
    assert v.coloured([[255, 255, 255], [16, 28, 27], [59, 77, 75], [241, 244, 243]]) == 0
    assert v.coloured([[10, 90, 168], [176, 58, 16], [255, 255, 255]]) == 2


def test_a_box_is_inside_another():
    outer = {"x": 352, "y": 45, "width": 704, "height": 796}
    assert v.outside({"x": 395, "y": 333, "width": 172, "height": 59}, outer) is False
    assert v.outside({"x": 306, "y": 361, "width": 351, "height": 32}, outer) is True
