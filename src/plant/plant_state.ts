import type { ErrorCode, ReactorValue, RefusalReason, Response, SampleRecord, ScenePlan, TruthOverlay } from "../protocol.ts";
import { sameSpec } from "./link.ts";
import type { Resume } from "./opening.ts";
import { DEFAULT_PLANT } from "./spec.ts";
import type { PlantAsk } from "./spec.ts";

// What the page knows of the plant (docs/design/plant_ui.md sections 5.5 and 6, rule 3), folded from the Worker's messages by the reducer of ui/state.ts. The page asks for a plan under an epoch
// that grows with every request; an answer or an error whose epoch is not the newest asked for is dropped, so a slow older run can never replace a newer one. The plan on screen stays until the
// newer answer arrives.
//
// The plan of `plant_ready` holds the hall of the first architecture; the others arrive as `plant_halls` and are merged here as they come, beside the plan and not into it: the plan on screen stays
// the same object, so the clock and the scene are not rebuilt when a hall arrives. The record panel (P5a) asks the Worker for the rows of one card and keeps the answer of that request only.
//
// P5b adds the truth overlay (section 3.3): the switch, and the answers of the two requests the overlay makes (the placeholders of the halls, the truth of the sample the record panel shows), each
// kept for its own request only. Nothing of it is held while the switch is off. The sample panel reads the rows of its sample in a slot of its own (`fields`), beside the record panel's.
//
// P6a (docs/design/plant_ui.md section 5.5, "As built in P6a"): an operator action is a request of its own (`plant_acted`): the spec of the newest request has the reader's list with the new action in it,
// and the plan on screen keeps its own spec (`shown`). The answer of that epoch replaces the plan and says where the clock resumes (`act.resume`); a refusal, or an answer
// whose causality check is false, puts the page back on the plan on screen (`backOnScreen`: its spec and its epoch, so its cards and its overlay are read as before; `act.refusal`, which the form says in
// words). At most one such request is alive at a time: the bar is disabled while it is. A run of the route that fails goes back the same way, with its problem kept.
//
// P7c: the spec is the run form's or a break-out case (`PlantAsk`), and in a case the overlay has a third slot, `breakout`, for the pick `{ breakout: true }` (plant_ui.md section 3.3, "As built in P7c").
// Section 15.2: while a sample is followed and the switch is on, a fourth, `reactor`, for the pick `{ reactor_of }`.
//
// P5c keeps the plant when the reader leaves it (docs/design/plant_ui.md section 7, "As built in P5c"): `spec` is the spec of the newest request, so that the plant is asked for again only when the route wants
// another one or the last one failed (`needsRun`); `view` is the clock instant and the lens at the moment the reader left, which Back returns to; and a challenge started on the run empties the overlay (`plant_run_locked`).

export type PlantReady = Omit<Extract<Response, { type: "plant_ready" }>, "type" | "id">;

export interface PlantProblem {
  code: ErrorCode;
  message: string;
  /** With `refused` only: the rule of section 5.6, and the index of the action in the list that was sent. */
  reason?: RefusalReason;
  index?: number;
}

/** The card the reader opened: the request, and its answer or its refusal. */
export interface PlantRecordState {
  id: number;
  epoch: number;
  architecture: string;
  sample_id: string;
  view: SampleRecord | null;
  problem: PlantProblem | null;
}

/** One request of the overlay and its answer or its refusal (`locked` is the refusal the switch says in words). */
export interface PlantTruthSlot<V> {
  id: number;
  epoch: number;
  view: V | null;
  problem: PlantProblem | null;
  /** A challenge was started on the run after this request was made: its answer, if it still comes, is not kept. */
  closed?: true;
}
export type HallsTruth = Extract<TruthOverlay, { kind: "halls" }>;
export type SampleTruth = Extract<TruthOverlay, { kind: "sample" }>;
export type BreakoutTruth = Extract<TruthOverlay, { kind: "breakout" }>;
export type ReactorTruth = Extract<TruthOverlay, { kind: "reactor" }>;
export interface PlantTruthState {
  /** The switch "Show what the simulation knows". */
  on: boolean;
  /** The placeholders of the halls built when it was asked. */
  halls: PlantTruthSlot<HallsTruth> | null;
  /** The truth of the sample the record panel shows. */
  sample: (PlantTruthSlot<SampleTruth> & { sample_id: string }) | null;
  /** P7c, a case only: what the simulation knows of the event (the origin and the units it reached). Absent until it is asked for. */
  breakout?: PlantTruthSlot<BreakoutTruth> | null;
  /** What the reactor of the followed sample held at its draw and at its run (section 15.2). Absent until it is asked for. */
  reactor?: (PlantTruthSlot<ReactorTruth> & { sample_id: string }) | null;
}

