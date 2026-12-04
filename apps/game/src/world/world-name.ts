/* A world as the game describes it, from its address alone: the one source of a world's name. The survey card's
   title, the Star Atlas's row, the landing's journal and a mission's lines all read `title` of this: the explorer's
   own name for the world where there is one, else the name its system gives it. */
import { describePickWithState, type Descriptor } from '@cf/domain-descriptors';
import { systemFor } from '@cf/domain-worldgen';
import type { CanonicalCF1WorldAddress } from '@cf/scene';

/** The world's descriptor; null when the address no longer matches its system. `names` are the explorer's own names. */
export function worldDescriptorAt(address: CanonicalCF1WorldAddress, names: ReadonlyArray<readonly [string, string]>, epoch: number): Descriptor | null {
  const system = systemFor(address.star.seed);
  const planet = system.planets[address.planet.ordinal];
  if (planet === undefined || planet.P.seed !== address.planet.seed) return null;
  return describePickWithState({ kind: 'planet', data: { P: planet.P, sys: system, pl: { name: planet.name, orb: planet.orb } } },
    { gal: address.galaxy, star: address.star }, (key) => names.find(([name]) => name === key)?.[1], epoch);
}
