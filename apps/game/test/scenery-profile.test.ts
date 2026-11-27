import { describe, expect, it } from 'vitest';
import { BIOME_PROFILES_V1, BIOME_PROFILE_KEYS_V1 } from '@cf/domain-biome-profile';
import { earthLandingComposition, landingSceneRoute } from '@cf/domain-landing';
import { BIOME_SETS } from '@cf/domain-strays';
import {
  TINT_LIMITS, regionAtmosphere, regionFloraFamilies, regionHasFauna, regionHazard, regionTintClass, regionWeatherWord, sceneTint, vistaTintPercent,
} from '../src/scenery';

/** Every region, with the type of world whose biome set holds it. */
const REGIONS = Object.entries(BIOME_SETS).flatMap(([type, set]) => set.map((row) => ({ key: String(row.k), type })));
/** The regions that show an effect, each on the route the game lands it on. */
const of = (effect: string): string[] => BIOME_PROFILE_KEYS_V1.filter((key) => regionAtmosphere(key, landingSceneRoute(REGIONS.find((r) => r.key === key)!.type, key)).includes(effect as never));

describe('the signature colour', () => {
  it('all 43 profile keys give a tint inside their class\'s limits', () => {
    expect(REGIONS).toHaveLength(43);
    // The limits of the art direction, in parts of 100.
    expect(TINT_LIMITS).toEqual({ earthlike: [5, 12], unusual: [10, 20], extreme: [15, 30] });
    for (const { key } of REGIONS) {
      const tint = sceneTint(key)!;
      const [low, high] = TINT_LIMITS[regionTintClass(key)!];
      expect(Number.isInteger(tint.percent), key).toBe(true);
      expect(tint.percent >= low && tint.percent <= high, `${key}: ${tint.percent} is outside ${low} to ${high}`).toBe(true);
    }
  });

  it('the colour is the profile\'s own, as a number', () => {
    expect(sceneTint('temperate')).toEqual({ colour: 0x6f9a52, percent: 8 });
    expect(sceneTint('magmasea')).toEqual({ colour: 0xe06020, percent: 23 });
    expect(sceneTint('glacier')).toEqual({ colour: 0xcfe0ea, percent: 15 });
    for (const key of BIOME_PROFILE_KEYS_V1) expect(sceneTint(key)!.colour, key).toBe(parseInt(BIOME_PROFILES_V1[key].sig.slice(1), 16));
  });

  it('a region\'s class is its world type\'s: Earth-like on terran and ocean worlds, extreme on venus and lava worlds, unusual on the rest', () => {
    const classOfType: Record<string, string> = { terran: 'earthlike', ocean: 'earthlike', ice: 'unusual', desert: 'unusual', rocky: 'unusual', gas: 'unusual', venus: 'extreme', lava: 'extreme' };
    expect(Object.keys(BIOME_SETS).sort()).toEqual(Object.keys(classOfType).sort());
    for (const { key, type } of REGIONS) expect(regionTintClass(key), key).toBe(classOfType[type]);
    expect(new Set(REGIONS.map(({ key }) => regionTintClass(key)))).toEqual(new Set(['earthlike', 'unusual', 'extreme']));
  });

  it('the strength follows the legacy game\'s rule: 5 parts in 100 for the plainest world, 30 more for the strangest', () => {
    // LEGACY resolveVistaTint(level) = round((0.05 + 0.30 x level) x 100) / 100, level 0 to 1; here the level is in hundredths.
    expect([0, 10, 33, 50, 60, 100].map(vistaTintPercent)).toEqual([5, 8, 15, 20, 23, 35]);
    expect(vistaTintPercent(-20)).toBe(5);
    expect(vistaTintPercent(250)).toBe(35);
  });

  it('a key that is no region has no tint', () => {
    expect(sceneTint('meadow')).toBeNull();
    expect(sceneTint('constructor')).toBeNull();
    expect(regionTintClass('toString')).toBeNull();
  });
});

