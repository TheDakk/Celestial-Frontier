/*
 * Which alternate of a layer a world shows, and how far the layer drifts. Each layer has a stream of its own, seeded by
 * the world's seed, the region, the layer's name and the scene renderer's version: never by a gameplay random number.
 * So a kit that gains a layer shows the same alternates of the others, and a world looks the same on every visit.
 */
import { artStream, pick } from '@cf/art-recipe';
import type { SceneLayer } from './types';

/** Part of every scene stream's seed: raising it changes which alternates every world shows. */
export const SCENE_RENDERER_VERSION = 1;

export interface LayerPick {
  /** The index of the alternate shown. */
  readonly alternate: number;
  /** How many pixels right of its written place the alternate is drawn: 0 to the layer's `drift`. */
  readonly drift: number;
}

/** The alternate and the drift of one layer for one world and region. The alternate is the stream's first draw, the drift its second. */
export function pickLayer(layer: SceneLayer, worldSeed: number, regionKey: string): LayerPick {
  const stream = artStream(`scene\u0000${String(worldSeed)}\u0000${regionKey}`, `layer:${layer.name}`, SCENE_RENDERER_VERSION);
  const alternate = pick(stream, layer.alternates.length);
  return { alternate, drift: layer.drift > 0 ? pick(stream, layer.drift + 1) : 0 };
}
