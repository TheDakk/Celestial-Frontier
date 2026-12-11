import { describe, expect, it } from 'vitest';
import { PIXEL_EYE, type Catalogue } from '@cf/art-format';
import { composeScene, parseSceneKit, sceneLighting, submergedColour, stoodColours, type ScenePlaces } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import { mediaOf, paintScene, pickFlora, pickResidents, planResidents, residentSetting, sceneCast, sceneLayers, type Genome, type Stood } from '../src/scenery';

// The sea floor (the plan's rule 6): on the reef and in the deep, under placement by setting, the animals that stand
// on a surface and live in water take the kit's ground places, swimmers its water places, and the plants rooted on
// the bed its flora places; on the floor nothing has a shadow and everything is seen through the water.
const ROUTES = ['reef', 'abyss'] as const;
const slotsOf = (route: 'land' | 'island' | 'reef' | 'abyss' | 'deck', stage: 'wide' | 'tall' = 'wide'): ScenePlaces =>
  composeScene(parseSceneKit(testSceneKitText(route)), { worldSeed: 133, regionKey: 'temperate', route, stage, light: 'day', vegetation: true, water: 'liquid' }).slots;
const at = (slot: { x: number; ground: number }): string => `${slot.x},${slot.ground}`;
let next = 5000;
const animal = (genes: Genome): Genome => ({ kingdom: 'fauna', seed: next++, ...genes });
// Movement 0 is grazers, 3 gliders, 4 swimmers; habitat 1 the plains, 10 the open ocean; body 0 is drawn as a fish in
// the water, 1 as a crab or a lobster, 5 as an insect, 15 as an anemone, an urchin, a coral or a sea cucumber.
const crab = (): Genome => animal({ loco: 0, habitat: 10, body: 1 });
const urchinOf = (): Genome => animal({ loco: 4, habitat: 10, body: 15 });
const urchin = urchinOf;
const fish = (): Genome => animal({ loco: 4, habitat: 10, body: 0 });
const flyingFish = (): Genome => animal({ loco: 3, habitat: 10, body: 0 });
const grazer = (): Genome => animal({ loco: 0, habitat: 1, body: 0 });
const glider = (): Genome => animal({ loco: 3, habitat: 1, body: 0 });
// Sea plants (the `aq` marker): form 0 kelp towers and 2 reef-builder colonies hold the bed; 3 sargassum rafts float; 4 bloom fields drift.
const plant = (genes: Genome): Genome => ({ kingdom: 'flora', seed: next++, ...genes });
const [kelp, reefMound, raft, bloom, tree] = [() => plant({ aq: 1, form: 0 }), () => plant({ aq: 1, form: 2 }), () => plant({ aq: 1, form: 3 }), () => plant({ aq: 1, form: 4 }), () => plant({ form: 4 })];
const plan = (route: 'land' | 'island' | 'reef' | 'abyss' | 'deck', roster: readonly Genome[], change: Partial<Parameters<typeof planResidents>[0]> = {}) => planResidents({
  roster, planetSeed: 133, salt: 1, route, regionKey: 'temperate', sizeClass: 'wide', places: slotsOf(route), vegetation: true, ...change,
});
const seeds = (stood: readonly { genome: Genome }[]): unknown[] => stood.map((one) => one.genome['seed']);

