/* A living world's maps: the terran kit's drawings laid by the world's plan into a surface and a cloud deck, as the
   kit's rules lay them. The shore's strips are painted along its traced paths, each pixel reading the strip of the
   nearest stretch of shore at its depth off the shore; the plan's drawings are stamped in order, each only over the
   pigments it may cover; empty basins and plains are surveyed and given a drawing; and each map is finished so
   that every pixel sits in a 2 by 2 square of its own pigment. Whole numbers throughout. */
import { kitGrid, kitTable, type KitGrid, type PlanetKit } from './planet-kit';
import { quotient } from './planet-noise';
import { TERRAN_SEA, TERRAN_SUB, chartHeight, wholeRoot, type TerranPlan } from './planet-terran-plan';

/** A world's two maps, w by h pigments each, row-major from the north-west: a pigment is its key's place among the
 *  kit's keys, and 0 is clear (the cloud deck's open sky). */
export interface TerranMaps { w: number; h: number; surface: Uint8Array; clouds: Uint8Array }

const TURN = 384;
const MASK = (1n << 64n) - 1n;
/** How far from a shore its strips reach, in large-chart pixels. */
const REACH = 20;

/** The terran kits' sequence of draws, for the two surveys' own streams. */
function dice(seed: bigint): { below(count: number): number; between(low: number, high: number): number } {
  let state = seed & MASK;
  const below = (count: number): number => {
    state = (state + 0x9e3779b97f4a7c15n) & MASK;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
    return Number(((z ^ (z >> 31n)) * BigInt(count)) >> 64n);
  };
  return { below, between: (low, high) => low + below(high - low + 1) };
}
/** floor(a / d) for d of 1 or more and a under 2^31 either side of 0. */
const floorDiv = (a: number, d: number): number => (a >= 0 ? quotient(a, d) : 0 - quotient(d - 1 - a, d));
/** The powers of two a double holds as a count, and (while a division runs) the divisor times each. */
const POWERS = new Float64Array(53);
for (let i = 0, power = 1; i < 53; i++, power += power) POWERS[i] = power;
const STEPS = new Float64Array(53);
/** floor(a / d) by shift and subtract, for a whole number a of 0 or more under 2^53 and d of 1 or more: whole
 *  numbers a double holds exactly, doubled, subtracted and compared, never divided. */
function wideDiv(a: number, d: number): number {
  let top = 0;
  STEPS[0] = d;
  while (2 * (STEPS[top] ?? 0) <= a) { STEPS[top + 1] = 2 * (STEPS[top] ?? 0); top++; }
  let [rest, q] = [a, 0];
  for (let bit = top; bit >= 0; bit--) {
    const step = STEPS[bit] ?? 0;
    if (step > rest) continue;
    rest -= step;
    q += POWERS[bit] ?? 0;
  }
  return q;
}
/** a over d to the nearest whole number, an exact half going to the even one; d is 1 or more, a under 2^31. */
function nearestEven(a: number, d: number): number {
  const whole = floorDiv(a, d);
  const twice = 2 * (a - whole * d);
  return twice > d || (twice === d && (whole & 1) === 1) ? whole + 1 : whole;
}
const wrapped = (a: number, n: number): number => ((a % n) + n) % n;

/** The pigments of a set of keys, as a mark a pigment: marks[v] is 1 when the key of value v is in the set. */
function marks(kit: PlanetKit, keys: string): Uint8Array {
  const set = new Uint8Array(kit.keys.length);
  for (const key of keys) {
    const value = kit.keys.indexOf(key);
    if (value < 0) throw new Error(`the terran kit has no pigment "${key}"`);
    set[value] = 1;
  }
  return set;
}

/**
 * A drawing stamped on a map w by h: its size is its own times `scale` hundredths, each way to the nearest pixel (a
 * half to the even one) and 1 at least; its middle is (cx, cy) on the 384 by 128 chart; each pixel of it reads the
 * drawing at its own middle; it wraps east and west, is clipped at the poles, skips the drawing's clear pixels, and
 * covers only the pigments marked in `fit`.
 */
function stamp(grid: Uint8Array, w: number, h: number, drawing: KitGrid, cx: number, cy: number, scale: number, flip: boolean, fit: Uint8Array): void {
  const [tw, th] = [Math.max(1, nearestEven(drawing.w * scale, 100)), Math.max(1, nearestEven(drawing.h * scale, 100))];
  const [ox, oy] = [nearestEven(cx * w - 192 * tw, TURN), nearestEven(cy * h - 64 * th, 128)];
  for (let v = 0; v < th; v++) {
    const y = oy + v;
    if (y < 0 || y >= h) continue;
    const row = quotient((2 * v + 1) * drawing.h, 2 * th);
    for (let u = 0; u < tw; u++) {
      const column = quotient((2 * u + 1) * drawing.w, 2 * tw);
      const ink = drawing.values[row * drawing.w + (flip ? drawing.w - 1 - column : column)] ?? 0;
      const at = y * w + wrapped(ox + u, w);
      if (ink !== 0 && fit[grid[at] ?? 0] === 1) grid[at] = ink;
    }
  }
}

