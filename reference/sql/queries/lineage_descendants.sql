-- S4 batch 4: the forward closure of an item through lineage_edge, one row per distinct descendant at its minimum depth, safe against cycles.
-- Written by AI under ADR-0022, clean-room from the specification (data_model sections 12, 15.4 and 17; simulation_spec section 12, rule R9 and fixture FX10a);
-- the author did not write it, and no engine source was read.
-- Acceptance: tests/user_track/test_pool_genealogy.py. Standard SQL (WITH RECURSIVE) with named parameters. The forward counterpart of lineage_recursive.sql.
--
-- Parameters:  $root_id (the item, for example a batch), $max_depth (how many edges to walk forward at most),
--              $as_of (timestamp or NULL; NULL reads every edge, otherwise only the edges known at or before it).
-- Output:      descendant_id, depth ordered by depth, descendant_id. The root is never its own descendant, even when a cycle leads back to it.
--              Items of any kind come back (harvest, cycle, pool, sample, aliquot, result); a caller that wants one kind joins the table of that kind.
--
-- Decisions that are not obvious, and what was rejected:
-- 1. Edges point in the direction of derivation (from_item_id derives to_item_id), so the descendants of the root are found by walking the edges
--    forwards: from the edges that START at the root, to the edges that start at what those end at. The walk never goes backward (rule R9): a pool that
--    merges an affected batch with a clean one is reached, and the clean batch is not implicated by it, because nothing leads from the pool back to it.
-- 2. The relation is NOT ignored here, unlike in lineage_recursive.sql. R9 says the reader names two relation sets and never reads an edge of one as
--    the other. consumed_in, seeded_from and used_in are the lot and equipment set, the one-hop step of direction 3 (section 15.4); walked forward
--    from a lot or an equipment item they lead to batches, and then "no closure holds a batch" (FX10a) would stop being true. The walk takes the four
--    derivation relations of section 17 (harvested_from, split_into, pooled_into, drawn_as) and three more, each for a reason in the text of R9:
--      aliquot_of, measured_in  a pool sample reaches its results (R9, "then from a pool sample to its request and every version of its results"). The
--                               recorded tables of the engine do that by key; the SQL fixtures carry both relations as edges (clarification C50), so the
--                               SQL form joins on them and its closure also holds the aliquot of a pool sample, one step before the results.
--      superseded_by            "every version of its results": a version that supersedes one the walk reached is reached one step after it.
--    Rejected: rerun_of (section 15.4 lists it) because no walked relation ends in a run, so the walk can never reach the run it starts from; add it
--    when an edge ends in a run. Rejected: a parameter that lists the relations (nothing needs a second list, YAGNI).
-- 3. The flag derivation_links is not read. With it off the four derivation relations have no edge, so the closure of a batch is empty by itself
--    ("every closure empty past the batch"), and nothing here needs to know why.
-- 4. As-of: an edge is read when its available_at is at or before $as_of (the boundary is <=, as in asof_join.sql), and the filter is applied to the edges
--    BEFORE the walk, so an edge not known yet cuts the path and an item that only that edge leads to is not returned. An edge with no available_at (the
--    flag available_at is off, section 5: "queries see everything as of now") is read at every as-of time, the choice of asof_join.sql made visible
--    instead of hidden. occurred_at is valid time and is not used: when the edge was true in the lab is not when it was known. A NULL $as_of reads all edges.
-- 5. The walk is breadth first, one level per round, and every round keeps the pair (descendant_id, depth). UNION (not UNION ALL) drops a pair that an
--    earlier round already made. A pool reached through two cycles (P1 through C-B1-1 and C-B1-2) therefore produces one pair per depth it is found at,
--    not one per path, and the final GROUP BY keeps the minimum depth. Rejected: carrying the whole path in an array or a string to spot a cycle (the
--    number of paths grows with every merge, and arrays are not in the portable subset of the schema).
-- 6. Termination does not rest on the data being acyclic (K10 forbids a cycle, the schema cannot, so the recorded world can hold one). The depth cap does
--    it, with the same reasoning as lineage_recursive.sql: a round only runs while depth < $max_depth, and the pairs (descendant, depth) are finite, so
--    the recursion ends after at most $max_depth rounds on any graph. The price is that a huge cap on a cyclic graph runs that many rounds; the answer
--    stays correct, because a repeated node only comes back at a larger depth and MIN(depth) ignores it.
-- 7. The root is removed after the walk, not during it: a cycle that returns to the root makes the root appear at depth k, and it is dropped by the last
--    WHERE; the walk may go on through it, which cannot create a descendant that was not already reachable.

WITH RECURSIVE known_edge(from_item_id, to_item_id) AS (
  SELECT from_item_id, to_item_id
  FROM lineage_edge
  WHERE relation IN ('harvested_from', 'split_into', 'pooled_into', 'drawn_as', 'aliquot_of', 'measured_in', 'superseded_by')
    AND ($as_of IS NULL OR available_at IS NULL OR available_at <= $as_of)
),
walk(descendant_id, depth) AS (
  SELECT to_item_id, 1
  FROM known_edge
  WHERE from_item_id = $root_id
  UNION
  SELECT e.to_item_id, w.depth + 1
  FROM walk w
  JOIN known_edge e ON e.from_item_id = w.descendant_id
  WHERE w.depth < $max_depth
)
SELECT descendant_id, MIN(depth) AS depth
FROM walk
WHERE descendant_id <> $root_id
GROUP BY descendant_id
ORDER BY depth, descendant_id
