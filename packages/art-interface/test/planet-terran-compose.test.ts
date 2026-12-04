import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CLOUD_NIGHT, LAND_NIGHT, NIGHT_SKY, TERRAN_DECK, TERRAN_LAND, TERRAN_SEA, globeFrame, globePoints, globeTable, loneRises, loneRuns, nightOf, nightSteps, parsePlanetKit, squaresFinished, terranColours, terranLaid, terranMaps, terranPlan, thinPixels, type GlobeLayer, type TerranPlan } from '../src/index';
import { TERRAN_SUB, chartHeight } from '../src/planet-terran-plan';
import { flicker } from './planet-support';
import { testTerranKitText } from './planet-terran-support';
import { worldSweepBudget } from '../../../tests/support/budget';

// A world-sweep file: it lays and composes the maps of hundreds of living worlds, 302 in one test. Its tests take the world-sweep budget, for the reason written at WORLD_SWEEP_BUDGET_MS.
worldSweepBudget();

const KIT = parsePlanetKit(testTerranKitText());
const value = (key: string): number => KIT.keys.indexOf(key);
const among = (keys: string): Set<number> => new Set([...keys].map(value));
const SIZES = [[384, 128, 8], [192, 64, 4]] as const;
const PLANS = new Map<number, TerranPlan>();
const planOf = (seed: number): TerranPlan => {
  if (!PLANS.has(seed)) PLANS.set(seed, terranPlan(seed, KIT));
  return PLANS.get(seed)!;
};
/** A seed's plan with only the drawings given placed: the shore and the two surveys remain. */
const bare = (seed: number, placements: TerranPlan['placements'] = []): TerranPlan => ({ ...planOf(seed), placements });
const row = (text: string): Uint8Array => Uint8Array.from(text, (c) => Number(c));