/** The shore painted: open sea and open plain by the sign of the chart's height at each pixel's middle, and within
 *  REACH of a traced stretch of shore the coast strip of the nearest stretch (the first of them on a tie), read at
 *  the pixel's depth off the shore and its place along the path. */
function shorePainted(plan: TerranPlan, kit: PlanetKit, width: number): Uint8Array {
  const cell = width === TURN ? 8 : 4;
  const [w, h] = [48 * cell, 16 * cell];
  const pitch = quotient(8 * TERRAN_SUB, cell);
  const [sea, land] = [kit.keys.indexOf('a'), kit.keys.indexOf('j')];
  const middle = (i: number): number => i * pitch + (pitch >> 1);
  const water = new Uint8Array(w * h);
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      water[y * w + x] = chartHeight(plan.chart, middle(x), middle(y)) < 0 ? 1 : 0;
      grid[y * w + x] = water[y * w + x] === 1 ? sea : land;
    }
  }
  const reach = REACH * TERRAN_SUB;
  const best = new Float64Array(w * h).fill(reach * reach);
  const strips = plan.paths.map((path) => path.strips.map((name) => kitGrid(kit, width, name)));
  for (const segment of plan.segments) {
    const { ax, ay, vx, vy, span, start } = segment;
    const path = plan.paths[segment.path];
    const drawn = strips[segment.path] ?? [];
    if (path === undefined || drawn.length === 0) continue;
    const norm = vx * vx + vy * vy;
    const left = floorDiv(Math.min(ax, ax + vx) - reach, pitch);
    const right = 0 - floorDiv(0 - (Math.max(ax, ax + vx) + reach), pitch);
    const top = Math.max(0, floorDiv(Math.min(ay, ay + vy) - reach, pitch));
    const bottom = Math.min(h, 0 - floorDiv(0 - (Math.max(ay, ay + vy) + reach), pitch));
    for (let y = top; y < bottom; y++) {
      const dy = middle(y) - ay;
      for (let i = left; i < right; i++) {
        const at = y * w + wrapped(i, w);
        const dx = middle(i) - ax;
        const dot = dx * vx + dy * vy;
        const far = best[at] ?? 0;
        // How far the pixel is from the stretch, squared: from its nearer end past either end, else the square of
        // its offset across the stretch over the stretch's own square, rounded down.
        let [d2, along] = [0, 0];
        if (dot <= 0) d2 = dx * dx + dy * dy;
        else if (dot >= norm) [d2, along] = [(dx - vx) * (dx - vx) + (dy - vy) * (dy - vy), span];
        else {
          const cross = dx * vy - dy * vx;
          // Rounded down it is at least `far` exactly when the square itself is at least far times the stretch's.
          if (cross * cross >= far * norm) continue;
          [d2, along] = [wideDiv(cross * cross, norm), wideDiv(dot * span, norm)];
        }
        if (d2 >= far) continue;
        best[at] = d2;
        const distance = wholeRoot(d2, reach);
        const depth = (water[at] === 1 ? distance : 0 - distance) * 100;
        const row = floorDiv((depth + REACH * 72 * TERRAN_SUB) * cell, 8 * 72 * TERRAN_SUB);
        if (row < 0) grid[at] = land;
        else if (row >= 6 * cell) grid[at] = sea;
        else {
          const placed = (start + along) * drawn.length;
          let slot = quotient(placed, path.length);
          let column = 3 * path.length + 42 * (placed - slot * path.length);
          // On the landward side the last columns of a strip belong to the next one.
          if (depth < 0 && column >= 44 * path.length) { slot++; column -= 42 * path.length; }
          const strip = drawn[slot % drawn.length];
          const from = wideDiv(column * cell, 8 * path.length);
          if (strip === undefined || row >= strip.h || from >= strip.w) throw new Error(`the coast strip ${strip?.name ?? ''} of tier ${width} is ${strip?.w ?? 0} by ${strip?.h ?? 0}: a strip is ${quotient(45 * cell + 7, 8)} by ${6 * cell} or more`);
          grid[at] = strip.values[row * strip.w + from] ?? 0;
        }
      }
    }
  }
  return grid;
}

