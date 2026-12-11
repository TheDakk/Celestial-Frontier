import { describe, expect, it } from 'vitest';
import { composeScene, parseSceneKit, type ScenePlaces, type SceneSlot } from '@cf/art-scene';
import { testCatalogue, testSceneKitText } from '@cf/art-testparts';
import { BIOME_PROFILES_V1 } from '@cf/domain-biome-profile';
import { earthLandingComposition, landingSalt } from '@cf/domain-landing';
import { buildTimeline } from '@cf/motion';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import recorded from '../../../fixtures/v1/recorded/landing-residents.json' with { type: 'json' };
import {
  FAUNA_FREE_RULE, PLACEMENT_RULE, RESIDENT_ALERT, hasFlightPicture, mediaSetting, meetResidents, pickFlora, pickResidents, planResidents, regionHasFauna, residentClass, residentPose, residentSetting, type Genome,
} from '../src/scenery';
import { habOf, locoOf } from '@cf/domain-speciestraits';
import { ROWS, limbsOf, rowKey } from './scenery-setting-support';

const earth = (rosters as unknown as { earth: Genome[][] }).earth[0]!;
const every = [...new Map(Object.values(rosters as unknown as Record<string, Genome[][]>).flat(2).map((g) => [JSON.stringify(g), g])).values()];
const seeds = (genomes: readonly Genome[]): unknown[] => genomes.map((g) => g['seed']);
const kit = parseSceneKit(testSceneKitText('land'));
const places = (stage: 'wide' | 'tall', of = kit): ScenePlaces =>
  composeScene(of, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage, light: 'day', vegetation: true, water: 'liquid' }).slots;
const plan = (change: Partial<Parameters<typeof planResidents>[0]> = {}) => planResidents({
  roster: earth, planetSeed: 133, salt: landingSalt(0, 1, 1), route: 'land', regionKey: 'temperate', sizeClass: 'wide', places: places('wide'), vegetation: true, ...change,
});
/** The legacy game's placing: the land class alone, every one on a ground place. */
const old = (change: Partial<Parameters<typeof planResidents>[0]> = {}) => plan({ placement: 'legacy', ...change });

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

