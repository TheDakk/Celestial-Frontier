/*
 * Composes a landing's scene from a kit, as an ordered list of steps from far to near. A step is a plane the kit
 * draws (one alternate by the world's seed, with its growth where the world has plant life), the water band
 * (`water.ts`), or a named point where the game draws what the kit does not: the sky's bodies, what stands in the
 * middle distance, swimmers, residents, a road, plants, the weather, flyers, a weather event, a titan, the air. `flattenScene` plays the
 * steps into one picture, for a still, a cache or a hash. Nothing is scaled. Whole-number arithmetic only.
 *
 * A scene's pixel values: 0 is nothing; 1 + 4 x ramp + shade is the kit's ramp of that number (its place in
 * `kit.ramps`) at that shade, 0 dark to 3 light; in a scene with a water band the next four values after the kit's
 * are the band's mixed colours; FLORA_BASE + FLORA_SPAN x n + v is pixel value v of the n-th
 * picture stood in the scene, to be shown in that picture's own colours.
 */
import type { Picture, PixelBuffer } from '@cf/art-compose';
import { orderPlaces, pickLayer } from './pick';
import { CUT_SIZE, SCENE_LIGHTS, SLOT_KINDS } from './types';
import { paintWater, waterMixes, type WaterBand } from './water';
import type { SceneKit, SceneLayer, SceneLight, SceneRoute, SceneSlot, SceneStage, SlotKind } from './types';

/** The first pixel value of the first picture stood in a scene. */
export const FLORA_BASE = 0x8000;
/** The pixel values kept for each such picture: a creature picture's values, 0 to 28, fit below it. */
export const FLORA_SPAN = 32;
/** The most pictures that can stand in one scene: their values end at 0xFFFF. */
export const MAX_STOOD = 1024;

/**
 * The points of a scene where the game draws, in the order they come. After the ground they are in the legacy game's
 * own order (hdVista 12069 to 12619): creatures, a settlement's road over them (12382), plants, weather, flyers, the
 * weather event, the titan, then the frame, then the region's air over everything. `midground` is the kit's own depth, which the legacy game's single
 * painting did not have: a settlement, the far herd and a deck's storm spot stand on the middle layer, behind the near one.
 */
export const INSERTION_POINTS = ['sky-bodies', 'midground', 'swimmers', 'residents', 'road', 'plants', 'weather', 'flyers', 'event', 'titan', 'air'] as const;
export type InsertionPoint = (typeof INSERTION_POINTS)[number];
/** The planes a kit draws, in the order they come. `ice` or `dry` comes in place of the water band. */
export type PlaneName = 'sky' | 'far' | 'middle' | 'near' | 'ice' | 'dry' | 'ground' | 'frame';

export interface SceneRequest {
  readonly worldSeed: number;
  readonly regionKey: string;
  readonly route: SceneRoute;
  readonly stage: SceneStage;
  readonly light: SceneLight;
  /** Whether the world has plant life: the kit's growth layers are drawn only then, and without it a ramp with a `bare` line is shown as its bare ramp, but for the snow light. */
  readonly vegetation: boolean;
  /** The world's water: a liquid band is drawn as water (`water.ts`); a frozen one is the kit's `ice`, none its `dry` bed. */
  readonly water: 'liquid' | 'frozen' | 'none';
}
/** A scene's places by kind (see `ComposedScene.slots`). */
export type ScenePlaces = Readonly<Record<Exclude<SlotKind, 'shore'>, readonly SceneSlot[]>> & { readonly shore?: readonly SceneSlot[] };
export interface ScenePicture extends Picture { readonly w: number; readonly h: number; readonly pixels: Uint16Array }
export type SceneStep =
  | { readonly kind: 'plane'; readonly name: PlaneName; readonly buffer: ScenePicture }
  /** The water band, rows `first` to `last`, painted by `paintWater` over what the steps before it drew. */
  | ({ readonly kind: 'water' } & WaterBand)
  | { readonly kind: 'insert'; readonly name: InsertionPoint };
export interface ComposedScene {
  readonly w: number;
  readonly h: number;
  /** Far to near. A plane's 0 is see-through. */
  readonly steps: readonly SceneStep[];
  /** The colour (0xRRGGBB) of each kit pixel value in the light asked for, on a world with or without plant life as asked; index 0 is 0. The same table serves every plane. A scene with a water step has the band's four mixed colours after the kit's. */
  readonly colours: readonly number[];
  /**
   * The places the cut shows, by kind, in the cut's own coordinates, in the order this world takes them. Every kind
   * is here but `shore`, which is here only where the cut shows a shore place: a scene of a kit that marks none is
   * what it was before the kind was read, key for key (the recorded scenes hold every key).
   */
  readonly slots: ScenePlaces;
  /** The row of the cut where the sky meets the land or the sea, or null when the route has none. */
  readonly horizon: number | null;
  /** `route:<asked>` when the kit lacks the route and its first is shown; `state:ice`, `state:dry` when the world's water has no layer in the kit. */
  readonly gaps: readonly string[];
}

