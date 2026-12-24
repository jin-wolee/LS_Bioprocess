import { describe, expect, it } from "vitest";
import type { Response } from "../../../src/protocol.ts";
import { createPlantWorker } from "../../../src/worker/plant_worker.ts";
import { createChallenges } from "../../src/experiments/assembly/lab/challenges.ts";
import { answerPlantRecord } from "../../src/experiments/assembly/lab/plant_record.ts";
import { answerPlantStart } from "../../src/experiments/assembly/lab/plant_stage.ts";
import { answerPlantTruth, checkTruthPick } from "../../src/experiments/assembly/lab/plant_truth.ts";
import { truthKeyOf } from "../../src/experiments/assembly/lab/truth_key.ts";
import { labData } from "../support/lab_data.ts";
import { SMALL } from "../support/scenarios.ts";

// Bugs B2 and B3 of the sweep of 2026-12-24 (docs/design/plant_ui.md section 5.5, "Refused", "A false check" and "What is compared"): what the Worker holds after an action that did not stand is what it held
// before it. The page says that a request is an action (`acted`); an answer to one whose check is false is not drawn, so it is not kept either: the next action is compared with the run on screen, whose
// cards are still answered. No action of a public scenario makes a false check any more (B1), so the engine's answer is taken as it comes and its check is set to false here. The runs are the small
// default scenario (6 reactors, 8 days), seed 1; U01 is in culture on day 3 at 12:00, 302400 s.

const HALLS = ["a_manual", "b_lims_lite", "c_context"];
const run = { schema_version: "1", scenario: "default", settings: SMALL, architectures: HALLS, seeds: [1] };
const spec = (actions: unknown[] = [], over: object = {}) => ({ run: { ...run, ...over }, seed: 1, actions });
const FEED = { kind: "add_feed", at: 302400, unit_id: "U01" };
const LATER = { kind: "add_feed", at: 306000, unit_id: "U02" };
const NO_UNIT = { kind: "add_feed", at: 302400, unit_id: "U99" };

const data = labData();

/** The plant's part of the Worker with the engine's own functions; the answers of the epochs in `broken` come with `prefix_equal` false. `onPost` sees each message as it is posted. */
const setup = (broken: readonly number[] = [], onPost: (m: Response) => void = () => undefined) => {
  const posted: Response[] = [];
  let calls = 0;
  const worker = createPlantWorker(
    (m) => {
      posted.push(structuredClone(m));
      onPost(m);
    },
    { data, now: () => performance.now(), fetchReference: async () => undefined },
    createChallenges(data),
    (id, code, message) => void posted.push({ type: "error", id, code, message }),
    {
      answerPlantStart: async (...args) => {
        calls += 1;
        const out = await answerPlantStart(...args);
        return out.ok && broken.includes(calls) ? { ...out, answer: { ...out.answer, checks: { prefix_equal: false, truth_equal: null } } } : out;
      },
      answerPlantRecord, answerPlantTruth, checkTruthPick, truthKeyOf,
    },
  );
  const plant = (id: number, epoch: number, s: unknown, acted = false) => worker.plantRun(id, { epoch, spec: s, ...(acted && { acted: true }) });
  const said = (id: number) => posted.filter((m) => "id" in m && m.id === id);
  const answer = (epoch: number) => {
    const m = posted.find((p) => p.type === "plant_ready" && p.epoch === epoch);
    if (m?.type !== "plant_ready") throw new Error(`no plant_ready of epoch ${epoch}`);
    return m;
  };
  const halls = (epoch: number) => posted.flatMap((m) => (m.type === "plant_halls" && m.epoch === epoch ? m.records.map((r) => r.architecture) : []));
  return { posted, worker, plant, said, answer, halls };
};

describe("an action whose check is false leaves nothing in the Worker", () => {
  it("Given such an answer Then the cards and the truth of the run on screen are still answered, and no hall of the dropped run is sent", async () => {
    const { worker, plant, said, halls } = setup([2]);
    await plant(1, 1, spec());
    await plant(2, 2, spec([FEED]), true);
    expect(halls(2)).toEqual([]);
    worker.plantRecord(3, { epoch: 1, architecture: "c_context", sample_id: "U01-D03-1" });
    worker.plantTruth(4, { epoch: 1, pick: { sample_id: "U01-D03-1" } });
    expect(said(3).map((m) => m.type)).toEqual(["plant_record_view"]);
    expect(said(4).map((m) => m.type)).toEqual(["plant_truth_view"]);
  }, 120_000);

  it("Given a sound action after it Then it is compared with the run on screen: it holds, and the view resumes at its own instant", async () => {
    const { plant, answer } = setup([2]);
    await plant(1, 1, spec());
    await plant(2, 2, spec([FEED]), true);
    await plant(3, 3, spec([LATER]), true);
    expect([answer(3).resume_at, answer(3).checks]).toEqual([306000, { prefix_equal: true, truth_equal: null }]);
  }, 120_000);

  it("Given the same action sent again Then the view resumes at its instant and not at the start of the run", async () => {
    const { plant, answer } = setup([2]);
    await plant(1, 1, spec());
    await plant(2, 2, spec([FEED]), true);
    await plant(3, 3, spec([FEED]), true);
    expect(answer(3).resume_at).toBe(302400);
  }, 120_000);

  it("Given a false check of a run the route asked for (no action) Then the page draws it, so the Worker keeps it", async () => {
    const { worker, plant, said, halls } = setup([2]);
    await plant(1, 1, spec());
    await plant(2, 2, spec([FEED]));
    expect(halls(2)).toEqual(["b_lims_lite", "c_context"]);
    worker.plantRecord(3, { epoch: 2, architecture: "c_context", sample_id: "U01-D03-1" });
    expect(said(3).map((m) => m.type)).toEqual(["plant_record_view"]);
  }, 120_000);
});

describe("an action that is refused before the halls of the run on screen are all there", () => {
  it("Given it stopped them Then they follow after the refusal, under the id and the epoch of their own run, each once", async () => {
    let second: Promise<void> | void = undefined;
    const { posted, worker, plant, halls } = setup([], (m) => {
      if (m.type === "plant_ready" && m.epoch === 1) second = worker.plantRun(2, { epoch: 2, spec: spec([NO_UNIT]), acted: true });
    });
    await plant(1, 1, spec());
    await second;
    expect(posted.map((m) => (m.type === "error" ? `error:${m.id}:${m.code}` : m.type === "plant_halls" ? `halls:${m.id}` : m.type))).toEqual(["plant_ready", "error:2:refused", "halls:1", "halls:1"]);
    expect(halls(1)).toEqual(["b_lims_lite", "c_context"]);
  }, 120_000);
});

describe("only the same run is compared", () => {
  it("Given an action on the run on screen and then another scenario, asked for as the tour asks Then there is no check to make and the view starts from the start", async () => {
    const { plant, answer } = setup();
    await plant(1, 1, spec());
    await plant(2, 2, spec([FEED]), true);
    await plant(3, 3, spec([], { scenario: "sc03_feed_in_gap" }), true);
    expect([answer(3).resume_at, answer(3).checks]).toEqual([0, { prefix_equal: null, truth_equal: null }]);
  }, 120_000);

  it("Given the same run with its keys in another order Then it is the same run", async () => {
    const { plant, answer } = setup();
    await plant(1, 1, spec());
    const turned = Object.fromEntries(Object.entries(run).reverse());
    await plant(2, 2, { actions: [FEED], seed: 1, run: turned }, true);
    expect([answer(2).resume_at, answer(2).checks.prefix_equal]).toEqual([302400, true]);
  }, 120_000);
});
