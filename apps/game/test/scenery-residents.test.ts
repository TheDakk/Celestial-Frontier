import { describe, expect, it } from 'vitest';
import { composeScene, parseSceneKit, type SceneSlot, type SlotKind } from '@cf/art-scene';
import { testCatalogue, testSceneKitText } from '@cf/art-testparts';
import { BIOME_PROFILES_V1 } from '@cf/domain-biome-profile';
import { earthLandingComposition, landingSalt } from '@cf/domain-landing';
import { buildTimeline } from '@cf/motion';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import recorded from '../../../fixtures/v1/recorded/landing-residents.json' with { type: 'json' };
import { FAUNA_FREE_RULE, RESIDENT_ALERT, pickFlora, pickResidents, planResidents, regionHasFauna, residentClass, residentPose, type Genome } from '../src/scenery';

const earth = (rosters as unknown as { earth: Genome[][] }).earth[0]!;
const every = [...new Map(Object.values(rosters as unknown as Record<string, Genome[][]>).flat(2).map((g) => [JSON.stringify(g), g])).values()];
const seeds = (genomes: readonly Genome[]): unknown[] => genomes.map((g) => g['seed']);
const kit = parseSceneKit(testSceneKitText('land'));
const places = (stage: 'wide' | 'tall'): Record<SlotKind, readonly SceneSlot[]> =>
  composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage, light: 'day', vegetation: true, water: 'liquid' }).slots;
const plan = (change: Partial<Parameters<typeof planResidents>[0]> = {}) => planResidents({
  roster: earth, planetSeed: 133, salt: landingSalt(0, 1, 1), route: 'land', regionKey: 'temperate', sizeClass: 'wide', places: places('wide'), vegetation: true, ...change,
});

type Pick = { group: 'pick'; roster: string; seed: number; salt: number; region: string | null; output: { land: number[]; aqua: number[]; air: number[]; flora: number[] } };
type Listed = { group: 'roster'; name: string; genomes: Genome[] };
const legacy = (recorded as unknown as { cases: Array<Pick | Listed> }).cases;
const listed = new Map(legacy.filter((one): one is Listed => one.group === 'roster').map((one) => [one.name, one.genomes]));
const picks = legacy.filter((one): one is Pick => one.group === 'pick');

describe('the legacy game\'s own picks, as recorded from it', () => {
  it('every recorded landing stands the same creatures and plants here: land, deep, deck and flora', () => {
    expect(picks.length).toBeGreaterThan(400);
    expect(new Set(picks.map((one) => one.output.land.join())).size).toBeGreaterThan(40);
    for (const one of picks) {
      const roster = listed.get(one.roster)!;
      const label = `${one.roster} seed ${one.seed} salt ${one.salt}`;
      expect(seeds(pickResidents(roster, one.seed, one.salt, 'land')), label).toEqual(one.output.land);
      expect(seeds(pickResidents(roster, one.seed, one.salt, 'island')), label).toEqual(one.output.land);
      expect(seeds(pickResidents(roster, one.seed, one.salt, 'reef')), label).toEqual(one.output.aqua);
      expect(seeds(pickResidents(roster, one.seed, one.salt, 'abyss')), label).toEqual(one.output.aqua);
      expect(seeds(pickResidents(roster, one.seed, one.salt, 'deck')), label).toEqual(one.output.air);
      expect(seeds(pickFlora(roster, 'land')), label).toEqual(one.output.flora);
    }
  });

  it('the region rolled changes nothing of the pick: the legacy reorder by family never runs', () => {
    for (const one of picks.filter((pick) => pick.region !== null)) {
      const bare = picks.find((other) => other.region === null && other.roster === one.roster && other.seed === one.seed && other.salt === one.salt)!;
      expect(one.output).toEqual(bare.output);
    }
  });

  it('an aquatic and an aerial plant are passed over for the next land plants', () => {
    const [plain, marked] = [listed.get('every')!, listed.get('every-marked')!];
    const flora = (roster: readonly Genome[]): Genome[] => roster.filter((g) => g['kingdom'] === 'flora');
    // The marked roster's first plant is aquatic and its second aerial; unmarked, those two are the ones stood.
    expect([flora(marked)[0]!['aq'], flora(marked)[1]!['af']]).toEqual([1, 1]);
    expect(seeds(pickFlora(plain, 'land'))).toEqual(seeds(flora(plain).slice(0, 2)));
    expect(seeds(pickFlora(marked, 'land'))).toEqual(seeds(flora(marked).filter((g) => !g['aq'] && !g['af']).slice(0, 2)));
    expect(seeds(pickFlora(marked, 'land'))).not.toEqual(seeds(pickFlora(plain, 'land')));
    expect(seeds(pickFlora(marked, 'land'))).toEqual(picks.find((one) => one.roster === 'every-marked')!.output.flora);
  });
});

