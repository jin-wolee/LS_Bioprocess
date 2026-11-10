import { hoursText } from "../breakout/config.ts";
import type { Event } from "../generated/event.schema";
import type { ProcessRun } from "../process.ts";
import type { Rng } from "../rng.ts";
import { entityKey } from "../rng.ts";
import { operatorOf } from "../sampling.ts";
import type { SamplingConfig } from "../sampling.ts";
import type { DownstreamConfig, HarvestSpec, PoolSpec, PoolTruth } from "./config.ts";

// The downstream items of the truth run (spec 12.2 rules R1 to R4; data_model 17.3), identical for every architecture: at the harvest of each batch the cycle plan names, its harvest item; the
// harvest split over its Protein A cycles; the pools that merge their eluates; one sample per pool, drawn at the forming plus A234. Every instant follows from the harvest instant, which the
// process run decides (scheduled, or by the rule A013), so the items are made after it, and `checkDownstream` first refuses what the run cannot hold (rules R6 and R14), as `checkStops` does for a
// break-out.

/** A pool sample (rule R4): no unit, no batch, no volume, no transport, no plan and no label; its truth is the pool truth map, and its request asks for titer and sec_hmw. */
export interface PoolSample { sample_id: string; pool_id: string; drawn_s: number; operator_id: string; aliquot_id: string; true_state: PoolTruth }

interface Timed { harvest: HarvestSpec; at_s: number }
interface TimedPool { pool: PoolSpec; formed_s: number; drawn_s: number }

/** The harvest instant of each unit of the run: its `harvest` process event (scheduled, or by the rule A013). A unit stopped, or still running at the end of the horizon, has none. */
const harvestsOf = (proc: ProcessRun): Map<string, number> => new Map(proc.events.flatMap((e) => (e.type === "process_event" && e.kind === "harvest" ? [[e.unit_id, e.t] as const] : [])));

/** The instants of the plan from the harvest instants: each pool forms at the end of its last member plus its offset, and its sample is drawn A234 later. */
const poolsAt = (d: DownstreamConfig, timed: readonly Timed[]): TimedPool[] => {
  const end = new Map(timed.flatMap(({ harvest, at_s }) => harvest.cycles.map((k) => [k.cycle_id, at_s + k.end_s] as const)));
  return d.pools.map((pool) => {
    const formed_s = Math.max(...pool.cycle_ids.map((id) => end.get(id) as number)) + pool.formed_after_s;
    return { pool, formed_s, drawn_s: formed_s + d.sample_delay_s };
  });
};

/** Rules R6 and R14, after the process run: every harvest the plan names happened, and the horizon holds the latest pool sample draw (the queue is not cut at the horizon, so a result may come after it). */
export const checkDownstream = (scenario: string, d: DownstreamConfig, proc: ProcessRun): void => {
  const fail = (m: string): never => {
    throw new Error(`scenario ${scenario}: downstream ${m}`);
  };
  const harvested = harvestsOf(proc);
  const horizon = proc.cfg.horizon_s;
  const timed = d.harvests.map((harvest): Timed => {
    const at_s = harvested.get(harvest.unit_id);
    if (at_s !== undefined) return { harvest, at_s };
    const end = proc.byUnit.get(harvest.unit_id)?.harvested_s ?? horizon;
    return fail(`cycle_plan names ${harvest.unit_id}, which the run does not harvest: it ends at ${hoursText(end)} h, ${end >= horizon ? "the end of the horizon" : "with no harvest"} (A232, spec 12.2 rule R14)`);
  });
  const latest = poolsAt(d, timed).reduce((a, b) => (b.drawn_s > a.drawn_s ? b : a));
  if (latest.drawn_s > horizon) {
    fail(`the sample ${latest.pool.pool_id}-S1 is drawn at ${hoursText(latest.drawn_s)} h, after the end of the horizon at ${hoursText(horizon)} h (horizon_days ${horizon / 86400}, A189); the horizon must hold every pool sample draw (spec 12.2 rules R6, R14)`);
  }
};

/** The events of the downstream items and the pool samples. The operator of a pool draw comes from the stream keyed by the pool sample with the purpose `pool_draw`, so no other draw moves. */
export const downstreamRun = (d: DownstreamConfig, proc: ProcessRun, seed: number, sampling: SamplingConfig, rng: Rng): { events: Event[]; samples: PoolSample[] } => {
  const harvested = harvestsOf(proc);
  const timed = d.harvests.map((harvest): Timed => ({ harvest, at_s: harvested.get(harvest.unit_id) as number }));
  const events: Event[] = [];
  for (const { harvest: h, at_s } of timed) {
    events.push({ type: "harvest_item_created", t: at_s, harvest_id: h.harvest_id, batch_id: h.batch_id, unit_id: h.unit_id });
    events.push({ type: "harvest_split", t: at_s + Math.min(...h.cycles.map((k) => k.start_s)), harvest_id: h.harvest_id, cycle_ids: h.cycles.map((k) => k.cycle_id) as [string, ...string[]] });
    for (const k of h.cycles) events.push({ type: "cycle_eluted", t: at_s + k.end_s, cycle_id: k.cycle_id, harvest_id: h.harvest_id, started_at: at_s + k.start_s });
  }
  const samples = poolsAt(d, timed).map(({ pool, formed_s, drawn_s }): PoolSample => {
    events.push({ type: "pool_formed", t: formed_s, pool_id: pool.pool_id, cycle_ids: [...pool.cycle_ids] as [string, ...string[]] });
    const sample_id = `${pool.pool_id}-S1`;
    const s: PoolSample = { sample_id, pool_id: pool.pool_id, drawn_s, operator_id: operatorOf(sampling, drawn_s, rng.stream(entityKey(seed, sample_id, "pool_draw"))), aliquot_id: `${sample_id}-A1`, true_state: { ...d.truth } };
    events.push({ type: "pool_sample_drawn", t: drawn_s, sample_id, pool_id: s.pool_id, operator_id: s.operator_id, aliquot_id: s.aliquot_id, true_state: { ...s.true_state } });
    return s;
  });
  return { events, samples };
};

/** Rule R14, the assembly: clock offsets (A049) move what the error injector reads from `result_measured` events, and a pool result is one; a run with pool samples takes none. */
export const clockOffsetsOf = (scenario: string, pools: readonly PoolSample[] | undefined, offsets: Readonly<Record<string, number>>): Readonly<Record<string, number>> => {
  if (pools !== undefined) {
    throw new Error(`scenario ${scenario}: clock_offsets (A049) cannot be set on a scenario with a downstream block: the pool results would enter the opportunities of the error injector, which reads result_measured events (spec 12.2, rule R14)`);
  }
  return offsets;
};
