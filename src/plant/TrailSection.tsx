import type { ComponentChildren } from "preact";
import { useContext, useEffect, useMemo, useRef } from "preact/hooks";
import { text } from "../i18n/index.ts";
import type { ReactorValue, RefValue, ScenePlan } from "../protocol.ts";
import { holdParts } from "../ui/hold_parts.tsx";
import { fmt } from "../ui/results_view.ts";
import { Label, LangContext, T } from "../ui/T.tsx";
import type { Drill } from "./drill.ts";
import { DrillLink } from "./DrillLinks.tsx";
import { Time } from "./PanelParts.tsx";
import type { Playback } from "./playback.ts";
import { factsAt, holdLimit, overFrom, reactorAt, trailOf } from "./trail.ts";
import type { Says, TrailEvent, TrailFacts } from "./trail.ts";
import { useSlowClock } from "./usePlayback.ts";
import "./plant_trail.css";

// What the page says of a followed sample (docs/design/plant_ui.md sections 14.3 and 14.5): the section "This sample" of the rail, the explainer's timeline in small with the two clocks, the hold, the events in
// between and one sentence for each record; and the same rows as a table in the text version. The facts are `factsAt`, a pure function of the plan and of the clock instant; every figure is a label and every time a
// clock reading. Section 15: a hold over its limit says by how much, and, while the reader has the simulation's view on, a block of its own has what the reactor held at the draw and when the run started.

const FIELD = { draw: "sampled_at", measurement: "measured_at" } as const;
const Field = ({ clock }: { clock: keyof typeof FIELD }) => <code data-pen={clock === "draw" ? "1" : "2"}>{FIELD[clock]}</code>;
/** A clock reading of the sample, in the face of a literal. */
const Reading = ({ t }: { t: number | null }) => <span class="plant-trail-reading"><Time t={t} /></span>;
const minutes = (seconds: number): string => (seconds / 60).toFixed(1);
/** A length that is not zero is not written as one: two seconds are 0.03 min. */
const atLeast = (seconds: number): string => (minutes(seconds) === "0.0" ? (seconds / 60).toFixed(2) : minutes(seconds));

/** The events a sentence is about: the one by its name, or all of them. */
const Named = ({ events }: { events: readonly TrailEvent[] }) => (events.length === 1 ? <T k={`plant.trail.the.${(events[0] as TrailEvent).kind}`} /> : <T k="plant.trail.the.several" />);

const Sentence = ({ says, architecture, events }: { says: Says; architecture: string; events: readonly TrailEvent[] }) => {
  if (says === "pending") return <T k="plant.lens.pending" parts={{ name: <Label>{architecture}</Label> }} />;
  if (says === "no_row" || says === "no_result" || says === "no_offer") return <T k={`plant.trail.says.${says}`} />;
  return <T k={`plant.trail.says.${says}`} parts={{ field: <Field clock={says === "before" || says === "own" ? "draw" : "measurement"} />, event: <Named events={events} /> }} />;
};

interface TrailRow {
  field: "sampled_at" | "measured_at" | "hold" | "lane" | "between";
  name: ComponentChildren;
  value: ComponentChildren;
}

