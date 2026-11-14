import type { Param, Profile } from "../../generated/profile.schema";
import { checkParams } from "../../profiles.ts";
import type { ProfileLookup } from "../../profiles.ts";
import { loadScenario } from "../../scenario.ts";
import type { ScenarioConfig } from "../../scenario.ts";
import { checkSeeds } from "./config.ts";

// The config of the shared-HPLC experiment SC15 (data/scenarios/experiments/sc15.json; spec 12.5): which cases, which seeds. A case is one scenario file, a queue policy and the swept inputs. The engine
// reads no file: the caller passes the parsed JSON, and the seed list is written before any run (the rules of every seed list, `checkSeeds`: neutral integers, no repeat, none date-shaped, at least the
// A103 minimum).
//
// The third kind of `set` (the first two, `inputs.*` and `response.*`, are the break-out block of the SC12 config): `profile.<profile_id>.<parameter>` replaces a parameter that exists already in a profile
// the scenario loads, in the unit of the parameter and with the ref it has, so a sweep adds no ledger value (SC15 sweeps `setup_s` of `hplc_titer_sec`, A030).

export interface SharedHplcCaseConfig {
  case_id: string;
  /** The scenario file name without extension. */
  scenario: string;
  /** The queue policy of the case (replaces the scenario's own). */
  policy: string;
  /** The ledger id the policy carries in the file (A035), printed beside it as every input is. */
  policy_ref: string;
  /** The swept profile parameters: path `profile.<profile_id>.<parameter>`, value `{value, unit, ref}`. */
  set: Record<string, Param>;
}

export interface SharedHplcExperimentConfig {
  experiment_id: string;
  seeds: number[];
  cases: SharedHplcCaseConfig[];
}

const KEYS = ["schema_version", "experiment_id", "description", "seeds", "cases"];
const CASE_KEYS = ["case_id", "scenario", "description", "policy", "set"];
const POLICY_KEYS = ["value", "ref"];
const LEDGER_ID = /^[AS]\d{3}$/;
const SETTABLE = /^profile\.([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)$/;

const fail = (why: string): never => {
  throw new Error(`shared-HPLC experiment config: ${why}`);
};

const text = (v: unknown, what: string): string => (typeof v === "string" && v !== "" ? v : fail(`${what} must be a non-empty string`));

const object = (v: unknown, what: string): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${what} must be an object`));

/** The queue policy of a case as the file gives it: `{value, ref}`, the name of the policy and the ledger id it carries (A035); a bare string carries none and is refused. */
const policyOf = (raw: unknown, case_id: string): { value: string; ref: string } => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(`${case_id}: policy must be {value, ref}: the queue policy and its ledger id`);
  const doc = raw as Record<string, unknown>;
  for (const k of Object.keys(doc)) if (!POLICY_KEYS.includes(k)) fail(`unknown key ${k} in a policy`);
  const value = text(doc.value, `${case_id}: policy value`);
  const ref = typeof doc.ref === "string" && LEDGER_ID.test(doc.ref) ? doc.ref : fail(`${case_id}: policy ref ${String(doc.ref)} is not a ledger id (A### or S###)`);
  return { value, ref };
};

const caseOf = (raw: unknown): SharedHplcCaseConfig => {
  const doc = object(raw, "a case");
  for (const k of Object.keys(doc)) if (!CASE_KEYS.includes(k)) fail(`unknown key ${k} in a case`);
  const case_id = text(doc.case_id, "case_id");
  const set = object(doc.set ?? {}, `${case_id}: set`);
  for (const path of Object.keys(set)) if (!SETTABLE.test(path)) fail(`${case_id}: set names ${path}, which is not profile.<profile_id>.<parameter>`);
  checkParams(set, `${case_id}: set`);
  const policy = policyOf(doc.policy, case_id);
  return { case_id, scenario: text(doc.scenario, `${case_id}: scenario`), policy: policy.value, policy_ref: policy.ref, set: set as Record<string, Param> };
};

export const parseSharedHplcConfig = (raw: unknown, minSeeds: number): SharedHplcExperimentConfig => {
  const doc = object(raw, "the document");
  for (const k of Object.keys(doc)) if (!KEYS.includes(k)) fail(`unknown key ${k}`);
  if (doc.schema_version !== "1") fail('schema_version must be "1"');
  const cases = doc.cases;
  if (!Array.isArray(cases) || cases.length === 0) return fail("cases must be a non-empty list");
  const parsed = cases.map(caseOf);
  const dup = parsed.find((c, i) => parsed.findIndex((o) => o.case_id === c.case_id) !== i);
  if (dup) fail(`case ${dup.case_id} is listed twice`);
  return { experiment_id: text(doc.experiment_id, "experiment_id"), seeds: checkSeeds(doc.seeds, minSeeds), cases: parsed };
};

/**
 * The scenario of a case, loaded: the scenario document with the case's queue policy, and a lookup that hands the loader the profiles with the swept parameters put in. A parameter the profile does not have,
 * a unit or a ref other than the parameter's own, or a profile the scenario never loads, is refused (the sweep must change an input that exists, not add one).
 */
export const loadSharedHplcCase = (c: SharedHplcCaseConfig, scenario: unknown, lookup: ProfileLookup): ScenarioConfig => {
  const applied = new Set<string>();
  // the loader treats an error from its lookup as "not in the profile set", so a refusal of the sweep is kept here and thrown in its place
  let refusal: Error | undefined;
  const refuse = (why: string): never => {
    refusal = new Error(`shared-HPLC experiment config: ${c.case_id}: ${why}`);
    throw refusal;
  };
  const swept: ProfileLookup = (kind, id) => {
    const raw = lookup(kind, id);
    const mine = Object.entries(c.set).filter(([path]) => (SETTABLE.exec(path) as RegExpExecArray)[1] === id);
    if (mine.length === 0) return raw;
    const doc = structuredClone(raw) as Profile;
    for (const [path, value] of mine) {
      const name = (SETTABLE.exec(path) as RegExpExecArray)[2] as string;
      const old = doc.params[name] ?? refuse(`the profile ${id} has no parameter ${name} to set`);
      if (old.unit !== value.unit) refuse(`${path} is given in ${value.unit}, the parameter is in ${old.unit}`);
      if (old.ref !== value.ref) refuse(`${path} cites ${value.ref}, the parameter keeps its ref ${old.ref} (a sweep adds no ledger value)`);
      doc.params[name] = structuredClone(value);
      applied.add(path);
    }
    return doc;
  };
  let loaded: ScenarioConfig;
  try {
    loaded = loadScenario({ ...object(scenario, `${c.case_id}: the scenario`), queue_policy: c.policy }, swept);
  } catch (e) {
    throw refusal ?? e;
  }
  for (const path of Object.keys(c.set)) if (!applied.has(path)) fail(`${c.case_id}: the scenario loads no profile ${(SETTABLE.exec(path) as RegExpExecArray)[1]}, so ${path} would change nothing`);
  return loaded;
};
