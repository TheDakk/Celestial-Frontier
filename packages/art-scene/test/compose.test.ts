import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '@cf/art-compose';
import { testSceneKitText } from '@cf/art-testparts';
import {
  CUT_SIZE, FLORA_BASE, FLORA_SPAN, INSERTION_POINTS, MAX_STOOD, SCENE_LAYERS, SCENE_LIGHTS, SCENE_ROUTES, SCENE_STAGES, SLOT_KINDS, composeScene, flattenScene, orderPlaces,
  parseSceneKit, pickLayer, sceneColours, standPicture, waterMixes,
  type ComposedScene, type InsertionPoint, type SceneKit, type SceneLayer, type ScenePicture, type SceneRequest, type SceneRoute,
} from '../src/index';
import { worldSweepBudget } from '../../../tests/support/budget';

// A world-sweep file: it composes whole scenes in each of their lights. Its tests take the world-sweep budget, for the reason written at WORLD_SWEEP_BUDGET_MS.
worldSweepBudget();

/** The five placeholder kits, one a route, as one kit of five routes: what a test of every route asks of. */
const KITS = SCENE_ROUTES.map((route) => parseSceneKit(testSceneKitText(route)));
const KIT: SceneKit = { ...KITS[0]!, routes: KITS.map((kit) => kit.routes[0]!) };
const LAND = KIT.routes[0]!;
const ask = (over: Partial<SceneRequest> = {}): SceneRequest =>
  ({ worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', vegetation: false, water: 'liquid', ...over });
const at = (picture: ScenePicture, x: number, y: number): number => picture.pixels[y * picture.w + x]!;
/** The scene as one picture, the kit alone. */
const still = (kit: SceneKit, over: Partial<SceneRequest> = {}): ScenePicture => flattenScene(composeScene(kit, ask(over)));
const planeOf = (scene: ComposedScene, name: string): ScenePicture => {
  const step = scene.steps.find((s) => s.kind === 'plane' && s.name === name);
  if (step?.kind !== 'plane') throw new Error(`no plane ${name}`);
  return step.buffer;
};
const order = (scene: ComposedScene): string[] => scene.steps.map((s) => (s.kind === 'water' ? 'water' : s.kind === 'insert' ? `(${s.name})` : s.name));
/** The pixel value of a ramp's shade (0 dark to 3 light) in a composed scene of the kit. */
const valueOf = (ramp: string, shade: number, kit: SceneKit = KIT): number => 1 + 4 * kit.ramps.findIndex((r) => r.name === ramp) + shade;
const picks = (kit: SceneKit, route: SceneRoute, worldSeed: number, regionKey = 'temperate'): Record<string, number> =>
  Object.fromEntries(kit.routes.find((r) => r.route === route)!.layers.map((layer) => [layer.name, pickLayer(layer, worldSeed, regionKey).alternate]));
/** A solid block of one pixel value on a transparent canvas, as a creature picture is. */
const block = (w: number, h: number, value: number, canvas: readonly [number, number] = [96, 64], left = 40, top = 2): PixelBuffer => {
  const pixels = new Uint8Array(canvas[0] * canvas[1]);
  for (let y = top; y < top + h; y++) pixels.fill(value, y * canvas[0] + left, y * canvas[0] + left + w);
  return { w: canvas[0], h: canvas[1], pixels };
};
const where = (picture: ScenePicture, wanted: (v: number) => boolean): number[][] => [...picture.pixels].flatMap((v, i) => (wanted(v) ? [[i % picture.w, Math.floor(i / picture.w)]] : []));
/**
 * A small kit as text. The sky is a one-pixel column that repeats, in one of ramp a's three darker shades; every
 * other layer draws nothing unless a test gives it a line. Both cuts start at the canvas corner.
 */
const LIGHTS = SCENE_LIGHTS.map((light, i) => `ramp a ${light} ${i}00000 ${i}11111 ${i}22222 ${i}33333\nramp b ${light} ${i}40000 ${i}50000 ${i}60000 ${i}70000`).join('\n');
const three = (rows: string, x = ''): string => `alt${x}\n${rows}\n\nalt${x}\n${rows}\n\nalt${x}\n${rows}\n`;
const small = (lines: { head?: string; far?: string; near?: string; ground?: string; frame?: string; more?: string } = {}): SceneKit => parseSceneKit([
  'scene temperate height=400', LIGHTS, 'route land wide=0,0 tall=0,0', lines.head ?? '',
  'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, () => String(v)), '']),
  lines.far ?? `layer far line=399 repeat=1 ramps=a\n${three('.')}`,
  `layer middle line=399 repeat=1 ramps=a\n${three('.')}`,
  lines.near ?? `layer near line=399 repeat=1 ramps=a\n${three('.')}`,
  lines.ground ?? `layer ground line=399 repeat=1 ramps=a\n${three('.')}`,
  lines.frame ?? `layer frame line=399 repeat=1 ramps=a\n${three('.')}`,
  lines.more ?? '',
].join('\n'));

describe('the alternates a world shows', () => {
  it('two worlds with different seeds pick different alternates for at least one layer of the test kit; the same seed picks the same', () => {
    expect(picks(KIT, 'land', 133)).toEqual(picks(KIT, 'land', 133));
    const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
    const distinct = new Set(seeds.map((seed) => JSON.stringify(picks(KIT, 'land', seed))));
    expect(distinct.size).toBeGreaterThan(20);
    // Every alternate of every layer is some world's.
    for (const name of SCENE_LAYERS) expect(new Set(seeds.map((seed) => picks(KIT, 'land', seed)[name])), name).toEqual(new Set([0, 1, 2]));
    // And the picture follows the pick: worlds that pick differently are drawn differently, worlds that pick alike the same.
    const drawn = (seed: number): string => still(KIT, { worldSeed: seed }).pixels.join();
    expect(drawn(1)).toBe(drawn(1));
    expect(new Set(seeds.slice(0, 12).map(drawn)).size).toBeGreaterThan(8);
  });

  it('the region is part of the pick: one world shows another view of the same kit in another region', () => {
    const regions = ['temperate', 'savanna', 'jungle', 'marsh', 'swamp', 'tundra', 'karst', 'coral'];
    expect(new Set(regions.map((region) => JSON.stringify(picks(KIT, 'land', 133, region)))).size).toBeGreaterThan(4);
  });

  it('adding a layer to a kit does not change the alternates picked for the others', () => {
    const extra: SceneLayer = { ...LAND.layers[1]!, name: 'mist' };
    for (let place = 0; place <= LAND.layers.length; place++) {
      const layers = [...LAND.layers.slice(0, place), extra, ...LAND.layers.slice(place)];
      const kit: SceneKit = { ...KIT, routes: [{ ...LAND, layers }] };
      for (const seed of [1, 2, 3, 133, 9001]) {
        const { mist: _mist, ...others } = picks(kit, 'land', seed);
        expect(others, `seed ${seed}, layer added at ${place}`).toEqual(picks(KIT, 'land', seed));
      }
    }
  });

  it('a layer that drifts stands its landmark somewhere else on another world, never further than its drift', () => {
    const near = LAND.layers.find((l) => l.name === 'near')!;
    const drifts = Array.from({ length: 200 }, (_, i) => pickLayer(near, i + 1, 'temperate').drift);
    expect([Math.min(...drifts), Math.max(...drifts), new Set(drifts).size]).toEqual([0, 24, 25]);
    for (const layer of LAND.layers) if (layer.drift === 0) expect(pickLayer(layer, 77, 'temperate').drift).toBe(0);
    // The picture follows: a one-pixel landmark at column 10 lands at 10 plus the drift.
    const kit = small({ near: `layer near line=200 repeat=0 ramps=b drift=50\n${three('4', ' x=10')}` });
    const seen = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const drift = pickLayer(kit.routes[0]!.layers[3]!, seed, 'temperate').drift;
      expect(where(still(kit, { worldSeed: seed }), (v) => v === valueOf('b', 3, kit))).toEqual([[10 + drift, 200]]);
      seen.add(drift);
    }
    expect(seen.size).toBeGreaterThan(10);
  });
});

describe('the steps of a scene', () => {
  it('are the planes far to near, with the reflection as its own step and a named point for everything the game draws', () => {
    expect(INSERTION_POINTS).toEqual(['sky-bodies', 'midground', 'swimmers', 'residents', 'road', 'plants', 'weather', 'flyers', 'event', 'titan', 'air']);
    // After the ground the points are in the legacy game's order; the region's air is over the frame, as there (12619).
    const withWater = ['sky', '(sky-bodies)', 'far', 'middle', '(midground)', 'near', 'water', '(swimmers)', 'ground', '(residents)', '(road)', '(plants)', '(weather)', '(flyers)', '(event)', '(titan)', 'frame', '(air)'];
    expect(order(composeScene(KIT, ask()))).toEqual(withWater);
    expect(order(composeScene(KIT, ask({ route: 'abyss' })))).toEqual(withWater.filter((name) => name !== 'water'));
    // Every point is in every scene, once.
    for (const route of SCENE_ROUTES) {
      const steps = composeScene(KIT, ask({ route })).steps;
      expect(steps.flatMap((s) => (s.kind === 'insert' ? [s.name] : [])), route).toEqual([...INSERTION_POINTS]);
    }
  });

  it('each plane holds its own layer and nothing else, see-through where the layer draws nothing', () => {
    const scene = composeScene(KIT, ask());
    const mark = valueOf('mark', 3);
    expect(where(planeOf(scene, 'frame'), (v) => v === mark)).toHaveLength(12);
    for (const name of ['sky', 'far', 'middle', 'near', 'ground']) expect(planeOf(scene, name).pixels.includes(mark), name).toBe(false);
    expect(planeOf(scene, 'sky').pixels.includes(0)).toBe(false);
    for (const name of ['far', 'middle', 'near', 'ground', 'frame']) expect(planeOf(scene, name).pixels.includes(0), name).toBe(true);
    // The far plane's values are the hill ramp's alone.
    const hill = KIT.ramps.findIndex((r) => r.name === 'hill');
    expect(new Set([...planeOf(scene, 'far').pixels].filter((v) => v !== 0).map((v) => (v - 1) >> 2))).toEqual(new Set([hill]));
    for (const step of scene.steps) if (step.kind === 'plane') expect([step.buffer.w, step.buffer.h, step.buffer.pixels.length]).toEqual([480, 270, 480 * 270]);
  });

  it('what the game draws at a point lies over the planes before it and under the planes after it', () => {
    const kit = small({
      far: `layer far line=110 repeat=1 ramps=b\n${three('1')}`, ground: `layer ground line=120 repeat=1 ramps=b\n${three('2')}`, frame: `layer frame line=130 repeat=1 ramps=b\n${three('3')}`,
    });
    const scene = composeScene(kit, ask());
    // A column 3 wide from row 100 to row 139: it crosses the far row (110), the ground row (120) and the frame row (130).
    const column = (point: InsertionPoint): number[] => {
      const picture = flattenScene(scene, (name, target) => { if (name === point) standPicture(target, block(3, 40, 9), { x: 50, ground: 139 }, 0); });
      return [110, 120, 130].map((y) => at(picture, 50, y));
    };
    const [far, ground, frame, stood] = [valueOf('b', 0, kit), valueOf('b', 1, kit), valueOf('b', 2, kit), FLORA_BASE + 9];
    expect(column('sky-bodies')).toEqual([far, ground, frame]);
    expect(column('midground')).toEqual([stood, ground, frame]);
    expect(column('swimmers')).toEqual([stood, ground, frame]);
    for (const point of ['road', 'residents', 'plants', 'weather', 'flyers', 'event', 'titan'] as const) expect(column(point), point).toEqual([stood, stood, frame]);
    // The region's air is drawn over the frame.
    expect(column('air')).toEqual([stood, stood, stood]);
    // With nothing drawn at any point, the still is the kit alone.
    expect(flattenScene(scene, () => {})).toEqual(flattenScene(scene));
    const calls: string[] = [];
    flattenScene(scene, (name) => { calls.push(name); });
    expect(calls).toEqual([...INSERTION_POINTS]);
  });

  it('a settlement\'s road lies over a creature it crosses and under a plant, as in the legacy game', () => {
    // The legacy game draws a settled world's creatures (12114, 12161, 12378), then the road (12382), then its plants (12470 to 12474).
    const scene = composeScene(KIT, ask());
    const drawnBy: Partial<Record<InsertionPoint, number>> = { residents: 1, road: 2, plants: 3 };
    const seen = (points: readonly InsertionPoint[]): number => {
      const picture = flattenScene(scene, (name, target) => { if (points.includes(name)) standPicture(target, block(3, 3, drawnBy[name]!), { x: 50, ground: 200 }, 0); });
      return at(picture, 50, 199) - FLORA_BASE;
    };
    expect(seen(['residents'])).toBe(1);
    expect(seen(['residents', 'road'])).toBe(2);
    expect(seen(['road', 'plants'])).toBe(3);
    expect(seen(['residents', 'road', 'plants'])).toBe(3);
  });

  it('the still of a scene is its planes laid one over another, and a layer drawn later is over one drawn earlier', () => {
    const frame = `layer frame line=399 repeat=1 ramps=b\n${three('1')}`;
    const near = `layer near line=399 repeat=1 ramps=b\n${three('2\n2')}`;
    const kit = small({ near, frame });
    const picture = still(kit, { stage: 'tall' });
    expect(at(picture, 5, 399)).toBe(valueOf('b', 0, kit)); // the frame, over the near layer
    expect(at(picture, 5, 398)).toBe(valueOf('b', 1, kit)); // the near layer, over the sky
    expect([0, 1, 2].map((shade) => valueOf('a', shade, kit))).toContain(at(picture, 5, 397)); // the sky
  });

  it('a layer that repeats covers the canvas from edge to edge; one that does not is drawn once', () => {
    const kit = small({ near: `layer near line=100 repeat=0 ramps=b\n${three('123', ' x=7')}`, frame: `layer frame line=50 repeat=1 ramps=b\n${three('1234', ' x=2')}` });
    const picture = still(kit);
    const b = (shade: number): number => valueOf('b', shade, kit);
    expect([6, 7, 8, 9, 10].map((x) => at(picture, x, 100))).toEqual([at(picture, 6, 99), b(0), b(1), b(2), at(picture, 10, 99)]);
    // The strip of four starts at column 2 and repeats both ways: column 0 is its third pixel.
    expect(Array.from({ length: 8 }, (_, x) => at(picture, x, 50))).toEqual([b(2), b(3), b(0), b(1), b(2), b(3), b(0), b(1)]);
    expect(at(picture, 479, 50)).toBe(b((479 - 2) % 4));
  });

  it('each of the five routes composes from a test kit of that route', () => {
    expect(KIT.routes.map((r) => r.route)).toEqual([...SCENE_ROUTES]);
    for (const route of SCENE_ROUTES) {
      for (const stage of SCENE_STAGES) {
        for (const seed of [1, 2, 3]) {
          const scene = composeScene(KIT, ask({ route, stage, worldSeed: seed }));
          expect(scene.gaps, `${route} ${stage}`).toEqual([]);
          expect([scene.w, scene.h]).toEqual([...CUT_SIZE[stage]]);
          expect(flattenScene(scene).pixels.includes(0), `${route} ${stage} seed ${seed} has an empty pixel`).toBe(false);
        }
      }
    }
    // The routes are different scenes, not one scene five times.
    expect(new Set(SCENE_ROUTES.map((route) => still(KIT, { route }).pixels.join())).size).toBe(5);
  });

  it('a kit that lacks the route asked for gives its first route, and the gap is counted', () => {
    const kit: SceneKit = { ...KIT, routes: [KIT.routes[1]!, KIT.routes[2]!] };
    const stood = composeScene(kit, ask({ route: 'land' }));
    expect(stood.gaps).toEqual(['route:land']);
    expect(stood.steps).toEqual(composeScene(kit, ask({ route: 'island' })).steps);
    expect(stood.slots).toEqual(composeScene(kit, ask({ route: 'island' })).slots);
    expect(composeScene(kit, ask({ route: 'reef' })).gaps).toEqual([]);
    expect(still(kit, { route: 'reef' })).not.toEqual(flattenScene(stood));
  });
});

describe('the cut', () => {
  it('the tall cut is 292×400 and the wide cut 480×270, and neither is scaled (a marked pixel keeps its size)', () => {
    expect(CUT_SIZE).toEqual({ wide: [480, 270], tall: [292, 400] });
    const mark = valueOf('mark', 3);
    for (const [stage, w, h, left, top] of [['wide', 480, 270, 300 - 80, 380 - 130], ['tall', 292, 400, 300 - 174, 380]] as const) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const picture = still(KIT, { stage, worldSeed: seed });
        expect([picture.w, picture.h, picture.pixels.length]).toEqual([w, h, w * h]);
        // The kit's mark is 4 by 3 at canvas 300,380 in every frame alternate: it is 4 by 3 here, moved by the cut's corner only.
        expect(where(picture, (v) => v === mark), `${stage} seed ${seed}`).toEqual([0, 1, 2].flatMap((dy) => [0, 1, 2, 3].map((dx) => [left + dx, top + dy])));
      }
    }
  });

  it('a cut shows the canvas from its corner: the same world in both stages agrees wherever the two cuts overlap', () => {
    const wide = still(KIT, { stage: 'wide', vegetation: true });
    const tall = still(KIT, { stage: 'tall', vegetation: true });
    // Wide starts at canvas 80,130 and tall at 174,0: canvas x 174 to 465, y 130 to 399 is in both.
    let compared = 0;
    for (let y = 130; y < 400; y++) {
      for (let x = 174; x < 466; x++) {
        compared++;
        if (at(wide, x - 80, y - 130) !== at(tall, x - 174, y)) throw new Error(`the cuts differ at canvas ${x},${y}`);
      }
    }
    expect(compared).toBe(292 * 270);
  });

  it('the places are given by kind where the cut shows them, and a place the cut does not show is not given', () => {
    const sorted = (scene: ComposedScene, kind: (typeof SLOT_KINDS)[number]): string[] => (scene.slots[kind] ?? []).map((s) => `${s.name} ${s.x},${s.ground}`).sort();
    const wide = composeScene(KIT, ask({ stage: 'wide' }));
    // Every kind but shore: this kit marks no shore place, and its scenes are key for key what was recorded.
    expect(Object.keys(wide.slots)).toEqual(SLOT_KINDS.filter((kind) => kind !== 'shore'));
    expect(wide.slots.shore).toBeUndefined();
    expect(sorted(wide, 'flora')).toEqual(['flora0 120,220', 'flora1 250,230', 'flora2 440,220']);
    expect(sorted(wide, 'ground')).toEqual(['ground0 180,215', 'ground1 320,215', 'ground2 420,215']);
    expect(sorted(wide, 'water')).toEqual(['water0 170,185', 'water1 320,190']);
    expect(sorted(wide, 'titan')).toEqual(['titan0 220,115']);
    expect(wide.slots.flora.every((s) => s.kind === 'flora')).toBe(true);
    expect(wide.horizon).toBe(120);
    // The tall cut is canvas columns 174 to 465: flora2 (520), ground2 (500) and herd0 (150) are outside it.
    const tall = composeScene(KIT, ask({ stage: 'tall' }));
    expect(sorted(tall, 'flora')).toEqual(['flora0 26,350', 'flora1 156,360']);
    expect(sorted(tall, 'ground')).toEqual(['ground0 86,345', 'ground1 226,345']);
    expect(sorted(tall, 'herd')).toEqual(['herd1 256,272']);
    expect(tall.horizon).toBe(250);
    expect(composeScene(KIT, ask({ route: 'abyss' })).horizon).toBeNull();
  });

  it('a kit that marks shore places gives them where the cut shows them, and nothing else of the scene changes', () => {
    // Canvas 250,315 and 420,320 are in the wide cut (its corner is 80,130); the tall cut's columns are 174 to 465.
    const text = testSceneKitText().replace('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore0 shore 250 320\nslot shore1 shore 500 325');
    expect(text).not.toBe(testSceneKitText());
    const kit = parseSceneKit(text);
    const [wide, plain] = [composeScene(kit, ask({ stage: 'wide' })), composeScene(KIT, ask({ stage: 'wide' }))];
    expect(Object.keys(wide.slots)).toEqual([...SLOT_KINDS]);
    expect([...wide.slots.shore!].map((s) => `${s.name} ${s.x},${s.ground}`).sort()).toEqual(['shore0 170,190', 'shore1 420,195']);
    expect(wide.slots.shore!.every((s) => s.kind === 'shore')).toBe(true);
    expect(composeScene(kit, ask({ stage: 'tall' })).slots.shore!.map((s) => s.name)).toEqual(['shore0']);
    // The other kinds are taken in the same order, and the planes are the same: a new kind moves nothing.
    const { shore: _shore, ...others } = wide.slots;
    expect(others).toEqual(plain.slots);
    expect(wide.steps).toEqual(plain.steps);
    // A cut that shows no shore place has no shore key.
    const far = parseSceneKit(testSceneKitText().replace('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore1 shore 600 325'));
    expect(composeScene(far, ask({ stage: 'tall' })).slots.shore).toBeUndefined();
  });

  it('the places of a kind are taken in an order the world\'s seed decides, not the order of the file', () => {
    const first = (seed: number, region = 'temperate'): string => composeScene(KIT, ask({ worldSeed: seed, regionKey: region })).slots.flora[0]!.name;
    const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
    expect(new Set(seeds.map((seed) => first(seed)))).toEqual(new Set(['flora0', 'flora1', 'flora2']));
    expect(first(7)).toBe(first(7));
    expect(new Set(['temperate', 'jungle', 'marsh', 'tundra', 'karst', 'savanna'].map((region) => first(7, region))).size).toBeGreaterThan(1);
    // Every order of three is some world's, and each is the same places.
    const orders = new Set(seeds.map((seed) => orderPlaces(LAND.slots, 'flora', seed, 'temperate').map((s) => s.name).join()));
    expect(orders.size).toBe(6);
    for (const seed of seeds) expect(orderPlaces(LAND.slots, 'ground', seed, 'temperate').map((s) => s.name).sort()).toEqual(['ground0', 'ground1', 'ground2']);
    // Each kind has its own order: the creatures' is not the plants'.
    expect(seeds.some((seed) => orderPlaces(LAND.slots, 'flora', seed, 'temperate').map((s) => s.name.slice(-1)).join() !== orderPlaces(LAND.slots, 'ground', seed, 'temperate').map((s) => s.name.slice(-1)).join())).toBe(true);
  });
});

