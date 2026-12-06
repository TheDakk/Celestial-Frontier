/* The rules a world plays by: a new world type's, where the game's switches turn that type on and the world is in
   its slice; else none, and the world plays by the legacy rules, untouched. One answer for the descent, the
   weather, the snapshot, the roster and the card. */
import { isCanonicalEarthWorldAddress, projectWorldOpportunity } from '@cf/domain-opportunity';
import { climateBandOf } from '@cf/domain-surveyphrases';
import { systemFor } from '@cf/domain-worldgen';
import { WORLD_TYPES, playRulesFor, type PlanetNumbers, type PlayRules, type WorldTypeDefinition } from '@cf/domain-worldkinds';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import { WORLD_SWITCHES } from './switches';

/** `types` are the world types asked; the game's own unless a test brings its own. The switches are always the game's. */
export function worldRulesAt(address: CanonicalCF1WorldAddress, types: readonly WorldTypeDefinition[] = WORLD_TYPES): PlayRules | null {
  const system = systemFor(address.star.seed);
  const planet = system.planets[address.planet.ordinal];
  if (planet === undefined || planet.P.seed !== address.planet.seed) throw new Error('canonical world address no longer matches its source system');
  return playRulesFor({ P: planet.P as PlanetNumbers, band: climateBandOf(planet.P, system, planet.orb, isCanonicalEarthWorldAddress(address)), sol: system.sol === true }, WORLD_SWITCHES, types);
}

/** A world's deposit list, by the rules the world plays by: what a Prospect mission brings from. */
export const worldDepositsAt = (address: CanonicalCF1WorldAddress): readonly string[] => projectWorldOpportunity(address, worldRulesAt(address)).deposits;
