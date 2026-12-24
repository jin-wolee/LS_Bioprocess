"""The pure helpers of the check `plant_follow` (scripts/qa/qa_plant_follow_helpers.py, docs/design/plant_ui.md section 14), with a plan typed by hand; no browser."""
import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "qa"))
import qa_plant_follow_helpers as h  # noqa: E402

HALLS = ["a_manual", "b_lims_lite", "c_context"]


def card(sample, basis, written):
    context = {"name": "context", "stored": basis is not None, **({"basis": basis} if basis else {})}
    return {"sample": sample, "shown_s": 900887, "available_s": None, "slots": [{"name": "unit", "stored": True}, context], "version_s": written}


def visit(start, end, attempt=1, qc="qc_passed"):
    return {"analyzer": 0, "queued_s": start, "started_s": start, "run_started_s": start, "ended_s": end, "attempt": attempt, "qc": qc}


def plan():
    sample = {"id": "U03-D10-2", "unit": 0, "kind": "routine", "skipped": False, "drawn_s": 899841, "arrived_s": 900887, "visits": [visit(900887, 901157)]}
    quiet = {**sample, "id": "U04-D10-2", "unit": 1}
    return {
        "units": [{"id": "U03"}, {"id": "U04"}], "analyzers": [{"id": "AN-1"}], "layout": {"architectures": HALLS}, "samples": [sample, quiet],
        "marks": [{"t": 900000, "unit": 0, "kind": "feed"}, {"t": 900100, "unit": 0, "kind": "alarm"}, {"t": 901158, "unit": 0, "kind": "feed"}],
        "records": [{"architecture": "a_manual", "cards": [card(0, "measured_at", [901157]), card(1, "measured_at", [901157])]}, {"architecture": "b_lims_lite", "cards": []},
                    {"architecture": "c_context", "cards": [card(0, "sampled_at", [901157]), card(1, None, [901157])]}],
    }


def test_the_instants_and_the_event_in_between_are_read_off_the_plan():
    i = h.instants(plan(), "U03-D10-2")
    assert (i["unit"], i["drawn"], i["run"], i["measured"], i["analyzer"], i["between"]) == ("U03", 899841, 900887, 901157, "AN-1", [(900000, "feed")])


def test_an_event_at_the_draw_does_not_count_and_one_at_the_measurement_does():
    for t, counts in ((899841, False), (899842, True), (901157, True), (901158, False)):
        p = {**plan(), "marks": [{"t": t, "unit": 0, "kind": "feed"}]}
        assert bool(h.instants(p, "U03-D10-2")["between"]) is counts, t


@pytest.mark.parametrize("sample,t,want", [
    ("U03-D10-2", 901320, ["after", "no_row", "before"]), ("U03-D10-2", 901000, ["no_result", "no_row", "no_result"]), ("U03-D10-2", 900000, ["no_row"] * 3), ("U04-D10-2", 901320, ["same", "no_row", "no_offer"]),
])
def test_each_record_does_what_its_card_says(sample, t, want):
    assert [h.says(plan(), sample, hall, t) for hall in HALLS] == want


def test_a_hall_that_has_not_arrived_is_pending():
    p = plan()
    p["records"] = p["records"][:1]
    assert h.says(p, "U03-D10-2", "c_context", 901320) == "pending"


def test_the_rail_after_the_measurement():
    want = h.expected_rail(plan(), "U03-D10-2", 901320)
    assert (want["sampled_at"], want["measured_at"], want["hold"], want["between"]) == ("day 10 09:57", "day 10 10:19", "17.4 min", ["feed, day 10 10:00"])


def test_the_rail_before_the_draw():
    want = h.expected_rail(plan(), "U03-D10-2", 899000)
    assert (want["sampled_at"], want["measured_at"], want["hold"], want["between"]) == ("Not drawn yet. It will be drawn at day 10 09:57.", "not yet", "not yet", [])


def good_rail():
    return {"sampled_at": "day 10 09:57", "measured_at": "day 10 10:19", "hold": "17.4 min", "between": "feed, day 10 10:00", "records": {
        "a_manual": {"says": "after", "text": "Joined by measured_at: the state after the feed, which the sample never saw."}, "b_lims_lite": {"says": "no_row", "text": "This record holds no row of the sample."},
        "c_context": {"says": "before", "text": "Joined by sampled_at: the state before the feed, the one the sample came from."}}}


