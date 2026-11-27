import { describe, expect, it } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import {
  ATMOSPHERE_LAYERS, CUT_SIZE, GROWTH_LAYERS, MAX_SCENE_RAMPS, SCENE_LAYERS, SCENE_LIGHTS, SCENE_ROUTES, SCENE_WIDTH, SLOT_KINDS, SNOW_LAYERS, STANDS_ON,
  SceneKitError, WATER_STATE_LAYERS, parseSceneKit, readSceneKit,
} from '../src/index';

const TEXT = testSceneKitText();
/** The 1-based number of the first line that starts with `start`. */
const lineOf = (start: string, text = TEXT): number => {
  const at = text.split('\n').findIndex((l) => l.startsWith(start));
  expect(at, `no line starts ${start}`).toBeGreaterThanOrEqual(0);
  return at + 1;
};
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
const AMBIENT = SCENE_LIGHTS.map((light) => `ambient ${light} 000000 0`);
/** A small whole kit: one route, six layers of three one-pixel alternates; `extra` lines follow the route line, `more` the layers. */
const tiny = (extra = '', more = ''): string => [
  'scene tiny height=400',
  ...SCENE_LIGHTS.map((light) => `ramp a ${light} 101010 202020 303030 404040`),
  ...AMBIENT,
  'route land wide=0,0 tall=0,0',
  extra,
  ...SCENE_LAYERS.flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, 'alt', '1', '', 'alt', '2', '', 'alt', '3', '']),
  more,
].join('\n');
const faultsOf = (text: string): readonly string[] => readSceneKit(text).faults;

describe('the scenery kit format', () => {
  it('the names of the format', () => {
    expect(SCENE_ROUTES).toEqual(['land', 'island', 'reef', 'abyss', 'deck']);
    expect(SCENE_LAYERS).toEqual(['sky', 'far', 'middle', 'near', 'ground', 'frame']);
    expect(GROWTH_LAYERS).toEqual(['far-growth', 'middle-growth', 'near-growth', 'ground-growth', 'frame-growth']);
    expect(SNOW_LAYERS).toEqual(['far-snow', 'middle-snow', 'near-snow', 'ground-snow', 'frame-snow']);
    expect(WATER_STATE_LAYERS).toEqual(['ice', 'dry']);
    expect(ATMOSPHERE_LAYERS).toEqual(['mist', 'shafts', 'drift', 'steam', 'halo', 'shimmer', 'weather']);
    expect(SCENE_LIGHTS).toEqual(['day', 'dusk', 'night', 'storm']);
    expect(SLOT_KINDS).toEqual(['flora', 'ground', 'water', 'air', 'herd', 'settlement', 'titan']);
    expect(STANDS_ON).toEqual({ flora: 'ground', ground: 'ground', water: null, air: null, herd: 'middle', settlement: 'middle', titan: 'far' });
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
    expect(kit.ramps.map((r) => r.name)).toEqual(['sky', 'cloud', 'hill', 'wood', 'soil', 'grass', 'stone', 'water', 'mark', 'snow', 'ice']);
    expect(kit.ramps[0]?.lights.day).toEqual([0x3c6eaa, 0x5a8cc8, 0x78aae6, 0x96c8ff]);
    expect(kit.ramps[0]?.lights.night).toEqual([0x003296, 0x1450b4, 0x326ed2, 0x508cf0]);
    expect(kit.ambient).toEqual({ day: { colour: 0, percent: 0 }, dusk: { colour: 0x402040, percent: 10 }, night: { colour: 0x101830, percent: 18 }, storm: { colour: 0x303840, percent: 12 } });
    const land = kit.routes[0]!;
    expect(land.cuts).toEqual({ wide: [80, 130], tall: [174, 0] });
    expect(land.horizon).toBe(250);
    expect(land.water).toEqual({ y0: 301, y1: 329, ramp: 'water' });
    expect(land.slots.map((s) => `${s.name} ${s.kind} ${s.x},${s.ground}`)).toEqual([
      'flora0 flora 200,350', 'flora1 flora 330,360', 'flora2 flora 520,350', 'ground0 ground 260,345', 'ground1 ground 400,345', 'ground2 ground 500,345',
      'water0 water 250,315', 'water1 water 400,320', 'air0 air 300,180', 'air1 air 450,160', 'herd0 herd 150,275', 'herd1 herd 430,272',
      'settlement0 settlement 360,278', 'titan0 titan 300,245',
    ]);
    expect(land.covers.map((l) => [l.name, l.alternates.length])).toEqual([['far-growth', 3], ['ground-growth', 3], ['ground-snow', 3]]);
    expect(land.waterStates.map((l) => l.name)).toEqual(['ice', 'dry']);
    const [sky, , , near, , frame] = land.layers;
    expect({ line: sky!.line, repeat: sky!.repeat, drift: sky!.drift, ramps: sky!.ramps }).toEqual({ line: 399, repeat: true, drift: 0, ramps: ['sky', 'cloud'] });
    expect([sky!.alternates[0]!.w, sky!.alternates[0]!.h, sky!.alternates[0]!.x]).toEqual([8, 400, 0]);
    expect(sky!.alternates[0]!.pixels.length).toBe(8 * 400);
    expect(near!.drift).toBe(24);
    expect(frame!.repeat).toBe(false);
    expect(frame!.alternates.map((a) => [a.x, a.w, a.h])).toEqual([[280, 60, 30], [290, 40, 36], [296, 20, 42]]);
    expect(kit.routes[3]!.water).toBeNull();
    expect(kit.routes[3]!.horizon).toBeNull();
    expect(kit.routes[4]!.slots.every((s) => s.kind === 'air')).toBe(true);
  });

  it('layers are held in draw order whatever order the file has them in', () => {
    const lines = tiny().split('\n');
    const at = (name: string): number => lines.findIndex((l) => l.startsWith(`layer ${name} `));
    const frame = lines.splice(at('frame'), 10);
    lines.splice(at('sky'), 0, ...frame);
    expect(parseSceneKit(lines.join('\n')).routes[0]!.layers.map((l) => l.name)).toEqual([...SCENE_LAYERS]);
  });

  it('a state layer, a cover or an air layer may have one alternate, and may be left out', () => {
    const kit = parseSceneKit(without('layer mist ', ['layer ', 'route ']));
    expect(kit.routes[0]!.atmosphere.map((l) => l.name)).toEqual(['shafts']);
    for (const name of ATMOSPHERE_LAYERS) {
      const one = parseSceneKit(tiny('', `layer ${name} line=399 repeat=1 ramps=a\nalt\n1\n`));
      expect(one.routes[0]!.atmosphere.map((l) => l.name)).toEqual([name]);
    }
    expect(faultsOf(tiny('', 'layer mist line=399 repeat=1 ramps=a\n'))).toEqual(['route land: layer mist has 0 alternates, needs 1']);
  });
});

