/* @cf/domain-worldconfig — MODULE 2 of 14.
   main.js `@module WorldConfig [domain]` (v1.8.9, tag v1.8.9). Values VERBATIM.
   ⚠ These are the universe's anchors (CLAUDE.md "Key anchors"). A changed digit
   here relocates the home galaxy. Parity: baseline.json `constants` probe. */
export const UCELL = 400;
export const OBS_R = 5200;
export const HOME_GAL_SEED = 999;
export const HOME_POS = Object.freeze({ x: 90, y: -60 });
export const GR = 1200;
export const GCELL = 42;
export const SOL_SEED = 424242;
export const SOL_POS = Object.freeze({ x: 560, y: 170 });
export const SYS_R = 320;

/** Earth's number in the catalog of Sol. The number alone is not Earth: a generated world elsewhere can be given it.
    Earth is the world with this number at Sol's place in the home galaxy (`isEarthPlace`). */
export const EARTH_SEED = 133;

interface Place { readonly seed: number; readonly x: number; readonly y: number }

/** Sol itself: the star of Sol's seed at Sol's place in the home galaxy at the home galaxy's place. */
export function isSolPlace(galaxy: Place | null | undefined, star: Place | null | undefined): boolean {
  return galaxy != null && star != null
    && galaxy.seed === HOME_GAL_SEED && galaxy.x === HOME_POS.x && galaxy.y === HOME_POS.y
    && star.seed === SOL_SEED && star.x === SOL_POS.x && star.y === SOL_POS.y;
}

/** Earth itself, by its whole place: Sol's world of Earth's number. */
export function isEarthPlace(galaxy: Place | null | undefined, star: Place | null | undefined, planetSeed: unknown): boolean {
  return planetSeed === EARTH_SEED && isSolPlace(galaxy, star);
}
