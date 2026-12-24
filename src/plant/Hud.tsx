import type { ComponentChildren } from "preact";
import { useContext } from "preact/hooks";
import { text } from "../i18n/index.ts";
import type { CheckState, ScenePlan } from "../protocol.ts";
import { Label, LangContext, T } from "../ui/T.tsx";
import { ActionList } from "./ActionList.tsx";
import { HumControl } from "./HumControl.tsx";
import { Legend, Swatches } from "./Legend.tsx";
import { TourLine } from "./Tour.tsx";
import type { Playback } from "./playback.ts";
import { lightAt } from "./scene_at.ts";
import type { PlantAsk } from "./spec.ts";
import { usePlayback } from "./usePlayback.ts";
import { clockOf, onDuty } from "./view.ts";

// The rail of the plant (docs/design/plant_ui.md section 13.2): everything the reader reads or sets that is not the scene and not the bar. Its head is always there (the clock reading, the run state, the button
// that closes the rail, the line that says the run is recomputing); then what the page has to say of the run or of the link, the offer of the tour, the panel or the record that is open (`children`), and the sections, each a `details` whose state is the reader's:
// the lens is open at first and the others are closed, and one that has something to say to the reader opens by itself (the first action, a truth view that was refused). On a phone the head stands under the scene and the button opens the sections as a sheet. The rail follows the clock by the minute. Every number is a label;
// every word is in the dictionary. The lens (section 3.3) has one button for each record hall and picks the hall the record panel reads; a hall whose record has not arrived is a disabled button that says so.

/** The switch of the truth overlay (section 3.3): pressed or not, and whether the Worker refused the overlay because a challenge is open on the run. */
export interface TruthSwitch {
  on: boolean;
  locked: boolean;
}

export interface HudProps {
  plan: ScenePlan;
  playback: Playback;
  scenario: string;
  check: CheckState;
  lens: string;
  onLens: (architecture: string) => void;
  truth: TruthSwitch;
  onTruth: (on: boolean) => void;
  /** The reader's list of actions (ActionList): the spec, whether a recompute is in flight, and how an undo is sent. */
  spec: PlantAsk;
  busy: boolean;
  onAct: (spec: PlantAsk, play: boolean) => void;
  /** Whether the rail shows its sections, and the button that changes it. */
  open: boolean;
  onOpen: (open: boolean) => void;
  /** What the page says of a run that did not come and of the link it was opened with (section 16.2): the first thing under the head. */
  notices?: ComponentChildren;
  /** The guided scene (P8b): whether it is offered (the first visit), what starts it and what puts the offer off. */
  offer: boolean;
  onTour: () => void;
  onLater: () => void;
  /** The panel of the picked object or the record of a card. */
  children: ComponentChildren;
}

/** A section of the rail: its name is the line that opens it, `aside` what that line says beside the name. */
function Section({ name, title, aside, open = false, children }: { name: string; title: ComponentChildren; aside?: ComponentChildren; open?: boolean; children: ComponentChildren }) {
  return (
    <details class="plant-section" data-plant-hud={name} open={open}>
      <summary>
        {title}
        {aside && <span class="plant-section-aside">{aside}</span>}
      </summary>
      <div class="plant-section-body">{children}</div>
    </details>
  );
}

