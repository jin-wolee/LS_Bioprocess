import { text } from "../i18n/index.ts";
import type { Lang } from "../i18n/index.ts";
import { clockOf } from "./view.ts";

// The one string form of the clock reading (docs/design/lab_ui.md section 25, item 1): `day 8 08:31` in English, `8일째 08:31` in Korean, from the dictionary text and `clockOf`. For a place that has no element
// to put the parts in: the text of an SVG, the spoken value of the scrubber. Where there is an element, `ClockReading` (ActionRefs.tsx) draws the same text with the day and the time as labels.

export const clockText = (lang: Lang, t: number): string => {
  const c = clockOf(t);
  return text(lang, "plant.clock.reading", { day: String(c.day), time: c.time });
};
