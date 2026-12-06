/* @cf/domain-strays — domain-pure functions from main.js app sections (see
   tools/lift-strays.mjs for the roster and why they live here). */
import { streamTwin } from '@cf/domain-rand';
import { biomeFor } from './strays.verbatim.js';

export { cleanName } from '@cf/domain-naming';
export { STAT_KEYS } from '@cf/domain-speciestraits';
export * from './strays.verbatim.js';

/** The anchor biome of a world, with Earth told apart by the caller, from the world's whole address. The lifted
    `biomeFor` gives no biome to any planet whose seed is 133 (LEGACY 13283: "Earth is Earth"), and a generated
    world can be given that number: so every world but Earth is put to it under its seed's stream twin, which
    rolls the same biome the number would. */
export function biomeOf(P: { seed: number; type?: string }, band: string, earth: boolean): Record<string, unknown> | null {
  return biomeFor(earth ? P : { ...P, seed: streamTwin(P.seed) }, band);
}
