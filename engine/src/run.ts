import { runL3 } from "./analysis.ts";
import type { L3Input, L3Run, L3Visit, L3Window } from "./analysis.ts";
import { breakoutEvents } from "./breakout/events.ts";
import type { BreakoutPlan } from "./breakout/plan.ts";
import { checkExposure, checkStops, scriptOf, withScript } from "./breakout/script.ts";
import { applySignals } from "./breakout/signal.ts";
import { checkDownstream, downstreamRun } from "./downstream/items.ts";
import type { PoolSample } from "./downstream/items.ts";
import type { Event } from "./generated/event.schema";
import { buildInstruments } from "./instrument.ts";
import type { Instruments } from "./instrument.ts";
import { makeMeasure } from "./measure.ts";
import type { SampleKind, StageCfg } from "./measure.ts";
import { observe, observeSensors } from "./observe.ts";
import type { ObservableSensorSeries } from "./observe.ts";
import { runProcess } from "./process.ts";
import type { ProcessRun } from "./process.ts";
import { createRng } from "./rng.ts";
import type { StreamKey } from "./rng.ts";
import { runSampling } from "./sampling.ts";
import type { Operator, SampleRecord } from "./sampling.ts";
import type { ScenarioConfig } from "./scenario.ts";
import type { SensorSeries } from "./sensors.ts";
import { ENGINE_VERSION } from "./trace.ts";

// One scenario run: L1 process, L2 sampling, then the L3 queue with the instrument state, merged into one truth log.
// Layers run in this order and L1 and L2 never read L3 (no feedback), so the truth log is a function of (scenario, seed, engine version).

const DAY = 86400;

export interface RunOptions {
  /** Called for every stream key the run asks for (the collision test enumerates them). */
  onKey?: (key: StreamKey) => void;
  /** An L5 stub. Never consulted while feedback is false; accepted so a test can show that it is not. */
  l5?: unknown;
}

export interface ScenarioRun {
  /** The truth log in time order, starting with the log_header. Sensor ticks are in `sensors`, not here. */
  events: Event[];
  /** What a recorder could see: the truth log with every hidden field removed (spec section 3). */
  observable: Record<string, unknown>[];
  /** The online sensor series with the truth array beside the process value. Truth side: recorders never get this. */
  sensors: SensorSeries[];
  /** The same series as a recorder sees them: the process value only (S2a, adversary note F11). */
  observableSensors: ObservableSensorSeries[];
  samples: SampleRecord[];
  operators: Operator[];
  process: ProcessRun;
  /** The script of the break-out event, when the scenario has one: truth side, never handed to a recorder. */
  breakout?: BreakoutPlan;
  /** The pool samples of the downstream block (rule R4), when the scenario has one: truth side, with the hidden pool truth map. */
  pools?: PoolSample[];
  l3Input: L3Input;
  /** The analyzer profile of each instrument, by instrument id (spec 4.5.6): plain data for the evaluator, which reads utilisation per profile from it. */
  instrumentProfiles: Record<string, string>;
  runs: L3Run[];
  instruments: Instruments;
}

/** The visits of a request of `kind`, in plan order (rule R5): the stages whose `applies_to` names the kind. A transfer time belongs to the stage that follows the first visit, as before. */
export const visitsFor = (route: readonly StageCfg[], kind: SampleKind): L3Visit[] =>
  route.filter((st) => st.applies_to.includes(kind)).map((st, k) => ({
    group: st.group,
    service_s: st.service_s,
    ...(st.method_id !== undefined && { method_id: st.method_id }),
    ...(k > 0 && st.transfer_s !== undefined && { transfer_s: st.transfer_s }),
  }));

/**
 * The setup table of the L3 input (spec 4.4, rule R5): for each group of the plan, `setup_s` of its profile (A030; 0 when the profile states none) for every ordered pair of different methods of its
 * stages, in both directions. A group with one method, or none, has no pair, so every fleet before S4 has no entry. The core keys the table by the method pair alone.
 */
export const setupOf = (route: readonly StageCfg[]): L3Input["setup"] => {
  const groups = new Map<string, { methods: string[]; seconds: number }>();
  for (const st of route) {
    const g = groups.get(st.group) ?? { methods: [], seconds: st.setup_s ?? 0 };
    if (st.method_id !== undefined && !g.methods.includes(st.method_id)) g.methods.push(st.method_id);
    groups.set(st.group, g);
  }
  return [...groups.values()].flatMap(({ methods, seconds }) => methods.flatMap((from) => methods.filter((to) => to !== from).map((to) => ({ from_method: from, to_method: to, seconds }))));
};