describe('what the parser refuses', () => {
  it('a layer with two alternates is refused, naming the layer', () => {
    const lines = TEXT.split('\n');
    const far = lines.findIndex((l) => l.startsWith('layer far '));
    const second = lines.findIndex((l, i) => i > far + 1 && l.startsWith('alt'));
    const third = lines.findIndex((l, i) => i > second && l.startsWith('alt'));
    lines.splice(second, third - second);
    // The far range's growth has one drawing for each alternate of the far range, so it is named too.
    expect(faultsOf(lines.join('\n'))).toEqual([
      'route land: layer far has 2 alternates, needs 3',
      `route land line ${lineOf('layer far-growth ') - (third - second)}: layer far-growth has 3 alternates and far has 2: alternate n of far-growth is drawn over alternate n of far, so there is one for each`,
    ]);
    expect(() => parseSceneKit(tiny())).not.toThrow();
  });

  it('a route without one of the six layers is refused, naming the layer', () => {
    expect(faultsOf(without('layer middle ', ['layer ', 'route ']))).toEqual(['route land: no layer middle (every route has sky, far, middle, near, ground, frame)']);
  });

  it('a cut box outside the canvas is refused', () => {
    const at = lineOf('route land ');
    expect(faultsOf(planted('wide=80,130', 'wide=80,131'))[0]).toBe(`line ${at}: cut wide 80,131 is outside the canvas 640x400 (the cut is 480x270)`);
    expect(faultsOf(planted('wide=80,130', 'wide=161,130'))[0]).toBe(`line ${at}: cut wide 161,130 is outside the canvas 640x400 (the cut is 480x270)`);
    expect(faultsOf(planted('tall=174,0', 'tall=349,0'))[0]).toBe(`line ${at}: cut tall 349,0 is outside the canvas 640x400 (the cut is 292x400)`);
    expect(faultsOf(planted('tall=174,0', 'tall=-1,0'))[0]).toBe(`line ${at}: cut tall -1,0 is outside the canvas 640x400 (the cut is 292x400)`);
    // The last place a box still fits.
    expect(faultsOf(tiny().replace('wide=0,0', 'wide=160,130'))).toEqual([]);
    expect(faultsOf(tiny().replace('tall=0,0', 'tall=348,0'))).toEqual([]);
  });

  it('a kit with no day ramp is refused', () => {
    const noDay = TEXT.split('\n').filter((l) => !/^ramp \S+ day /.test(l)).join('\n');
    expect(faultsOf(noDay)).toHaveLength(11);
    expect(faultsOf(noDay)[0]).toMatch(/^line \d+: ramp sky has no day colours: every ramp is written for day, dusk, night, storm$/);
    expect(faultsOf(without('ramp wood night ', ['ramp ']))).toEqual([`line ${lineOf('ramp wood day')}: ramp wood has no night colours: every ramp is written for day, dusk, night, storm`]);
  });

  it('every fault of a kit is found in one reading, each on its own line of the message', () => {
    let text = planted('ramp sky dusk', 'ramp sky dawn');
    text = planted('slot flora0 flora 200 350', 'slot flora0 rock 200 350', text);
    text = planted('water 301 329 water', 'water 329 301 water', text);
    text = planted('line=399 repeat=1 ramps=sky,cloud', 'line=399 repeat=2 ramps=sky,cloud', text);
    const faults = faultsOf(text);
    expect(faults.map((f) => f.replace(/^line \d+: /, ''))).toEqual([
      "unknown light 'dawn': the lights are day, dusk, night, storm",
      'water band 329 to 301: the first row is below the last',
      "unknown slot kind 'rock': the kinds are flora, ground, water, air, herd, settlement, titan",
      'repeat=2: write repeat=1 (tiled across the canvas) or repeat=0 (drawn once)',
      'route land: no layer sky (every route has sky, far, middle, near, ground, frame)',
      'water slot water0 needs a water band, and route land has none',
      'water slot water1 needs a water band, and route land has none',
      'route land line 1412: layer ice is drawn in place of the water band, and the route has none'.replace('1412', String(lineOf('layer ice ', text))),
      'route land line 1412: layer dry is drawn in place of the water band, and the route has none'.replace('1412', String(lineOf('layer dry ', text))),
      'ramp sky has no dusk colours: every ramp is written for day, dusk, night, storm',
    ]);
    let thrown: unknown;
    try { parseSceneKit(text); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(SceneKitError);
    expect((thrown as SceneKitError).faults).toEqual(faults);
    expect((thrown as SceneKitError).message).toBe(faults.join('\n'));
  });

  it('one fault an alternate, not one a row; and the lines of a faulty layer line are passed over', () => {
    const ragged = planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n1\n');
    expect(faultsOf(ragged)).toHaveLength(1);
    expect(faultsOf(ragged)[0]).toMatch(/^route land layer far alternate 1 line \d+: row width 64 differs from 1$/);
    const badLayer = faultsOf(planted('layer middle line=', 'layer horizon line='));
    expect(badLayer).toHaveLength(2);
    expect(badLayer[0]).toMatch(/^line \d+: unknown layer 'horizon': the layers are sky, far, middle, near, ground, frame, far-growth, /);
    expect(badLayer[1]).toBe('route land: no layer middle (every route has sky, far, middle, near, ground, frame)');
  });

  it.each([
    ['a second scene line', (t: string) => `${t}\nscene again height=400`, 'only one scene line: a file is one kit'],
    ['a line before the scene line', (t: string) => `route land wide=0,0 tall=0,0\n${t}`, 'line 1: route before the scene line: a kit starts with scene <biome> height=<rows>'],
    ['an unknown route', (t: string) => planted('route land ', 'route cave ', t), "unknown route 'cave': the routes are land, island, reef, abyss, deck"],
    ['a route twice', (t: string) => planted('route island ', 'route land ', t), 'duplicate route land'],
    ['a layer twice', (t: string) => planted('layer middle ', 'layer far ', t), 'duplicate layer far'],
    ['a ramp light twice', (t: string) => planted('ramp sky dusk', 'ramp sky day', t), 'duplicate ramp sky day'],
    ['a bad colour', (t: string) => planted('3c6eaa', '3c6ea', t), "'3c6ea' is not a colour: write six hex digits, as in 3c6eaa"],
    ['a ramp of three', (t: string) => planted(' 96c8ff', '', t), 'ramp sky day has 3 colours: a ramp is four, dark to light'],
    ['a ramp written light to dark', (t: string) => planted('3c6eaa 5a8cc8 78aae6 96c8ff', '96c8ff 78aae6 5a8cc8 3c6eaa', t), 'ramp sky day is not dark to light: 78aae6 is darker than 96c8ff before it'],
    ['a ramp after a route', (t: string) => `${t}\nramp late day 000000 000000 000000 000000`, 'ramp after a route: write every ramp before the first route'],
    ['an unknown ramp on a layer', (t: string) => planted('ramps=hill', 'ramps=hull', t), 'unknown ramp hull: a ramp is written, with its four lights, before the first route'],
    ['eight ramps on a layer', (t: string) => planted('ramps=hill', 'ramps=sky,cloud,hill,wood,soil,grass,stone,water', t), 'a layer names 1 to 7 ramps; this names 8'],
    ['a ramp twice on a layer', (t: string) => planted('ramps=sky,cloud', 'ramps=sky,sky', t), 'duplicate ramp sky'],
    ['an ambient left out', (t: string) => planted('ambient night 101830 18\n', '', t), 'kit temperate: no ambient night: write ambient <light> <colour> <parts of 100> for day, dusk, night, storm'],
    ['an ambient above 100', (t: string) => planted('ambient night 101830 18', 'ambient night 101830 180', t), 'ambient night is 180 parts of 100: write 0 to 100'],
    ['a water band with an unknown ramp', (t: string) => planted('water 301 329 water', 'water 301 329 sea', t), 'unknown ramp sea'],
    ['a water band below the canvas', (t: string) => planted('water 301 329', 'water 301 400', t), 'water band 301 to 400 is not on the canvas below its top row (rows 1 to 399)'],
    ['a water band taller than what is above it', (t: string) => planted('water 301 329', 'water 100 200', t), 'water band 100 to 200 is 101 rows tall and only 100 rows are above it: each row of a band mirrors a row above the band'],
    ['a water band with a value missing', (t: string) => planted('water 301 329 water', 'water 301 329', t), 'water needs <first row> <last row> <ramp>'],
    ['a second water band', (t: string) => planted('water 301 329 water', 'water 301 329 water\nwater 301 329 water', t), 'duplicate water: a route has one band'],
    ['a water band that mirrors rows a cut does not show', () => tiny('water 140 260 a').replace('wide=0,0', 'wide=0,130'), 'the water band\'s row 260 mirrors row 19, which is above the wide cut (rows 130 to 399): move the band up, shorten it or move the cut'],
    ['a slot twice', (t: string) => planted('slot flora1 ', 'slot flora0 ', t), 'duplicate slot flora0'],
    ['a slot off the canvas', (t: string) => planted('slot flora0 flora 200 350', 'slot flora0 flora 640 350', t), 'slot flora0 at 640,350 is outside the canvas 640x400'],
    ['a slot with a value missing', (t: string) => planted('slot flora0 flora 200 350', 'slot flora0 flora 200', t), 'slot needs <name> <kind> <x> <ground>; it has 3 values'],
    ['a creature slot in the water band', (t: string) => planted('slot ground0 ground 260 345', 'slot ground0 ground 260 310', t), 'ground slot ground0 stands on row 310, inside the water band (rows 301 to 329): only a water slot is in the water'],
    ['a swimmer out of the water', (t: string) => planted('slot water0 water 250 315', 'slot water0 water 250 350', t), 'water slot water0 is on row 350, outside the water band (rows 301 to 329): a swimmer of this route is in the band'],
    ['a flyer below the horizon', (t: string) => planted('slot air0 air 300 180', 'slot air0 air 300 260', t), 'air slot air0 is on row 260, at or below the horizon (row 250): a flyer is in the sky'],
    ['a horizon outside a cut', (t: string) => planted('horizon=250', 'horizon=120', t), 'horizon row 120 is not inside the wide cut (rows 131 to 399): both cuts show sky above it'],
    ['a layer line off the canvas', (t: string) => planted('line=399', 'line=400', t), 'line=400 is off the canvas (rows 0 to 399)'],
    ['a negative drift', (t: string) => planted('drift=24', 'drift=-1', t), 'drift=-1: write 0 to 639'],
    ['a ground that drifts', (t: string) => planted('line=399 repeat=1 ramps=soil\n', 'line=399 repeat=1 ramps=soil drift=8\n', t), 'the ground layer drifts: plants and creatures stand on it at fixed places, so leave drift= out'],
    ['a cover with a drift of its own', (t: string) => planted('repeat=1 ramps=grass', 'repeat=1 ramps=grass drift=4', t), 'layer ground-growth has a drift of its own: it moves with ground, so leave drift= out'],
    ['an alternate off the right edge', (t: string) => planted('alt x=280', 'alt x=630', t), 'it starts at column 630, is 60 wide: it would end at column 689, past the canvas (columns 0 to 639)'],
    ['a drift that carries an alternate off the canvas', (t: string) => planted('line=399 repeat=0 ramps=stone,mark', 'line=399 repeat=0 ramps=stone,mark drift=600', t), 'it starts at column 280, is 60 wide and drifts up to 600: it would end at column 939, past the canvas (columns 0 to 639)'],
    ['an alternate taller than its line', (t: string) => planted(/layer far line=\d+ /, 'layer far line=5 ', t), 'it is 40 rows tall and its last row lands on row 5: 34 rows would be above the canvas'],
    ['an alternate outside a layer', (t: string) => planted('slot flora0', 'alt\nslot flora0', t), 'alt outside a layer: an alternate follows a layer line'],
    ['an alternate with no rows', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n\nalt\n', t), 'the alternate has no rows of pixels'],
    ['a row wider than the canvas', (t: string) => planted('ramps=hill\nalt\n', `ramps=hill\nalt\n${'1'.repeat(641)}\n\nalt\n`, t), 'row of 641 is wider than the canvas (640)'],
    ['an unknown pixel character', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n?\n\nalt\n', t), "unknown pixel character '?': the characters are . 1-9 a-s"],
    ['a pixel that needs a ramp the layer does not name', (t: string) => planted('ramps=hill\nalt\n', 'ramps=hill\nalt\n15\n\nalt\n', t), "value '5' needs ramp 2 and the layer names 1"],
    ['a pixel row outside an alternate', (t: string) => planted('slot flora0', '1111\nslot flora0', t), 'pixel row outside an alternate: rows follow an alt line'],
    ['an unknown directive', (t: string) => planted('slot flora0', 'tree flora0', t), "unknown directive 'tree'"],
    ['an unknown option', (t: string) => planted('repeat=1', 'repeat=1 wrap=1', t), "layer does not take 'wrap': it takes line, repeat, ramps, drift"],
    ['a missing option', (t: string) => planted(' repeat=1', '', t), 'layer needs repeat= (it takes line, repeat, ramps, drift)'],
    ['an alternate placed off the canvas', (t: string) => planted('alt x=280', 'alt x=640', t), 'x=640 is off the canvas (columns 0 to 639)'],
    ['a canvas too short for the tall cut', (t: string) => planted('height=400', 'height=399', t), 'height 399 is outside 400 to 1024'],
    ['an empty text', () => '', 'no scene line: a kit starts with scene <biome> height=<rows>'],
    ['a kit with no route', () => `scene none height=400\n${SCENE_LIGHTS.map((l) => `ramp a ${l} 000000 000000 000000 000000`).join('\n')}\n${AMBIENT.join('\n')}`, 'kit none: no route'],
    ['a reserved name', (t: string) => planted('scene temperate', 'scene __proto__', t), "'__proto__' is not a biome name: use letters, digits, _ and -"],
    ['a water state layer with no water band', (t: string) => `${tiny()}\nlayer ice line=399 repeat=1 ramps=a\nalt\n1\n`, 'layer ice is drawn in place of the water band, and the route has none'],
  ])('%s', (_what, change, message) => {
    const faults = faultsOf(change(TEXT));
    expect(faults.some((fault) => fault.includes(message)), `none of:\n${faults.join('\n')}`).toBe(true);
    expect(() => parseSceneKit(change(TEXT))).toThrow(message);
  });

  it('a kit with more ramps than a scene can hold is refused by name', () => {
    expect(MAX_SCENE_RAMPS).toBe(8191);
    const ramps = (count: number): string => Array.from({ length: count }, (_, i) => SCENE_LIGHTS.map((light) => `ramp r${i} ${light} 000000 000000 000000 000000`).join('\n')).join('\n');
    const kit = (count: number): string => tiny().replace('route land', `${ramps(count)}\nroute land`);
    expect(faultsOf(kit(8191))).toEqual(['the kit has 8192 ramps: a scene holds at most 8191']);
    expect(faultsOf(kit(8190))).toEqual([]);
  });
});
