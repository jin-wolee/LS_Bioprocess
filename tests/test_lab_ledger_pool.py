"""scripts/lab_ledger.py and the pool reports (S4 batch 7a; docs/design/lab_ui.md section 27, item 8, "Must fix before any release" of docs/progress.md).

Two gaps of batch 6b, both about the rule of the public build:
1. The public build refuses SC10, the profile `hplc_titer_sec` and the SC15 config, so the public ledger view must not name an id that only those files (and the dictionaries of the two tables) name;
   an id that public material also names stays. The script owns the constant the page reads (`POOL_PUBLIC`, `src/generated/pool_public.ts`) and the rule's evidence (the `pool` block of the full view).
2. The Break-out rule reads every block and setting that a Break-out case cites: its `breakout` block and horizon, and, for `sc12_pool`, its `downstream` block, its pool settings and the analyzer profile it names.

Expected values are typed by hand from the ledgers (docs/research/assumptions.yaml) and from the shipped files, never taken from the generator. Throwaway ledgers: the real ones are never edited.
"""
from __future__ import annotations

import json
import re
import shutil
import sys

import pytest

from helpers import REPO
from test_lab_ledger import SOURCES, make_breakout_root, make_root, public_of, view_of

sys.path.insert(0, str(REPO / "scripts"))
import lab_ledger as ll  # noqa: E402

PROFILE = "data/scenarios/profiles/analyzer/hplc_titer_sec.json"
POOL_TS = "src/generated/pool_public.ts"
REREAD = SOURCES.replace("verification: snippet", "verification: main-reread")


def param(ref):
    return {"value": 1, "unit": "u", "ref": ref}


def ship(root, rel, doc):
    """A JSON file that src/worker/data.ts imports (the files the Worker bundles are the ones the ledger view reads)."""
    (root / rel).parent.mkdir(parents=True, exist_ok=True)
    (root / rel).write_text(json.dumps(doc), encoding="utf-8")
    data_ts = root / "src/worker/data.ts"
    data_ts.write_text(data_ts.read_text(encoding="utf-8") + f'import _ from "../../{rel}";\n', encoding="utf-8")


def make_pool_root(tmp_path, pool="A002", process="A001", plan="A003", profile="A003", config="A003", dictionary="", ledger_sources=SOURCES):
    """x.json (named A001) plus the files only the pool reports bundle: SC10 (a pool setting, a process setting and a plan), the profile hplc_titer_sec, the SC15 config and, optionally, a dictionary."""
    root = make_root(tmp_path, ("A001",))
    (root / "docs/research/sources.yaml").write_text(ledger_sources, encoding="utf-8")
    ship(root, "data/scenarios/sc10_x.json", {"settings": {"pool_titer_g_per_l": param(pool), "other": param(process)}, "downstream": {"plan": [param(plan)]}, "analyzer_profiles": ["hplc_titer_sec"]})
    ship(root, PROFILE, {"profile_id": "hplc_titer_sec", "kind": "analyzer", "bundle": profile, "params": {"p": param(profile)}})
    ship(root, "data/scenarios/experiments/sc15.json", {"cases": [{"setup": param(config)}]})
    if dictionary:
        (root / "src/i18n").mkdir(exist_ok=True)
        (root / "src/i18n/en_pool.ts").write_text(dictionary, encoding="utf-8")
    return root


# ---------- gap 1: the public view and the pool rule ----------
def test_the_public_view_lacks_an_id_that_only_sc10_names_and_the_sources_behind_it(tmp_path):
    # A002 (S001 and S002) is the pool setting and A003 the process setting of SC10 alone; A001 is named by x.json too
    root = make_pool_root(tmp_path, pool="A002", process="A003", plan="A001", profile="A001", config="A001")
    public = public_of(root)
    assert list(public["assumptions"]) == ["A001"] and public["sources"] == {"S001": {"verification": "main-reread"}}
    assert list(view_of(root)["assumptions"]) == ["A001", "A002", "A003"] and "S002" in view_of(root)["sources"]  # the full view keeps them: a local build offers the pool reports


