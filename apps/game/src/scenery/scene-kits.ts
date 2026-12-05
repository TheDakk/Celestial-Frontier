/* The scenery kits the game has loaded, and the kit a landing in a region is shown with.

   A kit draws one biome. A region with no kit of its own is shown with a stand-in, counted as the gap
   `kit:<region>`: the first loaded kit drawn for the route asked, else the first loaded kit at all (the composer then
   shows that kit's own route and counts `route:<asked>`). With no kit loaded there is no scene to compose. */
import { parseSceneKit, type SceneKit, type SceneRoute } from '@cf/art-scene';

export interface SceneKits {
  /** How many kits were read. */
  readonly count: number;
  /** One line for each text that is not a kit: `kit <n> of <count>: <the parser's first words>`. */
  readonly problems: readonly string[];
  /** The kit for a landing in this region by this route, and the gap when it is a stand-in; null with no kit loaded. */
  kitFor(regionKey: string, route: SceneRoute): { readonly kit: SceneKit; readonly gap: string | null } | null;
}

/** The kits of these texts (each a scenery kit file). A text that does not parse is left out and reported; of two
 *  kits for one biome the first is kept. Never throws. */
export function readSceneKits(texts: readonly string[]): SceneKits {
  const kits: SceneKit[] = [];
  const problems: string[] = [];
  texts.forEach((text, i) => {
    try {
      const kit = parseSceneKit(text);
      if (kits.some((held) => held.biome === kit.biome)) problems.push(`kit ${i + 1} of ${texts.length}: a second kit for ${kit.biome}`);
      else kits.push(kit);
    } catch (error) {
      problems.push(`kit ${i + 1} of ${texts.length}: ${(error instanceof Error ? error.message : String(error)).split('\n', 1)[0]!}`);
    }
  });
  return {
    count: kits.length,
    problems,
    kitFor(regionKey, route) {
      const own = kits.find((kit) => kit.biome === regionKey);
      if (own !== undefined) return { kit: own, gap: null };
      const standIn = kits.find((kit) => kit.routes.some((one) => one.route === route)) ?? kits[0];
      return standIn === undefined ? null : { kit: standIn, gap: `kit:${regionKey}` };
    },
  };
}
