import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '@cf/art-compose';
import { testSceneKitText } from '@cf/art-testparts';
import {
  CUT_SIZE, FLORA_BASE, FLORA_SPAN, SCENE_LAYERS, SCENE_LIGHTS, SCENE_ROUTES, SCENE_STAGES, composeScene, parseSceneKit, pickLayer, sceneColours,
  type ComposedScene, type SceneKit, type SceneLayer, type SceneRequest, type SceneRoute,
} from '../src/index';

const KIT = parseSceneKit(testSceneKitText());
const LAND = KIT.routes[0]!;
const ask = (over: Partial<SceneRequest> = {}): SceneRequest => ({ worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', flora: [], ...over });
const at = (scene: ComposedScene, x: number, y: number): number => scene.buffer.pixels[y * scene.buffer.w + x]!;
/** The pixel value of a ramp's shade (0 dark to 3 light) in a composed scene of the kit. */
const valueOf = (ramp: string, shade: number, kit: SceneKit = KIT): number => 1 + 4 * kit.ramps.findIndex((r) => r.name === ramp) + shade;
const picks = (kit: SceneKit, route: SceneRoute, worldSeed: number, regionKey = 'temperate'): Record<string, number> =>
  Object.fromEntries(kit.routes.find((r) => r.route === route)!.layers.map((layer) => [layer.name, pickLayer(layer, worldSeed, regionKey).alternate]));
/** A solid block of one pixel value on a transparent canvas, as a creature picture is. */
const block = (w: number, h: number, value: number, canvas: readonly [number, number] = [96, 64], left = 40, top = 20): PixelBuffer => {
  const pixels = new Uint8Array(canvas[0] * canvas[1]);
  for (let y = top; y < top + h; y++) pixels.fill(value, y * canvas[0] + left, y * canvas[0] + left + w);
  return { w: canvas[0], h: canvas[1], pixels };
};
/** A small kit as text: every layer a one-colour column that repeats, so one more line decides what a test looks at. */
const LIGHTS = SCENE_LIGHTS.map((light, i) => `ramp a ${light} ${i}00000 ${i}11111 ${i}22222 ${i}33333\nramp b ${light} ${i}40000 ${i}50000 ${i}60000 ${i}70000`).join('\n');
const small = (lines: { head?: string; near?: string; frame?: string } = {}): SceneKit => parseSceneKit([
  'scene temperate height=400', LIGHTS, 'route land wide=0,0 tall=0,0', lines.head ?? '',
  'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, () => String(v)), '']),
  ...['far', 'middle', 'ground'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, 'alt', '.', '', 'alt', '.', '', 'alt', '.', '']),
  lines.near ?? 'layer near line=399 repeat=1 ramps=a\nalt\n.\n\nalt\n.\n\nalt\n.\n',
  lines.frame ?? 'layer frame line=399 repeat=1 ramps=a\nalt\n.\n\nalt\n.\n\nalt\n.\n',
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
    const drawn = (seed: number): string => composeScene(KIT, ask({ worldSeed: seed })).buffer.pixels.join();
    expect(drawn(1)).toBe(drawn(1));
    expect(new Set(seeds.slice(0, 12).map(drawn)).size).toBeGreaterThan(8);
  });

  it('the region is part of the pick: one world shows another view of the same kit in another region', () => {
    const regions = ['temperate', 'savanna', 'jungle', 'marsh', 'swamp', 'tundra', 'karst', 'coral'];
    expect(new Set(regions.map((region) => JSON.stringify(picks(KIT, 'land', 133, region)))).size).toBeGreaterThan(4);
  });

  it('adding a layer to a kit does not change the alternates picked for the others', () => {
    const extra: SceneLayer = { ...LAND.layers[1]!, name: 'mist' };
    for (let at = 0; at <= LAND.layers.length; at++) {
      const layers = [...LAND.layers.slice(0, at), extra, ...LAND.layers.slice(at)];
      const kit: SceneKit = { ...KIT, routes: [{ ...LAND, layers }] };
      for (const seed of [1, 2, 3, 133, 9001]) {
        const { mist: _mist, ...others } = picks(kit, 'land', seed);
        expect(others, `seed ${seed}, layer added at ${at}`).toEqual(picks(KIT, 'land', seed));
      }
    }
  });

  it('a layer that drifts stands its landmark somewhere else on another world, never further than its drift', () => {
    const near = LAND.layers.find((l) => l.name === 'near')!;
    const drifts = Array.from({ length: 200 }, (_, i) => pickLayer(near, i + 1, 'temperate').drift);
    expect(Math.min(...drifts)).toBe(0);
    expect(Math.max(...drifts)).toBe(24);
    expect(new Set(drifts).size).toBe(25);
    for (const layer of LAND.layers) if (layer.drift === 0) expect(pickLayer(layer, 77, 'temperate').drift).toBe(0);
    // The picture follows: a one-pixel landmark at column 10 lands at 10 plus the drift.
    const kit = small({ near: 'layer near line=200 repeat=0 ramps=b drift=50\nalt x=10\n4\n\nalt x=10\n4\n\nalt x=10\n4\n' });
    const landmark = valueOf('b', 3, kit);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const scene = composeScene(kit, ask({ worldSeed: seed }));
      const where = [...scene.buffer.pixels].flatMap((v, i) => (v === landmark ? [i] : []));
      const drift = pickLayer(kit.routes[0]!.layers[3]!, seed, 'temperate').drift;
      expect(where).toEqual([200 * 480 + 10 + drift]);
      seen.add(drift);
    }
    expect(seen.size).toBeGreaterThan(10);
  });
});

