import type { Genome } from '../src/scenery';

// The setting rule's table, written by hand from the four tables of packages/art-recipe/src/states.ts, the game's
// own names for the rows and the bodies the art recipe draws (packages/art-recipe/src/route.ts). Shared by the setting tests and the long proof.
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

/** The game's body table, in its order, and whether the body a creature of it is DRAWN with in the water stands on a
 *  surface (`limbed`): on legs it is asked for (the many-segmented body, the insect, six legs), on the legs that are
 *  part of its one drawn shape (the armoured body: a crab or a lobster), or on a foot (the radial body: an anemone,
 *  an urchin, a coral, a sea cucumber). The tentacled, serpentine and gelatinous bodies do not; the winged bodies
 *  swim with flippers; every other body is drawn as a fish. */
export const BODIES: ReadonlyArray<readonly [string, 'limbed' | 'limbless']> = [
  ['sturdy-limbed', 'limbless'], ['armored', 'limbed'], ['stilt-legged', 'limbless'], ['tentacled', 'limbless'],
  ['serpentine', 'limbless'], ['many-segmented', 'limbed'], ['shelled', 'limbless'], ['membranous', 'limbless'],
  ['crystalline-plated', 'limbless'], ['gelatinous', 'limbless'], ['tusked', 'limbless'], ['horned', 'limbless'],
  ['spindly', 'limbless'], ['squat heavy-boned', 'limbless'], ['four-winged', 'limbless'], ['radially symmetric', 'limbed'],
];
export type Limbs = 'limbed' | 'limbless';

/** Rule 1: the media of a movement row in a habitat row, in order, for a body drawn without walking limbs in the
 *  water and for one drawn with them. An aquatic creature (a swimming row or a wet home) is of the water; of the
 *  ground too (the shore) only when its drawn body has walking limbs. A flyer is of the air and, at rest, of the
 *  ground; one both aquatic and airborne keeps the water and gains the air. Out of the water the body changes
 *  nothing. */
export const MEDIA: Readonly<Record<Move, Readonly<Record<Home, Readonly<Record<Limbs, string>>>>>> = {
  walk: {
    dry: { limbless: 'ground', limbed: 'ground' },
    wet: { limbless: 'water', limbed: 'ground+water' },
    sky: { limbless: 'air+ground', limbed: 'air+ground' },
  },
  swim: {
    dry: { limbless: 'water', limbed: 'ground+water' },
    wet: { limbless: 'water', limbed: 'ground+water' },
    sky: { limbless: 'water+air', limbed: 'ground+water+air' },
  },
  fly: {
    dry: { limbless: 'air+ground', limbed: 'air+ground' },
    wet: { limbless: 'water+air', limbed: 'ground+water+air' },
    sky: { limbless: 'air+ground', limbed: 'air+ground' },
  },
};

export interface Row { readonly x: boolean; readonly loco: number; readonly habitat: number; readonly move: string; readonly home: string; readonly media: Readonly<Record<Limbs, string>> }
/** Every pair of a movement row and a habitat row, the game's tables then the extremophile ones. */
export const ROWS: readonly Row[] = ([[false, MOVES, HOMES], [true, EX_MOVES, EX_HOMES]] as const).flatMap(([x, moves, homes]) =>
  moves.flatMap(([move, kind], loco) => homes.map(([home, wet], habitat): Row => ({ x, loco, habitat, move, home, media: MEDIA[kind][wet] }))));
/** A genome of a pair of rows with a body gene (0, a body drawn as a fish in the water, when not said). */
export const genomeOf = (row: Row, body = 0): Genome => ({ kingdom: 'fauna', loco: row.loco, habitat: row.habitat, body, ...(row.x ? { x: 1 } : {}) });
/** How a genome's body is drawn in the water, by the hand table. */
export const limbsOf = (genome: Genome): Limbs => BODIES[Number(genome['body'] ?? 0) % BODIES.length]![1];
export const rowKey = (x: boolean, move: string, home: string): string => `${x ? 'extremophile ' : ''}${move} of ${home}`;

