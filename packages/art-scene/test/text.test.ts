import { describe, expect, it } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import { ATMOSPHERE_LAYERS, CUT_SIZE, SCENE_LAYERS, SCENE_LIGHTS, SCENE_ROUTES, SCENE_WIDTH, parseSceneKit, serialiseSceneKit } from '../src/index';

const TEXT = testSceneKitText();
/** The text with the first occurrence of `from` replaced; the test fails when `from` is not there. */
const planted = (from: string | RegExp, to: string, text = TEXT): string => {
  const next = text.replace(from, to);
  expect(next, `nothing to replace: ${String(from)}`).not.toBe(text);
  return next;
};
/** The text without one block: from the line starting `start` to the next line starting any of `ends` (or the end). */
const without = (start: string, ends: readonly string[], text = TEXT): string => {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.startsWith(start));
  expect(from, `no line starts ${start}`).toBeGreaterThanOrEqual(0);
  const to = lines.findIndex((l, i) => i > from && ends.some((e) => l.startsWith(e)));
  lines.splice(from, (to === -1 ? lines.length : to) - from);
  return lines.join('\n');
};
/** A small whole kit: one route, six layers of three one-pixel alternates. */
const tiny = (extra = ''): string => [
  'scene tiny height=400',
  ...SCENE_LIGHTS.map((light) => `ramp a ${light} 101010 202020 303030 404040`),
  'route land wide=0,0 tall=0,0',
  extra,
  ...SCENE_LAYERS.flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, 'alt', '1', '', 'alt', '2', '', 'alt', '3', '']),
].join('\n');

