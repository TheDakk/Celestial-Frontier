import { describe, expect, it } from 'vitest';
import { TIER_SIZE } from '@cf/art-format';
import { resolveBody, seedShape } from '@cf/art-recipe';
import { composeScene, parseSceneKit, wadeRows } from '@cf/art-scene';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import { makeGenome } from '@cf/domain-genome';
import { hashInt } from '@cf/domain-rand';
import { worldSweepBudget } from '../../../tests/support/budget';
import { buildCatalogue, createCreaturePictures } from '../src/creature';
import { boxOf, fits, meetResidents, paintScene, planResidents, rectAt, residentSetting, sceneCast, sceneLayers, sceneWater, stoodResident, type Box, type Genome, type Rect, type Resident } from '../src/scenery';

worldSweepBudget();

// The long proof of room (the plan's rule 4): thousands of worlds of generated life at every size, on every test kit
// and both cuts, with the placeholder pack's own pictures and with the largest pictures a pack could draw.
const WORLDS = 5000;
const ROUTES = ['land', 'island', 'reef', 'abyss', 'deck'] as const;
const CUTS = [['wide', 'wide'], ['tall', 'compact']] as const;
const WORLD_SEEDS = 8;
const PAINT_EVERY = 25;

/** A world's roster by its seed: six animals and three plants, as the game makes each from a seed. Every fifth world
 *  is of extremophiles; every seventh all of the largest size; every eleventh has a guardian; every thirteenth is
 *  all guardians. */
function makeRoster(seed: number): Genome[] {
  const fauna = Array.from({ length: 6 }, (_, i): Genome => ({
    ...(makeGenome(hashInt(seed, i, 0x4005) >>> 0, 'fauna', 1) as Genome),
    ...(seed % 5 === 0 ? { x: 1 } : {}), ...(seed % 7 === 0 ? { size: 5 } : {}), ...(seed % 13 === 0 || (seed % 11 === 0 && i === 0) ? { apex: 13 } : {}),
  }));
  const flora = Array.from({ length: 3 }, (_, i): Genome => ({ ...(makeGenome(hashInt(seed, i, 0xf104) >>> 0, 'flora', 1) as Genome), ...(seed % 7 === 0 ? { size: 5 } : {}) }));
  return [...fauna, ...flora];
}

const ROSTERS = Array.from({ length: WORLDS + 1 }, (_, seed) => makeRoster(seed));
const rosterOf = (seed: number): Genome[] => ROSTERS[seed]!;
const tierOf = new Map<Genome, keyof typeof TIER_SIZE>();
const tier = (genome: Genome): keyof typeof TIER_SIZE => {
  if (!tierOf.has(genome)) tierOf.set(genome, resolveBody(genome, seedShape(genome)).tier);
  return tierOf.get(genome)!;
};

const pictures = createCreaturePictures(buildCatalogue([testPartsText()]).catalogue);
const drawn = new Map<Genome, Box | null>();
/** The drawn box of the placeholder pack's own picture of it. */
const pictured = (genome: Genome): Box | null => {
  if (!drawn.has(genome)) drawn.set(genome, boxOf(pictures.picture(genome, [], 'rest').buffer));
  return drawn.get(genome)!;
};
/** The whole tile of its size: the largest picture a pack could draw of it. */
const tile = (genome: Genome): Box => { const [w, h] = TIER_SIZE[tier(genome)]; return { w, h, left: (w - 1) >> 1 }; };
const SOURCES = [['placeholder pictures', pictured], ['whole tiles', tile]] as const;

const scenes = new Map<string, ReturnType<typeof sceneOf>>();
function sceneOf(route: (typeof ROUTES)[number], stage: 'wide' | 'tall', worldSeed: number) {
  const kit = parseSceneKit(testSceneKitText(route));
  const composed = composeScene(kit, { worldSeed, regionKey: 'temperate', route, stage, light: 'day', vegetation: true, water: 'liquid' });
  const layers = sceneLayers(composed, { seed: worldSeed, light: 'day', aurora: false, era: 'none', tint: null });
  return { kit, composed, layers };
}
const scene = (route: (typeof ROUTES)[number], stage: 'wide' | 'tall', seed: number) => {
  const key = `${route} ${stage} ${seed % WORLD_SEEDS}`;
  if (!scenes.has(key)) scenes.set(key, sceneOf(route, stage, seed % WORLD_SEEDS));
  return scenes.get(key)!;
};

/** The room rule, written again here: on one row (grounds within 6 rows) more than 2 columns into each other, or at any
 *  depth the nearer over more than a third of the farther's box. */
function clash(a: Rect & { ground: number }, b: Rect & { ground: number }): boolean {
  const [cols, rows] = [Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1), Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1)];
  if (rows === 0 || cols === 0) return false;
  if (Math.abs(a.ground - b.ground) <= 6 && cols > 2) return true;
  const area = (r: Rect): number => (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  return cols * rows * 3 > (a.ground === b.ground ? Math.min(area(a), area(b)) : area(a.ground < b.ground ? a : b));
}

