import { T } from "../ui/T.tsx";
import { LEGEND, STATE_COLOURS } from "./scene_colours.ts";
import type { LegendShape, StateColour } from "./scene_colours.ts";

// The legend of the scene (docs/design/plant_ui.md section 13.4): one line for each colour, with the shapes that wear it and its meaning in words, and one line for the pair of neutral vessels. The lines are
// scene_colours.ts's, the table the scene itself takes its colours from. The shapes are drawn in code and repeat the words.

const PATHS: Record<LegendShape, string> = {
  line: "M0 6h14v2H0Z",
  double: "M0 4h14v2H0ZM0 8h14v2H0Z",
  crossed: "M0 6h14v2H0ZM2 3h2v3H2ZM2 8h2v3H2ZM6 3h2v3H6ZM6 8h2v3H6ZM10 3h2v3h-2ZM10 8h2v3h-2Z",
  arrow: "M7 1 12 12H2Z",
  disc: "M7 4a6 3 0 1 1 0 6a6 3 0 1 1 0-6Z",
  ring: "M7 1.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11Zm0 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5Z",
  ball: "M7 2a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z",
  diamond: "M7 1 13 7 7 13 1 7Z",
  octahedron: "M7 1 11.5 7 7 13 2.5 7Z",
  spike: "M7 1 10 13H4Z",
  plate: "M2 4h10v6H2Z",
  bar: "M1 5.5h12v3H1Z",
  square: "M2 2h10v10H2Z",
  split: "M2 2h10v4H2ZM2 8h10v4H2Z",
  sign: "M1 3h12v8H1Z",
  pennant: "M7 2 12 11H2Z",
  tape: "M1 3h12v2.6H1ZM1 8.4h12V11H1Z",
  cone: "M2 2h10L7 13Z",
};

const Shape = ({ shape }: { shape: LegendShape }) => (
  <svg class="plant-shape" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false">
    <path d={PATHS[shape]} fill="currentColor" fill-rule="evenodd" />
  </svg>
);

/** The five colours in a row, for the summary of the section. */
export const Swatches = () => (
  <span class="plant-swatches" aria-hidden="true">
    {STATE_COLOURS.map((c: StateColour) => (
      <span key={c} data-swatch={c} />
    ))}
  </span>
);

export function Legend() {
  return (
    <dl class="plant-legend-list">
      {LEGEND.map((line) => (
        <div key={line.colour} data-legend={line.colour}>
          <dt>
            <T k={line.name} />
            <span class="plant-shapes">
              {line.shapes.map((s) => (
                <Shape key={`${s.on}:${s.shape}`} shape={s.shape} />
              ))}
            </span>
          </dt>
          <T as="dd" k={line.key} />
        </div>
      ))}
      <div data-legend-neutral>
        <dt>
          <T k="plant.legend.neutral.name" />
          <span class="plant-shapes">
            <span class="plant-vessel-sample" data-full="1" aria-hidden="true" />
            <span class="plant-vessel-sample" data-full="0" aria-hidden="true" />
          </span>
        </dt>
        <T as="dd" k="plant.legend.neutral" />
      </div>
    </dl>
  );
}
