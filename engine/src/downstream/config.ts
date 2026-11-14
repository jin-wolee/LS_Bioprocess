import { hoursText } from "../breakout/config.ts";
import { unitInfo } from "../breakout/plan.ts";
import type { BreakoutPlan } from "../breakout/plan.ts";
import type { Param } from "../generated/profile.schema";
import type { Scenario } from "../generated/scenario.schema";
import { batchIdOf } from "../process.ts";
import type { ProcessConfig } from "../process.ts";
import { checkParams } from "../profiles.ts";
import type { Params } from "../profiles.ts";

// The `downstream` block of a scenario (spec 12.1, 12.2 rules R1 to R4 and R14; data/schemas/scenario.schema.json), read into seconds and checked before anything runs: the three inputs without a
// default (the cycle plan A232, the pooling plan A233, the pool sample delay A234), the plan's own consistency, the units it names (with the break-out plan at hand), and the pool truth map of rule
// R4 (A230, A231), which the scenario gives as two settings. What needs a harvest instant, which only the run knows (the rule A013 can harvest before the scheduled end), is checked after the
// process run (`checkDownstream`, items.ts). Every refusal names the input at fault and its ledger id.

/** One Protein A cycle of a harvest (rule R2): `C-<batch>-<i>`, its start and its end (the elution) as offsets from the harvest instant. */
export interface CycleSpec { cycle_id: string; start_s: number; end_s: number }
/** The harvest item `H-<batch>` of a unit the cycle plan names (rule R1), with its cycles in plan order. */
export interface HarvestSpec { unit_id: string; batch_id: string; harvest_id: string; cycles: CycleSpec[] }
/** A pool (rule R3): its member cycles and the offset of its forming from the end of the last member. */
export interface PoolSpec { pool_id: string; cycle_ids: string[]; formed_after_s: number }
/** The pool truth map (rule R4): the true titer (g/L, A230) and SEC HMW share (%, A231) of every pool sample; not a culture state. */
export interface PoolTruth { titer: number; sec_hmw: number }

export interface DownstreamConfig {
  harvests: HarvestSpec[];
  pools: PoolSpec[];
  /** A234: from the forming of a pool to the draw of its sample. */
  sample_delay_s: number;
  truth: PoolTruth;
}

type Block = NonNullable<Scenario["downstream"]>;

/** The settings that carry the pool truth map: name, unit, ledger id, what it is, and the bound the engine holds it to (a titer is above 0, a share lies from 0 to 100). */
const TRUTH_SETTINGS = [
  ["titer", "pool_titer_g_per_l", "g/L", "A230", "the true titer of every pool sample", (v: number) => v > 0, "be above 0"],
  ["sec_hmw", "pool_sec_hmw_pct", "%", "A231", "the true SEC HMW share of every pool sample", (v: number) => v >= 0 && v <= 100, "lie from 0 to 100"],
] as const;

/**
 * The keys of the block (the schema's `additionalProperties` is false) and the ids a pool may not take: what the run issues or can issue, by pattern (batch `B-<unit>`, harvest `H-<batch>`, cycle `C-<batch>-<i>`,
 * the routine and confirming samples; S5 batch 2: the result ids `R<n>` and `R<n>-<m>` of results.ts, `CR<n>` of a confirming result (breakout.ts) and `RF<n>` of a retro-flag version (rules_holds.ts), and a run id
 * `<request>/<attempt>/<visit>` of recorder.ts and breakout.ts), because the SQL walk reads an id and no kind.
 */
const KEYS = ["cycle_plan", "pooling_plan", "pool_sample_delay"];
const ISSUED = [
  [/^B-U\d+$/, "a batch id"], [/^H-B-U\d+$/, "a harvest id"], [/^C-B-U\d+-\d+$/, "a cycle id"], [/^U\d+-D\d+-\d+$/, "a routine sample id"], [/^U\d+(-SIG)?-CONF$/, "a confirming sample id"],
  [/^(R|CR|RF)\d+(-\d+)?$/, "a result id"], [/^.+\/\d+\/\d+$/, "a run id"],
] as const;