describe(`room, over a long run of worlds: ${WORLDS} by consecutive seeds on every test kit and both cuts`, () => {
  const lines: string[] = [];
  const tiers = new Set<string>();
  // One test for each kind of box, kit and cut: each is a sweep of its own, with a guard of its own.
  for (const [source, boxFor] of SOURCES) {
    for (const route of ROUTES) for (const [stage, sizeClass] of CUTS) {
      it(`${source}, ${route} ${stage}: no stood box runs into another on its row or hides more than a third of one behind it, none leaves the scene`, () => {
        const count = { before: 0, after: 0, some: { before: 0, after: 0 }, passed: new Map<string, number>(), crowded: 0, cut: 0, painted: 0 };
        const nothingFits: number[] = [];
        let [swimmers, shallow, plants] = [0, 0, 0];
        for (let seed = 1; seed <= WORLDS; seed++) {
          const roster = rosterOf(seed);
          const { kit, composed, layers } = scene(route, stage, seed);
          const size = { w: layers.w, h: layers.h };
          const base = { roster, planetSeed: seed, salt: 1, route, regionKey: 'temperate', sizeClass, places: composed.slots, vegetation: true } as const;
          const [plain, roomy] = [planResidents(base), planResidents({ ...base, scene: size, band: sceneWater(layers), boxOf: boxFor })];
          const banked = route === 'land' || route === 'island';
          /** Where it is drawn, by the painter's own rule: part under the surface in the band of a bank. */
          const rectOf = (one: Resident): Rect | null => {
            const box = boxFor(one.genome);
            if (box === null) return null;
            const wet = banked && layers.water !== null && (one.setting === 'water' || one.setting === 'shore') && one.place.ground >= layers.water.first && one.place.ground <= layers.water.last;
            if (!wet) return rectAt(box, one.place, { mirrored: one.mirrored });
            if (one.setting === 'shore') return rectAt(box, one.place, { mirrored: one.mirrored, sunk: wadeRows(box.h, 'shore') });
            const across = rectAt(box, one.place, { mirrored: one.mirrored });
            return rectAt(box, one.place, { mirrored: one.mirrored, sunk: sunkOf(box, across, one.place.ground), below: true });
          };
          /** The rows of water the scene shows straight under a surface row between two columns: to the band's last row or the ground plane. */
          const under = (x0: number, x1: number, surface: number): number => {
            let rows = 0;
            for (let y = surface + 1; y <= layers.water!.last; y++, rows++) for (let x = x0; x <= x1; x++) if (layers.ground[y * layers.w + x] !== 0) return rows;
            return rows;
          };
          /** A swimmer's rows under the surface, by the rule written again here: all but its back (an eighth, 2 at least), or as many as the water holds. */
          const sunkOf = (box: Box, across: Rect, surface: number): number => Math.min(box.h - Math.min(box.h, Math.max(2, box.h >> 3)), under(across.x0, across.x1, surface));
          /** Whether the scene shows the band's water on every pixel of a box below the surface row. */
          const held = (rect: Rect, surface: number): boolean => {
            if (rect.y1 > layers.water!.last) return false;
            for (let y = surface + 1; y <= rect.y1; y++) for (let x = rect.x0; x <= rect.x1; x++) if (layers.ground[y * layers.w + x] !== 0) return false;
            return true;
          };
          const wrong = (plan: typeof plain): number => {
            const rects = plan.residents.flatMap((one) => { const rect = rectOf(one); return rect === null ? [] : [{ ...rect, ground: one.place.ground }]; });
            let bad = 0;
            rects.forEach((a, i) => {
              if (a.x0 < 0 || a.y0 < 0 || a.x1 >= size.w || a.y1 >= size.h) bad += 1;
              rects.forEach((b, j) => { if (i < j && clash(a, b)) bad += 1; });
            });
            return bad;
          };
          // The outcome: with room nothing is over another or out of the scene; without it, some are (counted).
          expect(wrong(roomy), `${source} ${route} ${stage} seed ${seed}`).toBe(0);
          // Plants are not part of room: every one stands where it stood.
          expect(roomy.flora, `${source} ${route} ${stage} seed ${seed}`).toEqual(plain.flora);
          plants += roomy.flora.length;
          // A swimmer is in the water it is drawn in: no row of it past the band's last, no pixel of it under the ground plane.
          for (const one of roomy.residents) {
            if (!banked || one.setting !== 'water' || layers.water === null) continue;
            swimmers += 1;
            const [box, rect] = [boxFor(one.genome)!, rectOf(one)!];
            expect(held(rect, one.place.ground), `${source} ${route} ${stage} swimmer of seed ${seed}`).toBe(true);
            // In the water: a third of it at least under the surface; to its back where the water is deep enough.
            const sunk = rect.y1 - one.place.ground;
            expect(sunk * 3, `${source} ${route} ${stage} swimmer of seed ${seed}`).toBeGreaterThanOrEqual(box.h);
            if (sunk < box.h - Math.max(2, box.h >> 3)) shallow += 1;
          }
          if (wrong(plain) > 0) count.crowded += 1;
          for (const one of roomy.residents) tiers.add(tier(one.genome));
          // Nobody is stood who was not asked for, on a place that is not the scene's, or two on one place.
          expect(roomy.residents.length).toBeLessThanOrEqual(plain.residents.length + roomy.gaps.filter((gap) => gap.startsWith('room:')).length);
          expect(new Set([...roomy.residents, ...roomy.flora].map((one) => `${one.place.x},${one.place.ground}`)).size).toBe(roomy.residents.length + roomy.flora.length);
          count.before += plain.residents.length;
          count.after += roomy.residents.length;
          if (plain.residents.length > 0) count.some.before += 1;
          if (roomy.residents.length > 0) count.some.after += 1;
          for (const gap of roomy.gaps) if (gap.startsWith('room:')) count.passed.set(gap, (count.passed.get(gap) ?? 0) + 1);
          // A world that stood someone before and stands no one now: no animal it met fits any place of its setting, alone in the empty scene.
          if (plain.residents.length > 0 && roomy.residents.length === 0) {
            nothingFits.push(seed);
            if (banked) {
              const liquidShore = (composed.slots.shore ?? []).length > 0;
              for (const genome of meetResidents(roster, seed, 1)) {
                const setting = residentSetting(genome, liquidShore);
                const kind = ({ land: 'ground', water: 'water', shore: 'shore', air: 'air' } as const)[setting];
                const box = boxFor(genome);
                for (const slot of composed.slots[kind] ?? []) {
                  const wet = box !== null && layers.water !== null && (setting === 'water' || setting === 'shore') && slot.ground >= layers.water.first && slot.ground <= layers.water.last;
                  const fitted = box !== null && [false, true].every((mirrored) => {
                    if (!wet) return fits(box, slot, [], size, { mirrored });
                    if (setting === 'shore') return fits(box, slot, [], size, { mirrored, sunk: wadeRows(box.h, 'shore') });
                    const sunk = sunkOf(box, rectAt(box, slot, { mirrored }), slot.ground);
                    return sunk * 3 >= box.h && fits(box, slot, [], size, { mirrored, sunk, below: true });
                  });
                  expect(fitted, `${source} ${route} ${stage} seed ${seed}`).toBe(false);
                }
              }
            }
          }
          // Painted, with the pack's own pictures, every twenty-fifth world: the painter cuts nothing at the frame.
          if (boxFor === pictured && seed % PAINT_EVERY === 0) {
            const picture = (genome: Genome, pose: string) => pictures.picture(genome, [], pose);
            const stood = [...roomy.residents, ...roomy.flora].map((one) => stoodResident(one, { pose: 'rest', mirrored: one.mirrored, gaps: [] }, picture));
            const frame = paintScene(layers, kit, 'day', route, { ...sceneCast(route, stood), falling: null, seed, ms: 0 });
            expect(frame.gaps, `${route} ${stage} seed ${seed}`).toEqual([]);
            count.painted += 1;
            const before = [...plain.residents, ...plain.flora].map((one) => stoodResident(one, { pose: 'rest', mirrored: one.mirrored, gaps: [] }, picture));
            if (paintScene(layers, kit, 'day', route, { ...sceneCast(route, before), falling: null, seed, ms: 0 }).gaps.length > 0) count.cut += 1;
          }
        }
        // The share of worlds with a resident is not below today's by more than the worlds where nothing fits.
        expect(count.some.after).toBe(count.some.before - nothingFits.length);
        const passed = [...count.passed].sort().map(([gap, n]) => `${gap} ${n}`).join(', ') || 'none';
        lines.push(`  ${source}, ${route} ${stage}: residents stood ${count.before} > ${count.after}; worlds with a resident ${count.some.before} > ${count.some.after} of ${WORLDS}; plants ${plants}, as before; passed over: ${passed}; worlds where animals were crowded or cut before ${count.crowded}${route === 'land' || route === 'island' ? `; swimmers in the water ${swimmers}, ${shallow} of them shown above their back for want of depth` : ''}`
          + (count.painted > 0 ? `; painted ${count.painted}, cut by the frame before ${count.cut}, after 0` : '')
          + (nothingFits.length > 0 ? `; nothing fits on ${nothingFits.length} worlds (seeds ${nothingFits.slice(0, 12).join(' ')}${nothingFits.length > 12 ? ' ...' : ''})` : ''));
      });
    }
  }
  it('every size was stood somewhere, the guardian\'s included; the counts are told', () => {
    console.log(['room proof:', ...lines].join('\n'));
    expect(lines).toHaveLength(SOURCES.length * ROUTES.length * CUTS.length);
    expect(tiers).toEqual(new Set(['small', 'medium', 'large', 'guardian']));
  });
});
