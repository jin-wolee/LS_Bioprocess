import type { Event } from "../../../generated/event.schema";
import { ANALYTE_UNITS } from "../../../export/columns.ts";
import type { Reactor } from "../../../process.ts";
import type { ScenarioRun } from "../../../run.ts";

// What a reactor held at the draw of a sample and when the first run of the sample started (docs/design/plant_ui.md section 15.2), for the pick `{ reactor_of }` of `plant_truth`. Both are values the truth run has
// already made: the one at the draw stands in the truth log (`sample_drawn.true_state`), the one at the run is the state the process model stored at its last step (or split of a step) at or before that second, and
// for the pH, which the model keeps apart, the last tick of the true series of its sensor. Nothing is integrated here.

/** The true state of a reactor by analyte. */
export type ReactorState = Readonly<Record<string, number>>;

/** One analyte of the answer: the reactor's value at the draw of the sample and when its first run started. */
export interface ReactorValue {
  analyte: string;
  /** Its UCUM code (data_model.md section 9). */
  unit: string;
  at_draw: number;
  at_run: number;
}

/** The place in a series of steps of `step_s` from `t0_s` of the last one at or before `t`; a series that has ended keeps its last. */
const lastAt = (t0_s: number, step_s: number, n: number, t: number): number => Math.min(Math.floor((t - t0_s) / step_s), n - 1);

const storedAt = (run: ScenarioRun, r: Reactor, t: number): ReactorState => {
  const k = lastAt(r.inoculated_s, r.step_s, r.n, t);
  const split = r.splits.findLast((s) => s.t > r.inoculated_s + k * r.step_s && s.t <= t)?.state;
  const [x, d, g, q, l, p] = split ? [split.x, split.d, split.g, split.q, split.l, split.p] : ([r.x[k], r.d[k], r.g[k], r.q[k], r.l[k], r.p[k]] as [number, number, number, number, number, number]);
  const probe = run.sensors.find((s) => s.unit_id === r.unit_id && s.signal === "pH");
  const ph = probe?.truth[lastAt(probe.t0_s, probe.cadence_s, probe.n, t)];
  return { vcd: x, viability: (100 * x) / (x + d), glucose: g, glutamine: q, lactate: l, titer: p, ...(ph !== undefined && { ph }) };
};

/** The state of its reactor when the first run of each drawn sample started, by sample id: what the Worker keeps of the process run, which it does not keep. A sample that no analyzer ran has none. */
export const reactorsAtRuns = (run: ScenarioRun): ReadonlyMap<string, ReactorState> => {
  const units = new Map<string, string>();
  const states = new Map<string, ReactorState>();
  for (const e of run.events) {
    if (e.type === "sample_drawn") units.set(e.sample_id, e.unit_id);
    if (e.type !== "run_started" || states.has(e.request_id)) continue;
    const reactor = run.process.byUnit.get(units.get(e.request_id) ?? "");
    if (reactor) states.set(e.request_id, storedAt(run, reactor, e.t));
  }
  return states;
};

/** The values of a drawn sample, one for each analyte it was measured for that a culture has, in the order of the panel; null for a sample the run did not draw. */
export const reactorValues = (events: readonly Event[], at_runs: ReadonlyMap<string, ReactorState>, sample_id: string): ReactorValue[] | null => {
  const draw = events.find((e) => e.type === "sample_drawn" && e.sample_id === sample_id);
  if (draw?.type !== "sample_drawn") return null;
  const measured = new Set(events.flatMap((e) => (e.type === "result_measured" && e.request_id === sample_id ? [e.analyte] : [])));
  return [...measured].flatMap((analyte): ReactorValue[] => {
    const [unit, at_draw, at_run] = [ANALYTE_UNITS[analyte], draw.true_state[analyte], at_runs.get(sample_id)?.[analyte]];
    return unit === undefined || at_draw === undefined || at_run === undefined ? [] : [{ analyte, unit, at_draw, at_run }];
  });
};
