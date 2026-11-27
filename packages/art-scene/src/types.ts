/*
 * A scenery kit: the layered drawing of one biome, for each scene route a landing there can show.
 *
 * A kit is drawn once on a canvas SCENE_WIDTH wide with a tall sky. A scene is cut from it, never scaled: the wide
 * stage is 480 x 270 and the tall stage 292 x 400, each from the box the route declares.
 *
 * A kit draws the place. What the world's own card decides is either a state the kit draws for (growth where the world
 * has plant life, snow where snow lies, ice or a dry bed where its water is frozen or gone) or is drawn by the game over
 * the kit's planes at a named point (the sky's bodies, a titan, a weather event, a settlement, creatures, plants).
 */

/** The scenes a landing can show (the game's landing routes; a cross test holds the two lists together). */
export const SCENE_ROUTES = ['land', 'island', 'reef', 'abyss', 'deck'] as const;
export type SceneRoute = (typeof SCENE_ROUTES)[number];
/** The layers every route has, in draw order, back to front. Each is drawn bare: no plant, no snow. */
export const SCENE_LAYERS = ['sky', 'far', 'middle', 'near', 'ground', 'frame'] as const;
export type BaseLayerName = (typeof SCENE_LAYERS)[number];
/** The layers that carry growth and snow: every base layer but the sky. */
export const COVERED_LAYERS = ['far', 'middle', 'near', 'ground', 'frame'] as const;
/** `<layer>-growth`: the plants of that layer, drawn over it on a world with plant life. */
export const GROWTH_LAYERS = COVERED_LAYERS.map((name) => `${name}-growth` as const);
/** `<layer>-snow`: the snow lying on that layer, drawn over it and its growth when snow lies. */
export const SNOW_LAYERS = COVERED_LAYERS.map((name) => `${name}-snow` as const);
/** Drawn in place of the water band's reflection: `ice` on a world whose water is frozen, `dry` on one that has none. */
export const WATER_STATE_LAYERS = ['ice', 'dry'] as const;
/**
 * The air: bands of mist, shafts of light, drifting ash or embers, rising steam, an acid halo, a shimmer band, and
 * the weather. They move, so the screen draws them, at the `air` and `weather` points of a scene.
 */
export const ATMOSPHERE_LAYERS = ['mist', 'shafts', 'drift', 'steam', 'halo', 'shimmer', 'weather'] as const;
export type SceneLayerName = BaseLayerName | (typeof GROWTH_LAYERS)[number] | (typeof SNOW_LAYERS)[number]
  | (typeof WATER_STATE_LAYERS)[number] | (typeof ATMOSPHERE_LAYERS)[number];
/** The lights a kit is coloured for. */
export const SCENE_LIGHTS = ['day', 'dusk', 'night', 'storm'] as const;
export type SceneLight = (typeof SCENE_LIGHTS)[number];
export const SCENE_STAGES = ['wide', 'tall'] as const;
export type SceneStage = (typeof SCENE_STAGES)[number];
/**
 * What stands at a place: one of the world's plants (`flora`), a creature on the ground (`ground`), a swimmer
 * (`water`), a flyer (`air`), a distant herd animal (`herd`), a settlement of the world's era (`settlement`), a titan
 * on the horizon (`titan`).
 */
export const SLOT_KINDS = ['flora', 'ground', 'water', 'air', 'herd', 'settlement', 'titan'] as const;
export type SlotKind = (typeof SLOT_KINDS)[number];
/** The layer a thing of each kind stands on: it must be drawn there in every alternate. A swimmer and a flyer stand on none. */
export const STANDS_ON: Readonly<Record<SlotKind, BaseLayerName | null>> = {
  flora: 'ground', ground: 'ground', water: null, air: null, herd: 'middle', settlement: 'middle', titan: 'far',
};

export const SCENE_WIDTH = 640;
/** The canvas is at least as tall as the tall cut. */
export const SCENE_MIN_HEIGHT = 400;
export const SCENE_MAX_HEIGHT = 1024;
/** The size of each stage's cut, width then height. */
export const CUT_SIZE: Readonly<Record<SceneStage, readonly [number, number]>> = { wide: [480, 270], tall: [292, 400] };
/** A base layer has at least this many alternates. */
export const MIN_ALTERNATES = 3;
/** A layer draws in at most this many ramps: pixel values 1-4 are its first, 5-8 its second, up to 25-28. */
export const MAX_LAYER_RAMPS = 7;
/** A composed scene's kit values end below the first plant's (0x8000): 1 + 4 x ramp + shade, so at most this many ramps. */
export const MAX_SCENE_RAMPS = 8191;

/** A ramp: four colours (0xRRGGBB), dark to light, for each light. */
export interface SceneRamp { readonly name: string; readonly lights: Readonly<Record<SceneLight, readonly [number, number, number, number]>> }
/** What a plant or a creature standing in the scene is mixed with under a light: a colour and how much of it, in parts of 100. */
export interface SceneAmbient { readonly colour: number; readonly percent: number }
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
/** A place something stands: its column and the canvas row its feet rest on (for a swimmer or a flyer, its lowest row). */
export interface SceneSlot { readonly name: string; readonly kind: SlotKind; readonly x: number; readonly ground: number }
/** Rows `y0` to `y1` of the canvas show what is above row `y0`, upside down, in the four shades of `ramp`. */
export interface SceneWater { readonly y0: number; readonly y1: number; readonly ramp: string }
export interface SceneRouteKit {
  readonly route: SceneRoute;
  /** The top left corner of each stage's cut. */
  readonly cuts: Readonly<Record<SceneStage, readonly [number, number]>>;
  /** The canvas row where the sky meets the land or the sea: the sky's bodies are placed above it. Null when the route has none. */
  readonly horizon: number | null;
  readonly water: SceneWater | null;
  readonly slots: readonly SceneSlot[];
  /** The six base layers, in draw order. */
  readonly layers: readonly SceneLayer[];
  /** The growth and snow layers the route has. Alternate i of one goes with alternate i of its base layer, and drifts with it. */
  readonly covers: readonly SceneLayer[];
  /** `ice` and `dry`, where the route has them. */
  readonly waterStates: readonly SceneLayer[];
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
  /** What a thing standing in the scene is mixed with, for each light. */
  readonly ambient: Readonly<Record<SceneLight, SceneAmbient>>;
  /** One or more routes; the first is shown when a route asked for is not here. */
  readonly routes: readonly SceneRouteKit[];
}