describe('the water', () => {
  /** A small kit with a band 60 rows tall under row 199, and nothing over it but the sky unless a test says. */
  const river = (lines: Parameters<typeof small>[0] = {}): SceneKit => small({ head: 'water 200 259 b', ...lines });
  /** The values a band of ramp b is drawn in, in a scene of a small kit. */
  const tones = (scene: ComposedScene, kit: SceneKit): Record<'s0' | 's1' | 's2' | 's3' | 'h01' | 'h12' | 'q01' | 'q23', number> => {
    const [s0, mixes] = [valueOf('b', 0, kit), scene.colours.length - 4];
    return { s0, s1: s0 + 1, s2: s0 + 2, s3: s0 + 3, h01: mixes, h12: mixes + 1, q01: mixes + 2, q23: mixes + 3 };
  };
  /** The columns of row `y` that hold `value`. */
  const columns = (picture: ScenePicture, y: number, value: number): number[] => Array.from({ length: picture.w }, (_, x) => x).filter((x) => at(picture, x, y) === value);
  const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /** `rows` rows of a full-width bar of ramp a's lightest shade, as a layer's three alternates. */
  const bar = (rows: number): string => three(Array.from({ length: rows }, () => '4').join('\n'));
  /** The places where two pictures of one size differ. */
  const changes = (a: ScenePicture, b: ScenePicture): number[][] => where(a, () => true).filter(([x, y]) => at(a, x!, y!) !== at(b, x!, y!));

  it('no row of the band is the row as far above it turned over: the band is water, not a second picture', () => {
    const water = KIT.ramps.findIndex((r) => r.name === 'water');
    // The land route's band is canvas rows 301 to 329; the tall cut starts at row 0.
    for (const [stage, first, w] of [['tall', 301, 292], ['wide', 171, 480]] as const) {
      const picture = still(KIT, { stage, vegetation: true });
      for (let k = 0; k <= 28; k++) {
        const mirrored = Array.from({ length: w }, (_, x) => 1 + 4 * water + ((at(picture, x, first - 1 - k) - 1) & 3));
        const row = Array.from({ length: w }, (_, x) => at(picture, x, first + k));
        expect(row, `${stage} row ${first + k}`).not.toEqual(mirrored);
      }
    }
    expect((at(still(KIT, { stage: 'tall' }), 0, 330) - 1) >> 2).not.toBe(water);
    // In the wide cut the band is the same rows, moved by the cut's corner; its four mixed colours follow the kit's.
    const scene = composeScene(KIT, ask({ stage: 'wide' }));
    expect(scene.steps.find((s) => s.kind === 'water')).toEqual({ kind: 'water', first: 171, last: 199, left: 80, base: 1 + 4 * water, mixes: 1 + 4 * KIT.ramps.length, worldSeed: 133, regionKey: 'temperate' });
    expect(scene.colours).toEqual([...sceneColours(KIT, 'day', false), ...waterMixes(KIT.ramps[water]!.lights.day)]);
    expect(waterMixes([0x000000, 0x404040, 0x808080, 0xc0c0c1])).toEqual([0x202020, 0x606060, 0x303030, 0x909090]);
  });

  it('the band lies over the layers behind it and under the ground and the frame; a bank drawn inside it stays a bank', () => {
    const kit = small({ head: 'water 200 209 b', ground: `layer ground line=205 repeat=1 ramps=a\n${three('4')}`, frame: `layer frame line=207 repeat=1 ramps=a\n${three('4')}` });
    const scene = composeScene(kit, ask());
    const picture = flattenScene(scene);
    const own = new Set(Object.values(tones(scene, kit)));
    for (const y of [200, 204, 206, 209]) for (let x = 0; x < picture.w; x++) if (!own.has(at(picture, x, y))) throw new Error(`row ${y} column ${x}: ${at(picture, x, y)} is not a water value`);
    for (const y of [199, 210]) expect((at(picture, 3, y) - 1) >> 2, `row ${y}`).toBe(0); // the sky, above and below the band
    expect(at(picture, 3, 205)).toBe(valueOf('a', 3, kit)); // the ground's row
    expect(at(picture, 3, 207)).toBe(valueOf('a', 3, kit)); // the frame's row
  });

  it('with nothing over it the band is a calm body: three flat tones, lighter far off, crossed by a few dashes', () => {
    const kit = river();
    const scene = composeScene(kit, ask());
    const picture = flattenScene(scene);
    const t = tones(scene, kit);
    // The first row is one tone; the tone of most of a row steps darker at 18 and 32 parts in 64 of the band's 60 rows.
    expect(columns(picture, 200, t.s2)).toHaveLength(picture.w);
    const most = (d: number): number => [t.s1, t.h12, t.s2].reduce((best, v) => (columns(picture, 200 + d, v).length > columns(picture, 200 + d, best).length ? v : best));
    expect([0, 10, 13, 19, 25, 27, 33, 45, 59].map(most)).toEqual([t.s2, t.s2, t.s2, t.h12, t.h12, t.h12, t.s1, t.s1, t.s1]);
    // Nothing is over it, so nothing is as dark as a reflection but a dark ripple on the darkest tone.
    for (let d = 0; d < 28; d++) expect(columns(picture, 200 + d, t.h01), `row ${d}`).toEqual([]);
    expect(where(picture, (v) => v === t.s0)).toEqual([]);
    // Ripples and glints are there, and they are few: in every row most of the water is its flat tone.
    expect(where(picture, (v) => v === t.s3).length).toBeGreaterThan(0);
    expect(where(picture, (v) => v === t.h01).length).toBeGreaterThan(0);
    for (const d of [0, 5, 10, 13, 19, 25, 27, 33, 45, 59]) expect(columns(picture, 200 + d, most(d)).length, `row ${d}`).toBeGreaterThan((picture.w * 2) / 3);
  });

  it('a reflection lies only under a mass: the middle plane, what stands in the middle distance and the near plane, never the sky, its bodies or the far plane', () => {
    const kit = river();
    const scene = composeScene(kit, ask());
    const t = tones(scene, kit);
    const plain = flattenScene(scene);
    const drawnAt = (point: InsertionPoint): ScenePicture =>
      flattenScene(scene, (name, target) => { if (name === point) standPicture(target, block(20, 45, 7), { x: 60, ground: 199 }, 2); });
    // A block 20 wide and 45 tall on columns 51 to 70, standing on the band's edge. In the sky it is a moon: the band is as it was.
    const moon = drawnAt('sky-bodies');
    expect(columns(moon, 199, FLORA_BASE + 2 * FLORA_SPAN + 7)).toEqual(range(51, 70));
    expect(changes(moon, plain).every(([, y]) => y! < 200)).toBe(true);
    // In the middle distance it is a mass. The band's first row is dark under it, in whole blocks of four columns, and nowhere else.
    const mass = drawnAt('midground');
    expect(columns(mass, 200, t.q01)).toEqual(range(48, 71));
    expect(columns(mass, 200, t.s2)).toEqual([...range(0, 47), ...range(72, mass.w - 1)]);
    // Nothing of the block's own is in the band, and no column further than a block and a row's sway from it is touched.
    expect(where(mass, (v) => v >= FLORA_BASE).every(([, y]) => y! < 200)).toBe(true);
    const touched = changes(mass, plain).filter(([, y]) => y! >= 200);
    expect(touched.length).toBeGreaterThan(100);
    expect(touched.every(([x, y]) => x! >= 46 && x! <= 73 && y! < 222)).toBe(true);
    // The planes: a bar 30 rows tall over the band drawn by the far plane is not reflected; drawn by the middle or the near plane it is.
    const far = flattenScene(composeScene(river({ far: `layer far line=199 repeat=1 ramps=a\n${bar(30)}` }), ask()));
    expect(columns(far, 199, valueOf('a', 3, kit))).toHaveLength(far.w);
    expect(columns(far, 200, t.s2)).toHaveLength(far.w);
    const near = flattenScene(composeScene(river({ near: `layer near line=199 repeat=1 ramps=a\n${bar(30)}` }), ask()));
    expect(columns(near, 200, t.q01)).toHaveLength(near.w);
  });

  it('a reflection is as long as a third of the mass over it, less its tongued edge, and at most 22 rows', () => {
    const kit = river();
    const scene = composeScene(kit, ask());
    const plain = flattenScene(scene);
    /** The band rows of column 60 that a block `tall` rows tall over it changes. */
    const reach = (tall: number): number[] => {
      const picture = flattenScene(scene, (name, target) => { if (name === 'midground') standPicture(target, block(40, tall, 7), { x: 60, ground: 199 }, 0); });
      return range(200, 259).filter((y) => at(picture, 60, y) !== at(plain, 60, y)).map((y) => y - 200);
    };
    // 18 rows of mass: 6 rows of reflection, and the tongue's six rows come off: nothing.
    expect(reach(18)).toEqual([]);
    // 30 rows: 10, of which 4 are whole and up to 6 a tongue. 60 rows: 20, of which 14 are whole.
    const [short, long] = [reach(30), reach(60)];
    expect(short.slice(0, 2)).toEqual([0, 1]);
    expect(Math.max(...short)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...short)).toBeLessThan(10);
    expect(Math.max(...long)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...long)).toBeLessThan(20);
    // A wall of 199 rows is reflected as 66 rows are: 16 rows whole, and with its tongues no more than 22.
    const wall = flattenScene(composeScene(river({ near: `layer near line=199 repeat=1 ramps=a\n${bar(199)}` }), ask()));
    const deepest = Math.max(...changes(wall, plain).filter(([, y]) => y! >= 200).map(([, y]) => y! - 200));
    expect(deepest).toBeGreaterThanOrEqual(15);
    expect(deepest).toBeLessThan(22);
  });

  it('a mass one pixel wide is reflected as a block four columns wide: no tooth of a single pixel', () => {
    const kit = river();
    const scene = composeScene(kit, ask());
    const t = tones(scene, kit);
    // A comb: teeth one pixel wide and 60 tall, 9 columns apart.
    const comb: PixelBuffer = { w: 96, h: 64, pixels: new Uint8Array(96 * 64) };
    for (let y = 2; y < 62; y++) for (let x = 3; x < 96; x += 9) comb.pixels[y * 96 + x] = 7;
    const picture = flattenScene(scene, (name, target) => { if (name === 'midground') standPicture(target, comb, { x: 120, ground: 199 }, 0); });
    const teeth = columns(picture, 199, FLORA_BASE + 7);
    expect(teeth).toHaveLength(11);
    expect(teeth.every((x, i) => i === 0 || x - teeth[i - 1]! === 9)).toBe(true);
    // The band's first row: each tooth's own block of four columns, whole, and nothing between.
    expect(columns(picture, 200, t.q01)).toEqual(teeth.flatMap((x) => range(x - (x % 4), x - (x % 4) + 3)));
    // Below it, where no ripple, glint or tone edge lies (a row of the two flat values alone), every run of either is at least two columns wide.
    let judged = 0;
    for (let y = 200; y < 214; y++) {
      const row = range(0, picture.w - 1).map((x) => at(picture, x, y));
      if (row.some((v) => v !== t.q01 && v !== t.s2)) continue;
      judged++;
      for (let x = 1; x < row.length - 1; x++) if (row[x - 1] !== row[x] && row[x + 1] !== row[x]) throw new Error(`row ${y} column ${x}: a tooth one pixel wide`);
    }
    expect(judged).toBeGreaterThan(1);
  });

  it('what is drawn after the band has no reflection: a swimmer, a resident, a plant', () => {
    const kit = river({ near: `layer near line=199 repeat=1 ramps=a\n${bar(40)}` });
    const scene = composeScene(kit, ask());
    const plain = flattenScene(scene);
    for (const point of ['swimmers', 'residents', 'plants'] as const) {
      // A block 20 wide and 12 tall in the band, its lowest row on row 230; and one standing on the band's far edge.
      for (const ground of [230, 199]) {
        const picture = flattenScene(scene, (name, target) => { if (name === point) standPicture(target, block(20, 12, 7), { x: 60, ground }, 1); });
        const own = where(picture, (v) => v >= FLORA_BASE);
        expect(own).toHaveLength(20 * 12);
        expect(changes(picture, plain), `${point} on row ${ground}`).toEqual(own);
      }
    }
  });

  it('the same world shows the same water every time, another world other ripples, and every light the same water in its own colours', () => {
    const kit = river({ near: `layer near line=199 repeat=1 ramps=a\n${bar(40)}` });
    const band = (over: Partial<SceneRequest>): string => flattenScene(composeScene(kit, ask(over))).pixels.slice(200 * 480, 260 * 480).join();
    expect(band({})).toBe(band({}));
    expect(band({ worldSeed: 134 })).not.toBe(band({}));
    expect(band({ regionKey: 'marsh' })).not.toBe(band({}));
    for (const light of SCENE_LIGHTS) expect(band({ light }), light).toBe(band({}));
    // The kit of the tests, both cuts, drawn twice: the same bytes.
    for (const stage of SCENE_STAGES) expect(still(KIT, { stage, vegetation: true }).pixels).toEqual(still(KIT, { stage, vegetation: true }).pixels);
  });

  it('a route with no water band has no water in it: its picture is its planes laid one over another and its colours the kit\'s alone', () => {
    const water = KIT.ramps.findIndex((r) => r.name === 'water');
    for (const route of ['reef', 'abyss', 'deck'] as const) {
      for (const stage of SCENE_STAGES) {
        const scene = composeScene(KIT, ask({ route, stage, vegetation: true }));
        const laid = new Uint16Array(scene.w * scene.h);
        for (const step of scene.steps) if (step.kind === 'plane') step.buffer.pixels.forEach((v, i) => { if (v !== 0) laid[i] = v; });
        expect(flattenScene(scene).pixels, `${route} ${stage}`).toEqual(laid);
        expect(scene.colours, `${route} ${stage}`).toEqual(sceneColours(KIT, 'day', true));
      }
      expect(still(KIT, { route }).pixels.some((v) => (v - 1) >> 2 === water), route).toBe(false);
      expect(composeScene(KIT, ask({ route })).steps.some((s) => s.kind === 'water')).toBe(false);
    }
    expect(still(KIT, { route: 'island' }).pixels.some((v) => (v - 1) >> 2 === water)).toBe(true);
  });
});

