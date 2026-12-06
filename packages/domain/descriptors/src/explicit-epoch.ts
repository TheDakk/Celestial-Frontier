/* Hand-owned explicit-epoch boundary for the planet survey card.

   The verbatim planetDescriptor reads the ecology epoch as the free global
   COSMIC_EPOCH twice: itself, for Earth's epoch vagrants
   (descriptors.verbatim.js:92), and through ecology's verbatim planetSpecies,
   for every world's roster. This wrapper takes the epoch as an argument, sets
   the global only for the duration of the verbatim call, and then puts back
   exactly what was there before, even when the call throws. The verbatim body
   is unchanged and stays the parity oracle.

   The verbatim body also takes any planet whose seed is 133 for Earth, and its moons for Sol's by the planet's
   seed (131 to 138). A generated world can be given any of those numbers. So the caller says whether the world
   is Earth, or in Sol, from its whole place, and every other world is put to the verbatim body under its seed's
   stream twin: the same rolls, and no number it would know. The card's own two copies of the seed are then put
   back. */
import { checkedEcologyEpoch } from '@cf/domain-ecology';
import { streamTwin } from '@cf/domain-rand';
import { planetThumb } from './apphooks.js';
import { moonDescriptor, planetDescriptor, type Descriptor } from './descriptors.verbatim.js';

type Raw = Record<string, unknown>;

const EPOCH_GLOBAL = 'COSMIC_EPOCH';

/** planetDescriptor at an explicit ecology epoch (an integer from 0 through 10000). `earth` is whether the world
    is Earth by its whole place. */
export function planetDescriptorAtEcologyEpoch(
  planet: Raw,
  system: Raw | null | undefined,
  placement: Raw | null | undefined,
  ecologyEpoch: number,
  earth: boolean,
): Descriptor {
  const epoch = checkedEcologyEpoch(ecologyEpoch);
  const previous = Reflect.getOwnPropertyDescriptor(globalThis, EPOCH_GLOBAL);
  if (!Reflect.defineProperty(globalThis, EPOCH_GLOBAL, {
    configurable: true, enumerable: false, writable: true, value: epoch,
  })) throw new Error('could not set the ecology epoch for the verbatim planetDescriptor');
  try {
    if (earth) return planetDescriptor(planet, system, placement);
    const seed = planet.seed as number;
    // The verbatim card keeps a gas world's palette on the planet it is handed (its one write to it, through
    // planetThumb): made here first, on the planet itself, so the copy below carries it and the planet keeps it.
    planetThumb(planet);
    const card = planetDescriptor({ ...planet, seed: streamTwin(seed) }, system, placement) as Descriptor & Raw;
    card.planetSeed = seed;
    card.logId = `p${seed}`;
    return card;
  } finally {
    if (previous) Reflect.defineProperty(globalThis, EPOCH_GLOBAL, previous);
    else Reflect.deleteProperty(globalThis, EPOCH_GLOBAL);
  }
}

/** moonDescriptor, with Sol's moons kept for Sol: `sol` is whether the moon's planet is in Sol by its whole place. */
export function moonDescriptorOf(placement: Raw, moon: Raw, sol: boolean): Descriptor {
  if (sol) return moonDescriptor(placement, moon);
  const planet = placement.P as Raw;
  return moonDescriptor({ ...placement, P: { ...planet, seed: streamTwin(planet.seed as number) } }, moon);
}
