import { beforeAll, describe, expect, it } from "vitest";
import { runPlant } from "../../engine/src/experiments/assembly/lab/plant.ts";
import type { PlantKept, PlantSpec } from "../../engine/src/experiments/assembly/lab/plant.ts";
import { sampleTruth } from "../../engine/src/experiments/assembly/lab/pick.ts";
import { askQuestions } from "../../engine/src/experiments/assembly/lab/questions.ts";
import type { ScenarioRun } from "../../engine/src/run.ts";
import { labData } from "../../engine/tests/support/lab_data.ts";
import type { ScenePlan } from "../protocol.ts";
import { factsAt, followedIndex, trailOf } from "./trail.ts";
import type { Says } from "./trail.ts";
import { TOUR_SPEC } from "./tour.ts";

// The sentences of the rail against the simulation (docs/design/plant_ui.md section 14.3): the page says which context a record joined from the plan alone (the slot of the card and the events of the vessel); the
// Worker's own verdict of the same question (`askQuestions`, what the truth overlay shows) must agree with it, for every sample the feed-in-gap run drew, in each of the three records. The instants of
// U03-D10-2 are typed from docs/design/single_sample_trace.md.

interface Ran {
  plan: ScenePlan;
  kept: PlantKept;
}
const ran = async (actions: PlantSpec["actions"]): Promise<Ran> => {
  const out = await runPlant(labData(), { ...TOUR_SPEC, actions } as PlantSpec);
  if (!out.ok) throw new Error(out.message);
  return { plan: out.answer.plan as ScenePlan, kept: out.kept };
};
// U02-D07-1 is drawn at 638936 s and measured at 641447 s with nothing in between; a reader who stands at day 7 09:40 (639600 s) adds a feed to its reactor
const FED = "U02-D07-1";
const ADDED = { kind: "add_feed", at: 639600, unit_id: "U02" } as const;

let plan: ScenePlan;
let kept: PlantKept;
let fed: Ran;
beforeAll(async () => {
  ({ plan, kept } = await ran([]));
  fed = await ran([ADDED]);
}, 120_000);

const VERDICT: Record<Says, string> = { own: "correct", before: "correct", same: "correct", after: "wrong", no_offer: "unanswerable", no_row: "-", no_result: "-", pending: "-" };

/** Where the sentence of a record and the verdict of the simulation on the same question differ, over every drawn sample of a run and every record that holds a row of it; and the sentences met on the way. */
const compared = (of: Ran): { wrong: string[]; seen: Says[] } => {
  const run = { events: of.kept.events } as unknown as ScenarioRun;
  const wrong: string[] = [];
  const seen = new Set<Says>();
  for (const [i, s] of of.plan.samples.entries()) {
    const truth = sampleTruth(run, s.id);
    if (truth === null) continue;
    for (const r of factsAt(of.plan, i, of.plan.horizon_s).records) {
      seen.add(r.says);
      const dataset = of.kept.halls.get(r.architecture)?.dataset;
      if (r.says === "no_row" || !dataset) continue;
      const verdict = askQuestions(dataset, truth).answers.process_context.verdict;
      if (VERDICT[r.says] !== verdict) wrong.push(`${s.id} in ${r.architecture}: the rail says ${r.says}, the simulation ${verdict}`);
    }
  }
  return { wrong, seen: [...seen].sort() };
};

describe("the sentences of the rail and the verdicts of the simulation", () => {
  it("Given the end of the feed-in-gap run Then for every drawn sample and every record that holds a row of it the sentence says what the verdict says", () => {
    const { wrong, seen } = compared({ plan, kept });
    expect(wrong).toEqual([]);
    expect(seen).toEqual(["after", "before", "no_offer", "no_row", "own", "same"]); // the run holds every case but a pending one, so none is untested
  });

  it("Given the sample of the trace Then its draw, its hold, its feed and its measurement are the trace's, A and B joined the state after the feed and C the one before it", () => {
    const i = followedIndex(plan, "U03-D10-2") as number;
    const facts = factsAt(plan, i, trailOf(plan, i).whole_s as number);
    expect(facts).toMatchObject({ state: "drawn", drawn_s: 899841, hold_s: 1046, lane_s: 0, measured: { state: "at", t: 901157 }, between: [{ t: 900000, kind: "feed" }] });
    expect(facts.records.map((r) => [r.architecture, r.says])).toEqual([["a_manual", "after"], ["b_lims_lite", "after"], ["c_context", "before"]]);
  });
});

describe("a feed the reader adds (section 15.1)", () => {
  const factsOf = (of: Ran, t: number) => factsAt(of.plan, followedIndex(of.plan, FED) as number, t);

  it("Given a feed added between the draw of the followed sample and its measurement Then the rail lists it from its instant on, and named nothing in between before the action", () => {
    expect(factsOf({ plan, kept }, plan.horizon_s).between).toEqual([]);
    expect(factsOf(fed, 639599).between).toEqual([]);
    expect(factsOf(fed, 639600).between).toEqual([{ t: 639600, kind: "feed" }]);
    expect(factsOf(fed, fed.plan.horizon_s)).toMatchObject({ drawn_s: 638936, measured: { state: "at", t: 641447 }, between: [{ t: 639600, kind: "feed" }] });
  });

  it("Given that feed Then the two records that join by the measurement time now have the state after it and the one that joins by the draw time still has the sample's own", () => {
    const says = (of: Ran) => factsOf(of, of.plan.horizon_s).records.map((r) => [r.architecture, r.says]);
    expect(says({ plan, kept })).toEqual([["a_manual", "same"], ["b_lims_lite", "same"], ["c_context", "own"]]);
    expect(says(fed)).toEqual([["a_manual", "after"], ["b_lims_lite", "after"], ["c_context", "before"]]);
  });

  it("Given the run made again with the feed Then for every drawn sample and every record the sentence still says what the simulation's verdict says", () => {
    expect(compared(fed).wrong).toEqual([]);
  });
});
