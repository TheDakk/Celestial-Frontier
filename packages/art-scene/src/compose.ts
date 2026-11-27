/*
 * Composes a landing's scene from a kit: the six layers back to front, one alternate each by the world's seed; the
 * water band mirroring what is above it; the world's own flora on the kit's flora places; then the cut for the stage.
 * The whole canvas is composed and the cut taken from it, so nothing is scaled. Whole-number arithmetic only.
 *
 * A composed scene's pixel values: 0 is nothing; 1 + 4 x ramp + shade is the kit's ramp of that number (its place in
 * `kit.ramps`) at that shade, 0 dark to 3 light; FLORA_BASE + FLORA_SPAN x n + v is pixel value v of the n-th plant
 * given, to be shown in that plant's own colours.
 */
import type { Picture, PixelBuffer } from '@cf/art-compose';
import { pickLayer } from './pick';
import { CUT_SIZE, SCENE_LIGHTS, SCENE_WIDTH } from './types';
import type { SceneKit, SceneLayer, SceneLight, SceneRoute, SceneRouteKit, SceneSlot, SceneStage } from './types';

/** The first pixel value of the first plant. */
export const FLORA_BASE = 0x8000;
/** The pixel values kept for each plant: a creature picture's values, 0 to 28, fit below it. */
export const FLORA_SPAN = 32;

export interface SceneRequest {
  readonly worldSeed: number;
  readonly regionKey: string;
  readonly route: SceneRoute;
  readonly stage: SceneStage;
  readonly light: SceneLight;
  /** Pictures of the world's own flora, each stood on a flora place the cut shows, in order; those past the last place are not drawn. */
  readonly flora: readonly PixelBuffer[];
}
export interface ScenePicture extends Picture { readonly w: number; readonly h: number; readonly pixels: Uint16Array }
export interface ComposedScene {
  readonly buffer: ScenePicture;
  /** The colour (0xRRGGBB) of each kit pixel value in the light asked for; index 0 is 0. A plant's values are not here. */
  readonly colours: readonly number[];
  /** The places the cut shows, in the cut's own coordinates. */
  readonly slots: readonly SceneSlot[];
  /** `route:<asked>` when the kit lacks the route asked for and its first route is shown. */
  readonly gaps: readonly string[];
}

/** The colour of each kit pixel value under a light: index 0 is 0, then each ramp's four colours in the kit's order. */
export function sceneColours(kit: SceneKit, light: SceneLight): number[] {
  if (!(SCENE_LIGHTS as readonly string[]).includes(light)) throw new Error(`scene: no light ${String(light)}`);
  return [0, ...kit.ramps.flatMap((ramp) => ramp.lights[light])];
}

/** Draws the layer's picked alternate onto the canvas; rows and columns off the canvas are dropped. */
function drawLayer(canvas: Uint16Array, height: number, layer: SceneLayer, rampNumber: ReadonlyMap<string, number>, worldSeed: number, regionKey: string): void {
  const picked = pickLayer(layer, worldSeed, regionKey);
  const alt = layer.alternates[picked.alternate];
  if (alt === undefined) return;
  const bases = layer.ramps.map((name) => 1 + 4 * (rampNumber.get(name) ?? 0));
  const left = alt.x + picked.drift;
  const top = layer.line - (alt.h - 1);
  const from = layer.repeat ? 0 : Math.max(0, left);
  const to = layer.repeat ? SCENE_WIDTH : Math.min(SCENE_WIDTH, left + alt.w);
  for (let ay = 0; ay < alt.h; ay++) {
    const y = top + ay;
    if (y < 0 || y >= height) continue;
    for (let x = from; x < to; x++) {
      const ax = (((x - left) % alt.w) + alt.w) % alt.w;
      const v = alt.pixels[ay * alt.w + ax] ?? 0;
      if (v === 0) continue;
      canvas[y * SCENE_WIDTH + x] = (bases[(v - 1) >> 2] ?? 0) + ((v - 1) & 3);
    }
  }
}