describe('the scenery kit format', () => {
  it('the names of the format', () => {
    expect(SCENE_ROUTES).toEqual(['land', 'island', 'reef', 'abyss', 'deck']);
    expect(SCENE_LAYERS).toEqual(['sky', 'far', 'middle', 'near', 'ground', 'frame']);
    expect(ATMOSPHERE_LAYERS).toEqual(['mist', 'shafts', 'weather']);
    expect(SCENE_LIGHTS).toEqual(['day', 'dusk', 'night', 'storm']);
    expect(SCENE_WIDTH).toBe(640);
    expect(CUT_SIZE).toEqual({ wide: [480, 270], tall: [292, 400] });
  });

  it('the test kit parses to six layers with three alternates each', () => {
    const kit = parseSceneKit(TEXT);
    expect(kit.biome).toBe('temperate');
    expect(kit.height).toBe(400);
    expect(kit.routes.map((r) => r.route)).toEqual(['land', 'island', 'reef', 'abyss', 'deck']);
    for (const route of kit.routes) {
      expect(route.layers.map((l) => l.name), route.route).toEqual(['sky', 'far', 'middle', 'near', 'ground', 'frame']);
      for (const layer of route.layers) expect(layer.alternates.length, `${route.route} ${layer.name}`).toBe(3);
      expect(route.atmosphere.map((l) => [l.name, l.alternates.length])).toEqual([['mist', 1], ['shafts', 2]]);
    }
  });

  it('what the test kit says is what the parsed kit holds', () => {
    const kit = parseSceneKit(TEXT);
    expect(kit.ramps.map((r) => r.name)).toEqual(['sky', 'cloud', 'hill', 'wood', 'soil', 'grass', 'stone', 'water', 'mark']);
    expect(kit.ramps[0]?.lights.day).toEqual([0x3c6eaa, 0x5a8cc8, 0x78aae6, 0x96c8ff]);
    expect(kit.ramps[0]?.lights.night).toEqual([0x003296, 0x1450b4, 0x326ed2, 0x508cf0]);
    const land = kit.routes[0]!;
    expect(land.cuts).toEqual({ wide: [80, 130], tall: [174, 0] });
    expect(land.water).toEqual({ y0: 301, y1: 329, ramp: 'water' });
    expect(land.slots).toEqual([
      { name: 'flora0', kind: 'flora', x: 200, ground: 350 }, { name: 'flora1', kind: 'flora', x: 330, ground: 360 }, { name: 'flora2', kind: 'flora', x: 520, ground: 350 },
      { name: 'resident0', kind: 'resident', x: 260, ground: 345 }, { name: 'resident1', kind: 'resident', x: 400, ground: 345 }, { name: 'resident2', kind: 'resident', x: 500, ground: 345 },
    ]);
    const [sky, , , near, , frame] = land.layers;
    expect({ line: sky!.line, repeat: sky!.repeat, drift: sky!.drift, ramps: sky!.ramps }).toEqual({ line: 399, repeat: true, drift: 0, ramps: ['sky', 'cloud'] });
    expect([sky!.alternates[0]!.w, sky!.alternates[0]!.h, sky!.alternates[0]!.x]).toEqual([16, 400, 0]);
    expect(sky!.alternates[0]!.pixels.length).toBe(16 * 400);
    expect(near!.drift).toBe(24);
    expect(frame!.repeat).toBe(false);
    expect(frame!.alternates.map((a) => [a.x, a.w, a.h])).toEqual([[280, 60, 30], [290, 40, 36], [296, 20, 42]]);
    expect(kit.routes[3]!.water).toBeNull();
    expect(kit.routes[4]!.slots.filter((s) => s.kind === 'flora')).toEqual([]);
  });

  it('layers are held in draw order whatever order the file has them in', () => {
    const lines = tiny().split('\n');
    const at = (name: string): number => lines.findIndex((l) => l.startsWith(`layer ${name} `));
    const frame = lines.splice(at('frame'), 10);
    lines.splice(at('sky'), 0, ...frame);
    expect(parseSceneKit(lines.join('\n')).routes[0]!.layers.map((l) => l.name)).toEqual([...SCENE_LAYERS]);
  });

  it('text written by the serialiser parses back equal', () => {
    const kit = parseSceneKit(TEXT);
    const text = serialiseSceneKit(kit);
    expect(parseSceneKit(text)).toEqual(kit);
    expect(serialiseSceneKit(parseSceneKit(text))).toBe(text);
    // Every part of a kit is written: a change to any one of them changes the text.
    const small = parseSceneKit(tiny('water 200 210 a\nslot f flora 5 300'));
    expect(parseSceneKit(serialiseSceneKit(small))).toEqual(small);
    const changed = [
      { ...small, biome: 'other' }, { ...small, height: 401 },
      { ...small, ramps: [{ name: 'a', lights: { ...small.ramps[0]!.lights, storm: [1, 2, 3, 4] as const } }] },
      { ...small, routes: [{ ...small.routes[0]!, cuts: { wide: [1, 0] as const, tall: [0, 0] as const } }] },
      { ...small, routes: [{ ...small.routes[0]!, water: null }] },
      { ...small, routes: [{ ...small.routes[0]!, slots: [{ name: 'f', kind: 'resident' as const, x: 5, ground: 300 }] }] },
      { ...small, routes: [{ ...small.routes[0]!, layers: small.routes[0]!.layers.map((l) => (l.name === 'near' ? { ...l, drift: 3 } : l)) }] },
      { ...small, routes: [{ ...small.routes[0]!, layers: small.routes[0]!.layers.map((l) => (l.name === 'far' ? { ...l, repeat: false } : l)) }] },
      { ...small, routes: [{ ...small.routes[0]!, layers: small.routes[0]!.layers.map((l) => (l.name === 'far' ? { ...l, alternates: l.alternates.map((a) => ({ ...a, x: 9 })) } : l)) }] },
    ];
    for (const kitChanged of changed) {
      expect(serialiseSceneKit(kitChanged)).not.toBe(serialiseSceneKit(small));
      expect(parseSceneKit(serialiseSceneKit(kitChanged))).toEqual(kitChanged);
    }
  });
});

