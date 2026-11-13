import { describe, expect, it } from "vitest";
import { answerPlantCase } from "../../src/experiments/assembly/lab/plant_case.ts";
import { breakoutData } from "./breakout_data.ts";

// S4 batch 6 (docs/design/lab_ui.md section 27, item 4, last bullet): the plant has no object for a harvest, a pool or a pool result (spec 12.1: the 3D plant gets no downstream area), so a hold on one of
// them is left out of the hall's list and does not stop the plan. FX12p (spec 12.4): the holds downstream of C are one on P1 and one on each of the two pool results, and both pool results are
// re-flagged; C without derivation_links has none of them. So the list of holds of the hall of C is the list of C without the flag, once the downstream ones are left out.

const data = breakoutData();

describe("the pool variant as a plant case", () => {
  it("Given the pool case with C and C without derivation_links Then the plant answers, and the two halls list the same holds", async () => {
    const r = await answerPlantCase(data, { case: "sc12_pool", architectures: ["c_context", "c_context_minus_derivation_links"], seed: 9013, actions: [] });
    if (!r.ok) throw new Error(`refused: ${r.code} ${r.message}`);
    const [c, without] = r.answer.plan.records;
    expect(c?.architecture).toBe("c_context");
    expect(without?.architecture).toBe("c_context_minus_derivation_links");
    expect(c?.holds?.length).toBeGreaterThan(0);
    expect(c?.holds).toEqual(without?.holds);
  }, 120_000);

  it("Given the pool case with A and B Then the plant answers as well", async () => {
    const r = await answerPlantCase(data, { case: "sc12_pool", architectures: ["a_manual", "b_lims_lite"], seed: 9013, actions: [] });
    expect(r.ok).toBe(true);
  }, 120_000);
});