/** Each of the four quarters of the globe is surveyed for open sea, and where a wide basin is found a drowned spur
 *  is laid in it: the draws are taken for every quarter, basin or none. */
function basinsFilled(surface: Uint8Array, w: number, h: number, plan: TerranPlan, kit: PlanetKit, width: number): void {
  const pitch = width === TURN ? 4 : 2;
  const rng = dice(BigInt(plan.seed) ^ 0x53505552n);
  const phase = rng.below(96);
  const [sea, water] = [kit.keys.indexOf('a'), marks(kit, TERRAN_SEA)];
  const spur = kitGrid(kit, width, kitTable(kit, 'basin')[0] ?? '');
  for (let sector = 0; sector < 4; sector++) {
    let [room, bx, by] = [-1, 0, 0];
    for (let y = 6; y < 27; y += 2) {
      for (let i = 0; i < 24; i += 2) {
        const x = (phase + sector * 24 + i) % 96;
        let open = 0;
        for (let dy = -4; dy <= 4; dy += 2) for (let dx = -6; dx <= 6; dx += 2) if (surface[(y + dy) * pitch * w + wrapped(x + dx, 96) * pitch] === sea) open++;
        if (open > room) [room, bx, by] = [open, x, y];
      }
    }
    const scale = rng.between(88, 128);
    const flip = rng.below(2) === 1;
    if (room >= 30) stamp(surface, w, h, spur, bx * 4, by * 4, scale, flip, water);
  }
}

/** The lattice cells within r of a cell and farther than r - 1, in the kit's order: west to east, north to south. */
const RINGS: readonly (readonly (readonly [number, number])[])[] = [0, 1, 2, 3, 4, 5].map((r) => {
  const ring: [number, number][] = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (r > 0 && (r - 1) * (r - 1) < dx * dx + dy * dy && dx * dx + dy * dy <= r * r) ring.push([dx, dy]);
  return ring;
});

/** Eight sectors of longitude, three belts of latitude each, in a shuffled order: in each the widest round of open
 *  plain is found and given a drawing. The draws are taken for every sector and belt, room or none. */
function plainsFilled(surface: Uint8Array, w: number, h: number, plan: TerranPlan, kit: PlanetKit, width: number): void {
  const pitch = width === TURN ? 4 : 2;
  const rng = dice(BigInt(plan.seed) ^ 0x44454c5441n);
  const [plain, onPlain] = [kit.keys.indexOf('j'), marks(kit, 'j')];
  const pieces = kitTable(kit, 'plains');
  const open = (x: number, y: number): number => (surface[(y * pitch + (pitch >> 1)) * w + x * pitch + (pitch >> 1)] === plain ? 1 : 0);
  const vacant = new Uint8Array(96 * 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 96; x++) vacant[y * 96 + x] = open(x, y);
  const shuffled = (count: number): number[] => {
    const all = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = rng.below(i + 1);
      [all[i], all[j]] = [all[j] ?? 0, all[i] ?? 0];
    }
    return all;
  };
  const phase = rng.below(96);
  for (const sector of shuffled(8)) {
    for (const belt of shuffled(3)) {
      let [radius, bx, by] = [-1, 0, 0];
      for (let y = 3 + 9 * belt; y < Math.min(30, 12 + 9 * belt); y++) {
        for (let i = 0; i < 12; i++) {
          const x = (phase + sector * 12 + i) % 96;
          if (vacant[y * 96 + x] !== 1) continue;
          let clear = 0;
          for (let r = 1; r < 6; r++) {
            if (y - r < 0 || y + r >= 32 || !(RINGS[r] ?? []).every(([dx, dy]) => vacant[(y + dy) * 96 + wrapped(x + dx, 96)] === 1)) break;
            clear = r;
          }
          if (clear > radius) [radius, bx, by] = [clear, x, y];
        }
      }
      const piece = pieces[rng.below(pieces.length)] ?? '';
      const scale = rng.between(78, 123);
      const flip = rng.below(2) === 1;
      if (radius < 1) continue;
      stamp(surface, w, h, kitGrid(kit, width, piece), 4 * bx + 2, 4 * by + 2, scale, flip, onPlain);
      for (let dy = -4; dy <= 4; dy++) {
        if (by + dy < 0 || by + dy >= 32) continue;
        for (let dx = -9; dx <= 9; dx++) vacant[(by + dy) * 96 + wrapped(bx + dx, 96)] = open(wrapped(bx + dx, 96), by + dy);
      }
    }
  }
}

