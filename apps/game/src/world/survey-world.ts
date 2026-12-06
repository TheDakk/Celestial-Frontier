/* What the survey card of a world shows beyond the rows of its descriptor: how well the world is known, its
   biome, its life, and its conditions now.

   LEGACY celestial-frontier.html, v1.8.9, `renderPanel`:
   - grounded: home, a world stood on, or a settled world (13798); the census is known at home, on a settled world
     and after a successful first contact (13811);
   - the biome, where the climate band can be known: the world is of the system in view (13803-13808);
   - the life of a world is revealed once its biosphere was scanned, or when the Compendium holds every species of
     it (13719); until then orbit reads a count of signatures (13928-13932) and the ground offers the scan
     (13933-13943); revealed, the roster is ranked by the rarity of the pages the Compendium holds, the first 8
     shown and the rest counted (13948-13970);
   - the foot of the card says how the world is known (14137).
   A world stood on is read from the world identity carrier, as the landing, the scan and the capture read it.

   THE "NOW" LINE IS NOT THE LEGACY GAME'S: a named improvement (the plan of milestone 4, task 26). It says the
   weather falling, the season and the time of day of the world at this second of active play, by the rules of
   `@cf/domain-landing`, so the card and the landing agree and both are the same after a reload. Its words for the
   season are new: deep winter below the rule's own line (-0.45), high summer above 0.45, else spring while the
   season rises and autumn while it falls. */
import {
  WEATHER_WORD, hasSeasons, seasonAt, timeOfDayAt, weatherNow, worldEnvironmentOf, type TimeOfDay, type WeatherToken,
} from '@cf/domain-landing';
import { isCanonicalEarthWorldAddress } from '@cf/domain-opportunity';
import { biomeOf } from '@cf/domain-strays';
import { climateBandOf } from '@cf/domain-surveyphrases';
import { systemFor } from '@cf/domain-worldgen';
import { readWorldIdentity, worldIdentityRecord, type SaveStateV2, type V5Extensions } from '@cf/persistence';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import type { SurveyRow } from './survey-folds';

/** The roster rows the card shows before it counts the rest (LEGACY 13954). */
export const SURVEY_ROSTER_SHOWN = 8;

export type SurveySeason = 'deep winter' | 'spring' | 'high summer' | 'autumn';
export interface SurveyNow {
  /** The weather falling; null under a clear sky. */
  readonly weather: WeatherToken | null;
  /** Null on a world with no seasons. */
  readonly season: SurveySeason | null;
  readonly time: TimeOfDay;
}
export const SURVEY_NOW_WORDS = Object.freeze({
  key: 'Now',
  clear: 'clear sky',
  weather: WEATHER_WORD,
  time: Object.freeze({ day: 'local day', twilight: 'local twilight', night: 'local night' } satisfies Record<TimeOfDay, string>),
});
/** The line's words in their order: weather, season where the world has one, time of day. */
export function surveyNowParts(now: SurveyNow): string[] {
  return [now.weather === null ? SURVEY_NOW_WORDS.clear : SURVEY_NOW_WORDS.weather[now.weather], now.season, SURVEY_NOW_WORDS.time[now.time]]
    .filter((part): part is string => part !== null);
}
export const SURVEY_SEASONS: readonly SurveySeason[] = Object.freeze(['deep winter', 'spring', 'high summer', 'autumn']);
/** The line as one text. */
export const surveyNowText = (now: SurveyNow): string => surveyNowParts(now).join(' · ');

/** The conditions of a world in its climate band at this second of active play. `earth` is whether the world is
    Earth by its whole address: the number 133 alone is not Earth. */
export function surveyNow(planet: { readonly seed: number; readonly type: string; readonly earth: boolean }, band: string, seconds: number): SurveyNow {
  const env = worldEnvironmentOf(planet, band, planet.earth);
  const season = seasonAt(planet, env, seconds);
  return Object.freeze({
    weather: weatherNow(planet, env, seconds),
    season: !hasSeasons(planet, env) ? null : season < -0.45 ? 'deep winter' : season > 0.45 ? 'high summer'
      : seasonAt(planet, env, seconds + 1) >= season ? 'spring' : 'autumn',
    time: timeOfDayAt(env, seconds),
  });
}

