import { describe, expect, it } from 'vitest';
import { composeScene, parseSceneKit, type ScenePlaces } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import { EX_HABITAT_STATE, EX_LOCO_STATE, HABITAT_STATE, LOCO_STATE, resolveBody, seedShape, standsOnSurface } from '@cf/art-recipe';
import { FA_BODY } from '@cf/domain-speciestraits';
import { PLACEMENT_RULE, hasFlightPicture, mediaOf, planResidents, residentClass, residentMedia, residentSetting, type Genome } from '../src/scenery';
import { BODIES, CHANGED_LINES, EX_HOMES, EX_MOVES, HOMES, MOVES, ROWS, changeLine, genomeOf, rowKey } from './scenery-setting-support';
import { worldSweepBudget } from '../../../tests/support/budget';

// These tests sweep worlds, seeds and landings: all work and no waiting (tests/support/budget.ts).
worldSweepBudget();

// Placement by setting over whole worlds: the rules read a species' media alone, whatever its origin, and a kit that
// lacks a kind of place says so.
const WORLDS = Object.entries(rosters as unknown as Record<string, Genome[][]>).flatMap(([name, epochs]) => epochs.map((roster, epoch) => ({ name: `${name} ${epoch}`, roster })));
const kit = parseSceneKit(testSceneKitText('land'));
const places = (stage: 'wide' | 'tall'): ScenePlaces => composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage, light: 'day', vegetation: true, water: 'liquid' }).slots;
const at = (slot: { x: number; ground: number }): string => `${slot.x},${slot.ground}`;
const plan = (change: Partial<Parameters<typeof planResidents>[0]>) => planResidents({
  roster: [], planetSeed: 133, salt: 1, route: 'land', regionKey: 'temperate', sizeClass: 'wide', places: places('wide'), vegetation: true, ...change,
});
const fauna = (roster: readonly Genome[]): Genome[] => roster.filter((g) => g['kingdom'] === 'fauna');
const flyer = (genome: Genome): boolean => residentMedia(genome)[0] === 'air';
/** An Earth bird: a land-class genome with a bird's name, so only its name says it flies. */
const bird = (from: Genome, name: string, seed: number): Genome => ({ ...from, seed, _earthName: name });
const SALTS = Array.from({ length: 40 }, (_, i) => i + 1);

