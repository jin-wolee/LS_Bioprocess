"""Pure helpers and typed expectations of the checks `results_pool` and `pool_public` of scripts/qa/qa_lab.py (docs/design/lab_ui.md section 27, item 8): the SC10 table of Results against the cells typed by hand
in S4 batch 4, the SC15 card against the shape and the denominators of its config, and the rule of the public build. Unit-tested in tests/test_qa_lab_pool_report.py. This module never opens a browser; the
checks are in qa_lab_pool_report.py.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
POOL_SCENARIO = "sc10_pool_genealogy"

# SC10 (spec 12.5, engine/tests/sc10.test.ts, typed by hand in batch 4): three pool samples P1-S1, P2-S1 and P3-S1, the same in every seed. C reconstructs all three (3 of 3 exact); A, B and C without
# derivation_links reach no origin at all (0 of 3 exact, all three in no origin); the other shares and the count after the horizon are 0. The run asks for one seed, so each figure is defined by 1 of 1 seeds.
POOL_ARCHS = ["a_manual", "b_lims_lite", "c_context", "c_context_minus_derivation_links"]
POOL_SEEDS = 1
POOL_DENOMINATOR = "all pool samples drawn"
POOL_SAMPLES = 3
_METRICS = ["exact", "shares.no_origin", "shares.extra_origin", "shares.partial", "shares.result_missing", "after_horizon"]
EXACT_MEDIAN = {"a_manual": 0, "b_lims_lite": 0, "c_context": 1, "c_context_minus_derivation_links": 0}


def sc10_expected(arch: str) -> dict[str, int]:
    """The median of each figure of one record: exact is 1 or 0, and a sample that is not exact is in no origin (no edge reaches a batch), in none of the other three shares."""
    exact = EXACT_MEDIAN[arch]
    return {"exact": exact, "shares.no_origin": 1 - exact, "shares.extra_origin": 0, "shares.partial": 0, "shares.result_missing": 0, "after_horizon": 0}


def sc10_problems(found, seeds: int = POOL_SEEDS) -> list[str]:
    """The SC10 section against the typed cells. `found`: one element per block, `id` and `figures` (metric -> {status, median, labels}), where `labels` are the marked values of the figure's meta line: the seeds
    with a value, the seeds, then, for a share, the wording of its denominator and its count per seed."""
    if [f["id"] for f in found] != POOL_ARCHS:
        return [f"records {[f['id'] for f in found]}, expected {POOL_ARCHS}"]
    problems: list[str] = []
    for f in found:
        want = sc10_expected(f["id"])
        if list(f["figures"]) != _METRICS:
            problems.append(f"{f['id']}: the figures are {list(f['figures'])}, expected {_METRICS}")
            continue
        for metric, median in want.items():
            fig = f["figures"][metric]
            if fig["status"] != "reported" or fig["median"] != str(median):
                problems.append(f"{f['id']} {metric}: status {fig['status']} and median {fig['median']}, expected reported and {median}")
            expected_labels = [str(seeds), str(seeds)] + ([] if metric == "after_horizon" else [POOL_DENOMINATOR, str(POOL_SAMPLES)])
            if fig["labels"] != expected_labels:
                problems.append(f"{f['id']} {metric}: the meta line holds {fig['labels']}, expected {expected_labels}" + (" (a share must print its denominator)" if metric != "after_horizon" else ""))
    return problems


# SC15 (spec 12.5; data/scenarios/experiments/sc15.json): the two queue policies crossed with the changeover time of 30, 60 and 120 min, as seconds. By hand from the SC10 plan: 3 SEC visits are asked per seed
# (one per pool sample) and the changeovers are over 19 staffed days (the horizon is 19 d and every day has a staffed window). No value of any figure is typed: SC15 is reported and never gated.
SC15_CASES = [("fifo", 1800), ("fifo", 3600), ("fifo", 7200), ("method_grouping", 1800), ("method_grouping", 3600), ("method_grouping", 7200)]
SC15_CASE_IDS = [f"{policy}_setup_{seconds // 60}min" for policy, seconds in SC15_CASES]
SC15_METRICS = [
    "hold_time.protein_a_titer.started", "hold_time.protein_a_titer.median_s", "hold_time.protein_a_titer.p90_s",
    "hold_time.sec_purity.started", "hold_time.sec_purity.median_s", "hold_time.sec_purity.p90_s",
    "changeovers", "setup_share",
    "utilisation.per_staffed_window.with_setup", "utilisation.per_staffed_window.without_setup", "utilisation.per_24h.with_setup", "utilisation.per_24h.without_setup",
]
SC15_DENOMINATOR_COUNTS = {"hold_time.sec_purity.started": "3", "changeovers": "19"}


def sc15_ledger_id(repo: Path = REPO) -> str:
    """The ledger id of the swept changeover time, read from the config (no id is typed in this folder)."""
    doc = json.loads((repo / "data" / "scenarios" / "experiments" / "sc15.json").read_text(encoding="utf-8"))
    return next(iter(doc["cases"][0]["set"].values()))["ref"]


def sc15_problems(found, ledger_id: str, seeds: int = POOL_SEEDS) -> list[str]:
    """The SC15 cards against the shape of the config. `found`: one element per case, `id`, `policy` (the label of the queue policy), `setup` ({ref, value}: the input of the changeover time) and `figures`
    (a list of {metric, status, median, labels}). Beside the shape: the denominators counted by hand, and the one relation that is a definition (busy time with the setup is at least busy time without it)."""
    if [c["id"] for c in found] != SC15_CASE_IDS:
        return [f"cases {[c['id'] for c in found]}, expected {SC15_CASE_IDS}"]
    problems: list[str] = []
    for c, (policy, seconds) in zip(found, SC15_CASES):
        if c["policy"] != policy:
            problems.append(f"{c['id']}: the queue policy reads {c['policy']}, expected {policy}")
        if c["setup"] != {"refs": [ledger_id], "value": f"{seconds} s"}:
            problems.append(f"{c['id']}: the changeover input reads {c['setup']}, expected {seconds} s with {ledger_id}")
        metrics = [f["metric"] for f in c["figures"]]
        if metrics != SC15_METRICS:
            problems.append(f"{c['id']}: the figures are {metrics}, expected {SC15_METRICS}")
            continue
        by = {f["metric"]: f for f in c["figures"]}
        for metric, count in SC15_DENOMINATOR_COUNTS.items():
            labels = by[metric]["labels"]
            if len(labels) != 4 or labels[0:2] != [str(seeds), str(seeds)] or labels[3] != count or not labels[2]:
                problems.append(f"{c['id']} {metric}: the meta line holds {labels}, expected {seeds} of {seeds} seeds, a denominator wording and the count {count}")
        for metric in SC15_METRICS:
            if by[metric]["status"] != "reported":
                problems.append(f"{c['id']} {metric}: status {by[metric]['status']}")
        for window in ("per_staffed_window", "per_24h"):
            with_, without = (by[f"utilisation.{window}.{k}_setup"]["median"] for k in ("with", "without"))
            if with_ is not None and without is not None and float(with_) < float(without):
                problems.append(f"{c['id']} {window}: utilisation with the setup ({with_}) is below the one without it ({without}), but the setup time only adds busy time")
    return problems


# ---- the rule of the public build (pool_public) ----

def pool_public_rule(repo: Path = REPO) -> bool:
    """Whether the build offers the pool reports in the public build: the constant POOL_PUBLIC that src/pool_offer.ts re-exports from src/generated/pool_public.ts (written by scripts/lab_ledger.py, which tests/test_pool_public.py holds to the ledgers)."""
    found = re.search(r"export const POOL_PUBLIC = (true|false);", (repo / "src" / "generated" / "pool_public.ts").read_text(encoding="utf-8"))
    if not found:
        raise ValueError("src/generated/pool_public.ts has no POOL_PUBLIC constant")
    return found.group(1) == "true"


def worker_names(repo: Path = REPO) -> list[str]:
    """The names a Worker that holds the SC10 files would contain: the scenario id, the profile id and the ids of the SC15 cases, read from the files."""
    cases = json.loads((repo / "data" / "scenarios" / "experiments" / "sc15.json").read_text(encoding="utf-8"))["cases"]
    return [POOL_SCENARIO, "hplc_titer_sec"] + [c["case_id"] for c in cases]


def dictionary_texts(repo: Path = REPO) -> dict[str, str]:
    """A text of each language that only the tables use (the heading of each table): the dictionaries a build that refuses the tables leaves out."""
    out: dict[str, str] = {}
    for lang in ("en", "ko"):
        source = (repo / "src" / "i18n" / f"{lang}_pool.ts").read_text(encoding="utf-8")
        for key in ("pool.heading", "hplc.heading"):
            found = re.search(rf'"{re.escape(key)}": "([^"]+)"', source)
            if not found:
                raise ValueError(f"{lang}_pool.ts has no {key}")
            out[f"{lang}:{key}"] = found.group(1)
    return out


def present(haystack: str, needles) -> list[str]:
    """The needles that occur in the haystack, in the order given."""
    return [n for n in needles if n in haystack]
