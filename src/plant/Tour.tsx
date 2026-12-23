import { useContext, useEffect, useRef } from "preact/hooks";
import { text } from "../i18n/index.ts";
import type { ScenePlan, TruthOverlay } from "../protocol.ts";
import { Label, LangContext, T } from "../ui/T.tsx";
import { StepText } from "./TourStepText.tsx";
import { TourCards, TourVerdicts } from "./TourTables.tsx";
import type { Tour as TourState } from "./useTour.ts";
import { TOUR_SPEC } from "./tour.ts";
import "./plant_tour.css";

// The parts of the guided scene (docs/design/plant_ui.md sections 3.5 and 13.2): the line of the rail (the offer on the first entry, the button afterwards), and the box that holds the steps. The state and the effects of the
// tour are useTour.ts's; this draws them. The box is a region that takes the focus when the tour starts, and the text of the step is in a polite live region that exists from then on, so a screen reader
// hears each step as it changes. Back, Next (Finish on the last step) and Skip are buttons; the arrow keys and Escape do the same from useTour.

/** The line of the tour in the rail (section 13.2): on a first visit the offer with its two buttons, afterwards the one button. During a tour the button begins the tour again. */
export function TourLine({ offer, onStart, onLater }: { offer: boolean; onStart: () => void; onLater: () => void }) {
  const lang = useContext(LangContext);
  const hint = text(lang, "plant.tour.button.hint");
  if (!offer)
    return (
      <p class="plant-tour-line" data-plant-hud="tour">
        <button type="button" data-tour-start title={hint} onClick={onStart}>
          <T k="plant.tour.button" />
        </button>
      </p>
    );
  return (
    <p class="plant-tour-line" data-tour="offer">
      <T k="plant.tour.offer.heading" />{" "}
      <button type="button" data-tour-take title={hint} onClick={onStart}>
        <T k="plant.tour.offer.take" />
      </button>{" "}
      <button type="button" data-tour-later onClick={onLater}>
        <T k="plant.tour.offer.later" />
      </button>
    </p>
  );
}

function Box({ tour, plan, truth, onOpen }: { tour: TourState; plan: ScenePlan; truth: Extract<TruthOverlay, { kind: "sample" }> | null; onOpen: (architecture: string) => void }) {
  const lang = useContext(LangContext);
  const box = useRef<HTMLElement>(null);
  const step = tour.steps[tour.step ?? 0];
  const last = tour.step === tour.steps.length - 1;
  // the box takes the focus when the tour starts and gives it back, when the tour ends, to what had it (the button of the HUD), or to that button when what had it is gone (the offer)
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    box.current?.focus();
    return () => (opener?.isConnected ? opener : document.querySelector<HTMLElement>("[data-tour-start]"))?.focus();
  }, []);
  return (
    <section ref={box} class="plant-tour" data-tour="step" data-tour-step={tour.waiting ? "waiting" : step?.id} tabIndex={-1} role="region" aria-label={text(lang, "plant.tour.region")}>
      {step && !tour.waiting && (
        <p class="plant-tour-progress" data-tour-progress>
          <T k="plant.tour.progress" parts={{ n: <Label>{(tour.step ?? 0) + 1}</Label>, total: <Label>{tour.steps.length}</Label> }} />
          {step.optional && (
            <>
              {" "}
              <T k="plant.tour.optional" class="plant-tour-optional" />
            </>
          )}
        </p>
      )}
      <div class="plant-tour-body">
        <div class="plant-tour-live" aria-live="polite" aria-atomic="true" data-tour-live>
          {tour.waiting || !step || !tour.sample ? <T as="p" k="plant.tour.waiting" /> : <StepText plan={plan} sample={tour.sample} step={step} level="h2" />}
        </div>
        {tour.step === 0 || tour.waiting ? (
          <>
            <T as="p" k="plant.tour.scenario" class="plant-tour-note" parts={{ scenario: <Label>{TOUR_SPEC.run.scenario}</Label> }} />
            <T as="p" k="plant.tour.keys" class="plant-tour-note" />
          </>
        ) : null}
        {!tour.waiting && tour.sample && step?.id === "records" && <TourCards plan={plan} sample={tour.sample} onOpen={onOpen} />}
        {!tour.waiting && tour.sample && step?.id === "truth" && <TourVerdicts sample={tour.sample} view={truth} />}
      </div>
      <div class="plant-tour-buttons">
        <button type="button" data-tour-back disabled={tour.waiting || tour.step === 0} onClick={() => tour.move(-1)}>
          <T k="plant.tour.back" />
        </button>
        <button type="button" data-tour-next disabled={tour.waiting} onClick={() => tour.move(1)}>
          <T k={last ? "plant.tour.finish" : "plant.tour.next"} />
        </button>
        <button type="button" data-tour-skip onClick={tour.skip}>
          <T k="plant.tour.skip" />
        </button>
      </div>
    </section>
  );
}

/** The box while a tour is on, or nothing: the column at the left of the scene (a sheet over its foot on a phone). */
export function Tour({ tour, plan, truth, onOpen }: { tour: TourState; plan: ScenePlan; truth: Extract<TruthOverlay, { kind: "sample" }> | null; onOpen: (architecture: string) => void }) {
  return tour.step === null ? null : <Box tour={tour} plan={plan} truth={truth} onOpen={onOpen} />;
}
