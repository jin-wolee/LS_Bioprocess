import { hashOf } from "../ui/route.ts";
import { plantQuery } from "./link.ts";
import type { PlantAsk } from "./spec.ts";

// What the address holds of the plant (docs/design/plant_ui.md section 5.5, "As built in P6a"): the plant link of the spec, written with `history.replaceState` after a run has settled, so that a reload or
// a copied address reopens the same run with its actions. Entering the plant does not rewrite the address of a reader who has done nothing: it is written when the list is not empty or when the address
// already carries `actions` (the last action undone). The link has no instant. Section 14.6: the sample the reader follows is in it by the same rule, written when what the address says of it is no longer true.

/** The hash to write, or null when there is nothing to write: no action and none in the address, and the address follows the sample the reader follows (or, like the reader, none); or the address already holds it. */
export const addressFor = (spec: PlantAsk, engine: string, current: string, follow: string | null = null): string | null => {
  const followed = new URLSearchParams(current.split("?")[1] ?? "").get("follow");
  if (spec.actions.length === 0 && !/[?&]actions=/.test(current) && followed === follow) return null;
  const next = hashOf("plant", plantQuery(spec, { engine, follow }));
  return next === current ? null : next;
};
