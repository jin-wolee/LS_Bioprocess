"""Acceptance tests for the pool genealogy on the SQL side: fixture FX10a, docs/design/simulation_spec.md section 12.4 (rules R7 and R9), docs/design/data_model.md sections 12, 15.4 and 17.

Marker `user_track`. Written by AI under ADR-0022, clean-room from the specification (no engine source was read), before the tables and the query they test
(reference/sql/schema.sql: harvest, chromatography_cycle, pool, batch.downstream_note, a nullable sample.unit_id; reference/sql/queries/lineage_descendants.sql), and never edited to make them pass.
Unlike the cards' tests, an absent query FAILS here instead of skipping: the many-to-many query test is the S4 gate (spec 12.1, batch 4 of 12.6).

Every expected set is typed by hand from the text of FX10a. The origin set of an item is what `lineage_recursive.sql` returns as ancestors, kept when the ancestor is a `batch` row
(data_model 17.5). The SQL form joins on the `aliquot_of` and `measured_in` edges that the fixtures carry (clarification C50), so its closure also holds the aliquot of a pool sample,
which the spec's lists leave out because the recorded tables of the engine read a sample to its results by key. Fixtures: tests/user_track/fixtures/fx10a_*.sql.
"""
import threading
from datetime import datetime
from pathlib import Path

import duckdb
import pytest

pytestmark = pytest.mark.user_track

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / "reference" / "sql" / "schema.sql"
QUERIES = ROOT / "reference" / "sql" / "queries"
FIXTURES = Path(__file__).resolve().parent / "fixtures"
TIMEOUT_S = 30
MAX_DEPTH = 10  # the longest walk of FX10a is six edges: a result back to its batch

# ---- the answers of FX10a, typed by hand -----------------------------------------------------------------------------------------------------------------------------------------

# Origin batches. P1 = {C-B1-1, C-B1-2, C-B2-1} (batches B1, B1, B2); P2 = {C-B2-2, C-B3-1} (batches B2, B3).
ORIGIN = {
    "R-P1-S1-titer": {"B1", "B2"},
    "R-P1-S1-sec_hmw": {"B1", "B2"},
    "R-P2-S1-titer": {"B2", "B3"},
    "R-P2-S1-sec_hmw": {"B2", "B3"},
    "P1-S1": {"B1", "B2"},
    "P2-S1": {"B2", "B3"},
}

# Forward closures with the minimum depth of each item: batch > harvest (1) > cycle (2) > pool (3) > pool sample (4) > aliquot (5) > result (6).
CLOSURE = {
    "B1": {"H-B1": 1, "C-B1-1": 2, "C-B1-2": 2, "P1": 3, "P1-S1": 4, "AL-P1-S1": 5, "R-P1-S1-sec_hmw": 6, "R-P1-S1-titer": 6},
    "B2": {
        "H-B2": 1, "C-B2-1": 2, "C-B2-2": 2, "P1": 3, "P2": 3, "P1-S1": 4, "P2-S1": 4, "AL-P1-S1": 5, "AL-P2-S1": 5,
        "R-P1-S1-sec_hmw": 6, "R-P1-S1-titer": 6, "R-P2-S1-sec_hmw": 6, "R-P2-S1-titer": 6,
    },
    "B3": {"H-B3": 1, "C-B3-1": 2, "P2": 3, "P2-S1": 4, "AL-P2-S1": 5, "R-P2-S1-sec_hmw": 6, "R-P2-S1-titer": 6},
}
BATCHES = {"B1", "B2", "B3"}

# The closures as the text of FX10a lists them (spec 12.4), without an aliquot: the recorded tables of the engine read a sample to its results by key.
FX10A_LISTS = {
    "B1": {"H-B1", "C-B1-1", "C-B1-2", "P1", "P1-S1", "R-P1-S1-titer", "R-P1-S1-sec_hmw"},
    "B2": {"H-B2", "C-B2-1", "C-B2-2", "P1", "P2", "P1-S1", "P2-S1", "R-P1-S1-titer", "R-P1-S1-sec_hmw", "R-P2-S1-titer", "R-P2-S1-sec_hmw"},
    "B3": {"H-B3", "C-B3-1", "P2", "P2-S1", "R-P2-S1-titer", "R-P2-S1-sec_hmw"},
}
ALIQUOTS = {"AL-P1-S1", "AL-P2-S1"}  # the SQL form carries aliquot_of and measured_in as edges (C50), so these are descendants there

# As of 342.5 h plus 120 s (2030-01-15 06:32:00) with available_at on: P1-S1 was drawn at 06:30 and its titer result measured at 06:31; its sec_hmw result comes at 06:34 and P2 at 07:00 and later.
AS_OF = datetime(2030, 1, 15, 6, 32, 0)
CLOSURE_B2_AS_OF = {"H-B2": 1, "C-B2-1": 2, "C-B2-2": 2, "P1": 3, "P1-S1": 4, "AL-P1-S1": 5, "R-P1-S1-titer": 6}

