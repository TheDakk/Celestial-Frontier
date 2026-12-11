import { describe, expect, it } from 'vitest';
import { PIXEL_EYE } from '@cf/art-format';
import { composeScene, parseSceneKit, standPicture, waterSteps, type ScenePlaces, type SceneSlot } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import recorded from '../../../fixtures/v1/recorded/landing-residents.json' with { type: 'json' };
import { boxOf, fits, paintScene, placedAt, planResidents, rectAt, sceneLayers, sceneWater, type Box, type Genome, type Rect, type Stood } from '../src/scenery';
import { worldSweepBudget } from '../../../tests/support/budget';

// These tests sweep worlds, seeds and landings: all work and no waiting (tests/support/budget.ts).
worldSweepBudget();

// Room (the plan's rule 4): a resident takes a place only where its drawn box keeps clear of those already stood and
// of the scene's edge.
const kit = parseSceneKit(testSceneKitText('land'));
const composed = (stage: 'wide' | 'tall' = 'wide') => composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage, light: 'day', vegetation: true, water: 'liquid' });
const SCENE = { w: 480, h: 270 };
const PINK = 0xff00ff;
const rim = { colour: 0, percent: 0 } as const;
/** A lopsided picture in a tile with empty margins: a body `w` by `h` with a bar out of its left side. */
const lopsided = (w: number, h: number) => {
  const tile = { w: w + 9, h: h + 5, pixels: new Uint8Array((w + 9) * (h + 5)) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x >= 4 || y === 1) tile.pixels[(y + 2) * tile.w + x + 3] = PIXEL_EYE;
  return tile;
};
/** The smallest box round every pixel for which `drawn` holds. */
const paintedBox = (w: number, h: number, drawn: (i: number) => boolean): Rect | null => {
  const box = { x0: w, x1: -1, y0: h, y1: -1 };
  for (let i = 0; i < w * h; i++) {
    if (!drawn(i)) continue;
    box.x0 = Math.min(box.x0, i % w); box.x1 = Math.max(box.x1, i % w); box.y0 = Math.min(box.y0, Math.floor(i / w)); box.y1 = Math.floor(i / w);
  }
  return box.x1 < 0 ? null : box;
};