describe('who stands on the sea floor', () => {
  it('the genomes of this file are what they are called', () => {
    expect([crab(), urchin(), fish(), flyingFish(), grazer(), glider()].map((genome) => [...mediaOf(genome)].join('+')))
      .toEqual(['ground+water', 'ground+water', 'water', 'water+air', 'ground', 'air+ground']);
    for (const route of ROUTES) {
      expect(slotsOf(route).ground.length, route).toBeGreaterThanOrEqual(2);
      expect(slotsOf(route).flora.length, route).toBeGreaterThanOrEqual(1);
      expect(slotsOf(route).water.length, route).toBeGreaterThanOrEqual(2);
    }
  });

  it('bottom animals take the ground places and swimmers the water places, in the roster\'s order; nothing of the land or the air alone is there', () => {
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const [c, f, g, u, ff, gl, f2] = [crab(), fish(), grazer(), urchin(), flyingFish(), glider(), fish()];
      const stood = plan(route, [g, c, gl, f, u, ff, f2]);
      // Three, as the view holds: the first three of the water the roster lists. Far to near.
      expect(new Set(seeds(stood.residents)), route).toEqual(new Set([c['seed'], f['seed'], u['seed']]));
      const where = new Map(stood.residents.map((one) => [one.genome['seed'], one]));
      for (const bottom of [c, u]) {
        expect(where.get(bottom['seed'])!.setting, route).toBe('land');
        expect(places.ground.map(at)).toContain(at(where.get(bottom['seed'])!.place));
      }
      expect(where.get(f['seed'])!.setting).toBe('water');
      expect(places.water.map(at)).toContain(at(where.get(f['seed'])!.place));
      expect(stood.gaps).toEqual([]);
      // The first in the roster takes the first place of its kind.
      expect(at(where.get(c['seed'])!.place)).toBe(at(places.ground[0]!));
      expect(at(where.get(u['seed'])!.place)).toBe(at(places.ground[1]!));
      expect(at(where.get(f['seed'])!.place)).toBe(at(places.water[0]!));
      // One of the water and the air is a swimmer here.
      const flying = plan(route, [ff, g, gl]);
      expect(flying.residents.map((one) => [one.genome['seed'], one.setting, places.water.map(at).includes(at(one.place))])).toEqual([[ff['seed'], 'water', true]]);
      // The landing's salt changes nothing of who stands: the deep is not shuffled, as in the legacy game.
      expect(seeds(plan(route, [g, c, gl, f, u, ff, f2], { salt: 77 }).residents).sort()).toEqual(seeds(stood.residents).sort());
      // A compact view holds one: the first of the water in the roster, whatever its setting.
      expect(seeds(plan(route, [g, c, f], { sizeClass: 'compact' }).residents)).toEqual([c['seed']]);
      expect(seeds(plan(route, [g, f, c], { sizeClass: 'compact' }).residents)).toEqual([f['seed']]);
    }
  });

  it('a named species is of the deep only when the water is its first medium: a Sea Spider on the floor, a Carp in the water; a Platypus, a Frog and a Duck are not of this landing, and nothing is said', () => {
    const named = (name: string): Genome => animal({ loco: 0, habitat: 1, body: 0, _earthName: name });
    expect(['Sea Spider', 'Carp', 'Platypus', 'Frog', 'Duck', 'Civet', 'Kingfisher'].map((name) => [...mediaOf(named(name))].join('+')))
      .toEqual(['water+ground', 'water', 'ground+water', 'ground+water', 'air+water+ground', 'ground', 'air+ground']);
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const [spider, carp, platypus, frog, duck, civet] = ['Sea Spider', 'Carp', 'Platypus', 'Frog', 'Duck', 'Civet'].map(named) as [Genome, Genome, Genome, Genome, Genome, Genome];
      const stood = plan(route, [platypus, frog, duck, civet, spider, carp]);
      expect(stood.residents.map((one) => [one.genome['_earthName'], one.setting, (one.setting === 'land' ? places.ground : places.water).map(at).includes(at(one.place))]).sort())
        .toEqual([['Carp', 'water', true], ['Sea Spider', 'land', true]]);
      expect(stood.gaps).toEqual([]);
      // With none of the deep in the roster nobody stands, on the floor or in the water, and no gap is told.
      const none = plan(route, [platypus, frog, duck, civet]);
      expect([none.residents, none.gaps]).toEqual([[], []]);
      // A generated creature is as it was: one that stands on a surface in the water is of the floor, whatever the order of its media.
      const c = crab();
      expect(plan(route, [platypus, c]).residents.map((one) => [one.genome['seed'], one.setting])).toEqual([[c['seed'], 'land']]);
    }
  });

  it('the body that is drawn decides for a named species too: one whose profile says the water alone, drawn on a body that stands on a surface, is bottom life in the deep and of the shore on a bank, never on dry ground', () => {
    const named = (name: string): Genome => animal({ loco: 0, habitat: 1, body: 0, _earthName: name });
    // The species lines of a pack, as far as the rule reads them: the family, and the template its picture is held to.
    const species = (family: string, template = family, legs = 0) => ({ family, template, legs });
    const catalogue = { species: new Map(Object.entries({
      seaurchin: species('radial'), coral: species('earth-radial', 'radial'), clam: species('gastropod'), prawn: species('crustacean'),
      carp: species('fish'), beluga: species('quadruped', 'quadruped', 2), octopus: species('earth-tentacled', 'tentacled'), eel: species('serpent'),
      platypus: species('quadruped', 'quadruped', 4), seal: species('quadruped', 'quadruped', 2), civet: species('quadruped', 'quadruped', 4), landsnail: species('gastropod'),
    })) } as unknown as Catalogue;
    const [urchin, coral, clam, prawn, carp, beluga, octopus, eel] = ['Sea Urchin', 'Coral', 'Clam', 'Prawn', 'Carp', 'Beluga', 'Octopus', 'Eel'].map(named) as Genome[];
    for (const one of [urchin, coral, clam, prawn, carp, beluga, octopus, eel]) expect([...mediaOf(one!)], String(one!['_earthName'])).toEqual(['water']);
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const where = (roster: readonly Genome[], given?: Catalogue) => plan(route, roster, given === undefined ? {} : { catalogue: given }).residents
        .map((one) => `${String(one.genome['_earthName'])} ${one.setting === 'land' && places.ground.map(at).includes(at(one.place)) ? 'floor' : one.setting}`).sort();
      // Told the packs: the four that stand on a surface are on the floor; a fish, a whale (its two limbs are flippers), an octopus and an eel swim.
      expect(where([urchin!, carp!, clam!], catalogue), route).toEqual(['Carp water', 'Clam floor', 'Sea Urchin floor']);
      expect(where([coral!, prawn!, beluga!], catalogue)).toEqual(['Beluga water', 'Coral floor', 'Prawn floor']);
      expect(where([octopus!, eel!], catalogue)).toEqual(['Eel water', 'Octopus water']);
      // Not told them (or a species the packs do not hold), the profile alone is read, as before: all swim.
      expect(where([urchin!, clam!])).toEqual(['Clam water', 'Sea Urchin water']);
      expect(where([urchin!, clam!], { species: new Map() } as unknown as Catalogue)).toEqual(['Clam water', 'Sea Urchin water']);
    }
    // On a bank: of the shore, whether or not a shore place is free (with none it is passed over); never of the water as a swimmer, never on the ground.
    for (const one of [urchin!, coral!, clam!, prawn!]) {
      expect([residentSetting(one, true, false, catalogue), residentSetting(one, false, false, catalogue)], String(one['_earthName'])).toEqual(['shore', 'shore']);
      expect([residentSetting(one, true), residentSetting(one, false)]).toEqual(['water', 'water']);
    }
    for (const one of [carp!, beluga!, octopus!, eel!]) expect([residentSetting(one, true, false, catalogue), residentSetting(one, false, false, catalogue)]).toEqual(['water', 'water']);
    // A generated creature drawn for the water that stands on a surface, likewise: of the shore.
    for (const one of [crab(), urchinOf()]) expect([residentSetting(one, true), residentSetting(one, false)]).toEqual(['shore', 'shore']);
    // No animal of the land changes, whatever its picture is drawn on: a Platypus and a Seal are of the shore or the ground, a Civet and a Land Snail of the ground.
    for (const [name, shore, bare] of [['Platypus', 'shore', 'land'], ['Seal', 'shore', 'land'], ['Civet', 'land', 'land'], ['Land Snail', 'land', 'land']] as const) {
      expect([residentSetting(named(name), true, false, catalogue), residentSetting(named(name), false, false, catalogue)], name).toEqual([shore, bare]);
      // In the deep each is who it was, told the packs or not (a Seal's own media put the water first: it was of the floor already).
      expect(plan('reef', [named(name)], { catalogue }).residents.map((one) => one.setting), name).toEqual(plan('reef', [named(name)]).residents.map((one) => one.setting));
      if (name !== 'Seal') expect(plan('reef', [named(name)], { catalogue }).residents, name).toEqual([]);
    }
  });

  it('on a bank with no shore place a creature of the water that stands on a surface is passed over and `places:shore` is said: it is not stood on the ground, nor in open water as a swimmer', () => {
    const land = slotsOf('land');
    expect(land.shore ?? []).toEqual([]);
    const [c, u, g] = [crab(), urchinOf(), grazer()];
    for (let salt = 1; salt <= 20; salt++) {
      const stood = plan('land', [c, u, g], { salt });
      expect(stood.residents.map((one) => [one.genome['seed'], one.setting]), `salt ${salt}`).toEqual([[g['seed'], 'land']]);
      // The kit marks no shore place: said once, whether or not the view filled.
      expect(stood.gaps).toEqual(['places:shore']);
    }
    // A swimmer still swims there, and a land animal alone says nothing.
    expect(plan('land', [fish(), g]).residents.map((one) => one.setting).sort()).toEqual(['land', 'water']);
    expect(plan('land', [g]).gaps).toEqual([]);
  });

  it('with the shore places taken the next that stands on a surface is passed over, as any animal of the shore is; under ice no shore place is free', () => {
    const land = slotsOf('land');
    const shore = { name: 'shore0', kind: 'shore' as const, x: 60, ground: 195 };
    const [a, b, c] = [crab(), urchinOf(), crab()];
    for (let salt = 1; salt <= 20; salt++) {
      const stood = plan('land', [a, b, c], { salt, places: { ...land, shore: [shore] } });
      // One at the shore; the other two are passed over: none in the water, none on a ground place. The view is short, so the kind that ran out is told.
      expect(stood.residents.map((one) => one.setting), `salt ${salt}`).toEqual(['shore']);
      expect(stood.gaps).toEqual(['places:shore']);
      // With land animals to fill the view, the shore's being taken is no gap.
      const full = plan('land', [a, b, c, grazer(), grazer(), grazer()], { salt, places: { ...land, shore: [shore] } });
      expect(full.residents).toHaveLength(3);
      expect(full.residents.filter((one) => one.setting === 'shore').length).toBeLessThanOrEqual(1);
      for (const one of full.residents) expect(['land', 'shore']).toContain(one.setting);
      expect(full.gaps).toEqual([]);
    }
    const iced = plan('land', [a, b, grazer()], { water: 'frozen', places: { ...land, shore: [shore] } });
    expect(iced.residents.map((one) => one.setting)).toEqual(['land']);
    // An animal of both the ground and the water by its own media (a Platypus) is as it was: with no shore place free it stands on the ground.
    const platypus = (): Genome => animal({ loco: 0, habitat: 1, body: 0, _earthName: 'Platypus' });
    expect(plan('land', [platypus()], { water: 'frozen', places: { ...land, shore: [shore] } }).residents.map((one) => one.setting)).toEqual(['land']);
    expect(plan('land', [platypus(), platypus()], { places: { ...land, shore: [shore] } }).residents.map((one) => one.setting)).toEqual(['shore']);
  });

  it('a floor animal passed over for room says `room:floor`, a swimmer `room:water`', () => {
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const huge = { scene: { w: 480, h: 270 }, boxOf: () => ({ w: 470, h: 20, left: 234 }) };
      expect(plan(route, [crab(), crab()], { ...huge, places: { ...places, ground: [{ ...places.ground[0]!, x: 240 }, { ...places.ground[1]!, x: 240 }] } }).gaps, route).toEqual(['room:floor']);
      expect(plan(route, [fish(), fish()], { ...huge, places: { ...places, water: [{ ...places.water[0]!, x: 240 }, { ...places.water[0]!, x: 240, name: 'again' }] } }).gaps, route).toEqual(['room:water']);
    }
  });

  it('a roster with no bottom life leaves the floor empty and says nothing; more bottom life than ground places is passed over quietly while the view fills', () => {
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const swimmersOnly = plan(route, [fish(), grazer(), fish(), fish(), fish()]);
      expect(swimmersOnly.residents.every((one) => one.setting === 'water')).toBe(true);
      expect(swimmersOnly.residents.length).toBe(Math.min(3, places.water.length));
      for (const one of swimmersOnly.residents) expect(places.ground.map(at)).not.toContain(at(one.place));
      expect(swimmersOnly.gaps.filter((gap) => gap !== 'places:water')).toEqual([]);
      expect(plan(route, [grazer(), glider()]).residents).toEqual([]);
      expect(plan(route, [grazer(), glider()]).gaps).toEqual([]);
      // A scene that marks no ground place at all, and bottom life met: the kit lacks them, and it is said.
      const bare = plan(route, [crab(), fish()], { places: { ...places, ground: [] } });
      expect([seeds(bare.residents).length, bare.gaps]).toEqual([1, ['places:ground']]);
    }
  });

  it('plants rooted on the bed take the flora places: sea plants whose growth form holds the ground, and no other', () => {
    for (const route of ROUTES) {
      const places = slotsOf(route);
      const [k, r, m, b, t, k2] = [kelp(), raft(), reefMound(), bloom(), tree(), kelp()];
      const stood = plan(route, [fish(), t, r, k, b, m, k2]);
      // The first two that hold the bed, in the roster's order, as many as the scene has places for.
      expect(seeds(stood.flora).sort(), route).toEqual([k['seed'], m['seed']].slice(0, places.flora.length).sort());
      for (const one of stood.flora) { expect(one.kind).toBe('plant'); expect(places.flora.map(at)).toContain(at(one.place)); }
      // A world with no plant life, and a roster with no plant of the bed: none.
      expect(plan(route, [fish(), k], { vegetation: false }).flora).toEqual([]);
      expect(plan(route, [fish(), t, r, b]).flora).toEqual([]);
      expect(plan(route, [fish(), t, r, b]).gaps).toEqual([]);
    }
  });

  it('a deck stands only what holds the air, two at most, on air places; the land and the island are not touched', () => {
    const places = slotsOf('deck');
    const [gl, ff, f, g, c, gl2, gl3] = [glider(), flyingFish(), fish(), grazer(), crab(), glider(), glider()];
    const deck = plan('deck', [g, f, gl, c, ff, gl2, gl3]);
    expect(seeds(deck.residents).sort()).toEqual([gl['seed'], ff['seed']].sort());
    for (const one of deck.residents) { expect(one.setting).toBe('air'); expect(places.air.map(at)).toContain(at(one.place)); }
    expect(plan('deck', [g, f, c]).residents).toEqual([]);
    expect(deck.flora).toEqual([]);
    // On the land and the island the plants are the legacy game's own, as before: sea plants stand nowhere there.
    for (const route of ['land', 'island'] as const) {
      const roster = [grazer(), kelp(), tree(), reefMound(), tree(), tree()];
      expect(seeds(plan(route, roster).flora).sort()).toEqual(pickFlora(roster, route).map((genome) => genome['seed']).slice(0, slotsOf(route).flora.length).sort());
      expect(plan(route, roster).flora.every((one) => !one.genome['aq'])).toBe(true);
    }
  });

  it('under the legacy rule the deep, the reef and a deck stand the legacy game\'s picks, as recorded: swimmers and flyers by its name tests, and no floor', () => {
    const WORLDS = Object.values(rosters as unknown as Record<string, Genome[][]>).flat();
    let [stoodOld, differs] = [0, 0];
    for (const roster of WORLDS) for (const route of ['reef', 'abyss', 'deck'] as const) {
      const places = slotsOf(route);
      const old = plan(route, roster, { placement: 'legacy' });
      const picks = pickResidents(roster, 133, 1, route).slice(0, places[route === 'deck' ? 'air' : 'water'].length);
      expect(seeds(old.residents).sort()).toEqual(picks.map((genome) => genome['seed']).sort());
      expect(old.flora).toEqual([]);
      for (const one of old.residents) expect(places.ground.map(at)).not.toContain(at(one.place));
      stoodOld += old.residents.length;
      if (JSON.stringify(seeds(plan(route, roster).residents).sort()) !== JSON.stringify(seeds(old.residents).sort())) differs += 1;
    }
    expect(stoodOld).toBeGreaterThan(20);
    // The setting rule is another rule: on some recorded worlds it stands others.
    expect(differs).toBeGreaterThan(0);
  });
});

