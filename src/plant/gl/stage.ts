import { DirectionalLight, HemisphereLight, Scene as ThreeScene, WebGLRenderer } from "three";
import type { InstancedMesh, Mesh } from "three";
import type { Layout } from "../layout.ts";
import type { Tier } from "../scene_types.ts";
import type { Paint } from "./paint.ts";

// The stage of the plant (docs/design/plant_ui.md sections 9, 13.5 and 14.8): the canvas and its renderer, the colour of the floor behind everything, one key light with soft shadows and a low even fill, and the freeing
// of all of it. Nothing here knows what is drawn on it.
//
// P6a keeps the renderer and its canvas from one scene to the next (`kept`): an operator action makes a new plan and so a new scene, and a new renderer would compile its programs again, which takes
// most of a second in the software renderer of the QA and is most of the round trip of section 8. The scene before is freed (its geometries, its maps, its instance buffers) but not its materials, because
// disposing the last material that uses a program deletes the program; the materials are plain objects and go with the scene. `releaseStage` frees the renderer and its context for good, when the reader leaves the plant.

export interface Stage {
  canvas: HTMLCanvasElement;
  renderer: WebGLRenderer;
  /** The name the graphics driver gives its renderer, for the status line. */
  name: string;
  scene: ThreeScene;
  fill: HemisphereLight;
  key: DirectionalLight;
  /** Gives the background the colour of the floor in a light that shows `share` of it. */
  ground(share: number): void;
}

/** Where the key light stands from the middle of the floor, in spans of it. */
const KEY_AT = { x: -0.5, y: 0.85, z: 0.42 };
/** The cosine of the angle between the key light and a face that looks up. */
export const KEY_UP = KEY_AT.y / Math.hypot(KEY_AT.x, KEY_AT.y, KEY_AT.z);

let kept: { canvas: HTMLCanvasElement; renderer: WebGLRenderer; name: string; tier: Tier } | null = null;

/** Frees the renderer kept from the scene before, and its context. */
export const releaseStage = (): void => {
  kept?.renderer.dispose();
  kept?.renderer.forceContextLoss();
  kept?.canvas.remove();
  kept = null;
};

/** The renderer and canvas of the stage: the ones kept from the scene before when they are for the same tier and still live, else new ones. */
const rendererFor = (tier: Tier): NonNullable<typeof kept> => {
  if (kept && (kept.tier !== tier || kept.renderer.getContext().isContextLost())) releaseStage();
  if (kept) return kept;
  const canvas = document.createElement("canvas");
  canvas.className = "plant-canvas";
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(tier === "high" ? Math.min(window.devicePixelRatio || 1, 2) : 1);
  renderer.shadowMap.enabled = tier === "high";
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  kept = { canvas, renderer, name: String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)), tier };
  return kept;
};

/** The canvas in `host` with a renderer for the tier (shadows and the pixel ratio), the ground, and the two lights: the key from the south-west, over the shoulder of a camera that looks north, so that a face
 *  toward the camera is lit and its shadow falls beside it. */
export const buildStage = (host: HTMLElement, layout: Layout, tier: Tier, paint: Paint): Stage => {
  const { canvas, renderer, name } = rendererFor(tier);
  host.prepend(canvas);

  const scene = new ThreeScene();
  const floor = paint.live("floor");
  const ground = floor.clone();
  scene.background = ground;
  const fill = new HemisphereLight();
  scene.add(fill);
  const key = new DirectionalLight();
  const span = Math.max(layout.width, layout.depth);
  key.position.set(layout.width / 2 + span * KEY_AT.x, span * KEY_AT.y, layout.depth / 2 + span * KEY_AT.z);
  key.target.position.set(layout.width / 2, 0, layout.depth / 2);
  key.castShadow = tier === "high";
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 2;
  key.shadow.normalBias = 0.04;
  key.shadow.autoUpdate = false; // the scene asks for it when something has moved (plant_scene.ts)
  Object.assign(key.shadow.camera, { left: -span * 0.6, right: span * 0.6, top: span * 0.5, bottom: -span * 0.5, near: 1, far: span * 2.4 });
  key.shadow.camera.updateProjectionMatrix();
  scene.add(key, key.target);
  return { canvas, renderer, name, scene, fill, key, ground: (share) => void ground.copy(floor).multiplyScalar(share) };
};

const SHADOW_EVERY = 3; // frames: how often the shadows are drawn again while things move

/**
 * When the shadows are drawn again. They are a second drawing of the scene, about as dear as an antialiased picture in the software renderer of the QA, so they are drawn when something has moved, at once in a
 * paused scene and every third frame while the run plays, and never in a scene that stands still. `take` is asked once a frame, before it is drawn, and says whether this frame draws them.
 */
export const shadowsOf = (key: DirectionalLight): { moved(): void; take(playing: boolean): boolean } => {
  let stale = true;
  let since = SHADOW_EVERY;
  return {
    moved() {
      stale = true;
    },
    take(playing) {
      since++;
      if (!stale || (playing && since < SHADOW_EVERY)) return false;
      key.shadow.needsUpdate = true;
      stale = false;
      since = 0;
      return true;
    },
  };
};

/** Frees what the scene holds: every geometry and instance buffer in it, and takes the canvas off the page. Not the materials and not the renderer (see the head of this file). */
export const disposeStage = ({ canvas, scene, key }: Stage): void => {
  key.dispose();
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose();
  });
  canvas.remove();
};
