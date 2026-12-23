import type { Renumbered } from "./canonical.ts";
import type { Version } from "./store.ts";

// The versions of one measurement are ordered by the instant of the row stamp, never by the order of arrival (data_model section 7, S2e1; ruled 2026-12-23).

const plain = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Whether `a` is a later version than `b`: the row instant, then the natural key, then the content. */
const later = (a: Version, b: Version): boolean => (a.at - b.at || plain(a.tag, b.tag) || plain(a.content, b.content)) > 0;

/**
 * Put a row into the versions of its measurement (oldest first), above every version that is not later than it and never below the first `fixed` ones.
 * Returns its number, the row it supersedes, and the rows above it, which each move up one.
 */
export const insertVersion = (chain: Version[], row: Version, fixed: number): { version: number; supersedes: string | null; moved: Renumbered[] } => {
  let i = chain.length;
  while (i > fixed && later(chain[i - 1] as Version, row)) i -= 1;
  chain.splice(i, 0, row);
  const moved = chain.slice(i + 1).map((v, k) => ({ canonical_id: v.canonical_id, version: i + 2 + k, supersedes: (chain[i + k] as Version).canonical_id }));
  return { version: i + 1, supersedes: chain[i - 1]?.canonical_id ?? null, moved };
};
