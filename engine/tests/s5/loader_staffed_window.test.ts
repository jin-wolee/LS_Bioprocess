import { describe, expect, it } from "vitest";
import { loadScenario } from "../../src/scenario.ts";
import { lookup, patched, rawScenario } from "../support/scenarios.ts";
import type { Json } from "../support/schemas.ts";

// S5 batch 2, review finding 3 (spec 2.3, 4.4, 12.2 rule R5; A201, A030): an analysis run is checked against the windows over its whole occupancy, setup plus service, so a visit longer than every staffed
// window of the roster can never start inside staffing: it would start after the last generated window, outside the roster. The loader refuses such a scenario, naming the analyzer, the visit and the window
// length. Hand-typed after SC10 (data/scenarios/sc10_pool_genealogy.json): the HPLC (AN-2, the group HPLC of hplc_titer_sec) has the titer stage (service 60 s, A028) and the SEC stage (service 180 s, A229)
// with a changeover of 3600 s between the two methods (A030), so its longest visit is the SEC visit, 3600 + 180 = 3780 s; the all-in-one (AN-1) has one short method and no changeover. The roster is 08:00 to
// 18:00 on a weekday (36000 s) and to 14:00 at a weekend (21600 s). The review's case closes both at 09:00: a window of 3600 s, 180 s short of the SEC visit.

const sc10 = (staffed_end_min: number | undefined): Json =>
  staffed_end_min === undefined ? rawScenario("sc10_pool_genealogy") : patched(rawScenario("sc10_pool_genealogy"), { settings: { staffed_end_weekday_min: staffed_end_min, staffed_end_weekend_min: staffed_end_min } });
const refusal = (doc: Json): string => {
  try {
    loadScenario(doc, lookup);
  } catch (e) {
    return (e as Error).message;
  }
  return "accepted";
};

describe("S5 review 3: a visit that fits no staffed window is refused at load", () => {
  it("Given SC10 with both staffed windows closing at 09:00 (3600 s) When it is loaded Then it is refused, naming AN-2, the SEC visit with its 3780 s and the window of 3600 s", () => {
    const m = refusal(sc10(540));
    expect(m).toMatch(/^scenario sc10_pool_genealogy: /);
    expect(m).toMatch(/AN-2/);
    expect(m).toMatch(/sec_purity/);
    expect(m).toMatch(/3780 s/);
    expect(m).toMatch(/3600 s/);
    expect(m).not.toMatch(/AN-1/);
  });

  it("Given SC10 as it is (windows of 36000 s and 21600 s) or with a window of exactly 3780 s (closing at 09:03) Then it is accepted: a visit that just fits is no refusal", () => {
    expect(refusal(sc10(undefined))).toBe("accepted");
    expect(refusal(sc10(543))).toBe("accepted");
  });

  it("Given only the weekend window too short (closing at 09:00) and the weekday window as it is Then it is accepted: the visit fits a staffed window of the roster", () => {
    expect(refusal(patched(rawScenario("sc10_pool_genealogy"), { settings: { staffed_end_weekend_min: 540 } }))).toBe("accepted");
  });
});
