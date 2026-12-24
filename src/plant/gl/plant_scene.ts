import { Plane, Raycaster, Vector2, Vector3 } from "three";
import { drag, followGoal, lookKey, tubeScale, zoom } from "../controls.ts";
import type { View } from "../controls.ts";
import { focusOf } from "../focus.ts";
import type { Point } from "../layout.ts";
import { FOV, HEAD, LENS } from "../overview.ts";
import { pickNearest, targetsAt } from "../pick.ts";
import { itemPoint } from "../pick_items.ts";
import type { Hit, Ray } from "../pick.ts";
import type { Scene, SceneOptions } from "../scene_types.ts";
import { sceneAt } from "../scene_at.ts";
import type { SceneState } from "../scene_at.ts";
import { trailPoints } from "../trail_path.ts";
import { taggedVessels } from "../vessel_tags.ts";
import { pickedOfKey } from "../view.ts";
import type { Picked } from "../view.ts";
import { RING, buildAvatar, buildRings, ringHeight } from "./avatar.ts";
import { buildRoom } from "./floor.ts";
import { listen } from "./input.ts";
import { buildBoards } from "./boards.ts";
import { buildFlagsBoard } from "./flags.ts";
import { buildHover } from "./hover.ts";
import { buildItems } from "./items.ts";
import { buildLabels } from "./labels.ts";
import { buildLook } from "./look.ts";
import { buildMotion } from "./motion.ts";
import { buildOverlay } from "./overlay.ts";
import { createPaint } from "./paint.ts";
import { buildRig } from "./rig.ts";
import { buildShelves } from "./shelves.ts";
import { buildThings } from "./shapes.ts";
import { buildStage, disposeStage, shadowsOf } from "./stage.ts";
import { buildTrail } from "./trail.ts";
import { buildWalker } from "./walker.ts";
import "./fonts.css";

export { releaseStage } from "./stage.ts";

// The scene of the plant (docs/design/plant_ui.md sections 2, 3, 9 and 13): the one module that makes a WebGL renderer. It builds the floor and the things from the layout, puts a plain operator figure
// at the entrance, and runs a frame loop that walks the figure (click, or the keys), moves the camera (rig.ts: drag, wheel, pinch, keys) and draws. Everything it decides with is in the
// pure modules (layout, overview, walk, controls, scene_at); this file is the glue to three.js and the DOM. Its frame loop is the one place that passes wall seconds to the clock of the run, and the scene it
// draws is `sceneAt` at the instant the clock reads (P4). The colours are the paint's (paint.ts), which follows the theme of the page.

