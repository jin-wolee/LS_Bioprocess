import { describe, expect, it } from "vitest";
import { enPool } from "./en_pool.ts";
import { koPool } from "./ko_pool.ts";
import { enResults } from "./en_results.ts";
import { koResults } from "./ko_results.ts";
import { enSetup } from "./en_setup.ts";
import { koSetup } from "./ko_setup.ts";

// S4 batch 6b (lab_ui.md section 27, item 8, "Texts"): the texts of the SC10 and SC15 tables, in both languages with the same keys and placeholders, no digit, no id and no word that ranks (section 10). The refusal
// notice of a build that does not offer them is in the base dictionaries (Results and Setup), because it is shown exactly when the dictionary of the tables is not there.

const holders = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
const RANKING = /\b(rank(?:s|ed|ing)?|best|better|worse|worst|win(?:s|ner|ning)?|outperform(?:s|ed)?|superior|inferior|leaderboard)\b/i;

describe("the texts of the pool tables", () => {
  it("Given the two dictionaries Then they have the same keys, and the English one is not empty", () => {
    expect(Object.keys(koPool).sort()).toEqual(Object.keys(enPool).sort());
    expect(Object.keys(enPool).length).toBeGreaterThan(20);
  });

  it.each(Object.keys(enPool))("%s: both languages have it, with the same {placeholders}, no digit, no ledger id and no word that ranks", (key) => {
    const [e, k] = [(enPool as Record<string, string>)[key] as string, (koPool as Record<string, string>)[key] as string];
    expect(k.trim().length).toBeGreaterThan(0);
    expect(holders(k)).toEqual(holders(e));
    expect(`${e}${k}`).not.toMatch(/\d|\b[AS]\d{3}\b/);
    expect(e).not.toMatch(RANKING);
  });

  it("Given the metrics of the two reports Then each has a name in the dictionary: the five shares and the count of SC10, and what SC15 measures", () => {
    for (const path of ["exact", "shares.no_origin", "shares.extra_origin", "shares.partial", "shares.result_missing", "after_horizon"]) expect(enPool, path).toHaveProperty(`pool.metric.${path}`);
    for (const path of ["started", "median_s", "p90_s"]) expect(enPool, path).toHaveProperty(`hplc.metric.hold_time.${path}`);
    for (const path of ["changeovers", "setup_share"]) expect(enPool, path).toHaveProperty(`hplc.metric.${path}`);
  });
});

describe("the refusal notice of a build that does not offer the pool tables", () => {
  it("Given the base dictionaries Then the notice is in both languages and in the base (not in the dictionary a refusing build leaves out), with no digit and no id", () => {
    for (const [e, k] of [[enResults, koResults], [enSetup, koSetup]] as const) {
      const key = "pool.refused.text";
      if (!(key in e)) continue;
      expect((k as Record<string, string>)[key]).toBeTruthy();
      expect(`${(e as Record<string, string>)[key]}${(k as Record<string, string>)[key]}`).not.toMatch(/\d|\b[AS]\d{3}\b/);
    }
    expect("pool.refused.text" in enResults || "pool.refused.text" in enSetup).toBe(true);
    expect("pool.refused.text" in enPool).toBe(false);
  });
});