/** The rows about the sample itself, in the order of the section. Elements are made fresh for each place they are drawn in. */
const rowsOf = (facts: TrailFacts, evaluation: readonly RefValue[]): TrailRow[] => {
  const { state, drawn_s, measured, hold_s, over_s, lane_s, between, over } = facts;
  const drawn = state === "drawn" ? <Reading t={drawn_s} /> : state === "none" ? <T k="plant.trail.undrawn" /> : <T k={`plant.trail.${state}`} parts={{ clock: <Reading t={drawn_s} /> }} />;
  const later = <T k="plant.panel.not_yet" />;
  return [
    { field: "sampled_at", name: <T k="plant.trail.row.sampled" parts={{ field: <Field clock="draw" /> }} />, value: drawn },
    ...(state === "skipped" || state === "none" ? [] : ([
      { field: "measured_at", name: <T k="plant.trail.row.measured" parts={{ field: <Field clock="measurement" /> }} />, value: measured.state === "at" ? <Reading t={measured.t} /> : measured.state === "none" ? <T k="plant.trail.unmeasured" /> : later },
      { field: "hold", name: <T k="plant.trail.row.hold" />, value: hold_s === null ? later : over_s === null ? <T k="plant.trail.minutes" parts={{ minutes: <Label>{minutes(hold_s)}</Label> }} /> : (
        <span data-over><T k="plant.trail.hold.over" parts={{ minutes: <Label>{minutes(hold_s)}</Label>, limit: holdParts(evaluation).limit, over: <Label>{atLeast(over_s)}</Label> }} /></span>
      ) },
      { field: "lane", name: <T k="plant.trail.row.lane" />, value: lane_s === null ? later : lane_s === 0 ? <T k="plant.trail.lane.none" /> : <T k="plant.trail.lane.some" parts={{ minutes: <Label>{minutes(lane_s)}</Label> }} /> },
      {
        field: "between", name: <T k="plant.trail.row.between" />,
        value: between.length === 0 ? <T k={over ? "plant.trail.between.none" : "plant.trail.between.not_yet"} /> : (
          <ul class="plant-trail-events">
            {between.map((e) => <li key={e.t + e.kind}><T k="plant.trail.event.at" parts={{ event: <T k={`plant.trail.event.${e.kind}`} />, clock: <Reading t={e.t} /> }} /></li>)}
          </ul>
        ),
      },
    ] satisfies TrailRow[])),
  ];
};

/** How a unit is written for reading; any other is written as its code. */
const UNITS: Readonly<Record<string, string>> = { "10*6/mL": "×10⁶/mL", "[pH]": "" };
const amount = (value: number, unit: string): string => `${fmt(value)} ${UNITS[unit] ?? unit}`.trim();
const signed = (change: number): string => `${change > 0 ? "+" : change < 0 ? "−" : ""}${fmt(Math.abs(change))}`;

/** What the simulation knows of the sample while the reader asks for it: the evaluation settings of the build, and the Worker's answer for the sample (null: the switch is off, or it has not answered). */
interface Known {
  evaluation: readonly RefValue[];
  reactor: readonly ReactorValue[] | null;
}

/** The reactor itself at the draw and when the run started (section 15.2): truth, so it is a block of the overlay with its sentence, apart from the rows and from every record. */
function ReactorBlock({ plan, sample, t, values }: { plan: ScenePlan; sample: number; t: number; values: readonly ReactorValue[] | null }) {
  const rows = values === null ? [] : reactorAt(plan, sample, values, t);
  if (rows.length === 0) return null;
  return (
    <div class="plant-truth-block" data-overlay data-reactor>
      <T as="p" k="plant.truth.label" class="plant-overlay-label" data-note="label" />
      <table class="plant-trail-values">
        <thead>
          <tr>
            <T as="th" k="plant.trail.reactor" />
            <T as="th" k="plant.trail.reactor.draw" />
            <T as="th" k="plant.trail.reactor.run" />
            <T as="th" k="plant.trail.reactor.change" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.analyte} data-reactor-row={r.analyte}>
              <th scope="row"><Label>{r.analyte}</Label></th>
              <td><Label>{amount(r.draw, r.unit)}</Label></td>
              <td>{r.run === null ? <T k="plant.panel.not_yet" /> : <Label>{amount(r.run, r.unit)}</Label>}</td>
              <td>{r.change !== null && <Label>{signed(r.change)}</Label>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.some((r) => r.run !== null) && <T as="p" k="plant.trail.reactor.step" class="plant-overlay-label" />}
    </div>
  );
}