describe('which creatures stand in a landing (the legacy game\'s picking)', () => {
  it('the land fauna, shuffled by the world and the landing\'s salt, the first three', () => {
    let different = 0;
    for (let view = 1; view <= 12; view++) {
      const salt = landingSalt(3, 2, view);
      const picked = pickResidents(earth, 133, salt, 'land');
      expect(picked).toHaveLength(3);
      expect(picked.every((g) => g['kingdom'] === 'fauna' && residentClass(g) === 'land')).toBe(true);
      if (JSON.stringify(seeds(picked)) !== JSON.stringify(seeds(pickResidents(earth, 133, landingSalt(3, 2, 1), 'land')))) different += 1;
    }
    // Another landing meets other locals.
    expect(different).toBeGreaterThan(5);
    // The shore stands the land's creatures too.
    expect(seeds(pickResidents(earth, 133, 7, 'island'))).toEqual(seeds(pickResidents(earth, 133, 7, 'land')));
  });

  it('the deep and the reef swim the first three swimmers in the roster\'s order, and a deck flies its first two flyers', () => {
    const swimmers = every.filter((g) => g['kingdom'] === 'fauna' && residentClass(g) === 'aqua');
    const flyers = every.filter((g) => g['kingdom'] === 'fauna' && residentClass(g) === 'air');
    expect(swimmers.length).toBeGreaterThan(3);
    expect(flyers.length).toBeGreaterThan(2);
    for (const salt of [1, 2, 99]) {
      expect(seeds(pickResidents(every, 7, salt, 'reef'))).toEqual(seeds(swimmers.slice(0, 3)));
      expect(seeds(pickResidents(every, 7, salt, 'abyss'))).toEqual(seeds(swimmers.slice(0, 3)));
      expect(seeds(pickResidents(every, 7, salt, 'deck'))).toEqual(seeds(flyers.slice(0, 2)));
    }
    // No land animal swims a reef, and no swimmer stands on the land.
    const earthSwimmers = earth.filter((g) => g['kingdom'] === 'fauna' && residentClass(g) === 'aqua');
    expect(seeds(pickResidents(earth, 133, 5, 'reef'))).toEqual(seeds(earthSwimmers.slice(0, 3)));
    expect(pickResidents(earth, 133, 5, 'land').some((g) => residentClass(g) !== 'land')).toBe(false);
  });

  it('the plants are the first two land plants of the roster, on the land and the shore only', () => {
    const plants = earth.filter((g) => g['kingdom'] === 'flora' && !g['aq'] && !g['af']);
    expect(plants.length).toBeGreaterThan(2);
    expect(seeds(pickFlora(earth, 'land'))).toEqual(seeds(plants.slice(0, 2)));
    expect(seeds(pickFlora(earth, 'island'))).toEqual(seeds(plants.slice(0, 2)));
    expect(pickFlora(earth, 'reef')).toEqual([]);
    expect(pickFlora(earth, 'deck')).toEqual([]);
  });
});

describe('where they stand', () => {
  it('three on a wide or a medium view and one on a compact one, each on a ground place the kit marks', () => {
    const wide = plan();
    expect(wide.residents).toHaveLength(3);
    expect(plan({ sizeClass: 'medium' }).residents).toHaveLength(3);
    const marked = places('wide').ground.map((slot) => `${slot.x},${slot.ground}`);
    expect(marked).toHaveLength(3);
    expect(wide.residents.map((r) => `${r.place.x},${r.place.ground}`).sort()).toEqual([...marked].sort());
    // Far to near.
    expect(wide.residents.map((r) => r.place.ground)).toEqual([...wide.residents.map((r) => r.place.ground)].sort((a, b) => a - b));
    const compact = plan({ sizeClass: 'compact', places: places('tall') });
    expect(compact.residents).toHaveLength(1);
    // The one that stands is the first the landing picked, on the first place the world takes.
    expect(compact.residents[0]!.genome['seed']).toBe(pickResidents(earth, 133, landingSalt(0, 1, 1), 'land')[0]!['seed']);
    expect([compact.residents[0]!.place.x, compact.residents[0]!.place.ground]).toEqual([places('tall').ground[0]!.x, places('tall').ground[0]!.ground]);
    expect(wide.gaps).toEqual([]);
  });

  it('a scene with fewer places than residents stands as many as it has places, and says so', () => {
    const two = { ...places('wide'), ground: places('wide').ground.slice(0, 2) };
    const short = plan({ places: two });
    expect(short.residents).toHaveLength(2);
    expect(short.gaps).toEqual(['places:ground']);
    expect(plan({ places: { ...places('wide'), ground: [] } }).residents).toEqual([]);
  });

  it('plants stand on the flora places, and none on a world with no plant life', () => {
    const stood = plan();
    expect(stood.flora).toHaveLength(2);
    expect(stood.flora.every((one) => one.kind === 'plant' && one.alertEveryMs === 0)).toBe(true);
    const marked = places('wide').flora.map((slot) => `${slot.x},${slot.ground}`);
    for (const one of stood.flora) expect(marked).toContain(`${one.place.x},${one.place.ground}`);
    expect(plan({ vegetation: false }).flora).toEqual([]);
  });

  it('the same landing stands the same residents, facing the same way', () => {
    expect(plan()).toEqual(plan());
    const facings = new Set<string>();
    for (let salt = 1; salt < 40; salt++) facings.add(plan({ salt }).residents.map((r) => (r.mirrored ? 'L' : 'R')).join(''));
    expect(facings.size).toBeGreaterThan(3);
  });
});