describe('a drawn box and where it stands', () => {
  it('rectAt is where standPicture puts the same picture: the painted pixels\' own box, for odd and even widths', () => {
    for (const [w, h] of [[7, 5], [8, 5], [5, 2], [40, 21], [41, 20]] as const) {
      const picture = lopsided(w, h);
      const box = boxOf(picture)!;
      expect(box).toEqual({ w, h, left: (w - 1) >> 1 });
      for (const at of [{ x: 100, ground: 60 }, { x: 3, ground: 4 }, { x: 150, ground: 99 }]) {
        const target = { w: 200, h: 120, pixels: new Uint16Array(200 * 120) };
        standPicture(target, picture, at, 0);
        const whole = at.x - box.left >= 0 && at.ground - h + 1 >= 0;
        const painted = paintedBox(200, 120, (i) => target.pixels[i] !== 0);
        if (whole) expect(painted, `${w}x${h} at ${at.x},${at.ground}`).toEqual(rectAt(box, at));
        // A picture cut by the edge: the rect says where it would be, which is not all in the scene.
        expect(fits(box, at, [], { w: 200, h: 120 })).toBe(whole);
      }
    }
    expect(boxOf({ w: 4, h: 4, pixels: new Uint8Array(16) })).toBeNull();
  });

  it('rectAt is where the painter draws it, facing either way: the part of a wader that shows above the water, and the whole of a swimmer, under water too', () => {
    const scene = composed();
    const layers = sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
    // Water to the foot of the scene, so a swimmer is seen whole.
    const open = { ...layers, ground: new Uint16Array(layers.ground.length), frame: new Uint16Array(layers.frame.length), behind: layers.behind.map((v, i) => (Math.floor(i / layers.w) >= layers.water!.first ? layers.water!.base + 1 : v)), water: { ...layers.water!, last: layers.h - 1 } };
    const table = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? PINK : 0));
    const picture = lopsided(40, 32);
    const box = boxOf(picture)!;
    const [land, pool] = [scene.slots.ground[0]!, scene.slots.water[0]!];
    const bare = paintScene(open, kit, 'day', 'land', { swimmers: [], stood: [], falling: null, seed: 133, ms: 0 });
    for (const mirrored of [false, true]) {
      for (const [place, setting, sunk] of [[land, 'land', 0], [pool, 'shore', 12], [pool, 'water', 28]] as const) {
        const stood: Stood = { picture: { buffer: picture, table, rim }, x: place.x, ground: place.ground, mirrored, kind: 'animal', setting };
        const frame = paintScene(open, kit, 'day', 'land', { swimmers: [], stood: [stood], falling: null, seed: 133, ms: 0 });
        const label = `${setting} ${mirrored}`;
        const pink = paintedBox(frame.w, frame.h, (i) => frame.colours[frame.pixels[i]!] === PINK);
        // In its own colour: all of it on the land, what is above the surface in the water.
        expect(pink, label).toEqual(rectAt(box, place, { mirrored, sunk }));
        if (setting !== 'water') continue;
        // Under water a swimmer is drawn too, in colours that are neither its own nor the band's: with its back, its whole box.
        const steps = waterSteps(open.water.base, open.water.mixes);
        const under = paintedBox(frame.w, frame.h, (i) => frame.pixels[i] !== bare.pixels[i] && !steps.isWater(frame.pixels[i]!))!;
        const whole = rectAt(box, place, { mirrored, sunk, below: true });
        expect([under.x0, under.x1, under.y0, under.y1], label).toEqual([whole.x0, whole.x1, whole.y0, whole.y1]);
        expect(whole.y1 - whole.y0 + 1).toBe(32);
      }
    }
  });

  it('on one row (grounds within 6 rows) two boxes more than 2 columns into each other do not fit; 2 columns do', () => {
    const box: Box = { w: 40, h: 20, left: 19 };
    const first = placedAt(box, { x: 100, ground: 100 });
    expect([first.x0, first.x1, first.y0, first.y1, first.ground]).toEqual([81, 120, 81, 100, 100]);
    expect(fits(box, { x: 140, ground: 100 }, [first], SCENE)).toBe(true); // side by side
    expect(fits(box, { x: 138, ground: 100 }, [first], SCENE)).toBe(true); // 2 columns in
    expect(fits(box, { x: 137, ground: 100 }, [first], SCENE)).toBe(false); // 3 columns in
    expect(fits(box, { x: 62, ground: 100 }, [first], SCENE)).toBe(true);
    expect(fits(box, { x: 63, ground: 100 }, [first], SCENE)).toBe(false);
    // Up to 6 rows nearer or farther it is the same row still: 3 columns in is a collision. (3 columns by 14 rows is
    // far from a third of a box: at 7 rows the same two have room.)
    for (const rows of [-6, -1, 1, 6]) expect(fits(box, { x: 137, ground: 100 + rows }, [first], SCENE), String(rows)).toBe(false);
    for (const rows of [-7, 7]) expect(fits(box, { x: 137, ground: 100 + rows }, [first], SCENE), String(rows)).toBe(true);
    // Every box stood counts, not the last alone.
    expect(fits(box, { x: 137, ground: 100 }, [placedAt(box, { x: 300, ground: 100 }), first], SCENE)).toBe(false);
  });

  it('at different depths boxes may overlap, as depth reads: but the nearer never covers more than a third of the farther', () => {
    const box: Box = { w: 40, h: 20, left: 19 };
    const first = placedAt(box, { x: 100, ground: 100 });
    const AREA = 40 * 20;
    /** The pixels a box 40 by 20 at `at` shares with `first`. */
    const shared = (at: { x: number; ground: number }): number => {
      const r = rectAt(box, at);
      return Math.max(0, Math.min(r.x1, first.x1) - Math.max(r.x0, first.x0) + 1) * Math.max(0, Math.min(r.y1, first.y1) - Math.max(r.y0, first.y0) + 1);
    };
    // 7 rows nearer and 20 columns in: 20 by 13 shared, 260 of 800: under a third, there is room.
    expect([shared({ x: 120, ground: 107 }), fits(box, { x: 120, ground: 107 }, [first], SCENE)]).toEqual([260, true]);
    // 21 columns in it is 273, more than a third of 800 (266.7): no room. The same from the far side.
    expect([shared({ x: 119, ground: 107 }), fits(box, { x: 119, ground: 107 }, [first], SCENE)]).toEqual([273, false]);
    expect([shared({ x: 119, ground: 93 }), fits(box, { x: 119, ground: 93 }, [first], SCENE)]).toEqual([273, false]);
    expect(fits(box, { x: 120, ground: 93 }, [first], SCENE)).toBe(true);
    // Straight in front, 14 rows nearer: 40 by 6 shared, 240: room; 13 rows nearer, 280: none.
    expect([shared({ x: 100, ground: 114 }), fits(box, { x: 100, ground: 114 }, [first], SCENE)]).toEqual([240, true]);
    expect([shared({ x: 100, ground: 113 }), fits(box, { x: 100, ground: 113 }, [first], SCENE)]).toEqual([280, false]);
    // It is the FARTHER one's box that is measured. A small thing in front of a big one hides little of it: room.
    const small: Box = { w: 10, h: 8, left: 4 };
    expect(fits(small, { x: 100, ground: 107 }, [first], SCENE)).toBe(true);
    // The same small thing behind the big one, hidden by more than a third of itself: none; clear of it by depth alone, room.
    expect(fits(small, { x: 100, ground: 90 }, [first], SCENE)).toBe(false);
    expect(fits(small, { x: 100, ground: 82 }, [first], SCENE)).toBe(true); // rows 75 to 82: 2 of its 8 rows hidden, a quarter
    expect(fits(small, { x: 100, ground: 83 }, [first], SCENE)).toBe(false); // 3 of 8 rows, more than a third
    // A big thing stood later behind a small one in front: the small one covers little of it: room.
    const little = placedAt(small, { x: 100, ground: 107 });
    expect(fits(box, { x: 100, ground: 100 }, [little], SCENE)).toBe(true);
    // No row shared: room, however the columns lie.
    expect(fits(box, { x: 100, ground: 120 }, [first], SCENE)).toBe(true);
    expect(fits(box, { x: 100, ground: 80 }, [first], SCENE)).toBe(true);
  });

  it('off a bank a row is height, not distance: in the water of the deep and in the air two boxes are in each other\'s way when they share more than 2 columns and more than 2 rows, whatever their rows', () => {
    const box: Box = { w: 40, h: 20, left: 19 };
    const first = placedAt(box, { x: 100, ground: 100 }, { flat: true });
    // 30 rows lower and half across: by depth there would be room (a far thing behind a near one); here they would tangle.
    expect(fits(box, { x: 120, ground: 110 }, [placedAt(box, { x: 100, ground: 100 })], SCENE)).toBe(true);
    expect(fits(box, { x: 120, ground: 110 }, [first], SCENE, { flat: true })).toBe(false);
    // Either one of the water or the air makes the pair so.
    expect(fits(box, { x: 120, ground: 110 }, [first], SCENE)).toBe(false);
    expect(fits(box, { x: 120, ground: 110 }, [placedAt(box, { x: 100, ground: 100 })], SCENE, { flat: true })).toBe(false);
    // 2 columns or 2 rows shared is a touch, and room; 3 of both is not.
    expect(fits(box, { x: 138, ground: 100 }, [first], SCENE, { flat: true })).toBe(true);
    expect(fits(box, { x: 137, ground: 100 }, [first], SCENE, { flat: true })).toBe(false);
    expect(fits(box, { x: 100, ground: 118 }, [first], SCENE, { flat: true })).toBe(true);
    expect(fits(box, { x: 100, ground: 117 }, [first], SCENE, { flat: true })).toBe(false);
    expect(fits(box, { x: 137, ground: 118 }, [first], SCENE, { flat: true })).toBe(true);
    expect(fits(box, { x: 100, ground: 82 }, [first], SCENE, { flat: true })).toBe(true);
    expect(fits(box, { x: 100, ground: 83 }, [first], SCENE, { flat: true })).toBe(false);
  });

  it('the planner reads the water places of the reef and the deep, and the air places, so: two swimmers that would cross take places apart', () => {
    const reef = composeScene(parseSceneKit(testSceneKitText('reef')), { worldSeed: 133, regionKey: 'temperate', route: 'reef', stage: 'wide', light: 'day', vegetation: true, water: 'liquid' }).slots;
    expect(reef.water.map((slot: SceneSlot) => `${slot.x},${slot.ground}`)).toEqual(['320,110', '200,150', '150,70']);
    // Two fish (movement 4, the open ocean, a body drawn as a fish) 150 by 60: on the first two places their boxes share 30 columns and 20 rows.
    const fish = [0, 1].map((i): Genome => ({ kingdom: 'fauna', seed: 7300 + i, loco: 4, habitat: 10, body: 0 }));
    const stood = planResidents({ roster: fish, planetSeed: 133, salt: 1, route: 'reef', regionKey: 'temperate', sizeClass: 'wide', places: reef, vegetation: true, scene: SCENE, boxOf: () => ({ w: 150, h: 60, left: 74 }) });
    expect(stood.residents.map((one) => `${one.place.x},${one.place.ground}`).sort()).toEqual(['150,70', '320,110']);
    expect(stood.gaps).toEqual([]);
    // Small ones do not cross: the first two places, as before.
    const small = planResidents({ roster: fish, planetSeed: 133, salt: 1, route: 'reef', regionKey: 'temperate', sizeClass: 'wide', places: reef, vegetation: true, scene: SCENE, boxOf: () => ({ w: 30, h: 20, left: 14 }) });
    expect(small.residents.map((one) => `${one.place.x},${one.place.ground}`).sort()).toEqual(['200,150', '320,110']);
    // On a deck, flyers likewise (movement 3 gliders, the plains): air places 250,80 160,50 350,40.
    const deck = composeScene(parseSceneKit(testSceneKitText('deck')), { worldSeed: 133, regionKey: 'temperate', route: 'deck', stage: 'wide', light: 'day', vegetation: true, water: 'liquid' }).slots;
    expect(deck.air.map((slot: SceneSlot) => `${slot.x},${slot.ground}`)).toEqual(['250,80', '160,50', '350,40']);
    const gliders = [0, 1].map((i): Genome => ({ kingdom: 'fauna', seed: 7400 + i, loco: 3, habitat: 1, body: 0 }));
    const flown = planResidents({ roster: gliders, planetSeed: 133, salt: 1, route: 'deck', regionKey: 'temperate', sizeClass: 'wide', places: deck, vegetation: true, scene: SCENE, boxOf: () => ({ w: 120, h: 40, left: 59 }) });
    // 250,80 and 160,50 share 30 columns and 10 rows; 250,80 and 350,40 share 20 columns and no row.
    expect(flown.residents.map((one) => `${one.place.x},${one.place.ground}`).sort()).toEqual(['250,80', '350,40']);
  });

  it('a box any part of which is outside the scene does not fit', () => {
    const box: Box = { w: 40, h: 20, left: 19 };
    expect(fits(box, { x: 19, ground: 19 }, [], SCENE)).toBe(true);
    expect(fits(box, { x: 18, ground: 19 }, [], SCENE)).toBe(false);
    expect(fits(box, { x: 19, ground: 18 }, [], SCENE)).toBe(false);
    expect(fits(box, { x: 459, ground: 269 }, [], SCENE)).toBe(true);
    expect(fits(box, { x: 460, ground: 269 }, [], SCENE)).toBe(false);
    expect(fits(box, { x: 459, ground: 270 }, [], SCENE)).toBe(false);
    // Facing the other way an even box reaches one column further left: both ways must be in.
    expect(fits(box, { x: 20, ground: 19 }, [], SCENE, { mirrored: true })).toBe(true);
    expect(fits(box, { x: 19, ground: 19 }, [], SCENE, { mirrored: true })).toBe(false);
  });
});

