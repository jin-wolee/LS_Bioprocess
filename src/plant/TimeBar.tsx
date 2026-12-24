import { useContext } from "preact/hooks";
import { text } from "../i18n/index.ts";
import type { ScenePlan } from "../protocol.ts";
import { Label, LangContext, T } from "../ui/T.tsx";
import { ClockReading } from "./ActionRefs.tsx";
import { DAY, SPEEDS } from "./clock.ts";
import { clockText } from "./clock_text.ts";
import type { Playback } from "./playback.ts";
import { labelledDays } from "./time_marks.ts";
import { usePlayback } from "./usePlayback.ts";

// The controls of the clock (docs/design/plant_ui.md section 4.2): play and pause, the step to the previous and the next event, the four speed presets and the scrubber over the run with a tick at
// every day boundary. DOM controls, all reachable by the keyboard; the speed and the clock reading are labels. The keys that do the same (Space, the number keys, the comma and the period, the
// brackets) are the route's, and the section Keys of the rail lists them (section 13.2). With an object picked (P5b) the step buttons go to the previous and the next event of that object (`times`), and over the whole floor with none. The scrubber says what it is
// ("As built in S5 R3"): a visible name that is its accessible name, the clock reading beside it, a day label under the start (it names the unit), the end and every seventh day, and one sentence for the tooltip and the
// description: the run is computed in advance up to its horizon and playback stops at the end.

const SCRUB_ID = "plant-time-scrub";
const NOTE_ID = "plant-time-note";

/** `still`: there is no scene, whose frames are what a playing clock runs on (section 4.2), so the bar has the slider and the steps and offers no play and no speed (section 16.3). */
export function TimeBar({ plan, playback, times, still = false }: { plan: ScenePlan; playback: Playback; times?: readonly number[]; still?: boolean }) {
  const lang = useContext(LangContext);
  const playing = usePlayback(playback, (c) => c.playing);
  const speed = usePlayback(playback, (c) => c.speed);
  const minute = usePlayback(playback, (c) => Math.floor(c.t / 60));
  const t = minute * 60;
  const note = still ? "plant.time.text.note" : "plant.time.note";
  const boundaries = Math.max(0, Math.ceil(plan.horizon_s / DAY) - 1); // the day boundaries inside the run
  return (
    <div class="plant-time" role="group" aria-label={text(lang, "plant.time.label")} data-plant-time>
      <div class="plant-time-buttons">
        <button type="button" class="plant-step" data-time="prev" title={text(lang, "plant.time.prev")} aria-label={text(lang, "plant.time.prev")} onClick={() => playback.step(-1, times)}>
          «
        </button>
        {!still && (
          <button type="button" class="plant-play" data-time="play" aria-pressed={playing} onClick={() => playback.toggle()}>
            <T k={playing ? "plant.time.pause" : "plant.time.play"} />
          </button>
        )}
        <button type="button" class="plant-step" data-time="next" title={text(lang, "plant.time.next")} aria-label={text(lang, "plant.time.next")} onClick={() => playback.step(1, times)}>
          »
        </button>
      </div>
      {!still && (
        <div class="plant-speeds" role="group" aria-label={text(lang, "plant.time.speed")}>
          {SPEEDS.map((s) => (
            <button key={s} type="button" data-speed={s} aria-pressed={s === speed} aria-label={text(lang, "plant.time.speed.set", { speed: String(s) })} onClick={() => playback.setSpeed(s)}>
              <Label>×{s}</Label>
            </button>
          ))}
        </div>
      )}
      <div class="plant-scrub-box" title={text(lang, note)}>
        <div class="plant-scrub-head">
          <T as="label" k="plant.time.scrub" for={SCRUB_ID} class="plant-scrub-name" />
          <span class="plant-scrub-reading" aria-hidden="true">
            <ClockReading t={t} />
          </span>
        </div>
        <div class="plant-scrub">
          <div class="plant-ticks" aria-hidden="true">
            {Array.from({ length: boundaries }, (_, k) => (
              <span key={k} class="plant-tick" style={{ left: `${((k + 1) * DAY * 100) / plan.horizon_s}%` }} />
            ))}
          </div>
          <input
            id={SCRUB_ID}
            type="range"
            min={0}
            max={plan.horizon_s}
            step={60}
            value={t}
            aria-valuetext={clockText(lang, t)}
            aria-describedby={NOTE_ID}
            data-time="scrub"
            onInput={(e) => playback.seek(Number((e.currentTarget as HTMLInputElement).value))}
          />
        </div>
        <div class="plant-tick-labels" aria-hidden="true">
          {labelledDays(plan.horizon_s).map((m) => (
            <span key={m.day} class="plant-tick-label" data-edge={m.edge} style={{ left: `${(m.at_s * 100) / plan.horizon_s}%` }}>
              {m.edge === "start" ? <T k="plant.time.tick" parts={{ day: <Label>{m.day}</Label> }} /> : <Label>{m.day}</Label>}
            </span>
          ))}
        </div>
        <span id={NOTE_ID} hidden>
          <T k={note} />
        </span>
      </div>
    </div>
  );
}
