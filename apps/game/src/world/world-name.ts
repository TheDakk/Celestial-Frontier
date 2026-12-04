/* How the game names a place. The map's card of a galaxy, a star or a world (and so the caption of the map's
   keyboard ring, the Land press, the journal and a place charted from its card), the Star Atlas entry planetfall
   makes, and a mission's lines all read `title` of what `describePlace` gives: the explorer's own name for the place
   where there is one, else the name the game gives it. Two things do not pass through it: the lettering the map
   draws under a body, which is the game's own name for it as in the legacy game (celestial-frontier.html 6208,
   7792); and a Star Atlas row or a journal row, which keep the title as text from the day they were written. */
import { describePickWithState, type Descriptor } from '@cf/domain-descriptors';
import { systemFor } from '@cf/domain-worldgen';
import type { CanonicalCF1WorldAddress } from '@cf/scene';

type Pick = Parameters<typeof describePickWithState>[0];
type Where = Parameters<typeof describePickWithState>[1];

/** A place as the game describes it, under the explorer's own name for it where there is one. */
export function describePlace(pick: Pick, where: Where, names: ReadonlyArray<readonly [string, string]>, epoch: number): Descriptor | null {
  return describePickWithState(pick, where, (key) => names.find(([name]) => name === key)?.[1], epoch);
}

/** A world described from its address alone, as the map describes it from its body; null when the address no longer
    matches its system. */
export function worldDescriptorAt(address: CanonicalCF1WorldAddress, names: ReadonlyArray<readonly [string, string]>, epoch: number): Descriptor | null {
  const system = systemFor(address.star.seed);
  const planet = system.planets[address.planet.ordinal];
  if (planet === undefined || planet.P.seed !== address.planet.seed) return null;
  return describePlace({ kind: 'planet', data: { P: planet.P, sys: system, pl: { name: planet.name, orb: planet.orb } } }, { gal: address.galaxy, star: address.star }, names, epoch);
}
