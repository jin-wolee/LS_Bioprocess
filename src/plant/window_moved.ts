import type { PlantAction, ScenePlan } from "../protocol.ts";
import { canonicalJson } from "./action_list.ts";
import type { PlantState } from "./plant_state.ts";
import { isCase } from "./spec.ts";

// An analyzer taken down while it is measuring finishes that run, and then its window opens (docs/design/plant_ui.md section 5.3). What the page says of it, read off a plan: before the action is sent, when the run in
// progress ends; after the answer, when the window opened; and beside a result over many seeds, which writes the window at the instant entered (lab_ui.md section 22, item 9). The rule itself is the Worker's;
// engine/tests/plant/window_words.test.ts holds the first two to it. Pure functions, no DOM.

type AnalyzerDown = Extract<PlantAction, { kind: "analyzer_down" }>;

const placeOf = (plan: ScenePlan, a: AnalyzerDown): number => plan.analyzers.findIndex((x) => x.id === a.analyzer);

/** The end of the run the analyzer has begun before the action, its setup included, when that is later than the start of the window; null when there is nothing to wait for. */
export const finishesAt = (plan: ScenePlan, a: AnalyzerDown): number | null => {
  const ends = plan.samples.flatMap((s) => s.visits.filter((v) => v.analyzer === placeOf(plan, a) && v.started_s < a.at && v.ended_s > a.from).map((v) => v.ended_s));
  return ends.length === 0 ? null : Math.max(...ends);
};

/** The instant the window of the action opened at, in the plan made with it, when that is later than the instant entered; null when it opened there. No other window of the analyzer lies in between: the run did. */
export const openedAt = (plan: ScenePlan, a: AnalyzerDown): number | null => {
  const starts = plan.windows.filter((w) => w.kind === "maintenance" && w.analyzer === placeOf(plan, a) && w.from_s >= a.from).map((w) => w.from_s);
  const opened = Math.min(...starts);
  return starts.length === 0 || opened === a.from ? null : opened;
};

/** What Results says beside an action it was handed: the opening of the window in the plant on screen and that plant's seed when the plant moved it, `unknown` when that plant is not the one the action came from, null when there is nothing to say. */
export const windowHere = (plant: PlantState, scenario: string, action: PlantAction): { opened: number; seed: number } | "unknown" | null => {
  if (action.kind !== "analyzer_down") return null;
  const { ready, shown } = plant;
  const key = canonicalJson(action);
  if (ready === null || shown === null || isCase(shown) || shown.run.scenario !== scenario || !shown.actions.some((a) => canonicalJson(a) === key)) return "unknown";
  const opened = openedAt(ready.plan, action);
  return opened === null ? null : { opened, seed: shown.seed };
};
