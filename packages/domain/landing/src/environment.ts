/* A world's fixed environment, its season and its time of day (LEGACY celestial-frontier.html, v1.8.9, inline in
   `openLandingVista`):
   - the environment, made once per world: 13508-13523 (tilt, air, magnetic field, base weather, then the phase, the
     length of the day and the length of the year, drawn in that order from one stream);
   - the season: 13525-13529; the time of day: 13533-13535.
   The tilt is the first draw of the stream the survey card's Seasons row reads (`seasonText` 5049-5055), so a world
   the card calls tilted is the world that has seasons here.

   The clock is an argument, in seconds. The legacy game passes seconds since the page was opened (`perfTime` 6009).
   Pure: no clock, no entropy. */
import { TAU, mulberry32 } from '@cf/domain-rand';
import { cos, sin } from '@cf/domain-rand/exact-maths';

/** The weather a world can have falling. */
export type WeatherToken = 'rain' | 'snow' | 'dust' | 'ash' | 'haze';
export type TimeOfDay = 'day' | 'twilight' | 'night';

export interface WorldEnvironment {
  /** A tilted axis: the world has seasons, if it has air and is not a gas or venus world. */
  readonly tilt: boolean;
  /** Every world but a rocky one has air. */
  readonly hasAir: boolean;
  /** A magnetic field: auroras can crown the poles. */
  readonly hasField: boolean;
  /** The weather of the world's type and climate band, before the season; null on a rocky or gas world. */
  readonly baseWeather: WeatherToken | null;
  /** Where in its day and its year the world stands at second 0, as an angle from 0 to 2π. */
  readonly phase: number;
  /** The length of a day, 70 to 120 seconds. */
  readonly dayLen: number;
  /** The length of a year, 320 to 580 seconds. */
  readonly yearLen: number;
}

function baseWeatherOf(type: string, band: string): WeatherToken | null {
  if (type === 'terran') return band === 'temperate' ? 'rain' : (band === 'hot' ? 'haze' : 'snow');
  if (type === 'ocean') return 'rain';
  if (type === 'ice') return 'snow';
  if (type === 'desert') return 'dust';
  if (type === 'lava') return 'ash';
  if (type === 'venus') return 'haze';
  return null;
}

/** The world's fixed environment in its climate band. Earth has a magnetic field whatever its roll (LEGACY 13513:
    the roll of the number 133 gives none). `earth` is the caller's, from the world's whole address: the legacy
    game knew Earth by that number alone, which a generated world can be given. */
export function worldEnvironmentOf(planet: { readonly seed: number; readonly type: string }, band: string, earth: boolean): WorldEnvironment {
  const { seed, type } = planet;
  const er = mulberry32((seed ^ 0xE57) >>> 0);
  const tilt = er() < 0.8;
  const hasAir = type !== 'rocky';
  const hasField = earth || type === 'gas' ||
    ((type === 'terran' || type === 'ocean') && mulberry32((seed ^ 0xBEEF) >>> 0)() < 0.8);
  const baseWeather = baseWeatherOf(type, band);
  const phase = er() * TAU;
  const dayLen = 70 + er() * 50;
  const yearLen = 320 + er() * 260;
  return { tilt, hasAir, hasField, baseWeather, phase, dayLen, yearLen };
}

/** The same, knowing Earth by the number 133 as the legacy game did: for replaying the legacy game's recordings,
    which hold a number and no address. The game itself asks `worldEnvironmentOf`, and says what the world is. */
export function worldEnvironment(planet: { readonly seed: number; readonly type: string }, band: string): WorldEnvironment {
  return worldEnvironmentOf(planet, band, planet.seed === 133);
}

/** The part after the point, never negative. */
const frac = (v: number): number => ((v % 1) + 1) % 1;

/** Whether the world has seasons: a tilted axis, air, and neither a gas nor a venus world. */
export function hasSeasons(planet: { readonly type: string }, env: WorldEnvironment): boolean {
  return env.tilt && env.hasAir && planet.type !== 'gas' && planet.type !== 'venus';
}

/** The season, from -1 (deep winter) to 1; 0 on a world with no seasons. */
export function seasonAt(planet: { readonly seed: number; readonly type: string }, env: WorldEnvironment, seconds: number): number {
  if (!hasSeasons(planet, env)) return 0;
  return sin(frac(seconds / env.yearLen + env.phase / TAU) * TAU);
}

/** Day, twilight or night at this time, by how high the light stands in the world's day. */
export function timeOfDayAt(env: WorldEnvironment, seconds: number): TimeOfDay {
  const light = 0.5 + 0.5 * cos((frac(seconds / env.dayLen + env.phase / TAU) - 0.5) * TAU);
  return light > 0.72 ? 'day' : (light > 0.42 ? 'twilight' : 'night');
}