describe('what the world\'s own card decides', () => {
  it('a world with plant life shows the kit\'s growth, and a world without shows the place bare', () => {
    const leaf = KIT.ramps.findIndex((r) => r.name === 'leaf');
    const bare = composeScene(KIT, ask({ vegetation: false }));
    const grown = composeScene(KIT, ask({ vegetation: true }));
    // The far range's growth is a drawing, in its layer's own plane, and only on a world with plant life.
    expect(planeOf(bare, 'far').pixels.some((v) => (v - 1) >> 2 === leaf)).toBe(false);
    expect(where(planeOf(grown, 'far'), (v) => (v - 1) >> 2 === leaf).length).toBeGreaterThan(400);
    for (const name of ['sky', 'middle', 'near', 'ground', 'frame']) expect(planeOf(grown, name), name).toEqual(planeOf(bare, name));
  });

  it('the ground is bare by colour, not by a drawing: on a lifeless world its grass is shown as soil', () => {
    const [grass, soil] = ['grass', 'soil'].map((name) => KIT.ramps.findIndex((r) => r.name === name)) as [number, number];
    const bare = composeScene(KIT, ask({ vegetation: false }));
    const grown = composeScene(KIT, ask({ vegetation: true }));
    // The ground's plane is the same pixels either way, grass among them.
    expect(where(planeOf(bare, 'ground'), (v) => (v - 1) >> 2 === grass).length).toBeGreaterThan(400);
    // The colours differ in the grass ramp alone: with plant life its own, without it the soil's.
    const four = (colours: readonly number[], ramp: number): number[] => colours.slice(1 + 4 * ramp, 5 + 4 * ramp);
    expect(four(grown.colours, grass)).toEqual([...KIT.ramps[grass]!.lights.day]);
    expect(four(bare.colours, grass)).toEqual([...KIT.ramps[soil]!.lights.day]);
    expect(bare.colours.filter((c, i) => c !== grown.colours[i])).toHaveLength(4);
    expect(sceneColours(KIT, 'night', false).slice(1 + 4 * grass, 5 + 4 * grass)).toEqual([...KIT.ramps[soil]!.lights.night]);
    // A kit with no bare line is the same colours on every world.
    const reef = parseSceneKit(testSceneKitText('reef'));
    expect(sceneColours(reef, 'day', false)).toEqual(sceneColours(reef, 'day', true));
  });

  it('under lying snow a lifeless world keeps the snow ground of a living one, as in the legacy game', () => {
    // The kit's grass and soil are different colours under snow, so a swap would show.
    const [grass, soil] = ['grass', 'soil'].map((name) => KIT.ramps.find((r) => r.name === name)!) as [SceneKit['ramps'][number], SceneKit['ramps'][number]];
    expect(grass.lights.snow).not.toEqual(soil.lights.snow);
    expect(composeScene(KIT, ask({ light: 'snow', vegetation: false })).colours).toEqual(composeScene(KIT, ask({ light: 'snow', vegetation: true })).colours);
    // In every other light the lifeless ground is soil.
    for (const light of SCENE_LIGHTS.filter((l) => l !== 'snow')) expect(sceneColours(KIT, light, false), light).not.toEqual(sceneColours(KIT, light, true));
  });

  it('growth lies on the alternate the world picked, and moves with it', () => {
    // Each alternate of the near layer is one pixel at another column; its growth is one pixel right above it.
    const alts = (row: number, value: string): string => [20, 60, 100].map((x) => `alt x=${x}\n${value}\n`).join('\n');
    const kit = small({ near: `layer near line=200 repeat=0 ramps=b drift=30\n${alts(200, '1')}`, more: `layer near-growth line=199 repeat=0 ramps=b\n${alts(199, '4')}` });
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const picture = still(kit, { worldSeed: seed, vegetation: true });
      const [[x, y]] = where(picture, (v) => v === valueOf('b', 0, kit)) as [[number, number]];
      expect(y).toBe(200);
      expect(where(picture, (v) => v === valueOf('b', 3, kit)), `seed ${seed}`).toEqual([[x, 199]]);
      seen.add(`${x}`);
    }
    expect(seen.size).toBeGreaterThan(15);
  });

  it('snow is a light: the same planes in the kit\'s snow colours', () => {
    const day = composeScene(KIT, ask({ light: 'day', vegetation: true }));
    const snow = composeScene(KIT, ask({ light: 'snow', vegetation: true }));
    expect(snow.steps).toEqual(day.steps);
    const river = KIT.ramps.find((ramp) => ramp.name === 'water')!;
    expect(snow.colours).toEqual([0, ...KIT.ramps.flatMap((ramp) => ramp.lights.snow), ...waterMixes(river.lights.snow)]);
    expect(snow.colours).not.toEqual(day.colours);
    expect(snow.gaps).toEqual([]);
  });

  it('frozen water is the kit\'s ice and no water its dry bed, in place of the water band', () => {
    const [water, ice, soil] = ['water', 'ice', 'soil'].map((name) => KIT.ramps.findIndex((r) => r.name === name));
    const band = (picture: ScenePicture): Set<number> => new Set(Array.from({ length: 29 * 480 }, (_, i) => (at(picture, i % 480, 171 + Math.floor(i / 480)) - 1) >> 2));
    // Liquid: the water ramp and the band's mixed colours, whose values follow the kit's last ramp.
    expect(band(still(KIT))).toEqual(new Set([water, KIT.ramps.length]));
    expect(band(still(KIT, { water: 'frozen' }))).toEqual(new Set([ice]));
    expect(band(still(KIT, { water: 'none' }))).toEqual(new Set([soil]));
    const frozen = composeScene(KIT, ask({ water: 'frozen' }));
    expect(order(frozen).slice(5, 8)).toEqual(['near', 'ice', '(swimmers)']);
    expect(order(composeScene(KIT, ask({ water: 'none' }))).slice(5, 8)).toEqual(['near', 'dry', '(swimmers)']);
    expect(frozen.gaps).toEqual([]);
    // The island route has a band and no ice: the band is drawn as liquid is, and the gap is counted.
    const island = composeScene(KIT, ask({ route: 'island', water: 'frozen' }));
    expect(island.gaps).toEqual(['state:ice']);
    expect(flattenScene(island)).toEqual(still(KIT, { route: 'island' }));
    expect(composeScene(KIT, ask({ route: 'island', water: 'none' })).gaps).toEqual(['state:dry']);
    // A route with no band has nothing to freeze.
    expect(composeScene(KIT, ask({ route: 'deck', water: 'frozen' })).gaps).toEqual([]);
  });
});

