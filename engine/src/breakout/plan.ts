import { batchIdOf, inoculationInstant, unitIdOf } from "../process.ts";
import type { ProcessConfig, Ramp } from "../process.ts";
import { hoursText } from "./config.ts";
import type { BreakoutConfig } from "./config.ts";

// The script of a break-out event, computed from the scenario block and the process settings before anything runs (spec 11.8.2 rules S1 to S4, 12.2 rule R13): which units are affected and when,
// the first signal and the stop of each signalling unit, the first decision instant, the confirming samples and when their results arrive. The loader calls it for the refusals; the run calls it again
// for the script. For a sampling origin the onset is the instant of a draw of the run, which only the run knows: the loader passes no draw and the plan takes the end of the draw's day, the
// latest instant it can have, so that what the loader accepts holds for every seed (spec 11.8.8 C6).

const DAY = 86400;
const MILLI = 1e6;
/** Microlitres to a millionth, as in sampling.ts: 2 mL is exactly 2000. */
const roundUl = (x: number): number => Math.round(x * MILLI) / MILLI;

export interface UnitScript {
  unit_id: string;
  batch_id: string;
  onset_s: number;
  /** The first sensor tick at or after onset + lag: the instant the overlay of rule S1 brings the true value of the alarm signal to its limit, whether or not the unit is still running then. */
  limit_s: number;
  /** The first signal: `limit_s` when it falls at or before the unit's end (at the end the stop falls after it and the loader refuses the unit). Absent for a silent unit (rule R13), which ends before its limit tick: nothing observes its limit, and it is harvested like any unit. */
  signal_s?: number;
  /** signal_at + d1: a signalling unit stops here. Absent for a silent unit. */
  stop_s?: number;
  /** The moments at which the growth and death multipliers of the unit change (rule S13): the onset plus each delay of the event type. Empty for a type with no host effect. */
  effects: { at_s: number; mu?: number; kd?: number }[];
  /** The ramp of the culture's pH when the event type moves pH (bacteria, A141): the sensor and every sample drawn from the unit read the same one (C1). Absent for a type that leaves pH alone. */
  ph_ramp?: Ramp;
}

/** An affected unit that signals before its end (rule R13): the deviation, the decisions, the stops and the confirming draws read these units only. */
export type SignallingUnit = UnitScript & { signal_s: number; stop_s: number };
export const signalling = (plan: Pick<BreakoutPlan, "units">): SignallingUnit[] => plan.units.filter((u): u is SignallingUnit => u.signal_s !== undefined);

/** The ramp of one signal of an affected unit (rule S1): it starts at the limit tick minus the ramp and reaches the change at the limit tick (the first signal of a signalling unit; R13 keeps it for a silent one). */
export const rampOf = (u: Pick<UnitScript, "limit_s">, ramp_s: number, change: number): Ramp => ({ start_s: u.limit_s - ramp_s, end_s: u.limit_s, change });

/** `covers` is false for a test whose target does not cover the organism: it reports not_detected even for an affected unit (A146, A224). */
export interface AliquotScript { aliquot_id: string; test: string; volume_ul: number; result_s: number; covers: boolean }
export interface ConfirmScript {
  unit_id: string;
  batch_id: string;
  /** `<unit>-CONF` for a unit of the confirm list, drawn at the first decision; `<unit>-SIG-CONF` for the draw a later signal takes from its own unit at its own decision (rule S2, F8; C5). */
  sample_id: string;
  drawn_s: number;
  /** Truth: the unit is affected, so every test reports detected. */
  affected: boolean;
  volume_ul: number;
  aliquots: AliquotScript[];
}
/** A consumption or a use that leaves a process-event record (no effect on the culture, rule S4). */
export interface ItemRecord { t: number; unit_id: string; kind: "medium_addition" | "equipment_use"; item_id: string }

export interface BreakoutPlan {
  origin: { kind: BreakoutConfig["origin"]["kind"]; id: string };
  /** The affected units in unit order, the silent ones included. */
  units: UnitScript[];
  /** The first signal of the signalling units: the deviation opens here. */
  deviation_s: number;
  /** The first signal plus d1: the confirming samples of the confirm list are drawn here, and the first unit stops. */
  decision_s: number;
  records: ItemRecord[];
  seedLots: Record<string, string>;
  confirm: ConfirmScript[];
}