describe('the cut', () => {
  it('the tall cut is 292×400 and the wide cut 480×270, and neither is scaled (a marked pixel keeps its size)', () => {
    expect(CUT_SIZE).toEqual({ wide: [480, 270], tall: [292, 400] });
    const mark = valueOf('mark', 3);
    for (const [stage, w, h, left, top] of [['wide', 480, 270, 300 - 80, 380 - 130], ['tall', 292, 400, 300 - 174, 380]] as const) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const scene = composeScene(KIT, ask({ stage, worldSeed: seed }));
        expect([scene.buffer.w, scene.buffer.h, scene.buffer.pixels.length]).toEqual([w, h, w * h]);
        // The kit's mark is 4 by 3 at canvas 300,380 in every frame alternate: it is 4 by 3 here, moved by the cut's corner only.
        const marked = [...scene.buffer.pixels].flatMap((v, i) => (v === mark ? [[i % w, Math.floor(i / w)]] : []));
        const expected = [0, 1, 2].flatMap((dy) => [0, 1, 2, 3].map((dx) => [left + dx, top + dy]));
        expect(marked, `${stage} seed ${seed}`).toEqual(expected);
      }
    }
  });

  it('a cut shows the canvas from its corner: the same world in both stages agrees wherever the two cuts overlap', () => {
    const wide = composeScene(KIT, ask({ stage: 'wide' }));
    const tall = composeScene(KIT, ask({ stage: 'tall' }));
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

  it('the places are given where the cut shows them, and a place the cut does not show is not given', () => {
    expect(composeScene(KIT, ask({ stage: 'wide' })).slots).toEqual([
      { name: 'flora0', kind: 'flora', x: 120, ground: 220 }, { name: 'flora1', kind: 'flora', x: 250, ground: 230 }, { name: 'flora2', kind: 'flora', x: 440, ground: 220 },
      { name: 'resident0', kind: 'resident', x: 180, ground: 215 }, { name: 'resident1', kind: 'resident', x: 320, ground: 215 }, { name: 'resident2', kind: 'resident', x: 420, ground: 215 },
    ]);
    // The tall cut is canvas columns 174 to 465: flora2 (520) and resident2 (500) are outside it.
    expect(composeScene(KIT, ask({ stage: 'tall' })).slots).toEqual([
      { name: 'flora0', kind: 'flora', x: 26, ground: 350 }, { name: 'flora1', kind: 'flora', x: 156, ground: 360 },
      { name: 'resident0', kind: 'resident', x: 86, ground: 345 }, { name: 'resident1', kind: 'resident', x: 226, ground: 345 },
    ]);
  });
});

