import { DAY } from "./clock.ts";
import { clockOf } from "./view.ts";

// Which days of the run carry a label under the scrubber (docs/design/plant_ui.md section 4.2, "As built in S5 R3"). Layout only: the instants are the plan's horizon and whole days of it; the page derives no other quantity.

export interface DayMark {
  /** The day of the run the label names (day 0 is the first). */
  day: number;
  /** Where its tick stands, in seconds of the run. */
  at_s: number;
  edge: "start" | "mid" | "end";
}

/** The step between the labels in the middle of the run, in days. */
const STEP_DAYS = 7;
/** A label in the middle stands at least this many days short of the end, so the end's label has room. A number is about 14 px wide, the box of the scrubber is 256 px at least and five days of a run of 42 days are 28 px of the 240 px of its range. */
const MIN_GAP_DAYS = 5;

/** The start, every seventh day that is at least five days short of the end, and the end (named by the day the clock reads there). */
export const labelledDays = (horizon_s: number): DayMark[] => {
  const end = clockOf(horizon_s).day;
  const mid: DayMark[] = [];
  for (let day = STEP_DAYS; day <= end - MIN_GAP_DAYS; day += STEP_DAYS) mid.push({ day, at_s: day * DAY, edge: "mid" });
  return [{ day: 0, at_s: 0, edge: "start" }, ...mid, { day: end, at_s: horizon_s, edge: "end" }];
};
