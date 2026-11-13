import { describe, expect, it } from "vitest";
import { enLineage } from "../i18n/en_lineage.ts";
import { koLineage } from "../i18n/ko_lineage.ts";

// S4 batch 6 (lab_ui.md section 27, items 2 and 5): the texts of the lineage of a pool sample, in both languages, with the same placeholders and no digit, id or word that ranks (section 10).
const KEYS = ["lineage.pick.pool", "lineage.pick.pool.note", "lineage.picked.pool_rule", "lineage.q.origin", "lineage.truth.origin", "lineage.truth.unit.none", "lineage.inputs.heading", "lineage.inputs.lead"] as const;

describe("the texts of the lineage of a pool sample", () => {
  it.each(KEYS)("Given %s Then both languages have it, with the same placeholders, no digit and no id", (key) => {
    const [e, k] = [(enLineage as Record<string, string>)[key], (koLineage as Record<string, string>)[key]];
    expect(e, `en ${key}`).toBeTruthy();
    expect(k, `ko ${key}`).toBeTruthy();
    const holders = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
    expect(holders(k as string)).toEqual(holders(e as string));
    expect(`${e}${k}`).not.toMatch(/\d|[AS]\d{3}/);
    expect(e).not.toMatch(/\b(rank|best|better|worse|winner|score)\b/i);
  });
});