describe('the layers', () => {
  it('are drawn in order, the later over the earlier', () => {
    const frame = 'layer frame line=399 repeat=1 ramps=b\nalt\n1\n\nalt\n1\n\nalt\n1\n';
    const near = 'layer near line=399 repeat=1 ramps=b\nalt\n2\n2\n\nalt\n2\n2\n\nalt\n2\n2\n';
    const kit = small({ near, frame });
    const scene = composeScene(kit, ask({ stage: 'tall' }));
    expect(at(scene, 5, 399)).toBe(valueOf('b', 0, kit)); // the frame, over the near layer
    expect(at(scene, 5, 398)).toBe(valueOf('b', 1, kit)); // the near layer, over the sky
    expect([0, 1, 2].map((shade) => valueOf('a', shade, kit))).toContain(at(scene, 5, 397)); // the sky
  });

  it('a layer that repeats covers the canvas from edge to edge; one that does not is drawn once', () => {
    const kit = small({ near: 'layer near line=100 repeat=0 ramps=b\nalt x=7\n123\n\nalt x=7\n123\n\nalt x=7\n123\n', frame: 'layer frame line=50 repeat=1 ramps=b\nalt x=2\n1234\n\nalt x=2\n1234\n\nalt x=2\n1234\n' });
    const scene = composeScene(kit, ask());
    const b = (shade: number): number => valueOf('b', shade, kit);
    expect([6, 7, 8, 9, 10].map((x) => at(scene, x, 100))).toEqual([at(scene, 6, 99), b(0), b(1), b(2), at(scene, 10, 99)]);
    // The strip of four starts at column 2 and repeats both ways: column 0 is its third pixel.
    expect(Array.from({ length: 8 }, (_, x) => at(scene, x, 50))).toEqual([b(2), b(3), b(0), b(1), b(2), b(3), b(0), b(1)]);
    expect(at(scene, 479, 50)).toBe(b((479 - 2) % 4));
  });

  it('each of the five routes composes from a test kit of that route', () => {
    expect(KIT.routes.map((r) => r.route)).toEqual([...SCENE_ROUTES]);
    for (const route of SCENE_ROUTES) {
      for (const stage of SCENE_STAGES) {
        for (const seed of [1, 2, 3]) {
          const scene = composeScene(KIT, ask({ route, stage, worldSeed: seed }));
          expect(scene.gaps, `${route} ${stage}`).toEqual([]);
          expect([scene.buffer.w, scene.buffer.h]).toEqual([...CUT_SIZE[stage]]);
          expect(scene.buffer.pixels.includes(0), `${route} ${stage} seed ${seed} has an empty pixel`).toBe(false);
        }
      }
    }
    // The routes are different scenes, not one scene five times.
    expect(new Set(SCENE_ROUTES.map((route) => composeScene(KIT, ask({ route })).buffer.pixels.join())).size).toBe(5);
  });

  it('a kit that lacks the route asked for gives its first route, and the gap is counted', () => {
    const island = KIT.routes[1]!;
    const reef = KIT.routes[2]!;
    const kit: SceneKit = { ...KIT, routes: [island, reef] };
    const stood = composeScene(kit, ask({ route: 'land' }));
    expect(stood.gaps).toEqual(['route:land']);
    expect(stood.buffer).toEqual(composeScene(kit, ask({ route: 'island' })).buffer);
    expect(stood.slots).toEqual(composeScene(kit, ask({ route: 'island' })).slots);
    expect(composeScene(kit, ask({ route: 'reef' })).gaps).toEqual([]);
    expect(composeScene(kit, ask({ route: 'reef' })).buffer).not.toEqual(stood.buffer);
  });
});

