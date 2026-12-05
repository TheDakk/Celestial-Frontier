/* THE SEAM for how a picture stood in a scene (a plant, an animal) takes the scene's light.

   Today a stood picture is shown in its own colours in every light. The rule that darkens and tints it for dusk,
   night and storm lives with the composer's colour code; when it lands, this one function calls it and nothing else
   of the landing scene changes. Every stood picture of a landing passes through here, and nothing else colours one. */
import type { SceneKit, SceneLight } from '@cf/art-scene';

export type StoodKind = 'plant' | 'animal';

/** The colours a stood picture is shown in under this light of this kit: `table` is the picture's own colours
 *  (0xRRGGBB, index 0 see-through); the answer has a colour for each place of it. */
export function stoodColours(_kit: SceneKit | null, _light: SceneLight, table: readonly number[], _kind: StoodKind): readonly number[] {
  return table;
}