describe('the planner stands residents only where they have room', () => {
  const WORLDS = Object.entries(rosters as unknown as Record<string, Genome[][]>).flatMap(([name, epochs]) => epochs.map((roster, epoch) => ({ name: `${name} ${epoch}`, roster })));
  const land = WORLDS[0]!.roster.filter((g) => g['kingdom'] === 'fauna').slice(0, 1)[0]!;
  const plant = WORLDS[0]!.roster.find((g) => g['kingdom'] === 'flora' && !g['aq'] && !g['af'])!;
  /** Animals of the land by Earth name (the name says where each lives), each with a size of its own. */
  const zoo = (sizes: readonly number[]): Genome[] => sizes.map((size, i) => ({ ...land, seed: 7000 + i, _earthName: ['Civet', 'Jaguar', 'Wolf', 'Fox', 'Tiger', 'Lynx'][i]!, wide: size }));
  const plants = (sizes: readonly number[]): Genome[] => sizes.map((size, i) => ({ ...plant, seed: 8000 + i, wide: size }));
  /** A box as wide as the genome says and half as tall. */
  const sized = (genome: Genome): Box => { const w = Number(genome['wide']); return { w, h: w >> 1, left: (w - 1) >> 1 }; };
  const places = composed().slots;
  const plan = (roster: readonly Genome[], change: Partial<Parameters<typeof planResidents>[0]> = {}) => planResidents({
    roster, planetSeed: 133, salt: 1, route: 'land', regionKey: 'temperate', sizeClass: 'wide', places, vegetation: true, scene: SCENE, boxOf: sized, ...change,
  });
  const rectOf = (one: { genome: Genome; place: { x: number; ground: number }; mirrored: boolean }): Rect & { ground: number } => ({ ...rectAt(sized(one.genome), one.place, { mirrored: one.mirrored }), ground: one.place.ground });
  /** The rule, written again here: on one row (grounds within 6) more than 2 columns into each other, or at any depth the nearer over more than a third of the farther. */
  const clash = (a: Rect & { ground: number }, b: Rect & { ground: number }): boolean => {
    const [cols, rows] = [Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1), Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1)];
    if (rows === 0 || cols === 0) return false;
    if (Math.abs(a.ground - b.ground) <= 6 && cols > 2) return true;
    const area = (r: Rect): number => (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    const far = a.ground === b.ground ? Math.min(area(a), area(b)) : area(a.ground < b.ground ? a : b);
    return cols * rows * 3 > far;
  };
  const at = (slot: { x: number; ground: number }): string => `${slot.x},${slot.ground}`;

  it('the test kit\'s ground places: near enough that two wide animals cannot stand on neighbours', () => {
    const xs = places.ground.map((slot: SceneSlot) => slot.x).sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(2);
    expect(Math.min(...xs.slice(1).map((x, i) => x - xs[i]!))).toBeLessThan(200);
  });

  it('with small pictures every animal stands where it stands today', () => {
    const small = zoo([10, 10, 10, 10]);
    for (let salt = 1; salt <= 30; salt++) {
      const [roomy, plain] = [plan([...small, ...plants([8, 8])], { salt }), plan([...small, ...plants([8, 8])], { salt, boxOf: undefined, scene: undefined })];
      expect(roomy).toEqual(plain);
      expect(roomy.residents).toHaveLength(3);
      expect(roomy.gaps).toEqual([]);
    }
  });

  it('an animal that has no room on the next free place takes the one after; with none it is passed over and `room:land` is said, once for each', () => {
    let [moved, passed] = [0, 0];
    for (let salt = 1; salt <= 40; salt++) {
      for (const width of [120, 200, 300]) {
        const roster = zoo([width, width, width, width]);
        const [roomy, plain] = [plan(roster, { salt }), plan(roster, { salt, boxOf: undefined, scene: undefined })];
        const rects = roomy.residents.map(rectOf);
        // None over another by more than 2 columns, none out of the scene.
        rects.forEach((a, i) => rects.forEach((b, j) => { if (i < j) expect(clash(a, b), `salt ${salt} width ${width}`).toBe(false); }));
        for (const rect of rects) expect(rect.x0 >= 0 && rect.x1 < SCENE.w && rect.y0 >= 0 && rect.y1 < SCENE.h).toBe(true);
        // Each stands on a ground place of the scene, no two on one.
        expect(new Set(roomy.residents.map((one) => at(one.place))).size).toBe(roomy.residents.length);
        for (const one of roomy.residents) expect(places.ground.map(at)).toContain(at(one.place));
        // At least one stands; the count asked for is three, and every one passed over is said.
        expect(roomy.residents.length).toBeGreaterThan(0);
        const said = roomy.gaps.filter((gap) => gap === 'room:land').length;
        expect(roomy.gaps.filter((gap) => gap !== 'room:land')).toEqual([]);
        expect(roomy.residents.length + said).toBeGreaterThanOrEqual(3);
        if (said > 0) passed += 1;
        // Without room each takes the next place in the kit's order; with it, one that does not fit there goes on to a later place.
        expect(plain.residents.map((one) => at(one.place)).sort()).toEqual(places.ground.slice(0, 3).map(at).sort());
        if (roomy.residents.some((one) => !places.ground.slice(0, roomy.residents.length).map(at).includes(at(one.place)))) moved += 1;
      }
    }
    expect(moved).toBeGreaterThan(0);
    expect(passed).toBeGreaterThan(0);
  });

  it('a place has room only when the box fits facing either way: at the scene\'s edge an even box that fits one way alone is not stood there', () => {
    // 40 wide: facing right it reaches 19 columns left of its place, facing left 20.
    const edge = [{ name: 'g0', kind: 'ground' as const, x: 19, ground: 215 }, { name: 'g1', kind: 'ground' as const, x: 300, ground: 215 }];
    for (let salt = 1; salt <= 12; salt++) {
      const stood = plan(zoo([40]), { salt, places: { ...places, ground: edge } });
      expect(stood.residents.map((one) => at(one.place)), `salt ${salt}`).toEqual(['300,215']);
      expect(plan(zoo([39]), { salt, places: { ...places, ground: edge } }).residents.map((one) => at(one.place))).toEqual(['19,215']);
    }
  });

  it('room is not for plants: every plant asked for stands on its flora place, as before, whatever its box or the animals\'; and no animal loses a place to a plant', () => {
    for (let salt = 1; salt <= 40; salt++) {
      for (const width of [60, 160, 400, 900]) {
        const roster = [...zoo([60, 60, 60]), ...plants([width, width])];
        const [roomy, plain] = [plan(roster, { salt }), plan(roster, { salt, boxOf: undefined, scene: undefined })];
        // The plants: the same two, on the same places, facing the same way, as with no boxes given.
        expect(roomy.flora, `salt ${salt} width ${width}`).toEqual(plain.flora);
        expect(roomy.flora).toHaveLength(2);
        expect(roomy.gaps.filter((gap) => gap === 'room:flora')).toEqual([]);
        // The animals: as they stand with no plant in the roster at all.
        expect(roomy.residents).toEqual(plan(zoo([60, 60, 60]), { salt }).residents);
      }
    }
    // A plant wider than the scene still stands; the three animals are who they were.
    const wide = plan([...zoo([10, 10, 10]), ...plants([2000, 2000])]);
    expect([wide.residents.length, wide.flora.length, wide.gaps]).toEqual([3, 2, []]);
  });

  it('under the legacy rule room does not apply at all: with boxes of any size the plan is the plan without them, on every route, and the recorded picks stand', () => {
    const giant = (): Box => ({ w: 300, h: 200, left: 149 });
    let stood = 0;
    for (const world of WORLDS) for (const route of ['land', 'island', 'reef', 'abyss', 'deck'] as const) for (const stage of ['wide', 'tall'] as const) for (const salt of [1, 2, 3]) {
      const scene = composeScene(parseSceneKit(testSceneKitText(route)), { worldSeed: 133, regionKey: 'temperate', route, stage, light: 'day', vegetation: true, water: 'liquid' });
      const base = { roster: world.roster, planetSeed: 133, salt, route, regionKey: null, sizeClass: stage === 'wide' ? 'wide' : 'compact', places: scene.slots, vegetation: true, placement: 'legacy' } as const;
      const size = stage === 'wide' ? SCENE : { w: 292, h: 400 };
      const boxed = planResidents({ ...base, scene: size, band: { first: 0, last: size.h - 1 }, boxOf: giant });
      expect(boxed, `${world.name} ${route} ${stage} ${salt}`).toEqual(planResidents(base));
      expect(boxed.gaps.filter((gap) => gap.startsWith('room:'))).toEqual([]);
      stood += boxed.residents.length;
    }
    expect(stood).toBeGreaterThan(500);
    // The recording itself, through the planner with boxes: who stands on a wide land landing are the old game's first three.
    const picks = (recorded as unknown as { cases: Array<{ group: string; roster: string; seed: number; salt: number; name?: string; genomes?: Genome[]; output: { land: number[]; flora: number[] } }> }).cases;
    const listed = new Map(picks.filter((one) => one.group === 'roster').map((one) => [one.name!, one.genomes!]));
    let held = 0;
    for (const one of picks.filter((pick) => pick.group === 'pick')) {
      const old = planResidents({ roster: listed.get(one.roster)!, planetSeed: one.seed, salt: one.salt, route: 'land', regionKey: null, sizeClass: 'wide', places, vegetation: true, placement: 'legacy', scene: SCENE, band: { first: 171, last: 199 }, boxOf: giant });
      expect(old.residents.map((r) => r.genome['seed']).sort(), `${one.roster} ${one.seed} ${one.salt}`).toEqual([...one.output.land].sort());
      expect(old.flora.map((r) => r.genome['seed']).sort()).toEqual([...one.output.flora].sort());
      held += 1;
    }
    expect(held).toBeGreaterThan(400);
  });

  it('a swimmer is never dropped for shallow water: it takes the place where most of it is under, and is passed over only when not a third of it can be under water anywhere', () => {
    const band = { first: 171, last: 199 };
    expect(places.water.map(at)).toEqual(['320,190', '170,185']);
    const fish = (tall: number): Genome[] => [{ ...land, seed: 7100, _earthName: 'Carp', tall }];
    const boxed = (genome: Genome): Box => ({ w: 30, h: Number(genome['tall']), left: 14 });
    const swum = (tall: number, change: Partial<Parameters<typeof planResidents>[0]> = {}) => plan(fish(tall), { boxOf: boxed, band, ...change });
    const where = (stood: ReturnType<typeof swum>): unknown[] => [stood.residents.map((one) => `${one.setting} ${at(one.place)}`), stood.gaps];
    // The first place has 9 rows of water under it, the second 14. 10 and 11 rows tall want 8 and 9 under: both
    // places hold that, and it takes the first.
    expect(where(swum(10))).toEqual([['water 320,190'], []]);
    expect(where(swum(11))).toEqual([['water 320,190'], []]);
    // 12 tall wants 10 under: the second place holds more of it, and it stands there. So does one far taller than the water is deep.
    expect(where(swum(12))).toEqual([['water 170,185'], []]);
    expect(where(swum(17))).toEqual([['water 170,185'], []]);
    expect(where(swum(42))).toEqual([['water 170,185'], []]);
    // 43 tall: 14 rows is under a third of it, there or anywhere: it is passed over, and it is said.
    expect(where(swum(43))).toEqual([[], ['room:water']]);
    expect(where(swum(64))).toEqual([[], ['room:water']]);
    // With the deeper place taken by another, the first will do while a third of it is under: 27 tall, 9 rows.
    const taken = (tall: number) => plan(fish(tall), { boxOf: boxed, band, places: { ...places, water: [places.water[0]!] } });
    expect(where(taken(27))).toEqual([['water 320,190'], []]);
    expect(where(taken(28))).toEqual([[], ['room:water']]);
    // A pool cut from the ground: the ground plane covers the band from row 193 round the first place: 2 rows of water there.
    const covered = (x: number, y: number): boolean => y >= 193 && x >= 300 && x <= 340;
    expect(where(swum(4, { band: { ...band, covered } }))).toEqual([['water 320,190'], []]);
    expect(where(swum(10, { band: { ...band, covered } }))).toEqual([['water 170,185'], []]);
    expect(where(plan(fish(6), { boxOf: boxed, band: { ...band, covered }, places: { ...places, water: [places.water[0]!] } }))).toEqual([['water 320,190'], []]);
    expect(where(plan(fish(7), { boxOf: boxed, band: { ...band, covered }, places: { ...places, water: [places.water[0]!] } }))).toEqual([[], ['room:water']]);
    // The water is measured under the place's own column, the middle of the body: the bank over a corner of its box
    // makes it no shallower (the painter draws the bank over it there), the bank at its middle does.
    expect(where(swum(10, { band: { ...band, covered: (x, y) => y >= 191 && x !== 320 } }))).toEqual([['water 320,190'], []]);
    expect(where(swum(10, { band: { ...band, covered: (x, y) => y === 198 && x === 320 + 15 } }))).toEqual([['water 320,190'], []]);
    expect(where(swum(10, { band: { ...band, covered: (x, y) => y === 198 && x === 320 } }))).toEqual([['water 170,185'], []]);
    // Under ice or on a dry bed no swimmer is stood at all, as before.
    expect(where(swum(10, { water: 'frozen' }))).toEqual([[], ['places:water']]);
    // Not told the band, the planner cannot say how deep the water is: it stands the swimmer as it did.
    expect(where(swum(64, { band: undefined }))[0]).toEqual(['water 320,190']);
    // Two swimmers on one row running into each other: rule 4, as for any two.
    const pair = plan([...fish(10), { ...land, seed: 7101, _earthName: 'Sea Urchin', tall: 10 }], { boxOf: (genome) => ({ w: 200, h: Number(genome['tall']), left: 99 }), band });
    expect([pair.residents.length, pair.gaps]).toEqual([1, ['room:water']]);
  });

  it('where the bank, not the band\'s end, limits the depth the painter sits the swimmer on the bank: as deep as the water under its own column, and what is behind the bank is hidden by it', () => {
    const scene = composed();
    const layers = sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
    const table = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? PINK : 0));
    const place = scene.slots.water[1]!;
    const tall = 30;
    const picture = { buffer: { w: 30, h: tall, pixels: new Uint8Array(30 * tall).fill(PIXEL_EYE) }, table, rim };
    // The last: a bank beside its middle, not under it: the water under its own column is deep, and it is in to its back (27 of 30 rows).
    for (const [rows, from, to, under] of [[5, place.x - 40, place.x + 40, 5], [3, place.x, place.x, 3], [7, place.x - 2, place.x + 30, 7], [2, place.x + 5, place.x + 30, 27], [0, place.x - 30, place.x - 1, 27]] as const) {
      // Open water to the foot of the scene, but for a bank that rises `rows` rows under the place between two columns.
      const ground = new Uint16Array(layers.ground.length);
      const bank = layers.ground.find((v) => v !== 0)!;
      for (let y = place.ground + rows + 1; y < layers.h; y++) for (let x = from; x <= to; x++) ground[y * layers.w + x] = bank;
      const open = { ...layers, ground, frame: new Uint16Array(layers.frame.length), behind: layers.behind.map((v, i) => (Math.floor(i / layers.w) >= layers.water!.first ? layers.water!.base + 1 : v)), water: { ...layers.water!, last: layers.h - 1 } };
      const water = sceneWater(open)!;
      expect(water.covered(from, place.ground + rows)).toBe(false);
      expect(water.covered(from, place.ground + rows + 1)).toBe(true);
      for (const mirrored of [false, true]) {
        const frame = paintScene(open, kit, 'day', 'land', { swimmers: [], stood: [{ picture, x: place.x, ground: place.ground, mirrored, kind: 'animal', setting: 'water' }], falling: null, seed: 133, ms: 0 });
        const pink = paintedBox(frame.w, frame.h, (i) => frame.colours[frame.pixels[i]!] === PINK)!;
        // As many rows of it are under the surface as its own column has water, and no more: the rest shows above, in its own colour.
        expect([pink.y1, pink.y1 - pink.y0 + 1], `${rows} rows from ${from - place.x}, ${mirrored}`).toEqual([place.ground, tall - under]);
        // Nothing of it is drawn on the bank: every pixel of the bank is the bank's.
        for (let i = 0; i < ground.length; i++) if (ground[i] !== 0) expect(frame.pixels[i]).toBe(ground[i]);
        // And the planner stands it as deep: the same rows, by the same measure.
        const stood = planResidents({ roster: [{ ...land, seed: 7100, _earthName: 'Carp' }], planetSeed: 133, salt: 1, route: 'land', regionKey: 'temperate', sizeClass: 'wide', places: { ...places, water: [place] }, vegetation: true, scene: SCENE, band: water, boxOf: () => ({ w: 30, h: tall, left: 14 }) });
        expect(stood.gaps).toEqual(under * 3 >= tall ? [] : ['room:water']);
      }
    }
  });

  it('a swimmer too tall for its water is drawn as the planner stood it: its lowest row on the band\'s last or above the ground plane, the rest above the surface', () => {
    const scene = composed();
    const layers = sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
    const table = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? PINK : 0));
    const water = sceneWater(layers)!;
    const steps = waterSteps(layers.water!.base, layers.water!.mixes);
    const bare = paintScene(layers, kit, 'day', 'land', { swimmers: [], stood: [], falling: null, seed: 133, ms: 0 });
    let [shallow, whole] = [0, 0];
    for (const tall of [8, 14, 20, 30, 40]) for (const mirrored of [false, true]) for (const place of scene.slots.water) {
      const picture = lopsided(30, tall);
      const box = boxOf(picture)!;
      const frame = paintScene(layers, kit, 'day', 'land', { swimmers: [], stood: [{ picture: { buffer: picture, table, rim }, x: place.x, ground: place.ground, mirrored, kind: 'animal', setting: 'water', name: 'fish' }], falling: null, seed: 133, ms: 0 });
      const label = `${tall} tall on ${place.name} ${mirrored}`;
      // Everything of it the frame shows: its own colour, and under water colours that are not the scene's.
      const drawn = paintedBox(frame.w, frame.h, (i) => frame.pixels[i] !== bare.pixels[i] && !steps.isWater(frame.pixels[i]!) && layers.frame[i] === 0)!;
      expect(drawn.y1, label).toBeLessThanOrEqual(water.last);
      for (let x = drawn.x0; x <= drawn.x1; x++) for (let y = place.ground + 1; y <= drawn.y1; y++) expect(water.covered(x, y), `${label} ${x},${y}`).toBe(false);
      // Its own colour reaches from its top to the surface; all of it is accounted for: above plus under is its height.
      const pink = paintedBox(frame.w, frame.h, (i) => frame.colours[frame.pixels[i]!] === PINK)!;
      expect(pink.y1, label).toBe(place.ground);
      const above = pink.y1 - pink.y0 + 1;
      expect(above).toBeGreaterThanOrEqual(Math.max(2, tall >> 3));
      if (above > Math.max(2, tall >> 3)) shallow += 1; else whole += 1;
      expect(frame.gaps).toEqual([]);
      // Where the planner would stand it is where it is drawn.
      const sunk = tall - above;
      const placed = rectAt(box, place, { mirrored, sunk, below: true });
      expect([placed.y0, placed.x0, placed.x1], label).toEqual([pink.y0, pink.x0, pink.x1]);
      if (sunk >= 2) expect(drawn.y1, label).toBe(placed.y1);
    }
    expect(shallow).toBeGreaterThan(4);
    expect(whole).toBeGreaterThan(2);
  });

  it('the recorded worlds with small boxes: the plan under every rule and route is the plan without boxes', () => {
    const small = (): Box => ({ w: 6, h: 6, left: 2 });
    for (const world of WORLDS) for (const route of ['land', 'island', 'reef', 'abyss', 'deck'] as const) for (const placement of ['setting', 'legacy'] as const) for (const salt of [1, 2, 3]) {
      const slots: ScenePlaces = composeScene(parseSceneKit(testSceneKitText(route)), { worldSeed: 133, regionKey: 'temperate', route, stage: 'wide', light: 'day', vegetation: true, water: 'liquid' }).slots;
      const base = { roster: world.roster, planetSeed: 133, salt, route, regionKey: null, sizeClass: 'wide', places: slots, vegetation: true, placement } as const;
      expect(planResidents({ ...base, scene: SCENE, boxOf: small }), `${world.name} ${route} ${placement} ${salt}`).toEqual(planResidents(base));
    }
  });
});

