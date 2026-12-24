import { evaluationSettings } from "../../../evaluate/config.ts";
import { loadProfile } from "../../../profiles.ts";
import type { ProfileLookup } from "../../../profiles.ts";
import type { Architecture } from "../../../record/architecture.ts";
import { loadScenario } from "../../../scenario.ts";
import { breakoutCase } from "../breakout.ts";
import type { BreakoutCase, investigateBreakoutSeed } from "../breakout.ts";
import type { ReviewUsed } from "../open_loop.ts";
import { checkBounds } from "./action_bounds.ts";
import { applyActions, parseActions } from "./actions.ts";
import type { Action, PlantRefusal } from "./actions.ts";
import { checkSeed } from "./challenges.ts";
import type { Refusal } from "./challenges.ts";
import { waitForRuns } from "./plant.ts";
import { architecturesNamed } from "./seed_setup.ts";
import type { LabData, ScenarioDoc as ScenarioDocument } from "./setup.ts";
import { architectureIds } from "./spec.ts";

// The checks of the `breakout` request (lab/breakout.ts; docs/design/lab_ui.md sections 3, 4 and 12) and the loading of the case a checked request names. Plain data only.

const invalid = (message: string): Refusal => ({ ok: false, code: "invalid_spec", message });

export interface ScenarioDoc {
  scenario_id: string;
  profiles: { staff: string };
  breakout: { profile: string; origin: { kind: string } };
  /** The downstream block of S4 (spec 12.2 R3): present when the case has harvests, cycles and pools. */
  downstream?: unknown;
}

/** Whether the case has a downstream block: only then are there downstream items to reach (docs/design/lab_ui.md section 27, item 4). */
export const hasDownstream = (doc: ScenarioDoc): boolean => doc.downstream !== undefined;

/** A `breakout` request that passed its checks (and the plant's `plant_run` of a case, which asks the same): the case, the records and the seed it names, and the scenario document the run reads. */
export interface BreakoutAsk {
  case_id: string;
  /** The case's own document, as the build bundles it. */
  doc: ScenarioDoc;
  /** The lookup of every profile, the event-type profiles of the build among them. */
  lookup: ProfileLookup;
  seed: number;
  /** In the order named, with the operator actions applied to the record halls. */
  architectures: Architecture[];
  actions: Action[];
  /** The document the run loads: the case's own, or a copy with the operator actions applied. */
  source: unknown;
}

/**
 * The checks of the `breakout` request, in their order: the build offers the screen, the case, the architectures, the seed, the shape of the list of actions, then (with actions) `set_capture_path`
 * and the bounds of plant_ui.md section 5.6 against the case's own scenario. The case, the architectures and the seed are user input (a link carries them). `plant_run` of a case calls this
 * same function (plant_ui.md section 6, rule 11), so the two refuse alike.
 */
export const breakoutAsk = (data: LabData, raw: { case: unknown; architectures: unknown; seed: unknown; actions?: unknown }): { ok: true; ask: BreakoutAsk } | Refusal | PlantRefusal => {
  const offer = data.breakout;
  if (offer === undefined) return invalid("this build does not offer the Break-out screen");
  const ids = Object.keys(offer.scenarios);
  if (typeof raw.case !== "string" || !Object.hasOwn(offer.scenarios, raw.case)) return invalid(`unknown case ${JSON.stringify(raw.case)} (offered: ${ids.join(", ")})`);
  if (!Array.isArray(raw.architectures) || raw.architectures.length === 0) return invalid("architectures must be a list that names at least one architecture");
  const offered = architectureIds(data);
  for (const [i, id] of raw.architectures.entries()) {
    if (typeof id !== "string" || !offered.includes(id)) return invalid(`unknown architecture ${JSON.stringify(id)} (offered: ${offered.join(", ")})`);
    if (raw.architectures.indexOf(id) !== i) return invalid(`architecture "${id}" is repeated`);
  }
  const seed = checkSeed(raw.seed);
  if (!seed.ok) return invalid(seed.message);
  const listed = raw.actions === undefined ? null : parseActions(raw.actions);
  if (listed && !listed.ok) return listed;
  const actions = listed?.actions ?? [];

  const doc = offer.scenarios[raw.case] as ScenarioDoc;
  const lookup: ProfileLookup = (kind, id) =>
    kind === "breakout" ? (offer.profiles.find((p) => (p as { profile_id?: string }).profile_id === id) ?? ((): never => { throw new Error(`no bundled breakout profile ${id}`); })()) : data.lookup(kind, id);
  let source: unknown = doc;
  let architectures = architecturesNamed(data, raw.architectures as string[]);
  if (actions.length > 0) {
    const capture = actions.findIndex((a) => a.kind === "set_capture_path");
    if (capture >= 0) return { ok: false, code: "refused", reason: "unknown_target", index: capture, message: `actions[${capture}] (set_capture_path): the break-out records are made without the raw layer, so a capture path would change nothing` };
    const refusal = checkBounds(loadScenario(structuredClone(doc), lookup), seed.seed, architectures.map((a) => a.id), actions);
    if (refusal) return refusal;
    const base = { scenario: structuredClone(doc) as unknown as ScenarioDocument, capture_path: undefined, architectures };
    const applied = applyActions(base, waitForRuns(lookup, base, seed.seed, actions));
    source = applied.scenario;
    architectures = applied.architectures;
  }
  return { ok: true, ask: { case_id: raw.case, doc, lookup, seed: seed.seed, architectures, actions, source } };
};

/** The case of a checked ask, loaded, with what `breakoutTruth` and `investigateBreakoutSeed` take: the staff profile of the samplers, the evaluation settings and the review at its default. */
export const breakoutRunOf = (data: LabData, ask: BreakoutAsk): { c: BreakoutCase; input: Parameters<typeof investigateBreakoutSeed>[2]; review: ReviewUsed } => {
  const c = breakoutCase({ case_id: ask.case_id, scenario: ask.doc.scenario_id, set: {} }, loadScenario(structuredClone(ask.source), ask.lookup));
  const evaluation = evaluationSettings(data.evaluation);
  const review: ReviewUsed = { timing: "next_shift_start", reject_also: [] };
  const staff = loadProfile(ask.lookup("staff", ask.doc.profiles.staff), "staff").params;
  return { c, input: { staff, evaluation, architectures: ask.architectures }, review };
};
