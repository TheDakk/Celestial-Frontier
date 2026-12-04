/* The terran composer's laying arithmetic, held against the kit's rules ("Trace the coast" steps 4 and 5, "Place the
   drawings", "Finish empty water and plains") written out a second time here, plainly: ordinary division rounded
   down, one statement a step, nothing shared with the composer. First cell for cell on the plans of seeds, then on
   plans made by hand that stand on each edge of a rule, where what the map must hold is also said outright. The
   test kit is made in code, so nothing here is an artist's work. */
import { describe, expect, it } from 'vitest';
import { parsePlanetKit, terranLaid, terranPlan, type PlanetKit, type ShoreSegment, type TerranPlacement, type TerranPlan } from '../src/index';
import { testTerranKitText } from './planet-terran-support';
import { worldSweepBudget } from '../../../tests/support/budget';

// A world-sweep file: it lays a hundred living worlds twice over, by the composer and by the kit's rule written out in plain division. Its tests take the world-sweep budget, for the reason written at WORLD_SWEEP_BUDGET_MS.
worldSweepBudget();

const SUB = 256;
const SEA = 'abcdefgh';
/** floor(a / d) by ordinary division, under 0 as over it: exact while a is a whole number a double holds exactly. */
const floor = (a: number, d: number): number => {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(d) || d <= 0) throw new Error(`the rule divides whole numbers a double holds, not ${a} by ${d}`);
  return Math.floor(a / d);
};
/** a over d to the nearest whole number, an exact half to the even one. */
const nearest = (a: number, d: number): number => {
  const whole = floor(a, d);
  const rest = a - whole * d;
  return whole + (2 * rest > d || (2 * rest === d && whole % 2 !== 0) ? 1 : 0);
};
const mod = (a: number, n: number): number => ((a % n) + n) % n;
/** The kit's draws (SplitMix64, a bounded draw by the high half of a product), written here on their own. */
function draws(seed: bigint): { below(count: number): number; between(low: number, high: number): number; shuffled(count: number): number[] } {
  const M = (1n << 64n) - 1n;
  let state = seed & M;
  const below = (count: number): number => {
    state = (state + 0x9e3779b97f4a7c15n) & M;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
    return Number(((z ^ (z >> 31n)) * BigInt(count)) >> 64n);
  };
  return {
    below,
    between: (low, high) => low + below(high - low + 1),
    shuffled: (count) => {
      const all = Array.from({ length: count }, (_, i) => i);
      for (let i = count - 1; i > 0; i--) { const j = below(i + 1); [all[i], all[j]] = [all[j]!, all[i]!]; }
      return all;
    },
  };
}