describe('the media of a species', () => {
  it('rule 1: every movement row in every habitat row, on every body, gives the media the hand table states, in order', () => {
    expect(ROWS).toHaveLength(18 * 19 + 9 * 9);
    expect(BODIES.map((body) => body[0])).toEqual(FA_BODY);
    for (const row of ROWS) BODIES.forEach(([body, limbs], gene) => expect([...mediaOf(genomeOf(row, gene))].join('+'), `${rowKey(row.x, row.move, row.home)}, ${body}`).toBe(row.media[limbs]));
    // No genome is left without a medium, whatever its genes: missing, out of range, not numbers.
    for (const genome of [{}, { loco: -1, habitat: 400 }, { loco: 'x', habitat: null, x: 1 }, { loco: 2.5, habitat: NaN, body: 'y' }]) expect(mediaOf(genome).size).toBeGreaterThan(0);
    // The plain cases by name: a walker of a wet home is in the water when it is drawn as a fish, at the shore when it has legs.
    const of = (move: string, home: string, limbs: 'limbed' | 'limbless'): string => ROWS.find((row) => !row.x && row.move === move && row.home === home)!.media[limbs];
    expect([of('grazers', 'open grassland plains', 'limbless'), of('swimmers', 'desert dunes', 'limbless'), of('gliders', 'desert dunes', 'limbless'), of('grazers', 'coastal shallows', 'limbless'), of('grazers', 'coastal shallows', 'limbed')])
      .toEqual(['ground', 'water', 'air+ground', 'water', 'ground+water']);
  });

  it('the hand table of bodies is the body each is drawn with: on a surface in the water exactly where the recipe asks for legs or the family stands on its own', () => {
    const wet = ROWS.find((row) => !row.x && row.move === 'grazers' && row.home === 'the open ocean')!;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) for (const limbs of [0, 1, 2, 3, 4, 5]) BODIES.forEach(([body, kind], gene) => {
      const genome = { ...genomeOf(wet, gene), seed, limbs };
      const drawn = resolveBody(genome, seedShape(genome));
      expect(drawn.aquatic).toBe(true);
      // On a surface: the legs it is asked for, or a family whose one drawn shape stands on legs or a foot.
      expect(drawn.limbs > 0 || drawn.family === 'crustacean' || drawn.family === 'radial' ? 'limbed' : 'limbless', `${body} seed ${seed}`).toBe(kind);
      expect(standsOnSurface(drawn), `${body} seed ${seed}`).toBe(kind === 'limbed');
      expect(drawn.limbs > 0).toBe(body === 'many-segmented');
    });
  });

  it('the hand table is the row tables: a walking row is neither aquatic nor airborne, a wet home aquatic, a sky home airborne', () => {
    for (const [mine, theirs, kinds] of [[MOVES, LOCO_STATE, ['walk', 'swim', 'fly']], [EX_MOVES, EX_LOCO_STATE, ['walk', 'swim', 'fly']], [HOMES, HABITAT_STATE, ['dry', 'wet', 'sky']], [EX_HOMES, EX_HABITAT_STATE, ['dry', 'wet', 'sky']]] as const) {
      expect(mine.map((row) => row[0])).toEqual(theirs.map((row) => row[0]));
      mine.forEach((row, i) => expect(row[1], row[0]).toBe(kinds[theirs[i]![1] ? 1 : theirs[i]![2] ? 2 : 0]));
    }
  });

  it('rule 2: a name with a profile keeps its profile\'s media whatever its genes; one without goes by rule 1', () => {
    for (const row of ROWS) {
      const genome = genomeOf(row);
      expect([...mediaOf({ ...genome, _earthName: 'Sea Urchin' })]).toEqual(['water']);
      expect([...mediaOf({ ...genome, _earthName: 'Kingfisher' })]).toEqual(['air', 'ground']);
      expect([...mediaOf({ ...genome, _earthName: 'Sea Spider' })]).toEqual(['water', 'ground']);
      expect([...mediaOf({ ...genome, _earthName: 'No Such Animal' })].join('+')).toBe(row.media.limbless);
    }
  });

  it('the media a landing reads are the rule\'s under placement by setting and the legacy class\'s under the legacy rule', () => {
    expect(PLACEMENT_RULE).toBe('setting');
    const all = WORLDS.flatMap((world) => fauna(world.roster));
    expect(new Set(all.map(residentClass))).toEqual(new Set(['land', 'aqua', 'air']));
    for (const genome of all) {
      expect(genome['_earthName']).toBeUndefined();
      expect(residentMedia(genome)).toEqual([...mediaOf(genome)]);
      expect(residentMedia(genome, 'setting')).toEqual([...mediaOf(genome)]);
      expect(residentMedia(genome, 'legacy')).toEqual({ land: ['ground'], aqua: ['water'], air: ['air', 'ground'] }[residentClass(genome)]);
      // The legacy rule reads a profile too, as it did.
      expect(residentMedia({ ...genome, _earthName: 'Sea Urchin' }, 'legacy')).toEqual(['water']);
      expect(residentMedia({ ...genome, _earthName: 'No Such Animal' }, 'legacy')).toEqual(residentMedia(genome, 'legacy'));
    }
  });

  it('the pairs of rows and bodies whose media differ from the legacy class\'s are exactly the hand list', () => {
    // Body 0 is drawn as a fish in the water, body 5 with six legs: one of each kind stands for the kind (the test above).
    const lines = ROWS.flatMap((row) => ([[0, 'limbless'], [5, 'limbed']] as const).flatMap(([body, limbs]) => {
      const was = residentMedia(genomeOf(row, body), 'legacy').join('+');
      const now = [...mediaOf(genomeOf(row, body))].join('+');
      return was === now ? [] : [changeLine(row.x, row.move, row.home, limbs, was, now)];
    })).sort();
    expect(lines).toEqual(CHANGED_LINES);
    expect(new Set(CHANGED_LINES).size).toBe(CHANGED_LINES.length);
  });
});

