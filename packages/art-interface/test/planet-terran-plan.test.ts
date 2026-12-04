import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TERRAN_PLAN_SEEDS, TERRAN_TABLES, TERRAN_TIE_SEEDS, terranPlanAsRecorded } from '../../../tools/planet-kit-pack.mjs';
import { TERRAN_DECK, TERRAN_LAND, TERRAN_SEA, kitTable, parsePlanetKit, terranPlan, type TerranPlan } from '../src/index';
import { CHART_H, CHART_W, TERRAN_SUB, chartHeight, stripsAlong, wholeRoot } from '../src/planet-terran-plan';
import { worldSweepBudget } from '../../../tests/support/budget';

// A world-sweep file: it plans a thousand living worlds and reads every drawing of each. Its tests take the world-sweep budget, for the reason written at WORLD_SWEEP_BUDGET_MS.
worldSweepBudget();

/** The terran kit's lists alone, as a kit with no drawing: enough to plan a world. */
const KIT = parsePlanetKit(['kit 1 terran', ...TERRAN_TABLES].join('\n'));
const ROUND = 384 * TERRAN_SUB;
const PLANS = new Map<number, TerranPlan>();
const planOf = (seed: number): TerranPlan => {
  if (!PLANS.has(seed)) PLANS.set(seed, terranPlan(seed, KIT));
  return PLANS.get(seed)!;
};
const SEEDS = Array.from({ length: 300 }, (_, i) => i);
const luma = (rgb: number): number => 2126 * ((rgb >> 16) & 255) + 7152 * ((rgb >> 8) & 255) + 722 * (rgb & 255);