# With derivation_links off: the note that a query cannot join (spec R7, as built).
DOWNSTREAM_NOTE = {"B1": "P1: H-B1, H-B2", "B2": "P1: H-B1, H-B2; P2: H-B2, H-B3", "B3": "P2: H-B2, H-B3"}


# ---- helpers ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

def _sql(name: str) -> str:
    path = QUERIES / name
    if not path.exists():
        pytest.fail(f"reference/sql/queries/{name} is absent: the pool genealogy queries are the S4 gate (spec 12.1), so this test fails and does not skip")
    return path.read_text()


def _run(con: duckdb.DuckDBPyConnection, sql: str, params: dict) -> tuple[list[str], list[tuple]]:
    """Runs a query with named parameters; one that does not finish in TIMEOUT_S seconds is interrupted and fails the test (a recursion that does not terminate)."""
    timer = threading.Timer(TIMEOUT_S, con.interrupt)
    timer.start()
    try:
        cursor = con.execute(sql, params)
        return [d[0] for d in cursor.description], cursor.fetchall()
    except duckdb.InterruptException:
        pytest.fail(f"the query did not finish within {TIMEOUT_S} s (a recursion that does not terminate?)")
    finally:
        timer.cancel()


def _ancestors(con: duckdb.DuckDBPyConnection, item: str) -> set[str]:
    return {a for a, _depth in _run(con, _sql("lineage_recursive.sql"), {"root_id": item, "max_depth": MAX_DEPTH})[1]}


def _origin(con: duckdb.DuckDBPyConnection, item: str) -> set[str]:
    """The origin set: the ancestors that are batch rows (data_model 17.5, rule R8)."""
    return _ancestors(con, item) & {b for (b,) in con.execute("SELECT batch_id FROM batch").fetchall()}


def _closure(con: duckdb.DuckDBPyConnection, root: str, max_depth: int = MAX_DEPTH, as_of: datetime | None = None) -> list[tuple[str, int]]:
    return _run(con, _sql("lineage_descendants.sql"), {"root_id": root, "max_depth": max_depth, "as_of": as_of})[1]


def _ordered(depth_by_item: dict[str, int]) -> list[tuple[str, int]]:
    """The order of the query: by depth, then by id."""
    return sorted(depth_by_item.items(), key=lambda pair: (pair[1], pair[0]))


def _connect(*scripts: str):
    connection = duckdb.connect(":memory:")
    connection.execute(SCHEMA.read_text())
    for script in scripts:
        connection.execute((FIXTURES / script).read_text())
    return connection


@pytest.fixture
def derived():
    """FX10a with derivation_links on."""
    connection = _connect("fx10a_world.sql", "fx10a_derivation.sql")
    yield connection
    connection.close()


@pytest.fixture
def flag_off():
    """FX10a with derivation_links off: A, B and C minus the flag."""
    connection = _connect("fx10a_world.sql", "fx10a_flag_off.sql")
    yield connection
    connection.close()


def _add_edge(con: duckdb.DuckDBPyConnection, edge_id: str, from_id: str, to_id: str, relation: str, available_at: str = "2030-01-15 08:00:00") -> None:
    stamp = "NULL" if available_at == "NULL" else f"TIMESTAMP '{available_at}'"
    con.execute(
        "INSERT INTO lineage_edge (edge_id, from_item_id, to_item_id, relation, occurred_at, available_at) "
        f"VALUES ('{edge_id}', '{from_id}', '{to_id}', '{relation}', TIMESTAMP '2030-01-15 08:00:00', {stamp})"
    )


# ---- FX10a, derivation_links on: the origin batches --------------------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("item,expected", ORIGIN.items(), ids=list(ORIGIN))
def test_origin_batches_of_a_pool_sample_and_its_results(derived, item: str, expected: set[str]) -> None:
    assert _origin(derived, item) == expected


# ---- the forward closure (rule R9) -------------------------------------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("batch,expected", CLOSURE.items(), ids=list(CLOSURE))
def test_forward_closure_of_a_batch_is_exactly_fx10a(derived, batch: str, expected: dict[str, int]) -> None:
    assert _closure(derived, batch) == _ordered(expected), "one row per item at its minimum depth, ordered by depth and id"


def test_the_closure_columns_and_the_spec_lists(derived) -> None:
    """Columns descendant_id, depth. Apart from the aliquot of a pool sample, the SQL closure is the list that FX10a gives for the batch (spec 12.4)."""
    names, _rows = _run(derived, _sql("lineage_descendants.sql"), {"root_id": "B1", "max_depth": MAX_DEPTH, "as_of": None})
    assert names == ["descendant_id", "depth"], "the output columns, the forward counterpart of ancestor_id, depth"
    for batch, listed in FX10A_LISTS.items():
        assert {d for d, _depth in _closure(derived, batch)} - ALIQUOTS == listed, f"{batch}: the closure of FX10a, aliquots apart"