describe('a living world\'s maps composed from its plan and its kit', () => {
  it('every pixel of the surface holds a pigment and the deck holds cloud or clear sky, at both sizes, and the same seed gives the same bytes', () => {
    const cloud = among(TERRAN_DECK);
    for (let seed = 1; seed <= 12; seed++) {
      for (const [w, h] of SIZES) {
        const maps = terranMaps(planOf(seed), KIT, w);
        expect([maps.w, maps.h, maps.surface.length, maps.clouds.length]).toEqual([w, h, w * h, w * h]);
        expect(Math.min(...maps.surface)).toBeGreaterThanOrEqual(1);
        expect(Math.max(...maps.surface)).toBeLessThanOrEqual(36);
        expect(maps.clouds.every((v) => cloud.has(v))).toBe(true);
        expect(maps.clouds.some((v) => v !== 0)).toBe(true);
        expect(maps.clouds.some((v) => v === 0)).toBe(true);
        const again = terranMaps(terranPlan(seed, parsePlanetKit(testTerranKitText())), KIT, w);
        expect(again.surface).toEqual(maps.surface);
        expect(again.clouds).toEqual(maps.clouds);
      }
    }
    expect(terranMaps(planOf(3), KIT, 384).surface).not.toEqual(terranMaps(planOf(4), KIT, 384).surface);
    expect(() => terranMaps(planOf(1), KIT, 96)).toThrow(/a terran map is 384 or 192 wide, not 96/);
    expect(() => terranMaps(planOf(1), parsePlanetKit('kit 1 gas'), 384)).toThrow(/from a terran kit, not a gas kit/);
  });
  it('refuses a plan made by hand that it cannot lay, in one line and at once: a path of no length, a stretch of none or longer than a cell of the chart, a size or a place that is no whole number or is past all sense', () => {
    const broken = (change: (plan: TerranPlan) => void): (() => unknown) => {
      const plan: TerranPlan = { ...planOf(4), paths: planOf(4).paths.map((path) => ({ ...path })), segments: planOf(4).segments.map((s) => ({ ...s })), placements: planOf(4).placements.map((p) => ({ ...p })), chart: planOf(4).chart.slice() };
      change(plan);
      return () => terranMaps(plan, KIT, 192);
    };
    expect(broken(() => undefined)).not.toThrow();
    expect(broken((plan) => { plan.paths[1]!.length = 0; })).toThrow(/^path 1 of a terran plan is 0 long with \d+ strips: a length is a whole number of 1 or more/);
    expect(broken((plan) => { plan.paths[0]!.strips = []; })).toThrow(/^path 0 of a terran plan is \d+ long with 0 strips/);
    expect(broken((plan) => { plan.paths[0]!.length = 2 ** 31; })).toThrow(/^path 0 of a terran plan is 2147483648 long/);
    expect(broken((plan) => { Object.assign(plan.segments[2]!, { vx: 0, vy: 0, span: 0 }); })).toThrow(/^stretch 2 of a terran plan runs from \d+, \d+ by 0, 0, 0 long/);
    expect(broken((plan) => { Object.assign(plan.segments[0]!, { vx: 100 * TERRAN_SUB, vy: 0, span: 100 * TERRAN_SUB }); })).toThrow(/^stretch 0 of a terran plan .* lies in one of its cells \(2048 each way at most\)/);
    expect(broken((plan) => { plan.segments[0]!.span += 1; })).toThrow(/^stretch 0 of a terran plan .* is as long as the whole root of its square/);
    expect(broken((plan) => { plan.segments[3]!.path = plan.paths.length; })).toThrow(/^stretch 3 of a terran plan .* lies within a path of the plan/);
    expect(broken((plan) => { plan.segments[3]!.start = plan.paths[plan.segments[3]!.path]!.length; })).toThrow(/^stretch 3 of a terran plan/);
    expect(broken((plan) => { plan.segments[1]!.ax = -1; })).toThrow(/^stretch 1 of a terran plan runs from -1, .* a stretch starts on the chart/);
    expect(broken((plan) => { plan.placements[0]!.scale = 1e8; })).toThrow(/^the [a-z-]+ of a terran plan is at \d+, \d+ at 100000000 hundredths: .* a size a whole number from 1 to 4096/);
    expect(broken((plan) => { plan.placements[0]!.scale = 0; })).toThrow(/at 0 hundredths/);
    expect(broken((plan) => { plan.placements[5]!.x = 100.5; })).toThrow(/of a terran plan is at 100.5, \d+ at \d+ hundredths: a place is a whole number up to 4096 either side of 0/);
    expect(broken((plan) => { plan.placements[5]!.y = Number.NaN; })).toThrow(/of a terran plan is at \d+, NaN/);
    expect(broken((plan) => { plan.chart = plan.chart.slice(1); })).toThrow(/^a terran plan's chart is 48 by 17 heights, .* this one holds 815/);
    expect(broken((plan) => { plan.seed = 1.5; })).toThrow(/^a terran plan's seed is a whole number of 32 bits, not 1.5/);
    // The plans of the kit's rules are none of them refused: 300 seeds, the far ones among them.
    for (const seed of [...Array.from({ length: 300 }, (_, i) => i), 2 ** 31 + 5, 2 ** 32 - 1]) expect(() => terranLaid(terranPlan(seed, KIT), KIT, 192), `seed ${seed}`).not.toThrow();
  });
  it('a kit that lacks a drawing some world is laid with, or whose coast strip is too small to read, lays no world of that size and names the drawing, whatever the seed', () => {
    /** The test kit's text less one drawing of one tier. */
    const without = (width: number, name: string): string => {
      const lines = testTerranKitText().split('\n');
      const tier = lines.indexOf(`tier ${width}`);
      const at = lines.findIndex((line, i) => i > tier && line.startsWith(`grid ${name} `));
      lines.splice(at, 1 + Number(lines[at]!.split(' ')[3]));
      return lines.join('\n');
    };
    // The rare landmark split-cay is laid on about one world in forty; the plans of seeds 1 to 3 hold none.
    for (const seed of [1, 2, 3]) expect(planOf(seed).placements.some((p) => p.piece === 'split-cay')).toBe(false);
    for (const [name, list] of [['split-cay', 'rare'], ['drainage-bend', 'plains'], ['drowned-spur', 'basin'], ['watershed', 'a region'], ['polar-swirl', 'storms'], ['fjord-coast', 'coasts']] as const) {
      const kit = parsePlanetKit(without(192, name));
      for (const seed of [1, 2, 3]) {
        expect(() => terranMaps(planOf(seed), kit, 192), `${name} of ${list}, seed ${seed}`).toThrow(`the terran kit has no drawing "${name}" in tier 192`);
        expect(() => terranMaps(planOf(seed), kit, 384), `${name} of ${list}, seed ${seed}`).not.toThrow();
      }
    }
    // A strip is read to its column 45 and its row 6 in cells of its tier: 23 by 24 pixels at 192 wide.
    const strip = (w: number, h: number): string => [testTerranKitText(), 'tier 192', `grid bay ${w} ${h}`, ...Array.from({ length: h }, () => 'j'.repeat(w))].join('\n');
    for (const seed of [1, 2, 3]) {
      expect(() => terranMaps(planOf(seed), parsePlanetKit(strip(22, 24)), 192)).toThrow('the coast strip bay of tier 192 is 22 by 24: a strip is 23 by 24 or more');
      expect(() => terranMaps(planOf(seed), parsePlanetKit(strip(24, 23)), 192)).toThrow('the coast strip bay of tier 192 is 24 by 23: a strip is 23 by 24 or more');
      expect(() => terranMaps(planOf(seed), parsePlanetKit(strip(23, 24)), 192)).not.toThrow();
    }
  });
  it('water lies where the chart is under the waterline and land where it is not, the strips keeping to their own side of the shore: all but a pixel here and there that lies on the shore itself', () => {
    const [water, dry] = [among(TERRAN_SEA), among(TERRAN_LAND)];
    for (const seed of [1, 2, 3, 5, 8]) {
      for (const [w, h, cell] of SIZES) {
        const pitch = (8 * TERRAN_SUB) / cell;
        const laid = terranLaid(bare(seed), KIT, w).surface;
        let [wet, land, astray] = [0, 0, 0];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const under = chartHeight(planOf(seed).chart, x * pitch + pitch / 2, y * pitch + pitch / 2) < 0;
            const ink = laid[y * w + x]!;
            expect(water.has(ink) || dry.has(ink)).toBe(true);
            // A land pixel whose middle is within a 256th of a pixel of the shore reads the strip's first water row.
            if (water.has(ink) !== under) astray++;
            if (under) wet++; else land++;
          }
        }
        expect(Math.min(wet, land)).toBeGreaterThan((w * h) >> 4);
        expect(astray).toBeLessThanOrEqual(w >> 4);
      }
    }
  });
  it('a coast strip is read only within 20 pixels of a traced shore, and nearest the shore lie its beach and its shallows', () => {
    const [beach, shallows, bank, shelf] = ['w', 'e', 'k', 'f'].map(value);
    for (const seed of [1, 2, 6]) {
      const plan = bare(seed);
      for (const [w, h, cell] of SIZES) {
        // No drawing of the plan's is placed: the shore, and the surveys' drawings, which use other pigments.
        const laid = terranLaid(plan, KIT, w).surface;
        const scale = 8 / cell;
        const distance = (x: number, y: number): number => {
          let least = Infinity;
          const [px, py] = [(x + 0.5) * scale * TERRAN_SUB, (y + 0.5) * scale * TERRAN_SUB];
          for (const s of plan.segments) {
            for (const turn of [-384 * TERRAN_SUB, 0, 384 * TERRAN_SUB]) {
              const [dx, dy] = [px - s.ax + turn, py - s.ay];
              const t = Math.max(0, Math.min(1, (dx * s.vx + dy * s.vy) / (s.vx * s.vx + s.vy * s.vy)));
              least = Math.min(least, Math.hypot(dx - t * s.vx, dy - t * s.vy) / TERRAN_SUB);
            }
          }
          return least;
        };
        let [strips, near] = [0, 0];
        for (let y = 0; y < h; y += 3) {
          for (let x = 0; x < w; x += 3) {
            const ink = laid[y * w + x]!;
            const far = distance(x, y);
            if ([beach, shallows, bank, shelf].includes(ink)) { strips++; expect(far).toBeLessThan(20.01); }
            // Past the strips' reach nothing of a strip is drawn (the surveys' drawings use other pigments).
            if (far > 20.5) expect([beach, shallows, bank, shelf]).not.toContain(ink);
            // Hard by the shore lies the beach on the land side and the shallows on the water side.
            if (far < 0.7 * scale && far > 0.2) { near++; expect([beach, shallows, bank]).toContain(ink); }
          }
        }
        expect(strips).toBeGreaterThan(100);
        expect(near).toBeGreaterThan(10);
      }
    }
  });
  it('a drawing is stamped about its place at its scale, mirrored whole, wrapped over the seam and clipped at the poles', () => {
    for (const [w, h, cell] of SIZES) {
      // On the deck, where nothing else is laid: the cyclone is an oval of `K` with a west half-middle of `L`.
      const laid = (x: number, y: number, scale: number, flip: boolean): { at: number[]; map: Uint8Array } => {
        const map = terranLaid(bare(4, [{ piece: 'cyclone', x, y, scale, flip, fit: TERRAN_DECK }]), KIT, w).clouds;
        return { map, at: [...map].map((ink, i) => (ink !== 0 ? i : -1)).filter((i) => i >= 0) };
      };
      const plain = laid(200, 64, 100, false);
      expect(plain.at.length).toBeGreaterThan(cell * cell);
      const xs = plain.at.map((i) => i % w);
      const ys = plain.at.map((i) => Math.floor(i / w));
      const [midX, midY] = [(200 * w) / 384, (64 * h) / 128];
      expect(Math.abs((Math.min(...xs) + Math.max(...xs) + 1) / 2 - midX)).toBeLessThanOrEqual(1);
      expect(Math.abs((Math.min(...ys) + Math.max(...ys) + 1) / 2 - midY)).toBeLessThanOrEqual(1);
      for (const i of plain.at) expect([value('K'), value('L')]).toContain(plain.map[i]);
      // Mirrored, its second pigment lies east of its middle where it lay west, and it covers as many pixels.
      const side = (map: Uint8Array): number => { const at = [...map].map((ink, i) => (ink === value('L') ? i % w : -1)).filter((x) => x >= 0); return at.reduce((sum, x) => sum + x, 0) / at.length - midX; };
      const mirrored = laid(200, 64, 100, true);
      expect(side(plain.map)).toBeLessThan(-1);
      expect(side(mirrored.map)).toBeGreaterThan(1);
      expect(mirrored.at.length).toBe(plain.at.length);
      // At twice the scale it is twice as wide and twice as tall.
      const big = laid(200, 64, 200, false);
      const span = (at: number[], of: (i: number) => number): number => new Set(at.map(of)).size;
      expect(span(big.at, (i) => i % w)).toBe(2 * span(plain.at, (i) => i % w));
      expect(span(big.at, (i) => Math.floor(i / w))).toBe(2 * span(plain.at, (i) => Math.floor(i / w)));
      // At the seam it lies on both edges of the map, whole; at a pole it is cut off, and still drawn.
      const seam = laid(1, 64, 100, false);
      expect(seam.at.length).toBe(plain.at.length);
      expect(seam.at.some((i) => i % w < cell) && seam.at.some((i) => i % w >= w - cell)).toBe(true);
      const pole = laid(200, 0, 100, false);
      expect(pole.at.length).toBeGreaterThan(0);
      expect(pole.at.length).toBeLessThan(plain.at.length);
    }
  });
  it('a drawing covers only the pigments it may: one for water leaves the land as it was, one for open plain everything but open plain', () => {
    for (const [w] of SIZES) {
      // The landmark's pigments `C` and `D` are in no other drawing.
      const before = terranLaid(bare(4), KIT, w).surface;
      const [water, dry, mark] = [among(TERRAN_SEA), among(TERRAN_LAND), among('CD')];
      const under = (fit: string): number[] => [...terranLaid(bare(4, [{ piece: 'opal-steps', x: 200, y: 64, scale: 2000, flip: false, fit }]), KIT, w).surface].map((ink, i) => (mark.has(ink) ? before[i]! : -1)).filter((ink) => ink >= 0);
      const [onWater, onLand, onPlain] = [under(TERRAN_SEA), under(TERRAN_LAND), under('j')];
      expect(Math.min(onWater.length, onLand.length, onPlain.length)).toBeGreaterThan(50);
      for (const ink of onWater) expect(water.has(ink)).toBe(true);
      for (const ink of onLand) expect(dry.has(ink)).toBe(true);
      // Over open plain alone it never covers a strip's bank or beach, nor water; where a survey has since drawn on
      // the plain it left, the drawing there was on open plain when it was laid.
      for (const ink of onPlain) expect([...among('kw'), ...water]).not.toContain(ink);
      expect(onPlain.length).toBeLessThan(onLand.length);
    }
  });
  it('the plan\'s drawings are laid in its order, a later one over an earlier, and the weather on the deck alone', () => {
    for (const [w] of SIZES) {
      const fit = TERRAN_LAND + TERRAN_SEA;
      const first = { piece: 'scarp', x: 100, y: 60, scale: 150, flip: false, fit };
      const second = { piece: 'mountain-range', x: 104, y: 60, scale: 150, flip: false, fit };
      const [ab, ba] = [terranLaid(bare(4, [first, second]), KIT, w).surface, terranLaid(bare(4, [second, first]), KIT, w).surface];
      expect(ab).not.toEqual(ba);
      const at = Math.floor((60 * (w / 3)) / 128) * w + Math.floor((102 * w) / 384);
      // Where the two overlap, the later one shows: the range's pigments `m`, `n` or the scarp's `s`, `t`.
      expect([value('m'), value('n')]).toContain(ab[at]);
      expect([value('s'), value('t')]).toContain(ba[at]);
      const storm = { piece: 'cyclone', x: 100, y: 60, scale: 120, flip: false, fit: TERRAN_DECK };
      const [calm, stormy] = [terranLaid(bare(4), KIT, w), terranLaid(bare(4, [storm]), KIT, w)];
      expect(stormy.surface).toEqual(calm.surface);
      expect(calm.clouds.every((v) => v === 0)).toBe(true);
      expect([...new Set(stormy.clouds)].sort()).toEqual([0, value('K'), value('L')].sort());
    }
  });
  it('a wide open plain and a wide open basin are each given a drawing by the surveys, on dry land and on water', () => {
    let [plains, spurs] = [0, 0];
    const [strips, sea, plain] = [among('wekf'), value('a'), value('j')];
    for (let seed = 1; seed <= 12; seed++) {
      for (const [w] of SIZES) {
        const surface = terranLaid(bare(seed), KIT, w).surface;
        // Nothing else is placed: whatever is not open sea, open plain or a strip's own pigment came from a survey.
        const [dry, wet] = [among(TERRAN_LAND), among(TERRAN_SEA)];
        if (surface.some((ink) => ink !== plain && dry.has(ink) && !strips.has(ink))) plains++;
        if (surface.some((ink) => ink !== sea && wet.has(ink) && !strips.has(ink))) spurs++;
      }
    }
    expect(plains).toBeGreaterThan(12);
    expect(spurs).toBeGreaterThan(4);
  });
});