/** What the form says of the last action that did not stand: the Worker's refusal, or a causality check that came back false (a defect to report, never a state to tolerate). */
export type ActRefusal = { kind: "error"; problem: PlantProblem } | { kind: "causality"; check: "prefix_equal" | "truth_equal" };

export interface PlantActState {
  /** The action request in flight: its epoch, and whether the clock was playing when the reader acted. */
  pending: { epoch: number; play: boolean } | null;
  refusal: ActRefusal | null;
  /** Where the clock resumes after the accepted answer of an action. */
  resume: Resume | null;
}

/** Where the reader left the plant: the instant of the clock (whole seconds of the run) and the hall the lens reads. */
export interface PlantView {
  t: number;
  lens: string | null;
}

export interface PlantState {
  /** The newest epoch asked for, or the epoch of the plan on screen after a request that did not stand; 0 before the first request. */
  epoch: number;
  /** The spec of the newest request, or of the plan on screen after a request that did not stand; null when there is neither. */
  spec: PlantAsk | null;
  /** The spec the plan on screen was asked for with; null while there is no plan. */
  shown: PlantAsk | null;
  view: PlantView | null;
  /** The id of the request of that epoch while it is unanswered. */
  running: number | null;
  ready: PlantReady | null;
  /** The halls that came after `ready`, in the order they arrived. */
  halls: ScenePlan["records"];
  record: PlantRecordState | null;
  /** The rows the sample panel shows of its sample, from the lens hall. */
  fields: PlantRecordState | null;
  truth: PlantTruthState;
  /** P6a: the operator actions. */
  act: PlantActState;
  problem: PlantProblem | null;
}

/** What the page itself says to the plant's state, besides the Worker's messages. */
export type PlantPageAction =
  | { type: "plant_started"; id: number; epoch: number; spec: PlantAsk }
  | { type: "plant_acted"; id: number; epoch: number; spec: PlantAsk; play: boolean }
  | { type: "plant_refusal_closed" }
  // the reader left the link whose run did not come, for the plan the page has
  | { type: "plant_problem_closed" }
  | { type: "plant_left"; t: number; lens: string | null }
  // `key`: the key a challenge answered with (`challenge_ready`); the plant's own is the one its `plant_ready` came with (lab_ui.md section 4, rule 2)
  | { type: "plant_run_locked"; key: string }
  | { type: "plant_record_started"; id: number; epoch: number; architecture: string; sample_id: string; role?: "fields" }
  | { type: "plant_record_closed"; role?: "fields" }
  | { type: "plant_truth_switched"; on: boolean }
  | { type: "plant_truth_started"; id: number; epoch: number; pick: { halls: true } | { sample_id: string } | { breakout: true } | { reactor_of: string } };
export type PlantAction = Response | PlantPageAction;

export const NO_TRUTH: PlantTruthState = { on: false, halls: null, sample: null };
export const NO_ACT: PlantActState = { pending: null, refusal: null, resume: null };
export const initialPlant: PlantState = { epoch: 0, spec: null, shown: null, view: null, running: null, ready: null, halls: [], record: null, fields: null, truth: NO_TRUTH, act: NO_ACT, problem: null };

const problemOf = (action: Extract<Response, { type: "error" }>): PlantProblem => ({ code: action.code, message: action.message, ...(action.reason && { reason: action.reason }), ...(action.index !== undefined && { index: action.index }) });

/** The halls of the plan on screen in the order of its layout: the first hall and the ones merged since (a hall that has not arrived is simply missing). */
export const hallsOfPlan = (plan: ScenePlan, halls: ScenePlan["records"]): ScenePlan["records"] => {
  const order = plan.layout.architectures;
  return [...plan.records, ...halls].sort((a, b) => order.indexOf(a.architecture) - order.indexOf(b.architecture));
};

/** The overlay with what was asked emptied: the requests stay as slots so that a late answer or error of one finds its place and is neither kept nor taken for the plant's. */
const emptied = (t: PlantTruthState): PlantTruthState => ({
  on: t.on, halls: t.halls && { ...t.halls, view: null, problem: null }, sample: t.sample && { ...t.sample, view: null, problem: null },
  ...(t.breakout && { breakout: { ...t.breakout, view: null, problem: null } }),
  ...(t.reactor && { reactor: { ...t.reactor, view: null, problem: null } }),
});

/** The spec the plant is entered with: the link's, else the one the page has, else the default plant's. A run that failed is not one the page has. */
export const wantedSpec = (plant: PlantState, link: PlantAsk | null): PlantAsk => link ?? plant.spec ?? DEFAULT_PLANT;

/** Whether the route wants a run the page has not asked for: nothing is asked again for a spec that is on its way or on screen. A run that failed is asked for again, once for each entry (section 7). */
export const needsRun = (plant: PlantState, want: PlantAsk): boolean => !sameSpec(plant.spec, want);

