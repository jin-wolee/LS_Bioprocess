import { describe, expect, it } from "vitest";
import type { Response } from "../../../src/protocol.ts";
import { createWorker } from "../../../src/worker/worker.ts";
import type { LabData } from "../../src/experiments/assembly/lab/setup.ts";
import { makeEvalAjv, validates } from "../support/eval_schemas.ts";
import { labData } from "../support/lab_data.ts";
import { POOL_CASES, POOL_SCENARIO, poolData } from "./pool_data.ts";

// S4 batch 6b (docs/design/lab_ui.md section 27, item 8): the Worker's messages for the two reports. `run` on SC10 answers `result` with `pool_genealogy`; `shared_hplc` answers `shared_hplc_result`; a build whose
// data has no SC15 config (the public build, which bundles none of the SC10 files) says so in `ready` and refuses the request. The Worker is driven through createWorker with a recording `post`, as worker.test.ts does.

const ajv = makeEvalAjv();
const spec = { schema_version: "1", scenario: POOL_SCENARIO, settings: {}, architectures: ["a_manual", "c_context"], seeds: [31] };

const session = async (data: LabData) => {
  const posted: Response[] = [];
  const worker = createWorker((m) => posted.push(structuredClone(m)), { data, now: () => performance.now(), fetchReference: async () => undefined });
  await worker.start();
  const ask = async (message: unknown): Promise<Response[]> => {
    const n = posted.length;
    await worker.onMessage(message);
    return posted.slice(n);
  };
  return { posted, ask };
};

describe("the Worker with the pool reports", () => {
  it("Given the data with the SC15 config Then ready names the scenario SC15 runs on and its six cases", async () => {
    const { posted } = await session(poolData());
    const ready = posted.find((m) => m.type === "ready");
    expect(ready?.type === "ready" && ready.pool).toEqual({ scenario: POOL_SCENARIO, cases: [...POOL_CASES] });
  });

  it("Given a run of SC10 Then the result carries the SC10 report and its inputs; a run of another scenario carries none", async () => {
    const { ask } = await session(poolData());
    const sc10 = (await ask({ type: "run", id: 5, spec })).find((m) => m.type === "result");
    if (sc10?.type !== "result") throw new Error(`result expected: ${JSON.stringify(sc10).slice(0, 200)}`);
    expect(validates(ajv, "pool_genealogy_report", sc10.pool_genealogy?.report), JSON.stringify(ajv.errors)).toBe(true);
    expect(sc10.pool_genealogy?.inputs.map((i) => i.ref)).toEqual(["A230", "A231", "A232", "A233", "A234"]);
    const other = (await ask({ type: "run", id: 6, spec: { ...spec, scenario: "sc03_feed_in_gap" } })).find((m) => m.type === "result");
    if (other?.type !== "result") throw new Error("result expected");
    expect(other).not.toHaveProperty("pool_genealogy");
  }, 120_000);

  it("Given a shared_hplc request with a seed Then the answer is shared_hplc_result with the id, the report of the six cases and the inputs of the profile", async () => {
    const { ask } = await session(poolData());
    const [m] = await ask({ type: "shared_hplc", id: 7, seeds: [31] });
    if (m?.type !== "shared_hplc_result") throw new Error(`shared_hplc_result expected: ${JSON.stringify(m).slice(0, 200)}`);
    expect(m.id).toBe(7);
    expect(validates(ajv, "shared_hplc_report", m.report), JSON.stringify(ajv.errors)).toBe(true);
    expect(m.report.cases.map((c) => c.case_id)).toEqual([...POOL_CASES]);
    expect(m.inputs.map((i) => i.ref)).toEqual(["A028", "A229", "A029"]);
  });

  it.each([
    ["seeds that are not a list", { type: "shared_hplc", id: 8, seeds: "31" }, 8],
    ["no seed at all", { type: "shared_hplc", id: 9, seeds: [] }, 9],
    ["no id", { type: "shared_hplc", seeds: [31] }, null],
  ])("Given a shared_hplc request with %s Then the answer is invalid_spec for that id", async (_name, request, id) => {
    const { ask } = await session(poolData());
    const [m] = await ask(request);
    expect(m).toMatchObject({ type: "error", id, code: "invalid_spec" });
  });
});

describe("the Worker of a build that refuses the pool reports", () => {
  it("Given data with no SC15 config Then ready.pool is null and a shared_hplc request is invalid_spec with the build's own sentence, and no result is posted", async () => {
    const { posted, ask } = await session(labData());
    const ready = posted.find((m) => m.type === "ready");
    expect(ready?.type === "ready" && ready.pool).toBeNull();
    const answered = await ask({ type: "shared_hplc", id: 10, seeds: [31] });
    expect(answered).toEqual([{ type: "error", id: 10, code: "invalid_spec", message: "this build does not offer the shared-HPLC report" }]);
  });
});
