import { describe, expect, it } from "vitest";
import type { Response, SharedHplcReport } from "../protocol.ts";
import { initialSharedHplc, reduceSharedHplc } from "./shared_hplc_state.ts";
import { initial, reduce } from "./state.ts";

// S4 batch 6b (lab_ui.md section 27, item 8): the state of the SC15 request of Results. One request in flight; an answer to another id is not this request's; a new run of the Results screen clears the answer,
// because a result on screen always belongs to the run that made it.

const report: SharedHplcReport = { schema_version: "1", experiment_id: "lab", engine_version: "9.9.9", seeds: [31], n_seeds: 1, min_seeds: 20, meets_min_seeds: false, interval: "x", notes: [], pairs: [], cases: [] };
const answer = (id: number): Extract<Response, { type: "shared_hplc_result" }> => ({ type: "shared_hplc_result", id, report, inputs: [] });

describe("the state of the shared_hplc request", () => {
  it("Given a started request Then it is in flight with the seeds it asked for and no answer", () => {
    const s = reduceSharedHplc(initialSharedHplc, { type: "shared_hplc_started", id: 4, seeds: [31, 32] });
    expect([s.running, s.asked, s.answer, s.problem]).toEqual([4, { seeds: [31, 32] }, null, null]);
  });

  it("Given the answer to the request in flight Then it is kept and the request is over; an answer to another id changes nothing", () => {
    const started = reduceSharedHplc(initialSharedHplc, { type: "shared_hplc_started", id: 4, seeds: [31] });
    expect(reduceSharedHplc(started, answer(9))).toBe(started);
    const done = reduceSharedHplc(started, answer(4));
    expect([done.running, done.answer?.report.seeds]).toEqual([null, [31]]);
  });

  it("Given an error of the request in flight Then it is the problem of the card and the request is over; an error of another id changes nothing", () => {
    const started = reduceSharedHplc(initialSharedHplc, { type: "shared_hplc_started", id: 4, seeds: [31] });
    expect(reduceSharedHplc(started, { type: "error", id: 5, code: "invalid_spec", message: "x" })).toBe(started);
    const failed = reduceSharedHplc(started, { type: "error", id: 4, code: "invalid_spec", message: "this build does not offer the shared-HPLC report" });
    expect([failed.running, failed.problem?.code, failed.problem?.message]).toEqual([null, "invalid_spec", "this build does not offer the shared-HPLC report"]);
  });

  it("Given the page state Then the messages reach the card, an error of its request is not the page's problem, and a new run clears the answer", () => {
    let state = reduce(initial, { type: "shared_hplc_started", id: 4, seeds: [31] });
    state = reduce(state, answer(4));
    expect(state.sharedHplc.answer).not.toBeNull();
    state = reduce(state, { type: "shared_hplc_started", id: 6, seeds: [31] });
    state = reduce(state, { type: "error", id: 6, code: "engine_error", message: "boom" });
    expect([state.problem, state.sharedHplc.problem?.message]).toEqual([null, "boom"]);
    expect(reduce(state, { type: "run_started", id: 7 }).sharedHplc).toEqual(initialSharedHplc);
  });
});