const names = (table: ReadonlyArray<readonly [string, unknown]>, kind: unknown): string[] => table.filter((row) => row[1] === kind).map((row) => row[0]);
const WALK = names(MOVES, 'walk');
const DRY = names(HOMES, 'dry');
const WET = names(HOMES, 'wet');
const EX_DRY = names(EX_HOMES, 'dry');
const EX_WALK = names(EX_MOVES, 'walk');
/** The three wet homes the legacy name tests take for land, and the three they take for water. */
const WET_LAND = ['coastal shallows', 'floating reef colonies', 'methane lakeshores'];
const WET_SEA = ['the open ocean', 'ammonia-sea shallows', 'hydrothermal vent fields'];
const FLY3 = ['gliders', 'floaters', 'drifters'];
const SWIM3 = ['swimmers', 'filter-feeders', 'jet-propelled swimmers'];
const EX_FLY_LAND = ['storm-riders', 'winged hunters', 'thermal-soarers'];
const EX_FLY_AIR = ['under-ice drifters', 'acid-cloud floaters'];
const VENTS = ['hydrothermal vent fields'];
const TRENCH = ['abyssal trenches'];
const UPDRAFT = ['storm-eye updrafts'];
const DECKS = ['high cloud decks'];

/** Every pair of rows whose media differ from today's (the legacy class's), written by hand: `[extremophile,
 *  movements, habitats, today's media, the rule's for a limbless body, the rule's for a limbed one]`; null where
 *  that body's media are today's. */
export const CHANGED: ReadonlyArray<readonly [boolean, readonly string[], readonly string[], string, string | null, string | null]> = [
  // A walker of a wet home is of the water; with walking limbs, of the shore.
  [false, WALK, WET_LAND, 'ground', 'water', 'ground+water'],
  [false, WALK, WET_SEA, 'water', null, 'ground+water'],
  // A flyer of a wet home is of the water first.
  [false, FLY3, WET_LAND, 'air+ground', 'water+air', 'ground+water+air'],
  [false, FLY3, WET_SEA, 'water', 'water+air', 'ground+water+air'],
  // A swimmer with walking limbs is of the shore; of the cloud decks it gains the air.
  [false, SWIM3, [...DRY, ...WET], 'water', null, 'ground+water'],
  [false, SWIM3, DECKS, 'water', 'water+air', 'ground+water+air'],
  // Current-drifters: the legacy test reads `current` as a swimmer; the row is airborne.
  [false, ['current-drifters'], [...DRY, ...DECKS], 'water', 'air+ground', 'air+ground'],
  [false, ['current-drifters'], WET, 'water', 'water+air', 'ground+water+air'],
  // The extremophile tables.
  [true, EX_WALK, VENTS, 'water', null, 'ground+water'],
  [true, EX_WALK, TRENCH, 'ground', 'water', 'ground+water'],
  [true, EX_WALK, UPDRAFT, 'ground', 'air+ground', 'air+ground'],
  [true, ['magma-swimmers'], [...EX_DRY, ...VENTS, ...TRENCH], 'water', null, 'ground+water'],
  [true, ['magma-swimmers'], UPDRAFT, 'water', 'water+air', 'ground+water+air'],
  [true, EX_FLY_AIR, VENTS, 'water', 'water+air', 'ground+water+air'],
  [true, EX_FLY_AIR, TRENCH, 'air+ground', 'water+air', 'ground+water+air'],
  [true, EX_FLY_LAND, [...EX_DRY, ...UPDRAFT], 'ground', 'air+ground', 'air+ground'],
  [true, EX_FLY_LAND, VENTS, 'water', 'water+air', 'ground+water+air'],
  [true, EX_FLY_LAND, TRENCH, 'ground', 'water+air', 'ground+water+air'],
  [true, ['brine-crawlers'], [...EX_DRY, ...TRENCH], 'ground', 'water', 'ground+water'],
  [true, ['brine-crawlers'], VENTS, 'water', null, 'ground+water'],
  [true, ['brine-crawlers'], UPDRAFT, 'ground', 'water+air', 'ground+water+air'],
];
/** The line that tells one change. */
export const changeLine = (x: boolean, move: string, home: string, limbs: Limbs, was: string, now: string): string => `${rowKey(x, move, home)}, ${limbs}: ${was} > ${now}`;
/** `row, body: today's media > the rule's`, for every changed pair and body, sorted. */
export const CHANGED_LINES: readonly string[] = CHANGED.flatMap(([x, moves, homes, was, limbless, limbed]) =>
  moves.flatMap((move) => homes.flatMap((home) => [
    ...(limbless === null ? [] : [changeLine(x, move, home, 'limbless', was, limbless)]),
    ...(limbed === null ? [] : [changeLine(x, move, home, 'limbed', was, limbed)]),
  ]))).sort();