const buildL3Input = (cfg: ScenarioConfig, samples: readonly SampleRecord[], pools: readonly PoolSample[]): L3Input => {
  const a = cfg.analysis;
  const roster = cfg.sampling;
  const analyzers = a.instruments.map(({ id, stage }) => ({ id, group: (a.route[stage] as StageCfg).group, initial_method: (a.route[stage] as StageCfg).method_id ?? null }));
  const windows: L3Window[] = [];
  const days = Math.ceil(cfg.process.horizon_s / DAY);
  for (const an of analyzers) {
    for (let d = 0; d <= days; d++) {
      // daily QC (A204) and the hours outside the roster (A201): analysis happens only inside the staffed window
      const end = d % 7 >= 5 ? roster.endWeekend_s : roster.endWeekday_s;
      windows.push({ analyzer: an.id, start_s: d * DAY + a.qcStart_s, end_s: d * DAY + a.qcStart_s + a.qcLength_s, kind: "qc" });
      windows.push({ analyzer: an.id, start_s: d * DAY + end, end_s: (d + 1) * DAY + roster.start_s, kind: "closed" });
    }
  }
  for (const m of a.maintenance) windows.push({ analyzer: m.analyzer, start_s: m.start_s, end_s: m.end_s, kind: "maintenance" });
  const drawn = samples.filter((s) => s.state === "drawn").sort((x, y) => x.drawn_s - y.drawn_s || (x.sample_id < y.sample_id ? -1 : 1));
  // a pool sample (rules R4, R5) is queued at its draw (no transport) for the stages that apply to pool, with no deadline; its seq follows the routine ones, which keep theirs
  const pooled = [...pools].sort((x, y) => x.drawn_s - y.drawn_s || (x.sample_id < y.sample_id ? -1 : 1));
  return {
    schema_version: "1",
    engine_version: ENGINE_VERSION,
    seed: cfg.seed,
    policy: cfg.policy,
    analyzers,
    setup: setupOf(a.route),
    windows,
    requests: [
      ...drawn.map((s, i) => ({ request_id: s.sample_id, seq: i + 1, arrive_s: s.arrived_s, sampled_s: s.drawn_s, deadline_s: s.deadline_s, visits: visitsFor(a.route, "reactor") })),
      ...pooled.map((p, j) => ({ request_id: p.sample_id, seq: drawn.length + j + 1, arrive_s: p.drawn_s, sampled_s: p.drawn_s, visits: visitsFor(a.route, "pool") })),
    ],
    forced_outcomes: [],
  };
};

export const runScenario = (cfg: ScenarioConfig, opts: RunOptions = {}): ScenarioRun => {
  if (cfg.feedback) throw new Error("feedback: the closed loop (experiment 2) is not built in S1b; set feedback to false");
  const rng = createRng(opts.onKey);
  const bo = cfg.breakout && { b: cfg.breakout, plan: scriptOf(cfg, cfg.breakout) };
  const proc = runProcess(bo ? withScript(cfg.process, bo.plan) : cfg.process, cfg.seed, rng);
  if (bo) {
    checkStops(cfg.scenario_id, bo.plan, proc);
    checkExposure(cfg.scenario_id, bo.plan, proc);
    applySignals(proc.sensors, bo.plan, bo.b);
  }
  if (cfg.downstream) checkDownstream(cfg.scenario_id, cfg.downstream, proc);
  const sampling = runSampling(cfg.sampling, proc, cfg.seed, rng);
  const scripted = bo ? breakoutEvents(bo.b, bo.plan, cfg.seed, cfg.sampling, proc, sampling, rng) : [];
  const ds = cfg.downstream && downstreamRun(cfg.downstream, proc, cfg.seed, cfg.sampling, rng);
  const input = buildL3Input(cfg, sampling.samples, ds ? ds.samples : []);
  const instruments = buildInstruments(cfg.analysis.instrument, input.analyzers.map((x) => x.id), cfg.seed, rng);
  const measure = makeMeasure({
    seed: cfg.seed,
    rng,
    instruments,
    samples: new Map(sampling.samples.map((s) => [s.sample_id, s])),
    route: cfg.analysis.route,
    effects: cfg.analysis.effects,
    containers: cfg.analysis.containers,
    ...(cfg.analysis.bayContainers && { containersByUnit: new Map(proc.reactors.map((r) => [r.unit_id, (cfg.analysis.bayContainers as NonNullable<typeof cfg.analysis.bayContainers>)[r.bay - 1] as Record<string, "open" | "closed">])) }),
    rerunP: cfg.analysis.rerunP,
    ...(ds && { pools: new Map(ds.samples.map((p) => [p.sample_id, p])) }),
  });
  const l3 = runL3(input, { measure });

  const passed = new Map<string, number>();
  for (const r of l3.runs) if (r.outcome === "qc_passed") passed.set(r.request_id, (passed.get(r.request_id) ?? 0) + 1);
  const visits = new Map(input.requests.map((r) => [r.request_id, r.visits.length]));
  for (const s of sampling.samples) if (s.state === "drawn" && passed.get(s.sample_id) === visits.get(s.sample_id)) s.state = "closed";

  // one log: the header, then L1, L2, the instrument calibrations and the L3 events in time order; at an equal instant the layers keep this order
  const [header, ...l3Events] = l3.events as [Event, ...Event[]];
  const events = [header, ...[...proc.events, ...sampling.events, ...scripted, ...(ds ? ds.events : []), ...instruments.events, ...l3Events].sort((a, b) => a.t - b.t)];
  return { events, observable: observe(events), sensors: proc.sensors, observableSensors: observeSensors(proc.sensors), samples: sampling.samples, operators: sampling.operators, process: proc, ...(bo && { breakout: bo.plan }), ...(ds && { pools: ds.samples }), l3Input: input, instrumentProfiles: Object.fromEntries(cfg.analysis.instruments.map((i) => [i.id, i.profile])), runs: l3.runs, instruments };
};
