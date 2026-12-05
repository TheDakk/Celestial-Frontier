/* THE SEAM for how a picture stood in a scene (a plant, an animal) takes the scene's light.

   The rule is the scene composer's (`@cf/art-scene`, `light.ts`): given the kit, the light and the route the scene
   was composed with, a stood picture's own day colours and whether it is a plant or an animal, it gives the colours
   to show. Every stood picture of a landing passes through this one function, and nothing else colours one. A scene
   with no kit (a stand-in) has no light to give: the picture keeps its own colours. */
import { stoodColours as lit, type SceneKit, type SceneLight, type SceneRoute } from '@cf/art-scene';

export type StoodKind = 'plant' | 'animal';

/** The colours a stood picture is shown in under this light of this kit: `table` is the colour (0xRRGGBB) of each
 *  pixel value of the picture by day; the answer is a table of the same places. */
export function stoodColours(kit: SceneKit | null, light: SceneLight, route: SceneRoute, table: readonly number[], kind: StoodKind): readonly number[] {
  return kit === null ? table : lit(kit, light, table, kind, route);
}