def test_the_public_view_lacks_an_id_of_the_hplc_profile_and_of_the_sc15_config(tmp_path):
    root = make_pool_root(tmp_path, pool="A001", process="A001", plan="A001", profile="A002", config="A003")
    assert list(public_of(root)["assumptions"]) == ["A001"]


def test_the_public_view_lacks_an_id_of_a_pool_dictionary(tmp_path):
    root = make_pool_root(tmp_path, pool="A001", process="A001", plan="A001", profile="A001", config="A001", dictionary='export const enPool = { "x": "see A002" } as const;\n')
    assert list(public_of(root)["assumptions"]) == ["A001"]


def test_the_public_view_keeps_an_id_that_public_material_names_too(tmp_path):
    root = make_pool_root(tmp_path, pool="A002", process="A001", plan="A002", profile="A002", config="A002")
    (root / "src/i18n").mkdir(exist_ok=True)
    (root / "src/i18n/en.ts").write_text('export const en = { "x": "see A002" } as const;\n', encoding="utf-8")
    assert list(public_of(root)["assumptions"]) == ["A001", "A002"]


def test_the_pool_rule_lists_the_ids_the_reports_show_and_the_sources_below_main_reread(tmp_path):
    # the pool setting A002, the plan, the profile and the config A003; the process setting A001 is not shown by the reports; A002 follows to S001 (main-reread) and S002 (snippet)
    view = view_of(make_pool_root(tmp_path, pool="A002", process="A001", plan="A003", profile="A003", config="A003"))
    assert view["pool"] == {"ids": ["A002", "A003"], "below_main_reread": ["S002"], "public": False}


@pytest.mark.parametrize("cell", ["pool", "plan", "profile", "config", "dictionary"])
def test_each_cell_of_the_pool_reports_counts_on_its_own_toward_the_rule(tmp_path, cell):
    # every cell is A001 (main-reread) but the one under test, A002 (S002 is a snippet): the rule is false, and the id of that cell alone is the cause
    cells = {"pool": "A001", "plan": "A001", "profile": "A001", "config": "A001"}
    if cell != "dictionary":
        cells[cell] = "A002"
    dictionary = 'export const enPool = { "x": "see A002" } as const;\n' if cell == "dictionary" else ""
    view = view_of(make_pool_root(tmp_path, process="A003", dictionary=dictionary, **cells))  # the process setting A003 is not shown by the reports and is not a cause
    assert view["pool"] == {"ids": ["A001", "A002"], "below_main_reread": ["S002"], "public": False}


def test_a_copy_of_the_ledger_where_those_sources_read_main_reread_makes_the_pool_reports_public_and_the_public_view_holds_their_ids_again(tmp_path):
    root = make_pool_root(tmp_path, pool="A002", process="A003", plan="A001", profile="A001", config="A001", ledger_sources=REREAD)
    assert view_of(root)["pool"] == {"ids": ["A001", "A002"], "below_main_reread": [], "public": True}
    # a build that offers the pool reports bundles their files, so the public view (read by a build that refuses Break-out) must name their ids: an id missing there would lose its provisional chip
    assert list(public_of(root)["assumptions"]) == ["A001", "A002", "A003"]


def test_a_build_with_no_pool_file_has_nothing_to_refuse(tmp_path):
    assert view_of(make_root(tmp_path, ("A001",)))["pool"] == {"ids": [], "below_main_reread": [], "public": True}


def test_write_also_writes_the_pool_rule_as_a_typescript_constant(tmp_path):
    root = make_pool_root(tmp_path)
    assert ll.main(["--root", str(root), "--write"]) == 0
    assert "export const POOL_PUBLIC = false;" in (root / POOL_TS).read_text(encoding="utf-8")
    (root / "docs/research/sources.yaml").write_text(REREAD, encoding="utf-8")
    assert ll.main(["--root", str(root), "--check"]) == 1  # the constant (and the views) must follow the ledger
    assert ll.main(["--root", str(root), "--write"]) == 0
    assert "export const POOL_PUBLIC = true;" in (root / POOL_TS).read_text(encoding="utf-8")
    assert ll.main(["--root", str(root), "--check"]) == 0


