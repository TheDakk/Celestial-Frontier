import type { Genome } from '../src/scenery';

// The setting rule's row table, written by hand from the four tables of packages/art-recipe/src/states.ts and the
// game's own names for the rows. Shared by the setting tests and the long proof.
export type Move = 'walk' | 'swim' | 'fly';
export type Home = 'dry' | 'wet' | 'sky';

/** The game's movement table, in its order: `walk` is a ground-walking row (neither aquatic nor airborne). */
export const MOVES: ReadonlyArray<readonly [string, Move]> = [
  ['grazers', 'walk'], ['burrowers', 'walk'], ['pack hunters', 'walk'], ['gliders', 'fly'], ['swimmers', 'swim'],
  ['floaters', 'fly'], ['ambush predators', 'walk'], ['climbers', 'walk'], ['herd-beasts', 'walk'],
  ['filter-feeders', 'swim'], ['leapers', 'walk'], ['drifters', 'fly'], ['runners', 'walk'],
  ['jet-propelled swimmers', 'swim'], ['tentacle-walkers', 'walk'], ['rollers', 'walk'], ['wall-clingers', 'walk'],
  ['current-drifters', 'fly'],
];
/** The extremophile movement table. */
export const EX_MOVES: ReadonlyArray<readonly [string, Move]> = [
  ['vent-clingers', 'walk'], ['magma-swimmers', 'swim'], ['under-ice drifters', 'fly'], ['pressure-walkers', 'walk'],
  ['acid-cloud floaters', 'fly'], ['storm-riders', 'fly'], ['winged hunters', 'fly'], ['thermal-soarers', 'fly'],
  ['brine-crawlers', 'swim'],
];
/** The game's habitat table. */
export const HOMES: ReadonlyArray<readonly [string, Home]> = [
  ['the deep forest canopy', 'dry'], ['open grassland plains', 'dry'], ['rocky highland ridges', 'dry'],
  ['coastal shallows', 'wet'], ['river deltas and wetlands', 'dry'], ['subterranean caverns', 'dry'],
  ['windswept tundra', 'dry'], ['the twilight terminator zone', 'dry'], ['floating reef colonies', 'wet'],
  ['volcanic ash fields', 'dry'], ['the open ocean', 'wet'], ['desert dunes', 'dry'], ['methane lakeshores', 'wet'],
  ['ammonia-sea shallows', 'wet'], ['high cloud decks', 'sky'], ['hydrothermal vent fields', 'wet'],
  ['salt-flat pans', 'dry'], ['mangrove tangles', 'dry'], ['crystal caverns', 'dry'],
];
/** The extremophile habitat table. */
export const EX_HOMES: ReadonlyArray<readonly [string, Home]> = [
  ['hydrothermal vent fields', 'wet'], ['cooling lava margins', 'dry'], ['beneath the ice sheets', 'dry'],
  ['abyssal trenches', 'wet'], ['the acid cloud layers', 'dry'], ['storm-eye updrafts', 'sky'], ['brine pools', 'dry'],
  ['deep cave systems', 'dry'], ['the crushing lower decks', 'dry'],
];

/** Rule 1: the media of a movement row in a habitat row, in order. A walker of a wet home is of the ground and the
 *  water (the shore); a flyer is of the air and, at rest, of the ground; one both aquatic and airborne is of the
 *  water first. */
export const MEDIA: Readonly<Record<Move, Readonly<Record<Home, string>>>> = {
  walk: { dry: 'ground', wet: 'ground+water', sky: 'air+ground' },
  swim: { dry: 'water', wet: 'water', sky: 'water+air' },
  fly: { dry: 'air+ground', wet: 'water+air', sky: 'air+ground' },
};

export interface Row { readonly x: boolean; readonly loco: number; readonly habitat: number; readonly move: string; readonly home: string; readonly media: string }
/** Every pair of a movement row and a habitat row, the game's tables then the extremophile ones. */
export const ROWS: readonly Row[] = ([[false, MOVES, HOMES], [true, EX_MOVES, EX_HOMES]] as const).flatMap(([x, moves, homes]) =>
  moves.flatMap(([move, kind], loco) => homes.map(([home, wet], habitat): Row => ({ x, loco, habitat, move, home, media: MEDIA[kind][wet] }))));