/** Each row of the band takes the row as far above the band's first row as it is below it, each pixel in its own shade of the water's ramp. */
function drawWater(canvas: Uint16Array, route: SceneRouteKit, rampNumber: ReadonlyMap<string, number>): void {
  const water = route.water;
  if (water === null) return;
  const base = 1 + 4 * (rampNumber.get(water.ramp) ?? 0);
  for (let y = water.y0; y <= water.y1; y++) {
    const source = water.y0 - 1 - (y - water.y0);
    for (let x = 0; x < SCENE_WIDTH; x++) {
      const above = canvas[source * SCENE_WIDTH + x] ?? 0;
      if (above !== 0) canvas[y * SCENE_WIDTH + x] = base + ((above - 1) & 3);
    }
  }
}

/** Stands a plant's picture on a place: the lowest drawn row on the ground line, the middle drawn column on the place's column. */
function standFlora(canvas: Uint16Array, height: number, picture: PixelBuffer, slot: SceneSlot, n: number): void {
  let x0 = picture.w;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < picture.h; y++) {
    for (let x = 0; x < picture.w; x++) {
      const v = picture.pixels[y * picture.w + x] ?? 0;
      if (v === 0) continue;
      if (v >= FLORA_SPAN) throw new RangeError(`scene: flora ${n} holds pixel value ${v}`);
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
    if (y < 0 || y >= height) continue;
    for (let px = x0; px <= x1; px++) {
      const v = picture.pixels[py * picture.w + px] ?? 0;
      const x = px + dx;
      if (v !== 0 && x >= 0 && x < SCENE_WIDTH) canvas[y * SCENE_WIDTH + x] = base + v;
    }
  }
}

/**
 * Alternates are picked per layer from a stream of (worldSeed, regionKey, layer name, renderer version); never from
 * gameplay random numbers. A kit that lacks the route asked for gives its first route and the gap `route:<asked>`.
 * The light chooses the colours only: the picture is the same in every light.
 */
export function composeScene(kit: SceneKit, request: SceneRequest): ComposedScene {
  if (!Object.hasOwn(CUT_SIZE, request.stage)) throw new Error(`scene: no stage ${String(request.stage)}`);
  const colours = sceneColours(kit, request.light);
  const gaps: string[] = [];
  let route = kit.routes.find((r) => r.route === request.route);
  if (route === undefined) {
    route = kit.routes[0];
    gaps.push(`route:${request.route}`);
  }
  if (route === undefined) throw new Error(`scene: kit ${kit.biome} has no route`);
  const rampNumber = new Map(kit.ramps.map((ramp, i) => [ramp.name, i]));
  const [cutX, cutY] = route.cuts[request.stage];
  const [w, h] = CUT_SIZE[request.stage];
  const shown = (slot: SceneSlot): boolean => slot.x >= cutX && slot.x < cutX + w && slot.ground >= cutY && slot.ground < cutY + h;
  const places = route.slots.filter(shown);

  const canvas = new Uint16Array(SCENE_WIDTH * kit.height);
  for (const layer of route.layers) {
    // The water lies over everything behind the ground; the plants stand in front of the ground and behind the frame.
    if (layer.name === 'ground') drawWater(canvas, route, rampNumber);
    if (layer.name === 'frame') {
      const stands = places.filter((slot) => slot.kind === 'flora');
      request.flora.slice(0, stands.length).forEach((picture, n) => standFlora(canvas, kit.height, picture, stands[n]!, n));
    }
    drawLayer(canvas, kit.height, layer, rampNumber, request.worldSeed, request.regionKey);
  }

  const pixels = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    const start = (cutY + y) * SCENE_WIDTH + cutX;
    pixels.set(canvas.subarray(start, start + w), y * w);
  }
  return { buffer: { w, h, pixels }, colours, slots: places.map((slot) => ({ ...slot, x: slot.x - cutX, ground: slot.ground - cutY })), gaps };
}