describe('the fauna, the flora, the hazard and the weather word', () => {
  it('every key of Earth\'s 14 regions has a profile', () => {
    const keys = earthLandingComposition().map((share) => share.biome.k);
    expect(keys).toHaveLength(14);
    for (const key of keys) {
      expect(sceneTint(key), key).not.toBeNull();
      expect(regionWeatherWord(key), key).not.toBeNull();
      expect(BIOME_PROFILE_KEYS_V1 as readonly string[]).toContain(key);
    }
    // Every one of Earth's regions has animals and plants of its own.
    for (const key of keys) expect(regionHasFauna(key), key).toBe(true);
    expect(keys.filter((key) => regionFloraFamilies(key).length === 0)).toEqual([]);
  });

  it('for every profile with an empty fauna list: regionHasFauna is false', () => {
    const empty = BIOME_PROFILE_KEYS_V1.filter((key) => BIOME_PROFILES_V1[key].fauna.length === 0);
    expect(empty).toEqual(['acidhaze', 'abyssgreen', 'magmasea', 'hotglow']);
    for (const key of BIOME_PROFILE_KEYS_V1) expect(regionHasFauna(key), key).toBe(!empty.includes(key));
  });

  it('each reader gives the profile\'s own field', () => {
    for (const key of BIOME_PROFILE_KEYS_V1) {
      const profile = BIOME_PROFILES_V1[key];
      expect(regionFloraFamilies(key), key).toEqual(profile.flora);
      expect(regionHazard(key), key).toBe(profile.hazard);
      expect(regionWeatherWord(key), key).toBe(profile.weather);
    }
    expect(regionFloraFamilies('temperate')).toEqual(['tree', 'shrub', 'flower', 'grass', 'fern']);
    expect(regionFloraFamilies('abyssal')).toEqual([]);
    expect(regionHazard('temperate')).toBeNull();
    expect(regionHazard('stormsea')).toBe('storm');
    expect(regionWeatherWord('opensea')).toBe('swell');
  });

  it('a key that is no region: nothing is known of it, so nothing is said of it', () => {
    for (const key of ['meadow', 'constructor', '__proto__', '']) {
      expect(regionHasFauna(key), key).toBe(true);
      expect(regionFloraFamilies(key)).toEqual([]);
      expect(regionHazard(key)).toBeNull();
      expect(regionWeatherWord(key)).toBeNull();
      expect(regionAtmosphere(key, 'land')).toEqual([]);
    }
  });
});

describe('the air of a region (the legacy game\'s reading of its weather word and hazard)', () => {
  it('each effect is in the regions the legacy game shows it in, with its two slips repaired', () => {
    expect(of('mist')).toEqual(['jungle', 'marsh', 'swamp', 'mangrove', 'volcisle']);
    // Improvement over LEGACY 11716: it finds the letters "ash" inside the hazard "flash-flood" and gives a canyon drifting ash.
    expect(of('ash')).toEqual(['volcisle', 'ashwaste']);
    expect(regionAtmosphere('canyon', 'land')).toEqual([]);
    expect(of('embers')).toEqual(['emberfield']);
    expect(of('steam')).toEqual(['cryogeyser']);
    expect(of('acid-halo')).toEqual(['sulfurdeck', 'acidhaze']);
    // Improvement over LEGACY 11731: it looks for the hazard "salt-glare" in the weather word, so the salt flat never shimmers.
    expect(of('shimmer')).toEqual(['saltflat', 'saltpan']);
    expect(regionAtmosphere('saltflat', 'land')).toEqual(['shimmer']);
  });

  it('a region shows its effects in the legacy game\'s order, embers in place of ash, and most regions show none', () => {
    expect(regionAtmosphere('volcisle', 'island')).toEqual(['mist', 'ash']);
    expect(regionAtmosphere('emberfield', 'land')).toEqual(['embers']);
    expect(regionAtmosphere('temperate', 'land')).toEqual([]);
    expect(REGIONS.filter(({ key, type }) => regionAtmosphere(key, landingSceneRoute(type, key)).length > 0)).toHaveLength(12);
  });

  it('only the land and the shore have this air: the legacy game never draws it on a cloud deck, in the deep or on the reef', () => {
    // hotglow is a gas world's region: its weather word is "ember-cloud", and the legacy deck draws no embers (12987, 12952).
    expect(regionAtmosphere('hotglow', 'deck')).toEqual([]);
    expect(regionAtmosphere('hotglow', 'land')).toEqual(['embers']);
    // The deep's light shafts are the abyss scene's own (11402), not this rule's.
    expect(regionAtmosphere('abyssal', 'abyss')).toEqual([]);
    expect(regionAtmosphere('coral', 'reef')).toEqual([]);
    for (const key of BIOME_PROFILE_KEYS_V1) {
      for (const route of ['deck', 'abyss', 'reef'] as const) expect(regionAtmosphere(key, route), `${key} ${route}`).toEqual([]);
      expect(regionAtmosphere(key, 'island'), key).toEqual(regionAtmosphere(key, 'land'));
    }
    // Every effect is shown by some region on the route the game lands it on.
    const shown = new Set(REGIONS.flatMap(({ key, type }) => regionAtmosphere(key, landingSceneRoute(type, key))));
    expect([...shown].sort()).toEqual(['acid-halo', 'ash', 'embers', 'mist', 'shimmer', 'steam']);
  });
});
