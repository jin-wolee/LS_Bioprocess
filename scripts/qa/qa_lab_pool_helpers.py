"""Pure helpers and typed expectations of the pool checks of scripts/qa/qa_lab.py (docs/design/lab_ui.md section 27): the lineage view of a pool sample and the downstream lists of the Break-out screen.
Unit-tested in tests/test_qa_lab_pool.py. This module never opens a browser; the checks are in qa_lab_pool.py.
"""
from __future__ import annotations

import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
POOL_SCENARIO = "sc10_pool_genealogy"
POOL_SAMPLE = "P1-S1"  # the pool pick takes the lowest pool-sample id of the run
POOL_ORIGIN = ["B-U01", "B-U02"]  # P1 = {C-B-U01-1, C-B-U01-2, C-B-U02-1}: the batches of its cycles (spec 12.5, SC10)
LINEAGE_ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"]


def pool_inputs(repo: Path = REPO) -> list[str]:
    """The ledger ids of the inputs the figures of a pool sample rest on, in the order the page prints them: the pool truth map, the size of the plan and the delay of the draw. They are read from the scenario
    file, so no id is typed in this folder (check_docs reads scripts/ against a ledger of its own in its tests)."""
    doc = json.loads((repo / "data" / "scenarios" / f"{POOL_SCENARIO}.json").read_text(encoding="utf-8"))
    plan = doc["downstream"]
    return [doc["settings"]["pool_titer_g_per_l"]["ref"], doc["settings"]["pool_sec_hmw_pct"]["ref"], plan["cycle_plan"][0]["cycles"][0]["start"]["ref"], plan["pooling_plan"][0]["formed_after"]["ref"], plan["pool_sample_delay"]["ref"]]


def pool_provisional(refs: list[str], repo: Path = REPO) -> list[str]:
    """Those of `refs` whose figure rests on a source below main-reread, as the ledger view of the page says (src/generated/ledger_view.json, written by scripts/lab_ledger.py). The page must chip exactly these."""
    view = json.loads((repo / "src" / "generated" / "ledger_view.json").read_text(encoding="utf-8"))
    return [r for r in refs if view["assumptions"][r]["provisional"]]


DERIVATION_TABLES = ("batch", "harvest", "chromatography_cycle", "pool")
# the batch rows whose note names P1 (spec 12.2 R7, batch 3b: `<pool>: <harvests it merges, sorted>`, parts joined by `; `)
NOTE_PREFIX = "P1: H-B-U01, H-B-U02"

_OFF = {"tables": {"batch": 2}, "relations": {}, "stubs": ["drawn_as"], "notes": ["B-U01", "B-U02"]}
# What the column of each record holds for P1-S1, typed by hand from the plan of the scenario file (spec 12.5): with derivation_links the provenance is the two batches, their two harvests, the three cycles of P1, P1 and
# the nine edges that lead to the sample; without it the batch rows named by the free-text note, no edge, and a gap where the sample's link to its pool would be. `answers` are the verdicts of the two questions.
LINEAGE_EXPECTED = {
    "a_manual": {**_OFF, "answers": {"origin": "unanswerable", "sampled_at": "unanswerable"}},
    "b_lims_lite": {**_OFF, "answers": {"origin": "unanswerable", "sampled_at": "unanswerable"}},
    "c_context": {
        "tables": {"batch": 2, "harvest": 2, "chromatography_cycle": 3, "pool": 1}, "relations": {"harvested_from": 2, "split_into": 3, "pooled_into": 3, "drawn_as": 1}, "stubs": [], "notes": [],
        "answers": {"origin": "correct", "sampled_at": "correct"},
    },
    "c_context_minus_derivation_links": {**_OFF, "answers": {"origin": "unanswerable", "sampled_at": "correct"}},
}