/**
 * The colour of each kit pixel value under a light: index 0 is 0, then each ramp's four colours in the kit's order.
 * On a world with no plant life (`vegetation` false) a ramp with a `bare` line has its bare ramp's colours instead,
 * but not under the snow light: lying snow is the ground of a lifeless world as of a living one (the legacy game, 11961).
 */
export function sceneColours(kit: SceneKit, light: SceneLight, vegetation = true): number[] {
  if (!(SCENE_LIGHTS as readonly string[]).includes(light)) throw new Error(`scene: no light ${String(light)}`);
  if (vegetation || light === 'snow') return [0, ...kit.ramps.flatMap((ramp) => ramp.lights[light])];
  const named = new Map(kit.ramps.map((ramp) => [ramp.name, ramp]));
  return [0, ...kit.ramps.flatMap((ramp) => ((Object.hasOwn(kit.bare, ramp.name) ? named.get(kit.bare[ramp.name]!) : undefined) ?? ramp).lights[light])];
}

interface Cut { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** Draws one alternate of a layer onto a cut-sized plane, `drift` pixels right of its written place; what falls outside the cut is dropped. */
function drawAlternate(plane: Uint16Array, cut: Cut, layer: SceneLayer, alternate: number, drift: number, rampNumber: ReadonlyMap<string, number>): void {
  const alt = layer.alternates[alternate];
  if (alt === undefined) return;
  const bases = layer.ramps.map((name) => 1 + 4 * (rampNumber.get(name) ?? 0));
  const left = alt.x + drift;
  const top = layer.line - (alt.h - 1);
  const from = layer.repeat ? cut.x : Math.max(cut.x, left);
  const to = layer.repeat ? cut.x + cut.w : Math.min(cut.x + cut.w, left + alt.w);
  for (let ay = 0; ay < alt.h; ay++) {
    const y = top + ay - cut.y;
    if (y < 0 || y >= cut.h) continue;
    for (let x = from; x < to; x++) {
      const ax = (((x - left) % alt.w) + alt.w) % alt.w;
      const v = alt.pixels[ay * alt.w + ax] ?? 0;
      if (v === 0) continue;
      plane[y * cut.w + (x - cut.x)] = (bases[(v - 1) >> 2] ?? 0) + ((v - 1) & 3);
    }
  }
}

/**
 * Alternates are picked per layer from a stream of (worldSeed, regionKey, layer name, renderer version); never from
 * gameplay random numbers. A kit that lacks the route asked for gives its first route and the gap `route:<asked>`.
 * The light chooses the colours only: the planes are the same in every light.
 */
export function composeScene(kit: SceneKit, request: SceneRequest): ComposedScene {
  if (!Object.hasOwn(CUT_SIZE, request.stage)) throw new Error(`scene: no stage ${String(request.stage)}`);
  if (typeof request.vegetation !== 'boolean') throw new Error(`scene: vegetation is ${String(request.vegetation)}: say true or false`);
  const colours = sceneColours(kit, request.light, request.vegetation);
  if (request.water !== 'liquid' && request.water !== 'frozen' && request.water !== 'none') throw new Error(`scene: no water state ${String(request.water)}`);
  const gaps: string[] = [];
  let route = kit.routes.find((r) => r.route === request.route);
  if (route === undefined) {
    route = kit.routes[0];
    gaps.push(`route:${request.route}`);
  }
  if (route === undefined) throw new Error(`scene: kit ${kit.biome} has no route`);
  const rampNumber = new Map(kit.ramps.map((ramp, i) => [ramp.name, i]));
  const [w, h] = CUT_SIZE[request.stage];
  const cut: Cut = { x: route.cuts[request.stage][0], y: route.cuts[request.stage][1], w, h };
  const covers = new Map(route.covers.map((layer) => [layer.name as string, layer]));

  const plane = (name: PlaneName, draw: (pixels: Uint16Array) => void): SceneStep => {
    const pixels = new Uint16Array(w * h);
    draw(pixels);
    return { kind: 'plane', name, buffer: { w, h, pixels } };
  };
  const insert = (name: InsertionPoint): SceneStep => ({ kind: 'insert', name });
  const base = (name: 'sky' | 'far' | 'middle' | 'near' | 'ground' | 'frame'): SceneStep => plane(name, (pixels) => {
    const layer = route.layers.find((l) => l.name === name);
    if (layer === undefined) return;
    const picked = pickLayer(layer, request.worldSeed, request.regionKey);
    drawAlternate(pixels, cut, layer, picked.alternate, picked.drift, rampNumber);
    // Growth lies on the alternate picked, and moves with it.
    const growth = request.vegetation ? covers.get(`${name}-growth`) : undefined;
    if (growth !== undefined) drawAlternate(pixels, cut, growth, picked.alternate, picked.drift, rampNumber);
  });

  const steps: SceneStep[] = [base('sky'), insert('sky-bodies'), base('far'), base('middle'), insert('midground'), base('near')];
  if (route.water !== null) {
    const state = request.water === 'frozen' ? 'ice' : request.water === 'none' ? 'dry' : null;
    const stateLayer = state === null ? undefined : route.waterStates.find((layer) => layer.name === state);
    if (state !== null && stateLayer === undefined) gaps.push(`state:${state}`);
    if (state !== null && stateLayer !== undefined) {
      const picked = pickLayer(stateLayer, request.worldSeed, request.regionKey);
      steps.push(plane(state, (pixels) => drawAlternate(pixels, cut, stateLayer, picked.alternate, picked.drift, rampNumber)));
    } else {
      const ramp = 1 + 4 * (rampNumber.get(route.water.ramp) ?? 0);
      steps.push({ kind: 'water', first: route.water.y0 - cut.y, last: route.water.y1 - cut.y, left: cut.x, base: ramp, mixes: colours.length, worldSeed: request.worldSeed, regionKey: request.regionKey });
      colours.push(...waterMixes(colours.slice(ramp, ramp + 4)));
    }
  }
  steps.push(insert('swimmers'), base('ground'), insert('residents'), insert('road'), insert('plants'), insert('weather'), insert('flyers'), insert('event'), insert('titan'), base('frame'), insert('air'));

  const shown = route.slots.filter((slot) => slot.x >= cut.x && slot.x < cut.x + w && slot.ground >= cut.y && slot.ground < cut.y + h)
    .map((slot) => ({ ...slot, x: slot.x - cut.x, ground: slot.ground - cut.y }));
  const slots = Object.fromEntries(SLOT_KINDS.map((kind) => [kind, orderPlaces(shown, kind, request.worldSeed, request.regionKey)] as const)
    .filter(([kind, places]) => kind !== 'shore' || places.length > 0)) as unknown as ScenePlaces;
  const horizon = route.horizon === null ? null : route.horizon - cut.y;
  return { w, h, steps, colours, slots, horizon, gaps };
}

/**
 * The scene as one picture: the steps played in order, far to near. At each insertion point `draw` is called with the
 * picture so far, to draw into it what the game stands there (see `standPicture`); with no `draw`, the kit alone.
 * The water step paints its band over what was drawn before it, darker under a mass: a pixel last drawn by the
 * middle plane or by anything after it (the sky, its bodies and the far plane are not masses). What is drawn after
 * the water step lies over the band and has no reflection.
 */
export function flattenScene(scene: ComposedScene, draw?: (point: InsertionPoint, picture: ScenePicture) => void): ScenePicture {
  const { w, h } = scene;
  const pixels = new Uint16Array(w * h);
  const picture: ScenePicture = { w, h, pixels };
  // Until the water step is played, each pixel's mark says whether a mass drew it last.
  let mass = scene.steps.some((step) => step.kind === 'water') ? new Uint8Array(w * h) : null;
  let solid = 0;
  for (const step of scene.steps) {
    if (step.kind === 'insert') {
      if (draw === undefined) continue;
      const before = mass === null ? null : pixels.slice();
      draw(step.name, picture);
      if (mass !== null && before !== null) for (let i = 0; i < pixels.length; i++) if (pixels[i] !== before[i]) mass[i] = solid;
    } else if (step.kind === 'plane') {
      if (step.name === 'middle') solid = 1;
      const from = step.buffer.pixels;
      for (let i = 0; i < from.length; i++) {
        if (from[i] === 0) continue;
        pixels[i] = from[i]!;
        if (mass !== null) mass[i] = solid;
      }
    } else {
      paintWater(pixels, mass ?? new Uint8Array(w * h), w, h, step);
      mass = null;
    }
  }
  return picture;
}

/**
 * Stands a picture (a plant's, a creature's) on a place of a scene picture: its lowest drawn row on the place's row,
 * its middle drawn column on the place's column, whole, every drawn pixel as FLORA_BASE + FLORA_SPAN x n + its
 * value. `n` is the picture's number in this scene: 0 to MAX_STOOD - 1. Pixels that fall outside the scene are dropped.
 */
export function standPicture(target: ScenePicture, picture: PixelBuffer, slot: { readonly x: number; readonly ground: number }, n: number): void {
  if (!Number.isInteger(n) || n < 0 || n >= MAX_STOOD) throw new RangeError(`scene: picture number ${String(n)} is outside 0 to ${MAX_STOOD - 1}: a scene holds ${MAX_STOOD} stood pictures`);
  let x0 = picture.w;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < picture.h; y++) {
    for (let x = 0; x < picture.w; x++) {
      const v = picture.pixels[y * picture.w + x] ?? 0;
      if (v === 0) continue;
      if (v >= FLORA_SPAN) throw new RangeError(`scene: picture ${n} holds pixel value ${v}: a stood picture's values are below ${FLORA_SPAN}`);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y1 = y;
    }
  }
  if (x1 < 0) return;
  const dx = slot.x - ((x0 + x1) >> 1);
  const dy = slot.ground - y1;
  const base = FLORA_BASE + FLORA_SPAN * n;
  for (let py = 0; py <= y1; py++) {
    const y = py + dy;
    if (y < 0 || y >= target.h) continue;
    for (let px = x0; px <= x1; px++) {
      const v = picture.pixels[py * picture.w + px] ?? 0;
      const x = px + dx;
      if (v !== 0 && x >= 0 && x < target.w) target.pixels[y * target.w + x] = base + v;
    }
  }
}
