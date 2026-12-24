import { beforeAll, describe, expect, it } from "vitest";
import { createChallenges } from "../../src/experiments/assembly/lab/challenges.ts";
import { runPlant, truthOf } from "../../src/experiments/assembly/lab/plant.ts";
import type { PlantKept, PlantSpec } from "../../src/experiments/assembly/lab/plant.ts";
import { answerPlantTruth, checkTruthPick } from "../../src/experiments/assembly/lab/plant_truth.ts";
import type { TruthOverlay } from "../../src/experiments/assembly/lab/plant_truth.ts";
import { stateAt } from "../../src/process.ts";
import type { ScenarioRun } from "../../src/run.ts";
import { labData } from "../support/lab_data.ts";
import { SMALL } from "../support/scenarios.ts";

// The fourth pick of the truth overlay, `{ reactor_of: "<sample id>" }` (docs/design/plant_ui.md section 15.2): what the reactor held at the draw of a sample and when its first run started. The value at the draw is
// the truth log's own; the value at the run is the one the process model stored at its last step at or before that second. The instants of U03-D10-2 are typed from docs/design/single_sample_trace.md (drawn at
// 899841 s, its reactor fed at 900000 s, its run from 900887 s) and those of U02-D07-1 from the plan of the same run (drawn at 638936 s, its run from 640672 s, nothing in between).

const run = { schema_version: "1" as const, scenario: "sc03_feed_in_gap", settings: {}, architectures: ["a_manual"], seeds: [1] };
const spec = (actions: unknown[] = []): PlantSpec => ({ run, seed: 1, actions }) as unknown as PlantSpec;
const data = labData();
const challenges = createChallenges(data);
type Reactor = Extract<TruthOverlay, { kind: "reactor" }>;

let kept: PlantKept;
let fed: PlantKept;
let truth: ScenarioRun;
beforeAll(async () => {
  const [a, b] = [await runPlant(data, spec()), await runPlant(data, spec([{ kind: "add_feed", at: 639600, unit_id: "U02" }]))];
  const made = truthOf(data, spec());
  if (!a.ok || !b.ok || !made.ok) throw new Error("the runs were refused");
  kept = a.kept;
  fed = b.kept;
  truth = made.truth.run;
}, 120_000);

const reactor = (of: PlantKept, id: string): Reactor => {
  const out = answerPlantTruth(of, challenges, { reactor_of: id });
  if (!out.ok || out.view.kind !== "reactor") throw new Error(`reactor expected, got ${JSON.stringify(out).slice(0, 200)}`);
  return out.view;
};
const value = (view: Reactor, analyte: string) => view.values.find((v) => v.analyte === analyte) as Reactor["values"][number];

describe("the reactor of a sample at its draw and at its run", () => {
  it("Given a sample Then one value for each analyte it was measured for, in the order of the panel, each with its UCUM unit", () => {
    const view = reactor(kept, "U03-D10-2");
    expect(view.sample_id).toBe("U03-D10-2");
    expect(view.values.map((v) => [v.analyte, v.unit])).toEqual([["vcd", "10*6/mL"], ["viability", "%"], ["glucose", "g/L"], ["lactate", "g/L"], ["glutamine", "mmol/L"], ["ph", "[pH]"]]);
  });

  it("Given every drawn sample Then the value at the draw is the truth log's, and the value at the run is the model's own state less than one step (60 s) before the run", () => {
    const drawn = kept.events.flatMap((e) => (e.type === "sample_drawn" ? [e] : []));
    const off: string[] = [];
    for (const d of drawn) {
      const start = kept.events.find((e) => e.type === "run_started" && e.request_id === d.sample_id)?.t;
      const { values } = reactor(kept, d.sample_id);
      if (start === undefined) {
        expect(values, d.sample_id).toEqual([]);
        continue;
      }
      // every scheduled moment of the lab sits on a whole minute (A200), so the last step is the whole minute at or before the run
      const step = stateAt(truth.process, d.unit_id, Math.floor(start / 60) * 60);
      for (const v of values) {
        if (v.at_draw !== d.true_state[v.analyte]) off.push(`${d.sample_id} ${v.analyte} at the draw`);
        if (Math.abs(v.at_run - step[v.analyte as keyof typeof step]) > 1e-9) off.push(`${d.sample_id} ${v.analyte} at the run`);
      }
    }
    expect(drawn.length).toBe(394);
    expect(off).toEqual([]);
  });

  it("Given a feed between the draw and the run Then the glucose rose; given nothing in between Then it fell by what the cells used; given a feed the reader adds there Then it rose", () => {
    const [fedByRule, quiet, fedByReader] = [reactor(kept, "U03-D10-2"), reactor(kept, "U02-D07-1"), reactor(fed, "U02-D07-1")].map((v) => value(v, "glucose"));
    expect(fedByRule?.at_run).toBeGreaterThan(fedByRule?.at_draw as number);
    expect(quiet?.at_run).toBeLessThan(quiet?.at_draw as number);
    expect(fedByReader?.at_draw).toBe(quiet?.at_draw);
    expect(fedByReader?.at_run).toBeGreaterThan(quiet?.at_draw as number);
  });
});

describe("the request is checked", () => {
  it("Given the id of a sample Then the pick is accepted; given no string or another key beside it Then it is refused as invalid", () => {
    expect(checkTruthPick({ reactor_of: "U03-D10-2" })).toEqual({ ok: true, pick: { reactor_of: "U03-D10-2" } });
    for (const pick of [{ reactor_of: 3 }, { reactor_of: "U03-D10-2", halls: true }, { reactor_of: "U03-D10-2", sample_id: "U03-D10-2" }]) expect(checkTruthPick(pick).ok).toBe(false);
  });

  it("Given a sample the run did not draw Then it is refused as unknown_target", () => {
    expect(answerPlantTruth(kept, challenges, { reactor_of: "U99-D99-9" })).toMatchObject({ ok: false, code: "refused", reason: "unknown_target" });
  });

  it("Given a challenge open on the run of the plan Then the pick is locked, as every pick of the overlay is; once it is revealed it is answered", async () => {
    const small = { ...run, scenario: "default", settings: SMALL };
    const plant = await runPlant(data, { run: small, seed: 41, actions: [] } as unknown as PlantSpec);
    if (!plant.ok) throw new Error("refused");
    const own = createChallenges(data);
    const drawn = plant.kept.events.find((e) => e.type === "sample_drawn");
    if (drawn?.type !== "sample_drawn") throw new Error("the small run drew no sample");
    const pick = { reactor_of: drawn.sample_id };
    const started = own.start({ variant: "sample", spec: { ...small, architectures: [], seeds: [41] }, seed: 41, shown: "a_manual" });
    if (!started.ok) throw new Error(started.message);
    expect(answerPlantTruth(plant.kept, own, pick)).toMatchObject({ ok: false, code: "locked" });
    own.finish(started.challenge, null);
    expect(answerPlantTruth(plant.kept, own, pick).ok).toBe(true);
  }, 120_000);
});