describe('where they stand under the legacy rule', () => {
  it('three on a wide or a medium view and one on a compact one, each on a ground place the kit marks', () => {
    const wide = old();
    expect(wide.residents).toHaveLength(3);
    expect(wide.residents.every((r) => r.setting === 'land')).toBe(true);
    expect(old({ sizeClass: 'medium' }).residents).toHaveLength(3);
    const marked = places('wide').ground.map((slot) => `${slot.x},${slot.ground}`);
    expect(marked).toHaveLength(3);
    expect(wide.residents.map((r) => `${r.place.x},${r.place.ground}`).sort()).toEqual([...marked].sort());
    // Far to near.
    expect(wide.residents.map((r) => r.place.ground)).toEqual([...wide.residents.map((r) => r.place.ground)].sort((a, b) => a - b));
    const compact = old({ sizeClass: 'compact', places: places('tall') });
    expect(compact.residents).toHaveLength(1);
    // The one that stands is the first the landing picked, on the first place the world takes.
    expect(compact.residents[0]!.genome['seed']).toBe(pickResidents(earth, 133, landingSalt(0, 1, 1), 'land')[0]!['seed']);
    expect([compact.residents[0]!.place.x, compact.residents[0]!.place.ground]).toEqual([places('tall').ground[0]!.x, places('tall').ground[0]!.ground]);
    expect(wide.gaps).toEqual([]);
  });

  it('a scene with fewer places than residents stands as many as it has places, and says so', () => {
    const two = { ...places('wide'), ground: places('wide').ground.slice(0, 2) };
    const short = old({ places: two });
    expect(short.residents).toHaveLength(2);
    expect(short.gaps).toEqual(['places:ground']);
    expect(old({ places: { ...places('wide'), ground: [] } }).residents).toEqual([]);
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

describe('placement by setting (the named improvement on the legacy game)', () => {
  const fauna = earth.filter((g) => g['kingdom'] === 'fauna');
  const landOnly = fauna.filter((g) => residentClass(g) === 'land');
  /** A roster of Earth animals by name, each a land-class genome of its own seed: only the name says where it lives. */
  const zoo = (names: readonly string[]): Genome[] => names.map((name, i) => ({ ...landOnly[i % landOnly.length]!, seed: 9000 + i, _earthName: name }));
  const nameOf = (r: { genome: Genome }): string => String(r.genome['_earthName']);
  const at = (slot: { x: number; ground: number }): string => `${slot.x},${slot.ground}`;
  const marked = (kind: 'ground' | 'water' | 'air' | 'shore', of: ScenePlaces = places('wide')): string[] => (of[kind] ?? []).map(at);
  /** The test kit with two shore places marked on its waterline, both in the wide cut. */
  const shoreKit = parseSceneKit(testSceneKitText('land').replace('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore0 shore 250 320\nslot shore1 shore 500 325'));
  const SALTS = Array.from({ length: 120 }, (_, i) => i + 1);

  it('the game is wired to it; the legacy rule is still reachable and stands other residents', () => {
    expect(PLACEMENT_RULE).toBe('setting');
    expect(plan()).toEqual(plan({ placement: 'setting' }));
    expect(SALTS.some((salt) => JSON.stringify(plan({ salt })) !== JSON.stringify(old({ salt })))).toBe(true);
  });

  it('an Earth animal lives where its profile says: the first medium, and at the shore when it is of both the ground and the water', () => {
    const setting = (name: string, shore: boolean) => residentSetting({ ...landOnly[0]!, _earthName: name }, shore);
    for (const shore of [true, false]) {
      expect(setting('Sea Urchin', shore)).toBe('water');
      expect(setting('Carp', shore)).toBe('water');
      expect(setting('Civet', shore)).toBe('land');
    }
    // Ground first or water first, and a duck of all three: each is of both the ground and the water.
    for (const name of ['Platypus', 'Seal', 'Duck']) {
      expect(setting(name, true), name).toBe('shore');
      expect(setting(name, false), name).toBe('land');
    }
    // A species with no profile goes by its genes (the hand table of scenery-setting-support.ts): a swimmer or a
    // walker of a wet home in the water (at the shore when its drawn body stands on a surface and a shore place is free), a flyer on the ground at rest, the rest on the land.
    const stands = (media: string, shore: boolean): string => ({ ground: 'land', 'air+ground': 'land', water: 'water', 'water+air': 'water', 'ground+water': shore ? 'shore' : 'water', 'ground+water+air': shore ? 'shore' : 'water' })[media]!;
    const met = new Set<string>();
    for (const genome of every.filter((g) => g['kingdom'] === 'fauna')) {
      const names = genome as Record<string, unknown>;
      const row = ROWS.find((one) => one.x === Boolean(genome['x']) && one.move === locoOf(names) && one.home === habOf(names))!;
      const media = row.media[limbsOf(genome)];
      met.add(media);
      for (const shore of [true, false]) {
        expect(residentSetting(genome, shore), rowKey(row.x, row.move, row.home)).toBe(stands(media, shore));
        expect(residentSetting({ ...genome, _earthName: 'No Such Animal' }, shore)).toBe(stands(media, shore));
      }
    }
    expect(met).toEqual(new Set(['ground', 'water', 'air+ground', 'ground+water', 'water+air', 'ground+water+air']));
  });

  it('near birds stand: with no flight picture a flyer that is also of the ground stands on the ground, and only one of the air alone is in the air', () => {
    // No species has a flight picture today.
    for (const genome of every) expect(hasFlightPicture(genome)).toBe(false);
    const bird = (name: string): Genome => ({ ...landOnly[0]!, _earthName: name });
    for (const name of ['Kingfisher', 'Pheasant', 'Bat', 'Eagle']) {
      expect(hasFlightPicture(bird(name)), name).toBe(false);
      for (const shore of [true, false]) {
        expect(residentSetting(bird(name), shore), name).toBe('land');
        // With a flight picture, and nothing else changed, it is in the air.
        expect(residentSetting(bird(name), shore, true), name).toBe('air');
      }
    }
    // By the media alone: air only stays in the air; air and water, not ground, is in the water; air and ground on the ground.
    for (const shore of [true, false]) {
      expect([mediaSetting(['air'], shore, false), mediaSetting(['air', 'water'], shore, false), mediaSetting(['air', 'ground'], shore, false)]).toEqual(['air', 'water', 'land']);
      expect([mediaSetting(['air'], shore, true), mediaSetting(['air', 'water'], shore, true), mediaSetting(['air', 'ground'], shore, true)]).toEqual(['air', 'air', 'air']);
      // The air not first is not a flyer's rule: the first medium, with or without a flight picture.
      for (const flies of [true, false]) expect([mediaSetting(['water', 'air'], shore, flies), mediaSetting(['ground', 'air'], shore, flies), mediaSetting(['water'], shore, flies)]).toEqual(['water', 'land', 'water']);
    }
    // Of ground and water both, the shore comes first, flight picture or none.
    for (const flies of [true, false]) expect([mediaSetting(['air', 'water', 'ground'], true, flies), mediaSetting(['air', 'water', 'ground'], false, flies)]).toEqual(['shore', 'land']);
    // In a landing: the birds stand on ground places, each with the land's setting (so the painter gives it a shadow), and no air place is taken.
    const roster = zoo(['Kingfisher', 'Pheasant', 'Eagle', 'Civet', 'Sea Urchin']);
    let birds = 0;
    for (const salt of SALTS) {
      const stood = plan({ roster, salt });
      for (const one of stood.residents) {
        expect(one.setting).not.toBe('air');
        expect(marked('air')).not.toContain(at(one.place));
        if (['Kingfisher', 'Pheasant', 'Eagle'].includes(nameOf(one))) { expect(one.setting).toBe('land'); expect(marked('ground')).toContain(at(one.place)); birds += 1; }
      }
      // The same landing once they have flight pictures: a bird it stands is on an air place.
      for (const one of plan({ roster, salt, flight: () => true }).residents.filter((r) => ['Kingfisher', 'Pheasant', 'Eagle'].includes(nameOf(r)))) {
        expect(one.setting).toBe('air');
        expect(marked('air')).toContain(at(one.place));
      }
    }
    expect(birds).toBeGreaterThan(100);
  });

  it('a sea urchin is never on a ground place: it is in the water, or it does not stand', () => {
    const roster = zoo(['Sea Urchin', 'Civet', 'Sea Urchin', 'Jaguar', 'Wolf', 'Sea Urchin', 'Kingfisher']);
    let inWater = 0;
    for (const salt of SALTS) {
      for (const stage of ['wide', 'tall'] as const) {
        const stood = plan({ roster, salt, places: places(stage), sizeClass: stage === 'wide' ? 'wide' : 'compact' });
        for (const one of stood.residents.filter((r) => nameOf(r) === 'Sea Urchin')) {
          expect(marked('ground', places(stage))).not.toContain(at(one.place));
          expect(marked('water', places(stage))).toContain(at(one.place));
          expect(one.setting).toBe('water');
          inWater += 1;
        }
        for (const one of stood.residents.filter((r) => nameOf(r) !== 'Sea Urchin' && nameOf(r) !== 'Kingfisher')) expect(marked('ground', places(stage))).toContain(at(one.place));
      }
      // A scene with no water place stands no urchin at all, and its three are the others.
      const dry = plan({ roster, salt, places: { ...places('wide'), water: [] } });
      expect(dry.residents.map(nameOf)).not.toContain('Sea Urchin');
      expect(dry.residents).toHaveLength(3);
      // Frozen or gone, the water holds nobody.
      for (const water of ['frozen', 'none'] as const) expect(plan({ roster, salt, water }).residents.map(nameOf), water).not.toContain('Sea Urchin');
    }
    expect(inWater).toBeGreaterThan(100);
    // Under the legacy rule the same urchin stands on the ground: the fault the improvement cures.
    expect(SALTS.some((salt) => old({ roster, salt }).residents.some((r) => nameOf(r) === 'Sea Urchin' && marked('ground').includes(at(r.place))))).toBe(true);
  });

  it('each takes the next free place of its own setting, in the order the landing meets them', () => {
    const roster = zoo(['Kingfisher', 'Civet', 'Sea Urchin', 'Jaguar', 'Carp', 'Wolf', 'Swift', 'Fox']);
    for (const salt of SALTS) {
      const met = meetResidents(roster, 133, salt);
      expect(seeds(met).sort()).toEqual(seeds(roster).sort());
      const free = { land: [...marked('ground')], water: [...marked('water')], air: [...marked('air')] };
      const expected: string[] = [];
      for (const genome of met) {
        if (expected.length === 3) break;
        const place = free[residentSetting(genome, false) as 'land' | 'water' | 'air'].shift();
        if (place !== undefined) expected.push(`${String(genome['seed'])}@${place}`);
      }
      const stood = plan({ roster, salt });
      expect(stood.residents.map((r) => `${String(r.genome['seed'])}@${at(r.place)}`).sort(), `salt ${salt}`).toEqual(expected.sort());
      expect(stood.residents.map((r) => r.place.ground)).toEqual([...stood.residents.map((r) => r.place.ground)].sort((a, b) => a - b));
      expect(stood.gaps).toEqual([]);
    }
    // The shuffle is the legacy landing's own stream: a roster of land animals alone is met in the legacy order.
    for (const salt of SALTS.slice(0, 20)) expect(seeds(meetResidents(landOnly, 133, salt)).slice(0, 3)).toEqual(seeds(pickResidents(landOnly, 133, salt, 'land')));
  });

  it('one with no free place of its setting is passed over for the next, never moved to another setting', () => {
    // Five flyers, each with a flight picture, and one civet on a scene with two air places: two fly, the civet stands, nobody else.
    const flight = (): boolean => true;
    const roster = zoo(['Kingfisher', 'Swift', 'Eagle', 'Owl', 'Bat', 'Civet']);
    expect(marked('air')).toHaveLength(2);
    for (const salt of SALTS) {
      const stood = plan({ roster, salt, flight });
      expect(stood.residents).toHaveLength(3);
      const flyers = stood.residents.filter((r) => r.setting === 'air');
      expect(flyers.map((r) => at(r.place)).sort()).toEqual([...marked('air')].sort());
      expect(stood.residents.filter((r) => nameOf(r) === 'Civet').map((r) => r.setting)).toEqual(['land']);
      for (const one of stood.residents) expect(marked(one.setting === 'air' ? 'air' : 'ground')).toContain(at(one.place));
    }
    // With nobody but flyers the view holds two, and says which kind of place ran out.
    const birds = plan({ roster: zoo(['Kingfisher', 'Swift', 'Eagle', 'Owl']), flight });
    expect(birds.residents).toHaveLength(2);
    expect(birds.residents.every((r) => r.setting === 'air')).toBe(true);
    expect(birds.gaps).toEqual(['places:air']);
    // No place of its setting at all: it does not stand, on any place.
    const none = plan({ roster: zoo(['Kingfisher', 'Swift', 'Sea Urchin']), flight, places: { ...places('wide'), air: [], water: [] } });
    expect(none.residents).toEqual([]);
    expect(none.gaps).toEqual(['places:air', 'places:water']);
  });

  it('an animal of both the ground and the water stands at the shore where the scene has a shore place, else on the ground', () => {
    const roster = zoo(['Platypus', 'Civet', 'Otter', 'Seal', 'Jaguar']);
    const withShore = places('wide', shoreKit);
    expect(marked('shore', withShore)).toHaveLength(2);
    expect(places('wide').shore).toBeUndefined();
    let shore = 0;
    for (const salt of SALTS) {
      const stood = plan({ roster, salt, places: withShore });
      for (const one of stood.residents) {
        const amphibious = ['Platypus', 'Otter', 'Seal'].includes(nameOf(one));
        expect(one.setting, nameOf(one)).toBe(amphibious ? 'shore' : 'land');
        expect(marked(amphibious ? 'shore' : 'ground', withShore)).toContain(at(one.place));
        if (amphibious) shore += 1;
      }
      // Three are of the shore and the scene has two shore places: never more than two stand there.
      expect(stood.residents.filter((r) => r.setting === 'shore').length).toBeLessThanOrEqual(2);
      // A kit that marks no shore place: every one of them is on the ground, and none in the water.
      const plainKit = plan({ roster, salt });
      expect(plainKit.residents).toHaveLength(3);
      for (const one of plainKit.residents) {
        expect(one.setting).toBe('land');
        expect(marked('ground')).toContain(at(one.place));
      }
      // The water frozen or gone, on the kit WITH shore places: they hold nobody, and the amphibians stand on the
      // ground with the rest, three in all: none is passed over for a shore place that is not there to take.
      for (const water of ['frozen', 'none'] as const) {
        const iced = plan({ roster, salt, places: withShore, water });
        expect(iced.residents, `${water} salt ${salt}`).toHaveLength(3);
        expect(seeds(iced.residents.map((r) => r.genome))).toEqual(seeds(plan({ roster, salt }).residents.map((r) => r.genome)));
        for (const one of iced.residents) { expect(one.setting).toBe('land'); expect(marked('ground', withShore)).toContain(at(one.place)); }
        expect(iced.gaps).toEqual([]);
      }
    }
    expect(shore).toBeGreaterThan(100);
  });

  it('a compact view holds one, the first the landing meets that has a place', () => {
    const roster = zoo(['Sea Urchin', 'Kingfisher', 'Civet', 'Jaguar']);
    for (const salt of SALTS.slice(0, 40)) {
      const compact = plan({ roster, salt, sizeClass: 'compact', places: places('tall') });
      expect(compact.residents).toHaveLength(1);
      expect(compact.residents[0]!.genome['seed']).toBe(meetResidents(roster, 133, salt)[0]!['seed']);
    }
  });

  it('the legacy switch stands the legacy game\'s recorded picks, every one on a ground place', () => {
    let compared = 0;
    for (const one of picks) {
      const roster = listed.get(one.roster)!;
      const stood = old({ roster, planetSeed: one.seed, salt: one.salt, regionKey: one.region });
      expect(seeds(stood.residents.map((r) => r.genome)).sort(), `${one.roster} seed ${one.seed} salt ${one.salt}`).toEqual([...one.output.land].sort());
      for (const r of stood.residents) expect(marked('ground')).toContain(at(r.place));
      compared += stood.residents.length;
    }
    expect(compared).toBeGreaterThan(800);
    // And the improvement does not: on some recorded landing it stands a swimmer or a flyer the legacy game never showed there.
    expect(picks.some((one) => plan({ roster: listed.get(one.roster)!, planetSeed: one.seed, salt: one.salt }).residents.some((r) => r.setting !== 'land'))).toBe(true);
  });

  it('under the legacy rule the deep, the reef and a deck are the legacy game\'s; under placement by setting they stand by media (scenery-floor.test.ts)', () => {
    for (const route of ['reef', 'abyss', 'deck'] as const) {
      const scene = composeScene(parseSceneKit(testSceneKitText(route)), { worldSeed: 7, regionKey: 'coral', route, stage: 'wide', light: 'day', vegetation: true, water: 'liquid' }).slots;
      const [now, then] = [plan({ roster: every, route, places: scene }), old({ roster: every, route, places: scene })];
      expect(then.residents.length).toBeGreaterThan(0);
      expect(then.flora).toEqual([]);
      expect(seeds(then.residents.map((r) => r.genome)).sort()).toEqual(seeds(pickResidents(every, 133, landingSalt(0, 1, 1), route).slice(0, then.residents.length)).sort());
      expect(new Set(then.residents.map((r) => r.setting))).toEqual(new Set([route === 'deck' ? 'air' : 'water']));
      // The rule in force is the other: who stands is read from the media, and on the sea floor plants stand too.
      if (route !== 'deck') expect(now).not.toEqual(then);
      expect(now.residents.length).toBeGreaterThan(0);
    }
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
  const one = old().residents[0]!;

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
