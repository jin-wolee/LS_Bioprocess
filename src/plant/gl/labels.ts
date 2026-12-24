import { Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import { BOARD, PLINTH, boardPoint, vesselShape } from "../dims.ts";
import { boardId } from "../board.ts";
import { roomFor } from "../label_room.ts";
import type { LabelBox } from "../label_room.ts";
import type { Layout } from "../layout.ts";
import { LENS } from "../overview.ts";
import type { ScenePlan } from "../../protocol.ts";
import { STAFF_HEAD } from "./motion_staff.ts";

// Text in the scene is ids only (docs/design/plant_ui.md section 1), drawn as DOM overlays that follow their object, never as canvas text: no font file ships, and the page's own fonts and
// languages apply. A label is a marked element (`data-label`: an identifier, invariant 3) moved by a transform each frame the camera has moved.

export interface Labels {
  /** Moves each label to where its object is on the screen; hides one behind the camera or too far away. */
  update(camera: PerspectiveCamera, width: number, height: number): void;
  /** The sign of each record hall: the architecture id and, once its record has arrived, the flags it has on (ids, language-neutral; a dash for none); the lens hall carries a mark (a disc drawn by the style sheet from `data-lens`, not a glyph), the others are dimmed. */
  halls(records: readonly { architecture: string; flags_on: readonly string[] }[], lens: string): void;
  /** The rows on the sign of each board (P6a), in the order of the bays: the first few as `U03 12:50` and how many more there are. Written when the board changes, not every frame. */
  boards(boards: readonly { rows: readonly string[]; more: number }[]): void;
  /** Labels that stay where they are put (the names and halls of the flags board, P6b): one element for each, known to the style sheet by its kind (`plant-label-<kind>`). */
  fixed(items: readonly { text: string; kind: string; x: number; y: number; z: number }[]): void;
  /** The vessels that wear their id (indices into the plan's `units`, plant_ui.md section 13.5); the others wear none. */
  vessels(tagged: readonly number[]): void;
  /** The id of the tube or the figure the pointer is on, over the place given; null when it is on neither. */
  pointer(id: string | null, at?: { x: number; y: number; z: number }): void;
  /** Where the figures of the staff are (in the order of the plan's `staff`; an operator who is off duty has x and z that are NaN): their id tags follow them. */
  follow(places: readonly { x: number; z: number }[]): void;
  /** While one sample is followed (section 14.2): the vessel it came from and the analyzer it is in or was in keep their ids in ink (null: not yet) and every other label steps back; `note` is the label of the events at the
   *  vessel, a line for each. Null: no sample is followed. Written when it changes, not every frame. */
  trail(marks: { vessel: number | null; analyzer: number | null; note: { at: { x: number; y: number; z: number }; lines: readonly (readonly Node[])[] } | null } | null): void;
  /** The labels of the truth overlay (P5b): one element over each place given, which the caller fills; null removes them. Returns the elements, in the order of the places. */
  overlay(places: readonly { x: number; y: number; z: number }[] | null): HTMLElement[];
  /** Labels whose content and place change with the clock (P7c): `count` elements the caller fills; `set(at)` puts one at a place, `set(null)` hides it. */
  items(count: number, kind: string): { el: HTMLElement; set(at: { x: number; y: number; z: number } | null): void }[];
  /** The label of each slot of the confirmation shelf (P7c): the id of the tube and a line for each reported test, `test` and the outcome in words (a stamp is read by its shape and by its text); written again only when its content changed. */
  tubes(count: number): TubeLabels;
  dispose(): void;
}

/** The labels of the tubes of the confirmation shelf: `set(slot, at, tube)` shows the label of a slot over a place with the tube's id and stamps, `set(slot, null)` hides it; `setWords` gives the two outcomes in the page's language. */
export interface TubeLabels {
  set(slot: number, at: { x: number; y: number; z: number } | null, tube?: { id: string; stamps: readonly { test: string; outcome: "detected" | "not_detected" }[] }): void;
  setWords(words: { detected: string; not_detected: string }): void;
}

/** Metres: the id of a vessel of the front row stands before it on the plinth, that of a row behind over the vessel, clear of a beacon, so that no id stands on another vessel. */
const VESSEL_LABEL = { before: 0.55, over: 0.95 };
const NEAR = 11 * LENS; // metres: within it a sign shows its small print
const FAR = 120; // metres: beyond it a label is not drawn (the opening camera of the largest plant stands about 60 m away)

/** The labels of the plant: the range of unit ids at the front of each bay, the id of each analyzer, the architecture of each record hall, the id of a vessel in a state worth reading, and the id of each operator,
 *  which follows the figure and shows when the camera is near. */
export const buildLabels = (host: HTMLElement, layout: Layout, plan: ScenePlan): Labels => {
  const layer = document.createElement("div");
  layer.className = "plant-labels";
  layer.setAttribute("aria-hidden", "true");
  host.appendChild(layer);

  // `clamp`: a label that grows upward from its place (the sign of a hall, with the flags it has on) is kept inside the layer instead of being cut at the top of the view (P8a) or at its sides; `h` is its height, measured when it changes
  type Item = { el: HTMLElement; at: Vector3; on: boolean; clamp?: boolean; h?: number; w?: number; text?: string; box?: LabelBox | null };
  const items: Item[] = [];
  const add = (text: string, kind: string, x: number, y: number, z: number, on = true): Item => {
    const el = document.createElement("span");
    el.className = `plant-label plant-label-${kind}`;
    el.setAttribute("data-label", "");
    el.textContent = text;
    layer.appendChild(el);
    const item = { el, at: new Vector3(x, y, z), on };
    items.push(item);
    return item;
  };
  const bays = layout.bays.flatMap((b) => {
    const own = plan.units.filter((u) => u.bay === b.index + 1);
    const first = own[0];
    const last = own[own.length - 1];
    // on the front edge of the plinth, as a caption under the bay
    return first && last ? [add(first === last ? first.id : `${first.id} – ${last.id}`, "bay", b.footprint.x + b.footprint.w / 2, 0, b.footprint.z + b.footprint.d + 0.9)] : [];
  });
  const vessels = layout.vessels.map((v) => {
    const { radius, height } = vesselShape((layout.bays[v.bay] as { profile: string }).profile);
    const front = !layout.vessels.some((o) => o.bay === v.bay && o.x === v.x && o.z > v.z);
    const at = front ? { y: PLINTH, z: v.z + radius + VESSEL_LABEL.before } : { y: PLINTH + height + VESSEL_LABEL.over, z: v.z };
    return add((plan.units[v.unit] as { id: string }).id, "vessel", v.x, at.y, at.z, false);
  });
  const pointed = add("", "pointer", 0, 0, 0, false);
  const analyzers = layout.analyzers.map((a) => add((plan.analyzers[a.index] as { id: string }).id, "analyzer", a.x, 2.7, a.z));
  // a hall sign has two parts: the id (always) and the flags on (when the record has arrived and the camera is near); the lens hall wears a mark in front of its id
  const signs = layout.halls.map((h) => {
    const item = add("", "hall", h.footprint.x + h.footprint.w / 2, h.footprint.h + 0.35, h.footprint.z + 0.2);
    const id = document.createElement("span");
    id.className = "plant-hall-id";
    id.textContent = h.architecture;
    const flags = document.createElement("span");
    flags.className = "plant-hall-flags";
    item.el.append(id, flags);
    item.clamp = true;
    return { architecture: h.architecture, item, id, flags };
  });

  // the sign of a sampling board has two parts: its id (always) and its first rows (when the camera is near)
  const boardSigns = layout.bays.map((b, i) => {
    const at = boardPoint(b.footprint);
    // the sign stands on the face of the board, its foot on the lower edge of the plate, and grows up over it (P8a)
    const item = add("", "board", at.x, PLINTH + BOARD.bottom + 0.04, at.z + BOARD.thick);
    const id = document.createElement("span");
    id.className = "plant-board-id";
    id.textContent = boardId(i);
    const rows = document.createElement("span");
    rows.className = "plant-board-lines";
    item.el.append(id, rows);
    return rows;
  });

  // the events at the vessel of a followed sample (section 14.2)
  const note = add("", "trail", 0, 0, 0, false);
  let followed: Item[] = [];

  const staff = plan.staff.map((s) => add(s.id, "staff", 0, STAFF_HEAD, 0, false));
  // the labels of the truth overlay: made when the overlay is switched on, removed when it is switched off
  let absences: Item[] = [];

  const v = new Vector3();
  const stand = (el: HTMLElement, x: number, y: number): void => {
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  };
  const place = (camera: PerspectiveCamera, width: number, height: number, item: Item): void => {
    const { el, at, on } = item;
    item.box = null;
    if (!on) {
      if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
      return;
    }
    v.copy(at).project(camera);
    const distance = camera.position.distanceTo(at);
    const far = distance > FAR;
    const near = distance < NEAR ? "1" : "0";
    if (el.dataset.near !== near) {
      el.dataset.near = near;
      delete item.h;
      delete item.w;
    }
    const hidden = v.z > 1 || far || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
    el.style.visibility = hidden ? "hidden" : "visible";
    if (hidden) return;
    let y = (-v.y * 0.5 + 0.5) * height;
    if (item.clamp) y = Math.max(y, (item.h ??= el.offsetHeight) + 4);
    let x = (v.x * 0.5 + 0.5) * width;
    if (item.clamp && Math.abs(v.x) <= 1) {
      const half = (item.w ??= el.offsetWidth) / 2 + 2;
      x = Math.min(width - half, Math.max(half, x));
    }
    item.box = { x, y, w: 0, h: 0 };
    stand(el, x, y);
  };
  return {
    tubes(count) {
      let words = { detected: "detected", not_detected: "not detected" };
      const slots = Array.from({ length: count }, () => add("", "tube", 0, 0, 0, false));
      const written: (string | null)[] = [];
      return {
        setWords(next) {
          words = next;
          written.length = 0;
        },
        set(slot, at, tube) {
          const item = slots[slot];
          if (!item) return;
          item.on = at !== null;
          if (at) item.at.set(at.x, at.y, at.z);
          const key = tube ? JSON.stringify([tube.id, tube.stamps, words]) : null;
          if (written[slot] === key) return;
          written[slot] = key;
          const id = Object.assign(document.createElement("span"), { className: "plant-tube-id", textContent: tube?.id ?? "" });
          const lines = (tube?.stamps ?? []).map((s) => {
            const line = document.createElement("span");
            line.className = "plant-tube-stamp";
            line.dataset.stampOutcome = s.outcome;
            const test = Object.assign(document.createElement("span"), { textContent: s.test });
            test.setAttribute("data-label", "");
            line.append(test, ` · ${words[s.outcome]}`);
            return line;
          });
          item.el.replaceChildren(id, ...lines);
        },
      };
    },
    items(count, kind) {
      return Array.from({ length: count }, () => {
        const item = add("", kind, 0, 0, 0, false);
        return {
          el: item.el,
          set(at) {
            item.on = at !== null;
            if (at) item.at.set(at.x, at.y, at.z);
          },
        };
      });
    },
    overlay(places) {
      for (const a of absences) a.el.remove();
      absences = (places ?? []).map((p) => {
        const el = document.createElement("span");
        el.className = "plant-label plant-label-absence";
        layer.appendChild(el);
        return { el, at: new Vector3(p.x, p.y, p.z), on: true, clamp: true };
      });
      return absences.map((a) => a.el);
    },
    halls(records, lens) {
      for (const sign of signs) {
        const record = records.find((r) => r.architecture === sign.architecture);
        sign.flags.textContent = record ? (record.flags_on.length === 0 ? "–" : record.flags_on.join(" · ")) : "";
        sign.item.el.dataset.lens = sign.architecture === lens ? "1" : "0";
        delete sign.item.h;
        delete sign.item.w;
      }
    },
    fixed(list) {
      for (const i of list) {
        const { el } = add(i.text, i.kind, i.x, i.y, i.z);
        // the id of a hall over a column of the flags board stands up, reading from the cells upward (P8a), so that the ids of neighbouring columns do not run into one another, a derived hall's long id included; the text of the label stays the id
        if (i.kind === "flaghall") el.replaceChildren(Object.assign(document.createElement("span"), { className: "plant-flaghall-text", textContent: i.text }));
      }
    },
    boards(boards) {
      for (const [i, rows] of boardSigns.entries()) {
        const b = boards[i];
        const lines = b ? [...b.rows, ...(b.more > 0 ? [`+${b.more}`] : [])] : [];
        rows.replaceChildren(...lines.map((line) => Object.assign(document.createElement("span"), { textContent: line })));
      }
    },
    vessels(tagged) {
      for (const [i, item] of vessels.entries()) item.on = tagged.includes(i);
    },
    trail(marks) {
      for (const item of followed) delete item.el.dataset.trailOn;
      note.on = marks !== null && marks.note !== null;
      if (marks?.note) {
        const { at, lines } = marks.note;
        note.at.set(at.x, at.y, at.z);
        note.el.replaceChildren(...lines.map((line) => {
          const el = document.createElement("span");
          el.append(...line);
          return el;
        }));
        delete note.w;
        delete note.h;
      }
      followed = marks === null ? [] : [marks.vessel === null ? undefined : vessels[marks.vessel], marks.analyzer === null ? undefined : analyzers[marks.analyzer], note].flatMap((item) => (item ? [item] : []));
      for (const item of followed) item.el.dataset.trailOn = "";
      if (marks === null) delete layer.dataset.trail;
      else layer.dataset.trail = "";
    },
    pointer(id, at) {
      pointed.on = id !== null && at !== undefined;
      if (id !== null && pointed.el.textContent !== id) pointed.el.textContent = id;
      if (at) pointed.at.set(at.x, at.y, at.z);
    },
    follow(places) {
      for (const [i, item] of staff.entries()) {
        const p = places[i];
        item.on = p !== undefined && !Number.isNaN(p.x);
        if (item.on && p) item.at.set(p.x, STAFF_HEAD, p.z);
      }
    },
    update(camera, width, height) {
      for (const item of items) place(camera, width, height, item);
      for (const item of absences) {
        // the caller fills these (overlay.ts), so their size is read again when what they say has changed
        const text = item.el.textContent ?? "";
        if (text !== item.text) {
          item.text = text;
          delete item.w;
          delete item.h;
        }
        place(camera, width, height, item);
      }
      // the names that belong to the followed sample, the halls (the lens first), the analyzers and the ranges of the bays make room for one another in a small scene: one that would touch another goes up until it
      // stands free (section 14.8); a size is read once, when the label changes
      const halls = signs.map((s) => s.item).sort((a, b) => Number(b.el.dataset.lens) - Number(a.el.dataset.lens));
      const crowd = [...new Set([...followed, ...halls, ...analyzers, ...bays])];
      const room = roomFor(crowd.map((item) => (item.box ? { ...item.box, w: (item.w ??= item.el.offsetWidth), h: (item.h ??= item.el.offsetHeight) } : null)));
      for (const [i, item] of crowd.entries()) {
        const up = room[i];
        if (item.box && up === null) item.el.style.visibility = "hidden";
        else if (item.box && up) stand(item.el, item.box.x, item.box.y - up);
      }
    },
    dispose() {
      layer.remove();
    },
  };
};
