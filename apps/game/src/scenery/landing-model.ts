/* What a landing shows, decided from the world, the region it touched down in, the world's card and a second of
   active play: the header, the caption, the light, the weather falling, lying snow, the river, the aurora and the
   settlement. Pure: the same inputs give the same answer on every device and after every reload.

   LEGACY 1.8.9, main.js:
   - the header and the caption of each scene: `showVistaBox` 10521-10647 (the cloud deck 10529-10551, the deep
     10591-10603, the reef 10606-10621, the land and the shore 10622-10646);
   - the order of lights on a terran or an ocean world: night, then twilight, then rain falling, then snow falling or
     lying, else day (10558-10563); every other type keeps its own colours and takes the clock as a grade, but for a
     molten world, sunless either way (10564-10568); a desert in a dust storm wears the storm (10556);
   - snow lies when the token in force is snow (11142: `env.wx && effWx === 'snow'`), and the river is ice under the
     snow palette or where the card says frozen (9560);
   - an aurora over the land on a world with a field, at night only (9368), never through rain or snow (10623); over
     a gas world's deck at every hour (`_hdDeckScene` 10378 has no clock test, and every gas world has a field);
   - what the card decides: the settlement's era from the Civilization and Tech era rows (11070-11076), plant life
     from the Life row (11128-11129), the river from the Water row (11130-11135).
   The deep and the reef have no sky, no clock and no weather (10591, 10606); the deck takes the clock and names the
   world's anchor biome, not the region rolled (10531-10539).

   The caption's closing words (" — tap to continue", and "tap to zoom" after training) are added by the screen. */
import type { SceneLight, SceneRequest, SceneStage } from '@cf/art-scene';
import {
  WEATHER_EVENT_WORD, WEATHER_WORD, effectiveWeather, seasonAt, timeOfDayAt, weatherEventAt, weatherNow, worldEnvironmentOf,
  type SceneRoute, type TimeOfDay, type WeatherEvent, type WeatherToken,
} from '@cf/domain-landing';
import { BIOME_SETS, biomeFor } from '@cf/domain-strays';
import { TYPE_LABEL } from '@cf/domain-surveyphrases';

export type SettlementEra = 'none' | 'iron' | 'town' | 'space';
/** What the world's card decides of its landing scene. */
export interface LandingCard {
  readonly water: 'liquid' | 'frozen' | 'none';
  /** Whether the world has plant life to draw. */
  readonly vegetation: boolean;
  readonly era: SettlementEra;
}

/** The card's part of the scene, read from the descriptor's rows as the legacy game reads them. */
export function landingCard(rows: ReadonlyArray<readonly string[]>): LandingCard {
  const row = (key: string): string | null => rows.find((one) => one[0] === key)?.[1] ?? null;
  const civilization = row('Civilization');
  const tech = row('Tech era') ?? '';
  const era: SettlementEra = civilization === null || /^None/.test(civilization) ? 'none'
    : /spacefar|interstellar|post/i.test(tech) ? 'space' : /industrial|modern/i.test(tech) ? 'town' : 'iron';
  const life = row('Life');
  const water = row('Water');
  return Object.freeze({
    // Molten is never water: "glowing rivers of rock" is not a river.
    water: water === null ? 'liquid' : /Molten/i.test(water) ? 'none' : /Liquid|rivers|ocean/i.test(water) ? 'liquid' : /Frozen/i.test(water) ? 'frozen' : 'none',
    vegetation: life === null || !/^(No known life|Microbial|Subsurface|Airborne|Extremophile)/.test(life),
    era,
  });
}

/** The words of each scene: what leads its header, the time of day, and the caption of the two with no sky. */
export const LANDING_WORDS = Object.freeze({
  lead: Object.freeze({ land: 'Planetfall', island: 'Planetfall', deck: 'Cloud deck', abyss: 'The deep', reef: 'The reef' } satisfies Record<SceneRoute, string>),
  time: Object.freeze({ day: 'local day', twilight: 'local twilight', night: 'local night' } satisfies Record<TimeOfDay, string>),
  abyss: 'beneath the surface',
  reef: 'beneath the shallows',
  /** The view's own words. The caption's last two are the legacy game's (10637-10639, 10294). */
  view: Object.freeze({
    close: 'Close Planetside', zoom: 'Full screen', zoomTip: 'See the view at full size', picture: 'The view from the ground — press for full size',
    pictureTraining: 'The view from the ground — press to continue', tapContinue: 'tap to continue', tapZoom: 'tap to zoom',
    noKit: 'The scenery of this world has not loaded.', standIn: 'Stand-in scenery: this region’s own has not been drawn yet.',
    success: '% success',
  }),
});

export interface LandingHeader {
  /** "Planetfall", "Cloud deck", "The deep" or "The reef". */
  readonly lead: string;
  /** The world's name; null where the header names the region alone. */
  readonly world: string | null;
  /** The region's name: lower case after a world's name, as written otherwise. */
  readonly region: string;
}
export interface LandingInput {
  /** `earth` is whether the world is Earth by its whole address: the number 133 alone is not Earth. */
  readonly planet: { readonly seed: number; readonly type: string; readonly earth: boolean };
  /** The world's climate band. */
  readonly band: string;
  /** The key of the region the landing rolled; null on a world with no region. */
  readonly regionKey: string | null;
  readonly route: SceneRoute;
  /** The world's name as the system names it; null when it has none. */
  readonly worldName: string | null;
  /** The rows of the world's card. */
  readonly rows: ReadonlyArray<readonly string[]>;
  /** Seconds of active play (the weather clock's). */
  readonly seconds: number;
  readonly stage: SceneStage;
}