def test_check_fails_when_only_the_pool_constant_is_stale(tmp_path):
    root = make_pool_root(tmp_path)
    ll.main(["--root", str(root), "--write"])
    (root / POOL_TS).write_text("export const POOL_PUBLIC = true;\n", encoding="utf-8")
    assert ll.main(["--root", str(root), "--check"]) == 1


# ---------- gap 2: the Break-out rule reads every block and setting a case cites ----------
def make_case_root(tmp_path, downstream=None, pool_setting=None, profile_bundle=None, names=("hplc_titer_sec",)):
    """The Break-out root of test_lab_ledger (its `breakout` block names A001) with the cells that sc12_pool has beyond the others: a `downstream` block, the pool settings and an analyzer profile it names."""
    root = make_breakout_root(tmp_path, block_refs=("A001",))
    path = root / "data/scenarios/sc12_x.json"
    doc = json.loads(path.read_text(encoding="utf-8"))
    if downstream:
        doc["downstream"] = {"plan": [param(downstream)]}
    if pool_setting:
        doc["settings"]["pool_titer_g_per_l"] = param(pool_setting)
    doc["analyzer_profiles"] = list(names)
    path.write_text(json.dumps(doc), encoding="utf-8")
    if profile_bundle:
        ship(root, PROFILE, {"profile_id": "hplc_titer_sec", "kind": "analyzer", "bundle": profile_bundle, "params": {"p": param(profile_bundle)}})
    return root


def test_the_break_out_rule_reads_the_downstream_block_of_a_case(tmp_path):
    view = view_of(make_case_root(tmp_path, downstream="A002"))
    assert view["breakout"] == {"ids": ["A001", "A002"], "below_main_reread": ["S002"], "public": False}


def test_the_break_out_rule_reads_the_pool_settings_of_a_case(tmp_path):
    view = view_of(make_case_root(tmp_path, pool_setting="A002"))
    assert view["breakout"]["ids"] == ["A001", "A002"] and view["breakout"]["public"] is False


def test_the_break_out_rule_reads_the_analyzer_profile_a_case_names(tmp_path):
    view = view_of(make_case_root(tmp_path, profile_bundle="A002"))
    assert view["breakout"]["ids"] == ["A001", "A002"] and view["breakout"]["below_main_reread"] == ["S002"]


def test_the_break_out_rule_does_not_read_a_profile_the_case_does_not_name(tmp_path):
    view = view_of(make_case_root(tmp_path, profile_bundle="A002", names=("allinone_atline",)))
    assert view["breakout"] == {"ids": ["A001"], "below_main_reread": [], "public": True}


def test_every_cell_a_case_cites_must_be_re_read_before_the_rule_turns_public(tmp_path):
    root = make_case_root(tmp_path, downstream="A002")
    assert view_of(root)["breakout"]["public"] is False
    (root / "docs/research/sources.yaml").write_text(REREAD, encoding="utf-8")
    assert view_of(root)["breakout"]["public"] is True


# ---------- the real files ----------
# Typed from docs/research/assumptions.yaml: A230 and A231 are the pool settings, A232 to A234 the plan, A229 and A235 name only hplc_titer_sec; A028 and A029 are named by hplc.json too (the public profile),
# A030 by hplc.json and the SC15 sweep. A028 and A029 follow to S026, A229 to S133, A231 to S134 (agent-read, agent-read, snippet).
SC10_ONLY = ["A229", "A230", "A231", "A232", "A233", "A234", "A235"]
HPLC_SHARED = ["A028", "A029", "A030"]
# S4 batch 7b1 (finding FK-3): the SC15 config now carries the queue policy as {value, ref: A035}, so A035 (grade A, no source) is an id that only the pool reports name: the queue policy of the SC15 cases
SC15_ONLY = ["A035"]


