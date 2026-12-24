import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "preact/hooks";
import { saveLang, savedLang, text } from "../i18n/index.ts";
import type { Lang } from "../i18n/index.ts";
import type { Request, Response } from "../protocol.ts";
import { OFFER } from "../breakout_offer.ts";
import { Breakout } from "./Breakout.tsx";
import { breakoutRequest, defaultBreakoutForm, plantBreakoutForm } from "./breakout_view.ts";
import type { BreakoutForm } from "./breakout_view.ts";
import { Challenge } from "./Challenge.tsx";
import { cardRuns } from "./card_runs.ts";
import { challengeStart, defaultChallengeForm } from "./challenge_form.ts";
import type { ChallengeForm } from "./challenge_form.ts";
import { leftOutOf } from "../plant/action_list.ts";
import { isCase } from "../plant/spec.ts";
import { defaultForm, fleetKey, fleetRequest, fromQuery, parseSeeds, runRequest } from "./form.ts";
import type { Form, SetupNote } from "./form.ts";
import { ErrorBlock } from "./ErrorBlock.tsx";
import { Home } from "./Home.tsx";
import { Lineage } from "./Lineage.tsx";
import { Mark } from "./Mark.tsx";
import { defaultLineageForm, lineageRequest, plantLineageForm } from "./lineage_form.ts";
import type { LineageForm } from "./lineage_form.ts";
import { Notes } from "./Notes.tsx";
import { PlantOrigin } from "./PlantOrigin.tsx";
import { PlantRoute } from "../plant/PlantRoute.tsx";
import { Results } from "./Results.tsx";
import { SCREENS, hashOf, parseHash } from "./route.ts";
import type { Route, Screen } from "./route.ts";
import { Setup } from "./Setup.tsx";
import { SiteLink } from "./SiteLink.tsx";
import { HOME_ID, globalProblem, initial, reduce, sendWorker } from "./state.ts";
import { LangContext, T } from "./T.tsx";
import { saveTheme, savedTheme } from "./theme_store.ts";
import type { Theme } from "./theme_store.ts";
import { useOrigin } from "./useOrigin.ts";
import { usePlant } from "./usePlant.ts";

/** The Home form of the run request (lab_ui.md section 4): one seed, no architectures. Seed 1 is the first seed of the goldens (spec section 7); the page draws no random number. */
const HOME_REQUEST: Request = { type: "run", id: HOME_ID, spec: { schema_version: "1", scenario: "default", settings: {}, architectures: [], seeds: [1] } };

/** The navigation: every screen, except the Break-out screen in a build that refuses it (lab_ui.md section 20). */
const NAV: readonly Screen[] = SCREENS.filter((screen) => screen !== "breakout" || OFFER !== "refused");

/** The address of the page without its hash: the link of a setup is this and `#/setup?...`. */
const pageAddress = (): string => {
  try {
    return window.location.href.split("#")[0] ?? "";
  } catch {
    return "";
  }
};

/** Scroll the row of screens, and nothing else, until the link of the screen on view is in it (on a phone the row is wider than the window). */
export function showCurrent(nav: HTMLElement | null): void {
  const link = nav?.querySelector<HTMLElement>("[aria-current=page]");
  if (!nav || !link) return;
  const [row, box] = [nav.getBoundingClientRect(), link.getBoundingClientRect()];
  if (box.left < row.left) nav.scrollLeft -= row.left - box.left;
  else if (box.right > row.right) nav.scrollLeft += box.right - row.right;
}

/** Move focus only on screen navigation; the main landmark is the fallback while a heading loads. */
export function focusRoute(main: HTMLElement | null): void {
  if (!main) return;
  const target = main.querySelector<HTMLElement>("h1") ?? main;
  target.setAttribute("tabindex", "-1");
  target.focus();
}