export interface LandingScene {
  readonly route: SceneRoute;
  readonly header: LandingHeader;
  /** The caption's parts, in order: joined with " · ". */
  readonly caption: readonly string[];
  /** Null under the sea, where there is no clock. */
  readonly time: TimeOfDay | null;
  /** The weather falling; null under a clear sky, and where there is no weather. */
  readonly weather: WeatherToken | null;
  /** Snow lies: the token in force is snow, falling or not. */
  readonly snowLying: boolean;
  readonly event: WeatherEvent | null;
  readonly light: SceneLight;
  readonly aurora: boolean;
  readonly era: SettlementEra;
  readonly request: SceneRequest;
}

/** The name of a region, by its key: of the world's own type first, else of any type (Earth's landings roll regions
 *  of the sea, which an ocean world's set holds). Null for a key that is no region. */
function regionName(type: string, key: string | null): string | null {
  if (key === null) return null;
  const sets = [...(Object.hasOwn(BIOME_SETS, type) ? [BIOME_SETS[type]!] : []), ...Object.values(BIOME_SETS)];
  for (const set of sets) {
    const row = set.find((one) => one['k'] === key);
    if (typeof row?.['n'] === 'string') return row['n'];
  }
  return null;
}
const typeLabel = (type: string): string | null => (Object.hasOwn(TYPE_LABEL, type) ? TYPE_LABEL[type]! : null);

/** The light of a scene, in the legacy game's order. */
export function landingLight(type: string, time: TimeOfDay, weather: WeatherToken | null, snowLying: boolean): SceneLight {
  if (type === 'lava') return 'day';
  if (time === 'night') return 'night';
  if (time === 'twilight') return 'dusk';
  if (type === 'terran' || type === 'ocean') return weather === 'rain' ? 'storm' : weather === 'snow' || snowLying ? 'snow' : 'day';
  return type === 'desert' && weather === 'dust' ? 'storm' : 'day';
}

export function landingScene(input: LandingInput): LandingScene {
  const { planet, band, route, seconds } = input;
  const card = landingCard(input.rows);
  const env = worldEnvironmentOf(planet, band, planet.earth);
  const lead = LANDING_WORDS.lead[route];
  const request = (light: SceneLight, water: LandingCard['water']): SceneRequest => Object.freeze({
    worldSeed: planet.seed, regionKey: input.regionKey ?? planet.type, route, stage: input.stage, light, vegetation: card.vegetation, water,
  });
  const named = (): LandingHeader => {
    const region = regionName(planet.type, input.regionKey) ?? typeLabel(planet.type);
    return Object.freeze(input.worldName === null ? { lead, world: null, region: region ?? 'World' } : { lead, world: input.worldName, region: (region ?? 'world').toLowerCase() });
  };

  if (route === 'abyss' || route === 'reef') {
    return Object.freeze({
      route, header: named(), caption: Object.freeze([LANDING_WORDS[route]]), time: null, weather: null, snowLying: false, event: null,
      light: 'day', aurora: false, era: card.era, request: request('day', card.water),
    });
  }
  const time = timeOfDayAt(env, seconds);
  if (route === 'deck') {
    // The deck names the world's anchor biome and asks the event with no weather, as the legacy game does.
    const anchor = biomeFor(planet, band);
    const event = weatherEventAt(planet, typeof anchor?.['k'] === 'string' ? anchor['k'] : null, null, seconds);
    const light: SceneLight = time === 'night' ? 'night' : time === 'twilight' ? 'dusk' : 'day';
    return Object.freeze({
      route, header: Object.freeze({ lead, world: null, region: typeof anchor?.['n'] === 'string' ? anchor['n'] : typeLabel(planet.type) ?? 'Gas giant' }),
      caption: Object.freeze([LANDING_WORDS.time[time]]), time, weather: null, snowLying: false, event,
      light, aurora: env.hasField, era: card.era, request: request(light, card.water),
    });
  }
  const weather = weatherNow(planet, env, seconds);
  const snowLying = env.baseWeather !== null && effectiveWeather(env, seasonAt(planet, env, seconds)) === 'snow';
  const event = weatherEventAt(planet, input.regionKey, weather, seconds);
  const light = landingLight(planet.type, time, weather, snowLying);
  return Object.freeze({
    route, header: named(),
    caption: Object.freeze([LANDING_WORDS.time[time], ...(weather === null ? [] : [WEATHER_WORD[weather]]), ...(event === null ? [] : [WEATHER_EVENT_WORD[event]])]),
    time, weather, snowLying, event, light,
    aurora: env.hasField && light === 'night' && weather !== 'rain' && weather !== 'snow',
    era: card.era,
    // Under lying snow the river is ice.
    request: request(light, light === 'snow' && card.water === 'liquid' ? 'frozen' : card.water),
  });
}
