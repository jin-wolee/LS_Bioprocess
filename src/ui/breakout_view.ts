import { plantQuery } from "../plant/link.ts";
import type { BreakoutRow, BreakoutWalkItem, PlantCaseSpec, Request } from "../protocol.ts";
import { seedOf } from "./lineage_form.ts";
import { hashOf } from "./route.ts";
import type { ReadyInfo } from "./state.ts";

// The pure parts of the Break-out screen (docs/design/lab_ui.md sections 3 and 20; spec section 8 and 11.6): the form and its request, how a metric row is read and how the rows of an
// architecture are grouped. Nothing here orders the architectures or combines the metrics into a score; recall is grouped with precision and the false-alarm rate of its direction.

/** The kinds of item that can be held, in the order of the report (spec 12.2 rule R11); harvest and pool are the downstream ones, and a cycle and a pool sample have no hold. */
export const KINDS = ["batch", "material_lot", "equipment", "result", "harvest", "pool"] as const;
export type Kind = (typeof KINDS)[number];
/** The kinds and the identification direction that exist only in a case with a downstream block (lab_ui.md section 27, item 4). */
export const DOWNSTREAM_KINDS: readonly Kind[] = ["harvest", "pool"];
/** The items a walk-back can return, in the order the screen counts them: the kinds that can be held, then the downstream ones that cannot. */
const ITEM_KINDS: readonly string[] = [...KINDS, "chromatography_cycle", "sample"];

export interface BreakoutForm {
  case: string;
  seed: string;
  archs: string[];
  /** The case of the plant the screen was opened from (plant_ui.md section 7, "As built in P7c"): the request then carries the plant's actions. Dropped when the reader changes the run. */
  plant?: PlantCaseSpec;
}

/**
 * The records a case starts with: A, B and C and C with each of the flags that decide what the walk-back can read off (the ablations that show the difference): lots and equipment for direction 3, and,
 * for a case with a downstream block, the flag that reaches the downstream items. For a case without one that last ablation equals C (spec 12.2 rule R12), so it is not offered by default.
 */
export const archsFor = (ready: ReadyInfo, caseId: string): string[] => {
  const offer = ready.breakout;
  const downstream = offer?.cases.find((c) => c.id === caseId)?.downstream ?? false;
  const needed: string[] = offer ? [offer.needs.lots, offer.needs.equipment, ...(downstream ? [offer.needs.derivation] : [])] : [];
  return ready.presets.filter((p) => p.role === "preset" || (p.ablated_flag !== null && needed.includes(p.ablated_flag))).map((p) => p.id);
};

/** The first case, the first seed of the list, and the records of that case. */
export const defaultBreakoutForm = (ready: ReadyInfo): BreakoutForm => {
  const offer = ready.breakout;
  const first = offer?.cases[0]?.id ?? "";
  return { case: first, seed: String(offer?.seed_list[0] ?? ""), archs: archsFor(ready, first) };
};

/** The architectures ticked, in the order `ready` lists them (the order in which they were ticked says nothing). */
export const selectedArchitectures = (form: BreakoutForm, ready: ReadyInfo): string[] => ready.presets.map((p) => p.id).filter((id) => form.archs.includes(id));

/** The `breakout` request of a form, or null while the form cannot make one. */
export const breakoutRequest = (form: BreakoutForm, ready: ReadyInfo, id: number): Request | null => {
  const seed = seedOf(form.seed);
  const architectures = selectedArchitectures(form, ready);
  if (ready.breakout === null || seed === null || architectures.length === 0 || !ready.breakout.cases.some((c) => c.id === form.case)) return null;
  return { type: "breakout", id, case: form.case, architectures, seed, ...(form.plant && { actions: form.plant.actions }) };
};

/** The form of a screen opened from the plant: the plant's case, seed and halls, with the plant kept so that the request carries its actions (an empty list included, as Lineage's does). */
export const plantBreakoutForm = (plant: PlantCaseSpec): BreakoutForm => ({ case: plant.case, seed: String(plant.seed), archs: plant.architectures, plant });

