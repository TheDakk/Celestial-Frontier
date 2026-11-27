/*
 * Readers of a region's biome profile (the legacy game's BIOME_PROFILES, held by @cf/domain-biome-profile): its
 * signature colour as a tint, whether animals live there, its flora families, its hazard and its weather word, and
 * the air the legacy game draws from the last two. Pure lookups; a key that is no region says nothing.
 *
 * `regionHasFauna` says what the profile lists and decides nothing: in the legacy game the animals met and tamed are the
 * world's roster's in every region. Whether a region with no fauna family shows none waits for the fauna filter's design.
 */
import { BIOME_PROFILES_V1 } from '@cf/domain-biome-profile';
import type { BiomeProfileFloraFamilyV1, BiomeProfileHazardV1, BiomeProfileV1, BiomeProfileWeatherV1 } from '@cf/domain-biome-profile';
import type { SceneRoute } from '@cf/domain-landing';
import { BIOME_SETS } from '@cf/domain-strays';

const profileOf = (regionKey: string): BiomeProfileV1 | undefined =>
  (Object.hasOwn(BIOME_PROFILES_V1, regionKey) ? BIOME_PROFILES_V1[regionKey as keyof typeof BIOME_PROFILES_V1] : undefined);

/** How strange a region's light is: the three classes the art direction limits a tint by. */
export type TintClass = 'earthlike' | 'unusual' | 'extreme';
/** The least and the most a region of each class may be tinted, in parts of 100 (the art direction's vista rule). */
export const TINT_LIMITS: Readonly<Record<TintClass, readonly [number, number]>> = Object.freeze({ earthlike: [5, 12], unusual: [10, 20], extreme: [15, 30] });
/** The class of each type of world: its regions take it. */
const CLASS_OF_TYPE: Readonly<Record<string, TintClass>> = Object.freeze({
  terran: 'earthlike', ocean: 'earthlike', ice: 'unusual', desert: 'unusual', rocky: 'unusual', gas: 'unusual', venus: 'extreme', lava: 'extreme',
});
/** How unusual each class is, in hundredths, for vistaTintPercent: 8, 15 and 23 parts of 100. */
const LEVEL_OF_CLASS: Readonly<Record<TintClass, number>> = Object.freeze({ earthlike: 10, unusual: 33, extreme: 60 });
const CLASS_OF_REGION: ReadonlyMap<string, TintClass> = new Map(Object.entries(BIOME_SETS).flatMap(([type, set]) => {
  const tintClass = Object.hasOwn(CLASS_OF_TYPE, type) ? CLASS_OF_TYPE[type] : undefined;
  return tintClass === undefined ? [] : set.map((row) => [String(row['k']), tintClass] as const);
}));

/** The tint class of a region, or null for a key that is no region. */
export function regionTintClass(regionKey: string): TintClass | null {
  return CLASS_OF_REGION.get(regionKey) ?? null;
}

/**
 * How strongly a scene is washed with its tint, in parts of 100, for a level of strangeness in hundredths (0 to 100;
 * anything outside is held to that range): 5, and 30 more at the strangest. The legacy game's resolveVistaTint, in
 * whole numbers.
 */
export function vistaTintPercent(levelHundredths: number): number {
  const level = Math.max(0, Math.min(100, Math.trunc(levelHundredths)));
  return 5 + Math.floor((30 * level + 50) / 100);
}

/** The region's signature colour (0xRRGGBB) and how strongly it tints the scene, in parts of 100, inside its class's limits; null for a key that is no region. */
export function sceneTint(regionKey: string): { colour: number; percent: number } | null {
  const profile = profileOf(regionKey);
  const tintClass = regionTintClass(regionKey);
  if (profile === undefined || tintClass === null) return null;
  return { colour: parseInt(profile.sig.slice(1), 16), percent: vistaTintPercent(LEVEL_OF_CLASS[tintClass]) };
}

/** False only for a region whose profile lists no fauna family. A key that is no region is not said to be without animals. */
export function regionHasFauna(regionKey: string): boolean {
  const profile = profileOf(regionKey);
  return profile === undefined || profile.fauna.length > 0;
}

/** The flora families native to the region; none for a key that is no region. */
export function regionFloraFamilies(regionKey: string): readonly BiomeProfileFloraFamilyV1[] {
  return profileOf(regionKey)?.flora ?? [];
}

/** The region's hazard, or null when it has none. */
export function regionHazard(regionKey: string): BiomeProfileHazardV1 | null {
  return profileOf(regionKey)?.hazard ?? null;
}

/** The region's weather word, or null for a key that is no region. */
export function regionWeatherWord(regionKey: string): BiomeProfileWeatherV1 | null {
  return profileOf(regionKey)?.weather ?? null;
}

export type AtmosphereEffect = 'mist' | 'ash' | 'embers' | 'steam' | 'acid-halo' | 'shimmer';

/**
 * The air the legacy game draws over a region's scene (`_hdVistaEco`, 11709-11733), in the order it draws it: low
 * mist; drifting ash, or embers in its place; rising steam; an acid halo; a shimmer band. Each is found as the legacy
 * game finds it, by letters in the weather word and the region's key, or in the hazard.
 *
 * Only the land and the island routes have it. The legacy game reaches this rule through its land and shore painter
 * alone (`hdVista`, 12619): a gas world's deck (12987), the deep (13046) and the reef (13064) are other painters and
 * never draw it. So a hot-glow deck has no embers, and the rule's sixth test (light shafts in a lightless region,
 * 11734) can never be met: the deep's shafts are the abyss scene's own (11402), and are not listed here.
 *
 * Two improvements over the legacy game, by Dakk's decision of 2026-11-27:
 * - LEGACY 11716 looks for the letters "ash" anywhere, and finds them in the hazard "flash-flood": a canyon had
 *   drifting ash. Here "ash" must begin a word.
 * - LEGACY 11731 looks for "salt-glare" in the weather word, where it never is (it is a hazard): the salt flat never
 *   shimmered. Here it is looked for in the hazard too.
 */
export function regionAtmosphere(regionKey: string, route: SceneRoute): readonly AtmosphereEffect[] {
  const profile = profileOf(regionKey);
  if (profile === undefined || (route !== 'land' && route !== 'island')) return [];
  const air = `${profile.weather} ${regionKey}`;
  const hazard = profile.hazard ?? '';
  const effects: AtmosphereEffect[] = [];
  if (/mist|humid|swamp|marsh/.test(air)) effects.push('mist');
  if (/\bash|ember/.test(`${air} ${hazard}`)) effects.push(/ember/.test(`${air} ${hazard}`) ? 'embers' : 'ash');
  if (/steam|cryo|geyser/.test(air)) effects.push('steam');
  if (/acid/.test(hazard)) effects.push('acid-halo');
  if (/salt-glare|mirage/.test(`${air} ${hazard}`)) effects.push('shimmer');
  return effects;
}
