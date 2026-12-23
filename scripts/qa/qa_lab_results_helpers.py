"""Pure helpers of the check `results` (scripts/qa/qa_lab_results.py): the comparison by metric on Results (docs/design/lab_ui.md section 29).

Unit-tested in tests/test_qa_lab_results.py with expected values typed by hand. This module never opens a browser. The facts it judges are what `COMPARE_JS` (qa_lab_compare.py) reads off the page: the
columns and rows of the table at the top with the box of each cell, the notes of a zero by construction in the detail, and the paired differences. It checks what stands where and what a cell may hold, and
never what a figure should be.
"""
from __future__ import annotations

import re

# the rows at the top, in order (section 29, item 2)
KEY_ROWS = ["alignment_error.joined", "alignment_error.context_mismatch", "availability.available", "hold_limit.availability_limit_lifted"]
# the notes of a zero by construction in the detail (section 29, item 4) for the records the check runs, typed from the table of the design and the flags of the presets; any other figure has none
ZERO_NOTES = {
    ("a_manual", "exact_reconstruction"): "two_clocks instrument_state_snapshot",
    ("a_manual", "rerun_traceability"): "append_only_versions",
    ("a_manual", "attributable"): "audit_trail",
    ("b_lims_lite", "exact_reconstruction"): "two_clocks instrument_state_snapshot",
    ("b_lims_lite", "rerun_traceability"): "append_only_versions",
}
FIGURE = re.compile(r"^\D+ [\d.]+, \D+ [\d.]+–[\d.]+$")  # a median and a range, in either language


def table_problems(table, ids) -> list[str]:
    """The table at the top: the records of the run as columns in its order, the four rows of the design in theirs, a median with its range in a reported cell, and in any other cell words and no digit."""
    problems = []
    if table["columns"] != ids:
        problems.append(f"the columns are {table['columns']}, the run is {ids}")
    metrics = [r["metric"] for r in table["rows"]]
    if metrics != KEY_ROWS:
        problems.append(f"the rows at the top are {metrics}; the design says {KEY_ROWS}")
    for r in table["rows"]:
        cells = [c["id"] for c in r["cells"]]
        if cells != ids:
            problems.append(f"{r['metric']}: the cells are of {cells}")
        for c in r["cells"]:
            where = f"{r['metric']} {c['id']} ({c['status']})"
            if c["status"] == "reported" and not FIGURE.match(c["value"]):
                problems.append(f"{where}: no median with a range: '{c['value']}'")
            if c["status"] != "reported" and (not c["value"] or re.search(r"\d", c["value"])):
                problems.append(f"{where}: a cell with no number must say so in words: '{c['value']}'")
    return problems


def side_by_side_problems(rows, want, width) -> list[str]:
    """On a narrow screen each row shows exactly the records `want`, on one line, apart from each other and inside the screen, so two values of a metric are read at once."""
    problems = []
    for r in rows:
        seen = [c for c in r["cells"] if c["visible"]]
        ids = [c["id"] for c in seen]
        if ids != want:
            problems.append(f"{r['metric']}: the narrow screen shows {ids}, not {want}")
        elif len({round(c["top"]) for c in seen}) > 1 or any(a["right"] > b["left"] for a, b in zip(seen, seen[1:])) or seen[-1]["right"] > width:
            problems.append(f"{r['metric']}: the two values are not side by side inside {width} px: {[(c['left'], c['right'], c['top']) for c in seen]}")
    return problems


def zero_note_problems(figures) -> list[str]:
    """Each figure of the detail that is zero by construction has the note with its flags, and no other figure has one. `figures`: {id, metric, zero: reads zero at its median and both ends, note}."""
    if not any(f["id"] == "a_manual" and f["metric"] == "exact_reconstruction" for f in figures):
        return ["no exact reconstruction of a_manual to read the note of"]
    problems = []
    for f in figures:
        want = ZERO_NOTES.get((f["id"], f["metric"])) if f["zero"] else None
        if f["note"] != want:
            problems.append(f"{f['metric']} {f['id']}: the note of a zero by construction names {f['note']}, the design says {want}")
    return problems


def paired_problems(entries, pairs) -> list[str]:
    """The paired differences: one group per pair (comparison, baseline) in the order of the report, the rows of the top in each, a unit beside a number, and for no valid pair its reason and no number."""
    problems = []
    found = [(e["comparison"], e["baseline"]) for e in entries]
    if found != pairs:
        problems.append(f"the pairs are {found}, the run has {pairs}")
    for e in entries:
        where = f"{e['comparison']} minus {e['baseline']}"
        metrics = [r["metric"] for r in e["rows"]]
        if metrics != KEY_ROWS:
            problems.append(f"{where}: the rows are {metrics}; the design says {KEY_ROWS}")
        for r in e["rows"]:
            if r["status"] == "reported" and not ("percentage points" in r["value"] and re.search(r"\d", r["value"])):
                problems.append(f"{where} {r['metric']}: no difference in percentage points: '{r['value']}'")
            if r["status"] == "no_valid_pair" and (re.search(r"\d", r["value"]) or not r["excluded"]):
                problems.append(f"{where} {r['metric']}: no valid pair must say why and hold no number: '{r['value']}', reasons {r['excluded']}")
    return problems
