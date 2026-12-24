import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { text } from "../i18n/index.ts";
import type { CheckState, RefValue, ScenePlan } from "../protocol.ts";
import { LangContext, T } from "../ui/T.tsx";
import { BottomBar } from "./BottomBar.tsx";
import type { BarProps } from "./BottomBar.tsx";
import { Hud } from "./Hud.tsx";
import { CardList } from "./CardList.tsx";
import { ObjectsList } from "./ObjectsList.tsx";
import { Panels } from "./Panels.tsx";
import { RecordPanel } from "./RecordPanel.tsx";
import { Intro } from "./Intro.tsx";
import { LinkNotes } from "./LinkNotes.tsx";
import { RunProblem, Stopped } from "./Notices.tsx";
import { TextAlternative } from "./TextAlternative.tsx";
import { Tour } from "./Tour.tsx";
import { TourText } from "./TourText.tsx";
import { flagMatrix } from "./flags_board.ts";
import { TimeBar } from "./TimeBar.tsx";
import { TrailSection } from "./TrailSection.tsx";
import { TubeList } from "./TubeList.tsx";
import { drillOf } from "./drill.ts";
import { objectTimes } from "./events.ts";
import { clockKeys } from "./keys.ts";
import type { AskLink } from "./link.ts";
import { layoutOf } from "./layout.ts";
import { webgl2 } from "./loader.ts";
import { hallsOfPlan, reactorOf } from "./plant_state.ts";
import type { PlantState } from "./plant_state.ts";
import { openingInstant, openingOf } from "./opening.ts";
import { createPlayback } from "./playback.ts";
import { useAddress } from "./useAddress.ts";
import { useOpening } from "./useOpening.ts";
import { useTour } from "./useTour.ts";
import { useTrail } from "./useTrail.ts";
import { holdLimit, wholeAt } from "./trail.ts";
import { DEFAULT_PLANT, hallsOf, isCase, scenarioOf } from "./spec.ts";
import type { PlantAsk } from "./spec.ts";
import { narrow, reducedMotion, tierOf, useScene } from "./useScene.ts";
import { keyOf, objectsOf, pickedOfKey } from "./view.ts";
import type { Picked } from "./view.ts";
import "./entry.css";
import "./plant_tokens.css";
import "./plant.css";
import "./plant_rail.css";

// The plant route (docs/design/plant_ui.md sections 7 and 9). It is part of the first load and holds no WebGL: the scene and `three` are the chunk that `loadScene` fetches, and only when
// `webgl2()` says the browser can draw it. Without WebGL the chunk is never requested and the objects list and the text alternative stand in for the scene. The page state is attributes on the plant
// host (`data-plant-*`, `data-run-hash`, `data-cells-hash`), so the end-to-end checks read the DOM and the page ships no test global. The run's clock (playback.ts) is made with the plan; the scene gives
// it the wall seconds of its frames, the controls and the keys below change it, and the host's `data-plant-t`, `-speed` and `-playing` are written from it.
//
// P6a: the bar under the floor takes the operator actions; the list of them is in the rail (Hud.tsx, section 13.2), the clock resumes at `resume_at` when the plan of an action arrives, and the address holds the plant link of the
// spec once a run has settled.
//
// P5c: the plant is the page store's. The route opens on the instant of the link (`t`, which wins) or the one the reader left at (`plant.view`), paused, with the lens they left on, and saves both when it
// unmounts; the panels carry the links to the other screens (section 7).
//
// P5b: the object the reader picked (a click in the scene, a button of a list) opens its panel and is what `,` and `.` step between the events of; `F` follows a picked sample; the switch of the truth
// overlay is the rail's, and what the Worker answers is drawn by the scene (the placeholders) and by the record panel (the truth column and the verdicts).