describe('how the sea floor is drawn', () => {
  // The land kit stands in for a reef's (it has a water ramp, which the placeholder reef kit has not).
  const kit = parseSceneKit(testSceneKitText('land'));
  const composed = composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', vegetation: true, water: 'liquid' });
  const layers = sceneLayers(composed, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
  const rim = { colour: 0, percent: 0 } as const;
  const [GOLD, RED] = [0xffd020, 0xc03018];
  // Value 1 is a body colour, which takes the scene's light and colour; the eye's is shown as given.
  const table = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? GOLD : v === 1 ? RED : 0));
  const picture = { buffer: { w: 30, h: 16, pixels: Uint8Array.from({ length: 30 * 16 }, (_, i) => (i % 30 < 15 ? PIXEL_EYE : 1)) }, table, rim };
  const place = composed.slots.ground[0]!;
  const still = { swimmers: [], falling: null, seed: 133, ms: 0 } as const;
  const stoodOn = (kind: 'animal' | 'plant'): Stood => ({ picture, x: place.x, ground: place.ground, mirrored: false, kind, setting: 'land' });
  const coloursOf = (frame: ReturnType<typeof paintScene>, bare: ReturnType<typeof paintScene>) => {
    const [own, round] = [new Set<number>(), [] as number[]];
    frame.pixels.forEach((v, i) => {
      if (frame.colours[v] === bare.colours[bare.pixels[i]!]) return;
      const [x, y] = [i % frame.w, Math.floor(i / frame.w)];
      if (x >= place.x - 14 && x <= place.x + 15 && y > place.ground - 16 && y <= place.ground) own.add(frame.colours[v]!); else round.push(i);
    });
    return { own, round };
  };

  it('on the reef and in the deep what stands on a ground or a flora place has no shadow, and is seen through the water: half its colour, half the water\'s own', () => {
    for (const route of ROUTES) for (const kind of ['animal', 'plant'] as const) {
      const sea = sceneLighting(kit, 'day', route).means.water!;
      expect(sea).not.toBeNull();
      const bare = paintScene(layers, kit, 'day', route, { ...still, stood: [] });
      const { own, round } = coloursOf(paintScene(layers, kit, 'day', route, { ...still, stood: [stoodOn(kind)] }), bare);
      // No pixel of the scene round it changes: no shadow lozenge, no waterline, no wake.
      expect(round, `${route} ${kind}`).toEqual([]);
      // Its two colours, each as the scene lights it in the water, then half and half with the water's mean.
      const lit = stoodColours(kit, 'day', table, kind, route, 'water');
      expect(own, `${route} ${kind}`).toEqual(new Set([submergedColour(lit[PIXEL_EYE]!, sea), submergedColour(lit[1]!, sea)]));
      expect(own.has(GOLD)).toBe(false);
    }
    // On the land the same picture on the same place has its shadow and its own colours.
    const bare = paintScene(layers, kit, 'day', 'land', { ...still, stood: [] });
    const land = coloursOf(paintScene(layers, kit, 'day', 'land', { ...still, stood: [stoodOn('animal')] }), bare);
    expect(land.round.length).toBeGreaterThan(20);
    expect(land.own.has(GOLD)).toBe(true);
    // A deck is no sea: nothing there is seen through water.
    const deck = coloursOf(paintScene(layers, kit, 'day', 'deck', { ...still, stood: [stoodOn('animal')] }), paintScene(layers, kit, 'day', 'deck', { ...still, stood: [] }));
    expect(deck.own.has(GOLD)).toBe(true);
  });

  it('a kit that names no water for the route has no water colour to give: the picture keeps the scene\'s colours, still with no shadow', () => {
    for (const route of ROUTES) {
      const own = parseSceneKit(testSceneKitText(route));
      expect(sceneLighting(own, 'day', route).means.water).toBeNull();
      const scene = composeScene(own, { worldSeed: 133, regionKey: 'temperate', route, stage: 'wide', light: 'day', vegetation: true, water: 'liquid' });
      const planes = sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
      const spot = scene.slots.ground[0]!;
      const one: Stood = { picture, x: spot.x, ground: spot.ground, mirrored: false, kind: 'animal', setting: 'land' };
      const [bare, frame] = [paintScene(planes, own, 'day', route, { ...still, stood: [] }), paintScene(planes, own, 'day', route, { ...still, stood: [one] })];
      const changed = [...frame.pixels].flatMap((v, i) => (frame.colours[v] === bare.colours[bare.pixels[i]!] ? [] : [i]));
      expect(changed.length).toBeGreaterThan(30 * 10);
      for (const i of changed) expect(i % frame.w >= spot.x - 14 && i % frame.w <= spot.x + 15 && Math.floor(i / frame.w) <= spot.ground, route).toBe(true);
      expect(new Set(changed.map((i) => frame.colours[frame.pixels[i]!])).has(GOLD)).toBe(true);
    }
  });

  it('the screen\'s cast: on the reef and in the deep the swimmers go under the ground plane and the floor\'s own over it; elsewhere all are stood', () => {
    const one = (kind: 'animal' | 'plant', setting: 'land' | 'water' | 'air', x: number): Stood => ({ picture, x, ground: 100, mirrored: false, kind, setting });
    const all = [one('animal', 'water', 1), one('animal', 'land', 2), one('animal', 'water', 3), one('plant', 'land', 4)];
    for (const route of ROUTES) {
      const cast = sceneCast(route, all);
      expect([cast.swimmers.map((s) => s.x), cast.stood.map((s) => s.x)], route).toEqual([[1, 3], [2, 4]]);
    }
    for (const route of ['land', 'island', 'deck'] as const) {
      const cast = sceneCast(route, all);
      expect([cast.swimmers.map((s) => s.x), cast.stood.map((s) => s.x)], route).toEqual([[], [1, 2, 3, 4]]);
    }
  });
});
