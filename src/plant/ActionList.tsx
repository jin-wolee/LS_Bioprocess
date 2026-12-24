import type { ComponentChildren } from "preact";
import { useContext, useEffect, useRef } from "preact/hooks";
import { text } from "../i18n/index.ts";
import { Label, LangContext, T } from "../ui/T.tsx";
import type { PlantAction, ScenePlan } from "../protocol.ts";
import { Finishes, Instant } from "./ActionRefs.tsx";
import { canonicalOrder, isLabSetting, wordsOf, without } from "./action_list.ts";
import type { Slot } from "./action_list.ts";
import type { Playback } from "./playback.ts";
import type { PlantAsk } from "./spec.ts";
import { openedAt } from "./window_moved.ts";

// The reader's list of actions, a section of the rail (docs/design/plant_ui.md sections 5.5, "As built in P6a", and 13.2): each action in words with its instant, in the canonical order of the Worker, a mark
// on a lab setting (it applies to the whole run), and an undo for each, which removes that action and sends the rest the same way. The line that says the run is recomputing is in the head of the rail
// (Hud.tsx), which is on the page whether this section is open or not.

const slotOf = (s: Slot): ComponentChildren => ("instant" in s ? <Instant t={s.instant} /> : "label" in s ? <Label>{s.label}</Label> : <T k={s.word} />);

/** One action as a sentence of the dictionary. */
export function ActionWords({ action }: { action: PlantAction }) {
  const w = wordsOf(action);
  return <T k={w.key} parts={Object.fromEntries(Object.entries(w.slots).map(([name, slot]) => [name, slotOf(slot)]))} />;
}

/** What the plan made with an action adds to its sentence: an analyzer that was measuring went down later than the instant entered (section 5.3). */
function Opened({ plan, action }: { plan: ScenePlan; action: PlantAction }) {
  if (action.kind !== "analyzer_down") return null;
  const t = openedAt(plan, action);
  return t === null ? null : <Finishes analyzer={action.analyzer} t={t} />;
}

export function ActionList({ plan, spec, playback, busy, onAct }: { plan: ScenePlan; spec: PlantAsk; playback: Playback; busy: boolean; onAct: (spec: PlantAsk, play: boolean) => void }) {
  const lang = useContext(LangContext);
  const list = canonicalOrder(spec.actions);
  // the undo takes its own button away: when the request has ended the focus goes to the one in its place, else to the last one, else to the line of the section (bug B16: it was lost)
  const undone = useRef<number | null>(null);
  useEffect(() => {
    if (busy || undone.current === null) return;
    const section = document.querySelector("[data-plant-hud=actions]");
    const left = section?.querySelectorAll<HTMLElement>("[data-undo]") ?? [];
    (left[Math.min(undone.current, left.length - 1)] ?? section?.querySelector("summary"))?.focus();
    undone.current = null;
  }, [busy]);
  // the undo holds the clock where it is, and the plan that comes back resumes it at the undone action's instant
  const undo = (action: PlantAction, at: number): void => {
    undone.current = at;
    const play = playback.get().playing;
    playback.pause();
    onAct({ ...spec, actions: without(spec.actions, action) }, play);
  };
  if (list.length === 0) return <T as="p" k="plant.act.list.empty" class="plant-act-empty" />;
  return (
    <ol class="plant-act-list" data-act-list>
      {list.map((a, i) => (
        <li key={JSON.stringify(a)} data-action-item={a.kind}>
          <ActionWords action={a} />{" "}
          {!busy && <Opened plan={plan} action={a} />}
          {isLabSetting(a) && <T k="plant.act.list.whole_run" class="chip" />}{" "}
          <button type="button" data-undo disabled={busy} aria-label={text(lang, "plant.act.undo.of", { number: String(i + 1) })} onClick={() => undo(a, i)}>
            <T k="plant.act.undo" />
          </button>
        </li>
      ))}
    </ol>
  );
}