/** The page after a request that did not stand: on the plan on screen again, or on none. */
const backOnScreen = (state: PlantState): PlantState => ({ ...state, epoch: state.ready?.epoch ?? state.epoch, spec: state.shown, running: null });

/** The pick the overlay asks for in a break-out case (plant_ui.md section 3.3, "As built in P7c"): only when the switch is on, only in a case, only with a plan on screen; otherwise nothing is asked. */
export const breakoutAsk = (on: boolean, inCase: boolean, epoch: number | undefined): { breakout: true } | null => (on && inCase && epoch !== undefined ? { breakout: true } : null);

/** The pick the page asks for about the reactor of the followed sample (plant_ui.md section 15.2): nothing while the switch is off. */
export const reactorAsk = (on: boolean, sample_id: string): { reactor_of: string } | null => (on ? { reactor_of: sample_id } : null);

/** What the page shows of the reactor of the followed sample: the values of the answer about it while the switch is on, and otherwise nothing (off, not answered, refused, another sample). */
export const reactorOf = (truth: PlantTruthState, followed: string | null): readonly ReactorValue[] | null =>
  truth.on && followed !== null && truth.reactor?.sample_id === followed ? (truth.reactor.view?.values ?? null) : null;

/** The overlay after a challenge was started on its run: nothing is held of what the simulation knows, each slot says `locked` as a new request would, and a late answer is not kept. */
const closed = (t: PlantTruthState): PlantTruthState => {
  const locked: PlantProblem = { code: "locked", message: "a challenge was started on this run" };
  return {
    on: t.on, halls: t.halls && { ...t.halls, view: null, problem: locked, closed: true }, sample: t.sample && { ...t.sample, view: null, problem: locked, closed: true },
    ...(t.reactor && { reactor: { ...t.reactor, view: null, problem: locked, closed: true as const } }),
  };
};

const truthError = (t: PlantTruthState, action: Extract<Response, { type: "error" }>): PlantTruthState | null => {
  if (t.halls?.id === action.id) return { ...t, halls: { ...t.halls, problem: problemOf(action) } };
  if (t.sample?.id === action.id) return { ...t, sample: { ...t.sample, problem: problemOf(action) } };
  if (t.breakout?.id === action.id) return { ...t, breakout: { ...t.breakout, problem: problemOf(action) } };
  if (t.reactor?.id === action.id) return { ...t, reactor: { ...t.reactor, problem: problemOf(action) } };
  return null;
};