/** How far the scene steps back while one sample is followed (section 14.2): the share of the floor mixed into every colour, and what is left of the shadows. Nothing is hidden. */
const STEP_BACK = { colours: 0.6, shadows: 0.45 };
const walkingKeys = new Set(["w", "a", "s", "d", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export const mountScene = ({ host, layout, plan, tier, theme, playback, reducedMotion, lens: initialLens, flags, onPick, onPickObject, onPickCell, onFollowEnd }: SceneOptions): Scene => {
  const paint = createPaint(theme);
  const stage = buildStage(host, layout, tier, paint);
  const { canvas, renderer, scene } = stage;

  const built = buildThings(layout, paint);
  scene.add(buildRoom(layout, paint), built.group);

  const disposables = [...built.disposables];
  const avatar = buildAvatar(paint, disposables);
  scene.add(avatar);
  const { marker, ring } = buildRings(paint, disposables);
  scene.add(marker, ring);

  const labels = buildLabels(host, layout, plan);
  const look = buildLook(host);
  const boards = buildBoards(plan, labels);
  const flagsBoard = buildFlagsBoard(layout, plan, flags, scene, labels, paint, disposables);
  const motion = buildMotion(layout, plan, stage, labels, paint, disposables);
  scene.add(motion.group);
  // a break-out case (P7c): the rack, the stations and the shelf, the links, the tape and the confirming tubes, and the overlay of the event; null for every other run
  const items = buildItems(host, layout, plan, scene, labels, initialLens, paint, disposables);
  let drawn = Number.NaN; // the clock reading `motion` was last written for
  let tubes = 1; // the size the tubes were last drawn at (tubeScale of the camera's distance, to a tenth)
  // the record halls: the cards on the shelves, the lens and the card a click meets (shelves.ts)
  const shelves = buildShelves(host, layout, plan, motion, labels, initialLens);
  // the truth overlay (P5b): the placeholders on the rails of the halls, built when the page hands over the Worker's answer
  const overlay = buildOverlay(host, layout, plan, motion.group, labels, paint, initialLens);
  // the path of a followed sample (section 14), built when the page asks for one; the metres a pixel shows where the camera looks, to a tenth of themselves, so that its line keeps its width on the screen
  const trail = buildTrail(host, layout, plan, scene, labels, theme);
  let trailed: number | null = null;
  let pixel = 0;

  // the object the panel shows, the tube the camera follows, and the state of the floor at the clock reading last drawn
  let picked: Picked | null = null;
  let following: number | null = null;
  let state: SceneState = sceneAt(plan, playback.get().t);
  const endFollow = (): void => {
    if (following === null) return;
    following = null;
    delete host.dataset.plantFollowNdc;
    onFollowEnd();
  };

  // the walker (walker.ts) and the camera (rig.ts)
  const walker = buildWalker(layout, marker);
  const rig = buildRig(layout, walker.position, reducedMotion);
  const { camera } = rig;
  const byHand = (move: (v: View) => View): void => {
    endFollow();
    rig.byHand(move);
  };

  const ray = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  const hit = new Vector3();
  const ndc = new Vector2();
  const projected = new Vector3();
  /** Where a picked object stands on the floor at the clock reading last drawn, or null (an operator off duty, a tube that has left the floor). */
  const pointOf = (p: Picked): Point | null => {
    if (p.kind === "reactor") return layout.vessels[p.index] ?? null;
    if (p.kind === "analyzer") return layout.analyzers[p.index] ?? null;
    if (p.kind === "staff") {
      const s = state.staff[p.index];
      return s?.on_duty ? { x: s.x, z: s.z } : null;
    }
    if (p.kind === "lot" || p.kind === "equipment" || p.kind === "confirm") return itemPoint(plan, layout, p);
    const tube = state.tubes.find((x) => x.sample === p.index);
    return tube ? { x: tube.x, z: tube.z } : null;
  };
  /** The ray from the camera through a point of the canvas: in `ray`, and as plain numbers for the pick. */
  const aim = (x: number, y: number): Ray => {
    ndc.set((x / (canvas.clientWidth || 1)) * 2 - 1, -(y / (canvas.clientHeight || 1)) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    return { origin: [o.x, o.y, o.z], dir: [d.x, d.y, d.z] };
  };

  // the vessels that wear their id: the ones in a state worth reading, the one under the pointer, the one whose button in the objects list has the focus and the picked one
  const hover = buildHover(canvas, plan, layout, labels, aim, pointOf);
  const unitOf = plan.samples.map((x) => x.unit);
  let focused: Picked | null = null;
  const tag = (): void => {
    const drawnFrom = trailed !== null && (plan.samples[trailed]?.drawn_s ?? Number.POSITIVE_INFINITY) <= state.t ? [unitOf[trailed] as number] : [];
    labels.vessels(taggedVessels(state, unitOf, [...drawnFrom, ...[hover.over, focused, picked].flatMap((p) => (p?.kind === "reactor" ? [p.index] : []))]));
  };

  const handlers = {
    click(x: number, y: number) {
      const line = aim(x, y);
      // the nearest thing along the ray: a vessel, an analyzer, a figure on duty, a tube, or a card on a shelf (the arithmetic of P5a, compared by its distance along the ray); a click that meets none walks
      const card = shelves.pick(ray.ray);
      const cell = flagsBoard.pick(ray.ray);
      const cards: Hit<Picked | { card: true } | { cell: true }>[] = [...(card ? [{ what: { card: true as const }, t: card.distance }] : []), ...(cell ? [{ what: { cell: true as const }, t: cell.distance }] : [])];
      const nearest = pickNearest<Picked | { card: true } | { cell: true }>(line, targetsAt(plan, layout, state), cards);
      if (nearest) endFollow();
      if (nearest && "card" in nearest.what && card) return onPick(card.architecture, card.sample);
      if (nearest && "cell" in nearest.what && cell) return onPickCell(cell.hall, cell.flag);
      if (nearest && "kind" in nearest.what) return onPickObject(nearest.what);
      if (!ray.ray.intersectPlane(floor, hit)) return;
      endFollow();
      walker.walkTo({ x: Math.min(layout.width, Math.max(0, hit.x)), z: Math.min(layout.depth, Math.max(0, hit.z)) });
      rig.toWalker();
    },
    hover: hover.move,
    look: (dx: number, dy: number) => byHand((v) => drag(v, dx, dy)),
    zoom: (delta: number) => byHand((v) => zoom(v, delta)),
    key(name: string, down: boolean): boolean {
      if (walkingKeys.has(name)) {
        if (down) walker.keys.add(name);
        else walker.keys.delete(name);
        return true;
      }
      if (!down) return false;
      // F is the page's (it follows a picked sample); the camera takes the keys of `lookKey`
      const turned = lookKey(name);
      if (turned === null) return false;
      byHand(turned);
      return true;
    },
  };
  const stopListening = listen(canvas, handlers);

  const resize = (): void => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    rig.resize(w, h);
  };
  // a new size empties the canvas, so the scene is drawn again in the same frame and the reader sees no gap when the rail opens or closes
  const observer = new ResizeObserver(() => {
    resize();
    if (!renderer.getContext().isContextLost()) renderer.render(scene, camera);
  });
  observer.observe(host);
  resize();

  let last = performance.now();
  let raf = 0;
  let calls = "";
  const shadows = shadowsOf(stage.key);
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (renderer.getContext().isContextLost()) return;

    // the clock of the run: wall seconds in, and the scene written again only when the reading changed, or when the camera has moved far enough for the tubes to be drawn at another size
    playback.tick(dt);
    const t = playback.get().t;
    const grow = Math.round(tubeScale(rig.dist) * 10) / 10;
    const shown = trailed === null ? pixel : Number(((2 * rig.dist * LENS * Math.tan((FOV * Math.PI) / 360)) / (canvas.clientHeight || 1)).toPrecision(2));
    if (t !== drawn || grow !== tubes || shown !== pixel) {
      pixel = shown;
      if (t !== drawn) state = sceneAt(plan, t);
      drawn = t;
      tubes = grow;
      shadows.moved();
      tag();
      motion.update(state, grow);
      trail.update(state, grow, pixel);
      boards.update(t);
      const count = String(state.tubes.length);
      if (host.dataset.plantTubes !== count) host.dataset.plantTubes = count;
      // the camera follows the tube it was told to: every reading of the clock while the run plays, and, under reduced motion, only when the paused clock is moved (a cut, section 9); while the tube is not on the floor the camera stays where it was
      const goal = followGoal(following === null ? undefined : state.tubes.find((x) => x.sample === following), reducedMotion, playback.get().playing);
      if (goal) rig.look(goal);
    }
    shelves.update(t);
    overlay.update(t);
    items?.update(t);

    // held keys walk the figure and cancel a click's path and a follow
    const walked = walker.step(dt, rig.yaw);
    if (walked !== null) shadows.moved();
    if (walked === "keys") {
      endFollow();
      rig.toWalker();
    }
    rig.step(dt, walker.position);
    if (hover.update(state)) tag();

    avatar.position.set(walker.position.x, reducedMotion ? 0 : Math.abs(Math.sin(walker.walked * 9)) * 0.05, walker.position.z);
    avatar.rotation.y = -walker.facing;
    // the ring on the floor about the picked object, where it is now; and, while the camera follows a tube, where that tube is on the screen (-1 to 1 on both axes is inside the view)
    const at = picked === null ? null : pointOf(picked);
    ring.visible = at !== null;
    if (at) {
      ring.position.set(at.x, ringHeight((picked as Picked).kind), at.z);
      ring.scale.setScalar(RING[(picked as Picked).kind]);
    }
    const followed = following === null ? undefined : state.tubes.find((x) => x.sample === following);
    if (followed) {
      projected.set(followed.x, followed.y + 0.2, followed.z).project(camera);
      const where = `[${projected.x.toFixed(3)},${projected.y.toFixed(3)}]`;
      if (host.dataset.plantFollowNdc !== where) host.dataset.plantFollowNdc = where;
    }
    labels.update(camera, canvas.clientWidth || 1, canvas.clientHeight || 1);
    look.update(rig.lookAt, camera, HEAD);
    const withShadows = shadows.take(playback.get().playing);
    renderer.render(scene, camera);
    // the count of a frame that draws the shadows too: the whole of what a frame can cost
    const n = String(renderer.info.render.calls);
    if (withShadows && n !== calls) {
      calls = n;
      host.dataset.plantCalls = n;
    }
  };
  /** After the paint has changed: the instances that bring their own colours are written again with the next frame. */
  const repaint = (): void => {
    drawn = Number.NaN;
    flagsBoard.repaint();
    items?.repaint();
  };
  // what the scene built, by kind: the figures of the staff are one for each operator of the plan
  const objects = { ...built.objects, staff: plan.staff.length, flags: 1, ...items?.objects };
  host.dataset.plantObjects = JSON.stringify(objects);
  raf = requestAnimationFrame(frame);

  return {
    renderer: stage.name,
    objects,
    focus(key: string) {
      state = sceneAt(plan, playback.get().t); // the floor at the clock reading just set (a step of the tour seeks, then brings the camera), not at the last frame
      const target = focusOf(plan, layout, key, pointOf);
      if (!target) return;
      endFollow();
      look.set(key);
      rig.bring(target);
    },
    setPick(next) {
      picked = next;
      tag();
      if (next === null || next.kind !== "sample") endFollow();
    },
    setFollow(sample) {
      if (sample === null) {
        following = null;
        delete host.dataset.plantFollowNdc;
        return;
      }
      following = sample;
      rig.approach(pointOf({ kind: "sample", index: sample }));
    },
    setOverlay: overlay.set,
    setBreakout: (data) => items?.setBreakout(data),
    setWords: (words) => items?.setWords(words),
    setHalls(records) {
      shelves.setHalls(records);
      flagsBoard.setHalls(records);
      items?.setHalls(records);
    },
    setLens(architecture) {
      shelves.setLens(architecture);
      overlay.setLens(architecture);
      items?.setLens(architecture);
    },
    setTheme(next) {
      paint.set(next);
      trail.setTheme(next);
      repaint();
    },
    setTrail(data) {
      const another = (data?.sample ?? null) !== trailed; // the same sample in other words (the language of the page) leaves the camera where it is
      trailed = data?.sample ?? null;
      trail.set(data);
      paint.fade(data === null ? 0 : STEP_BACK.colours);
      stage.key.shadow.intensity = data === null ? 1 : STEP_BACK.shadows;
      if (another) rig.frame(data === null ? null : trailPoints(plan, data.sample));
      repaint();
    },
    point(key) {
      focused = key === null ? null : pickedOfKey(plan, key);
      tag();
    },
    dispose() {
      cancelAnimationFrame(raf);
      stopListening();
      observer.disconnect();
      labels.dispose();
      for (const d of disposables) if (!("isMaterial" in d)) d.dispose(); // the materials stay: disposing the last one of a program deletes the program (stage.ts)
      disposeStage(stage);
    },
  };
};
