import type { ObservableEvent } from "../observe.ts";
import type { FlagName } from "./architecture.ts";
import type { Links } from "./breakout.ts";
import type { ChromatographyCycleRow, HarvestRow, PoolRow } from "./downstream_types.ts";

// The recorder side of the downstream events (data_model 17.1 to 17.3; spec 12.2 rules R7 and R15; ADR-0024; S4 batch 3b). The recorder reads them when the stream carries any of the five: a downstream
// block of the scenario is the only source of them, and they are all observable, so unlike the break-out block this one needs no master data from the assembly. One flag decides what is stored:
// `derivation_links` on writes the rows `harvest` (at `harvest_item_created`), `chromatography_cycle` (at `cycle_eluted`, which carries the start) and `pool` (at `pool_formed`), and the edges
// `harvested_from` (batch to harvest, at the harvest instant), `split_into` (harvest to each cycle of the plan, at the split), `pooled_into` (each member cycle to the pool, at the forming) and
// `drawn_as` (pool to pool sample, at the draw), each with the instant of its event and, with the flag `available_at`, that instant as `available_at`. Off, the three tables are empty, no edge is
// written, and the batch record gets `downstream_note` instead (below). The pool sample, its request, runs and results are written by the generic recorder in every architecture.

type Flags = Record<FlagName, boolean>;
type Ev<T extends ObservableEvent["type"]> = Extract<ObservableEvent, { type: T }>;

export const DOWNSTREAM_EVENTS = ["harvest_item_created", "harvest_split", "cycle_eluted", "pool_formed", "pool_sample_drawn"] as const satisfies readonly ObservableEvent["type"][];
export type DownstreamEvent = Ev<(typeof DOWNSTREAM_EVENTS)[number]>;
export const isDownstream = (e: ObservableEvent): e is DownstreamEvent => (DOWNSTREAM_EVENTS as readonly string[]).includes(e.type);

/** The state the recorder keeps while the events arrive: the rows and, whatever the flag, the three maps that the free-text note of the batch record is made from. */
export const createDownstream = (flags: Flags, links: Links) => {
  const harvest: HarvestRow[] = [];
  const chromatography_cycle: ChromatographyCycleRow[] = [];
  const pool: PoolRow[] = [];
  const harvestOfBatch = new Map<string, string>();
  const harvestOfCycle = new Map<string, string>();
  const pools: { pool_id: string; cycle_ids: readonly string[] }[] = [];
  const on = flags.derivation_links;

  return {
    tables: { harvest, chromatography_cycle, pool },
    /** One downstream event, in stream order. */
    record: (e: DownstreamEvent): void => {
      switch (e.type) {
        case "harvest_item_created":
          harvestOfBatch.set(e.batch_id, e.harvest_id);
          if (on) {
            harvest.push({ harvest_id: e.harvest_id, batch_id: e.batch_id, harvested_at: e.t });
            links.add("harvested_from", "batch", e.batch_id, "harvest", e.harvest_id, e.t);
          }
          break;
        case "harvest_split":
          for (const cycle_id of e.cycle_ids) {
            harvestOfCycle.set(cycle_id, e.harvest_id);
            if (on) links.add("split_into", "harvest", e.harvest_id, "chromatography_cycle", cycle_id, e.t);
          }
          break;
        case "cycle_eluted":
          if (on) chromatography_cycle.push({ cycle_id: e.cycle_id, harvest_id: e.harvest_id, started_at: e.started_at, eluted_at: e.t });
          break;
        case "pool_formed":
          pools.push({ pool_id: e.pool_id, cycle_ids: e.cycle_ids });
          if (on) {
            pool.push({ pool_id: e.pool_id, formed_at: e.t });
            for (const cycle_id of e.cycle_ids) links.add("pooled_into", "chromatography_cycle", cycle_id, "pool", e.pool_id, e.t);
          }
          break;
        case "pool_sample_drawn":
          if (on) links.add("drawn_as", "pool", e.pool_id, "sample", e.sample_id, e.t);
          break;
      }
    },
    /**
     * `batch.downstream_note` (spec 12.2 rule R7): with `derivation_links` off, the free text that the batch record keeps of the pooling, for a batch that has a harvest item. It names, for each pool
     * that took a cycle of the batch's harvest in the order the pools formed, the pool and the harvests it merges: `P1: H-B1, H-B2; P2: H-B2, H-B3`. A query cannot join it. The format is a decision of
     * S4 batch 3b: the spec fixes the content ("the pooled harvests") and not the text. Null with the flag on, where the edges are the record, and for a batch without a harvest item.
     */
    note: (batch_id: string): string | null => {
      const own = harvestOfBatch.get(batch_id);
      if (on || own === undefined) return null;
      const parts = pools.flatMap(({ pool_id, cycle_ids }) => {
        const harvests = new Set(cycle_ids.flatMap((c) => harvestOfCycle.get(c) ?? []));
        return harvests.has(own) ? [`${pool_id}: ${[...harvests].sort().join(", ")}`] : [];
      });
      return parts.length === 0 ? null : parts.join("; ");
    },
  };
};

export type Downstream = ReturnType<typeof createDownstream>;
