import { describe, expect, it } from "vitest";
import type { PlantAction, Response } from "../../../src/protocol.ts";
import { initial, reduce } from "../../../src/ui/state.ts";
import type { State } from "../../../src/ui/state.ts";
import { createWorker } from "../../../src/worker/worker.ts";
import { labData } from "../support/lab_data.ts";

// Audit N-01 (2026-11-13): the challenge lock reached the plant's truth overlay through `action_truth_key` (worker_truth_lock_ui.test.ts) but not a Lineage view held on screen. The view of a sample
// opened from a plant that carries an operator action is made from the run the actions make; its `key` is that of the run with the actions stripped (lab_ui.md section 4, rule 2), so a challenge
// whose truth equals the action-made run (SC5 is the default scenario plus an AN-1 outage at 12030 min for 240 min, the case of challenge_lock_actions.test.ts) answered with another key and the page
// kept the view. The Worker now also names the key of the truth the actions make, and the page empties a view when the challenge's key matches either.

const settings = { reactor_count: 6, bay_size: 6, cohort_size: 6, horizon_days: 10, production_days: 9 };
const base = { schema_version: "1" as const, scenario: "default", settings, architectures: ["a_manual"], seeds: [41] };
const sc5 = { ...base, scenario: "sc05_one_analyzer_down" };
const outage: PlantAction = { kind: "analyzer_down", at: 0, analyzer: "AN-1", from: 12030 * 60, length_min: 240 };
const SAMPLE = "U01-D03-1";

const post = async (actions: PlantAction[]) => {
  const posted: Response[] = [];
  const worker = createWorker((message) => posted.push(structuredClone(message)), { data: labData(), now: () => performance.now(), fetchReference: async () => undefined });
  const asked = { scenario: base.scenario, seed: 41, architectures: base.architectures };
  let state: State = reduce(initial, { type: "lineage_started", id: 1, asked });
  await worker.onMessage({ type: "lineage", id: 1, spec: base, seed: 41, pick: { sample_id: SAMPLE }, actions });
  const lineage = posted.find((m) => m.type === "lineage");
  if (!lineage || lineage.type !== "lineage") throw new Error(`lineage missing: ${JSON.stringify(posted)}`);
  state = reduce(state, lineage);
  await worker.onMessage({ type: "challenge_start", id: 2, variant: "sample", spec: sc5, seed: 41, shown: "a_manual" });
  const challenge = posted.find((m) => m.type === "challenge_ready");
  if (!challenge || challenge.type !== "challenge_ready") throw new Error(`challenge missing: ${JSON.stringify(posted)}`);
  state = reduce(state, { type: "challenge_starting", id: 2, meta: { variant: "sample", scenario: sc5.scenario, seed: 41, shown: "a_manual" } });
  return { lineage, challenge, state, started: reduce(state, challenge) };
};

describe("SC5: a Lineage view made from action-equivalent truth locks through Worker and UI", () => {
  it("Given the default scenario with the SC5 outage as an action and its view on screen When a challenge opens on SC5 Then the view is emptied", async () => {
    const { lineage, challenge, state, started } = await post([outage]);
    expect(lineage.key).not.toBe(challenge.key);
    expect(lineage.action_truth_key).toBe(challenge.key);
    expect(state.lineage.answer?.view).toEqual(lineage.view);
    expect(started.lineage.answer).toBeNull();
    expect(started.lineage.problem).toBeNull();
    expect(started.challenge.active?.challenge).toBe(challenge.challenge);
  }, 60_000);

  it("Given the same view When a challenge opens on the default scenario without actions Then the base key still empties it", async () => {
    const posted: Response[] = [];
    const worker = createWorker((message) => posted.push(structuredClone(message)), { data: labData(), now: () => performance.now(), fetchReference: async () => undefined });
    await worker.onMessage({ type: "lineage", id: 1, spec: base, seed: 41, pick: { sample_id: SAMPLE }, actions: [outage] });
    await worker.onMessage({ type: "challenge_start", id: 2, variant: "sample", spec: base, seed: 41, shown: "a_manual" });
    const lineage = posted.find((m) => m.type === "lineage");
    const challenge = posted.find((m) => m.type === "challenge_ready");
    if (lineage?.type !== "lineage" || challenge?.type !== "challenge_ready") throw new Error(`missing: ${JSON.stringify(posted)}`);
    expect(lineage.key).toBe(challenge.key);
    const asked = { scenario: base.scenario, seed: 41, architectures: base.architectures };
    const held = [{ type: "lineage_started" as const, id: 1, asked }, lineage, { type: "challenge_starting" as const, id: 2, meta: { variant: "sample" as const, scenario: base.scenario, seed: 41, shown: "a_manual" } }, challenge].reduce(reduce, initial);
    expect(held.lineage.answer).toBeNull();
  }, 60_000);
});

describe("SC5 control: a Lineage view made from other truth is kept", () => {
  it("Given the default scenario with an AN-2 outage as an action and its view on screen When a challenge opens on SC5 Then the view stays", async () => {
    const { lineage, challenge, state, started } = await post([{ ...outage, analyzer: "AN-2" }]);
    expect(lineage.action_truth_key).toBeDefined();
    expect(lineage.action_truth_key).not.toBe(challenge.key);
    expect(started.lineage.answer).toEqual(state.lineage.answer);
  }, 60_000);

  it("Given a view asked with no actions Then the answer carries no action key", async () => {
    const posted: Response[] = [];
    const worker = createWorker((message) => posted.push(structuredClone(message)), { data: labData(), now: () => performance.now(), fetchReference: async () => undefined });
    await worker.onMessage({ type: "lineage", id: 1, spec: base, seed: 41, pick: { sample_id: SAMPLE } });
    await worker.onMessage({ type: "lineage", id: 2, spec: base, seed: 41, pick: { sample_id: SAMPLE }, actions: [] });
    const answers = posted.filter((m) => m.type === "lineage");
    expect(answers).toHaveLength(2);
    for (const answer of answers) expect(answer).not.toHaveProperty("action_truth_key");
  }, 60_000);
});