describe('what the parser refuses', () => {
  it('a layer with two alternates is refused, naming the layer', () => {
    const lines = TEXT.split('\n');
    const far = lines.findIndex((l) => l.startsWith('layer far '));
    const second = lines.findIndex((l, i) => i > far + 1 && l.startsWith('alt'));
    const third = lines.findIndex((l, i) => i > second && l.startsWith('alt'));
    lines.splice(second, third - second);
    expect(() => parseSceneKit(lines.join('\n'))).toThrow('route land: layer far has 2 alternates, needs 3');
    expect(() => parseSceneKit(tiny())).not.toThrow();
  });

  it('a route without one of the six layers is refused, naming the layer', () => {
    expect(() => parseSceneKit(without('layer ground ', ['layer ', 'route ']))).toThrow('route land: no layer ground');
  });

  it('a cut box outside the canvas is refused', () => {
    expect(() => parseSceneKit(planted('wide=80,130', 'wide=80,131'))).toThrow('line 44: cut wide 80,131 is outside the canvas 640x400');
    expect(() => parseSceneKit(planted('wide=80,130', 'wide=161,130'))).toThrow('line 44: cut wide 161,130 is outside the canvas 640x400');
    expect(() => parseSceneKit(planted('tall=174,0', 'tall=349,0'))).toThrow('line 44: cut tall 349,0 is outside the canvas 640x400');
    expect(() => parseSceneKit(planted('tall=174,0', 'tall=-1,0'))).toThrow('line 44: cut tall -1,0 is outside the canvas 640x400');
    // The last place a box still fits.
    expect(() => parseSceneKit(planted('wide=80,130', 'wide=160,130'))).not.toThrow();
    expect(() => parseSceneKit(planted('tall=174,0', 'tall=348,0'))).not.toThrow();
  });

  it('a canvas too short for the tall cut is refused', () => {
    expect(() => parseSceneKit(planted('height=400', 'height=399'))).toThrow('line 6: height 399 is outside 400 to 1024');
  });

  it('a kit with no day ramp is refused', () => {
    const noDay = TEXT.split('\n').filter((l) => !/^ramp \S+ day /.test(l)).join('\n');
    expect(() => parseSceneKit(noDay)).toThrow('ramp sky: no day ramp');
    expect(() => parseSceneKit(without('ramp wood night ', ['ramp ']))).toThrow('ramp wood: no night ramp');
    expect(() => parseSceneKit(tiny().split('\n').filter((l) => !l.startsWith('ramp ')).join('\n'))).toThrow('unknown ramp a');
  });

  it('a pixel that needs a ramp the layer does not name', () => {
    expect(() => parseSceneKit(planted('ramps=hill\n', 'ramps=hill\nalt\n15\n\n'))).toThrow(/route land layer far alternate 1 line \d+: value '5' needs ramp 2 and the layer names 1/);
  });

  it.each([
    ['a second scene line', (t: string) => `${t}\nscene again height=400`, 'only one scene line'],
    ['a line before the scene line', (t: string) => `route land wide=0,0 tall=0,0\n${t}`, 'line 1: route before the scene line'],
    ['an unknown route', (t: string) => planted('route land ', 'route cave ', t), "line 44: unknown route 'cave'"],
    ['a route twice', (t: string) => planted('route island ', 'route land ', t), 'duplicate route land'],
    ['an unknown layer', (t: string) => planted('layer far ', 'layer horizon ', t), "unknown layer 'horizon'"],
    ['a layer twice', (t: string) => planted('layer middle ', 'layer far ', t), 'route land line 1384: duplicate layer far'],
    ['an unknown light', (t: string) => planted('ramp sky dusk', 'ramp sky dawn', t), "line 8: unknown light 'dawn'"],
    ['a ramp light twice', (t: string) => planted('ramp sky dusk', 'ramp sky day', t), 'line 8: duplicate ramp sky day'],
    ['a bad colour', (t: string) => planted('3c6eaa', '3c6ea', t), 'line 7: bad colour'],
    ['a ramp of three', (t: string) => planted(' 96c8ff', '', t), 'line 7: bad ramp'],
    ['a ramp after a route', (t: string) => `${t}\nramp late day 000000 000000 000000 000000`, 'ramp after a route'],
    ['an unknown ramp on a layer', (t: string) => planted('ramps=hill', 'ramps=hull', t), 'unknown ramp hull'],
    ['eight ramps on a layer', (t: string) => planted('ramps=hill', 'ramps=sky,cloud,hill,wood,soil,grass,stone,water', t), 'a layer names 1 to 7 ramps'],
    ['a ramp twice on a layer', (t: string) => planted('ramps=sky,cloud', 'ramps=sky,sky', t), 'duplicate ramp sky'],
    ['a water band with an unknown ramp', (t: string) => planted('water 301 329 water', 'water 301 329 sea', t), 'line 45: unknown ramp sea'],
    ['a water band upside down', (t: string) => planted('water 301 329', 'water 329 301', t), 'line 45: bad water band'],
    ['a water band below the canvas', (t: string) => planted('water 301 329', 'water 301 400', t), 'line 45: bad water band'],
    ['a water band taller than what is above it', (t: string) => planted('water 301 329', 'water 100 200', t), 'line 45: bad water band'],
    ['a second water band', (t: string) => planted('water 301 329 water', 'water 301 329 water\nwater 301 329 water', t), 'line 46: duplicate water'],
    ['a slot twice', (t: string) => planted('slot flora1 ', 'slot flora0 ', t), 'line 47: duplicate slot flora0'],
    ['a slot of an unknown kind', (t: string) => planted('slot flora0 flora', 'slot flora0 rock', t), "line 46: unknown slot kind 'rock'"],
    ['a slot off the canvas', (t: string) => planted('slot flora0 flora 200 350', 'slot flora0 flora 640 350', t), 'line 46: slot flora0 is outside the canvas'],
    ['a layer line off the canvas', (t: string) => planted('line=399', 'line=400', t), 'line 52: bad line 400'],
    ['a repeat that is not 0 or 1', (t: string) => planted('repeat=1', 'repeat=2', t), 'line 52: bad repeat'],
    ['a negative drift', (t: string) => planted('drift=24', 'drift=-1', t), 'bad drift'],
    ['an alternate outside a layer', (t: string) => planted('slot flora0', 'alt\nslot flora0', t), 'line 46: alt outside a layer'],
    ['an alternate with no rows', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n\nalt\n', t), 'has no rows'],
    ['rows of two widths', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n1\n', t), 'row width 64 differs from 1'],
    ['a row wider than the canvas', (t: string) => planted('ramps=hill\nalt\n', `ramps=hill\nalt\n${'1'.repeat(641)}\n\nalt\n`, t), 'wider than the canvas'],
    ['an unknown pixel character', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n?\n\nalt\n', t), "unknown pixel character '?'"],
    ['a pixel row outside an alternate', (t: string) => planted('slot flora0', '1111\nslot flora0', t), 'line 46: pixel row outside an alternate'],
    ['an unknown directive', (t: string) => planted('slot flora0', 'tree flora0', t), "line 46: unknown directive 'tree'"],
    ['an unknown option', (t: string) => planted('repeat=1', 'repeat=1 wrap=1', t), 'line 52: bad option wrap'],
    ['a missing option', (t: string) => planted(' repeat=1', '', t), 'line 52: layer needs repeat'],
    ['an alternate placed off the canvas', (t: string) => planted('alt x=280', 'alt x=640', t), 'bad x 640'],
    ['no route', () => 'scene none height=400\nramp a day 000000 000000 000000 000000', 'ramp a: no dusk ramp'],
    ['an empty text', () => '', 'no scene line'],
    ['a kit with no route', () => `scene none height=400\n${SCENE_LIGHTS.map((l) => `ramp a ${l} 000000 000000 000000 000000`).join('\n')}`, 'kit none: no route'],
    ['a reserved name', (t: string) => planted('scene temperate', 'scene __proto__', t), 'line 6: bad name __proto__'],
  ])('%s', (_what, change, message) => {
    expect(() => parseSceneKit(change(TEXT))).toThrow(message);
  });

  it('an atmosphere layer may have one alternate, and may be left out', () => {
    const kit = parseSceneKit(without('layer mist ', ['layer ', 'route ']));
    expect(kit.routes[0]!.atmosphere.map((l) => l.name)).toEqual(['shafts']);
    expect(() => parseSceneKit(planted('layer shafts line=290 repeat=0 ramps=cloud\nalt x=320', 'layer shafts line=290 repeat=0 ramps=cloud\nslot late resident 1 1\nalt x=320'))).toThrow('route land: layer shafts has 0 alternates, needs 1');
    const weather = parseSceneKit(planted('layer shafts line=290', 'layer weather line=290'));
    expect(weather.routes[0]!.atmosphere.map((l) => l.name)).toEqual(['mist', 'weather']);
  });
});
