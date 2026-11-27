/* The scenery format's routes against the game's landing routes (the art packages may not import a gameplay package). */
import { describe, expect, it } from 'vitest';
import { SCENE_ROUTES } from '@cf/art-scene';
import { BIOME_PROFILE_KEYS_V1 } from '@cf/domain-biome-profile';
import { landingSceneRoute } from '@cf/domain-landing';
import { BIOME_SETS } from '@cf/domain-strays';

describe('the scenery routes over the game\'s landings', () => {
  it('every landing the game can make has a scenery route, and every scenery route is some landing\'s', () => {
    const reached = new Set<string>();
    // The game's eight types of world: the types of its biome sets.
    const types = Object.keys(BIOME_SETS);
    expect([...types].sort()).toEqual(['desert', 'gas', 'ice', 'lava', 'ocean', 'rocky', 'terran', 'venus']);
    for (const planetType of types) {
      for (const region of [...BIOME_PROFILE_KEYS_V1, null]) reached.add(landingSceneRoute(planetType, region));
    }
    expect([...reached].sort()).toEqual([...SCENE_ROUTES].sort());
  });
});
