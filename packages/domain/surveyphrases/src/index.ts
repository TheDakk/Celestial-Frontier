/* @cf/domain-surveyphrases — MODULE 7 of 14 (typed facade over the auto-lift). */
import { streamTwin } from '@cf/domain-rand';
import { climateBand } from './surveyphrases.verbatim.js';

export * from './surveyphrases.verbatim.js';

/** The climate band of a world, with Earth told apart by the caller, from the world's whole address. The lifted
    `climateBand` calls any planet whose seed is 133 temperate (LEGACY 4140), and a generated world can be given
    that number: so every world but Earth is put to it under its seed's stream twin, and gets the band of its
    own orbit and star. */
export function climateBandOf(P: Record<string, unknown>, sys: Record<string, unknown>, orb: number, earth: boolean): string {
  return climateBand(earth ? P : { ...P, seed: streamTwin(P.seed as number) }, sys, orb);
}
