import { batchOf } from "../asof.ts";
import type { RecordedDataset } from "../types.ts";
import { originBatches } from "./derivation.ts";
import type { DerivationKind } from "./derivation.ts";
import type { Signal, WalkItem } from "./types.ts";

// What the confirming samples say, and which hold waits for which sample (spec 11.8.2 rule S9). A confirming sample is a sample of the record with a confirmatory request (batch 3); its tests are
// the runs of that request and its findings the results with an `outcome`. Nothing here reads the truth: the outcome is what the test lab reported.
//   A hold is released "only when every test of its confirming sample is not_detected, at the last result plus d2"; "at a positive result, at result time plus d2" it becomes quarantine. The first
//   detected result decides at once: the other tests of the sample may still be open.
//   Each signal draws its own confirming samples at its decision (rule S2 as ruled on F8), and a hold waits for one of those (C22): the record tells which by the instant of the draw.

export interface Verdict {
  kind: "positive" | "negative";
  /** The instant the hold is decided: the first detected result, or the last result when none is detected, plus d2. */
  at: number;
}

export interface Confirming {
  sample_id: string;
  /** As the sample row holds it; `governing` only compares it with the unit of a signal, so a null (a pool sample, which is never confirmatory) matches none. */
  unit_id: string | null;
  /** The batch of the confirmed unit when the sample was drawn; null when the record cannot tell. */
  batch_id: string | null;
  /** The instant of the draw: the start of the runs of the sample, which the record stores in every architecture (each test starts at the draw, C5). */
  drawn_at: number;
  /** Null while no result of the sample can decide a hold (a test is still open, or the draw was skipped and ran no test). */
  verdict: Verdict | null;
  /** When the last of its results is in, or null while a test is open. */
  complete_at: number | null;
}

export const confirmingOf = (ds: RecordedDataset, d2: number): Confirming[] =>
  ds.analysis_request.filter((q) => q.purpose === "confirmatory").flatMap((q): Confirming[] => {
    const sample = ds.sample.find((s) => s.sample_id === q.request_id);
    if (!sample) return [];
    const results = ds.result.filter((r) => r.request_id === q.request_id);
    const runs = ds.run.filter((r) => r.request_id === q.request_id);
    const first = results[0];
    const detected = results.filter((r) => r.outcome === "detected").map((r) => r.measured_at);
    const complete_at = runs.length > 0 && runs.every((r) => r.ended_at !== null) && results.length === runs.length ? Math.max(...results.map((r) => r.measured_at)) : null;
    const verdict: Verdict | null = detected.length > 0 ? { kind: "positive", at: Math.min(...detected) + d2 } : complete_at !== null ? { kind: "negative", at: complete_at + d2 } : null;
    return [{ sample_id: q.request_id, unit_id: sample.unit_id, batch_id: first ? batchOf(ds, first) : null, drawn_at: Math.min(...runs.map((r) => r.started_at)), verdict, complete_at }];
  });

/**
 * The confirming sample a hold on an item waits for, among the samples the signal that placed it drew at its decision instant: that of the item's own batch when the signal drew one (a clean
 * sibling is released by its own negative result), else that of the signalling unit (a lot, an equipment item, or a batch the signal did not confirm follows the verdict of the unit whose
 * walk-back reached it). Null when neither exists (the draw was skipped for the budget), and the hold then stays under test.
 */
export const governing = (confirming: readonly Confirming[], batch_id: string | null, signal: Signal, decision_at: number): Confirming | null => {
  const drawn = confirming.filter((c) => c.drawn_at === decision_at);
  return (batch_id === null ? undefined : drawn.find((c) => c.batch_id === batch_id)) ?? drawn.find((c) => c.unit_id === signal.unit_id) ?? null;
};

/**
 * The verdict a hold on a downstream item waits for when it follows the confirming samples of the item's origin batches (S5 review 10; rule R10, C22): the samples of those batches drawn at or before the
 * decision, all of them. Rejected (positive, at the earliest detected result) when any is positive, released (negative, at the latest) only when every one is negative; null (the hold stays under test) while
 * one is pending and none is positive. `undefined` when the rule does not apply, because an origin batch has no such sample (or there is no origin batch): the hold then follows the signalling unit's sample.
 */
export const originVerdict = (confirming: readonly Confirming[], origins: readonly string[], decision_at: number): Verdict | null | undefined => {
  const drawn = origins.map((b) => confirming.filter((c) => c.batch_id === b && c.drawn_at <= decision_at));
  if (drawn.length === 0 || drawn.some((c) => c.length === 0)) return undefined;
  const all = drawn.flat();
  const positive = all.flatMap((c) => (c.verdict?.kind === "positive" ? [c.verdict.at] : []));
  if (positive.length > 0) return { kind: "positive", at: Math.min(...positive) };
  return all.every((c) => c.verdict !== null) ? { kind: "negative", at: Math.max(...all.map((c) => (c.verdict as Verdict).at)) } : null;
};

/** The downstream items of a walk-back, which have no batch of their own (rule R10): a harvest, a pool and a pool result. A lot and an equipment item have none either, and follow the signalling unit. */
const DERIVED = new Set<string>(["harvest", "pool", "result"]);

/**
 * What a hold placed by `signal` at its decision waits for, as a verdict (null: nothing can decide it, it stays under test). A downstream item follows the confirming samples of its origin batches when each
 * has one drawn at or before the decision (`originVerdict`); every other hold, and a downstream item whose origin has a batch without one, follows the sample the signal drew (`governing`, C22).
 */
export const holdVerdict = (ds: RecordedDataset, confirming: readonly Confirming[], item: Pick<WalkItem, "kind" | "id" | "batch">, signal: Signal, decision_at: number): Verdict | null => {
  if (item.batch === null && DERIVED.has(item.kind)) {
    const own = originVerdict(confirming, originBatches(ds, { kind: item.kind as DerivationKind, id: item.id }, decision_at), decision_at);
    if (own !== undefined) return own;
  }
  return governing(confirming, item.batch, signal, decision_at)?.verdict ?? null;
};
