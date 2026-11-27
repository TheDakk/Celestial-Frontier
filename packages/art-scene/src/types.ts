/*
 * A scenery kit: the layered drawing of one biome, for each scene route a landing there can show.
 *
 * A kit is drawn once on a canvas SCENE_WIDTH wide with a tall sky. A scene is cut from it, never scaled: the wide
 * stage is 480 x 270 and the tall stage 292 x 400, each from the box the route declares.
 */

/** The scenes a landing can show (the game's landing routes; a cross test holds the two lists together). */
export const SCENE_ROUTES = ['land', 'island', 'reef', 'abyss', 'deck'] as const;
export type SceneRoute = (typeof SCENE_ROUTES)[number];
/** The layers every route has, in draw order, back to front. */
export const SCENE_LAYERS = ['sky', 'far', 'middle', 'near', 'ground', 'frame'] as const;
/** The layers a route may have besides: bands of mist, shafts of light, and the weather. They are drawn moving, by the screen. */
export const ATMOSPHERE_LAYERS = ['mist', 'shafts', 'weather'] as const;
export type SceneLayerName = (typeof SCENE_LAYERS)[number] | (typeof ATMOSPHERE_LAYERS)[number];
/** The lights a kit is coloured for. */
export const SCENE_LIGHTS = ['day', 'dusk', 'night', 'storm'] as const;
export type SceneLight = (typeof SCENE_LIGHTS)[number];
export const SCENE_STAGES = ['wide', 'tall'] as const;
export type SceneStage = (typeof SCENE_STAGES)[number];

export const SCENE_WIDTH = 640;
/** The canvas is at least as tall as the tall cut. */
export const SCENE_MIN_HEIGHT = 400;
export const SCENE_MAX_HEIGHT = 1024;
/** The size of each stage's cut, width then height. */
export const CUT_SIZE: Readonly<Record<SceneStage, readonly [number, number]>> = { wide: [480, 270], tall: [292, 400] };
/** A scene layer has at least this many alternates; an atmosphere layer at least one. */
export const MIN_ALTERNATES = 3;
/** A layer draws in at most this many ramps: pixel values 1-4 are its first, 5-8 its second, up to 25-28. */
export const MAX_LAYER_RAMPS = 7;

/** A ramp: four colours (0xRRGGBB), dark to light, for each light. */
export interface SceneRamp { readonly name: string; readonly lights: Readonly<Record<SceneLight, readonly [number, number, number, number]>> }
/**
 * One drawing of a layer. Pixels are row-major, 0 transparent, 1-28 the layer's ramps in fours. Its last row lands on
 * the layer's line. On a layer that repeats it is tiled across the canvas from column `x`; otherwise its left edge is at `x`.
 */
export interface SceneAlternate { readonly w: number; readonly h: number; readonly x: number; readonly pixels: Uint8Array }
/**
 * `line`: the canvas row the last row of an alternate lands on. `drift`: the world's seed moves the alternate right by
 * 0 to `drift` pixels, so a landmark stands elsewhere on another world.
 */
export interface SceneLayer {
  readonly name: SceneLayerName;
  readonly line: number;
  readonly repeat: boolean;
  readonly drift: number;
  readonly ramps: readonly string[];
  readonly alternates: readonly SceneAlternate[];
}
/** A place something stands: its column and the canvas row its feet rest on. Flora places take the world's own plants; resident places are the screen's. */
export interface SceneSlot { readonly name: string; readonly kind: 'flora' | 'resident'; readonly x: number; readonly ground: number }
/** Rows `y0` to `y1` of the canvas show what is above row `y0`, upside down, in the four shades of `ramp`. */
export interface SceneWater { readonly y0: number; readonly y1: number; readonly ramp: string }
export interface SceneRouteKit {
  readonly route: SceneRoute;
  /** The top left corner of each stage's cut. */
  readonly cuts: Readonly<Record<SceneStage, readonly [number, number]>>;
  readonly water: SceneWater | null;
  readonly slots: readonly SceneSlot[];
  /** The six scene layers, in draw order. */
  readonly layers: readonly SceneLayer[];
  /** The atmosphere layers the route has, in ATMOSPHERE_LAYERS order. */
  readonly atmosphere: readonly SceneLayer[];
}
export interface SceneKit {
  /** The biome the kit draws. */
  readonly biome: string;
  /** The canvas height; its width is SCENE_WIDTH. */
  readonly height: number;
  /** Every ramp of the kit, in the order written: a ramp's place here is its number in a composed scene. */
  readonly ramps: readonly SceneRamp[];
  /** One or more routes; the first is shown when a route asked for is not here. */
  readonly routes: readonly SceneRouteKit[];
}