/**
 * A map finished by the kit's rule so that every pixel sits in a 2 by 2 square of its own pigment. Each 2 by 2 tile
 * from the north-west corner first takes its most common pigment (the first of them in reading order on a tie).
 * Then, pixel by pixel in reading order, the drawn pigment is put back where it stands in a solid 2 by 2 square and
 * every pixel of the pigment it displaces, about it, still stands in one. Squares may lie across the seam.
 */
export function squaresFinished(source: Uint8Array, w: number, h: number): Uint8Array {
  if (source.length !== w * h || (w & 1) === 1 || (h & 1) === 1) throw new Error(`a map finished in 2 by 2 squares is an even number of pixels each way, not ${w} by ${h}`);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const inks = [source[y * w + x] ?? 0, source[y * w + x + 1] ?? 0, source[(y + 1) * w + x] ?? 0, source[(y + 1) * w + x + 1] ?? 0];
      let [winner, most] = [inks[0] ?? 0, 0];
      for (const ink of inks) {
        const count = inks.filter((other) => other === ink).length;
        if (count > most) [winner, most] = [ink, count];
      }
      out[y * w + x] = out[y * w + x + 1] = out[(y + 1) * w + x] = out[(y + 1) * w + x + 1] = winner;
    }
  }
  const held = (x: number, y: number): boolean => {
    const ink = out[y * w + x];
    const [west, east] = [wrapped(x - 1, w), (x + 1) % w];
    for (const j of [y - 1, y + 1]) {
      if (j < 0 || j >= h || out[j * w + x] !== ink) continue;
      if ((out[y * w + west] === ink && out[j * w + west] === ink) || (out[y * w + east] === ink && out[j * w + east] === ink)) return true;
    }
    return false;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [drawn, old] = [source[y * w + x] ?? 0, out[y * w + x] ?? 0];
      if (drawn === old) continue;
      out[y * w + x] = drawn;
      let keeps = held(x, y);
      for (let j = Math.max(0, y - 1); keeps && j <= Math.min(h - 1, y + 1); j++) {
        for (const i of [wrapped(x - 1, w), x, (x + 1) % w]) if (out[j * w + i] === old && !held(i, j)) keeps = false;
      }
      if (!keeps) out[y * w + x] = old;
    }
  }
  return out;
}

/**
 * A living world's two maps as its drawings are laid, before the finish: the shore, the plan's drawings in order
 * (those for the deck on the deck), then the basin and plain surveys. 384 by 128 or 192 by 64.
 */
export function terranLaid(plan: TerranPlan, kit: PlanetKit, width: number): TerranMaps {
  if (kit.type !== 'terran') throw new Error(`a living world is composed from a terran kit, not a ${kit.type} kit`);
  if (width !== TURN && width !== TURN >> 1) throw new Error(`a terran map is ${TURN} or ${TURN >> 1} wide, not ${width}`);
  const [w, h] = [width, quotient(width, 3)];
  const surface = shorePainted(plan, kit, width);
  const clouds = new Uint8Array(w * h);
  for (const placed of plan.placements) {
    stamp(placed.fit.includes('.') ? clouds : surface, w, h, kitGrid(kit, width, placed.piece), placed.x, placed.y, placed.scale, placed.flip, marks(kit, placed.fit));
  }
  basinsFilled(surface, w, h, plan, kit, width);
  plainsFilled(surface, w, h, plan, kit, width);
  return { w, h, surface, clouds };
}

/**
 * A living world's finished surface and cloud deck from its plan and its kit: its drawings laid, and each map
 * finished so that every pixel sits in a 2 by 2 square of its own pigment, a square across the seam counted. So
 * nothing is one pixel wide or tall, and neither map flickers as its globe turns. Every pixel of the surface holds
 * a pigment; the deck is clear wherever the plan has laid no cloud.
 */
export function terranMaps(plan: TerranPlan, kit: PlanetKit, width: number): TerranMaps {
  const laid = terranLaid(plan, kit, width);
  return { w: laid.w, h: laid.h, surface: squaresFinished(laid.surface, laid.w, laid.h), clouds: squaresFinished(laid.clouds, laid.w, laid.h) };
}

/** The colour (0xRRGGBB) of each pigment of a world, in the order of the kit's keys after clear: the colours a
 *  globe's layer draws a map's values in. */
export function terranColours(plan: TerranPlan, kit: PlanetKit): number[] {
  return [...kit.keys.slice(1)].map((key) => {
    const colour = plan.colours.get(key);
    if (colour === undefined) throw new Error(`the world of seed ${plan.seed} has no colour for the pigment "${key}"`);
    return colour;
  });
}
