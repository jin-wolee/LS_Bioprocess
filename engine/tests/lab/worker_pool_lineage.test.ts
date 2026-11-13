import { describe, expect, it } from "vitest";
import type { Response } from "../../../src/protocol.ts";
import { createWorker } from "../../../src/worker/worker.ts";
import { labData } from "../support/lab_data.ts";

// S4 batch 6 (docs/design/lab_ui.md section 27, item 2, last bullet): the `lineage` answer for a pool sample carries the inputs its figures rest on, so that the result block of the screen prints them with their
// ledger ids (invariant 3). Expected values are typed from data/scenarios/sc10_pool_genealogy.json: the pool truth map is 20 g/L (A230) and 1.3 % (A231), the cycle plan has two cycles for each of the four
// units (8), the pooling plan three pools, and the pool sample is drawn 30 min after its pool is formed (A234). A routine sample's answer has no `inputs` (it is what it was).

const spec = (scenario: string) => ({ schema_version: "1", scenario, settings: {}, architectures: ["a_manual", "c_context"], seeds: [1] });
const ask = async (message: unknown): Promise<Response> => {
  const posted: Response[] = [];
  const worker = createWorker((m) => posted.push(structuredClone(m)), { data: labData(), now: () => performance.now(), fetchReference: async () => undefined });
  await worker.start();
  const n = posted.length;
  await worker.onMessage(message);
  return posted.slice(n).find((m) => m.type === "lineage" || m.type === "error") as Response;
};

describe("the lineage message of a pool sample", () => {
  it("Given the pool pick on SC10 Then the view is of P1-S1 and the message carries the five inputs of the pool block with their ledger ids", async () => {
    const m = await ask({ type: "lineage", id: 5, spec: spec("sc10_pool_genealogy"), seed: 1, pick: { rule: "pool" } });
    if (m.type !== "lineage") throw new Error(`lineage expected, got ${JSON.stringify(m).slice(0, 200)}`);
    expect(m.view.sample.sample_id).toBe("P1-S1");
    expect(m.inputs).toEqual([
      { name: "pool_titer_g_per_l", value: 20, unit: "g/L", ref: "A230" },
      { name: "pool_sec_hmw_pct", value: 1.3, unit: "%", ref: "A231" },
      { name: "cycles_in_plan", value: 8, unit: "cycles", ref: "A232" },
      { name: "pools_in_plan", value: 3, unit: "pools", ref: "A233" },
      { name: "pool_sample_delay", value: 30, unit: "min", ref: "A234" },
    ]);
  }, 60_000);

  it("Given a routine sample Then the message has no inputs, as before", async () => {
    const m = await ask({ type: "lineage", id: 6, spec: spec("sc03_feed_in_gap"), seed: 1, pick: { rule: "sc3" } });
    if (m.type !== "lineage") throw new Error("lineage expected");
    expect(m).not.toHaveProperty("inputs");
  }, 60_000);

  it("Given the pool pick on a scenario with no pool sample Then the answer is invalid_spec and says so", async () => {
    const m = await ask({ type: "lineage", id: 7, spec: spec("sc03_feed_in_gap"), seed: 1, pick: { rule: "pool" } });
    expect(m).toMatchObject({ type: "error", id: 7, code: "invalid_spec" });
    expect(m.type === "error" ? m.message : "").toMatch(/pool sample/);
  }, 60_000);
});