/** A change of the form. The run the plant shows is a case, a seed and the records; change any of them and the form is the reader's own (the plant's actions are not theirs to keep). */
export const editBreakout = (form: BreakoutForm, patch: Partial<BreakoutForm>): BreakoutForm => {
  const next = { ...form, ...patch };
  if (!["case", "seed", "archs"].some((k) => k in patch)) return next;
  const own: BreakoutForm = { ...next };
  delete own.plant;
  return own;
};

/** The case changed: the records follow the case while the reader has not changed them (they are the default set of the case left), and stay as the reader made them otherwise. */
export const changeCase = (form: BreakoutForm, ready: ReadyInfo, caseId: string): BreakoutForm => {
  const kept = archsFor(ready, form.case);
  const untouched = form.archs.length === kept.length && kept.every((id) => form.archs.includes(id));
  return editBreakout(form, { case: caseId, ...(untouched && { archs: archsFor(ready, caseId) }) });
};

/** The link from the screen to the plant on this case, seed and records (plant_ui.md section 7), or null while the form cannot make a request (and in a build that offers no case). It runs nothing. */
export const caseLink = (form: BreakoutForm, ready: ReadyInfo, engine: string): string | null => {
  const request = breakoutRequest(form, ready, 0);
  return request?.type === "breakout" ? hashOf("plant", plantQuery({ case: request.case, architectures: request.architectures, seed: request.seed, actions: [] }, { engine })) : null;
};

export type Cell = { kind: "not_reachable" } | { kind: "undefined"; num: number | null; den: number | null } | { kind: "share"; num: number; den: number; value: number } | { kind: "time"; seconds: number };

/**
 * How a row is read. A direction 3 row of a record that cannot read direction 3 is not reachable, whatever its other fields say: the walk-back could not look, which is not an empty set found
 * and not a recall of 0. A zero denominator is undefined, never 0 and never 1.
 */
export const cellOf = (row: BreakoutRow): Cell => {
  if (row.status === "not_reachable") return { kind: "not_reachable" };
  if (row.value === null) return { kind: "undefined", num: row.num, den: row.den };
  if (row.num === null || row.den === null) return { kind: "time", seconds: row.value };
  return { kind: "share", num: row.num, den: row.den, value: row.value };
};

export interface Containment {
  kind: Kind;
  contained: BreakoutRow;
  median: BreakoutRow;
  p90: BreakoutRow;
}
export interface Identification {
  direction: 1 | 2 | 3;
  recall: BreakoutRow;
  precision: BreakoutRow;
  false_alarm: BreakoutRow;
}
export interface MetricGroups {
  containment: Containment[];
  identification: Identification[];
  released: BreakoutRow;
  retro: BreakoutRow;
}

/** The 29 rows of an architecture in the groups the screen shows (the 20 of S3, then the harvest and pool containment and direction 2 of S4). A row the report lacks is a defect of the report and is named, because a screen that shows recall alone breaks rule 3 of spec section 8. */
export const groupMetrics = (rows: readonly BreakoutRow[]): MetricGroups => {
  const need = (metric: string): BreakoutRow => rows.find((r) => r.metric === metric) ?? ((): never => { throw new Error(`the report lacks the row ${metric}`); })();
  return {
    containment: KINDS.map((kind) => ({ kind, contained: need(`containment.${kind}.contained`), median: need(`containment.${kind}.median_s`), p90: need(`containment.${kind}.p90_s`) })),
    identification: ([1, 2, 3] as const).map((direction) => ({
      direction,
      recall: need(`identification.direction_${direction}.recall`),
      precision: need(`identification.direction_${direction}.precision`),
      false_alarm: need(`identification.direction_${direction}.false_alarm`),
    })),
    released: need("released_before_containment"),
    retro: need("retro_flag_completeness"),
  };
};

/** Seconds as hours for the eye, at most two decimals. */
export const hoursText = (seconds: number): string => String(Number((seconds / 3600).toFixed(2)));

/** The items of a walk-back counted by kind, in the order of ITEM_KINDS (a kind the report adds later follows them); a kind with none is absent (an empty set is stated by the screen, not by a row of zeros). */
export const countsByKind = (items: readonly BreakoutWalkItem[]): { kind: string; count: number }[] =>
  [...new Set([...ITEM_KINDS, ...items.map((i) => i.kind)])].flatMap((kind) => {
    const count = items.filter((i) => i.kind === kind).length;
    return count > 0 ? [{ kind, count }] : [];
  });