describe('the painter says what the frame cuts', () => {
  it('a picture drawn partly outside the scene is a `clip:<name>` gap of the frame; one inside is none', () => {
    const scene = composed();
    const layers = sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null });
    const table = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? PINK : 0));
    const picture = { buffer: lopsided(40, 20), table, rim };
    const gaps = (stood: readonly Stood[]): readonly string[] => paintScene(layers, kit, 'day', 'land', { swimmers: [], stood, falling: null, seed: 133, ms: 0 }).gaps;
    const one = (x: number, ground: number, name?: string): Stood => ({ picture, x, ground, mirrored: false, kind: 'animal', setting: 'land', ...(name === undefined ? {} : { name }) });
    expect(gaps([one(100, 100, 'in')])).toEqual([]);
    expect(gaps([one(19, 100, 'edge')])).toEqual([]);
    expect(gaps([one(18, 100, 'left')])).toEqual(['clip:left']);
    expect(gaps([one(470, 100, 'right'), one(100, 10, 'top'), one(100, 100, 'in'), one(100, 280, 'bottom')])).toEqual(['clip:top', 'clip:right', 'clip:bottom']);
    // Unnamed, it is still said; twice the same is said once.
    expect(gaps([one(5, 100), one(5, 120)])).toEqual(['clip:unnamed']);
    // A plant may be cut by the frame's side, as it always was: that reads as framing, and is no gap.
    expect(gaps([{ ...one(5, 100, 'fern'), kind: 'plant' }, one(100, 100, 'in')])).toEqual([]);
    // A swimmer given as one of the deep is checked too.
    expect(paintScene(layers, kit, 'day', 'reef', { swimmers: [one(2, 100, 'fish')], stood: [], falling: null, seed: 133, ms: 0 }).gaps).toEqual(['clip:fish']);
  });
});
