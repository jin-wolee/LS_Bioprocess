import type { QueuePolicy } from "./analysis_queue.ts";
import { loadBreakout } from "./breakout/config.ts";
import type { BreakoutConfig } from "./breakout/config.ts";
import { planBreakout } from "./breakout/plan.ts";
import { wholeSeconds } from "./clock.ts";
import { loadDownstream } from "./downstream/config.ts";
import type { DownstreamConfig } from "./downstream/config.ts";
import type { Param } from "./generated/profile.schema";
import type { Scenario } from "./generated/scenario.schema";
import { loadBays, loadFleet, refuseRawSharedGroup, refuseUnstaffableVisit } from "./fleet.ts";
import type { Instrument } from "./fleet.ts";
import { instrumentConfig } from "./instrument.ts";
import type { InstrumentConfig } from "./instrument.ts";
import { POOL_ANALYTES, routeConfig } from "./measure.ts";
import type { StageCfg } from "./measure.ts";
import { processConfig, workingVolume } from "./process.ts";
import type { CapturePath } from "./raw/types.ts";
import type { ProcessConfig } from "./process.ts";
import { checkParams, loadProfile, param, readAll } from "./profiles.ts";
import type { ProfileLookup } from "./profiles.ts";
import { drawVolumes, samplingConfig } from "./sampling.ts";
import type { SamplingConfig } from "./sampling.ts";
import { stabilityConfig } from "./stability.ts";
import type { StabilityEffect } from "./stability.ts";

// Scenario loader (spec sections 4 and 7): a scenario picks three profiles and carries settings, every number {value, unit, ref}.
// The engine reads no file: the caller passes the parsed scenario and a lookup for the parsed profiles. Nothing here branches on an id.

export interface AnalysisConfig {
  /** The analyzer profile id of each analyzer, analyzer 1 first (spec 4.5.2). */
  analyzers: string[];
  /** The instruments in id order, each with the stage of the plan it serves and its profile. */
  instruments: Instrument[];
  /** The visits of one sample, in order: the route of the analyzer profile, or the plan of a mixed fleet (spec 4.5.4, rule B). */
  route: StageCfg[];
  containers: Record<string, "open" | "closed">;
  /** The containers of each bay when the scenario names a profile per bay (spec 4.5.2); absent: `containers` for every bay. */
  bayContainers?: Record<string, "open" | "closed">[];
  effects: StabilityEffect[];
  instrument: InstrumentConfig;
  rerunP: number;
  qcStart_s: number;
  qcLength_s: number;
  maintenance: { analyzer: string; start_s: number; end_s: number }[];
}

/** The raw device layer of the scenario (ADR-0014, spec section 2.4); present only when `raw_layer` is true. */
export interface RawSettings {
  /** The scenario's override of the capture path of every preset; absent: each preset keeps its own default. */
  capture_path?: CapturePath;
  /** When an analyzer export reaches the host (A216): the end of each staffed window (the default, spec 2.4.2) or at the instant each result is produced. */
  export_schedule: "window_end" | "per_run";
  /** How a controller cuts its log files (A217): one file per record type per day (the default, spec 2.4.2) or each row as written. */
  controller_log_cut: "daily" | "per_row";
  /** The controller profile of each bay, bay 1 first (spec 2.4.2). Absent: no controller log is emitted. */
  bay_controllers?: string[];
  /** The scenario's set points (A198), which the controller logs as SP; the temperature shift is a process event with its own set point (A195). */
  set_points: { pH: number; DO: number; temperature: number };
  /** The synthetic calendar date of scenario second 0, YYYY-MM-DD. */
  calendar_anchor: string;
  /** The zone the instruments are configured with, seconds ahead of UTC (A161: the device offset comes from configuration, not from the file). */
  zone_offset_s: number;
}

export interface ScenarioConfig {
  scenario_id: string;
  seed: number;
  policy: QueuePolicy;
  /** L5 feeds back into L1 (experiment 2). S1 builds only the open loop, so true is refused by the run. */
  feedback: boolean;
  /** Present only with `raw_layer` true; absent leaves every earlier scenario exactly as it was. */
  raw?: RawSettings;
  /** The break-out event of the scenario (spec 11.4, 11.8): present only when the scenario has a `breakout` block; absent leaves every earlier scenario exactly as it was. */
  breakout?: BreakoutConfig;
  /** The downstream items of the scenario (spec 12.2 rules R1 to R4): present only when the scenario has a `downstream` block; absent leaves every earlier scenario exactly as it was (rule R12). */
  downstream?: DownstreamConfig;
  process: ProcessConfig;
  sampling: SamplingConfig;
  analysis: AnalysisConfig;
}

const oneOf = <T extends string>(value: T | undefined, allowed: readonly T[], fallback: T, what: string): T => {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw new Error(`scenario: ${what} must be one of ${allowed.join(", ")}`);
  return value;
};