describe('the finish that puts every pixel in a 2 by 2 square of its own pigment', () => {
  it('leaves any map with no pixel outside a like square, across the seam too, and with no run one pixel wide or tall', () => {
    let seed = 11;
    const next = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8;
    for (const [w, h, most] of [[384, 128, 36], [192, 64, 3], [8, 6, 2], [2, 2, 4]] as const) {
      const source = Uint8Array.from({ length: w * h }, () => next() % (most + 1));
      const out = squaresFinished(source, w, h);
      expect(thinPixels(out, w, h, true)).toBe(0);
      expect(loneRuns(out, w, h)).toBe(0);
      expect(loneRises(out, w, h)).toBe(0);
      expect(source).not.toEqual(out);
    }
    expect(() => squaresFinished(new Uint8Array(9), 3, 3)).toThrow(/even number of pixels each way/);
  });
  it('keeps a square that fills a tile, takes a lone pixel and a line one pixel wide into what surrounds them, and puts a drawn pigment back where it stands in a solid square', () => {
    const tiled = row('112211'.concat('112211', '111111', '111111'));
    expect([...squaresFinished(tiled, 6, 4)]).toEqual([...tiled]);
    const seam = row('211112'.concat('211112', '111111', '111111'));
    expect(thinPixels(squaresFinished(seam, 6, 4), 6, 4, true)).toBe(0);
    expect([...squaresFinished(row('1111'.concat('1211', '1111', '1111')), 4, 4)]).toEqual([...row('1111'.concat('1111', '1111', '1111'))]);
    expect(thinPixels(squaresFinished(row('1211'.concat('1211', '1211', '1211')), 4, 4), 4, 4, true)).toBe(0);
    // A block four by four that straddles the tiles: its middle tile holds, and more of it is put back than the tile.
    const block = row('11111111'.concat('12222111', '12222111', '12222111', '12222111', '11111111'));
    const done = squaresFinished(block, 8, 6);
    expect(thinPixels(done, 8, 6, true)).toBe(0);
    expect([done[2 * 8 + 2], done[2 * 8 + 3], done[3 * 8 + 2], done[3 * 8 + 3]]).toEqual([2, 2, 2, 2]);
    expect([...done].filter((ink) => ink === 2).length).toBeGreaterThan(4);
    // A tile of two pigments as common takes the first in reading order.
    expect([...squaresFinished(row('12'.concat('21')), 2, 2)]).toEqual([1, 1, 1, 1]);
    expect([...squaresFinished(row('21'.concat('12')), 2, 2)]).toEqual([2, 2, 2, 2]);
    expect([...squaresFinished(row('1144'.concat('2244', '4444', '4444')), 4, 4).slice(0, 2)]).toEqual([1, 1]);
    expect([...squaresFinished(row('2244'.concat('1144', '4444', '4444')), 4, 4).slice(0, 2)]).toEqual([2, 2]);
  });
  it('on composed maps: before the finish both layers hold thin pixels; after it neither has one, nor a run one pixel wide or tall', () => {
    const sum = { surface: 0, clouds: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      for (const [w, h] of SIZES) {
        const [laid, done] = [terranLaid(planOf(seed), KIT, w), terranMaps(planOf(seed), KIT, w)];
        sum.surface += thinPixels(laid.surface, w, h, true);
        sum.clouds += thinPixels(laid.clouds, w, h, true);
        for (const layer of [done.surface, done.clouds]) expect([thinPixels(layer, w, h, true), loneRuns(layer, w, h), loneRises(layer, w, h)]).toEqual([0, 0, 0]);
      }
    }
    expect(sum.surface).toBeGreaterThan(100);
    expect(sum.clouds).toBeGreaterThan(10);
  });
});

