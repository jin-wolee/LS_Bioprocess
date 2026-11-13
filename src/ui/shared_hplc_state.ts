import type { PoolOffer, RefValue, Response, SharedHplcReport } from "../protocol.ts";
import { problemOf } from "./one_seed_state.ts";
import type { Problem } from "./one_seed_state.ts";

// What the page knows of the SC15 request of the Results screen (lab_ui.md section 27, item 8): the request in flight, the seeds it asked for, its answer and its problem. A request is remembered with the seeds it
// asked for, because the answer carries no footer: the card composes its result block from the report. `run_started` clears it (state.ts): a result on screen always belongs to the run that made it.

export type { PoolOffer };

export interface SharedHplcState {
  /** The id of the request in flight. */
  running: number | null;
  asked: { seeds: number[] } | null;
  answer: { report: SharedHplcReport; inputs: RefValue[] } | null;
  problem: Problem | null;
}

export type SharedHplcAction = { type: "shared_hplc_started"; id: number; seeds: number[] };

export const initialSharedHplc: SharedHplcState = { running: null, asked: null, answer: null, problem: null };

export const reduceSharedHplc = (state: SharedHplcState, action: Response | SharedHplcAction): SharedHplcState => {
  switch (action.type) {
    case "shared_hplc_started":
      return { running: action.id, asked: { seeds: action.seeds }, answer: null, problem: null };
    case "shared_hplc_result":
      return action.id === state.running ? { ...state, running: null, answer: { report: action.report, inputs: action.inputs }, problem: null } : state;
    case "error":
      return action.id !== null && action.id === state.running ? { ...state, running: null, problem: problemOf(action) } : state;
    default:
      return state;
  }
};
