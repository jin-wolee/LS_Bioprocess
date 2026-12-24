import type { ScenePlan } from "../protocol.ts";
import { DAY } from "./clock.ts";
import { instantIn } from "./link.ts";
import { startInstant } from "./view.ts";

// Where the clock of the plant opens (docs/design/plant_ui.md sections 5.5 and 7): after the answer of an operator action it resumes at `resume_at` and plays on if it was playing; otherwise at the
// instant of the link, else where the reader left, else, for a link that follows a sample and names no instant (section 14.6), when its way is whole (an instant outside the run is not used, and the value is given back as the fault, for the notes). Pure.

const SEEN_S = 180; // simulated seconds: a wait the reader sees, a second and a half at the speed the plant opens with (a view constant, not a domain number)
const NOON = DAY / 2;
const WEEKDAYS = 5; // day 0 of the run is a Monday (simulation_spec.md section 2.1)

/**
 * Where the plant opens when nothing names an instant (plant_ui.md section 14.11): the second at which a sample begins to wait in the intake lane for three minutes or longer, on the first weekday morning on which
 * that happens while every reactor is in culture. A run with no such morning (a small plant, a break-out case) opens at the opening of its first shift. Read off the plan, so it is the same for the same run.
 */
export const openingInstant = (plan: ScenePlan): number => {
  const cultures = plan.units.flatMap((u) => (u.start_s === null ? [] : [{ from: u.start_s, to: u.end_s ?? Number.POSITIVE_INFINITY }]));
  const morning = (t: number): boolean => Math.floor(t / DAY) % 7 < WEEKDAYS && t % DAY < NOON;
  const waits = plan.samples.flatMap((s) => (s.arrived_s !== null && (s.visits[0]?.started_s ?? 0) - s.arrived_s >= SEEN_S ? [s.arrived_s] : []));
  const busy = waits.filter((t) => morning(t) && cultures.every((c) => c.from <= t && t < c.to));
  return busy.length === 0 ? startInstant(plan) : Math.min(...busy);
};

/** Where the clock resumes after the accepted answer of an action: the epoch of that answer, `resume_at`, and whether the clock was playing when the reader acted. */
export interface Resume {
  epoch: number;
  t: number;
  play: boolean;
}

export interface Opening {
  /** The instant to seek to, or null for the one the clock was made at (`openingInstant`). */
  t: number | null;
  fault: string | null;
  /** Whether the clock plays on after the seek; null: as it does for any opening (it plays unless the reader prefers reduced motion or an instant was asked for). */
  play: boolean | null;
}

export const openingOf = ({ resume, epoch, linkT, viewT, followT = null, horizon }: { resume: Resume | null; epoch: number | null; linkT: number | null; viewT: number | null; followT?: number | null; horizon: number }): Opening => {
  if (resume !== null && resume.epoch === epoch) return { t: resume.t, fault: null, play: resume.play };
  return { ...instantIn(linkT ?? viewT ?? followT, horizon), play: null };
};