describe('near birds stand, for every species', () => {
  it('no resident of any world takes an air place while no species has a flight picture: a flyer stands on a ground place, as of the land', () => {
    let flyers = 0;
    for (const world of WORLDS) {
      const air = fauna(world.roster).filter(flyer);
      for (const genome of world.roster) expect(hasFlightPicture(genome)).toBe(false);
      for (const genome of air) for (const shore of [true, false]) expect(residentSetting(genome, shore)).toBe('land');
      for (const stage of ['wide', 'tall'] as const) for (const salt of SALTS) {
        const scene = places(stage);
        const stood = plan({ roster: world.roster, salt, places: scene, sizeClass: stage === 'wide' ? 'wide' : 'compact' });
        expect(stood.residents.length, `${world.name} ${stage} salt ${salt}`).toBe(stage === 'wide' ? 3 : 1);
        for (const one of stood.residents) {
          expect(one.setting, `${world.name} salt ${salt}`).not.toBe('air');
          expect(scene.air.map(at)).not.toContain(at(one.place));
          if (!flyer(one.genome)) continue;
          expect(one.setting).toBe('land');
          expect(scene.ground.map(at)).toContain(at(one.place));
          flyers += 1;
        }
      }
    }
    // The worlds do have generated flyers, and landings do stand them: on the ground.
    expect(WORLDS.filter((world) => fauna(world.roster).some(flyer)).length).toBeGreaterThan(6);
    expect(flyers).toBeGreaterThan(300);
  });

  it('with flight pictures the generated flyers and the Earth birds are back on air places, and nobody else moves', () => {
    let [seeded, named] = [0, 0];
    for (const world of WORLDS) {
      const land = fauna(world.roster).find((g) => residentClass(g) === 'land')!;
      // The world's own animals and two Earth birds.
      const roster = [...world.roster, bird(land, 'Kingfisher', 900001), bird(land, 'Pheasant', 900002)];
      for (const salt of SALTS) {
        const scene = places('wide');
        const [grounded, flying] = [plan({ roster, salt }), plan({ roster, salt, flight: () => true })];
        for (const one of grounded.residents) expect(scene.air.map(at)).not.toContain(at(one.place));
        for (const one of flying.residents) {
          const flies = flyer(one.genome);
          expect(one.setting === 'air', `${world.name} salt ${salt}`).toBe(flies);
          expect(scene.air.map(at).includes(at(one.place))).toBe(flies);
          if (flies && typeof one.genome['_earthName'] === 'string') named += 1; else if (flies) seeded += 1;
        }
        // A landing that meets no flyer among those it stands is the same under either state of the predicate.
        if (!grounded.residents.some((r) => flyer(r.genome)) && !flying.residents.some((r) => flyer(r.genome))) expect(flying).toEqual(grounded);
      }
      // One predicate for both: on for the generated alone, the Earth birds still stand, and the other way about.
      const only = (pick: (genome: Genome) => boolean) => SALTS.flatMap((salt) => plan({ roster, salt, flight: pick }).residents).filter((r) => r.setting === 'air');
      expect(only((g) => typeof g['_earthName'] !== 'string').every((r) => typeof r.genome['_earthName'] !== 'string')).toBe(true);
      expect(only((g) => typeof g['_earthName'] === 'string').every((r) => typeof r.genome['_earthName'] === 'string')).toBe(true);
    }
    expect(seeded).toBeGreaterThan(100);
    expect(named).toBeGreaterThan(100);
  });
});

