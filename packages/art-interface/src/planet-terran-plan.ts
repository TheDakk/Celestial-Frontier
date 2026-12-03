/* A living world's plan by the terran kit's rules (its height field and its coast strips): the seed draws an opening
   meridian, a height field and its waterline, the chart of 48 by 17 heights the coast is traced on, the shoreline
   paths with the strips laid along each, the ordered list of drawings to place (sea floor, regions, relief, islands,
   poles, weather) and the world's colours. Whole numbers throughout, as the kit states them: a plan is the same on
   every device, and the kit's own for the same seed. The names of drawings are the kit's, from its tables. */
import { kitTable, type PlanetKit } from './planet-kit';
import { quotient } from './planet-noise';

/** One in a height or a place across the globe: sixteen fractional bits. */
const Q = 65536;
/** The parts of a large-chart pixel a coast is traced in. */
export const TERRAN_SUB = 256;
const TURN = 384;
const ROUND = TURN * TERRAN_SUB;
/** The chart: a height every eight large pixels, 48 round the globe and 17 from pole to pole. */
export const CHART_W = 48;
export const CHART_H = 17;
const PITCH = 8 * TERRAN_SUB;

/** A stretch of traced shore: from (ax, ay) by (vx, vy), in 256ths of a large-chart pixel; `span` its whole length,
 *  `start` how far along its path it begins, `path` which path it is of. */
export interface ShoreSegment { ax: number; ay: number; vx: number; vy: number; span: number; start: number; path: number }
/** A shoreline path: its length in 256ths of a large pixel and the coast strips laid along it, each an equal share. */
export interface ShorePath { length: number; strips: string[] }
/** A drawing to place: its name, its middle on the 384 by 128 chart, its size in hundredths, whether it is mirrored,
 *  and the pigment keys it may be painted over (`.` among them means the cloud deck). */
export interface TerranPlacement { piece: string; x: number; y: number; scale: number; flip: boolean; fit: string }
export interface TerranPlan {
  seed: number;
  /** The opening meridian, in 384ths of a turn. */
  start: number;
  /** The land the world aims for, in hundredths of its surface. */
  cover: number;
  waterline: number;
  /** CHART_W by CHART_H heights above the waterline, row-major from the north-west, in 65536ths. */
  chart: Int32Array;
  paths: ShorePath[];
  segments: ShoreSegment[];
  placements: TerranPlacement[];
  /** Each pigment key's colour (0xRRGGBB). */
  colours: Map<string, number>;
}

export const TERRAN_SEA = 'abcdefgh';
export const TERRAN_LAND = 'ijklmnopqrstuvwxABCD';
export const TERRAN_DECK = '.IJKL';

const MASK = (1n << 64n) - 1n;
/** The terran kits' sequence of draws (SplitMix64): `below(n)` is the next whole number from 0 to n - 1. */
interface Dice { below(count: number): number; between(low: number, high: number): number; pick<T>(values: readonly T[]): T; shuffled<T>(values: readonly T[]): T[] }
function dice(seed: bigint): Dice {
  let state = seed & MASK;
  const below = (count: number): number => {
    state = (state + 0x9e3779b97f4a7c15n) & MASK;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
    return Number(((z ^ (z >> 31n)) * BigInt(count)) >> 64n);
  };
  const between = (low: number, high: number): number => low + below(high - low + 1);
  return {
    below, between,
    pick: (values) => values[below(values.length)] as (typeof values)[number],
    shuffled: (values) => {
      const all = [...values];
      for (let i = all.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [all[i], all[j]] = [all[j] as (typeof all)[number], all[i] as (typeof all)[number]];
      }
      return all;
    },
  };
}