/** A parameter given inline in minutes, as whole seconds. */
const minutes = (p: Param): number => wholeSeconds(param({ x: p }, "x", "min") * 60);

/** The raw-layer settings of a scenario. A setting that is read only with the layer on fails validation with the layer off, because a silent no-op would mislead. */
const rawSettings = (sc: Scenario, settings: ReturnType<typeof checkParams>, proc: Pick<ProcessConfig, "sensors" | "reactors" | "baySize">): RawSettings | undefined => {
  const sensors = proc.sensors;
  if (sc.raw_layer !== true) {
    for (const name of ["capture_path", "calendar_anchor", "export_schedule", "controller_log_cut", "bay_controllers"] as const) {
      if (sc[name] !== undefined) throw new Error(`scenario ${sc.scenario_id}: the setting ${name} is read only with raw_layer true, and raw_layer is off; remove ${name} or set raw_layer to true (spec section 5, Capture path)`);
    }
    return undefined;
  }
  if (sc.calendar_anchor === undefined) throw new Error(`scenario ${sc.scenario_id}: raw_layer needs the setting calendar_anchor (spec section 2.4.1, rule 1)`);
  if (settings.device_zone_h === undefined) throw new Error(`scenario ${sc.scenario_id}: raw_layer needs the setting device_zone_h, the zone the instruments are configured with (A161)`);
  // 2026-10-30 S2f F6: a bay uses one controller profile (spec section 2.4.2). With fewer profiles than bays the units of a later bay had no controller and lost every process value on
  // adapter_ingest, silently; with more, a profile named a bay that does not exist. The bays are the reactors in bays of bay_size, as the process lays them out (process.ts).
  const bays = Math.ceil(proc.reactors / proc.baySize);
  if (sc.bay_controllers !== undefined && sc.bay_controllers.length !== bays) {
    const n = sc.bay_controllers.length;
    throw new Error(`scenario ${sc.scenario_id}: bay_controllers names ${n} controller profile${n === 1 ? "" : "s"} but the scenario has ${bays} bay${bays === 1 ? "" : "s"} (reactor_count ${proc.reactors} in bays of ${proc.baySize}); name one controller profile per bay, bay 1 first (spec section 2.4.2)`);
  }
  return {
    ...(sc.capture_path !== undefined && { capture_path: sc.capture_path }), export_schedule: sc.export_schedule ?? "window_end", controller_log_cut: sc.controller_log_cut ?? "daily",
    ...(sc.bay_controllers !== undefined && { bay_controllers: [...sc.bay_controllers] }), set_points: { pH: sensors.phSp, DO: sensors.doSp, temperature: sensors.tempSp },
    calendar_anchor: sc.calendar_anchor, zone_offset_s: wholeSeconds(param(settings, "device_zone_h", "h") * 3600),
  };
};

/**
 * The cap on `rerun_probability` (ledger A236, an engineering bound on the input and not a rate; audit N-05): a scenario, a lab setting or a plant link above it is refused by name. At the cap a measurement
 * takes 2 attempts on average (1 / (1 - 0.5)), so a hostile value cannot keep a run rerunning without end; the engine below the cap is unchanged. `data/schemas/scenario.schema.json` writes the same number.
 */
export const RERUN_PROBABILITY_CAP = 0.5;

