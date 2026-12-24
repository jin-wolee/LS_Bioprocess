import { useEffect, useState } from "preact/hooks";
import type { ScenePlan } from "../protocol.ts";
import { followedIndex } from "./trail.ts";

// Which sample the reader follows (docs/design/plant_ui.md sections 14.1 and 14.6): the one state the page keeps of the mode, an id and not an index, so that it holds over a new plan (an operator action) when the run
// still has the sample. It starts from the link and follows the link when that changes.

export interface TrailMode {
  /** The id asked for, by the reader or by the link; the address holds it. */
  id: string | null;
  /** The index into the plan's `samples`, or null: no sample is followed. */
  sample: number | null;
  /** The id asked for when the run does not hold it, for the notes on the link. */
  unknown: string | null;
  /** The reader entered the mode on the page, and not a link. */
  byReader: boolean;
  follow(id: string): void;
  leave(): void;
}

export function useTrail(plan: ScenePlan | null, linked: string | null): TrailMode {
  const [asked, setAsked] = useState<{ id: string | null; byReader: boolean }>({ id: linked, byReader: false });
  useEffect(() => setAsked((now) => (now.id === linked ? now : { id: linked, byReader: false })), [linked]);
  const sample = plan === null ? null : followedIndex(plan, asked.id);
  return {
    id: asked.id,
    sample,
    unknown: plan !== null && sample === null ? asked.id : null,
    byReader: asked.byReader,
    follow: (id) => setAsked({ id, byReader: true }),
    leave: () => setAsked({ id: null, byReader: true }),
  };
}
