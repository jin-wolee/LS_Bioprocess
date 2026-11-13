import type { BreakoutMetrics } from "../../../evaluate/breakout_metrics.ts";
import { evaluationSettings } from "../../../evaluate/config.ts";
import type { Investigation } from "../../../record/investigate/investigate.ts";
import { ENGINE_VERSION } from "../../../trace.ts";
import { investigateBreakoutSeed } from "../breakout.ts";
import { parseBreakoutConfig } from "../breakout_config.ts";
import { MYCOPLASMA_NOTE, buildBreakoutReport } from "../breakout_report.ts";
import type { PlantRefusal } from "./actions.ts";
import { breakoutAsk, breakoutRunOf, hasDownstream } from "./breakout_ask.ts";
import type { ScenarioDoc } from "./breakout_ask.ts";
import { observedOf, viewOf } from "./breakout_view.ts";
import type { BreakoutResult, ReportCase } from "./breakout_view.ts";
import type { Refusal } from "./challenges.ts";
import type { LabData } from "./setup.ts";
import { ablationBaseId } from "./spec.ts";

// 2026-10-31 S3g (docs/design/lab_ui.md sections 3, 4 and 12): the `breakout` request. One SC12 case (one of the five bundled scenarios), one seed, the chosen architectures. The truth is run once
// and recorded under every architecture, each record is investigated from the first signal (rule S9) and scored (rule S10), exactly as the experiment SC12 does it for one seed
// (assembly/breakout.ts `investigateBreakoutSeed`, which `runBreakoutSeed` wraps; the investigations are kept because the screen shows the walk-back and the holds, while the experiment keeps only the cells). The numbers
// and their words are the report's: the result is built from `buildBreakoutReport` over this one seed, so the screen cannot differ from the report in a status, a denominator or a reason.
// Plain data only: the truth log, the answer key and the hidden script stay here (spec section 3, rule 2). What leaves is what the report prints of a case as a simulation result.
// The checks of the request are breakout_ask.ts; the result's shape and the builders of its views are breakout_view.ts.

/**
 * The flags that decide what the walk-back can read: lots and the seed parent need the first, equipment the second (rule S8, direction 3), and the derivation edges to the harvests, cycles, pools and
 * pool samples need the third (rules R9 and R10, directions 2 and 3). The page names them from here and types no flag.
 */
export const BREAKOUT_NEEDS = { lots: "material_lot_links", equipment: "equipment_links", derivation: "derivation_links" } as const;

export interface BreakoutCaseInfo {
  /** The scenario id, which is the id of the case. */
  id: string;
  event_type: string;
  origin_kind: string;
  /** The scenario has a downstream block (S4): there are downstream items to reach, and the default records add C without the flag that reaches them. */
  downstream: boolean;
}

export interface BreakoutOffer {
  cases: BreakoutCaseInfo[];
  /** The seed list of the SC12 config (A103, neutral integers). */
  seed_list: number[];
  needs: { lots: string; equipment: string; derivation: string };
}

export type BreakoutAnswer = { ok: true; result: BreakoutResult } | Refusal | PlantRefusal;

/** What the build offers on the Break-out screen, or null when it bundles no break-out data. */
export const breakoutOffer = (data: LabData): BreakoutOffer | null => {
  const b = data.breakout;
  if (b === undefined) return null;
  const profile = (id: string) => b.profiles.find((p) => (p as { profile_id?: string }).profile_id === id) as { contamination_type: string };
  return {
    cases: Object.entries(b.scenarios).map(([id, doc]) => {
      const { breakout } = doc as ScenarioDoc;
      return { id, event_type: profile(breakout.profile).contamination_type, origin_kind: breakout.origin.kind, downstream: hasDownstream(doc as ScenarioDoc) };
    }),
    seed_list: parseBreakoutConfig(b.experiment, evaluationSettings(data.evaluation).min_seeds).seeds,
    needs: { ...BREAKOUT_NEEDS },
  };
};

/**
 * The `breakout` request as the Worker receives it. The case, the architectures and the seed are user input and are checked (`breakoutAsk`); a scenario that fails the engine's own validation
 * throws with the engine's message, and the Worker reports it as `engine_error`.
 *
 * P5c (docs/design/plant_ui.md section 6, rule 9): an optional list of the plant's operator actions, checked as `plant_run` checks them (the shape, then the bounds against the case's own scenario) and applied to
 * the scenario document of the case and to the architectures named. With none, or an empty list, nothing below the check of the list runs and the answer is what it was. A capture path is refused:
 * the break-out records are made without the raw layer, so the action would be accepted and change nothing.
 */
export const answerBreakout = async (data: LabData, raw: { case: unknown; architectures: unknown; seed: unknown; actions?: unknown }): Promise<BreakoutAnswer> => {
  const asked = breakoutAsk(data, raw);
  if (!asked.ok) return asked;
  const { ask } = asked;
  const { c, input, review } = breakoutRunOf(data, ask);
  const { architectures } = ask;
  const evaluation = input.evaluation;
  const { outcome, events, investigations } = await investigateBreakoutSeed(c, ask.seed, input, review);

  const report = buildBreakoutReport(
    { engine_version: ENGINE_VERSION, seeds: [ask.seed], review, cases: [{ case: c, outcomes: [outcome] }] },
    { experiment_id: "lab", min_seeds: evaluation.min_seeds, ablations_of: ablationBaseId(data) },
  );
  const reported = report.cases[0] as ReportCase;
  return {
    ok: true,
    result: {
      kind: "simulation_result", case: ask.case_id, scenario: ask.doc.scenario_id, seed: ask.seed, engine_version: ENGINE_VERSION, architectures: architectures.map((a) => a.id), truth_log_hash: outcome.truth_log_hash,
      event: reported.event, inputs: reported.inputs, topology: reported.topology, observed: observedOf(events), needs: { ...BREAKOUT_NEEDS }, downstream: hasDownstream(ask.doc),
      c29: reported.event.type === "mycoplasma" ? MYCOPLASMA_NOTE : null,
      per_architecture: architectures.map((a, i) => viewOf(investigations[i] as Investigation, outcome.cells[i] as BreakoutMetrics, reported.architectures.find((x) => x.id === a.id)?.rows ?? [])),
    },
  };
};