/** The instant of a draw of the run, by sample id; undefined when the run has no such draw. */
export type DrawInstant = (sample_id: string) => number | undefined;

export interface UnitInfo { unit_id: string; index: number; t0: number; end: number }

/** A unit of the run by its id, with its inoculation and its scheduled end (the horizon, or the production length); undefined for any other id, including a non-canonical spelling (U1). */
export const unitInfo = (c: ProcessConfig, unit_id: string): UnitInfo | undefined => {
  const m = /^U(\d+)$/.exec(unit_id);
  if (!m) return undefined;
  const index = Number(m[1]) - 1;
  if (index < 0 || index >= c.reactors || unitIdOf(index) !== unit_id) return undefined;
  const t0 = inoculationInstant(c, index);
  return t0 >= c.horizon_s ? undefined : { unit_id, index, t0, end: Math.min(t0 + c.production_s, c.horizon_s) };
};

const originId = (o: BreakoutConfig["origin"]): string =>
  o.kind === "seed_lot" || o.kind === "medium_lot" ? o.lot_id : o.kind === "shared_equipment" ? o.equipment_id : o.kind === "unit_equipment" ? o.unit_id : o.sample_id;

interface Touch { unit_id: string; at_s: number; item: string }

export const planBreakout = (b: BreakoutConfig, scenario: string, c: ProcessConfig, drawn?: DrawInstant): BreakoutPlan => {
  /** What the loader assumed for a sampling origin, said beside every refusal that follows from it. */
  let assumed = "";
  const fail = (m: string): never => {
    throw new Error(`scenario ${scenario}: ${m}${assumed}`);
  };
  const unit = (id: string, where: string): UnitInfo => unitInfo(c, id) ?? fail(`breakout ${where} names the unit ${id}, which is not a unit of the run`);
  /** A record of a lot or an item must fall inside the life of its unit: from the inoculation to the scheduled end. */
  const inside = (u: UnitInfo, at_s: number, where: string, what: string): void => {
    if (at_s < u.t0) fail(`breakout ${where} has ${u.unit_id} ${what} at ${hoursText(at_s)} h, before its inoculation at ${hoursText(u.t0)} h`);
    if (at_s >= u.end) fail(`breakout ${where} has ${u.unit_id} ${what} at ${hoursText(at_s)} h, at or after its scheduled end at ${hoursText(u.end)} h`);
  };

  const seedLots: Record<string, string> = {};
  const records: ItemRecord[] = [];
  const touches: Touch[] = [];
  for (const k of b.consumption) {
    const u = unit(k.unit_id, "topology.consumption");
    const seed = b.lots.find((l) => l.lot_id === k.lot_id)?.kind === "seed";
    const at_s = k.at_s ?? u.t0;
    inside(u, at_s, "topology", seed ? `be inoculated from the seed lot ${k.lot_id}` : `consume the medium lot ${k.lot_id}`);
    if (seed) seedLots[k.unit_id] = k.lot_id;
    else records.push({ t: at_s, unit_id: k.unit_id, kind: "medium_addition", item_id: k.lot_id });
    touches.push({ unit_id: k.unit_id, at_s, item: k.lot_id });
  }
  // a lot is prepared before it is consumed (A177): at or before its first consumption, which for a seed lot is the inoculation of its unit (C7)
  for (const l of b.lots) {
    const first = touches.filter((t) => t.item === l.lot_id).sort((x, y) => x.at_s - y.at_s)[0];
    if (first && l.prepared_s > first.at_s) fail(`breakout topology.lots ${l.lot_id} prepared_at ${hoursText(l.prepared_s)} h is after its first consumption, by ${first.unit_id} at ${hoursText(first.at_s)} h; a lot is prepared before it is consumed (A177)`);
  }
  for (const k of b.use) {
    const u = unit(k.unit_id, "topology.use");
    inside(u, k.at_s, "topology", `use the equipment item ${k.equipment_id}`);
    records.push({ t: k.at_s, unit_id: k.unit_id, kind: "equipment_use", item_id: k.equipment_id });
    touches.push({ unit_id: k.unit_id, at_s: k.at_s, item: k.equipment_id });
  }

  // who is touched by the origin, and from when it is contaminated
  const o = b.origin;
  let reach: Touch[];
  let contaminated_s = 0;
  if (o.kind === "seed_lot" || o.kind === "medium_lot" || o.kind === "shared_equipment") {
    const item = o.kind === "shared_equipment" ? o.equipment_id : o.lot_id;
    reach = touches.filter((t) => t.item === item);
    contaminated_s = o.contaminated_s;
  } else if (o.kind === "unit_equipment") {
    inside(unit(o.unit_id, "origin"), o.at_s, "origin", "have its own equipment contaminated");
    reach = [{ unit_id: o.unit_id, at_s: o.at_s, item: o.unit_id }];
  } else {
    const m = /^(U\d+)-D(\d+)-\d+$/.exec(o.sample_id);
    if (!m) return fail(`breakout origin names the sample ${o.sample_id}, which is not a routine sample id of the form U01-D03-1`);
    unit(m[1] as string, "origin");
    // the loader: the instant of the draw is the seed's, so the plan takes the end of the day the id names, the latest instant the draw can have (C6); the run passes the real instant
    const endOfDay = (Number(m[2]) + 1) * DAY;
    if (drawn === undefined) assumed = ` (the loader plans the named draw ${o.sample_id} at ${hoursText(endOfDay)} h, the end of its day, the latest instant it can have: the seed decides the instant)`;
    const at_s = drawn === undefined ? endOfDay : drawn(o.sample_id);
    if (at_s === undefined) return fail(`breakout origin names the sample ${o.sample_id}, which no draw of the run produces (it may have been skipped for the volume budget)`);
    reach = [{ unit_id: m[1] as string, at_s, item: o.sample_id }];
  }

  const onsets = new Map<string, number>();
  for (const t of reach) if (t.at_s >= contaminated_s) onsets.set(t.unit_id, Math.min(onsets.get(t.unit_id) ?? Infinity, t.at_s));
  if (onsets.size === 0) fail(`breakout origin ${originId(o)} reaches no unit: no unit consumes or uses it at or after ${hoursText(contaminated_s)} h`);

  // the limit tick is the first sensor tick (of the unit, from its inoculation) at or after onset + lag; it is the first signal of a unit that has not ended before it (a limit tick at the end signals, and its stop is then refused below), and a unit that ends before it
  // is silent (rule R13): it keeps its onset, its records, the overlay and the host effects, and it has no signal, no stop and no confirming draw of its own
  const cadence = c.sensors.cadence_s;
  const ph = b.profile.signals.find((s) => s.signal === "pH");
  const units: UnitScript[] = [...onsets.entries()]
    .map(([unit_id, onset_s]) => ({ info: unit(unit_id, "origin"), onset_s }))
    .sort((x, y) => x.info.index - y.info.index)
    .map(({ info, onset_s }) => {
      const limit_s = info.t0 + Math.ceil((onset_s + b.lag_s - info.t0) / cadence) * cadence;
      const effects = b.effects.map((e) => ({ at_s: onset_s + e.delay_s, ...(e.mu !== undefined && { mu: e.mu }), ...(e.kd !== undefined && { kd: e.kd }) }));
      const signals = limit_s <= info.end && { signal_s: limit_s, stop_s: limit_s + b.signal_to_response_s };
      return { unit_id: info.unit_id, batch_id: batchIdOf(info.unit_id), onset_s, limit_s, ...signals, effects, ...(ph && { ph_ramp: rampOf({ limit_s }, b.ramp_s, ph.change) }) };
    });
  const loud = signalling({ units });
  if (loud.length === 0) {
    const ends = units.map((u) => `${u.unit_id} at ${hoursText(u.limit_s)} h, its end at ${hoursText(unit(u.unit_id, "origin").end)} h`).join("; ");
    const lagRef = b.profile.params.onset_to_signal_lag_h?.ref ?? "A139";
    fail(`breakout origin ${originId(o)} has no signalling unit: the first signal of every affected unit would fall after its end (${ends}), so nothing opens the deviation; a unit signals when its onset plus the lag of ${hoursText(b.lag_s)} h (${lagRef}) reaches a sensor tick before its end (spec 12.2 rule R13)`);
  }
  const deviation_s = Math.min(...loud.map((u) => u.signal_s));
  const decision_s = deviation_s + b.signal_to_response_s;

  // a consumption or a use after the first decision cannot be stopped in an open-loop run (ruling D5), and every affected unit must be affected before the confirming draws
  if (o.kind === "seed_lot" || o.kind === "medium_lot" || o.kind === "shared_equipment") {
    const what = o.kind === "seed_lot" ? "be inoculated from the contaminated seed lot" : o.kind === "medium_lot" ? "consume the contaminated medium lot" : "use the contaminated equipment item";
    for (const t of reach) {
      if (t.at_s >= decision_s) fail(`breakout topology has ${t.unit_id} ${what} ${t.item} at ${hoursText(t.at_s)} h, at or after the first decision at ${hoursText(decision_s)} h; an open-loop run cannot stop a consumption or a use after the decision (spec 11.8.2 rule S4)`);
    }
  }
  for (const u of loud) {
    const end = unit(u.unit_id, "origin").end;
    if (u.stop_s >= end) fail(`breakout stops ${u.unit_id} at ${hoursText(u.stop_s)} h (its first signal at ${hoursText(u.signal_s)} h plus ${hoursText(b.signal_to_response_s)} h), but ${u.unit_id} runs only until ${hoursText(end)} h`);
  }

  // the confirming samples, one aliquot per test: one per unit of the confirm list at the first decision, and one per later signal from its own unit at its own decision, which is its stop
  // (rule S2 as ruled on F8). The first signal is the first unit in unit order at the earliest signal, as for the deviation.
  for (const id of b.confirm) {
    const info = unit(id, "confirm");
    if (!(info.t0 <= decision_s && decision_s < info.end)) fail(`breakout confirm names ${id}, which is not running at the first decision (${hoursText(decision_s)} h): it is inoculated at ${hoursText(info.t0)} h and ends at ${hoursText(info.end)} h`);
  }
  const first = loud.find((u) => u.signal_s === deviation_s) as SignallingUnit;
  const draws = [
    ...b.confirm.map((id) => ({ unit_id: id, sample_id: `${id}-CONF`, drawn_s: decision_s })),
    ...loud.filter((u) => u !== first).sort((x, y) => x.signal_s - y.signal_s).map((u) => ({ unit_id: u.unit_id, sample_id: `${u.unit_id}-SIG-CONF`, drawn_s: u.stop_s })),
  ];
  const confirm: ConfirmScript[] = [];
  const latest = { result_s: -1, test: "", unit_id: "" };
  for (const { unit_id, sample_id, drawn_s } of draws) {
    const aliquots = b.tests.map((t, i): AliquotScript => ({ aliquot_id: `${sample_id}-A${i + 1}`, test: t.test, volume_ul: roundUl(t.volume_ml * 1000), result_s: drawn_s + t.turnaround_s, covers: t.covers }));
    for (const a of aliquots) if (a.result_s > latest.result_s) Object.assign(latest, { result_s: a.result_s, test: a.test, unit_id });
    confirm.push({ unit_id, batch_id: batchIdOf(unit_id), sample_id, drawn_s, affected: onsets.has(unit_id), volume_ul: roundUl(aliquots.reduce((sum, a) => sum + a.volume_ul, 0)), aliquots });
  }
  // no result may be open at the end of the run (rule S3): the horizon must hold the latest one
  if (latest.result_s > c.horizon_s) {
    fail(`horizon_days ${c.horizon_s / DAY} ends before the ${latest.test} result of ${latest.unit_id} at ${hoursText(latest.result_s)} h; the latest confirming result needs a horizon of at least ${Math.ceil(latest.result_s / DAY)} d (A189)`);
  }
  return { origin: { kind: o.kind, id: originId(o) }, units, deviation_s, decision_s, records, seedLots, confirm };
};