/** The kit's rule: a world's surface and deck as its drawings are laid, before the finish. */
function ruleLaid(plan: TerranPlan, kit: PlanetKit, width: number): { surface: Uint8Array; clouds: Uint8Array } {
  const cell = width / 48;
  const [w, h] = [48 * cell, 16 * cell];
  const tier = kit.tiers.get(width)!;
  const ink = (key: string): number => kit.keys.indexOf(key);
  const surface: number[][] = [];
  const deck: number[][] = Array.from({ length: h }, () => new Array<number>(w).fill(0));

  // Coast, step 4: the height at a pixel's middle is the four chart heights about it, weighted in 2,048ths of the
  // chart's interval each way, the sum rounded down once. Under 0 is open sea `a`, else meadow `j`.
  const P = 8 * SUB;
  const heightAt = (x: number, y: number): bigint => {
    const [i, a] = [floor(mod(x, 384 * SUB), P), mod(x, 384 * SUB) % P];
    const down = Math.max(0, Math.min(128 * SUB, y));
    const j = Math.min(15, floor(down, P));
    const b = down - j * P;
    const at = (row: number, column: number): bigint => BigInt(plan.chart[row * 48 + (column % 48)]!);
    const sum = (BigInt(P - a) * at(j, i) + BigInt(a) * at(j, i + 1)) * BigInt(P - b) + (BigInt(P - a) * at(j + 1, i) + BigInt(a) * at(j + 1, i + 1)) * BigInt(b);
    // Rounded down, also under 0.
    return sum >= 0n ? sum / BigInt(P * P) : -((-sum + BigInt(P * P) - 1n) / BigInt(P * P));
  };
  const pitch = P / cell;
  const middle = (i: number): number => i * pitch + pitch / 2;
  const water: boolean[][] = [];
  for (let y = 0; y < h; y++) {
    water.push(Array.from({ length: w }, (_, x) => heightAt(middle(x), middle(y)) < 0n));
    surface.push(water[y]!.map((wet) => (wet ? ink('a') : ink('j'))));
  }
  // Within 20 pixels of a path a pixel reads the strip of the closest stretch, the earlier on equal squares.
  const reach = 20 * SUB;
  const best: number[][] = Array.from({ length: h }, () => new Array<number>(w).fill(reach * reach));
  for (const s of plan.segments) {
    const { length, strips } = plan.paths[s.path]!;
    const norm = s.vx * s.vx + s.vy * s.vy;
    // Every pixel whose middle may lie within the reach of the stretch.
    const left = floor(Math.min(s.ax, s.ax + s.vx) - reach, pitch);
    const right = -floor(-(Math.max(s.ax, s.ax + s.vx) + reach), pitch);
    const top = Math.max(0, floor(Math.min(s.ay, s.ay + s.vy) - reach, pitch));
    const bottom = Math.min(h, -floor(-(Math.max(s.ay, s.ay + s.vy) + reach), pitch));
    for (let y = top; y < bottom; y++) {
      for (let i = left; i < right; i++) {
        const x = mod(i, w);
        const [dx, dy] = [middle(i) - s.ax, middle(y) - s.ay];
        const dot = dx * s.vx + dy * s.vy;
        let [d2, along] = [0, 0];
        if (dot <= 0) d2 = dx * dx + dy * dy;
        else if (dot >= norm) [d2, along] = [(dx - s.vx) ** 2 + (dy - s.vy) ** 2, s.span];
        else {
          const cross = dx * s.vy - dy * s.vx;
          [d2, along] = [floor(cross * cross, norm), floor(dot * s.span, norm)];
        }
        if (d2 >= best[y]![x]!) continue;
        best[y]![x] = d2;
        // The whole root of the square, and the depth off the shore in hundredths, under 0 inland.
        let distance = Math.floor(Math.sqrt(d2));
        while (distance * distance > d2) distance--;
        while ((distance + 1) * (distance + 1) <= d2) distance++;
        const depth = (water[y]![x] ? distance : -distance) * 100;
        // Step 5: the strip's row is floor((depth + 20) cell / 8), depth in 72nds of a pixel's hundred.
        const row = floor((depth + 20 * 72 * SUB) * cell, 8 * 72 * SUB);
        if (row < 0) surface[y]![x] = ink('j');
        else if (row >= 6 * cell) surface[y]![x] = ink('a');
        else {
          const placed = (s.start + along) * strips.length;
          let slot = floor(placed, length);
          let column = 3 * length + 42 * (placed - slot * length);
          if (depth < 0 && column >= 44 * length) { slot += 1; column -= 42 * length; }
          const strip = tier.get(strips[slot % strips.length]!)!;
          surface[y]![x] = strip.values[row * strip.w + floor(column * cell, 8 * length)]!;
        }
      }
    }
  }

  // A stamp: its size is the drawing's times the scale's hundredths, to the nearest and 1 at least; its corner the
  // middle less half its size, to the nearest; each pixel reads the drawing at its own middle; reflected whole;
  // wrapped east and west, clipped north and south; clear skipped; laid only on a pigment of `fit`.
  const stamp = (grid: number[][], name: string, cx: number, cy: number, scale: number, flip: boolean, fit: string): void => {
    const drawing = tier.get(name)!;
    const [tw, th] = [Math.max(1, nearest(drawing.w * scale, 100)), Math.max(1, nearest(drawing.h * scale, 100))];
    const [ox, oy] = [nearest(cx * w - 192 * tw, 384), nearest(cy * h - 64 * th, 128)];
    const on = new Set([...fit].map(ink));
    for (let v = 0; v < th; v++) {
      const y = oy + v;
      if (y < 0 || y >= h) continue;
      for (let u = 0; u < tw; u++) {
        const column = floor((2 * u + 1) * drawing.w, 2 * tw);
        const drawn = drawing.values[floor((2 * v + 1) * drawing.h, 2 * th) * drawing.w + (flip ? drawing.w - 1 - column : column)]!;
        const x = mod(ox + u, w);
        if (drawn !== 0 && on.has(grid[y]![x]!)) grid[y]![x] = drawn;
      }
    }
  };
  for (const p of plan.placements) stamp(p.fit.includes('.') ? deck : surface, p.piece, p.x, p.y, p.scale, p.flip, p.fit);

  // Empty water: a lattice of 96 by 32; in each of four sectors the site (every second longitude, latitudes 6 to
  // 26 by twos) with the most open sea `a` among its 7 by 5 samples two apart, the first of the most; the scale
  // and the reflection are drawn for every sector; 30 samples or more of the 35 admit a drowned spur on water.
  const half = cell / 2;
  {
    const rng = draws(BigInt(plan.seed) ^ 0x53505552n);
    const phase = rng.below(96);
    for (let sector = 0; sector < 4; sector++) {
      let [room, bx, by] = [-1, 0, 0];
      for (let y = 6; y <= 26; y += 2) {
        for (let i = 0; i < 24; i += 2) {
          const x = (phase + sector * 24 + i) % 96;
          let open = 0;
          for (const dy of [-4, -2, 0, 2, 4]) for (const dx of [-6, -4, -2, 0, 2, 4, 6]) if (surface[(y + dy) * half]![mod(x + dx, 96) * half] === ink('a')) open += 1;
          if (open > room) [room, bx, by] = [open, x, y];
        }
      }
      const scale = rng.between(88, 128);
      const flip = rng.below(2) === 1;
      if (room >= 30) stamp(surface, kit.tables.get('basin')![0]!, bx * 4, by * 4, scale, flip, SEA);
    }
  }
  // Empty plains: the middles of the lattice's cells are sampled for `j`; eight sectors in a shuffled order, three
  // belts in each; at each vacant site the largest of the rounds 1 to 5 whose every cell is vacant, the first of
  // the largest; the piece, scale and reflection are drawn for every sector and belt; a round of 1 or more admits
  // the piece on `j`; then the samples within nine columns and four rows of it are taken afresh.
  {
    const rng = draws(BigInt(plan.seed) ^ 0x44454c5441n);
    const pieces = kit.tables.get('plains')!;
    const sample = (x: number, y: number): boolean => surface[y * half + half / 2]![x * half + half / 2] === ink('j');
    const vacant: boolean[][] = Array.from({ length: 32 }, (_, y) => Array.from({ length: 96 }, (_, x) => sample(x, y)));
    const round = (r: number): [number, number][] => {
      const cells: [number, number][] = [];
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if ((r - 1) ** 2 < dx * dx + dy * dy && dx * dx + dy * dy <= r * r) cells.push([dx, dy]);
      return cells;
    };
    const phase = rng.below(96);
    for (const sector of rng.shuffled(8)) {
      for (const belt of rng.shuffled(3)) {
        let [radius, bx, by] = [-1, 0, 0];
        for (let y = 3 + 9 * belt; y < Math.min(30, 12 + 9 * belt); y++) {
          for (let i = 0; i < 12; i++) {
            const x = (phase + sector * 12 + i) % 96;
            if (!vacant[y]![x]) continue;
            let clear = 0;
            for (let r = 1; r <= 5; r++) {
              if (y - r < 0 || y + r >= 32 || !round(r).every(([dx, dy]) => vacant[y + dy]![mod(x + dx, 96)])) break;
              clear = r;
            }
            if (clear > radius) [radius, bx, by] = [clear, x, y];
          }
        }
        const piece = pieces[rng.below(pieces.length)]!;
        const scale = rng.between(78, 123);
        const flip = rng.below(2) === 1;
        if (radius < 1) continue;
        stamp(surface, piece, 4 * bx + 2, 4 * by + 2, scale, flip, 'j');
        for (let dy = -4; dy <= 4; dy++) for (let dx = -9; dx <= 9; dx++) if (by + dy >= 0 && by + dy < 32) vacant[by + dy]![mod(bx + dx, 96)] = sample(mod(bx + dx, 96), by + dy);
      }
    }
  }
  return { surface: Uint8Array.from(surface.flat()), clouds: Uint8Array.from(deck.flat()) };
}