def test_a_right_rail_has_no_problem_and_each_fault_is_named():
    want = h.expected_rail(plan(), "U03-D10-2", 901320)
    assert h.rail_problems(good_rail(), want, "x") == []
    for edit in (lambda r: r.update(measured_at="day 10 10:14"), lambda r: r.update(between="Nothing"), lambda r: r["records"].pop("a_manual"), lambda r: r["records"]["c_context"].update(says="after"),
                 lambda r: r["records"]["a_manual"].update(text="Joined by sampled_at: the state after the feed, which the sample never saw.")):
        bad = copy.deepcopy(good_rail())
        edit(bad)
        assert len(h.rail_problems(bad, want, "x")) == 1, bad


def test_a_rail_that_names_an_event_the_plan_does_not_have_is_wrong():
    want = h.expected_rail(plan(), "U04-D10-2", 901320)
    got = {**good_rail(), "records": {"a_manual": {"says": "same", "text": "measured_at nothing changed came from"}, "b_lims_lite": {"says": "no_row", "text": "no row"}, "c_context": {"says": "no_offer", "text": "no result"}}}
    assert len(h.rail_problems(got, want, "x")) == 1


def test_the_path_has_both_pens_after_the_measurement_and_none_before_the_draw():
    whole = {"pen1": 30.0, "pen2": 7.0, "waits": 0, "vessel": "U03", "analyzer": "AN-1", "events": [["feed", 900000]]}
    assert h.path_problems(whole, plan(), "U03-D10-2", 901320, "x") == []
    assert h.path_problems({"pen1": 0, "pen2": 0, "vessel": None, "analyzer": None, "events": []}, plan(), "U03-D10-2", 899000, "x") == []
    assert h.path_problems(None, plan(), "U03-D10-2", 901320, "x") != []
    for bad in ({"pen2": 0}, {"events": []}, {"vessel": "U04"}, {"analyzer": None}):
        assert len(h.path_problems({**whole, **bad}, plan(), "U03-D10-2", 901320, "x")) == 1, bad
    assert len(h.path_problems({**whole, "analyzer": None}, plan(), "U03-D10-2", 900300, "x")) == 1  # the second pen before the run


def test_the_first_sample_with_nothing_in_between():
    assert h.first_quiet(plan()) == "U04-D10-2"


def test_the_contrast_is_that_of_wcag():
    assert round(h.contrast((0, 0, 0), (255, 255, 255)), 6) == 21
    assert h.contrast((241, 244, 243), (248, 250, 249)) < 1.1  # the pale plate of batch 1 on the floor


def test_the_ground_is_floor_to_the_edge():
    floor = (241, 244, 243)
    assert h.ground_problems([(241, 244, 243), (239, 242, 241)], floor, "x") == []
    assert len(h.ground_problems([(241, 244, 243), (255, 255, 255)], floor, "x")) == 1


def test_a_vessel_needs_a_tenth_of_the_view_at_three_to_one():
    dark, pale, floor = (90, 105, 102), (248, 250, 249), (241, 244, 243)
    assert h.vessel_problems([dark] * 10 + [pale] * 90, floor, "x") == []
    assert len(h.vessel_problems([dark] * 9 + [pale] * 91, floor, "x")) == 1


def test_names_must_be_there_and_apart():
    a, b = {"name": "AN-1", "x": 10, "y": 10, "w": 30, "h": 14}, {"name": "AN-2", "x": 46, "y": 10, "w": 30, "h": 14}
    assert h.label_problems([a, b], ["AN-1", "AN-2"], "x") == []
    assert len(h.label_problems([a, {**b, "x": 39}], ["AN-1", "AN-2"], "x")) == 1
    assert len(h.label_problems([a, {**b, "x": 41}], ["AN-1", "AN-2"], "x")) == 1  # a pixel apart they read as one word
    assert h.label_problems([a, {**b, "x": 10, "y": 25}], ["AN-1", "AN-2"], "x") == []  # one under the other
    assert len(h.label_problems([a], ["AN-1", "AN-2"], "x")) == 1


def test_the_link_of_the_check():
    assert h.link(901320) == "#/plant?scenario=sc03_feed_in_gap&arch=a_manual,b_lims_lite,c_context&seed=1&schema=1&t=901320&follow=U03-D10-2"