def test_the_closure_never_walks_backward(derived) -> None:
    from_b1 = {d for d, _depth in _closure(derived, "B1")}
    assert "P1" in from_b1, "the pool that merges B1 with B2 is reached"
    assert not from_b1 & {"P2", "B2", "B3"}, "the clean batch of the merge is not implicated, nor what it fed alone"
    for batch in sorted(BATCHES):
        assert not {d for d, _depth in _closure(derived, batch)} & BATCHES, f"the closure of {batch} holds a batch"
    assert {d for d, _depth in _closure(derived, "P1")} == {"P1-S1", "AL-P1-S1", "R-P1-S1-titer", "R-P1-S1-sec_hmw"}, "from a pool nothing upstream: no cycle, no harvest, no batch"


def test_the_closure_stops_at_the_depth_cap(derived) -> None:
    assert _closure(derived, "B1", max_depth=2) == [("H-B1", 1), ("C-B1-1", 2), ("C-B1-2", 2)]


def test_the_closure_terminates_on_a_cycle_and_is_never_its_own_root(derived) -> None:
    """The bad edges P1 > H-B1 and P1 > B1 close cycles that K10 forbids in valid data; the schema cannot forbid them, so the recorded world can hold them."""
    _add_edge(derived, "BAD-1", "P1", "H-B1", "split_into")
    _add_edge(derived, "BAD-2", "P1", "B1", "harvested_from")
    assert _closure(derived, "B1") == _ordered(CLOSURE["B1"])


def test_the_closure_reaches_a_later_version_of_a_result(derived) -> None:
    """Rule R9, 'every version of its results': a version that supersedes one the closure reaches is reached too, one step after it. Only the edge matters to the query."""
    _add_edge(derived, "SUP-1", "R-P1-S1-titer", "R-P1-S1-titer-v2", "superseded_by")
    assert _closure(derived, "B1") == _ordered({**CLOSURE["B1"], "R-P1-S1-titer-v2": 7})


@pytest.mark.parametrize("relation", ["consumed_in", "seeded_from", "used_in"])
def test_the_closure_reads_the_derivation_relations_only(derived, relation: str) -> None:
    """The lot and equipment relations are the one-hop step of direction 3 (rule R9), never part of the closure."""
    _add_edge(derived, "OTHER-1", "B1", "X-OTHER", relation)
    assert _closure(derived, "B1") == _ordered(CLOSURE["B1"])


# ---- derivation_links off ---------------------------------------------------------------------------------------------------------------------------------------------------------

def test_with_the_flag_off_every_origin_set_is_empty_and_every_closure_empty_past_the_batch(flag_off) -> None:
    for item in ORIGIN:
        assert _origin(flag_off, item) == set(), f"{item}: no origin"
    assert _ancestors(flag_off, "R-P1-S1-titer") == {"AL-P1-S1", "P1-S1"}, "the walk is real: the sample and its aliquot are found, no batch"
    for batch in sorted(BATCHES):
        assert _closure(flag_off, batch) == [], f"{batch}: nothing past the batch"
    assert {t: flag_off.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("harvest", "chromatography_cycle", "pool")} == {"harvest": 0, "chromatography_cycle": 0, "pool": 0}


def test_with_the_flag_off_the_batch_keeps_a_note_of_the_pooled_harvests(flag_off) -> None:
    assert dict(flag_off.execute("SELECT batch_id, downstream_note FROM batch ORDER BY batch_id").fetchall()) == DOWNSTREAM_NOTE


# ---- the as-of read ---------------------------------------------------------------------------------------------------------------------------------------------------------------

def test_the_as_of_read_of_fx10a(derived) -> None:
    """The closure takes $as_of. The origin query has no as-of parameter, so the store as known at AS_OF is made here: the edges not yet available are not in it."""
    assert _closure(derived, "B2", as_of=AS_OF) == _ordered(CLOSURE_B2_AS_OF), "the sec_hmw result and everything of P2 come later"
    derived.execute("DELETE FROM lineage_edge WHERE available_at > ?", [AS_OF])
    assert _origin(derived, "P1-S1") == {"B1", "B2"}
    assert _ancestors(derived, "P2-S1") == set(), "P2-S1 does not exist yet: nothing is drawn from P2 at that time, so it has no ancestor and no origin"
    assert _origin(derived, "P2-S1") == set()


@pytest.mark.parametrize("as_of,reaches_titer", [(datetime(2030, 1, 15, 6, 31, 0), True), (datetime(2030, 1, 15, 6, 30, 59), False)], ids=["at the instant", "one second before"])
def test_the_as_of_boundary_is_at_or_before(derived, as_of: datetime, reaches_titer: bool) -> None:
    """The titer result of P1-S1 has available_at 06:31:00; an edge is read when its available_at is at or before the as-of time."""
    assert ("R-P1-S1-titer" in {d for d, _depth in _closure(derived, "B1", as_of=as_of)}) is reaches_titer


def test_an_edge_with_no_available_at_is_seen_at_every_as_of_time(derived) -> None:
    """With the flag available_at off the edge has none and queries see everything as of now (data_model section 5), the choice of asof_join.sql."""
    _add_edge(derived, "NOSTAMP-1", "B1", "X-NOSTAMP", "harvested_from", available_at="NULL")
    assert _closure(derived, "B1", as_of=datetime(2030, 1, 1, 0, 0, 0)) == [("X-NOSTAMP", 1)], "every stamped edge is later than the as-of time"