describe('a composed living world on its globe', () => {
  const inks = (rgb: number): number => rgb + 1000;
  const layers = (seed: number, width: number): [GlobeLayer, GlobeLayer] => {
    const maps = terranMaps(planOf(seed), KIT, width);
    const colours = terranColours(planOf(seed), KIT);
    return [{ w: maps.w, h: maps.h, values: maps.surface, colours }, { w: maps.w, h: maps.h, values: maps.clouds, colours }];
  };
  it('draws nothing outside the disc, fills the disc, and uses only the world\'s pigments: the ground\'s at the ground\'s night shares and the cloud\'s at the cloud\'s', () => {
    for (const seed of [1, 2, 3, 7]) {
      const colours = terranColours(planOf(seed), KIT);
      for (const [side, width, tilt] of [[129, 384, 0], [129, 384, 23], [65, 192, 0], [65, 192, -67]] as const) {
        const [surface, clouds] = layers(seed, width);
        const table = globeTable(side, surface.w, surface.h, tilt);
        const disc = globePoints((side - 1) >> 1);
        const light = { ux: -3, uy: -2 };
        const night = nightSteps(side, light);
        let [covered, clear] = [0, 0];
        for (const step of [0, 77, 191]) {
          const frame = globeFrame(surface, clouds, table, step, 8, light, inks);
          // Counted, and asserted once a frame: the half million pixels of these frames, asserted one by one, took six seconds.
          const wrong: string[] = [];
          frame.pixels.forEach((pixel, i) => {
            if (disc.on[i] !== 1) { if (pixel !== 0) wrong.push(`pixel ${i}, outside the disc, is ${pixel}`); return; }
            if (pixel === 0) wrong.push(`pixel ${i}, on the disc, is clear`);
            // The pixel is the map pixel its table names: the cloud's where the deck is not clear there, at the
            // cloud's share of the night; else the ground's, at the ground's.
            const [r, c] = [table.row[i]!, table.col[i]!];
            const lag = step - Math.floor(step / 8);
            const over = clouds.values[r * surface.w + ((c + lag) % surface.w)]!;
            const under = surface.values[r * surface.w + ((c + step) % surface.w)]!;
            const day = colours[(over !== 0 ? over : under) - 1]!;
            const shares = over !== 0 ? CLOUD_NIGHT : LAND_NIGHT;
            const due = inks(night[i] === 0 ? day : nightOf(day, shares[night[i]! - 1]!, NIGHT_SKY));
            if (pixel !== due) wrong.push(`pixel ${i} is ${pixel}, not ${due}`);
            if (over !== 0) covered++; else clear++;
          });
          expect(wrong.slice(0, 5), `seed ${seed}, ${side} wide, leaning ${tilt}, step ${step}: ${wrong.length} pixels wrong`).toEqual([]);
        }
        expect(Math.min(covered, clear)).toBeGreaterThan(0);
      }
    }
  });
  it('in the full night a cloud is all but the night\'s own colour: two sixteenths of its own, darker than the lit ground beside it', () => {
    const colours = terranColours(planOf(1), KIT);
    const luma = (rgb: number): number => 2126 * ((rgb >> 16) & 255) + 7152 * ((rgb >> 8) & 255) + 722 * (rgb & 255);
    for (const key of 'IJKL') {
      const cloud = colours[value(key) - 1]!;
      const dark = nightOf(cloud, CLOUD_NIGHT[2]!, NIGHT_SKY);
      expect(CLOUD_NIGHT[2]).toBe(2);
      for (const shift of [16, 8, 0]) expect(Math.abs(((dark >> shift) & 255) - ((NIGHT_SKY >> shift) & 255))).toBeLessThanOrEqual(32);
      for (const ground of TERRAN_LAND) expect(luma(dark)).toBeLessThan(luma(colours[value(ground) - 1]!));
    }
  });
  for (const [side, width] of [[65, 192], [129, 384]] as const) {
    it(`${side} wide: over a full turn no pixel flickers, the clouds riding with the ground or falling behind it, upright or leaning`, () => {
      for (const [seed, tilt, lag] of [[1, 0, 0], [1, 0, 8], [2, 14, 8], [3, -67, 3], [5, 23, 0], [8, 90, 8]] as const) {
        const [surface, clouds] = layers(seed, width);
        const found = flicker(side, surface.w, surface.h, tilt, surface, clouds, lag);
        expect(`seed ${seed}, leaning ${tilt}, lag ${lag}: ${found.flickers} flickers`).toBe(`seed ${seed}, leaning ${tilt}, lag ${lag}: 0 flickers`);
        expect(found.changes).toBeGreaterThan(side * side);
      }
    });
  }
  it('the same maps before their finish do flicker: the flicker test sees a one-pixel run', () => {
    const laid = terranLaid(planOf(1), KIT, 384);
    const colours = terranColours(planOf(1), KIT);
    expect(loneRuns(laid.surface, 384, 128)).toBeGreaterThan(0);
    expect(flicker(129, 384, 128, 0, { w: 384, h: 128, values: laid.surface, colours }, undefined).flickers).toBeGreaterThan(0);
  });
});