export function App({ worker }: { worker: Worker }) {
  const [state, dispatch] = useReducer(reduce, initial);
  const [lang, setLang] = useState<Lang>(savedLang);
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  // the header is one row on every route (lab_ui.md section 31.6): where the window is narrow, a button opens the controls
  const [menu, setMenu] = useState(false);
  const menuKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape") setMenu(false);
  };
  const [form, setForm] = useState<Form | null>(null);
  const previousScreen = useRef(route.screen);
  const [linkEngine, setLinkEngine] = useState<string | null>(null);
  const [linkNotes, setLinkNotes] = useState<readonly SetupNote[]>([]);
  const ids = useRef(HOME_ID + 1);
  const take = (): number => ids.current++;
  // the forms of the one-seed screens start from the defaults of the build and keep what the reader typed while they visit another screen
  const [lineageForm, setLineageForm] = useState<LineageForm | null>(null);
  const [challengeForm, setChallengeForm] = useState<ChallengeForm | null>(null);
  const [breakoutForm, setBreakoutForm] = useState<BreakoutForm | null>(null);
  const ready = state.ready;
  const lineageNow = lineageForm ?? (ready ? defaultLineageForm(ready) : null);
  const challengeNow = challengeForm ?? (ready ? defaultChallengeForm(ready) : null);
  const breakoutNow = breakoutForm ?? (ready ? defaultBreakoutForm(ready) : null);

  const send = (request: Request): void => sendWorker(worker, dispatch, request);
  // the cards that ask for their run on their button: Home's one flag and the SC15 card of Results (card_runs.ts)
  const { runOneFlag, cancelOneFlag, runSharedHplc } = cardRuns({ send, state, dispatch, take });

  // a layout effect runs inside the render task, before the Worker's first message can be handled
  useLayoutEffect(() => {
    const onMessage = (event: MessageEvent<Response>) => dispatch(event.data);
    const onError = (event: ErrorEvent) => dispatch({ type: "worker_error", message: event.message || "the Worker raised an error" });
    const onMessageError = () => dispatch({ type: "worker_error", message: "Worker message could not be read." });
    worker.addEventListener("messageerror", onMessageError);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    return () => {
      worker.removeEventListener("messageerror", onMessageError);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
  }, [worker]);

  useEffect(() => {
    const timer = window.setTimeout(() => dispatch({ type: "worker_timeout" }), 20_000);
    return () => window.clearTimeout(timer);
  }, [worker]);

  useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (ready) send(HOME_REQUEST);
  }, [ready !== null, worker]);

  // what the page knows of the build, to read a link against
  // (the cases and the defaults of the Break-out form are in it only where the build offers the screen: P7c, plant_ui.md section 7)
  const known = useMemo(
    () => (ready ? { scenarios: ready.scenarios.map((x) => x.id), architectures: ready.presets.map((x) => x.id), breakout: ready.breakout && { cases: ready.breakout.cases.map((c) => c.id), seed: ready.breakout.seed_list[0] ?? 0, architectures: defaultBreakoutForm(ready).archs } } : null),
    [ready],
  );
  // the plant: the run the route wants, the rows of a card, the truth overlay (usePlant.ts)
  const plant = usePlant({ send, state, dispatch, route, known, take });

  // a screen opened from the plant: the plant it came from (useOrigin), and the first Lineage link asks for its sample
  const { origin, waiting } = useOrigin(
    known,
    route,
    state.results,
    (link, sample) => {
      if (!ready || isCase(link.spec)) return;
      const f = plantLineageForm(ready, link.spec, sample);
      setLineageForm(f);
      showLineage(f);
    },
    (link) => {
      if (!ready || !isCase(link.spec)) return;
      const f = plantBreakoutForm(link.spec);
      setBreakoutForm(f);
      runBreakout(f);
    },
  );

  // the form starts from the defaults of the first scenario, or from the link the page was opened with; a link opened later (a hash change) fills it again
  useEffect(() => {
    if (!ready) return;
    if (route.screen === "setup" && route.query !== "") {
      const link = fromQuery(route.query, ready);
      setForm(link.form);
      setLinkEngine(link.engine);
      setLinkNotes(link.notes);
    } else if (form === null) {
      setForm(defaultForm(ready, ready.scenarios[0]?.id ?? "default"));
    }
  }, [ready !== null, route.screen, route.query]);

  // U2: the engine own check of the analyzer list, asked of the Worker whenever the scenario or a pick changes (the verdict depends on nothing else); each request has its own id, and state.fleet keeps only
  // the answer to the newest, so Run is never let through on an answer to picks that are gone
  const pickKey = form ? fleetKey(form) : null;
  useEffect(() => {
    if (!ready || !form) return;
    const id = take();
    dispatch({ type: "fleet_asked", id, key: fleetKey(form) });
    send(fleetRequest(form, id) satisfies Request);
  }, [ready !== null, pickKey, worker]);

  const seedKey = form?.seeds ?? null;
  useEffect(() => {
    const seeds = seedKey === null ? null : parseSeeds(seedKey);
    if (!ready || seeds === null || seedKey === null) {
      dispatch({ type: "seed_clear" });
      return;
    }
    const id = take();
    dispatch({ type: "seed_asked", id, key: seedKey });
    send({ type: "seed_check", id, seeds });
  }, [ready !== null, seedKey, worker]);

  useLayoutEffect(() => {
    document.title = `${text(lang, `nav.${route.screen}`)} - Sample Lineage Lab`;
  }, [route.screen, lang]);

  useLayoutEffect(() => {
    if (previousScreen.current !== route.screen) {
      previousScreen.current = route.screen;
      setMenu(false);
      focusRoute(document.getElementById("main"));
    }
  }, [route.screen]);

  useLayoutEffect(() => showCurrent(document.querySelector<HTMLElement>("header.top .nav")), [route.screen, lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    saveLang(lang);
  }, [lang]);

  useLayoutEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const chooseTheme = (next: Theme) => {
    saveTheme(next);
    setTheme(next);
  };

  const updateSetup = (next: Form) => {
    if (form && next.seeds !== form.seeds) dispatch({ type: "seed_edited" });
    setForm(next);
  };

  const run = (f: Form) => {
    const id = take();
    const request = ready ? runRequest(f, ready, id) : null;
    if (!request) return;
    dispatch({ type: "run_started", id });
    send(request satisfies Request);
    window.location.hash = hashOf("results");
  };
  const cancel = () => {
    if (state.running !== null) send({ type: "cancel", id: state.running } satisfies Request);
  };
  const showLineage = (f: LineageForm) => {
    const id = take();
    const request = lineageRequest(f, id);
    if (request?.type !== "lineage") return;
    dispatch({ type: "lineage_started", id, asked: { scenario: request.spec.scenario, seed: request.seed, architectures: request.spec.architectures } });
    send(request);
  };
  const runBreakout = (f: BreakoutForm) => {
    const id = take();
    const request = ready ? breakoutRequest(f, ready, id) : null;
    if (request?.type !== "breakout") return;
    dispatch({ type: "breakout_started", id, asked: { case: request.case, seed: request.seed, architectures: request.architectures } });
    send(request);
  };
  const startChallenge = (f: ChallengeForm) => {
    const id = take();
    const request = ready ? challengeStart(f, ready, id) : null;
    if (request?.type !== "challenge_start") return;
    dispatch({ type: "challenge_starting", id, meta: { variant: f.variant, scenario: f.scenario, seed: request.seed, shown: f.shown } });
    send(request);
  };
  const active = state.challenge.active;
  const openSample = (sample_id: string) => {
    if (!active) return;
    const id = take();
    dispatch({ type: "challenge_busy", busy: { id, kind: "open", sample_id } });
    send({ type: "challenge_open", id, challenge: active.challenge, sample_id } satisfies Request);
  };
  const guess = (target: { sample_id: string } | { decision_id: string }) => {
    if (!active) return;
    const id = take();
    dispatch({ type: "challenge_busy", busy: { id, kind: "guess" } });
    send({ type: "challenge_guess", id, challenge: active.challenge, target } satisfies Request);
  };
  const giveUp = () => {
    if (!active) return;
    const id = take();
    dispatch({ type: "challenge_busy", busy: { id, kind: "giveup" } });
    send({ type: "challenge_giveup", id, challenge: active.challenge } satisfies Request);
  };

  const other: Lang = lang === "en" ? "ko" : "en";
  const sharedProblem = globalProblem(state, route.screen);
  return (
    <LangContext.Provider value={lang}>
      <a class="skip" href="#main" onClick={(event) => { event.preventDefault(); document.getElementById("main")?.focus(); }}><T k="app.skip" /></a>
      <header class="top">
        <div class="logo">
          <Mark />
          <T as="strong" k="app.title" class="brand" />
        </div>
        <nav aria-label={text(lang, "nav.label")} class="nav">
          {NAV.map((screen) => (
            <a key={screen} id={`nav-${screen}`} href={hashOf(screen)} {...(route.screen === screen && { "aria-current": "page" })}>
              <T k={`nav.${screen}`} />
            </a>
          ))}
        </nav>
        <button id="header-menu" type="button" aria-expanded={menu} aria-controls="header-controls" onKeyDown={menuKey} onClick={() => setMenu(!menu)}>
          <T k="controls.menu" />
        </button>
        <div class="controls" id="header-controls" data-menu={menu ? "open" : "closed"} onKeyDown={menuKey}>
          <SiteLink />
          <button id="lang-toggle" type="button" lang={other} aria-label={text(lang, "controls.lang.label")} onClick={() => setLang(other)}>
            <T k="controls.lang.switch" />
          </button>
          <label>
            <T k="controls.theme.label" />{" "}
            <select id="theme-select" value={theme} onChange={(event) => chooseTheme(event.currentTarget.value as Theme)}>
              <T as="option" k="controls.theme.auto" value="auto" />
              <T as="option" k="controls.theme.light" value="light" />
              <T as="option" k="controls.theme.dark" value="dark" />
            </select>
          </label>
        </div>
      </header>
      <main id="main" tabIndex={-1} data-ready={ready ? "true" : "false"} data-screen={route.screen} {...(ready && { "data-flags": ready.flags.join(",") })}>
        {sharedProblem && <ErrorBlock problem={sharedProblem} />}
        <div id="run-completion" class="visually-hidden" role="status" aria-live="polite">{state.running === null && state.results && <T k="setup.run.complete" />}</div>
        {route.screen === "home" && <Home state={state} onRunOneFlag={runOneFlag} onCancelOneFlag={cancelOneFlag} />}
        {origin && ready && <PlantOrigin origin={origin} plant={state.plant} engine={ready.engine_version} screen={route.screen} />}
        {route.screen === "plant" &&
          (ready ? (
            <PlantRoute
              plant={state.plant}
              check={state.check.state}
              link={plant.link}
              engine={ready.engine_version}
              architectures={ready.presets.map((x) => x.id)}
              flags={ready.flags}
              evaluation={ready.evaluation}
              onCard={plant.openCard}
              onCardClose={plant.closeCard}
              onFields={plant.openFields}
              onFieldsClose={plant.closeFields}
              onAct={plant.act}
              onRefusalClose={plant.closeRefusal}
              onTruth={(on) => dispatch({ type: "plant_truth_switched", on })}
              onReactor={plant.askReactor}
              onLeave={(t, lens) => dispatch({ type: "plant_left", t, lens })}
            />
          ) : (
            <T as="p" k="app.loading" />
          ))}
        {route.screen === "setup" &&
          (ready && form ? (
            <Setup ready={ready} form={form} setForm={updateSetup} state={state} link={pageAddress()} linkEngine={linkEngine} linkNotes={linkNotes} leftOut={origin ? leftOutOf(origin.link.spec.actions) : []} onRun={run} onCancel={cancel} />
          ) : (
            <T as="p" k="app.loading" />
          ))}
        {route.screen === "results" && (ready ? <Results state={state} ready={ready} query={route.query} onCancel={cancel} onCancelCard={cancelOneFlag} onSharedHplc={runSharedHplc} /> : <T as="p" k="app.loading" />)}
        {route.screen === "lineage" &&
          (ready && lineageNow ? <Lineage ready={ready} state={state} waiting={waiting} form={lineageNow} setForm={setLineageForm} onShow={showLineage} /> : <T as="p" k="app.loading" />)}
        {route.screen === "challenge" &&
          (ready && challengeNow ? (
            <Challenge ready={ready} state={state} form={challengeNow} setForm={setChallengeForm} actions={{ onStart: startChallenge, onOpen: openSample, onGuess: guess, onGiveUp: giveUp, onNew: () => dispatch({ type: "challenge_reset" }) }} />
          ) : (
            <T as="p" k="app.loading" />
          ))}
        {route.screen === "breakout" &&
          (ready && breakoutNow ? <Breakout ready={ready} state={state} form={breakoutNow} setForm={setBreakoutForm} offer={OFFER} onRun={runBreakout} /> : <T as="p" k="app.loading" />)}
        {route.screen === "notes" && <Notes ready={ready} />}
      </main>
      <footer class="foot">
        <T as="p" k="app.footer" />
        <p><a href="https://github.com/jin-wolee/LS_Bioprocess"><T k="app.source" /></a></p>
      </footer>
    </LangContext.Provider>
  );
}