describe('a kit that lacks a kind of place says so', () => {
  const land = fauna(WORLDS[0]!.roster).filter((g) => residentClass(g) === 'land');
  const zoo = (names: readonly string[]): Genome[] => names.map((name, i) => ({ ...land[i % land.length]!, seed: 9000 + i, _earthName: name }));
  const scene = places('wide');

  it('a species the landing met needed a kind the scene marks no place of: the gap is told once, though the view is full', () => {
    const roster = zoo(['Sea Urchin', 'Carp', 'Civet', 'Jaguar', 'Wolf', 'Fox']);
    let [told, silent] = [0, 0];
    for (const salt of SALTS) {
      const dry = plan({ roster, salt, places: { ...scene, water: [] } });
      expect(dry.residents).toHaveLength(3);
      // Told exactly when a swimmer was met before the view filled: the first three it stands are then not the first three it met.
      const full = plan({ roster, salt });
      const met = JSON.stringify(dry.residents.map((r) => r.genome['seed'])) !== JSON.stringify(full.residents.map((r) => r.genome['seed']));
      expect(dry.gaps, `salt ${salt}`).toEqual(met ? ['places:water'] : []);
      if (met) told += 1; else silent += 1;
      // The scene that has water places stands them and tells nothing.
      expect(full.gaps).toEqual([]);
    }
    expect(told).toBeGreaterThan(10);
    expect(silent).toBeGreaterThan(0);
    // The air likewise, once flyers fly; two kinds lacking are both told, each once, in order.
    const birds = zoo(['Kingfisher', 'Swift', 'Sea Urchin', 'Carp', 'Civet', 'Jaguar', 'Wolf']);
    const bare = SALTS.map((salt) => plan({ roster: birds, salt, flight: () => true, places: { ...scene, water: [], air: [] } }));
    for (const one of bare) expect(one.residents).toHaveLength(3);
    expect(bare.some((one) => JSON.stringify(one.gaps) === JSON.stringify(['places:air', 'places:water']))).toBe(true);
    expect(new Set(bare.flatMap((one) => one.gaps))).toEqual(new Set(['places:air', 'places:water']));
  });

  it('places that are there and merely taken, or not free under ice, are no gap for a full view; they are for a short one', () => {
    // Four swimmers and three of the land on a scene with two water places: every landing fills, some pass a swimmer over.
    const roster = zoo(['Sea Urchin', 'Carp', 'Prawn', 'Brittle Star', 'Civet', 'Jaguar', 'Wolf']);
    expect(scene.water).toHaveLength(2);
    let passed = 0;
    for (const salt of SALTS) {
      const stood = plan({ roster, salt });
      expect(stood.residents).toHaveLength(3);
      expect(stood.gaps, `salt ${salt}`).toEqual([]);
      if (stood.residents.filter((r) => r.setting === 'water').length === 2 && stood.residents.some((r) => r.setting === 'land')) passed += 1;
      // Frozen: the water places are marked but not free. The view fills from the land: no gap.
      const iced = plan({ roster, salt, water: 'frozen' });
      expect(iced.residents).toHaveLength(3);
      expect(iced.gaps).toEqual([]);
    }
    expect(passed).toBeGreaterThan(0);
    // Nobody but swimmers: two stand, the view is short, and the kind that ran out is told.
    const short = plan({ roster: zoo(['Sea Urchin', 'Carp', 'Prawn', 'Brittle Star']) });
    expect([short.residents.length, short.gaps]).toEqual([2, ['places:water']]);
    // Under ice the same four leave it empty, and say why.
    const iced = plan({ roster: zoo(['Sea Urchin', 'Carp', 'Prawn', 'Brittle Star']), water: 'frozen' });
    expect([iced.residents.length, iced.gaps]).toEqual([0, ['places:water']]);
  });
});