export function Hud({ plan, playback, scenario, check, lens, onLens, truth, onTruth, spec, busy, onAct, open, onOpen, notices, offer, onTour, onLater, children }: HudProps) {
  const lang = useContext(LangContext);
  const arrived = new Set(plan.records.map((r) => r.architecture));
  const minute = usePlayback(playback, (c) => Math.floor(c.t / 60));
  const playing = usePlayback(playback, (c) => c.playing);
  const speed = usePlayback(playback, (c) => c.speed);
  const t = minute * 60;
  const clock = clockOf(t);
  const lit = lightAt(plan, t).lit;
  const toggle = text(lang, open ? "plant.rail.close" : "plant.rail.open");
  return (
    <aside class="plant-rail" data-rail={open ? "open" : "closed"} aria-label={text(lang, "plant.rail.label")}>
      <div class="plant-rail-head">
        <p class="plant-clock" data-plant-clock>
          <T k="plant.clock.reading" parts={{ day: <Label>{clock.day}</Label>, time: <Label>{clock.time}</Label> }} />
        </p>
        <p class="plant-run-state" data-plant-state={playing ? "playing" : "paused"}>
          <T k={playing ? "plant.state.playing" : "plant.state.paused"} /> <Label>×{speed}</Label>
        </p>
        <button type="button" class="plant-rail-toggle" data-sheet-toggle aria-expanded={open} aria-controls="plant-sheet" aria-label={toggle} title={toggle} onClick={() => onOpen(!open)}>
          <span class="plant-rail-arrow" aria-hidden="true">{open ? "»" : "«"}</span>
          <T k="plant.hud.sheet" class="plant-rail-word" />
        </button>
        <p class="plant-recomputing" role="status" data-plant-recomputing-line>
          {busy && (
            <>
              <span class="plant-ring" aria-hidden="true" /> <T k="plant.act.recomputing" />
            </>
          )}
        </p>
      </div>
      <div class="plant-rail-notices">{notices}</div>
      {offer && <TourLine offer onStart={onTour} onLater={onLater} />}
      <div class="plant-side">{children}</div>
      <div class="plant-sheet" id="plant-sheet" hidden={!open}>
        <Section name="lens" open title={<T k="plant.hud.lens" />}>
          <div class="plant-lens" role="group" aria-label={text(lang, "plant.hud.lens")} title={text(lang, "plant.hud.lens.hint")}>
            {plan.layout.architectures.map((a) => (
              <button
                key={a}
                type="button"
                data-lens-option={a}
                aria-pressed={a === lens}
                disabled={!arrived.has(a)}
                title={text(lang, arrived.has(a) ? "plant.lens.read" : "plant.lens.pending", { name: a })}
                aria-label={text(lang, arrived.has(a) ? "plant.lens.read" : "plant.lens.pending", { name: a })}
                onClick={() => onLens(a)}
              >
                <Label>{a}</Label>
              </button>
            ))}
          </div>
        </Section>
        <Section name="place" title={<T k="plant.rail.run" />}>
          <dl class="plant-facts">
            <T as="dt" k="plant.hud.scenario" />
            <dd>
              <Label>{scenario}</Label>
            </dd>
            <T as="dt" k="plant.hud.staff" />
            <dd data-plant-staff>
              <Label>{onDuty(plan, t).length}</Label>
            </dd>
            <T as="dt" k="plant.hud.light" />
            <dd data-plant-light={lit ? "lit" : "dim"}>
              <T k={lit ? "plant.light.lit" : "plant.light.dim"} />
            </dd>
            <T as="dt" k="plant.hud.halls" />
            <dd data-plant-halls>
              <Label>{plan.records.map((r) => r.architecture).join(", ")}</Label>
            </dd>
          </dl>
          <T as="p" k="plant.hud.layer" class="plant-note" />
        </Section>
        <Section name="actions" open={spec.actions.length > 0} title={<T k="plant.act.list.heading" />} aside={spec.actions.length > 0 && <Label>{spec.actions.length}</Label>}>
          <ActionList plan={plan} spec={spec} playback={playback} busy={busy} onAct={onAct} />
        </Section>
        <Section name="truth" open={truth.on && truth.locked} title={<T k="plant.rail.truth" />} aside={truth.on && !truth.locked && <T k="plant.rail.truth.on" />}>
          <TruthControl truth={truth} onTruth={onTruth} />
        </Section>
        <Section name="legend" title={<T k="plant.rail.legend" />} aside={<Swatches />}>
          <Legend />
        </Section>
        <Section name="keys" title={<T k="plant.time.keys.label" />}>
          <T as="p" k="plant.hud.hint" />
          <T as="p" k="plant.time.keys" class="plant-time-keys" />
        </Section>
        <Section
          name="check"
          title={<T k="plant.hud.check" />}
          aside={
            <span class={`plant-check plant-check-${check}`} data-check-state={check}>
              <T k={`check.chip.${check}`} />
            </span>
          }
        >
          <HumControl />
        </Section>
        {!offer && <TourLine offer={false} onStart={onTour} onLater={onLater} />}
      </div>
    </aside>
  );
}

/** The switch "Show what the simulation knows", off by default; the sentence of the label is under it, and the `locked` answer is said in words beside it. */
export function TruthControl({ truth, onTruth }: { truth: TruthSwitch; onTruth: (on: boolean) => void }) {
  return (
    <div class="plant-truth-control" data-overlay>
      <button type="button" data-truth-switch aria-pressed={truth.on} onClick={() => onTruth(!truth.on)}>
        <T k="plant.truth.switch" />
      </button>
      <T as="span" k="plant.truth.label" class="plant-overlay-label" data-note="label" />
      {truth.on && truth.locked && <T as="p" k="plant.truth.locked" class="plant-truth-locked warn" data-truth-locked />}
    </div>
  );
}
