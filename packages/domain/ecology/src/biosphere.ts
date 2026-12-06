/* The life of a world, with Earth told apart by the caller and not by a number.

   The lifted biosphere gives Earth's answer to any planet whose seed is 133, and a fixed answer to any planet
   outside Sol whose seed is 134 (LEGACY 4945-4947). A generated world can be given either number. So the caller
   says whether the world is Earth, from its whole address, and the lifted body is asked about every other world
   under the seed's stream twin: the same rolls, and no number it would know. The lifted body is unchanged. */
import { streamTwin } from '@cf/domain-rand';
import { biosphere } from './ecology.verbatim.js';
import type { Biosphere } from './ecology.verbatim.js';

export function biosphereOf(
  P: { seed: number; type?: string },
  sys: { sol?: boolean } | null | undefined,
  band: string,
  r: () => number,
  earth: boolean,
): Biosphere {
  return biosphere(earth ? P : { ...P, seed: streamTwin(P.seed) }, sys, band, r);
}
