import { describe, expect, it } from "vitest";
import { loadProfile } from "../../src/profiles.ts";
import type { Profile } from "../../src/profiles.ts";
import { lookup } from "../support/scenarios.ts";

// S4 batch 7b1, review finding SA-F1 (spec 12.2 rule R5): two stages of one group are one instrument with two methods, and a visit names its stage by group and method (the lookup of measure.ts). Two stages of
// one group with the same method_id, or with none, cannot be told apart by a visit: the second would be measured as the first, whatever its analytes. The profile loader refuses them. Expected messages are
// typed from the finding: they name the profile, the group and both stages (by position and analytes).

const hts = (): Profile => structuredClone(lookup("analyzer", "hplc_titer_sec")) as Profile;
const refusal = (doc: Profile): string => {
  try {
    loadProfile(doc, "analyzer");
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("SA-F1: a profile whose two stages of one group a visit cannot tell apart is refused", () => {
  it("Given hplc_titer_sec with both HPLC stages on the method protein_a_titer When it is loaded Then it is refused, naming the profile, the group, both stages and the method", () => {
    const doc = hts();
    (doc.route as NonNullable<Profile["route"]>)[1]!.method_id = "protein_a_titer";
    const message = refusal(doc);
    expect(message).toMatch(/profile hplc_titer_sec/);
    expect(message).toMatch(/group HPLC/);
    expect(message).toMatch(/stage 1 \(titer\) and stage 2 \(sec_hmw\)/);
    expect(message).toMatch(/protein_a_titer/);
    expect(message).toMatch(/cannot tell apart/);
  });

  it("Given hplc_titer_sec with no method_id on either HPLC stage When it is loaded Then it is refused with the same names, saying that neither stage names a method", () => {
    const doc = hts();
    for (const stage of doc.route as NonNullable<Profile["route"]>) delete stage.method_id;
    const message = refusal(doc);
    expect(message).toMatch(/profile hplc_titer_sec/);
    expect(message).toMatch(/group HPLC/);
    expect(message).toMatch(/stage 1 \(titer\) and stage 2 \(sec_hmw\)/);
    expect(message).toMatch(/no method_id/);
  });

  it("Given the analyzer profiles of the repository Then every one loads: stages of different groups need no method, and hplc_titer_sec names two methods", () => {
    for (const id of ["allinone_atline", "hplc", "hplc_titer_sec", "split_cellcounter_metabolite"]) expect(refusal(lookup("analyzer", id) as Profile), id).toBe("accepted");
  });
});