describe('a fauna-free region', () => {
  const free = Object.keys(BIOME_PROFILES_V1).filter((key) => !regionHasFauna(key));

  it('there are regions whose profile lists no fauna, and none is Earth\'s', () => {
    expect(free.length).toBeGreaterThan(0);
    for (const share of earthLandingComposition()) expect(free).not.toContain(share.biome.k);
  });

  it('a fauna-free region stands no resident', () => {
    for (const key of free) {
      const there = plan({ regionKey: key, faunaFree: 'none' });
      expect(there.residents, key).toEqual([]);
      // Its plants still stand.
      expect(there.flora.length, key).toBe(2);
    }
    // A region with fauna stands them under the same rule: the rule empties nothing else.
    expect(plan({ regionKey: 'temperate', faunaFree: 'none' }).residents).toHaveLength(3);
  });

  it('under the legacy rule a fauna-free region stands the world\'s animals, as every region does; the game is wired to that rule', () => {
    for (const key of free) expect(plan({ regionKey: key, faunaFree: 'legacy' }).residents, key).toHaveLength(3);
    expect(FAUNA_FREE_RULE).toBe('legacy');
    expect(plan({ regionKey: free[0]! }).residents).toHaveLength(3);
  });
});

describe('what a resident is doing', () => {
  const catalogue = testCatalogue();
  const one = plan().residents[0]!;

  it('it rests, and at the start of each of its alert periods it plays the motion kit\'s alert', () => {
    expect(one.alertEveryMs).toBeGreaterThanOrEqual(RESIDENT_ALERT.minGapMs);
    expect(one.alertEveryMs).toBeLessThan(RESIDENT_ALERT.maxGapMs);
    const size = one.genome['size'] as number;
    const alert = buildTimeline('quadruped', 'alert', size, new Set(['rest', 'alert']), false);
    const lasts = alert.frames.reduce((sum, frame) => sum + frame.holdMs, 0);
    expect(lasts).toBeGreaterThan(0);
    // A pack that draws the alert pose: the resident wears it for the action's length, then rests.
    const drawn = { ...catalogue, scaffolds: new Map([...catalogue.scaffolds].map(([id, scaffold]) => [id, { ...scaffold, poses: { ...scaffold.poses, alert: scaffold.poses['rest']! } }])) };
    expect(residentPose(one, drawn, 0, false).pose).toBe('alert');
    expect(residentPose(one, drawn, lasts - 1, false).pose).toBe('alert');
    expect(residentPose(one, drawn, lasts, false).pose).toBe('rest');
    expect(residentPose(one, drawn, one.alertEveryMs - 1, false).pose).toBe('rest');
    expect(residentPose(one, drawn, one.alertEveryMs, false).pose).toBe('alert');
    expect(residentPose(one, drawn, 0, false).gaps).toEqual([]);
  });

  it('a pack without the alert pose shows rest and counts the gap; reduced motion rests and counts none', () => {
    expect(residentPose(one, catalogue, 0, false)).toEqual({ pose: 'rest', mirrored: one.mirrored, gaps: ['pose:alert'] });
    expect(residentPose(one, catalogue, 0, true)).toEqual({ pose: 'rest', mirrored: one.mirrored, gaps: [] });
    expect(residentPose(one, catalogue, 3000, false).pose).toBe('rest');
  });

  it('a plant sways at rest and never looks up', () => {
    const plant = plan().flora[0]!;
    for (const ms of [0, 100, 7000]) expect(residentPose(plant, catalogue, ms, false).pose).toBe('rest');
  });
});