/** The test kit, with drawings added or drawn again: each given as its 384 tier's rows by a key a pixel, the 192
 *  tier's being every second pixel of every second row. */
function kitWith(drawings: Record<string, string[]>): PlanetKit {
  const lines = [testTerranKitText()];
  for (const width of [384, 192]) {
    lines.push(`tier ${width}`);
    for (const [name, rows] of Object.entries(drawings)) {
      const drawn = width === 384 ? rows : rows.filter((_, y) => y % 2 === 0).map((row) => [...row].filter((_, x) => x % 2 === 0).join(''));
      lines.push(`grid ${name} ${drawn[0]!.length} ${drawn.length}`, ...drawn);
    }
  }
  return parsePlanetKit(lines.join('\n'));
}
const drawn = (w: number, h: number, key: (x: number, y: number) => string): string[] => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => key(x, y)).join(''));

const KIT = parsePlanetKit(testTerranKitText());
const SIZES = [384, 192] as const;
/** A plan made by hand: a chart of one height a row, and the stretches, paths and drawings given. */
function made(rowHeight: (row: number) => number, parts: Partial<Pick<TerranPlan, 'paths' | 'segments' | 'placements' | 'seed'>> = {}): TerranPlan {
  const chart = new Int32Array(48 * 17);
  for (let row = 0; row < 17; row++) chart.fill(rowHeight(row), row * 48, row * 48 + 48);
  return { ...terranPlan(1, KIT), chart, paths: [], segments: [], placements: [], ...parts };
}
/** A level path of shore from x pixels east for `long` pixels, at y 256ths of a pixel south: stretches of eight
 *  pixels or fewer, as a traced shore's are (each lies in one cell of the chart). */
