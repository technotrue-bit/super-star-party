/**
 * The first picture of a screen, drawn a bit at a time.
 *
 * Drawing a whole scene for the first time is the longest stop in starting the game: every shader has to be built and
 * every shape and picture sent to the graphics chip before that one draw returns. On TrueAIGaming the game sits in the
 * site's page and a phone runs both on one thread, so the page froze for it. Here the shaders are asked for first and
 * waited for with the page running, then the scene is drawn a few things at a time (the rest left out through their
 * layers). Once it has been through, a full draw has nothing left to wait for.
 */
import * as THREE from "three";
import { type Steps, breath } from "../core/slices";

/** Things drawn for the first time in one go, when they all share shaders already built. */
const A_DRAW = 12;
/** And of those, this many that need a shader nothing before them did. */
const NEW_KINDS = 3;

/** What decides which shaders a thing needs, near enough: two with the same key share theirs. */
export function lookKey(o: THREE.Object3D): string | null {
  const mesh = o as THREE.Mesh;
  const drawn = mesh.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite;
  if (!drawn || !mesh.material) return null;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const kind = (o as THREE.InstancedMesh).isInstancedMesh ? ((o as THREE.InstancedMesh).instanceColor ? "inst-tinted" : "inst") : (o as THREE.SkinnedMesh).isSkinnedMesh ? "skin" : o.type;
  return [
    kind,
    Object.keys(mesh.geometry?.attributes ?? {}).join(),
    o.castShadow ? "cast" : "",
    o.receiveShadow ? "recv" : "",
    ...mats.map((m) => {
      const r = m as unknown as Record<string, unknown>;
      const maps = Object.keys(r).filter((k) => /map$/i.test(k) && r[k]).join();
      const own = (m as THREE.ShaderMaterial).isShaderMaterial ? m.uuid : m.customProgramCacheKey();
      return [m.type, own, maps, m.side, m.transparent, m.vertexColors, m.alphaTest > 0, r.fog, r.flatShading].join();
    }),
  ].join("|");
}

const moment = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/** The longest to wait for the shaders: one still missing by then is waited for when it's drawn. */
const WARM_MS = 5000;

export interface FirstLook {
  scene: THREE.Object3D;
  /** Draws the scene as the game does. */
  draw(): void;
  /** Builds the shaders a thing needs, without waiting for them; settles when they're there. */
  warm(o: THREE.Object3D): Promise<unknown>;
  /** The screen has gone since: leave the rest. */
  over(): boolean;
}

/** Nothing else may draw the scene until these are done: most of it is out of sight meanwhile. */
export function* firstLookSteps({ scene, draw, warm, over }: FirstLook): Steps<void> {
  const met = new Set<string>();
  /** Everything that shows, in the order it is drawn here, and whether it is the first of its kind. */
  const things: Array<{ o: THREE.Object3D; first: boolean }> = [];
  scene.traverseVisible((o) => {
    const key = lookKey(o);
    if (!key) return;
    things.push({ o, first: !met.has(key) });
    met.add(key);
  });
  yield;
  const building: Array<Promise<unknown>> = [];
  for (const { o, first } of things) {
    if (!first) continue;
    building.push(warm(o));
    yield;
  }
  yield Promise.race([Promise.all(building), moment(WARM_MS)]);

  const masks = new Map<THREE.Object3D, number>();
  for (const { o } of things) {
    masks.set(o, o.layers.mask);
    o.layers.mask = 0;
  }
  try {
    for (let i = 0; i < things.length && !over(); ) {
      const some: THREE.Object3D[] = [];
      let kinds = 0;
      do {
        if (things[i].first) kinds++;
        some.push(things[i++].o);
      } while (i < things.length && some.length < A_DRAW && !(things[i].first && kinds === NEW_KINDS));
      for (const o of some) o.layers.mask = masks.get(o)!;
      draw();
      for (const o of some) o.layers.mask = 0;
      // For the page, and for the graphics chip to get through what it was sent. (Not an animation frame: Safari gives a
      // game in someone else's page only 30 of those a second till it's touched.)
      yield breath();
    }
  } finally {
    for (const [o, mask] of masks) o.layers.mask = mask;
  }
}
