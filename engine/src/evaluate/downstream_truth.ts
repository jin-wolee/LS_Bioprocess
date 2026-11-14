import type { Event } from "../generated/event.schema";

// `T` downstream (spec section 12.2 rule R11, 11.6): the harvests, cycles, pools, pool samples and pool results that hold material of an affected unit whose onset is before its harvest, and the search
// universe over every downstream item of the run. Truth side: it reads the truth log (the hidden `contamination_onset` and the five downstream events) and nothing recorded. Items are named
// `<kind>:<id>`, a result `result:<request>/<analyte>`, sorted. An item formed after the first decision instant is in `T` and cannot be seen at it, so a record misses it by construction (C39).
//   Direction (11.6): material of the signalling unit, the unit of the first `signal_observed`, is direction 2 (none in batch modes: that unit stops at `signal_at + d1` and is never harvested, R10),
//   material of any other affected unit direction 3; a pool that holds both is direction 2.
//   In hand at the first signal (rule R11): a harvest from its creation until its last cycle starts; a cycle from its elution until its pool forms; a pool from its forming (it is the last item, A054 is
//   no limit); a pool result from the draw of its sample while it is not released; a pool sample never. Time to containment is read only for the kinds that can be held (the evaluator's `KINDS`).

export type DownstreamKind = "harvest" | "chromatography_cycle" | "pool" | "sample" | "result";

export interface DownstreamItem {
  kind: DownstreamKind;
  id: string;
  direction: 2 | 3;
  /** In hand at the first signal (rule R11). */
  in_hand: boolean;
  /** A harvest only: the true start of its last cycle. A hold placed at or after it does not contain the harvest (rule R11, C51): it is in hand until then. */
  last_cycle_start_s?: number;
  /** A result only: the instant the truth world released it (the last passing QC of its request, as for a routine result), null if it never was. */
  released_at: number | null;
}

export interface DownstreamTruth {
  /** `T` downstream, as keys, sorted. */
  touched: readonly string[];
  /** The search universe: every harvest, cycle, pool, pool sample and pool result of the run, sorted. */
  universe: readonly string[];
  /** The items of `T` by key. */
  items: ReadonlyMap<string, DownstreamItem>;
}

/** The key of a downstream item. */
export const downstreamKey = (kind: string, id: string): string => `${kind}:${id}`;

type Ev<T extends Event["type"]> = Extract<Event, { type: T }>;
const of = <T extends Event["type"]>(events: readonly Event[], type: T): Ev<T>[] => events.filter((e): e is Ev<T> => e.type === type);

export const downstreamTruth = (truth: { events: readonly Event[] }): DownstreamTruth => {
  const { events } = truth;
  const signal = of(events, "signal_observed")[0];
  const at = signal?.t ?? Number.NEGATIVE_INFINITY;
  const onset = new Map(of(events, "contamination_onset").map((o) => [o.unit_id, o.t]));

  const harvests = of(events, "harvest_item_created");
  const startOf = new Map(of(events, "cycle_eluted").map((c) => [c.cycle_id, c.started_at]));
  const eluted = new Map(of(events, "cycle_eluted").map((c) => [c.cycle_id, c.t]));
  const cyclesOf = new Map(of(events, "harvest_split").map((s) => [s.harvest_id, s.cycle_ids]));
  const pools = of(events, "pool_formed");
  const poolOfCycle = new Map(pools.flatMap((p) => p.cycle_ids.map((c) => [c, p] as const)));
  const samples = of(events, "pool_sample_drawn");

  // the results of a pool sample: one per analyte measured, released when every visit of its request has a passing QC (as for a routine request)
  const analytes = new Map<string, Set<string>>();
  for (const e of of(events, "result_measured")) analytes.set(e.request_id, (analytes.get(e.request_id) ?? new Set()).add(e.analyte));
  const releasedAt = (request: string): number | null => {
    const need = Math.max(0, ...of(events, "request_queued").filter((q) => q.request_id === request).map((q) => q.visit));
    const passed = new Map<number, number>();
    for (const q of of(events, "qc_result")) if (q.request_id === request && q.outcome === "qc_passed") passed.set(q.visit, q.t);
    return need > 0 && Array.from({ length: need }, (_, i) => passed.has(i + 1)).every(Boolean) ? Math.max(...passed.values()) : null;
  };

  const items = new Map<string, DownstreamItem>();
  const universe = new Set<string>();
  const add = (touched: boolean, item: DownstreamItem): void => {
    universe.add(downstreamKey(item.kind, item.id));
    if (touched) items.set(downstreamKey(item.kind, item.id), item);
  };

  // harvests and cycles: a harvest is touched when its unit's onset is before it; its cycles follow it
  const harvestOfCycle = new Map<string, { id: string; unit_id: string; touched: boolean }>();
  for (const h of harvests) {
    const touched = (onset.get(h.unit_id) ?? Number.POSITIVE_INFINITY) < h.t;
    const direction = h.unit_id === signal?.unit_id ? 2 : 3;
    const cycles = cyclesOf.get(h.harvest_id) ?? [];
    const lastStart = Math.max(...cycles.map((c) => startOf.get(c) ?? Number.NEGATIVE_INFINITY));
    add(touched, { kind: "harvest", id: h.harvest_id, direction, in_hand: h.t <= at && lastStart > at, last_cycle_start_s: lastStart, released_at: null });
    for (const c of cycles) {
      harvestOfCycle.set(c, { id: h.harvest_id, unit_id: h.unit_id, touched });
      add(touched, { kind: "chromatography_cycle", id: c, direction, in_hand: (eluted.get(c) ?? Number.POSITIVE_INFINITY) <= at && at < (poolOfCycle.get(c)?.t ?? Number.POSITIVE_INFINITY), released_at: null });
    }
  }

  // pools hold the eluate of their cycles; a pool, its sample and the results of the sample follow the cycles it holds
  for (const p of pools) {
    const from = p.cycle_ids.flatMap((c) => (harvestOfCycle.get(c)?.touched ? [harvestOfCycle.get(c)?.unit_id as string] : []));
    const touched = from.length > 0;
    const direction = from.includes(signal?.unit_id as string) ? 2 : 3;
    add(touched, { kind: "pool", id: p.pool_id, direction, in_hand: p.t <= at, released_at: null });
    for (const s of samples.filter((x) => x.pool_id === p.pool_id)) {
      add(touched, { kind: "sample", id: s.sample_id, direction, in_hand: false, released_at: null });
      const released = releasedAt(s.sample_id);
      for (const analyte of [...(analytes.get(s.sample_id) ?? [])].sort()) {
        add(touched, { kind: "result", id: `${s.sample_id}/${analyte}`, direction, in_hand: s.t <= at && (released === null || released > at), released_at: released });
      }
    }
  }
  return { touched: [...items.keys()].sort(), universe: [...universe].sort(), items };
};
