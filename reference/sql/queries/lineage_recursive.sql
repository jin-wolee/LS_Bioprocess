-- Card B2: all ancestors of an item through lineage_edge, one row per distinct ancestor at its minimum depth, safe against cycles.
-- Written by AI under ADR-0022, clean-room from the specification (data_model sections 12 and 13); the author did not write it.
-- Acceptance: tests/user_track/test_queries.py. Standard SQL (WITH RECURSIVE) with named parameters.
--
-- Parameters:  $root_id (the item), $max_depth (how many edges to walk back at most).
-- Output:      ancestor_id, depth ordered by depth, ancestor_id. The root is never its own ancestor, even when a cycle leads back to it.
--
-- Decisions that are not obvious, and what was rejected:
-- 1. Edges point in the direction of derivation (from_item_id derives to_item_id), so the ancestors of the root are found by walking the
--    edges backwards: from the edges that END at the root, to the edges that end at what those start from. The relation is ignored.
-- 2. The walk is breadth first, one level per round, and every round keeps the triple (ancestor_id, ancestor_kind, depth). UNION (not UNION ALL)
--    drops a triple that an earlier round already made. A diamond (P1 reached through P1a and P1b) therefore produces P1 once per depth it is found at,
--    not once per path, and the final GROUP BY keeps the minimum depth. Rejected: carrying the whole path in an array or a string to
--    spot a cycle (the number of paths grows with every diamond, and arrays are not in the portable subset of the schema).
-- 3. Termination does not rest on the data being acyclic (K10 forbids a cycle, the schema cannot, so the recorded world can hold one).
--    The depth cap does it: a round only runs while depth < $max_depth, and the triples (ancestor, kind, depth) are finite, so the recursion
--    ends after at most $max_depth rounds on any graph. The price is that a huge cap on a cyclic graph runs that many rounds; the
--    answer stays correct, because a repeated node only comes back at a larger depth and MIN(depth) ignores it.
-- 4. The root is removed after the walk, not during it: a cycle that returns to the root makes the root appear at depth k, and it is
--    dropped by the last WHERE; the walk may go on through it, which cannot create an ancestor that was not already reachable.
-- 5. The kind travels with the id (S5 review, row 9). An id alone does not name an item: a pool R9 beside a result R9 made a join on the id alone take
--    the ancestors of the result for the pool, and so the origin set of a pool sample held batches that were not its own. The same reasoning and the same
--    limits as item 8 of lineage_descendants.sql, walked backward: the walk keeps the kind of the item it stands on, taken from the from_kind of the edge
--    that led there, and a step takes the edges whose to_item_id equals the id AND whose to_kind equals that kind. A NULL kind means "not stored" and
--    matches any kind, so a store without kinds (the hand fixture of this card) is walked as before and has no protection. The root is given by $root_id
--    alone: its first step takes every edge that ends at that id whatever its to_kind, and an ancestor that has the root's id is dropped by that id.
--    The output stays ancestor_id, depth. Rejected: a $root_kind parameter and an ancestor_kind column, which change the contract of the acceptance tests.

WITH RECURSIVE walk(ancestor_id, ancestor_kind, depth) AS (
  SELECT from_item_id, from_kind, 1
  FROM lineage_edge
  WHERE to_item_id = $root_id
  UNION
  SELECT e.from_item_id, e.from_kind, w.depth + 1
  FROM walk w
  JOIN lineage_edge e
    ON e.to_item_id = w.ancestor_id
   AND (e.to_kind IS NULL OR w.ancestor_kind IS NULL OR e.to_kind = w.ancestor_kind)
  WHERE w.depth < $max_depth
)
SELECT ancestor_id, MIN(depth) AS depth
FROM walk
WHERE ancestor_id <> $root_id
GROUP BY ancestor_id
ORDER BY depth, ancestor_id
