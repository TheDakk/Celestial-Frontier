/* The scenery format's routes against the game's landing routes (the art packages may not import a gameplay package). */
import { describe, expect, it } from 'vitest';
import { SCENE_ROUTES } from '@cf/art-scene';
import { BIOME_PROFILE_KEYS_V1 } from '@cf/domain-biome-profile';
import { landingSceneRoute } from '@cf/domain-landing';

describe('the scenery routes over the game\'s landings', () => {
  it('every landing the game can make has a scenery route, and every scenery route is some landing\'s', () => {
    const reached = new Set<string>();
    for (const planetType of ['terran', 'ocean', 'gas', 'desert', 'ice', 'lava', 'rocky', 'toxic']) {
      for (const region of [...BIOME_PROFILE_KEYS_V1, null]) reached.add(landingSceneRoute(planetType, region));
    }
    expect([...reached].sort()).toEqual([...SCENE_ROUTES].sort());
  });
});