export interface SurveyRosterRow {
  /** The species' seed, as the card's row tags it. */
  readonly speciesId: string;
  readonly kind: string;
  readonly text: string;
  /** The rarity tier of the Compendium's page; null for a species it does not hold. */
  readonly tier: number | null;
}
export type SurveyLife =
  | Readonly<{ kind: 'signatures'; total: number }>
  | Readonly<{ kind: 'undiscovered'; total: number }>
  | Readonly<{ kind: 'roster'; total: number; catalogued: number; shown: readonly SurveyRosterRow[]; more: number }>;

export interface SurveyWorld {
  readonly grounded: boolean;
  /** Stood on, by the record of landings alone: what the foot of the card says. */
  readonly landed: boolean;
  readonly known: boolean;
  readonly biome: Readonly<{ name: string; full: string; rare: boolean }> | null;
  /** Null on a world with no species. */
  readonly life: SurveyLife | null;
  readonly now: SurveyNow;
}

/** The card's facts for the world at this address. `rows` and `planetSeed` are the descriptor's. */
export function surveyWorld(input: Readonly<{
  state: Pick<SaveStateV2, 'conquered' | 'contacted' | 'surveyedSet' | 'codex'>;
  extensions: V5Extensions;
  address: CanonicalCF1WorldAddress;
  rows: readonly SurveyRow[];
  /** Seconds of active play. */
  seconds: number;
}>): SurveyWorld {
  const { state, address } = input;
  const seed = address.planet.seed;
  const system = systemFor(address.star.seed);
  const entry = system.planets[address.planet.ordinal];
  if (entry === undefined || entry.P.seed !== seed) throw new Error('the world address no longer matches its system');
  const home = isCanonicalEarthWorldAddress(address);
  const band = climateBandOf(entry.P, system, entry.orb || 100, home);
  const type = typeof entry.P.type === 'string' && entry.P.type.length > 0 ? entry.P.type : 'rocky';

  const settled = state.conquered.some(([world]) => Number(world) === seed);
  const identity = readWorldIdentity(input.extensions);
  const landed = identity.kind === 'loaded' && (worldIdentityRecord(identity.state, address)?.landed === true
    || identity.state.unresolved.some((row) => row.seed === seed && row.landed));
  const found = biomeOf(entry.P as { seed: number; type?: string }, band, home);
  const biome = found !== null && typeof found['n'] === 'string'
    ? Object.freeze({ name: found['n'], full: typeof found['f'] === 'string' ? found['f'] : found['n'], rare: found['rare'] === true }) : null;

  const species = input.rows.filter((row) => row[3]?.startsWith('sp:') === true);
  let life: SurveyLife | null = null;
  if (species.length > 0) {
    const pages = new Map(state.codex.map(([id, page]) => [id, page.tier] as const));
    const ranked = species.map((row, index) => {
      const speciesId = row[3]!.slice(3);
      const held = pages.has(`s${speciesId}`);
      return { index, held, row: Object.freeze({ speciesId, kind: row[0], text: row[1], tier: held ? pages.get(`s${speciesId}`) ?? 0 : null }) };
    });
    const catalogued = ranked.filter((one) => one.held).length;
    const revealed = state.surveyedSet.some((world) => Number(world) === seed) || catalogued === species.length;
    if (revealed) {
      const shown = [...ranked].sort((a, b) => (b.row.tier ?? 0) - (a.row.tier ?? 0) || a.index - b.index).slice(0, SURVEY_ROSTER_SHOWN);
      life = Object.freeze({
        kind: 'roster', total: species.length, catalogued, shown: Object.freeze(shown.map((one) => one.row)),
        more: Math.max(0, species.length - SURVEY_ROSTER_SHOWN),
      });
    } else life = Object.freeze({ kind: home || landed || settled ? 'undiscovered' : 'signatures', total: species.length });
  }
  return Object.freeze({
    grounded: home || landed || settled, landed,
    known: home || settled || state.contacted.some((world) => Number(world) === seed),
    biome, life, now: surveyNow({ seed, type, earth: home }, band, input.seconds),
  });
}