describe('the water', () => {
  it('the row below the water line equals the row above it, recoloured', () => {
    const scene = composeScene(KIT, ask({ stage: 'tall' }));
    const water = KIT.ramps.findIndex((r) => r.name === 'water');
    // The land route's band is canvas rows 301 to 329; the tall cut starts at row 0.
    for (let k = 0; k <= 28; k++) {
      for (let x = 0; x < 292; x++) {
        const above = at(scene, x, 300 - k);
        const below = at(scene, x, 301 + k);
        if (below !== 1 + 4 * water + ((above - 1) & 3)) throw new Error(`row ${301 + k} column ${x}: ${below} does not mirror ${above}`);
      }
    }
    // What is mirrored has more than one shade: the band is a picture, not a flat fill.
    expect(new Set(Array.from({ length: 292 }, (_, x) => at(scene, x, 301))).size).toBeGreaterThan(1);
    // The ground begins under the band and is not water.
    expect((at(scene, 0, 330) - 1) >> 2).not.toBe(water);
  });

  it('the band lies under the ground, the plants and the frame, and over the layers behind', () => {
    const kit = small({ head: 'water 200 209 b', frame: 'layer frame line=204 repeat=1 ramps=a\nalt\n4\n\nalt\n4\n\nalt\n4\n' });
    const scene = composeScene(kit, ask());
    // The sky fills the canvas with one shade of a: the band shows that shade of b, and only the band does.
    const sky = at(scene, 3, 199);
    expect((sky - 1) >> 2).toBe(0);
    expect(at(scene, 3, 200)).toBe(valueOf('b', (sky - 1) & 3, kit));
    expect(at(scene, 3, 209)).toBe(valueOf('b', (sky - 1) & 3, kit));
    expect(at(scene, 3, 210)).toBe(sky);
    // The frame's row is drawn over the band.
    expect(at(scene, 3, 204)).toBe(valueOf('a', 3, kit));
  });

  it('the ground is drawn over the band: a bank drawn inside it stays a bank', () => {
    // Every ground alternate of this kit puts one row of a's lightest shade on row 205, inside the band (200 to 209).
    // The sky is one of a's three darker shades, so the band is b in one of its three darker shades.
    const lines = small({ head: 'water 200 209 b' });
    const bank = { ...lines.routes[0]!.layers[4]!, line: 205, alternates: [0, 1, 2].map(() => ({ w: 1, h: 1, x: 0, pixels: Uint8Array.of(4) })) };
    const kit: SceneKit = { ...lines, routes: [{ ...lines.routes[0]!, layers: lines.routes[0]!.layers.map((l) => (l.name === 'ground' ? bank : l)) }] };
    const scene = composeScene(kit, ask());
    const sky = at(scene, 3, 199);
    expect(at(scene, 3, 205)).toBe(valueOf('a', 3, kit));
    expect(at(scene, 3, 204)).toBe(valueOf('b', (sky - 1) & 3, kit));
    expect(at(scene, 3, 206)).toBe(valueOf('b', (sky - 1) & 3, kit));
  });

  it('a route with no water band has no water in it', () => {
    const water = KIT.ramps.findIndex((r) => r.name === 'water');
    for (const route of ['abyss', 'deck'] as const) {
      expect(composeScene(KIT, ask({ route })).buffer.pixels.some((v) => (v - 1) >> 2 === water), route).toBe(false);
    }
    expect(composeScene(KIT, ask({ route: 'island' })).buffer.pixels.some((v) => (v - 1) >> 2 === water)).toBe(true);
  });
});

