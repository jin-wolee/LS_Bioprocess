import { runProcess } from "../process.ts";
import type { ProcessConfig, ProcessRun } from "../process.ts";
import { createRng } from "../rng.ts";
import { runSampling } from "../sampling.ts";
import type { ScenarioConfig } from "../scenario.ts";
import { hoursText } from "./config.ts";
import type { BreakoutConfig } from "./config.ts";
import { planBreakout, signalling } from "./plan.ts";
import type { BreakoutPlan } from "./plan.ts";

// What the run needs of a break-out block before the process runs: the plan, the process settings with the stops and the seed lots added, and a check afterwards that the units ended
// where the script said.

/**
 * The plan of the run. Every origin but a named sampling draw is planned from the settings alone. A sampling origin starts at the instant of a draw, which only a run knows: the plan
 * takes it from the same scenario run without the event, on a stream factory of its own so that the keys of the real run are asked for once. The draws of a sample are keyed by its id, so
 * the named draw falls at the same instant in the real run (it is before the stop it causes).
 */
export const scriptOf = (cfg: ScenarioConfig, b: BreakoutConfig): BreakoutPlan => {
  if (b.origin.kind !== "sampling") return planBreakout(b, cfg.scenario_id, cfg.process);
  const probe = createRng();
  const draws = runSampling(cfg.sampling, runProcess(cfg.process, cfg.seed, probe), cfg.seed, probe).samples;
  return planBreakout(b, cfg.scenario_id, cfg.process, (id) => draws.find((s) => s.sample_id === id && s.state === "drawn")?.drawn_s);
};

/**
 * The process settings of the run: the scenario's, plus one stop per signalling unit (a silent unit has none, rule R13), the multiplier moments of the event type (rule S13) per affected unit, the
 * seed lot of each unit the topology names, and the pH ramp of each affected unit when the type moves pH, so that a sample drawn from it carries the pH its sensor's truth has (one pH truth, C1).
 */
export const withScript = (c: ProcessConfig, plan: BreakoutPlan): ProcessConfig => {
  const phRamps = Object.fromEntries(plan.units.flatMap((u) => (u.ph_ramp === undefined ? [] : [[u.unit_id, u.ph_ramp]])));
  return {
    ...c,
    scripted: [
      ...c.scripted,
      ...signalling(plan).map((u) => ({ type: "stop" as const, unit_id: u.unit_id, at_s: u.stop_s })),
      ...plan.units.flatMap((u) => u.effects.map((e) => ({ type: "multiplier" as const, unit_id: u.unit_id, ...e }))),
    ],
    ...(Object.keys(plan.seedLots).length > 0 && { seedLots: plan.seedLots }),
    ...(Object.keys(phRamps).length > 0 && { phRamps }),
  };
};

/** A signalling unit that ended before its stop (the harvest rule took it first) would leave a script that did not happen: the run says so instead of logging it. A silent unit has no stop (R13). */
export const checkStops = (scenario: string, plan: BreakoutPlan, proc: ProcessRun): void => {
  for (const u of signalling(plan)) {
    const end = proc.byUnit.get(u.unit_id)?.harvested_s;
    if (end !== u.stop_s) throw new Error(`scenario ${scenario}: ${u.unit_id} ended at ${String(end)} s, not at its scripted stop ${u.stop_s} s (the harvest rule ended it first)`);
  }
};

const TOUCH: Record<BreakoutPlan["origin"]["kind"], string> = {
  seed_lot: "be inoculated from the contaminated seed lot",
  medium_lot: "consume the contaminated medium lot",
  shared_equipment: "use the contaminated equipment item",
  unit_equipment: "get its own equipment contaminated, the origin being",
  sampling: "take the named draw",
};

/**
 * An affected unit that the harvest rule (A013) or its schedule ended before its scripted consumption or use of the origin was never exposed to it: the log would give it a contamination onset (and the
 * answer key a batch the lot never reached) with no record of the consumption, which `breakoutEvents` leaves out for a unit that has ended. The loader cannot know the rule's harvest instant, so the run
 * says so after the process run, as `checkStops` does for a stop (spec 11.8.2 rule S1; S5 review finding 1). A stopped unit ends after its signal, so it is never refused here.
 */
export const checkExposure = (scenario: string, plan: BreakoutPlan, proc: ProcessRun): void => {
  for (const u of plan.units) {
    const end = proc.byUnit.get(u.unit_id)?.harvested_s;
    if (end !== undefined && u.onset_s >= end) {
      throw new Error(
        `scenario ${scenario}: breakout ${u.unit_id} ends at ${hoursText(end)} h (the harvest rule A013 or its schedule), but the script has it ${TOUCH[plan.origin.kind]} ${plan.origin.id} at ${hoursText(u.onset_s)} h; ` +
          `a unit the origin never reaches gets no contamination onset (spec 11.8.2 rule S1), so move that instant before the unit's end or its end after it`,
      );
    }
  }
};
