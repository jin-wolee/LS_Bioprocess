import type { BreakoutResult, ChallengeVariant, DecisionRecordView, ErrorCode, LineageView, RecordView, RefValue, RefusalReason, Response, Reveal, SampleRecord } from "../protocol.ts";

// What the page knows of the one-seed screens (lab_ui.md sections 8 and 9): the lineage view of the last request, and the challenge in progress. They are folded from the Worker's messages by
// the reducer of state.ts. S3g adds the Break-out result of the last request. A request is remembered with what it asked, because the answer carries no footer: the screen composes the result block from the request and the engine version.

export interface Problem {
  /** The request it answers; null for the Worker itself. */
  id: number | null;
  code: ErrorCode | "worker";
  message: string;
  /** Only with `refused` (an action a rule refuses, P5c and P6b): the rule, and the place of the action in the list that was sent. */
  reason?: RefusalReason;
  index?: number;
}

/** The problem an `error` message of the Worker is: its code and message, and for a refused action its reason and place. */
export const problemOf = (action: Extract<Response, { type: "error" }>): Problem => ({
  id: action.id,
  code: action.code,
  message: action.message,
  ...(action.reason && { reason: action.reason }),
  ...(action.index !== undefined && { index: action.index }),
});

export interface LineageAsked {
  scenario: string;
  seed: number;
  architectures: string[];
}

export interface LineageState {
  /** The id of the request in flight. */
  running: number | null;
  asked: LineageAsked | null;
  /** `key`: the key of the run of the view, as the Worker answered it; a challenge that answers with the same key empties the view (lab_ui.md section 4, rule 2). `action_truth_key`: for a view made with actions, the key of the truth they make; a challenge that answers with it empties the view too. */
  answer: { view: LineageView; sample_ids: string[]; /** The inputs the figures of a pool sample rest on (S4, lab_ui.md section 27, item 2); absent for a routine sample. */ inputs?: RefValue[]; key: string; action_truth_key?: string } | null;
  problem: Problem | null;
}

export interface ChallengeMeta {
  variant: ChallengeVariant;
  scenario: string;
  seed: number;
  shown: string;
}

export interface ActiveChallenge extends ChallengeMeta {
  /** The id the Worker gave the challenge. */
  challenge: string;
  announced_type: string;
  record: RecordView | DecisionRecordView;
  inputs: RefValue[];
  /** The drill-down of the last sample the reader opened. */
  opened: { sample_id: string; sample: SampleRecord } | null;
  /** Present only after the guess or the give-up. */
  reveal: Reveal | null;
}

export type Busy = { id: number; kind: "open"; sample_id: string } | { id: number; kind: "guess" | "giveup" };

export interface ChallengeState {
  starting: { id: number; meta: ChallengeMeta; done: number; total: number } | null;
  active: ActiveChallenge | null;
  busy: Busy | null;
  problem: Problem | null;
}

export interface BreakoutAsked {
  case: string;
  seed: number;
  architectures: string[];
}

export interface BreakoutState {
  /** The id of the request in flight. */
  running: number | null;
  asked: BreakoutAsked | null;
  result: BreakoutResult | null;
  problem: Problem | null;
}

export type OneSeedAction =
  | { type: "lineage_started"; id: number; asked: LineageAsked }
  | { type: "breakout_started"; id: number; asked: BreakoutAsked }
  | { type: "challenge_starting"; id: number; meta: ChallengeMeta }
  | { type: "challenge_busy"; busy: Busy }
  | { type: "challenge_reset" };

export const initialLineage: LineageState = { running: null, asked: null, answer: null, problem: null };
export const initialChallenge: ChallengeState = { starting: null, active: null, busy: null, problem: null };
export const initialBreakout: BreakoutState = { running: null, asked: null, result: null, problem: null };

export const reduceBreakout = (state: BreakoutState, action: Response | OneSeedAction): BreakoutState => {
  switch (action.type) {
    case "breakout_started":
      return { running: action.id, asked: action.asked, result: null, problem: null };
    case "breakout_result":
      return action.id === state.running ? { ...state, running: null, result: action.result, problem: null } : state;
    case "error":
      return action.id !== null && action.id === state.running ? { ...state, running: null, problem: problemOf(action) } : state;
    default:
      return state;
  }
};

/**
 * What the Lineage screen draws (P8a): the view and whether it is waiting. A link from the plant that has not asked for its sample yet (`waiting`: the effect that asks runs after the first frame) shows
 * the waiting state and not the view of an earlier visit, which the request that follows would clear one frame too late.
 */
export const lineageShown = (state: LineageState, waiting: boolean): { answer: LineageState["answer"]; running: boolean } => ({ answer: waiting ? null : state.answer, running: waiting || state.running !== null });

export const reduceLineage = (state: LineageState, action: Response | OneSeedAction): LineageState => {
  switch (action.type) {
    case "lineage_started":
      return { running: action.id, asked: action.asked, answer: null, problem: null };
    case "lineage":
      return action.id === state.running ? { ...state, running: null, answer: { view: action.view, sample_ids: action.sample_ids, ...(action.inputs && { inputs: action.inputs }), key: action.key, ...(action.action_truth_key !== undefined && { action_truth_key: action.action_truth_key }) }, problem: null } : state;
    case "challenge_ready":
      // the run is a challenge now: the view of a run with its key is not kept (a request for it is `locked`, and one sent before the challenge was answered before it)
      return state.answer !== null && (state.answer.key === action.key || state.answer.action_truth_key === action.key) ? { ...state, answer: null, problem: null } : state;
    case "error":
      return action.id !== null && action.id === state.running ? { ...state, running: null, problem: problemOf(action) } : state;
    default:
      return state;
  }
};

export const reduceChallenge = (state: ChallengeState, action: Response | OneSeedAction): ChallengeState => {
  switch (action.type) {
    case "challenge_starting":
      return { starting: { id: action.id, meta: action.meta, done: 0, total: 0 }, active: null, busy: null, problem: null };
    case "challenge_reset":
      return initialChallenge;
    case "challenge_busy":
      return { ...state, busy: action.busy, problem: null };
    case "progress":
      return state.starting && action.id === state.starting.id ? { ...state, starting: { ...state.starting, done: action.done, total: action.total } } : state;
    case "challenge_ready": {
      if (!state.starting || action.id !== state.starting.id) return state;
      const { meta } = state.starting;
      return { starting: null, busy: null, problem: null, active: { ...meta, challenge: action.challenge, announced_type: action.announced_type, record: action.record, inputs: action.inputs, opened: null, reveal: null } };
    }
    case "sample_record":
      return state.active && state.busy?.kind === "open" && state.busy.id === action.id
        ? { ...state, busy: null, active: { ...state.active, opened: { sample_id: state.busy.sample_id, sample: action.sample } } }
        : state;
    case "challenge_reveal":
      return state.active && state.busy && state.busy.id === action.id ? { ...state, busy: null, active: { ...state.active, reveal: action.reveal } } : state;
    case "error": {
      const mine = (state.starting && action.id === state.starting.id) || (state.busy && action.id === state.busy.id);
      return mine ? { ...state, starting: null, busy: null, problem: problemOf(action) } : state;
    }
    default:
      return state;
  }
};
