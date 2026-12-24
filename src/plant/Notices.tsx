import { ErrorBlock } from "../ui/ErrorBlock.tsx";
import { hashOf } from "../ui/route.ts";
import { T } from "../ui/T.tsx";
import type { PlantProblem } from "./plant_state.ts";
import { refusalKey } from "./refusal.ts";

// What the page says of a run that did not come (docs/design/plant_ui.md section 16.2). It is said where the reader looks first: in the place of the scene when there is no plan to draw, with a way on, and at the
// head of the rail when an earlier plan is on screen (PlantRoute puts it there, with the notes on the link).

/** The problem in words, with the Worker's own message; for a refused action also the sentence of its reason. */
export function RunProblem({ problem }: { problem: PlantProblem }) {
  return (
    <>
      <ErrorBlock problem={{ id: null, code: problem.code, message: problem.message }} />
      {problem.code === "refused" && <T as="p" k={refusalKey(problem)} data-note="refusal" />}
    </>
  );
}

/** The place of the scene when the run did not come and no earlier plan is there. `linked`: the address asks for a run of its own, so the default plant is somewhere else to go. */
export function Stopped({ problem, linked }: { problem: PlantProblem; linked: boolean }) {
  return (
    <div class="plant-boot plant-stopped" data-plant-stopped>
      <div>
        <T as="h2" k="plant.stopped.heading" />
        <RunProblem problem={problem} />
        {problem.code === "locked" && (
          <p>
            <a href={hashOf("challenge")}>
              <T k="plant.stopped.challenge" />
            </a>
          </p>
        )}
        {linked && (
          <p>
            <a href={hashOf("plant")}>
              <T k="plant.stopped.default" />
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