/** floor(a / d) for d of 1 or more and a under 2^31 either side of 0. */
function floorDiv(a: number, d: number): number {
  return a >= 0 ? quotient(a, d) : 0 - quotient(d - 1 - a, d);
}
/** floor(a / d) for any whole numbers a and d, d not 0, a product too large for the above. */
function wideDiv(a: number, d: number): number {
  let [n, under] = d < 0 ? [BigInt(0 - a), BigInt(0 - d)] : [BigInt(a), BigInt(d)];
  const below = n < 0n;
  if (below) n = under - 1n - n;
  let bits = 0n;
  while (under << (bits + 1n) <= n) bits++;
  let q = 0n;
  for (let bit = bits; bit >= 0n; bit--) {
    if (under << bit > n) continue;
    n -= under << bit;
    q |= 1n << bit;
  }
  return Number(below ? -q : q);
}
/** floor(a / 2^bits) for a whole number a under 2^53 either side of 0. */
const shifted = (a: number, bits: number): number => Number(BigInt(a) >> BigInt(bits));
/** a over d to the nearest whole number, an exact half going to the even one; a is 0 or more, d 1 or more. */
function nearestEven(a: number, d: number): number {
  const whole = wideDiv(a, d);
  const twice = 2 * (a - whole * d);
  return twice > d || (twice === d && (whole & 1) === 1) ? whole + 1 : whole;
}
const wrapped = (a: number, n: number): number => ((a % n) + n) % n;
/** The whole root of n (0 or more, under 2^52): the largest r with r * r not past n. `most` is a whole number the
 *  root is known not to pass, where one is known: the search is the shorter for it. */