export const loadScenario = (raw: unknown, lookup: ProfileLookup): ScenarioConfig => {
  const sc = raw as Scenario | null;
  if (!sc || typeof sc !== "object" || sc.schema_version !== "1") throw new Error("scenario: schema_version 1 expected");
  if (typeof sc.scenario_id !== "string" || sc.scenario_id === "") throw new Error("scenario: scenario_id missing");
  if (!Number.isInteger(sc.seed) || sc.seed < 0) throw new Error("scenario: seed must be a non-negative integer");
  const settings = checkParams(sc.settings ?? {}, "scenario settings");
  const bio = loadProfile(lookup("bioreactor", sc.profiles.bioreactor), "bioreactor");
  const analyzer = loadProfile(lookup("analyzer", sc.profiles.analyzer), "analyzer");
  const staff = loadProfile(lookup("staff", sc.profiles.staff), "staff");
  if (!bio.containers?.default) throw new Error(`profile ${bio.profile_id}: containers needs a default entry`);
  const scripted = (sc.scripted_events ?? []).flatMap((e) => (e.type === "move_draw" ? [] : [{ type: e.type, unit_id: e.unit_id, at_s: minutes(e.at) }]));
  const moves = (sc.scripted_events ?? []).flatMap((e) => (e.type === "move_draw" ? [{ sample_id: e.sample_id, at_s: minutes(e.at), to_s: minutes(e.to) }] : []));
  const base = processConfig(settings, bio.params, scripted);
  const bays = sc.bay_profiles === undefined ? undefined : loadBays(sc.scenario_id, sc.bay_profiles, { reactors: base.reactors, baySize: base.baySize }, lookup);
  if (bays && base.phLoop) throw new Error(`scenario ${sc.scenario_id}: bay_profiles cannot be combined with the pH loop of experiment 2, which reads one container for every bay (spec section 4.5)`);
  const proc = bays ? { ...base, bayVolume_l: bays.map((b) => workingVolume(b.params)) } : base;
  const rawLayer = rawSettings(sc, settings, proc);
  const breakout = sc.breakout === undefined ? undefined : loadBreakout(sc.breakout, sc.scenario_id, lookup);
  const script = breakout && planBreakout(breakout, sc.scenario_id, proc); // the refusals that need the units; the run plans again for the script
  const downstream = sc.downstream === undefined ? undefined : loadDownstream(sc.downstream, sc.scenario_id, settings, proc, script);
  if (downstream && rawLayer) throw new Error(`scenario ${sc.scenario_id}: raw_layer cannot be combined with a downstream block: the raw layer maps an instrument to one stage and has no template for sec_hmw (spec section 12.2, rule R14)`);
  const lots = (sc.lot_changes ?? []).map((l) => ({ analyzer: l.analyzer, at_s: minutes(l.at) }));
  const v = readAll(settings, { analyzers: ["analyzer_count", "analyzers"], rerun: ["rerun_probability", "fraction"], qcStart: ["qc_window_start_min", "min"], qcLength: ["qc_window_length_min", "min"] });
  if (!Number.isFinite(v.rerun) || v.rerun < 0 || v.rerun > RERUN_PROBABILITY_CAP) throw new Error(`scenario: rerun_probability must be from 0 to ${RERUN_PROBABILITY_CAP} (the cap A236); it is ${v.rerun}`);
  const fleet = loadFleet(sc.scenario_id, sc.analyzer_profiles, analyzer, v.analyzers, lookup, routeConfig);
  if (rawLayer) refuseRawSharedGroup(sc.scenario_id, fleet.plan); // rule R14: the raw layer maps one instrument to one stage
  if (downstream && !fleet.plan.some((st) => st.applies_to.includes("pool"))) {
    throw new Error(`scenario ${sc.scenario_id}: a downstream block needs an analyzer profile with a stage that applies to pool, and none of ${[...new Set(fleet.analyzers)].join(", ")} has one: the pool sample would visit nothing (spec sections 4.5.3 and 12.2, rule R14)`);
  }
  if (downstream) {
    const measured = new Set(fleet.plan.filter((st) => st.applies_to.includes("pool")).flatMap((st) => st.analytes.map((a) => a.id)));
    const missing = POOL_ANALYTES.filter((a) => !measured.has(a));
    if (missing.length > 0) {
      throw new Error(`scenario ${sc.scenario_id}: the pool route of ${[...new Set(fleet.analyzers)].join(", ")} does not measure ${missing.join(" and ")}: a pool sample's truth holds ${POOL_ANALYTES.join(" and ")} (A230, A231), so a stage that applies to pool must measure each, or the sample would count as exact with a result missing (spec section 12.2, rules R4, R8 and R14)`);
    }
  }
  const plan = oneOf(sc.sampling_plan, ["burst", "staggered"], "burst", "sampling_plan");
  const label = oneOf(sc.label_method, ["handwritten", "preprinted_barcode", "issued_at_draw"], "handwritten", "label_method");
  const sampling = { ...samplingConfig(settings, staff.params, bio.params, (fleet.plan[0] as StageCfg).storage, plan, label), ...(bays && { bays: bays.map((b) => drawVolumes(settings, b.params)) }), ...(moves.length > 0 && { moves }) };
  refuseUnstaffableVisit(sc.scenario_id, fleet, sampling);
  return {
    scenario_id: sc.scenario_id,
    seed: sc.seed,
    policy: oneOf(sc.queue_policy, ["fifo", "edf", "method_grouping"], "fifo", "queue_policy"),
    feedback: sc.feedback ?? false,
    ...(rawLayer && { raw: rawLayer }),
    ...(breakout && { breakout }),
    ...(downstream && { downstream }),
    process: proc,
    sampling,
    analysis: {
      analyzers: fleet.analyzers,
      instruments: fleet.instruments,
      route: fleet.plan,
      containers: bio.containers as Record<string, "open" | "closed">,
      ...(bays && { bayContainers: bays.map((b) => b.containers as Record<string, "open" | "closed">) }),
      effects: stabilityConfig(sc.stability),
      instrument: instrumentConfig(settings, proc.horizon_s, lots),
      rerunP: v.rerun,
      qcStart_s: wholeSeconds(v.qcStart * 60),
      qcLength_s: wholeSeconds(v.qcLength * 60),
      maintenance: (sc.maintenance ?? []).map((m) => {
        const start_s = minutes(m.start);
        return { analyzer: m.analyzer, start_s, end_s: start_s + wholeSeconds(param({ x: m.length }, "x", "h") * 3600) };
      }),
    },
  };
};
