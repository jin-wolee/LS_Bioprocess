"""The pure helpers of the check `plant_layout` (scripts/qa/qa_plant_layout_helpers.py, docs/design/plant_ui.md section 13), with hand arithmetic; no browser."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "qa"))
import qa_plant_layout_helpers as h  # noqa: E402


def test_controls_within_ten_pixels_are_one_row():
    assert h.rows_of([24.0, 26.5, 20.0]) == 1
    assert h.rows_of([24.0, 70.0, 26.0]) == 2
    assert h.rows_of([]) == 0


def test_the_share_counts_the_covered_points():
    assert h.share([True, False, False, False]) == 0.25
    with pytest.raises(ValueError):
        h.share([])


def test_a_first_paint_that_shows_the_scene_has_no_problem():
    assert h.first_paint_problems(0, [24.0, 25.0], [True] * 27 + [False] * 73, [False] * 9) == []


def test_each_fault_of_the_first_paint_is_named():
    # the page of 2026-12-22: scrolled 350 px, two header rows, half of it interface, most of the middle covered
    problems = h.first_paint_problems(350, [20.0, 60.0], [True, False], [True, True, True, False])
    assert problems == ["the page is scrolled 350 px down at the first paint", "the header has 2 rows", "the interface takes 50% of what is under the header, over 30%", "75% of the middle of the scene is covered"]


def test_the_limit_itself_is_allowed():
    assert h.first_paint_problems(0, [1.0], [True] * 30 + [False] * 70, [False]) == []
    assert h.first_paint_problems(0, [1.0], [True] * 31 + [False] * 69, [False]) == ["the interface takes 31% of what is under the header, over 30%"]


def test_a_phone_needs_a_scene_as_tall_as_it_is_wide():
    assert h.phone_problems(0, [22.0], {"x": 0, "y": 44, "w": 390, "h": 390}, 390) == []
    assert h.phone_problems(0, [22.0], {"x": 0, "y": 44, "w": 390, "h": 280}, 390) == ["the scene is 280 px tall, under the width of the screen (390 px)"]
    assert h.phone_problems(0, [22.0], None, 390) == ["there is no scene"]


def test_the_parts_of_the_bar_are_one_row_and_apart():
    play, slider, actions = {"name": "play", "x": 16, "y": 850, "w": 130, "h": 36}, {"name": "slider", "x": 160, "y": 846, "w": 256, "h": 44}, {"name": "actions", "x": 430, "y": 852, "w": 640, "h": 32}
    assert h.bar_problems([play, slider, actions], "1280") == []
    assert h.bar_problems([play, slider, {**actions, "x": 401}], "1280") == ["1280: slider runs 15 px into actions"]
    assert h.bar_problems([play, slider, {**actions, "y": 900}], "1280") == ["1280: the bar has 2 rows"]


def test_the_keyboard_must_reach_everything_in_order():
    assert h.reach_problems(["a", "x", "b", "c"], ["a", "b", "c"]) == []
    assert h.reach_problems(["a", "c"], ["a", "b", "c"]) == ["Tab does not reach b"]
    assert h.reach_problems(["b", "a"], ["a", "b"]) == ["Tab meets the controls out of order: b, a"]


def test_the_limit_is_the_one_of_the_design():
    text = (Path(__file__).resolve().parents[1] / "docs/design/plant_ui.md").read_text(encoding="utf-8")
    assert f"at most {h.COVER_LIMIT:.0%} of what is under the header" in text


def test_home_asks_for_the_latin_archivo_once_and_the_plant_does_not_ask_again():
    regular, semibold, archivo = "ibm-plex-mono-400-latin-A1.woff2", "ibm-plex-mono-600-latin-C3.woff2", "archivo-latin-B2.woff2"
    loaded = [{"family": "Archivo", "status": "loaded"}]
    assert h.archivo_problems([archivo, regular], [semibold], loaded) == []
    assert h.archivo_problems([regular], [semibold, archivo], loaded) == [  # the rule until 2026-12-24: the file came with the plant
        "Home asked for the Archivo files [], expected the latin one, once", "entering the plant asked for ['archivo-latin-B2.woff2'] again"]
    assert len(h.archivo_problems([archivo, archivo], [], loaded)) == 1  # twice on Home
    assert len(h.archivo_problems([archivo], [archivo], loaded)) == 1  # a second time in the plant
    assert len(h.archivo_problems([archivo, "archivo-latin-ext-D4.woff2"], [], loaded)) == 1
    assert len(h.archivo_problems([archivo], [], [{"family": "Archivo", "status": "unloaded"}])) == 1