const level = (x: number, long: number, y256: number, path: number): ShoreSegment[] => {
  const stretches: ShoreSegment[] = [];
  for (let from = 0; from < long; from += 8) stretches.push({ ax: (x + from) * SUB, ay: y256, vx: Math.min(8, long - from) * SUB, vy: 0, span: Math.min(8, long - from) * SUB, start: from * SUB, path });
  return stretches;
};
const differing = (a: Uint8Array, b: Uint8Array): number => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
/** How many cells of the composer's laid maps differ from the rule's, as a line that names the case. */
function apart(plan: TerranPlan, kit: PlanetKit, width: number, name: string): string {
  const [code, rule] = [terranLaid(plan, kit, width), ruleLaid(plan, kit, width)];
  expect([code.w, code.h, code.surface.length, code.clouds.length]).toEqual([width, width / 3, rule.surface.length, rule.clouds.length]);
  return `${name}, ${width} wide: ${differing(code.surface, rule.surface)} surface and ${differing(code.clouds, rule.clouds)} deck cells differ`;
}
const agrees = (plan: TerranPlan, kit: PlanetKit, name: string): void => {
  for (const width of SIZES) expect(apart(plan, kit, width, name)).toBe(`${name}, ${width} wide: 0 surface and 0 deck cells differ`);
};
const keysOf = (kit: PlanetKit, values: Uint8Array): string => Array.from(values, (v) => kit.keys[v]!).join('');