describe('a picture stood in a scene', () => {
  const blank = (): ScenePicture => ({ w: 200, h: 120, pixels: new Uint16Array(200 * 120) });

  it('stands with its feet on the place\'s row and its middle on the place\'s column, in its own pixel values', () => {
    const target = blank();
    standPicture(target, block(7, 10, 3), { x: 120, ground: 100 }, 0);
    const drawn = where(target, (v) => v !== 0);
    expect(drawn).toHaveLength(70);
    expect(new Set(target.pixels)).toEqual(new Set([0, FLORA_BASE + 3]));
    expect([Math.min(...drawn.map(([x]) => x!)), Math.max(...drawn.map(([x]) => x!))]).toEqual([117, 123]);
    expect([Math.min(...drawn.map(([, y]) => y!)), Math.max(...drawn.map(([, y]) => y!))]).toEqual([91, 100]);
  });

  it('is stood whole, however tall: every drawn pixel of it is in the scene', () => {
    const target = blank();
    standPicture(target, block(5, 60, 2), { x: 50, ground: 110 }, 0);
    const drawn = where(target, (v) => v !== 0);
    expect(drawn).toHaveLength(5 * 60);
    expect([Math.min(...drawn.map(([, y]) => y!)), Math.max(...drawn.map(([, y]) => y!))]).toEqual([51, 110]);
  });

  it('each keeps its own values apart from the next', () => {
    const target = blank();
    standPicture(target, block(3, 3, 1), { x: 20, ground: 50 }, 0);
    standPicture(target, block(3, 3, 28), { x: 60, ground: 50 }, 1);
    standPicture(target, block(3, 3, 5), { x: 100, ground: 50 }, 2);
    expect(FLORA_SPAN).toBeGreaterThan(28);
    expect([20, 60, 100].map((x) => at(target, x, 50))).toEqual([FLORA_BASE + 1, FLORA_BASE + FLORA_SPAN + 28, FLORA_BASE + 2 * FLORA_SPAN + 5]);
  });

  it('what falls outside the scene is dropped, and an empty picture draws nothing', () => {
    const target = blank();
    standPicture(target, block(9, 9, 4), { x: 1, ground: 3 }, 0);
    expect(where(target, (v) => v !== 0)).toHaveLength(6 * 4);
    const empty = blank();
    standPicture(empty, block(0, 0, 0), { x: 50, ground: 50 }, 0);
    expect(empty.pixels.some((v) => v !== 0)).toBe(false);
  });

  it('a scene holds 1,024 stood pictures: the next is refused by name, as is a value no creature picture holds', () => {
    expect(MAX_STOOD).toBe(1024);
    const target = blank();
    standPicture(target, block(1, 1, 28), { x: 5, ground: 5 }, 1023);
    expect(at(target, 5, 5)).toBe(0xffff - 3);
    expect(() => standPicture(target, block(1, 1, 1), { x: 5, ground: 5 }, 1024)).toThrow('scene: picture number 1024 is outside 0 to 1023: a scene holds 1024 stood pictures');
    expect(() => standPicture(target, block(1, 1, 1), { x: 5, ground: 5 }, -1)).toThrow(RangeError);
    expect(() => standPicture(target, block(2, 2, FLORA_SPAN), { x: 5, ground: 5 }, 0)).toThrow('scene: picture 0 holds pixel value 32: a stood picture\'s values are below 32');
  });
});