export function wholeRoot(n: number, most = 67108864): number {
  let [low, high] = [0, most];
  while (low < high) {
    const middle = low + ((high - low + 1) >> 1);
    if (middle * middle <= n) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Smooth seeded noise on the globe: a lattice nx round and ny from pole to pole (ny + 1 rows), longitude wrapped
 *  and the poles closed. Places and values count 65536ths. */
interface Field { (x: number, y: number): number }
function field(rng: Dice, nx: number, ny: number): Field {
  const rows: number[][] = [];
  for (let j = 0; j <= ny; j++) rows.push(Array.from({ length: nx }, () => floorDiv(rng.between(-1000, 1000) * Q, 1000)));
  const eased = (t: number): number => shifted(t * t * (3 * Q - 2 * t), 32);
  return (x, y) => {
    const across = wrapped(x, Q) * nx;
    const [i, a] = [across >> 16, eased(across & 0xffff)];
    const latitude = Math.min(Q, Math.max(0, y)) * ny;
    const j = Math.min(ny - 1, latitude >> 16);
    const b = eased(latitude - j * Q);
    const k = (i + 1) % nx;
    const [p, q] = [rows[j] ?? [], rows[j + 1] ?? []];
    const top = (p[i] ?? 0) + shifted(((p[k] ?? 0) - (p[i] ?? 0)) * a, 16);
    const bottom = (q[i] ?? 0) + shifted(((q[k] ?? 0) - (q[i] ?? 0)) * a, 16);
    return top + shifted((bottom - top) * b, 16);
  };
}
const percent = (value: number): number => floorDiv(value * Q, 100);

/** The world's height field and what its geography stream draws with it. */
interface World {
  start: number; cover: number; waterline: number; ice: [number, number]; inland: string[]; seasons: number; rare: boolean;
  elevation(x: number, y: number): number; biome: Field; biomeIndex(region: number, y: number): number;
}
function world(seed: number, biomes: readonly string[]): World {
  const r = dice(BigInt(seed));
  const start = r.below(TURN);
  const cover = r.between(28, 67);
  const lattice = (xs: [number, number], ys: [number, number]): Field => {
    const nx = r.between(xs[0], xs[1]);
    const ny = r.between(ys[0], ys[1]);
    return field(r, nx, ny);
  };
  const relief = lattice([4, 11], [3, 7]);
  const inlets = lattice([12, 24], [6, 13]);
  const warp = lattice([4, 9], [3, 6]);
  const biome = lattice([6, 14], [3, 7]);
  const grain = field(r, 31, 16);
  const bend = percent(r.between(3, 12));
  const breakup = percent(r.between(23, 69));
  r.between(8, 26); // The shelf's width: drawn in its turn, and read by no part of this plan.
  const ice: [number, number] = [percent(r.between(-16, 24)), percent(r.between(-16, 24))];
  const shuffled = r.shuffled(biomes);
  const inland = shuffled.slice(0, r.between(2, 4));
  const seasons = percent(r.between(-30, 35));
  const elevation = (x: number, y: number): number => {
    const w = warp(x, y);
    return relief(x + shifted(w * bend, 16), y + shifted(bend * inlets(x, y), 16))
      + shifted(breakup * inlets(x + floorDiv(w * 25, 1000), y), 16)
      + floorDiv(110 * grain(x, y), 1000);
  };
  // The waterline: the height at the middle of each cell of a 96 by 32 lattice, sorted; the one that leaves the
  // world its share of land.
  const heights: number[] = [];
  for (let y = 0; y < 32; y++) for (let x = 0; x < 96; x++) heights.push(elevation(quotient((2 * x + 1) * Q, 192), quotient((2 * y + 1) * Q, 64)));
  heights.sort((a, b) => a - b);
  const waterline = heights[quotient(3072 * (100 - cover), 100)] ?? 0;
  const rare = dice(BigInt(seed) ^ 0x339n).below(20) === 0;
  const biomeIndex = (region: number, y: number): number => {
    const wet = region + shifted(seasons * (Q - Math.abs(2 * y - Q)), 16);
    return Math.max(0, Math.min(inland.length - 1, wideDiv((100 * wet + 86 * Q) * inland.length, 172 * Q)));
  };
  return { start, cover, waterline, ice, inland, seasons, rare, elevation, biome, biomeIndex };
}

/** The height above the waterline at a place on the chart, in 256ths of a large pixel: the four chart heights about
 *  it, weighted by how near each is, the sum rounded down once. */
export function chartHeight(chart: Int32Array, x: number, y: number): number {
  const across = wrapped(x, ROUND);
  const [i, a] = [quotient(across, PITCH), across % PITCH];
  const down = Math.max(0, Math.min(128 * TERRAN_SUB, y));
  const j = Math.min(CHART_H - 2, quotient(down, PITCH));
  const b = down - j * PITCH;
  const k = (i + 1) % CHART_W;
  const at = (row: number, column: number): number => chart[row * CHART_W + column] ?? 0;
  return shifted(((PITCH - a) * at(j, i) + a * at(j, k)) * (PITCH - b) + ((PITCH - a) * at(j + 1, i) + a * at(j + 1, k)) * b, 22);
}

/** How many strips are laid along a path `length` 256ths of a large pixel long, each to be about `stretch` pixels:
 *  the one over the other to the nearest whole number, an exact half going to the even one, and one at least. */
export function stripsAlong(length: number, stretch: number): number {
  return Math.max(1, nearestEven(length, stretch * TERRAN_SUB));
}

/** The shore traced on the chart: a sign change on each edge of each cell is a crossing; crossings are joined in
 *  pairs within a cell, and followed from cell to cell into paths, those with an end first. */
function shore(chart: Int32Array, rng: Dice, coasts: readonly string[]): { paths: ShorePath[]; segments: ShoreSegment[] } {
  const at = (x: number, y: number): number => chart[y * CHART_W + x] ?? 0;
  const code = (x: number, y: number, axis: number): number => (x * 32 + y) * 2 + axis;
  const points = new Map<number, [number, number]>();
  const neighbours = new Map<number, number[]>();
  const joined = (a: number, b: number): void => { neighbours.set(a, [...(neighbours.get(a) ?? []), b]); };
  for (let y = 0; y < CHART_H - 1; y++) {
    for (let x = 0; x < CHART_W; x++) {
      const u = (x + 1) % CHART_W;
      const values = [at(x, y), at(u, y), at(u, y + 1), at(x, y + 1)];
      const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const;
      const keys = [code(x, y, 0), code(u, y, 1), code(x, y + 1, 0), code(x, y, 1)];
      let hits: number[] = [];
      for (let i = 0; i < 4; i++) {
        const [a, b] = [values[i] ?? 0, values[(i + 1) % 4] ?? 0];
        if ((a >= 0) === (b >= 0)) continue;
        const [[ax, ay], [bx, by]] = [corners[i] ?? [0, 0], corners[(i + 1) % 4] ?? [0, 0]];
        const key = keys[i] ?? 0;
        points.set(key, [wrapped(ax * PITCH + wideDiv((bx - ax) * PITCH * a, a - b), ROUND), ay * PITCH + wideDiv((by - ay) * PITCH * a, a - b)]);
        hits.push(key);
      }
      // A saddle: four crossings. They pair the other way when the cell's mean height is on the other side of the
      // waterline from its north-west corner.
      const sum = values.reduce((total, value) => total + value, 0);
      if (hits.length === 4 && (sum >= 0) !== ((values[0] ?? 0) >= 0)) hits = [...hits.slice(1), hits[0] ?? 0];
      for (let i = 0; i + 1 < hits.length; i += 2) {
        joined(hits[i] ?? 0, hits[i + 1] ?? 0);
        joined(hits[i + 1] ?? 0, hits[i] ?? 0);
      }
    }
  }
  const pool = rng.shuffled(coasts).slice(0, rng.between(3, 6));
  const order = [...neighbours.keys()].sort((a, b) => ((neighbours.get(a) ?? []).length - (neighbours.get(b) ?? []).length) || a - b);
  const used = new Set<number>();
  const paths: ShorePath[] = [];
  const segments: ShoreSegment[] = [];
  for (const first of order) {
    if (used.has(first)) continue;
    let [node, last, length] = [first, -1, 0];
    const chain: ShoreSegment[] = [];
    while (!used.has(node)) {
      used.add(node);
      const next = (neighbours.get(node) ?? []).find((other) => other !== last);
      if (next === undefined) break;
      const [[ax, ay], [bx, by]] = [points.get(node) ?? [0, 0], points.get(next) ?? [0, 0]];
      const [vx, vy] = [wrapped(bx - ax + (ROUND >> 1), ROUND) - (ROUND >> 1), by - ay];
      const span = wholeRoot(vx * vx + vy * vy);
      if (span !== 0) {
        chain.push({ ax, ay, vx, vy, span, start: length, path: paths.length });
        length += span;
      }
      [last, node] = [node, next];
    }
    const count = stripsAlong(length, rng.between(36, 55));
    const strips = Array.from({ length: count }, () => rng.pick(pool));
    // A path of no length keeps its draws and lays nothing.
    if (chain.length === 0) continue;
    paths.push({ length, strips });
    segments.push(...chain);
  }
  return { paths, segments };
}

/** The world's colours: nine ramps of four pigments, each a hue drawn for the world at a set saturation, brought to
 *  its own brightness by the eye's weights (2126, 7152 and 722 in 10,000); water held dark and land held light. */
function colours(seed: number): Map<string, number> {
  const rng = dice(BigInt(seed) ^ 0x146fb2n);
  const sea = rng.between(157, 233);
  const lands = [rng.between(12, 38), rng.between(37, 67), rng.between(63, 98), rng.between(96, 143), rng.between(330, 382)];
  const land = rng.pick(lands);
  const shelf = sea - rng.between(9, 36);
  const rocks = [rng.between(17, 43), rng.between(291, 337), land - 21];
  const rock = rng.pick(rocks);
  const low = rng.between(-10, 10);
  const high = rng.between(-6, 8);
  const canopy = land + rng.between(19, 52);
  const sand = rng.between(12, 54);
  const cloud = rng.between(199, 229);
  const ramps: readonly (readonly [string, number, number, readonly number[]])[] = [
    ['abcd', sea, 49, [52 + low, 65 + low, 78 + low, 87 + low]],
    ['efgh', shelf, 50, [71 + low, 84 + low, 95 + low, 103 + low]],
    ['ijkl', land, 35, [143 + high, 168 + high, 191 + high, 213 + high]],
    ['mnop', canopy, 42, [133 + high, 145 + high, 158 + high, 175 + high]],
    ['qrst', rock, 26, [131 + high, 149 + high, 179 + high, 221 + high]],
    ['uvwx', sand, 55, [143 + high, 166 + high, 194 + high, 218 + high]],
    ['ABCD', land + 21, 24, [138 + high, 158 + high, 179 + high, 202 + high]],
    ['EFGH', sea - 10, 30, [141, 175, 204, 231]],
    ['IJKL', cloud, 36, [138, 175, 210, 241]],
  ];
  const table = new Map<string, number>();
  const FULL = 12000 * 10000;
  for (const [keys, hue, sat, values] of ramps) {
    for (let step = 0; step < 4; step++) {
      const key = keys[step] ?? '';
      const turned = wrapped(hue + ([9, 4, -2, -8][step] ?? 0), 360);
      const [sector, offset] = [quotient(turned, 60), turned % 60];
      const [most, least] = [6000 + 60 * sat, 6000 - 60 * sat];
      const mid = least + 2 * sat * ((sector & 1) === 1 ? 60 - offset : offset);
      const rgb = [[most, mid, least], [mid, most, least], [least, most, mid], [least, mid, most], [mid, least, most], [most, least, mid]][sector] ?? [0, 0, 0];
      const lum = (rgb[0] ?? 0) * 2126 + (rgb[1] ?? 0) * 7152 + (rgb[2] ?? 0) * 722;
      const target = TERRAN_SEA.includes(key) ? Math.min(101, values[step] ?? 0) : Math.max(133, values[step] ?? 0);
      const channels = rgb.map((c) => (target * FULL < lum * 255
        ? nearestEven(c * target * 10000, lum)
        : nearestEven(255 * (FULL - lum) - (12000 - c) * (255 - target) * 10000, FULL - lum)));
      table.set(key, ((channels[0] ?? 0) << 16) | ((channels[1] ?? 0) << 8) | (channels[2] ?? 0));
    }
  }
  return table;
}

/**
 * A living world's plan from its seed (a whole number, read as 32 bits) and its kit's tables, by the kit's rules in
 * the kit's order of draws: every draw the rules take is taken, also for a candidate that loses its choice.
 */
export function terranPlan(seed: number, kit: PlanetKit): TerranPlan {
  if (kit.type !== 'terran') throw new Error(`a living world is planned from a terran kit, not a ${kit.type} kit`);
  const key = seed >>> 0;
  const list = (name: string, least = 1): readonly string[] => kitTable(kit, name, least);
  const [biomes, terrain, marine, weather] = [list('biomes', 5), list('terrain', 5), list('marine', 3), list('weather', 5)];
  const [rareOf, chain, poles] = [list('rare', 2), list('chain', 2), list('poles', 2)];
  const [coasts, ridges, storms, fronts, floors, offshore] = [list('coasts', 6), list('ridges', 4), list('storms'), list('fronts'), list('sea-floor'), list('offshore')];
  const made = world(key, biomes);
  const at = (x: number, y: number): number => made.elevation(wideDiv(x * Q, TURN), wideDiv(y * Q, 128));

  // The chart the coast is traced on, and the shore.
  const chart = new Int32Array(CHART_W * CHART_H);
  for (let y = 0; y < CHART_H; y++) for (let x = 0; x < CHART_W; x++) chart[y * CHART_W + x] = made.elevation(quotient(x * Q, CHART_W), quotient(y * Q, CHART_H - 1)) - made.waterline;
  const traced = shore(chart, dice(BigInt(key) ^ 0x434f415354n), coasts);

  // The drawings the height field's own streams place: terrain and offshore pieces at the highest and lowest of 16
  // sites a sector, island chains in a sector that is mostly water, cloud, and one world in twenty's rare landmark.
  // Here and in the ordered list below, of candidates exactly as good the first drawn is kept.
  type Inherited = TerranPlacement & { sort: 'land' | 'sea' | 'cloud' };
  const inherited: Inherited[] = [];
  const r = dice(BigInt(key) ^ 0x575247n);
  const selected = r.shuffled(terrain).slice(0, r.between(2, 5));
  const outer = r.shuffled(marine).slice(0, r.between(1, 3));
  const groups: readonly (readonly [readonly string[], number, 'land' | 'sea'])[] = [[selected, r.between(5, 14), 'land'], [outer, r.between(3, 9), 'sea']];
  for (const [pool, count, sort] of groups) {
    const phase = r.below(TURN);
    for (let i = 0; i < count; i++) {
      let [bx, by, best] = [0, 0, 0];
      for (let n = 0; n < 16; n++) {
        const x = (phase + quotient((100 * i + r.between(16, 84)) * TURN, 100 * count)) % TURN;
        const y = r.between(18, 110);
        const score = sort === 'land' ? at(x, y) : 0 - at(x, y);
        if (n === 0 || score > best) [bx, by, best] = [x, y, score];
      }
      const piece = r.pick(pool);
      inherited.push({ piece, x: bx, y: by, scale: r.between(64, 155), flip: r.below(2) === 1, fit: sort === 'land' ? TERRAN_LAND : TERRAN_SEA, sort });
    }
  }
  const ocean = dice(BigInt(key) ^ 0x434159n);
  const offset = ocean.below(TURN);
  for (let sector = 0; sector < 4; sector++) {
    const cx = offset + 96 * sector;
    const water: [number, number][] = [];
    for (const dx of [-32, -16, 0, 16, 32]) for (const y of [30, 48, 64, 80, 98]) if (at(cx + dx, y) < made.waterline) water.push([cx + dx, y]);
    if (water.length < 17) continue;
    const [x, y] = water[ocean.below(water.length)] ?? [0, 0];
    const slope = ocean.pick([-1, 1]);
    const island = ocean.pick(chain);
    const count = ocean.between(2, 4);
    for (let j = 0; j < count; j++) {
      const px = x + j * ocean.between(10, 16);
      const py = y + slope * j * ocean.between(4, 7);
      inherited.push({ piece: island, x: px, y: py, scale: ocean.between(60, 108), flip: ocean.below(2) === 1, fit: TERRAN_SEA, sort: 'sea' });
    }
  }
  const cloudTypes = r.shuffled(weather);
  const clouds = r.between(0, 5);
  const cloudPhase = r.below(TURN);
  for (let i = 0; i < clouds; i++) {
    const x = (cloudPhase + floorDiv((100 * i + r.between(-22, 22)) * TURN, 100 * clouds) + TURN) % TURN;
    inherited.push({ piece: cloudTypes[i] ?? '', x, y: r.between(14, 108), scale: r.between(70, 150), flip: r.below(2) === 1, fit: TERRAN_DECK, sort: 'cloud' });
  }
  let landmark: TerranPlacement | undefined;
  if (made.rare) {
    const piece = r.pick(rareOf);
    const dry = piece === rareOf[0];
    const x0 = made.start + r.between(-20, 20);
    let [bx, by, best] = [0, 0, 0];
    for (let n = 0; n < 24; n++) {
      const x = x0 + r.between(-12, 12);
      const y = r.between(36, 91);
      const score = dry ? at(x, y) : 0 - at(x, y);
      if (n === 0 || score > best) [bx, by, best] = [x, y, score];
    }
    landmark = { piece, x: bx, y: by, scale: r.between(170, 205), flip: r.below(2) === 1, fit: dry ? TERRAN_LAND : TERRAN_SEA };
  }

  // The ordered list: sea floor, regions, the inherited terrain and islands, relief, offshore features, the rare
  // landmark, the poles, the weather. Each group of sites draws its phase, then 28 candidates a site.
  const rng = dice(BigInt(key) ^ 0x504945434553n);
  const placements: TerranPlacement[] = [];
  const sited = (count: number, inland: boolean, each: (x: number, y: number, index: number) => void): void => {
    const phase = rng.below(TURN);
    for (let n = 0; n < count; n++) {
      let [bx, by, best] = [0, 0, 0];
      for (let c = 0; c < 28; c++) {
        const x = (phase + quotient(TURN * (100 * n + rng.between(12, 88)), 100 * count)) % TURN;
        const y = rng.between(22, 106);
        const height = chartHeight(chart, x * TERRAN_SUB, y * TERRAN_SUB);
        const score = inland ? height : 0 - height;
        if (c === 0 || score > best) [bx, by, best] = [x, y, score];
      }
      each(bx, by, n);
    }
  };
  const place = (piece: string, x: number, y: number, low: number, high: number, fit: string, mirror = true): void => {
    const scale = rng.between(low, high);
    placements.push({ piece, x, y, scale, flip: mirror ? rng.below(2) === 1 : false, fit });
  };
  sited(rng.between(6, 11), false, (x, y) => place(rng.pick(floors), x, y, 82, 148, 'a'));
  sited(rng.between(10, 17), true, (x, y) => {
    const region = made.biome(wideDiv(x * Q, TURN), wideDiv(y * Q, 128));
    const biome = made.inland[made.biomeIndex(region, wideDiv(y * Q, 128))] ?? '';
    place(kitTable(kit, `region/${biome}`)[0] ?? '', x, y, 85, 145, 'j');
  });
  for (const { sort, ...placement } of inherited) if (sort !== 'cloud') placements.push(placement);
  const kept = rng.shuffled(ridges).slice(0, rng.between(2, 4));
  sited(rng.between(5, 9), true, (x, y) => place(rng.pick(kept), x, y, 85, 141, TERRAN_LAND, false));
  sited(rng.between(3, 6), false, (x, y) => place(rng.pick(offshore), x, y, 82, 139, TERRAN_SEA));
  if (landmark !== undefined) placements.push(landmark);
  for (let i = 0; i < 2; i++) {
    const reach = made.ice[i] ?? 0;
    if (reach <= 0) continue;
    const x = rng.below(TURN);
    const edge = shifted(reach * 58, 16) - 4;
    placements.push({ piece: poles[i] ?? '', x, y: i === 0 ? edge : 128 - edge, scale: 100, flip: false, fit: TERRAN_LAND + TERRAN_SEA });
  }
  const count = rng.between(2, 6);
  const stormCount = rng.pick([0, 1, 1, 1, 2]);
  sited(count, false, (x, y, index) => place(rng.pick(index < stormCount ? storms : fronts), x, y, 78, 125, TERRAN_DECK, false));

  return { seed: key, start: made.start, cover: made.cover, waterline: made.waterline, chart, paths: traced.paths, segments: traced.segments, placements, colours: colours(key) };
}