describe('the world\'s own flora', () => {
  it('stands on the flora places: feet on the ground line, centred on the place, in its own pixel values', () => {
    const plant = block(7, 10, 3);
    const scene = composeScene(KIT, ask({ stage: 'wide', flora: [plant] }));
    // flora0 of the land route is at 120,220 in the wide cut: the block's bottom row is row 220, its middle column 120.
    const drawn = [...scene.buffer.pixels].flatMap((v, i) => (v >= FLORA_BASE ? [[i % 480, Math.floor(i / 480), v]] : []));
    expect(drawn.length).toBe(70);
    expect(new Set(drawn.map(([, , v]) => v))).toEqual(new Set([FLORA_BASE + 3]));
    expect([Math.min(...drawn.map(([x]) => x!)), Math.max(...drawn.map(([x]) => x!))]).toEqual([117, 123]);
    expect([Math.min(...drawn.map(([, y]) => y!)), Math.max(...drawn.map(([, y]) => y!))]).toEqual([211, 220]);
    // With no flora nothing of the kind is drawn, and the rest of the picture is the same.
    const bare = composeScene(KIT, ask({ stage: 'wide' }));
    expect(bare.buffer.pixels.some((v) => v >= FLORA_BASE)).toBe(false);
    expect([...scene.buffer.pixels].map((v, i) => (v >= FLORA_BASE ? bare.buffer.pixels[i] : v))).toEqual([...bare.buffer.pixels]);
  });

  it('each plant keeps its own values apart from the next, one place each, in order', () => {
    const scene = composeScene(KIT, ask({ stage: 'wide', flora: [block(3, 3, 1), block(3, 3, 28), block(3, 3, 5)] }));
    const where = (value: number): number[] => {
      const i = scene.buffer.pixels.indexOf(value);
      return i < 0 ? [] : [i % 480, Math.floor(i / 480)];
    };
    expect(FLORA_SPAN).toBeGreaterThan(28);
    expect(where(FLORA_BASE + 1)).toEqual([119, 218]);
    expect(where(FLORA_BASE + FLORA_SPAN + 28)).toEqual([249, 228]);
    expect(where(FLORA_BASE + 2 * FLORA_SPAN + 5)).toEqual([439, 218]);
  });

  it('a plant with no place the cut shows is not drawn', () => {
    // The tall cut shows two of the land route's three flora places.
    const flora = [block(3, 3, 1), block(3, 3, 2), block(3, 3, 3)];
    const tall = composeScene(KIT, ask({ stage: 'tall', flora }));
    expect(new Set([...tall.buffer.pixels].filter((v) => v >= FLORA_BASE))).toEqual(new Set([FLORA_BASE + 1, FLORA_BASE + FLORA_SPAN + 2]));
    // The deck has no flora place at all.
    expect(composeScene(KIT, ask({ route: 'deck', flora })).buffer.pixels.some((v) => v >= FLORA_BASE)).toBe(false);
  });

  it('a place the cut does not show takes no plant: the first plant stands on the first place that is shown', () => {
    // The tall cut of this kit is canvas columns 0 to 291: the first flora place (400) is outside it.
    const kit = small({ head: 'slot hidden flora 400 300\nslot shown flora 100 300' });
    const tall = composeScene(kit, ask({ stage: 'tall', flora: [block(3, 3, 7)] }));
    expect(tall.slots).toEqual([{ name: 'shown', kind: 'flora', x: 100, ground: 300 }]);
    expect(at(tall, 100, 300)).toBe(FLORA_BASE + 7);
    // The wide cut shows both, so there the first plant stands on the first.
    const wide = composeScene(small({ head: 'slot first flora 400 200\nslot second flora 100 200' }), ask({ stage: 'wide', flora: [block(3, 3, 7)] }));
    expect(at(wide, 400, 200)).toBe(FLORA_BASE + 7);
    expect(at(wide, 100, 200)).toBeLessThan(FLORA_BASE);
  });

  it('the frame is drawn over a plant, and an empty picture stands nowhere', () => {
    const kit = small({ head: 'slot f flora 100 300\nslot g flora 200 300', frame: 'layer frame line=300 repeat=1 ramps=b\nalt\n1\n\nalt\n1\n\nalt\n1\n' });
    const scene = composeScene(kit, ask({ stage: 'tall', flora: [block(4, 4, 9), block(0, 0, 0), block(2, 2, 6)] }));
    expect(at(scene, 100, 300)).toBe(valueOf('b', 0, kit)); // the frame's row
    expect(at(scene, 100, 299)).toBe(FLORA_BASE + 9);
    // The empty picture took its place and drew nothing; the third plant has no place.
    expect(scene.buffer.pixels.some((v) => v >= FLORA_BASE + FLORA_SPAN)).toBe(false);
  });

  it('a picture holding a value no creature picture holds is refused', () => {
    expect(() => composeScene(KIT, ask({ flora: [block(2, 2, FLORA_SPAN)] }))).toThrow(RangeError);
  });
});

describe('the light', () => {
  it('each light has the kit\'s colours for it, one for each pixel value, and the picture itself is the same in every light', () => {
    const day = composeScene(KIT, ask({ light: 'day' }));
    expect(day.colours).toEqual(sceneColours(KIT, 'day'));
    expect(day.colours.length).toBe(1 + 4 * KIT.ramps.length);
    expect(day.colours[0]).toBe(0);
    expect(day.colours.slice(1, 5)).toEqual([0x3c6eaa, 0x5a8cc8, 0x78aae6, 0x96c8ff]);
    expect(day.colours[valueOf('mark', 3)]).toBe(KIT.ramps.find((r) => r.name === 'mark')!.lights.day[3]);
    const tables = SCENE_LIGHTS.map((light) => composeScene(KIT, ask({ light })).colours.join());
    expect(new Set(tables).size).toBe(4);
    for (const light of SCENE_LIGHTS) expect(composeScene(KIT, ask({ light })).buffer).toEqual(day.buffer);
    // Every pixel of a composed scene has a colour in the table.
    for (const v of day.buffer.pixels) if (v === 0 || v >= day.colours.length) throw new Error(`pixel value ${v} has no colour`);
  });
});

describe('what the composer refuses', () => {
  it('a stage or a light that is not one', () => {
    expect(() => composeScene(KIT, ask({ stage: 'square' as 'wide' }))).toThrow('scene: no stage square');
    expect(() => composeScene(KIT, ask({ light: 'dawn' as 'day' }))).toThrow('scene: no light dawn');
    expect(() => composeScene(KIT, ask({ light: 'constructor' as 'day' }))).toThrow('scene: no light constructor');
  });
});