export const reducePlant = (state: PlantState, action: PlantAction): PlantState => {
  switch (action.type) {
    case "plant_started":
      return { ...state, epoch: action.epoch, spec: action.spec, view: sameSpec(state.spec, action.spec) ? state.view : null, running: action.id, act: NO_ACT, problem: null };
    case "plant_acted":
      return {
        ...state, epoch: action.epoch, spec: action.spec, view: sameSpec(state.spec, action.spec) ? state.view : null, running: action.id, problem: null,
        act: { pending: { epoch: action.epoch, play: action.play }, refusal: null, resume: null },
      };
    case "plant_refusal_closed":
      return { ...state, act: { ...state.act, refusal: null } };
    case "plant_problem_closed":
      return { ...state, problem: null };
    case "plant_left":
      return { ...state, view: { t: action.t, lens: action.lens }, record: null, fields: null, act: { ...state.act, resume: null } };
    case "plant_run_locked":
      return state.ready !== null && (state.ready.key === action.key || state.ready.action_truth_key === action.key) && (state.truth.halls !== null || state.truth.sample !== null) ? { ...state, truth: closed(state.truth) } : state;
    case "plant_ready": {
      if (action.epoch !== state.epoch) return state;
      const ready: PlantReady = { epoch: action.epoch, plan: action.plan, resume_at: action.resume_at, hashes: action.hashes, checks: action.checks, key: action.key, ...(action.action_truth_key !== undefined && { action_truth_key: action.action_truth_key }) };
      const pending = state.act.pending;
      const acted = pending !== null && pending.epoch === action.epoch;
      // the answer to an action whose causality check is false is not drawn: the plan, the clock and the list stay as they were (section 5.5, step 3)
      if (acted && (action.checks.prefix_equal === false || action.checks.truth_equal === false)) {
        return { ...backOnScreen(state), act: { pending: null, refusal: { kind: "causality", check: action.checks.prefix_equal === false ? "prefix_equal" : "truth_equal" }, resume: null } };
      }
      // a new plan: the overlay of the old one goes with it (the switch stays as the reader left it)
      return {
        ...state, running: null, ready, shown: state.spec, halls: [], record: null, fields: null, truth: { on: state.truth.on, halls: null, sample: null },
        act: acted ? { pending: null, refusal: null, resume: { epoch: action.epoch, t: action.resume_at, play: pending.play } } : state.act, problem: null,
      };
    }
    case "plant_halls": {
      // a hall belongs to the plan of its own epoch: it is dropped when that is not the newest asked for, or not the one on screen, or when the hall is already there
      if (action.epoch !== state.epoch || state.ready === null || state.ready.epoch !== action.epoch) return state;
      const have = new Set([...state.ready.plan.records, ...state.halls].map((r) => r.architecture));
      const fresh = action.records.filter((r) => !have.has(r.architecture));
      if (fresh.length === 0) return state;
      return { ...state, halls: [...state.halls, ...fresh], ready: { ...state.ready, hashes: { ...state.ready.hashes, cells: { ...state.ready.hashes.cells, ...action.cells } } } };
    }
    case "plant_record_started": {
      const slot: PlantRecordState = { id: action.id, epoch: action.epoch, architecture: action.architecture, sample_id: action.sample_id, view: null, problem: null };
      return action.role === "fields" ? { ...state, fields: slot } : { ...state, record: slot };
    }
    case "plant_record_closed":
      return action.role === "fields" ? { ...state, fields: null } : { ...state, record: null };
    case "plant_record_view": {
      const answer = (r: PlantRecordState | null): PlantRecordState | null =>
        r !== null && action.id === r.id && action.epoch === state.epoch && r.epoch === action.epoch ? { ...r, view: action.sample, problem: null } : r;
      return { ...state, record: answer(state.record), fields: answer(state.fields) };
    }
    case "plant_truth_switched":
      return { ...state, truth: action.on ? { ...state.truth, on: true } : emptied({ ...state.truth, on: false }) };
    case "plant_truth_started": {
      const t = state.truth;
      if ("halls" in action.pick) return { ...state, truth: { ...t, halls: { id: action.id, epoch: action.epoch, view: null, problem: null } } };
      if ("breakout" in action.pick) return { ...state, truth: { ...t, breakout: { id: action.id, epoch: action.epoch, view: null, problem: null } } };
      if ("reactor_of" in action.pick) return { ...state, truth: { ...t, reactor: { id: action.id, epoch: action.epoch, sample_id: action.pick.reactor_of, view: null, problem: null } } };
      return { ...state, truth: { ...t, sample: { id: action.id, epoch: action.epoch, sample_id: action.pick.sample_id, view: null, problem: null } } };
    }
    case "plant_truth_view": {
      const t = state.truth;
      if (!t.on || action.epoch !== state.epoch) return state;
      if (action.view.kind === "halls" && t.halls?.id === action.id && t.halls.epoch === action.epoch && !t.halls.closed) return { ...state, truth: { ...t, halls: { ...t.halls, view: action.view, problem: null } } };
      if (action.view.kind === "sample" && t.sample?.id === action.id && t.sample.epoch === action.epoch && !t.sample.closed) return { ...state, truth: { ...t, sample: { ...t.sample, view: action.view, problem: null } } };
      if (action.view.kind === "breakout" && t.breakout?.id === action.id && t.breakout.epoch === action.epoch && !t.breakout.closed) return { ...state, truth: { ...t, breakout: { ...t.breakout, view: action.view, problem: null } } };
      if (action.view.kind === "reactor" && t.reactor?.id === action.id && t.reactor.epoch === action.epoch && !t.reactor.closed) return { ...state, truth: { ...t, reactor: { ...t.reactor, view: action.view, problem: null } } };
      return state;
    }
    case "error": {
      if (action.epoch === undefined || action.epoch !== state.epoch) return state;
      // the refusal of the action just sent: the list goes back to what it was and the form says why (the plan on screen is untouched)
      if (state.act.pending !== null && state.act.pending.epoch === action.epoch && action.id === state.running) {
        return { ...backOnScreen(state), problem: null, act: { pending: null, refusal: { kind: "error", problem: problemOf(action) }, resume: null } };
      }
      // an error about the open card is the record panel's problem, about the sample panel's rows that panel's, about an overlay request the overlay's; any other error of this epoch is the plant's
      if (state.record !== null && action.id === state.record.id) return { ...state, record: { ...state.record, problem: problemOf(action) } };
      if (state.fields !== null && action.id === state.fields.id) return { ...state, fields: { ...state.fields, problem: problemOf(action) } };
      const truth = truthError(state.truth, action);
      if (truth !== null) return { ...state, truth };
      // the run did not come: the page is on the plan it had. An error that comes after the plan (a hall that could not be built) leaves it on screen
      return { ...(action.id === state.running ? backOnScreen(state) : state), running: null, problem: problemOf(action) };
    }
    default:
      return state;
  }
};
