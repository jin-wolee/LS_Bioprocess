import { poolOriginTruth } from "../../../evaluate/pool_truth.ts";
import { derivationEdges, originBatches } from "../../../record/investigate/derivation.ts";
import type { DerivationEdge, DerivationRecord } from "../../../record/investigate/derivation.ts";
import type { RecordedDataset } from "../../../record/types.ts";
import type { ScenarioRun } from "../../../run.ts";
import type { RefValue } from "./catalogue.ts";
import type { LineageColumn, LineageEdge, LineageField, LineageNode, SampleRecord } from "./lineage.ts";
import { verdict } from "./questions.ts";
import type { Verdict } from "./questions.ts";

// S4 batch 6 (docs/design/lab_ui.md section 27, item 2): the lineage of a pool sample. A pool sample has no unit and no batch (data_model 17.1), so it is not asked the three questions of section 8; it is
// asked which batches it is from (the origin query of spec 12.2 rule R9) and when it was drawn. A record column draws the provenance the record holds: the batch, harvest, Protein A cycle and pool rows
// that lead to the sample, joined by the four derivation edges, walked back from the sample. With `derivation_links` off there are none, the batch rows keep a free-text note, and the picture says so.

/** What the truth log says of a pool sample: its pool, the instant drawn and the batches whose material is in it (sorted). No unit and no process context exist. */
export interface PoolTruth {
  sample_id: string;
  pool_id: string;
  sampled_at: number;
  origin: string[];
}

type Events = Pick<ScenarioRun, "events">;

export const poolSampleTruth = (run: Events, sample_id: string): PoolTruth | null => {
  const drawn = run.events.find((e) => e.type === "pool_sample_drawn" && e.sample_id === sample_id);
  if (drawn?.type !== "pool_sample_drawn") return null;
  const origin = poolOriginTruth(run.events, 0).samples.find((s) => s.sample_id === sample_id)?.origin ?? [];
  return { sample_id, pool_id: drawn.pool_id, sampled_at: drawn.t, origin: [...origin] };
};

/** The pool sample with the lowest id, by plain string order, or null when the run has none. */
export const firstPoolSample = (run: Events): PoolTruth | null => {
  const ids = run.events.flatMap((e) => (e.type === "pool_sample_drawn" ? [e.sample_id] : [])).sort();
  return ids[0] === undefined ? null : poolSampleTruth(run, ids[0]);
};

/** The answer of a record to "which batches is this from?": the origin set of R9, or null when the record returns the empty set (nothing it stores can answer). Judged against the truth set. */
export const originQuestion = (ds: DerivationRecord, sample_id: string, truth: readonly string[]): { answer: string[] | null; verdict: Verdict } => {
  const set = originBatches(ds, { kind: "sample", id: sample_id });
  const answer = set.length === 0 ? null : set;
  return { answer, verdict: verdict(answer, [...truth]) };
};

const field = (name: string, value: string | number | null | undefined): LineageField => ({ name, value: value ?? null });
const idOf = (table: string, key: string): string => `${table}:${key}`;

/** The rows a derivation edge points at or from, as nodes: the row when the record holds it, else its key alone (a cycle has a row from its elution only, data_model 17.3). */
const nodeOf = (ds: RecordedDataset, kind: string, key: string): LineageNode => {
  const fields = ((): LineageField[] => {
    switch (kind) {
      case "batch": { const b = ds.batch.find((x) => x.batch_id === key); return [field("batch_id", key), field("unit_id", b?.unit_id)]; }
      case "harvest": { const h = ds.harvest?.find((x) => x.harvest_id === key); return [field("harvest_id", key), field("batch_id", h?.batch_id), field("harvested_at", h?.harvested_at)]; }
      case "chromatography_cycle": { const c = ds.chromatography_cycle?.find((x) => x.cycle_id === key); return [field("cycle_id", key), field("harvest_id", c?.harvest_id), field("started_at", c?.started_at), field("eluted_at", c?.eluted_at)]; }
      default: { const p = ds.pool?.find((x) => x.pool_id === key); return [field("pool_id", key), field("formed_at", p?.formed_at)]; }
    }
  })();
  return { id: idOf(kind, key), table: kind, key, fields };
};