def committed(name):
    return json.loads((REPO / "src/generated" / name).read_text(encoding="utf-8"))


def test_the_committed_public_view_names_no_id_that_only_sc10_names_and_still_names_the_ones_hplc_json_names():
    public = committed("ledger_view_public.json")
    assert [i for i in SC10_ONLY + SC15_ONLY if i in public["assumptions"]] == []
    assert [i for i in HPLC_SHARED if i not in public["assumptions"]] == []
    assert [s for s in ("S133", "S134") if s in public["sources"]] == []  # no id of the public view follows to them
    assert "S026" in public["sources"]  # A028 and A029 do


def test_the_committed_full_view_keeps_them_for_a_local_build():
    assumptions = committed("ledger_view.json")["assumptions"]
    assert [i for i in SC10_ONLY + HPLC_SHARED + SC15_ONLY if i not in assumptions] == []


def test_the_real_break_out_rule_reads_what_sc12_pool_cites():
    b = committed("ledger_view.json")["breakout"]
    assert [i for i in SC10_ONLY + HPLC_SHARED if i not in b["ids"]] == []
    assert [s for s in ("S026", "S133", "S134") if s not in b["below_main_reread"]] == []
    assert b["public"] is False


def test_the_break_out_screen_cannot_be_public_while_the_pool_reports_are_not():
    view = committed("ledger_view.json")
    # sc12_pool shows every id of SC10; the id of the SC15 config alone (A035, no source, so it follows to none) is the one pool id the Break-out screen does not name
    assert set(view["pool"]["ids"]) - set(SC15_ONLY) <= set(view["breakout"]["ids"])
    assert all(view["assumptions"][i]["sources"] == [] for i in SC15_ONLY)
    assert set(view["pool"]["below_main_reread"]) <= set(view["breakout"]["below_main_reread"])


def test_the_committed_pool_constant_equals_a_fresh_generation():
    committed_ts = (REPO / POOL_TS).read_text(encoding="utf-8")
    assert committed_ts == ll.render_pool_public(ll.build(REPO)), "run: uv run python scripts/lab_ledger.py --write"
    assert "POOL_PUBLIC = false;" in committed_ts  # today, from the ledgers typed above


def test_the_committed_pool_rule_is_false_today_with_the_ids_typed_from_the_files():
    pool = committed("ledger_view.json")["pool"]
    assert pool["ids"] == sorted(SC10_ONLY + HPLC_SHARED + SC15_ONLY)
    assert pool["below_main_reread"] == ["S026", "S133", "S134"] and pool["public"] is False


def test_a_copy_of_the_real_ledgers_with_the_pool_sources_re_read_makes_the_pool_reports_public_before_the_break_out_screen_and_the_public_view_names_their_ids_again(tmp_path):
    # the state POOL_PUBLIC = true with BREAKOUT_PUBLIC = false: src/ledger.ts reads the public view in it, and that view must name A229 to A235, or their provisional chips would be lost
    for d in ("docs/research", "data/scenarios", "src/worker", "src/i18n"):
        shutil.copytree(REPO / d, tmp_path / d)
    text = (tmp_path / "docs/research/sources.yaml").read_text(encoding="utf-8")
    for source in ("S026", "S133", "S134"):  # typed above: the sources the pool rule is below main-reread on
        text = re.sub(rf"(  - id: {source}\n(?:    .*\n)*?    verification: )\S+", r"\1main-reread", text)
    (tmp_path / "docs/research/sources.yaml").write_text(text, encoding="utf-8")
    view, public = ll.build(tmp_path), ll.build(tmp_path, public=True)
    assert view["pool"]["public"] is True and view["pool"]["below_main_reread"] == []
    assert view["breakout"]["public"] is False  # the extension sources behind the other five cases are still below main-reread
    assert [i for i in SC10_ONLY if i not in public["assumptions"]] == []
    assert committed("ledger_view.json")["pool"]["public"] is False  # and the committed files are untouched