export function PlantRoute({ plant, check, link, engine, architectures, flags, evaluation, onCard, onCardClose, onFields, onFieldsClose, onTruth, onReactor, onLeave, onAct, onRefusalClose }: {
  plant: PlantState;
  check: CheckState;
  /** The link the route was opened with: its notes, its instant and the engine version it was made with; null when the address has no query. */
  link: AskLink | null;
  /** The engine version of the build and the record architectures the Setup screen offers (for the links to other screens). */
  engine: string;
  architectures: readonly string[];
  /** The flags of `ready`, for the flag form of the bar. */
  flags: readonly string[];
  /** The evaluation settings of `ready`: the hold-time limit is one of them (section 15.3). */
  evaluation: readonly RefValue[];
  /** The reader leaves the plant: the clock instant and the lens are the store's to keep. */
  onLeave: (t: number, lens: string) => void;
  onCard: (architecture: string, sample_id: string) => void;
  onCardClose: () => void;
  onFields: (architecture: string, sample_id: string) => void;
  onFieldsClose: () => void;
  onTruth: (on: boolean) => void;
  /** Asks what the reactor of a sample held at its draw and at its run (section 15.2). */
  onReactor: (sample_id: string) => void;
  /** An operator action: the spec with the list including it, and whether the clock was playing when the reader acted. */
  onAct: (spec: PlantAsk, play: boolean) => void;
  onRefusalClose: () => void;
}) {
  const lang = useContext(LangContext);
  const webgl = webgl2();
  const answer = plant.ready;
  const plan = answer?.plan ?? null;
  // the plan the page reads: the first hall of the answer and the halls merged since, in the order of the layout. The scene and the clock are made from `plan`, which stays the same object when a hall arrives.
  const halls = useMemo(() => (plan ? hallsOfPlan(plan, plant.halls) : []), [plan, plant.halls]);
  const full = useMemo(() => (plan ? { ...plan, records: halls } : null), [plan, halls]);
  const spec = plant.spec ?? DEFAULT_PLANT;
  const [chosen, setLens] = useState<string | null>(plant.view?.lens ?? null);
  const lens = plan && chosen !== null && plan.layout.architectures.includes(chosen) ? chosen : (plan?.layout.architectures[0] ?? "");
  // the picked object and the sample the camera follows; a new plan has none
  const [picked, setPicked] = useState<Picked | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  // the sample whose path the scene draws (section 14), which is not the tube the camera follows
  const trail = useTrail(plan, link?.follow ?? null);
  // what the reactor of the followed sample held: asked for each sample and each plan and when the reader turns the switch on; `usePlant` sends nothing while it is off (section 15.2)
  const followed = trail.sample === null ? null : trail.id;
  useEffect(() => {
    if (followed !== null) onReactor(followed);
  }, [plant.truth.on, answer?.epoch, followed]);
  const reactor = reactorOf(plant.truth, followed);
  const layout = useMemo(() => (plan ? layoutOf(plan.layout) : null), [plan]);
  const objects = useMemo(() => (plan ? objectsOf(plan) : []), [plan]);
  const playback = useMemo(() => (plan ? createPlayback(plan, false, openingInstant(plan)) : null), [plan]);
  // the instant the clock opens at: after an action, its resume_at; else the link's, else where the reader left; an instant outside the run is not used (the notes say so)
  const wanted = useMemo(
    () => (plan ? openingOf({ resume: plant.act.resume, epoch: answer?.epoch ?? null, linkT: link?.t ?? null, viewT: plant.view?.t ?? null, followT: wholeAt(plan, link?.follow ?? null), horizon: plan.horizon_s }) : { t: null, fault: null, play: null }),
    [plan, link?.t, plant.view?.t, plant.act.resume],
  );
  // an action request is in flight: the bar waits; the board the reader asked for from the objects list opens the form of the move of a draw on its bay
  const busy = plant.act.pending !== null;
  const [ask, setAsk] = useState<BarProps["ask"]>(null);
  const times = useMemo(() => (plan && picked ? objectTimes(plan, picked) : undefined), [plan, picked?.kind, picked?.index]);
  const host = useRef<HTMLDivElement>(null);
  // the rail shows its sections from the start where it has a column of its own; on a phone they are a sheet over the foot of the scene, closed until the reader opens it, and one sheet stands there at a time
  const [rail, setRail] = useState(() => !narrow());
  useEffect(() => {
    if (narrow() && (picked !== null || plant.record !== null || trail.sample !== null)) setRail(false);
  }, [picked?.kind, picked?.index, plant.record?.id, trail.sample]);

  // a pick opens the panel of an object and closes the record of a card (one panel at a time); it ends a follow
  const choose = (p: Picked | null): void => {
    if (p !== null) onCardClose();
    setPicked(p);
    setFollowing(null);
  };

  const absences = plant.truth.on ? plant.truth.halls?.view : null;
  const breakout = plant.truth.on ? plant.truth.breakout?.view : null;
  const { scene, renderer, mounted } = useScene({
    host, webgl, plan, layout, playback, halls, lens, picked, following, trail: trail.sample, limit_s: holdLimit(evaluation), flags, absences, breakout, lang,
    handlers: {
      // a click on a card opens its record, and the lens goes to the hall the card is in; a click on an object opens its panel
      card: (architecture, sample) => {
        setLens(architecture);
        choose(null);
        onCard(architecture, ((plan as ScenePlan).samples[sample] as ScenePlan["samples"][number]).id);
      },
      object: choose,
      followEnd: () => setFollowing(null),
      cell: (hall, flag) => pickCell(hall, flag),
      reset: () => choose(null),
    },
  });

  useOpening(playback, wanted.t, wanted.play, scene.kind === "ready", reducedMotion(), lens, onLeave);
  useAddress(plant.spec, plant.running === null && plan !== null, engine, trail.id);
  // the guided scene (P8b, plant_ui.md section 3.5): it asks for its own run when the plant on screen is another, then frames each step with the clock, the pick, the record and the overlay
  const settled = plant.running === null && plant.act.pending === null; // no request is in flight: the plan on screen is the answer to `spec`
  const tour = useTour({
    plan: full, playback, spec, settled, epoch: answer?.epoch ?? null, sceneReady: scene.kind === "ready", inCase: isCase(spec), truthOn: plant.truth.on, lens,
    frame: (key) => mounted.current?.focus(key), choose, openRecord: onCard, closeRecord: onCardClose, setTruth: onTruth, ask: (asked) => onAct(asked, false),
  });
  // following a sample closes the panel it was asked from; the guided scene has a sample of its own, so the two are never on together
  const startTrail = tour.step !== null ? null : (id: string): void => {
    choose(null);
    onCardClose();
    trail.follow(id);
  };
  const startTour = (): void => {
    trail.leave();
    tour.start();
  };
  const tourTruth = plant.truth.on && tour.sample !== null && plant.truth.sample?.sample_id === tour.sample.id ? plant.truth.sample.view : null;

  // the page state of section 10, written from the clock
  useEffect(() => {
    const target = host.current;
    if (!target || !playback) return;
    const write = (): void => {
      const c = playback.get();
      const set = (name: "plantT" | "plantSpeed" | "plantPlaying", value: string): void => {
        if (target.dataset[name] !== value) target.dataset[name] = value;
      };
      set("plantT", String(Math.floor(c.t)));
      set("plantSpeed", String(c.speed));
      set("plantPlaying", String(c.playing));
    };
    write();
    return playback.subscribe(write);
  }, [playback]);

  const keyRefs = useRef({ times, picked, following });
  keyRefs.current = { times, picked, following };
  useEffect(() => {
    if (!webgl || !playback) return;
    const onKey = clockKeys({
      playback,
      times: () => keyRefs.current.times,
      follow: () => keyRefs.current.picked?.kind === "sample",
      toggleFollow: () => setFollowing((now) => (now === null && keyRefs.current.picked?.kind === "sample" ? keyRefs.current.picked.index : null)),
    });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [webgl, playback]);

  // a button of the objects list or a list of tubes brings the camera to the object, and opens its panel (a hall has none: the lens and the cards are its way in)
  const look = (key: string): void => {
    mounted.current?.focus(key);
    host.current?.scrollIntoView({ block: "nearest" });
    const found = plan ? pickedOfKey(plan, key) : null;
    if (found) choose(found);
    if (key.startsWith("board:")) setAsk((now) => ({ form: "move_draw", bay: Number(key.slice(7)) - 1, nonce: (now?.nonce ?? 0) + 1 }));
  };
  // a cell of the flags board (a click in the scene, or its button in the objects list): the camera goes to the panel and the flag form opens on that hall's record and that flag
  const pickCell = (hall: number, flag: string): void => {
    const architecture = hallsOf(spec)[hall];
    if (architecture === undefined) return;
    mounted.current?.focus("flags:board");
    setAsk((now) => ({ form: "set_flag", architecture, flag, nonce: (now?.nonce ?? 0) + 1 }));
  };
  const pickAndLook = (p: Picked): void => {
    if (plan) look(keyOf(plan, p));
  };

  // the lens picks the hall the record panel reads; a card that is open in another hall is closed (the panel never reads a hall other than the lens)
  const chooseLens = (architecture: string): void => {
    setLens(architecture);
    if (plant.record && plant.record.architecture !== architecture) onCardClose();
  };

  const locked = plant.truth.on && (plant.truth.halls?.problem?.code === "locked" || plant.truth.sample?.problem?.code === "locked");
  // a run that did not come and no earlier plan: the place of the scene says why (section 16.2)
  const stopped = plan === null ? plant.problem : null;
  const waiting = plan === null && stopped === null;
  const state = !webgl ? "text" : stopped ? "none" : scene.kind;
  const intro = <Intro webgl={webgl} planned={plan !== null} breakout={isCase(spec)} scenario={scenarioOf(spec)} problem={plant.problem} scene={scene} state={state} renderer={renderer} />;
  const notes = <LinkNotes notes={link?.notes ?? []} fallbackSeed={link?.spec.seed ?? DEFAULT_PLANT.seed} outside={wanted.fault} horizon={plan?.horizon_s ?? null} unknown={trail.unknown} engine={{ made: link?.engine ?? null, current: engine }} />;
  const drill = drillOf({ spec, engine, architectures, follow: followed }, () => Math.floor(playback?.get().t ?? 0));

  // the order of the page is the header, the box of the scene (its heading, the scene, the guided scene, the rail, the bar), then the text about it and the lists (section 13.2); without a scene the text comes first
  return (
    <>
      {!webgl && intro}
      {!webgl && notes}
      {webgl && (
        <div class="plant-wrap">
          <T as="h1" k="plant.heading" id="plant-heading" class="visually-hidden" />
          <div
            id="plant"
            ref={host}
            class="plant-gl"
            role="img"
            aria-label={text(lang, "plant.canvas.label")}
            aria-describedby="plant-text"
            data-plant
            data-plant-scene={scene.kind}
            data-plant-tier={tierOf()}
            data-plant-epoch={answer ? answer.epoch : undefined}
            data-plant-actions={spec.actions.length}
            data-plant-case={isCase(spec) ? spec.case : undefined}
            data-plant-recomputing={busy ? "true" : undefined}
            data-plant-truth={!plant.truth.on ? "off" : locked ? "locked" : "on"}
            data-plant-pick={plan && picked ? keyOf(plan, picked) : undefined}
            data-plant-follow={plan && following !== null ? (plan.samples[following] as ScenePlan["samples"][number]).id : undefined}
            data-plant-trail={plan && trail.sample !== null ? (trail.id ?? undefined) : undefined}
            data-plant-tour={tour.step === null ? undefined : tour.waiting ? "waiting" : tour.steps[tour.step]?.id}
            data-run-hash={answer ? answer.hashes.truth : undefined}
            data-cells-hash={answer ? JSON.stringify(answer.hashes.cells) : undefined}
          />
          {stopped && <Stopped problem={stopped} linked={link !== null} />}
          {(waiting || (plan !== null && scene.kind === "loading")) && (
            <p class="plant-boot" role="status">
              <T k="plant.boot" />
            </p>
          )}
          {full && <Tour tour={tour} plan={full} truth={tourTruth} onOpen={(architecture) => { setLens(architecture); onCard(architecture, (tour.sample as { id: string }).id); }} />}
          {full && playback && (
            <Hud
              plan={full} playback={playback} scenario={scenarioOf(spec)} check={check} lens={lens} onLens={chooseLens} truth={{ on: plant.truth.on, locked }} onTruth={onTruth} spec={spec} busy={busy} onAct={onAct}
              open={rail} onOpen={setRail} notices={<>{plant.problem && <RunProblem problem={plant.problem} />}{notes}</>} offer={tour.offer} onTour={startTour} onLater={tour.decline}
            >
              {plant.record && <RecordPanel record={plant.record} drill={drill} onClose={onCardClose} truth={plant.truth} />}
              {picked && (
                <Panels
                  plan={full}
                  playback={playback}
                  pick={picked}
                  drill={drill}
                  lens={lens}
                  fields={plant.fields}
                  following={following !== null}
                  onClose={() => choose(null)}
                  onPick={pickAndLook}
                  onFollow={() => setFollowing((now) => (now === null && picked.kind === "sample" ? picked.index : null))}
                  onTrail={trail.sample !== null && picked.kind === "sample" && picked.index === trail.sample ? null : startTrail}
                  onOpenRecord={(architecture, sample_id) => {
                    choose(null);
                    onCard(architecture, sample_id);
                  }}
                  onFields={onFields}
                  onFieldsClose={onFieldsClose}
                />
              )}
              {trail.sample !== null && <TrailSection plan={full} playback={playback} sample={trail.sample} evaluation={evaluation} reactor={reactor} truthOn={plant.truth.on} drill={drill} byReader={trail.byReader} covered={picked !== null || plant.record !== null} onLeave={trail.leave} />}
            </Hud>
          )}
          {full && playback && (
            <div class="plant-bottom">
              <TimeBar plan={full} playback={playback} {...(times && { times })} />
              <BottomBar plan={full} playback={playback} spec={spec} flags={flags} picked={picked} busy={busy} refusal={plant.act.refusal} ask={ask} onAct={onAct} onRefusalClose={onRefusalClose} />
            </div>
          )}
        </div>
      )}

      {webgl && intro}
      {plan && full && playback && (
        <div class="plant-after">
          <ObjectsList webgl={webgl} objects={objects} onLook={scene.kind === "ready" ? look : null} onPoint={(key) => mounted.current?.point(key)} matrix={webgl ? flagMatrix(full, flags) : null} onCell={webgl && scene.kind === "ready" ? pickCell : null} />
          {webgl && <TubeList plan={full} playback={playback} onOpen={pickAndLook} onTrail={startTrail} />}
          {webgl && <CardList plan={full} playback={playback} lens={lens} onOpen={(architecture, sample_id) => { choose(null); onCard(architecture, sample_id); }} />}
          {!webgl && <TimeBar plan={full} playback={playback} still />}
          <TextAlternative plan={full} playback={playback} flags={flags} lens={lens} trail={trail} evaluation={evaluation} reactor={reactor} />
          <TourText plan={full} spec={settled ? spec : null} engine={engine} />
        </div>
      )}
    </>
  );
}