describe('a living world\'s plan', () => {
  it('is the same for the same seed, differs between seeds, and reads its seed as 32 bits', () => {
    expect(terranPlan(22, KIT)).toEqual(terranPlan(22, KIT));
    expect(terranPlan(22, KIT).chart).not.toEqual(terranPlan(23, KIT).chart);
    expect(terranPlan(22 + 4294967296, KIT)).toEqual(terranPlan(22, KIT));
    expect(terranPlan(-1, KIT)).toEqual(terranPlan(4294967295, KIT));
    expect(() => terranPlan(1, parsePlanetKit('kit 1 gas'))).toThrow(/from a terran kit, not a gas kit/);
    expect(() => terranPlan(1, parsePlanetKit('kit 1 terran\ntable biomes a b c d e'))).toThrow(/no table "terrain"/);
  });
  it('is the artist\'s own plan, seed for seed: the kit\'s generator recorded on its seeds, a rare landmark and a world with no polar ice among them', () => {
    const plans = (JSON.parse(readFileSync(new URL('../../../fixtures/art/planet-terran-plans-v1.json', import.meta.url), 'utf8')) as { plans: Record<string, Record<string, unknown>> }).plans;
    for (const seed of TERRAN_PLAN_SEEDS) expect(Object.keys(plans)).toContain(String(seed));
    let [rare, bare] = [0, 0];
    expect(Object.keys(plans).length).toBeGreaterThanOrEqual(TERRAN_PLAN_SEEDS.length + 4);
    for (const [seed, want] of Object.entries(plans)) {
      const plan = terranPlan(Number(seed), KIT);
      if (plan.placements.some((p) => kitTable(KIT, 'rare').includes(p.piece))) rare++;
      if (!plan.placements.some((p) => kitTable(KIT, 'poles').includes(p.piece))) bare++;
      expect(terranPlanAsRecorded(plan)).toEqual(want);
    }
    expect(rare).toBeGreaterThanOrEqual(4);
    expect(bare).toBeGreaterThanOrEqual(1);
  });
  it('of candidate sites exactly as good the first drawn is kept, as the kit keeps it: in each of the plan\'s three choices of a best site, on the first seed where it shows', () => {
    // Each of these seeds holds two candidates exactly as good for one site, at different places: were the later
    // kept, the drawing would lie elsewhere than the kit's own generator, recorded, lays it.
    const plans = (JSON.parse(readFileSync(new URL('../../../fixtures/art/planet-terran-plans-v1.json', import.meta.url), 'utf8')) as { plans: Record<string, { placements: unknown }> }).plans;
    expect(Object.values(TERRAN_TIE_SEEDS)).toEqual([36, 1720, 89868]);
    for (const [choice, seed] of Object.entries(TERRAN_TIE_SEEDS)) {
      expect(plans[seed], `seed ${seed} is recorded`).toBeDefined();
      expect(terranPlanAsRecorded(terranPlan(seed, KIT)).placements, `${choice}, seed ${seed}`).toEqual(plans[seed]!.placements);
    }
  });
  it('charts 48 by 17 heights about its waterline, the same height at each pole all the way round, with land near the share it aims for', () => {
    let [land, aimed] = [0, 0];
    for (const seed of SEEDS) {
      const plan = planOf(seed);
      expect(plan.chart.length).toBe(CHART_W * CHART_H);
      expect(plan.cover).toBeGreaterThanOrEqual(28);
      expect(plan.cover).toBeLessThanOrEqual(67);
      expect(plan.start).toBeGreaterThanOrEqual(0);
      expect(plan.start).toBeLessThan(384);
      land += [...plan.chart].filter((height) => height >= 0).length;
      aimed += plan.cover * CHART_W * CHART_H;
    }
    // Over 300 worlds the chart's share of land is within three hundredths of the share aimed for.
    expect(Math.abs((100 * land) / (300 * CHART_W * CHART_H) - aimed / (300 * CHART_W * CHART_H))).toBeLessThan(3);
  });
  it('the height at a chart corner is the chart\'s own, and between corners lies between them, the same across the seam', () => {
    const plan = planOf(7);
    for (let y = 0; y < CHART_H; y++) for (let x = 0; x < CHART_W; x++) expect(chartHeight(plan.chart, x * 8 * TERRAN_SUB, y * 8 * TERRAN_SUB)).toBe(plan.chart[y * CHART_W + x]);
    for (let y = 0; y < CHART_H - 1; y++) {
      for (let x = 0; x < CHART_W; x++) {
        const corners = [plan.chart[y * CHART_W + x]!, plan.chart[y * CHART_W + ((x + 1) % CHART_W)]!, plan.chart[(y + 1) * CHART_W + x]!, plan.chart[(y + 1) * CHART_W + ((x + 1) % CHART_W)]!];
        const inside = chartHeight(plan.chart, (x * 8 + 3) * TERRAN_SUB, (y * 8 + 5) * TERRAN_SUB);
        expect(inside).toBeGreaterThanOrEqual(Math.min(...corners) - 1);
        expect(inside).toBeLessThanOrEqual(Math.max(...corners));
      }
    }
    expect(chartHeight(plan.chart, -5 * TERRAN_SUB, 40 * TERRAN_SUB)).toBe(chartHeight(plan.chart, 379 * TERRAN_SUB, 40 * TERRAN_SUB));
    expect(chartHeight(plan.chart, 400 * TERRAN_SUB, 40 * TERRAN_SUB)).toBe(chartHeight(plan.chart, 16 * TERRAN_SUB, 40 * TERRAN_SUB));
  });
  it('traces every shore into paths whose stretches join end to start, across the seam too; a path closes on itself or ends at a pole', () => {
    let [paths, closed, open, seam] = [0, 0, 0, 0];
    for (const seed of SEEDS) {
      const plan = planOf(seed);
      plan.paths.forEach((path, index) => {
        const stretches = plan.segments.filter((segment) => segment.path === index);
        paths++;
        expect(stretches.length).toBeGreaterThan(0);
        let along = 0;
        stretches.forEach((segment, i) => {
          expect(segment.start).toBe(along);
          expect(segment.span).toBe(wholeRoot(segment.vx * segment.vx + segment.vy * segment.vy));
          expect(segment.span).toBeGreaterThan(0);
          along += segment.span;
          const next = stretches[i + 1];
          if (next === undefined) return;
          // A stretch of no length is left out, so the next begins within a 256th of a pixel of where this one ends.
          expect(Math.abs(((next.ax - segment.ax - segment.vx + 3 * (ROUND >> 1)) % ROUND) - (ROUND >> 1))).toBeLessThanOrEqual(1);
          expect(Math.abs(next.ay - segment.ay - segment.vy)).toBeLessThanOrEqual(1);
          if (segment.ax + segment.vx < 0 || segment.ax + segment.vx >= ROUND) seam++;
        });
        expect(path.length).toBe(along);
        const [first, last] = [stretches[0]!, stretches[stretches.length - 1]!];
        const [endX, endY] = [(((last.ax + last.vx) % ROUND) + ROUND) % ROUND, last.ay + last.vy];
        const loops = Math.abs(endX - first.ax) <= 1 && Math.abs(endY - first.ay) <= 1;
        if (loops) closed++;
        else {
          open++;
          // An open path runs from the edge of the chart at one pole to an edge at a pole.
          expect([0, 128 * TERRAN_SUB]).toContain(first.ay);
          expect([0, 128 * TERRAN_SUB]).toContain(endY);
        }
      });
    }
    // Islands and seas close on themselves; a shore that reaches the chart's first or last row ends there.
    expect(closed).toBeGreaterThan(paths >> 2);
    expect(open).toBeGreaterThan(paths >> 2);
    expect(closed + open).toBe(paths);
    // Shores that cross the seam between the last column and the first are common, and join like any other.
    expect(seam).toBeGreaterThan(200);
  });
  it('lays coast strips along each path, each an equal share of its length of 36 to 55 pixels, of six kinds of coast a world at most', () => {
    const coasts = kitTable(KIT, 'coasts');
    for (const seed of SEEDS) {
      const plan = planOf(seed);
      const kinds = new Set<string>();
      for (const path of plan.paths) {
        expect(path.strips.length).toBeGreaterThanOrEqual(1);
        for (const strip of path.strips) { expect(coasts).toContain(strip); kinds.add(strip); }
        if (path.strips.length > 1) {
          const each = path.length / path.strips.length / TERRAN_SUB;
          // The count is the length over a stretch of 36 to 55 pixels, to the nearest: so a strip's share is within half a strip of that.
          expect(each).toBeGreaterThan((36 * (path.strips.length - 0.5)) / path.strips.length - 0.01);
          expect(each).toBeLessThan((55 * (path.strips.length + 0.5)) / path.strips.length + 0.01);
        } else expect(path.length).toBeLessThan(1.5 * 55 * TERRAN_SUB + 1);
      }
      expect(kinds.size).toBeLessThanOrEqual(6);
    }
  });
  it('lists its drawings in the kit\'s order: sea floor, regions, terrain and islands, relief, offshore, a rare landmark, the poles, the weather; each over the pigments its sort allows', () => {
    const table = (name: string): readonly string[] => kitTable(KIT, name);
    const regions = table('biomes').map((biome) => kitTable(KIT, `region/${biome}`)[0]!);
    let [rare, weatherless] = [0, 0];
    for (const seed of Array.from({ length: 1000 }, (_, i) => i)) {
      const plan = planOf(seed);
      const pieces = plan.placements;
      // The sea floor opens the list, on open water only; the regions follow, on open plain only.
      const floor = pieces.findIndex((p) => p.fit !== 'a');
      expect(floor).toBeGreaterThanOrEqual(6);
      expect(floor).toBeLessThanOrEqual(11);
      for (const p of pieces.slice(0, floor)) expect(table('sea-floor')).toContain(p.piece);
      const plain = pieces.slice(floor).findIndex((p) => p.fit !== 'j');
      expect(plain).toBeGreaterThanOrEqual(10);
      expect(plain).toBeLessThanOrEqual(17);
      for (const p of pieces.slice(floor, floor + plain)) expect(regions).toContain(p.piece);
      // The weather closes the list, two to six pieces on the cloud deck, the storms before the fronts.
      const deck = pieces.filter((p) => p.fit === TERRAN_DECK);
      expect(deck.length).toBeGreaterThanOrEqual(2);
      expect(deck.length).toBeLessThanOrEqual(6);
      expect(pieces.slice(-deck.length)).toEqual(deck);
      const storms = deck.filter((p) => table('storms').includes(p.piece)).length;
      expect(storms).toBeLessThanOrEqual(2);
      deck.forEach((p, i) => expect(i < storms ? table('storms') : table('fronts')).toContain(p.piece));
      for (const p of deck) { expect(p.scale).toBeGreaterThanOrEqual(78); expect(p.scale).toBeLessThanOrEqual(125); expect(p.flip).toBe(false); }
      if (storms === 0) weatherless++;
      // The poles come just before the weather: full size, never mirrored, over land and sea alike.
      const poles = pieces.filter((p) => table('poles').includes(p.piece));
      expect(pieces.slice(pieces.length - deck.length - poles.length, pieces.length - deck.length)).toEqual(poles);
      for (const p of poles) {
        expect(p).toMatchObject({ scale: 100, flip: false, fit: TERRAN_LAND + TERRAN_SEA });
        // The north cap's edge lies in the north and the south cap's in the south.
        if (p.piece === table('poles')[0]) expect(p.y).toBeLessThan(12); else expect(p.y).toBeGreaterThan(116);
      }
      // A rare landmark, where there is one, comes just before the poles.
      const landmarks = pieces.filter((p) => table('rare').includes(p.piece));
      expect(landmarks.length).toBeLessThanOrEqual(1);
      if (landmarks.length === 1) {
        rare++;
        expect(pieces[pieces.length - deck.length - poles.length - 1]).toBe(landmarks[0]);
        expect(landmarks[0]!.scale).toBeGreaterThanOrEqual(170);
        expect(landmarks[0]!.fit).toBe(landmarks[0]!.piece === table('rare')[0] ? TERRAN_LAND : TERRAN_SEA);
      }
      for (const p of pieces) {
        expect([TERRAN_LAND, TERRAN_SEA, TERRAN_DECK, TERRAN_LAND + TERRAN_SEA, 'a', 'j']).toContain(p.fit);
        expect(Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.scale)).toBe(true);
      }
    }
    // About one world in twenty has a rare landmark, and about one in five no storm.
    expect(rare).toBeGreaterThan(30);
    expect(rare).toBeLessThan(75);
    expect(weatherless).toBeGreaterThan(140);
    expect(weatherless).toBeLessThan(260);
  });
  it('counts a path\'s strips to the nearest, an exact half going to the even count, and one at least', () => {
    const pixels = (n: number): number => n * TERRAN_SUB;
    expect(stripsAlong(pixels(100), 40)).toBe(2);
    expect(stripsAlong(pixels(60), 40)).toBe(2);
    expect(stripsAlong(pixels(100), 50)).toBe(2);
    expect(stripsAlong(pixels(140), 40)).toBe(4);
    expect(stripsAlong(pixels(141), 40)).toBe(4);
    expect(stripsAlong(pixels(139), 40)).toBe(3);
    expect(stripsAlong(pixels(20), 40)).toBe(1);
    expect(stripsAlong(pixels(3), 55)).toBe(1);
    expect(stripsAlong(0, 36)).toBe(1);
    expect(stripsAlong(pixels(36 * 9) + 128 * 36, 36)).toBe(10);
    expect(stripsAlong(pixels(36 * 8) + 128 * 36, 36)).toBe(8);
  });
  it('colours its 36 pigments so that every water pigment is darker to the eye than every pigment of dry land, ice or cloud', () => {
    for (const seed of Array.from({ length: 1000 }, (_, i) => i)) {
      const colours = planOf(seed).colours;
      expect(colours.size).toBe(36);
      const water = [...TERRAN_SEA].map((key) => luma(colours.get(key)!));
      const dry = [...TERRAN_LAND, ...'EFGHIJKL'].map((key) => luma(colours.get(key)!));
      expect(Math.max(...water)).toBeLessThan(Math.min(...dry));
      // Open sea runs from its deepest to its lightest in step.
      const sea = [...'abcd'].map((key) => luma(colours.get(key)!));
      for (let i = 1; i < 4; i++) expect(sea[i]).toBeGreaterThan(sea[i - 1]!);
    }
  });
});