describe('the terran composer lays, cell for cell, what the kit\'s rule says', () => {
  it('on the plans of 100 consecutive seeds at 192 wide and of 30 at 384: worlds with a rare landmark, with ice, with a spur in a basin and with drawings on their plains among them', () => {
    const met = { rare: 0, ice: 0 };
    for (let seed = 1; seed <= 100; seed++) {
      const plan = terranPlan(seed, KIT);
      if (plan.placements.some((p) => KIT.tables.get('rare')!.includes(p.piece))) met.rare++;
      if (plan.placements.some((p) => KIT.tables.get('poles')!.includes(p.piece))) met.ice++;
      for (const width of seed <= 30 ? SIZES : [192]) expect(apart(plan, KIT, width, `seed ${seed}`)).toBe(`seed ${seed}, ${width} wide: 0 surface and 0 deck cells differ`);
    }
    expect(met.rare).toBeGreaterThanOrEqual(3);
    expect(met.ice).toBeGreaterThanOrEqual(50);
  });

  it('a stamp\'s corner is its middle less half its size to the nearest pixel, an exact half going to the even pixel, and its size its drawing\'s at its scale to the nearest', () => {
    // On the deck of a world all land, where nothing else is laid: the cyclone is an oval that fills its box.
    const cyclone = { 384: KIT.tiers.get(384)!.get('cyclone')!, 192: KIT.tiers.get(192)!.get('cyclone')! };
    const even = (v: number): number => { const f = Math.floor(v); return v - f > 0.5 || (v - f === 0.5 && f % 2 !== 0) ? f + 1 : f; };
    let halves = 0;
    for (const scale of [78, 96, 100, 104, 113, 125]) {
      for (const [x, y] of [[200, 60], [201, 61], [202, 62], [203, 63], [3, 5], [381, 124]] as const) {
        const plan = made(() => 5000, { placements: [{ piece: 'cyclone', x, y, scale, flip: false, fit: '.IJKL' }] });
        agrees(plan, KIT, `a cyclone at ${x}, ${y}, scale ${scale}`);
        if (x < 100 || x > 300) continue;
        for (const width of SIZES) {
          const [w, h] = [width, width / 3];
          const deck = terranLaid(plan, KIT, width).clouds;
          const at = [...deck].map((v, i) => (v !== 0 ? i : -1)).filter((i) => i >= 0);
          const [xs, ys] = [at.map((i) => i % w), at.map((i) => Math.floor(i / w))];
          const [tw, th] = [Math.max(1, even((cyclone[width].w * scale) / 100)), Math.max(1, even((cyclone[width].h * scale) / 100))];
          const [left, top] = [(x * w) / 384 - tw / 2, (y * h) / 128 - th / 2];
          if (left % 1 === 0.5 && Math.floor(left) % 2 !== 0) halves++;
          if (top % 1 === 0.5 && Math.floor(top) % 2 !== 0) halves++;
          expect([`scale ${scale} at ${x}, ${y}, ${width} wide`, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([`scale ${scale} at ${x}, ${y}, ${width} wide`, even(left), even(left) + tw - 1, even(top), even(top) + th - 1]);
        }
      }
    }
    // Corners on an exact half that go up to the even pixel were among them.
    expect(halves).toBeGreaterThanOrEqual(8);
  });

  /** Two coast strips with their columns marked. Rows 0 to 19 are the land side and 20 to 47 the water side. `cape`
   *  is bank `k` over shallows `e`, its column 43 `l` over `f` and its column 44 `m` over `g`; `bay` is `n` over `h`,
   *  its column 1 `p` and its column 2 `o` on the land side. Two strips the same all along: `ragged-shore`, `k` over
   *  `e`, and `river-mouth`, `n` over `h`. A spur of one small block, so no survey reaches a shore. */
  const MARKED = kitWith({
    cape: drawn(48, 48, (x, y) => (y < 20 ? (x === 43 ? 'l' : x === 44 ? 'm' : 'k') : x === 43 ? 'f' : x === 44 ? 'g' : 'e')),
    bay: drawn(48, 48, (x, y) => (y < 20 ? (x === 1 ? 'p' : x === 2 ? 'o' : 'n') : 'h')),
    'ragged-shore': drawn(48, 48, (_, y) => (y < 20 ? 'k' : 'e')),
    'river-mouth': drawn(48, 48, (_, y) => (y < 20 ? 'n' : 'h')),
    'drowned-spur': drawn(2, 2, () => 'b'),
  });
  it('along a path a strip is read from its column 3; on the land side its last column is 43, and from 44 the next strip is read from its column 2; on the water side column 44 is the strip\'s own', () => {
    // Land north of 64 pixels south and water south of it; one level stretch of 84 pixels there from 100 east, of
    // two strips of 42 pixels each: the pixel i east of its start reads column i + 3.
    const plan = made((row) => (8 - row) * 4096, { paths: [{ length: 84 * SUB, strips: ['cape', 'bay'] }], segments: level(100, 84, 64 * SUB, 0) });
    agrees(plan, MARKED, 'a level shore of two marked strips');
    const map = keysOf(MARKED, terranLaid(plan, MARKED, 384).surface);
    const at = (x: number, y: number): string => map[y * 384 + x]!;
    // The row north of the shore is the strip's row 19 and the row south of it its row 20.
    expect([at(100, 63), at(139, 63), at(140, 63), at(141, 63), at(142, 63), at(143, 63)].join('')).toBe('kklonn');
    expect([at(100, 64), at(139, 64), at(140, 64), at(141, 64), at(142, 64), at(143, 64)].join('')).toBe('eefghh');
    // Farther inland than the strip's first row it is open plain, and past the strip's reach open sea.
    expect([at(120, 63 - 15), at(120, 63 - 13), at(120, 64 + 19), at(120, 64 + 21)].join('')).toBe('jkea');
  });
  it('of two stretches of shore exactly as near, the earlier in the plan is read: beside both and past the ends of both', () => {
    // All water; two level stretches eight pixels apart, of one strip each. The pixel row midway is exactly as near
    // to both, beside them (its place falls within each) and past their ends (each end is as far).
    const [north, south] = [60 * SUB + 128, 68 * SUB + 128];
    const paths = [{ length: 40 * SUB, strips: ['ragged-shore'] }, { length: 40 * SUB, strips: ['river-mouth'] }];
    const first = made(() => -5000, { paths, segments: [...level(100, 40, north, 0), ...level(100, 40, south, 1)] });
    const second = made(() => -5000, { paths, segments: [...level(100, 40, south, 1), ...level(100, 40, north, 0)] });
    for (const [plan, name, strip] of [[first, 'the northern stretch first', 'e'], [second, 'the southern stretch first', 'h']] as const) {
      agrees(plan, MARKED, name);
      const map = keysOf(MARKED, terranLaid(plan, MARKED, 384).surface);
      for (const x of [97, 98, 99, 100, 110, 120, 130, 139, 140, 141, 142]) expect(`${name}, ${x} east: ${map[64 * 384 + x]}`).toBe(`${name}, ${x} east: ${strip}`);
      // A row nearer one stretch reads that one, whichever is first.
      expect([map[62 * 384 + 120], map[66 * 384 + 120]].join('')).toBe('eh');
    }
  });

  /** A lake of open sea 48 by 40, a plug of bank 8 by 8, an island of open plain shaped as a cross of five lattice
   *  cells and one of four with no eastern arm, and a bar of plain one cell wide and twelve tall with an arm either
   *  side of its sixth and seventh cells. The spur is one small block of `h`; every plain's drawing is 16 by 16 of
   *  `l` with a top row of `m` and a bottom row of `n`. */
  const cross = (x: number, y: number): boolean => (x >= 4 && x < 8) || (y >= 4 && y < 8);
  const plainPiece = drawn(16, 16, (_, y) => (y < 2 ? 'm' : y >= 14 ? 'n' : 'l'));
  const SURVEYED = kitWith({
    lake: drawn(48, 40, () => 'a'),
    plug: drawn(8, 8, () => 'k'),
    cross: drawn(12, 12, (x, y) => (cross(x, y) ? 'j' : '.')),
    ell: drawn(12, 12, (x, y) => (cross(x, y) && x < 8 ? 'j' : '.')),
    bar: drawn(12, 48, (x, y) => ((x >= 4 && x < 8) || (y >= 20 && y < 28) ? 'j' : '.')),
    'drowned-spur': drawn(2, 2, () => 'h'),
    ...Object.fromEntries(KIT.tables.get('plains')!.map((name) => [name, plainPiece])),
  });
  const place = (piece: string, x: number, y: number, fit: string): TerranPlacement => ({ piece, x, y, scale: 100, flip: false, fit });
  const count = (kit: PlanetKit, plan: TerranPlan, width: number, keys: string): number => [...keysOf(kit, terranLaid(plan, kit, width).surface)].filter((key) => keys.includes(key)).length;

  it('a basin with 30 of its 35 samples on open sea is given a spur, and one with 29 is not', () => {
    // A world all land but one lake, which holds six of the survey's sample columns and five of its rows whatever
    // the survey's phase: 30 samples at most. The plug takes one of them.
    for (const seed of [1, 2, 3, 4]) {
      const lake = made(() => 5000, { seed, placements: [place('lake', 148, 60, 'j')] });
      const plugged = made(() => 5000, { seed, placements: [place('lake', 148, 60, 'j'), place('plug', 128, 44, 'a')] });
      agrees(lake, SURVEYED, `a lake of 30 samples, seed ${seed}`);
      agrees(plugged, SURVEYED, `a lake of 29 samples, seed ${seed}`);
      for (const width of SIZES) {
        expect(`seed ${seed}, ${width} wide: ${count(SURVEYED, lake, width, 'h') > 0 ? 'a spur' : 'no spur'}`).toBe(`seed ${seed}, ${width} wide: a spur`);
        expect(`seed ${seed}, ${width} wide: ${count(SURVEYED, plugged, width, 'h') > 0 ? 'a spur' : 'no spur'}`).toBe(`seed ${seed}, ${width} wide: no spur`);
      }
    }
  });
  it('a plain with a round of 1 clear about a site is given a drawing, and one with no such site is not', () => {
    // A world all water but one island on the survey's lattice: a cross of five cells has a round of 1 about its
    // middle; with an arm gone no cell has.
    for (const seed of [1, 2, 3, 4]) {
      const round = made(() => -5000, { seed, placements: [place('cross', 162, 58, 'a')] });
      const none = made(() => -5000, { seed, placements: [place('ell', 162, 58, 'a')] });
      agrees(round, SURVEYED, `an island with a round of 1, seed ${seed}`);
      agrees(none, SURVEYED, `an island with no round, seed ${seed}`);
      for (const width of SIZES) {
        const cellPixels = (width / 96) ** 2;
        expect(`seed ${seed}, ${width} wide: ${count(SURVEYED, round, width, 'lmn') > 0 ? 'drawn on' : 'bare'}`).toBe(`seed ${seed}, ${width} wide: drawn on`);
        expect([count(SURVEYED, none, width, 'lmn'), count(SURVEYED, none, width, 'j')]).toEqual([0, 4 * cellPixels]);
      }
    }
  });
  it('a plain is drawn on once: where a drawing has been laid the plain is no longer open, in the next belt as in its own', () => {
    // A bar of plain across two belts of the survey, with a round of 1 about a site in each, the two sites
    // neighbours. Whichever belt is surveyed first lays its drawing over both; laid twice, the drawing's top row
    // or its bottom row would show a second time on the bar.
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const plan = made(() => -5000, { seed, placements: [place('bar', 162, 48, 'a')] });
      agrees(plan, SURVEYED, `a bar of plain across two belts, seed ${seed}`);
      for (const width of SIZES) {
        const [w, h] = [width, width / 3];
        const map = keysOf(SURVEYED, terranLaid(plan, SURVEYED, width).surface);
        const rowsOf = (key: string): number[] => Array.from({ length: h }, (_, y) => y).filter((y) => map.slice(y * w, y * w + w).includes(key));
        const [tops, bottoms] = [rowsOf('m'), rowsOf('n')];
        expect(tops.length).toBeGreaterThan(0);
        expect(bottoms.length).toBeGreaterThan(0);
        expect(`seed ${seed}, ${width} wide: top rows ${tops.join(' ')}, bottom rows ${bottoms.join(' ')}`).toBe(`seed ${seed}, ${width} wide: top rows ${tops.map((_, i) => tops[0]! + i).join(' ')}, bottom rows ${bottoms.map((_, i) => bottoms[0]! + i).join(' ')}`);
      }
    }
  });
});