describe('the light', () => {
  it('each of the five lights has the kit\'s colours for it, and the planes themselves are the same in every light', () => {
    const day = composeScene(KIT, ask({ light: 'day', vegetation: true }));
    // The kit's colours, then the four mixed colours of the land route's water band.
    expect(day.colours.slice(0, 1 + 4 * KIT.ramps.length)).toEqual(sceneColours(KIT, 'day'));
    expect(day.colours.length).toBe(1 + 4 * KIT.ramps.length + 4);
    expect(day.colours.slice(0, 5)).toEqual([0, 0x3c6eaa, 0x5a8cc8, 0x78aae6, 0x96c8ff]);
    expect(day.colours[valueOf('mark', 3)]).toBe(KIT.ramps.find((r) => r.name === 'mark')!.lights.day[3]);
    expect(SCENE_LIGHTS).toHaveLength(5);
    expect(new Set(SCENE_LIGHTS.map((light) => composeScene(KIT, ask({ light })).colours.join())).size).toBe(5);
    for (const light of SCENE_LIGHTS) expect(composeScene(KIT, ask({ light, vegetation: true })).steps).toEqual(day.steps);
    expect('ambient' in day).toBe(false);
    // Every pixel of a still has a colour in the table.
    for (const v of flattenScene(day).pixels) if (v === 0 || v >= day.colours.length) throw new Error(`pixel value ${v} has no colour`);
  });
});

describe('what the composer refuses', () => {
  it('a stage, a light or a water state that is not one', () => {
    expect(() => composeScene(KIT, ask({ stage: 'square' as 'wide' }))).toThrow('scene: no stage square');
    expect(() => composeScene(KIT, ask({ light: 'dawn' as 'day' }))).toThrow('scene: no light dawn');
    expect(() => composeScene(KIT, ask({ light: 'constructor' as 'day' }))).toThrow('scene: no light constructor');
    expect(() => composeScene(KIT, ask({ water: 'steam' as 'none' }))).toThrow('scene: no water state steam');
  });

  it('a request that does not say whether the world has plant life', () => {
    expect(() => composeScene(KIT, ask({ vegetation: undefined as unknown as boolean }))).toThrow('scene: vegetation is undefined: say true or false');
  });
});