def lineage_problems(found, expected=LINEAGE_EXPECTED, inputs=None, provisional=None) -> list[str]:
    """The Lineage screen on the pool pick against the typed table. `found`: `sample`, `origin` (the batch labels of the truth column), `unit_shown` and `context_shown` (the truth column draws a unit label
    or a process-context row), `columns` (record -> `tables` by table, `relations` by relation for edges that reach a box, `stubs`, `answers` [{question, verdict, answer}], `notes` {batch: text}),
    `inputs` (the refs printed in the result block), `provisional` (those with the chip) and `message_inputs` (the refs of the Worker's message). `inputs` and `provisional` are the expected lists (default:
    from the scenario file and the ledger view)."""
    inputs = pool_inputs() if inputs is None else inputs
    provisional = pool_provisional(inputs) if provisional is None else provisional
    problems: list[str] = []
    if found["sample"] != POOL_SAMPLE:
        problems.append(f"the pool pick chose {found['sample']}, expected {POOL_SAMPLE}")
    if found["origin"] != POOL_ORIGIN:
        problems.append(f"the truth column names the origin {found['origin']}, expected {POOL_ORIGIN}")
    if found["unit_shown"]:
        problems.append("the truth column shows a unit for a pool sample: it has none")
    if found["context_shown"]:
        problems.append("the truth column shows a process context for a pool sample: it has none")
    if list(found["columns"]) != list(expected):
        return problems + [f"columns {list(found['columns'])}, expected {list(expected)}"]
    for arch, want in expected.items():
        col = found["columns"][arch]
        derivation = {t: col["tables"].get(t, 0) for t in DERIVATION_TABLES}
        if derivation != {t: want["tables"].get(t, 0) for t in DERIVATION_TABLES}:
            problems.append(f"{arch}: the tables are {derivation}, expected {want['tables']}")
        if col["relations"] != want["relations"]:
            problems.append(f"{arch}: the derivation relations are {col['relations']}, expected {want['relations']}")
        if col["stubs"] != want["stubs"]:
            problems.append(f"{arch}: {'no gap' if not col['stubs'] else 'a gap'} where the sample's link to its pool is {'expected' if want['stubs'] else 'not expected'} (stubs {col['stubs']})")
        if sorted(col["notes"]) != want["notes"]:
            problems.append(f"{arch}: the batch notes are those of {sorted(col['notes'])}, expected {want['notes']}")
        for batch, note in col["notes"].items():
            if not note.startswith(NOTE_PREFIX):
                problems.append(f"{arch}: the note of {batch} reads {note!r}, expected it to start with {NOTE_PREFIX!r}")
        verdicts = {a["question"]: a["verdict"] for a in col["answers"]}
        if list(verdicts) != list(want["answers"]):
            problems.append(f"{arch}: the questions are {list(verdicts)}, expected {list(want['answers'])} (a pool sample has no unit and no process context)")
        for question, verdict in want["answers"].items():
            if verdicts.get(question) != verdict:
                problems.append(f"{arch}: the {question} question reads {verdicts.get(question)}, expected {verdict}")
        origin = next((a for a in col["answers"] if a["question"] == "origin"), None)
        if want["answers"]["origin"] == "correct" and origin and origin["answer"] != POOL_ORIGIN:
            problems.append(f"{arch}: the origin answer is {origin['answer']}, expected {POOL_ORIGIN}")
    for ref in inputs:
        if ref not in found["inputs"]:
            problems.append(f"the result block does not print {ref}")
    if not provisional:
        problems.append("the ledger view holds no provisional input of the pool block: the chip of invariant 3 would be untested")
    if sorted(found["provisional"]) != sorted(provisional):
        problems.append(f"the provisional chip is on {sorted(found['provisional'])}, expected {sorted(provisional)} (the inputs that follow to a source below main-reread)")
    if sorted(found["message_inputs"]) != sorted(inputs):
        problems.append(f"the lineage message carries the inputs {sorted(found['message_inputs'])}, expected {sorted(inputs)}")
    return problems


