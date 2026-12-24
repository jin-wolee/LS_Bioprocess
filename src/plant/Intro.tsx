import type { PlantProblem } from "./plant_state.ts";
import { RunProblem } from "./Notices.tsx";
import { Label, T } from "../ui/T.tsx";

// The text of the plant route (docs/design/plant_ui.md sections 9 and 13.2): the lead, the status line and, without WebGL, the heading and the notice. With WebGL the heading of the page is the first thing in the
// box of the scene, which stands over this text (PlantRoute), and so are the problem of a run that did not come and the notes on the link (Notices.tsx, section 16.2). It is part of the first load.

/** What the scene is doing: not asked for, being fetched, drawn, or failed with the message of the error. */
export type SceneStatus = { kind: "none" | "loading" | "ready" } | { kind: "failed"; message: string; messageKey?: "plant.status.scene.lost" };

export function Intro({ webgl, planned, breakout, scenario, problem, scene, state, renderer }: {
  webgl: boolean;
  /** The plant is a break-out case (P7c): its lead says so. */
  breakout: boolean;
  /** The scenario of the run the page asked for (the lead names it, P8a); for a case the lead is the case's. */
  scenario: string;
  /** Whether the Worker's first plan has arrived. */
  planned: boolean;
  problem: PlantProblem | null;
  scene: SceneStatus;
  /** The value of `data-plant-status`: `text` without WebGL, `none` when there is no plan to draw, otherwise the scene's state. */
  state: string;
  renderer: string | null;
}) {
  return (
    <section class="plant-intro" aria-labelledby="plant-heading">
      {!webgl && <T as="h1" k="plant.heading" id="plant-heading" />}
      <T as="p" k={breakout ? "plant.case.lead" : webgl ? "plant.lead" : "plant.lead.text"} {...(!breakout && { parts: { scenario: <Label>{scenario}</Label> } })} />
      {!webgl && problem && <RunProblem problem={problem} />}
      <p id="plant-status" role="status" data-plant-status={state} class="plant-status">
        <T k={planned ? "plant.status.plan.ready" : problem ? "plant.status.plan.none" : "plant.status.plan.waiting"} />{" "}
        {webgl && scene.kind === "loading" && planned && <T k="plant.status.scene.loading" />}
        {webgl && scene.kind === "ready" && <T k="plant.status.scene.ready" />}
        {scene.kind === "failed" && (
          <>
            <T k="plant.status.scene.failed" />{" "}
            <code>
              {scene.messageKey ? <T k={scene.messageKey} /> : <Label engine>{scene.message}</Label>}
            </code>
          </>
        )}{" "}
        {renderer && <T k="plant.status.renderer" parts={{ renderer: <Label engine>{renderer}</Label> }} />}
      </p>
      {scene.kind === "failed" && <button id="plant-reload" type="button" onClick={() => window.location.reload()}><T k="plant.status.scene.reload" /></button>}
      {!webgl && (
        <div class="notice" role="note" data-plant-fallback>
          <T as="h2" k="plant.nowebgl.heading" />
          <T as="p" k="plant.nowebgl.notice" />
        </div>
      )}
    </section>
  );
}