/** The batches, harvests, cycles and pool that lead to the sample along the derivation edges the record holds (all rows), and the edges between them; none without the flag. */
const provenance = (ds: RecordedDataset, sample_id: string): { nodes: LineageNode[]; edges: LineageEdge[] } => {
  const held = derivationEdges(ds, undefined);
  const into = (kind: string, id: string): DerivationEdge[] => held.filter((e) => e.to_kind === kind && e.to_id === id);
  const seen = new Set<string>([idOf("sample", sample_id)]);
  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];
  for (const queue = [{ kind: "sample", id: sample_id }]; queue.length > 0; ) {
    const here = queue.shift() as { kind: string; id: string };
    for (const e of into(here.kind, here.id)) {
      edges.push({ from: idOf(e.from_kind, e.from_id), to: idOf(here.kind, here.id), relation: e.relation });
      if (seen.has(idOf(e.from_kind, e.from_id))) continue;
      seen.add(idOf(e.from_kind, e.from_id));
      nodes.push(nodeOf(ds, e.from_kind, e.from_id));
      queue.push({ kind: e.from_kind, id: e.from_id });
    }
  }
  return { nodes, edges };
};

/**
 * What a record without the flag keeps of the pooling: the batch rows whose free-text note names the pool as the start of one of its parts (`<pool>: <harvests>; ...`, spec 12.2 rule R7). They are
 * nodes with no edge, because a person reads a note and a query cannot join it; the sample's link to its pool ends in a gap.
 */
const notes = (ds: RecordedDataset, pool_id: string, sample_id: string): { nodes: LineageNode[]; edges: LineageEdge[] } => ({
  nodes: ds.batch
    .filter((b) => (b.downstream_note ?? "").split("; ").some((part) => part.startsWith(`${pool_id}: `)))
    .map((b): LineageNode => ({ id: idOf("batch", b.batch_id), table: "batch", key: b.batch_id, fields: [field("batch_id", b.batch_id), field("unit_id", b.unit_id), field("downstream_note", b.downstream_note)] })),
  edges: [{ from: idOf("sample", sample_id), to: null, relation: "drawn_as" }],
});

/** One column of the view of a pool sample: the rows of `base` (the sample, its request, runs and results) with the provenance or the notes in front, and the two questions. */
export const poolColumn = (ds: RecordedDataset, truth: PoolTruth, base: SampleRecord): LineageColumn => {
  const found = ds.architecture.flags.derivation_links ? provenance(ds, truth.sample_id) : notes(ds, truth.pool_id, truth.sample_id);
  const row = ds.sample.find((s) => s.sample_id === truth.sample_id);
  const origin = originQuestion(ds, truth.sample_id, truth.origin);
  return {
    ...base,
    nodes: [...found.nodes, ...base.nodes],
    edges: [...found.edges, ...base.edges],
    answers: [
      { question: "origin", answer: origin.answer, verdict: origin.verdict },
      { question: "sampled_at", answer: row?.sampled_at ?? null, verdict: verdict(row?.sampled_at ?? null, truth.sampled_at) },
    ],
    realised_errors: [],
  };
};

interface Parameter {
  value: number;
  unit: string;
  ref: string;
}
interface PoolDoc {
  settings: Record<string, Parameter>;
  downstream?: {
    cycle_plan: { cycles: { start: Parameter }[] }[];
    pooling_plan: { formed_after: Parameter }[];
    pool_sample_delay: Parameter;
  };
}

/** The inputs the figures of a pool sample rest on, from the scenario document: the pool truth map (A230, A231), the size of the plan (A232, A233) and the delay of the draw (A234), each with its ledger id. */
export const poolInputs = (doc: unknown): RefValue[] => {
  const d = doc as PoolDoc;
  const plan = d.downstream;
  if (plan === undefined) return [];
  const cycles = plan.cycle_plan.reduce((n, u) => n + u.cycles.length, 0);
  return [
    { name: "pool_titer_g_per_l", ...(d.settings.pool_titer_g_per_l as Parameter) },
    { name: "pool_sec_hmw_pct", ...(d.settings.pool_sec_hmw_pct as Parameter) },
    { name: "cycles_in_plan", value: cycles, unit: "cycles", ref: (plan.cycle_plan[0]?.cycles[0]?.start.ref as string) },
    { name: "pools_in_plan", value: plan.pooling_plan.length, unit: "pools", ref: (plan.pooling_plan[0]?.formed_after.ref as string) },
    { name: "pool_sample_delay", ...plan.pool_sample_delay },
  ];
};
