/*
 * What a world shows of a kit: which alternate of each layer, how far the layer drifts, and in what order the places
 * of a kind are taken. Each has a stream of its own, seeded by the world's seed, the region, a name and the scene
 * renderer's version: never by a gameplay random number. So a kit that gains a layer shows the same alternates of the
 * others, and a world looks the same on every visit.
 */
import { artStream, pick } from '@cf/art-recipe';
import type { SceneLayer, SceneSlot, SlotKind } from './types';

/** Part of every scene stream's seed: raising it changes what every world shows. */
export const SCENE_RENDERER_VERSION = 1;

export interface LayerPick {
  /** The index of the alternate shown. */
  readonly alternate: number;
  /** How many pixels right of its written place the alternate is drawn: 0 to the layer's `drift`. */
  readonly drift: number;
}

/** The stream of one name for one world and region: its draws are for `pick` only. */
export const sceneStream = (worldSeed: number, regionKey: string, name: string): (() => number) =>
  artStream(`scene\u0000${String(worldSeed)}\u0000${regionKey}`, name, SCENE_RENDERER_VERSION);

/** The alternate and the drift of one layer for one world and region. The alternate is the stream's first draw, the drift its second. */
export function pickLayer(layer: SceneLayer, worldSeed: number, regionKey: string): LayerPick {
  const draws = sceneStream(worldSeed, regionKey, `layer:${layer.name}`);
  const alternate = pick(draws, layer.alternates.length);
  return { alternate, drift: layer.drift > 0 ? pick(draws, layer.drift + 1) : 0 };
}

/**
 * The places of one kind in the order this world takes them: the first thing stands on the first, the second on the
 * second. A shuffle of the places given (each kind has its own stream), so the same plant does not stand on the same
 * place on every world of a biome.
 */
export function orderPlaces(places: readonly SceneSlot[], kind: SlotKind, worldSeed: number, regionKey: string): SceneSlot[] {
  const out = places.filter((slot) => slot.kind === kind);
  const draws = sceneStream(worldSeed, regionKey, `places:${kind}`);
  for (let i = out.length - 1; i > 0; i--) {
    const j = pick(draws, i + 1);
    const held = out[i]!;
    out[i] = out[j]!;
    out[j] = held;
  }
  return out;
}