/** The rows of the section at the instant `t`: the sample's own, then one for each record. `hint`: what stands where the reactor's values would, while they are not asked for. */
export function TrailFactsList({ plan, sample, t, evaluation, reactor, hint = null }: { plan: ScenePlan; sample: number; t: number; hint?: ComponentChildren } & Known) {
  const facts = factsAt(plan, sample, t, holdLimit(evaluation));
  return (
    <>
      <dl class="plant-trail-facts">
        {rowsOf(facts, evaluation).map((r) => (
          <div key={r.field}>
            <dt>{r.name}</dt>
            <dd data-trail-field={r.field}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <ReactorBlock plan={plan} sample={sample} t={t} values={reactor} />
      {hint}
      <T as="h3" k="plant.trail.records" />
      <dl class="plant-trail-records">
        {facts.records.map((r) => (
          <div key={r.architecture}>
            <dt><Label>{r.architecture}</Label></dt>
            <dd data-trail-record={r.architecture} data-says={r.says}><Sentence says={r.says} architecture={r.architecture} events={facts.between} /></dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const WIDTH = 288;
const EDGE = 8;

/** The timeline of the explainer in small, up to the instant `t`: the draw, the hold (hatched, and crossed after its limit), the events in between, the run and the measurement. The rows under it say the same, so it is hidden from a screen reader. */
export function TrailTimeline({ plan, sample, t, evaluation }: { plan: ScenePlan; sample: number; t: number; evaluation: readonly RefValue[] }) {
  const trail = trailOf(plan, sample);
  const { drawn_s: from, first, passed } = trail;
  const to = passed?.ended_s ?? trail.whole_s;
  if (trail.skipped || from === null || to === null || t < from) return null;
  const x = (at: number): number => EDGE + (Math.min(1, Math.max(0, (at - from) / Math.max(1, to - from))) * (WIDTH - 2 * EDGE));
  const run = first?.run_started_s ?? to;
  const held = x(Math.min(t, run));
  const limit = overFrom(trail, holdLimit(evaluation));
  const late = limit === null ? held : Math.min(held, x(limit));
  return (
    <svg class="plant-trail-line" viewBox={`0 0 ${WIDTH} 34`} aria-hidden="true" focusable="false">
      <defs>
        <pattern id="plant-trail-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V6" />
        </pattern>
        <pattern id="plant-trail-cross" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V5M0 0H5" />
        </pattern>
      </defs>
      <path class="plant-trail-axis" d={`M${EDGE} 23H${WIDTH - EDGE}`} />
      <rect x={x(from)} y={18} width={late - x(from)} height={10} fill="url(#plant-trail-hatch)" />
      {held > late && <rect data-trail-over x={late} y={18} width={held - late} height={10} fill="url(#plant-trail-cross)" />}
      {held > late && <path data-trail-limit class="plant-trail-limit" d={`M${late} 14V32`} />}
      {t > run && <rect class="plant-trail-pen2" x={x(run)} y={18} width={x(Math.min(t, to)) - x(run)} height={10} />}
      {trail.between.filter((e) => e.t <= t).map((e) => <path key={e.t + e.kind} class="plant-trail-event" d={`M${x(e.t)} 10V33M${x(e.t)} 0l5 5.5-5 5.5-5-5.5z`} />)}
      <circle class="plant-trail-pen1" cx={x(from)} cy={23} r={6} />
      {t >= to && passed !== null && <circle class="plant-trail-pen2" cx={x(to)} cy={23} r={6} />}
    </svg>
  );
}

/** The two buttons that take the clock to the sample's two instants, as the time slider would. */
function Go({ plan, sample, playback }: { plan: ScenePlan; sample: number; playback: Playback }) {
  const { skipped, drawn_s, passed } = trailOf(plan, sample);
  const to = { draw: skipped ? null : drawn_s, measurement: passed?.ended_s ?? null };
  return (
    <>
      {(["draw", "measurement"] as const).map((name) => (
        <button key={name} type="button" data-trail-go={name} disabled={to[name] === null} onClick={() => playback.seek(to[name] as number)}>
          <T k={`plant.trail.go.${name}`} />
        </button>
      ))}
    </>
  );
}

/** The section of the rail. `truthOn`: the reader's switch of the overlay; while it is off, one line says that it shows how much the reactor changed (section 15.2). `byReader`: the reader entered the mode here and
 *  now, so the section takes the focus; `covered`: a panel or a record is open over it, which takes the first Escape. */
export function TrailSection({ plan, playback, sample, evaluation, reactor, truthOn, drill, byReader, covered, onLeave }: Known & {
  plan: ScenePlan;
  playback: Playback;
  sample: number;
  truthOn: boolean;
  drill: Drill;
  byReader: boolean;
  covered: boolean;
  onLeave: () => void;
}) {
  const lang = useContext(LangContext);
  const root = useRef<HTMLElement>(null);
  const at = Math.floor(useSlowClock(playback, 1).t);
  const { id, skipped, first } = useMemo(() => trailOf(plan, sample), [plan, sample]);
  const hint = !truthOn && !skipped && first !== null && <T as="p" k="plant.trail.reactor.off" class="plant-note" data-reactor-hint parts={{ name: <T k="plant.rail.truth" /> }} />;

  useEffect(() => {
    if (!byReader) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus();
    // back to what opened it, or, when that is gone (the panel of the sample closes as the mode is entered), to the head of the rail
    return () => (opener?.isConnected ? opener : document.querySelector<HTMLElement>("[data-sheet-toggle]"))?.focus();
  }, [id]);

  const leaving = useRef({ covered, onLeave });
  leaving.current = { covered, onLeave };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || leaving.current.covered || document.querySelector(".plant-act, .plant-bar-more") !== null) return;
      e.preventDefault();
      leaving.current.onLeave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const leave = text(lang, "plant.trail.leave");
  return (
    <section ref={root} class="plant-panel plant-trail" tabIndex={-1} role="region" aria-labelledby="plant-trail-heading" data-trail-section={id}>
      <div class="plant-record-head">
        <T as="h2" k="plant.trail.heading" id="plant-trail-heading" parts={{ sample: <Label>{id}</Label> }} />
        <button type="button" class="plant-record-close" data-trail-leave aria-label={leave} title={leave} onClick={onLeave}>
          ×
        </button>
      </div>
      <TrailTimeline plan={plan} sample={sample} t={at} evaluation={evaluation} />
      <TrailFactsList plan={plan} sample={sample} t={at} evaluation={evaluation} reactor={reactor} hint={hint} />
      <div class="plant-panel-actions"><Go plan={plan} sample={sample} playback={playback} /></div>
      {drill.lineage && (
        <ul class="plant-object-list plant-trail-links">
          <DrillLink name="lineage" href={drill.lineage(id)} k="plant.drill.lineage" parts={{ sample: <Label>{id}</Label> }} />
        </ul>
      )}
    </section>
  );
}

/** The same rows as a table of the text version, with the buttons of the clock and the one that leaves the mode. */
export function TrailTable({ plan, playback, sample, evaluation, reactor, onLeave }: Known & { plan: ScenePlan; playback: Playback; sample: number; onLeave: () => void }) {
  const at = Math.floor(useSlowClock(playback, 1).t);
  const facts = factsAt(plan, sample, at, holdLimit(evaluation));
  return (
    <div class="plant-table-wrap" data-trail-table>
      <table class="plant-table" data-plant-table="trail">
        <T as="caption" k="plant.trail.table" parts={{ sample: <Label>{trailOf(plan, sample).id}</Label> }} />
        <tbody>
          {rowsOf(facts, evaluation).map((r) => (
            <tr key={r.field}>
              <th scope="row">{r.name}</th>
              <td data-trail-field={r.field}>{r.value}</td>
            </tr>
          ))}
          {facts.records.map((r) => (
            <tr key={r.architecture}>
              <th scope="row"><Label>{r.architecture}</Label></th>
              <td data-trail-record={r.architecture} data-says={r.says}><Sentence says={r.says} architecture={r.architecture} events={facts.between} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <ReactorBlock plan={plan} sample={sample} t={at} values={reactor} />
      <p class="plant-panel-actions">
        <Go plan={plan} sample={sample} playback={playback} />
        <button type="button" data-trail-leave onClick={onLeave}>
          <T k="plant.trail.leave" />
        </button>
      </p>
    </div>
  );
}