export const genomeOf = (row: Row): Genome => ({ kingdom: 'fauna', loco: row.loco, habitat: row.habitat, ...(row.x ? { x: 1 } : {}) });
export const rowKey = (x: boolean, move: string, home: string): string => `${x ? 'extremophile ' : ''}${move} of ${home}`;

const names = (table: ReadonlyArray<readonly [string, unknown]>, kind: unknown): string[] => table.filter((row) => row[1] === kind).map((row) => row[0]);
const WALK = names(MOVES, 'walk');
const DRY = names(HOMES, 'dry');
const EX_DRY = names(EX_HOMES, 'dry');
const EX_WALK = names(EX_MOVES, 'walk');
/** The three wet homes the legacy name tests take for land, and the three they take for water. */
const WET_LAND = ['coastal shallows', 'floating reef colonies', 'methane lakeshores'];
const WET_SEA = ['the open ocean', 'ammonia-sea shallows', 'hydrothermal vent fields'];
const FLY3 = ['gliders', 'floaters', 'drifters'];
const SWIM3 = ['swimmers', 'filter-feeders', 'jet-propelled swimmers'];
const EX_FLY_LAND = ['storm-riders', 'winged hunters', 'thermal-soarers'];
const EX_FLY_AIR = ['under-ice drifters', 'acid-cloud floaters'];

/** Every pair of rows whose media differ from today's (the legacy class's), written by hand: `[extremophile,
 *  movements, habitats, today's media, the rule's media]`. */
export const CHANGED: ReadonlyArray<readonly [boolean, readonly string[], readonly string[], string, string]> = [
  // A ground-walker of a wet home is of the shore.
  [false, WALK, WET_LAND, 'ground', 'ground+water'],
  [false, WALK, WET_SEA, 'water', 'ground+water'],
  // A flyer of a wet home is of the water first.
  [false, FLY3, WET_LAND, 'air+ground', 'water+air'],
  [false, FLY3, WET_SEA, 'water', 'water+air'],
  // A swimmer of the cloud decks keeps the water and gains the air.
  [false, SWIM3, ['high cloud decks'], 'water', 'water+air'],
  // Current-drifters: the legacy test reads `current` as a swimmer; the row is airborne.
  [false, ['current-drifters'], [...DRY, 'high cloud decks'], 'water', 'air+ground'],
  [false, ['current-drifters'], [...WET_LAND, ...WET_SEA], 'water', 'water+air'],
  // The extremophile tables.
  [true, EX_WALK, ['hydrothermal vent fields'], 'water', 'ground+water'],
  [true, EX_WALK, ['abyssal trenches'], 'ground', 'ground+water'],
  [true, EX_WALK, ['storm-eye updrafts'], 'ground', 'air+ground'],
  [true, ['magma-swimmers'], ['storm-eye updrafts'], 'water', 'water+air'],
  [true, EX_FLY_AIR, ['hydrothermal vent fields'], 'water', 'water+air'],
  [true, EX_FLY_AIR, ['abyssal trenches'], 'air+ground', 'water+air'],
  [true, EX_FLY_LAND, [...EX_DRY, 'storm-eye updrafts'], 'ground', 'air+ground'],
  [true, EX_FLY_LAND, ['hydrothermal vent fields'], 'water', 'water+air'],
  [true, EX_FLY_LAND, ['abyssal trenches'], 'ground', 'water+air'],
  [true, ['brine-crawlers'], EX_DRY, 'ground', 'water'],
  [true, ['brine-crawlers'], ['abyssal trenches'], 'ground', 'water'],
  [true, ['brine-crawlers'], ['storm-eye updrafts'], 'ground', 'water+air'],
];
/** `row: today's media > the rule's`, for every changed pair, sorted. */
export const CHANGED_LINES: readonly string[] = CHANGED.flatMap(([x, moves, homes, was, now]) =>
  moves.flatMap((move) => homes.map((home) => `${rowKey(x, move, home)}: ${was} > ${now}`))).sort();
