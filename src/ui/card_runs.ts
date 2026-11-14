import type { Request } from "../protocol.ts";
import { oneFlagCancel, oneFlagRequest } from "./one_flag.ts";
import type { Action, State } from "./state.ts";

// The cards that ask for their run when the reader presses their button, and nowhere else (no effect names them): the one-flag card of Home (A3, lab_ui.md section 26) and the SC15 card of Results (S4 batch 6b,
// lab_ui.md section 27, item 8). The page stays where it is; each run has its own state. Moved out of App.tsx (S4 batch 7b1, finding FK-12), structure only: every line is the one that was there.

export interface CardRuns {
  runOneFlag(): void;
  cancelOneFlag(): void;
  /** The SC15 card asks for its report with the seeds of the result on screen. */
  runSharedHplc(): void;
}

export function cardRuns({ send, state, dispatch, take }: { send: (request: Request) => void; state: State; dispatch: (action: Action) => void; take: () => number }): CardRuns {
  const ready = state.ready;
  return {
    runOneFlag: () => {
      const id = take();
      const request = ready ? oneFlagRequest(ready, id) : null;
      if (!request) return;
      dispatch({ type: "one_flag_started", id });
      send(request satisfies Request);
    },
    cancelOneFlag: () => {
      const request = oneFlagCancel(state.oneFlag);
      if (request) send(request satisfies Request);
    },
    runSharedHplc: () => {
      const seeds = state.results?.footer.seeds;
      if (!seeds || seeds.length === 0) return;
      const id = take();
      dispatch({ type: "shared_hplc_started", id, seeds });
      send({ type: "shared_hplc", id, seeds } satisfies Request);
    },
  };
}
