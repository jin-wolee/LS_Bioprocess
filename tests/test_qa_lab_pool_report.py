"""Pure helpers of scripts/qa/qa_lab_pool_report_helpers.py (the headless QA of the SC10 and SC15 tables of Results and of the public refusal, docs/design/lab_ui.md section 27, item 8).

Expected values are typed by hand from the design (spec 12.5: SC10 and SC15), never taken from the code under test. The browser checks run through `uv run python scripts/qa/qa_lab.py`.
"""
from __future__ import annotations

import copy
import sys

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts" / "qa"))
import qa_lab_pool_report_helpers as h  # noqa: E402


def share(median, seeds=1, den=True):
    """What the page shows of one figure: the status, the marked median and the marked values of the meta line (seeds with a value, seeds, denominator wording and count)."""
    return {"status": "reported", "median": str(median), "labels": [str(seeds), str(seeds)] + ([h.POOL_DENOMINATOR, "3"] if den else [])}


def good_sc10():
    out = []
    for arch, exact in (("a_manual", 0), ("b_lims_lite", 0), ("c_context", 1), ("c_context_minus_derivation_links", 0)):
        out.append({"id": arch, "figures": {
            "exact": share(exact), "shares.no_origin": share(1 - exact), "shares.extra_origin": share(0), "shares.partial": share(0), "shares.result_missing": share(0), "after_horizon": share(0, den=False),
        }})
    return out


def test_the_typed_cells_are_c_three_of_three_exact_and_the_other_three_records_all_in_no_origin():
    assert [h.sc10_expected(a)["exact"] for a in h.POOL_ARCHS] == [0, 0, 1, 0]
    assert [h.sc10_expected(a)["shares.no_origin"] for a in h.POOL_ARCHS] == [1, 1, 0, 1]
    assert h.POOL_SAMPLES == 3 and h.POOL_DENOMINATOR == "all pool samples drawn"


def test_the_typed_table_passes_and_a_wrong_cell_or_a_share_without_its_denominator_is_named():
    assert h.sc10_problems(good_sc10()) == []
    wrong = good_sc10()
    wrong[2]["figures"]["exact"]["median"] = "0"
    assert any("c_context exact" in p for p in h.sc10_problems(wrong))
    bare = good_sc10()
    bare[0]["figures"]["exact"]["labels"] = ["1", "1"]  # the exact share printed without its denominator
    problems = h.sc10_problems(bare)
    assert any("a_manual exact" in p and "denominator" in p for p in problems)


def test_a_count_with_a_denominator_or_a_missing_record_or_an_extra_figure_is_named():
    counted = good_sc10()
    counted[1]["figures"]["after_horizon"]["labels"] = ["1", "1", h.POOL_DENOMINATOR, "3"]
    assert any("b_lims_lite after_horizon" in p for p in h.sc10_problems(counted))
    assert h.sc10_problems(good_sc10()[:3])[0].startswith("records")
    extra = good_sc10()
    extra[0]["figures"]["score"] = share(1)
    assert "figures" in h.sc10_problems(extra)[0]


def good_sc15():
    cases = []
    for case_id, (policy, seconds) in zip(h.SC15_CASE_IDS, h.SC15_CASES):
        labels = {"hold_time.sec_purity.started": ["1", "1", "first-attempt visits of sec_purity", "3"], "changeovers": ["1", "1", "staffed days of the horizon", "19"]}
        figures = [{"metric": m, "status": "reported", "median": "0.5" if "without" not in m else "0.25", "labels": labels.get(m, ["1", "1"])} for m in h.SC15_METRICS]
        cases.append({"id": case_id, "policy": policy, "setup": {"refs": ["A030"], "value": f"{seconds} s"}, "figures": figures})
    return cases


def test_the_six_cases_are_the_two_policies_by_the_three_changeover_times_in_seconds():
    assert h.SC15_CASE_IDS == ["fifo_setup_30min", "fifo_setup_60min", "fifo_setup_120min", "method_grouping_setup_30min", "method_grouping_setup_60min", "method_grouping_setup_120min"]
    assert [s for _, s in h.SC15_CASES] == [1800, 3600, 7200] * 2
    assert h.sc15_ledger_id() == "A030"


def test_the_typed_shape_passes_and_each_departure_is_named():
    assert h.sc15_problems(good_sc15(), "A030") == []
    wrong_policy = good_sc15()
    wrong_policy[3]["policy"] = "fifo"
    assert any("method_grouping_setup_30min" in p and "queue policy" in p for p in h.sc15_problems(wrong_policy, "A030"))
    no_id = good_sc15()
    no_id[0]["setup"] = {"refs": [], "value": "1800 s"}
    assert any("fifo_setup_30min" in p and "changeover input" in p for p in h.sc15_problems(no_id, "A030"))
    wrong_count = good_sc15()
    wrong_count[1]["figures"][3]["labels"][3] = "4"
    assert any("hold_time.sec_purity.started" in p for p in h.sc15_problems(wrong_count, "A030"))
    missing = good_sc15()
    del missing[2]["figures"][-1]
    assert any("fifo_setup_120min" in p and "figures" in p for p in h.sc15_problems(missing, "A030"))


def test_a_utilisation_with_the_setup_below_the_one_without_it_is_named_because_the_setup_only_adds_busy_time():
    bad = good_sc15()
    for f in bad[0]["figures"]:
        if f["metric"] == "utilisation.per_24h.with_setup":
            f["median"] = "0.1"
        if f["metric"] == "utilisation.per_24h.without_setup":
            f["median"] = "0.2"
    assert any("per_24h" in p for p in h.sc15_problems(bad, "A030"))


def test_the_public_rule_is_read_from_the_generated_constant_and_the_names_and_texts_from_the_files(tmp_path):
    assert h.pool_public_rule() is False
    (tmp_path / "src" / "generated").mkdir(parents=True)
    (tmp_path / "src" / "generated" / "pool_public.ts").write_text("export const POOL_PUBLIC = true;\n", encoding="utf-8")
    assert h.pool_public_rule(tmp_path) is True
    names = h.worker_names()
    assert names[:2] == ["sc10_pool_genealogy", "hplc_titer_sec"] and names[2:] == h.SC15_CASE_IDS
    texts = h.dictionary_texts()
    assert sorted(texts) == ["en:hplc.heading", "en:pool.heading", "ko:hplc.heading", "ko:pool.heading"]
    assert all(texts.values())


def test_present_names_the_needles_found_in_a_text_in_the_order_given():
    assert h.present("a sc10_pool_genealogy b fifo_setup_30min", ["fifo_setup_30min", "x", "sc10_pool_genealogy"]) == ["fifo_setup_30min", "sc10_pool_genealogy"]
    assert h.present("nothing", ["a"]) == []
    snapshot = copy.deepcopy(h.POOL_ARCHS)
    assert snapshot == h.POOL_ARCHS