describe('a change detector: the bytes the terran composer makes of the test kit', () => {
  // NOT a proof: recorded from the composer itself, at a tip where tools/check-planet-kit.mjs found every map of the
  // live kit equal to the kit's own painter's. They say only that the composed bytes have changed since.
  const PINNED: Readonly<Record<string, string>> = {
    'seed 1, 384 wide, surface': '74893fb8683775f1cdd434841b3bf64deba699b0c6283595c12c2956d35a2caa',
    'seed 1, 384 wide, clouds': '5034698e71bcdf193ef5966553cd5964c0d82d65600cfb5a1f5c324f05808ec6',
    'seed 2, 192 wide, surface': '78e57f1e2d89f974fa7a661d5a135cec317688e3cb8986081d5d0986a9ed6464',
    'seed 2, 192 wide, clouds': '2288d223b7256e61676beb4714c996a4d2cb4a78ad1234a170014c7b7d12ef33',
    'seed 3, 384 wide, surface': 'c606b026048741eb975161bdc40dc2bedc60982d12a872a8473f652c391baec6',
    'seed 3, 384 wide, clouds': 'b8aff251d2da9b7c7187c5cc77a1eb6d307eb327529c56046ba98062ecc35d0a',
    'seed 9, 192 wide, surface': '61daf4f8551b4a77c8db2e6729e721d3e8527e957742872649234cf7e0b675eb',
    'seed 9, 192 wide, clouds': '9ddc05a122260bec2ca5e9acf23c262f07d4af9f019439ea89f572c2bc31686c',
  };
  it('the whole hashes of the maps of four seeds are the ones recorded; if not, the composed bytes changed: run tools/check-planet-kit.mjs on the live kit before re-recording', () => {
    const made: Record<string, string> = {};
    for (const [seed, width] of [[1, 384], [2, 192], [3, 384], [9, 192]] as const) {
      const maps = terranMaps(planOf(seed), KIT, width);
      made[`seed ${seed}, ${width} wide, surface`] = createHash('sha256').update(maps.surface).digest('hex');
      made[`seed ${seed}, ${width} wide, clouds`] = createHash('sha256').update(maps.clouds).digest('hex');
    }
    expect(made, 'the composed bytes changed: run `tools/check-planet-kit.mjs` on the live kit before re-recording').toEqual(PINNED);
  });
});
