"""The public-build rule of the pool reports (docs/design/lab_ui.md section 27, item 8; the author's ruling of 2026-11-13, "break-out과 같은 규칙").

The public build refuses SC10, the profile `hplc_titer_sec` and the SC15 config exactly while an id they show follows to a source below `main-reread`. The page reads the rule as the constant `POOL_PUBLIC`
(`src/pool_offer.ts` re-exports it from `src/generated/pool_public.ts`). Since batch 7a scripts/lab_ledger.py writes that constant, and this test is the second, independent computation: it reads the ledgers by hand
(the ids typed below, the same walk as the script's but not its code) and fails when the committed constant or the `pool` block of the ledger view differs.
The expected values below are read off the ledgers by hand (`docs/research/assumptions.yaml`), never taken from the code under test.
"""
from __future__ import annotations

import json
import re
import shutil
import sys

from helpers import REPO

sys.path.insert(0, str(REPO / "scripts"))
from ledger_rules import load_ledgers, unverified_sources  # noqa: E402

# The files only SC10 and SC15 show, and what of each the pages print: the pool truth map of the scenario and its downstream block (not the process settings, which the public scenarios share), every ref of the
# profile the SC10 run puts on the HPLC and its bundle, and every ref of the SC15 config.
SCENARIO = "data/scenarios/sc10_pool_genealogy.json"
PROFILE = "data/scenarios/profiles/analyzer/hplc_titer_sec.json"
CONFIG = "data/scenarios/experiments/sc15.json"
POOL_SETTINGS = ("pool_titer_g_per_l", "pool_sec_hmw_pct")
CONSTANT = "src/generated/pool_public.ts"
OFFER = "src/pool_offer.ts"
VIEW = "src/generated/ledger_view.json"


def refs_in(doc, found: set[str]) -> set[str]:
    """Every `ref` and `bundle` value of a parsed JSON document (ADR-0012: {value, unit, ref})."""
    if isinstance(doc, dict):
        for key, value in doc.items():
            if key in ("ref", "bundle") and isinstance(value, str):
                found.add(value)
            else:
                refs_in(value, found)
    elif isinstance(doc, list):
        for item in doc:
            refs_in(item, found)
    return found


def load(root, rel):
    return json.loads((root / rel).read_text(encoding="utf-8"))


def pool_ids(root) -> set[str]:
    scenario = load(root, SCENARIO)
    ids: set[str] = set()
    refs_in([scenario["settings"][name] for name in POOL_SETTINGS], ids)
    refs_in(scenario["downstream"], ids)
    refs_in(load(root, PROFILE), ids)
    refs_in(load(root, CONFIG), ids)
    return ids


def rule(root) -> tuple[bool, list[str]]:
    """(public, the sources below main-reread that the ids of the pool reports follow to)."""
    sources, assumptions, errors = load_ledgers(root)
    assert not errors, errors[:3]
    below = sorted({s for ref in pool_ids(root) for s in unverified_sources(ref, sources, assumptions)})
    return not below, below


def committed(root) -> bool:
    found = re.search(r"export const POOL_PUBLIC = (true|false);", (root / CONSTANT).read_text(encoding="utf-8"))
    assert found, f"{CONSTANT} has no `export const POOL_PUBLIC = true|false;`"
    return found.group(1) == "true"


def test_the_ids_the_pool_reports_show_are_the_ones_typed_from_the_files():
    # typed by hand from the scenario's pool block and plan, the profile hplc_titer_sec (its params and bundle) and the SC15 sweep of the changeover time and the queue policy of its cases (A035, S4 batch 7b1)
    assert pool_ids(REPO) == {"A230", "A231", "A232", "A233", "A234", "A028", "A229", "A029", "A030", "A235", "A035"}


def test_today_the_rule_is_false_because_three_sources_are_below_main_reread():
    # by hand from the ledgers: A028 and A029 follow to S026, A229 to S133, A231 to S134 (A235 to S026 and S133); S133 is agent-read and S134 a snippet, S026 below main-reread
    public, below = rule(REPO)
    assert below == ["S026", "S133", "S134"]
    assert public is False


def test_the_committed_constant_is_the_rule():
    public, below = rule(REPO)
    assert committed(REPO) is public, f"{CONSTANT} says POOL_PUBLIC = {str(committed(REPO)).lower()}, the ledgers say {str(public).lower()} (sources below main-reread: {below or 'none'})"


def test_the_page_reads_the_generated_constant_through_src_pool_offer():
    # every importer (src/worker/data.ts, the dictionaries, the two report components, the Vitest mocks) names src/pool_offer.ts
    assert 'export { POOL_PUBLIC } from "./generated/pool_public.ts";' in (REPO / OFFER).read_text(encoding="utf-8")


def test_the_pool_block_of_the_ledger_view_is_the_rule_computed_here():
    public, below = rule(REPO)
    block = json.loads((REPO / VIEW).read_text(encoding="utf-8"))["pool"]
    assert block == {"ids": sorted(pool_ids(REPO)), "below_main_reread": below, "public": public}


def test_the_rule_turns_true_when_the_sources_behind_the_pool_reports_are_reread(tmp_path):
    root = tmp_path
    for rel in (SCENARIO, PROFILE, CONFIG, "docs/research/sources.yaml", "docs/research/assumptions.yaml"):
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(REPO / rel, root / rel)
    text = (root / "docs/research/sources.yaml").read_text(encoding="utf-8")
    for source in ("S026", "S133", "S134"):
        text = re.sub(rf"(  - id: {source}\n(?:    .*\n)*?    verification: )\S+", r"\1main-reread", text)
    (root / "docs/research/sources.yaml").write_text(text, encoding="utf-8")
    assert rule(root) == (True, [])


def test_a_constant_that_is_not_the_rule_is_caught(tmp_path):
    (tmp_path / "src/generated").mkdir(parents=True)
    (tmp_path / CONSTANT).write_text("export const POOL_PUBLIC = true;\n", encoding="utf-8")
    assert committed(tmp_path) is True and committed(tmp_path) is not rule(REPO)[0]