/** `c` and `plan` are the process settings and the break-out plan of the loader (the plan absent without a break-out block): a named harvest must be of a unit of the run that is not stopped. */
export const loadDownstream = (d: Block, scenario: string, settings: Params, c: ProcessConfig, plan?: BreakoutPlan): DownstreamConfig => {
  const fail = (m: string): never => {
    throw new Error(`scenario ${scenario}: downstream ${m}`);
  };
  if (d === null || typeof d !== "object" || Array.isArray(d)) fail(`is ${(d as unknown) === null ? "null" : "not an object"}; it must be an object with cycle_plan (A232), pooling_plan (A233) and pool_sample_delay (A234), or the key must be left out`);
  for (const key of Object.keys(d)) if (!KEYS.includes(key)) fail(`has the unknown key ${key}; the block has cycle_plan, pooling_plan and pool_sample_delay and nothing else (A232, A233, A234)`);
  const inputs = [["cycle_plan", "A232", "which harvests are split over which Protein A cycles, and when"], ["pooling_plan", "A233", "which cycles are merged into which pool, and when"], ["pool_sample_delay", "A234", "the time from the forming of a pool to the draw of its sample"]] as const;
  for (const [name, ref, what] of inputs) if ((d as Partial<Block>)[name] === undefined) fail(`needs the input ${name} (${ref}, ${what}); it has no default and the scenario must give it`);
  for (const [name, ref] of [["cycle_plan", "A232"], ["pooling_plan", "A233"]] as const) {
    if (!Array.isArray(d[name])) fail(`${name} must be a list (${ref})`);
    if (d[name].length === 0) fail(`${name} is empty; it needs at least one entry (${ref})`);
  }
  const truth = Object.fromEntries(TRUTH_SETTINGS.map(([key, name, unit, ref, what, inBounds, bound]) => {
    const p = settings[name] ?? fail(`needs the setting ${name} (${ref}, ${what}, in ${unit}); the scenario must give it`);
    if (p.unit !== unit) fail(`setting ${name} has unit ${p.unit}, the engine expects ${unit} (${ref})`);
    return [key, inBounds(p.value) ? p.value : fail(`setting ${name} is ${p.value} ${unit}, which must ${bound} (${ref})`)];
  })) as unknown as PoolTruth;

  /** An offset in whole minutes (A200), at or after the item it is counted from (data_model 17.4, K10: each item is later than the one it is made from). */
  const offset = (p: Param, where: string, ref: string): number => {
    checkParams({ [where]: p }, `scenario ${scenario}: downstream`);
    if (p.unit !== "min") fail(`${where} has unit ${p.unit}, the engine expects min (${ref})`);
    if (!Number.isInteger(p.value)) fail(`${where} ${p.value} min is not a whole minute (A200)`);
    if (p.value < 0) fail(`${where} ${p.value} min must not be negative (${ref})`);
    return p.value * 60;
  };

  const harvests: HarvestSpec[] = [];
  for (const h of d.cycle_plan) {
    if (harvests.some((x) => x.unit_id === h.unit_id)) fail(`cycle_plan names ${h.unit_id} twice; a batch has one harvest (A232)`);
    if (!unitInfo(c, h.unit_id)) fail(`cycle_plan names ${h.unit_id}, which is not a unit of the run (A232)`);
    const stop = plan?.units.find((u) => u.unit_id === h.unit_id)?.stop_s;
    if (stop !== undefined) fail(`cycle_plan names ${h.unit_id}, which the break-out plan stops at ${hoursText(stop)} h: a stopped unit is never harvested (A232, spec 12.2 rule R1)`);
    if ((h.cycles ?? []).length === 0) fail(`cycle_plan has no cycle for ${h.unit_id} (A232)`);
    const batch_id = batchIdOf(h.unit_id);
    const cycles = h.cycles.map((k, i): CycleSpec => {
      const where = `cycle_plan ${h.unit_id} cycle ${i + 1}`;
      const start_s = offset(k.start, `${where} start`, "A232");
      const end_s = offset(k.end, `${where} end`, "A232");
      if (end_s <= start_s) fail(`${where} ends at ${end_s / 60} min, not after its start at ${start_s / 60} min (A232)`);
      return { cycle_id: `C-${batch_id}-${i + 1}`, start_s, end_s };
    });
    cycles.forEach((x, i) => cycles.forEach((y, j) => {
      if (i < j && x.start_s < y.end_s && y.start_s < x.end_s) fail(`cycle_plan ${h.unit_id} cycles ${i + 1} and ${j + 1} overlap (A232)`);
    }));
    harvests.push({ unit_id: h.unit_id, batch_id, harvest_id: `H-${batch_id}`, cycles });
  }

  // every cycle in exactly one pool (rule R3)
  const known = new Set(harvests.flatMap((h) => h.cycles.map((k) => k.cycle_id)));
  const poolOf = new Map<string, string>();
  const pools: PoolSpec[] = [];
  for (const [i, p] of d.pooling_plan.entries()) {
    if (typeof p?.pool_id !== "string") fail(`pooling_plan entry ${i + 1} has a pool_id that is not text (A233)`);
    if (p.pool_id === "" || /[:;]/.test(p.pool_id)) fail(`pooling_plan has the pool id ${JSON.stringify(p.pool_id)}, which must be text with at least one character and no ':' or ';', the separators of batch.downstream_note (A233, data_model section 17.2)`);
    const issued = ISSUED.find(([re]) => re.test(p.pool_id));
    if (issued) fail(`pooling_plan names the pool id ${p.pool_id}, which is ${issued[1]} that the run issues or can issue; a pool id must differ from every such id (A233, data_model section 17.1)`);
    if (pools.some((x) => x.pool_id === p.pool_id)) fail(`pooling_plan names the pool ${p.pool_id} twice (A233)`);
    if ((p.cycles ?? []).length === 0) fail(`pooling_plan ${p.pool_id} has no member cycle (A233)`);
    for (const id of p.cycles) {
      if (!known.has(id)) fail(`pooling_plan ${p.pool_id} names ${id}, which the cycle plan does not have (A232, A233)`);
      const other = poolOf.get(id);
      if (other !== undefined) fail(`pooling_plan: the cycle ${id} is in the pools ${other} and ${p.pool_id}; every cycle is in exactly one pool (A233)`);
      poolOf.set(id, p.pool_id);
    }
    pools.push({ pool_id: p.pool_id, cycle_ids: [...p.cycles], formed_after_s: offset(p.formed_after, `pooling_plan ${p.pool_id} formed_after`, "A233") });
  }
  // the sample of a pool is `<pool>-S1` and its aliquot `<pool>-S1-A1` (items.ts): another pool may not take either id
  for (const { pool_id } of pools) {
    for (const [id, what] of [[`${pool_id}-S1`, "the sample"], [`${pool_id}-S1-A1`, "the aliquot"]] as const) {
      if (pools.some((x) => x.pool_id === id)) fail(`pooling_plan names the pool id ${id}, which is ${what} of the pool ${pool_id}; a pool id must differ from every id the run issues (A233, data_model section 17.1)`);
    }
  }
  for (const id of known) if (!poolOf.has(id)) fail(`pooling_plan: the cycle ${id} is in no pool; every cycle is in exactly one pool (A233)`);

  return { harvests, pools, sample_delay_s: offset(d.pool_sample_delay, "pool_sample_delay", "A234"), truth };
};