BREAKOUT_POOL_CASE = "sc12_pool"
BREAKOUT_POOL_SEED = 9013
BREAKOUT_POOL_ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_material_lot_links", "c_context_minus_equipment_links", "c_context_minus_derivation_links"]  # the default records of a case with a downstream block
_C_D3 = {"batch": 1, "chromatography_cycle": 1, "harvest": 1, "material_lot": 2, "pool": 1, "result": 2, "sample": 1}  # FX12p: the lots of B-U03, the sibling B-U01 and the closure from it
_ONE = (1, 1)
_NONE = (0, 1)
_FALSE_ALARM = (0, 2)  # H-B-U02 and C-B-U02-1 are the only downstream items of the run outside T (FX12p)
# Per record, typed from FX12p (spec 12.4): `d2` the count of items of direction 2 (None: not reachable), `d3` the items of direction 3 by kind (None: not reachable, {} a walk-back that looked and found nothing),
# `downstream_warning` the line that the downstream items of the other batches are not reachable (a set, the case has a downstream block, derivation_links off), `pool_holds` the holds placed on P1,
# `pool_contained` the share of the pools of T that were held, `d2_false_alarm` the false-alarm rate of direction 2 as a count over its denominator.
BREAKOUT_POOL_EXPECTED = {
    "a_manual": {"d2": None, "d3": None, "downstream_warning": False, "pool_holds": 0, "pool_contained": _NONE, "d2_false_alarm": _FALSE_ALARM},
    "b_lims_lite": {"d2": None, "d3": {}, "downstream_warning": True, "pool_holds": 0, "pool_contained": _NONE, "d2_false_alarm": _FALSE_ALARM},
    "c_context": {"d2": 0, "d3": _C_D3, "downstream_warning": False, "pool_holds": 1, "pool_contained": _ONE, "d2_false_alarm": _FALSE_ALARM},
    "c_context_minus_material_lot_links": {"d2": 0, "d3": {}, "downstream_warning": False, "pool_holds": 0, "pool_contained": _NONE, "d2_false_alarm": _FALSE_ALARM},
    "c_context_minus_equipment_links": {"d2": 0, "d3": _C_D3, "downstream_warning": False, "pool_holds": 1, "pool_contained": _ONE, "d2_false_alarm": _FALSE_ALARM},
    "c_context_minus_derivation_links": {"d2": None, "d3": {"batch": 1, "material_lot": 2}, "downstream_warning": True, "pool_holds": 0, "pool_contained": _NONE, "d2_false_alarm": _FALSE_ALARM},
}
REFLAGGED_POOL_RESULTS = 2  # both pool results are re-flagged beside the results of the signalling batch (VR-022)


def breakout_problems(found, expected=BREAKOUT_POOL_EXPECTED) -> list[str]:
    """The Break-out screen on `sc12_pool` against the typed table. `found`: record -> `d2`, `d3`, `downstream_warning`, `pool_holds`, `pool_contained`, `d2_false_alarm` and, for the records that
    are compared, `reflagged`."""
    if list(found) != list(expected):
        return [f"records {list(found)}, expected {list(expected)}"]
    problems: list[str] = []
    for arch, want in expected.items():
        got = found[arch]
        if (got["d2"] is None) != (want["d2"] is None):
            problems.append(f"{arch}: direction 2 is {'not reachable' if got['d2'] is None else 'a set'}, expected {'not reachable' if want['d2'] is None else 'a set'} (never an empty set where the flag is off)")
        elif got["d2"] != want["d2"]:
            problems.append(f"{arch}: direction 2 returned {got['d2']} items, expected {want['d2']}")
        if (got["d3"] is None) != (want["d3"] is None):
            problems.append(f"{arch}: direction 3 is {'not reachable' if got['d3'] is None else 'a set'}, expected {'not reachable' if want['d3'] is None else 'a set'}")
        elif got["d3"] != want["d3"]:
            problems.append(f"{arch}: direction 3 returned {got['d3']}, expected {want['d3']}")
        if got["downstream_warning"] != want["downstream_warning"]:
            problems.append(f"{arch}: the warning that the downstream items are not reachable is {'shown' if got['downstream_warning'] else 'absent'}, expected {'shown' if want['downstream_warning'] else 'absent'}")
        if got["pool_holds"] != want["pool_holds"]:
            problems.append(f"{arch}: {got['pool_holds']} holds on the pool P1, expected {want['pool_holds']}")
        for key, label in (("pool_contained", "containment of the pools"), ("d2_false_alarm", "false-alarm rate of direction 2")):
            if tuple(got[key]) != tuple(want[key]):
                problems.append(f"{arch}: the {label} reads {tuple(got[key])}, expected {tuple(want[key])}")
    flagged = {a: found[a].get("reflagged") for a in ("c_context", "c_context_minus_derivation_links")}
    if None not in flagged.values() and flagged["c_context"] - flagged["c_context_minus_derivation_links"] != REFLAGGED_POOL_RESULTS:
        problems.append(f"re-flagged results: {flagged}, expected C to re-flag the {REFLAGGED_POOL_RESULTS} pool results beside the others")
    return problems
