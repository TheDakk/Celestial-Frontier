import { describe, expect, it } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import {
  ATMOSPHERE_LAYERS, CUT_SIZE, GROWTH_LAYERS, MAX_SCENE_RAMPS, SCENE_LAYERS, SCENE_LIGHTS, SCENE_ROUTES, SCENE_WIDTH, SLOT_KINDS, STANDS_ON,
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
/** A small whole kit: one route, six layers of three one-pixel alternates; `extra` lines follow the route line, `more` the layers. */
const tiny = (extra = '', more = ''): string => [
  'scene tiny height=400',
  ...SCENE_LIGHTS.map((light) => `ramp a ${light} 101010 202020 303030 404040`),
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
    expect(GROWTH_LAYERS).toEqual(['far-growth', 'middle-growth', 'near-growth', 'frame-growth']);
    expect(WATER_STATE_LAYERS).toEqual(['ice', 'dry']);
    expect(ATMOSPHERE_LAYERS).toEqual(['mist', 'shafts', 'drift', 'steam', 'halo', 'shimmer']);
    // Snow is a light: the day with snow lying. The legacy game's snow is a palette (13021), not a drawing.
    expect(SCENE_LIGHTS).toEqual(['day', 'dusk', 'night', 'storm', 'snow']);
    expect(SLOT_KINDS).toEqual(['flora', 'ground', 'water', 'air', 'herd', 'settlement', 'titan', 'road', 'spot', 'shore']);
    expect(STANDS_ON).toEqual({ flora: 'ground', ground: 'ground', water: null, air: null, herd: 'middle', settlement: 'middle', titan: null, road: 'ground', spot: null, shore: null });
    expect(SCENE_WIDTH).toBe(640);
    expect(CUT_SIZE).toEqual({ wide: [480, 270], tall: [292, 400] });
  });

  it('the test kit parses to six layers with three alternates each', () => {
    const kit = parseSceneKit(TEXT);
    expect(kit.biome).toBe('temperate');
    expect(kit.height).toBe(400);
    // One kit a route: each holds the one route the game lands on in its biome.
    for (const [route, biome] of [['land', 'temperate'], ['island', 'opensea'], ['reef', 'coral'], ['abyss', 'abyssal'], ['deck', 'banded']] as const) {
      const one = parseSceneKit(testSceneKitText(route));
      expect([one.biome, one.routes.map((r) => r.route)]).toEqual([biome, [route]]);
      expect(one.routes[0]!.layers.map((l) => l.name), route).toEqual(['sky', 'far', 'middle', 'near', 'ground', 'frame']);
      for (const layer of one.routes[0]!.layers) expect(layer.alternates.length, `${route} ${layer.name}`).toBe(3);
    }
    expect(parseSceneKit(testSceneKitText('abyss')).routes[0]!.atmosphere.map((l) => [l.name, l.alternates.length])).toEqual([['shafts', 2]]);
  });

  it('what the test kit says is what the parsed kit holds', () => {
    const kit = parseSceneKit(TEXT);
    expect(kit.ramps.map((r) => r.name)).toEqual(['sky', 'cloud', 'hill', 'wood', 'soil', 'grass', 'stone', 'water', 'mark', 'leaf', 'ice']);
    expect(kit.ramps[0]?.lights.day).toEqual([0x3c6eaa, 0x5a8cc8, 0x78aae6, 0x96c8ff]);
    expect(kit.ramps[0]?.lights.night).toEqual([0x003296, 0x1450b4, 0x326ed2, 0x508cf0]);
    expect(Object.keys(kit.ramps[0]!.lights)).toEqual(['day', 'dusk', 'night', 'storm', 'snow']);
    expect({ ...kit.bare }).toEqual({ grass: 'soil' });
    const land = kit.routes[0]!;
    expect(land.cuts).toEqual({ wide: [80, 130], tall: [174, 0] });
    expect(land.horizon).toBe(250);
    expect(land.water).toEqual({ y0: 301, y1: 329, ramp: 'water' });
    expect(land.slots.map((s) => `${s.name} ${s.kind} ${s.x},${s.ground}`)).toEqual([
      'flora0 flora 200,350', 'flora1 flora 330,360', 'flora2 flora 520,350', 'ground0 ground 260,345', 'ground1 ground 400,345', 'ground2 ground 500,345',
      'water0 water 250,315', 'water1 water 400,320', 'air0 air 300,180', 'air1 air 450,160', 'herd0 herd 150,275', 'herd1 herd 430,272',
      'settlement0 settlement 360,278', 'titan0 titan 300,245', 'road0 road 240,398',
    ]);
    expect(land.covers.map((l) => [l.name, l.alternates.length])).toEqual([['far-growth', 3]]);
    expect(land.waterStates.map((l) => l.name)).toEqual(['ice', 'dry']);
    const [sky, , , near, , frame] = land.layers;
    expect({ line: sky!.line, repeat: sky!.repeat, drift: sky!.drift, ramps: sky!.ramps }).toEqual({ line: 399, repeat: true, drift: 0, ramps: ['sky', 'cloud'] });
    expect([sky!.alternates[0]!.w, sky!.alternates[0]!.h, sky!.alternates[0]!.x]).toEqual([8, 400, 0]);
    expect(sky!.alternates[0]!.pixels.length).toBe(8 * 400);
    expect(near!.drift).toBe(24);
    expect(frame!.repeat).toBe(false);
    expect(frame!.alternates.map((a) => [a.x, a.w, a.h])).toEqual([[280, 60, 30], [290, 40, 36], [296, 20, 42]]);
    const abyss = parseSceneKit(testSceneKitText('abyss')).routes[0]!;
    expect([abyss.water, abyss.horizon]).toEqual([null, null]);
    expect({ ...parseSceneKit(testSceneKitText('reef')).bare }).toEqual({});
    expect(parseSceneKit(testSceneKitText('deck')).routes[0]!.slots.map((s) => s.kind)).toEqual(['air', 'air', 'air', 'flora', 'flora', 'flora', 'titan', 'spot']);
  });

  it('layers are held in draw order whatever order the file has them in', () => {
    const lines = tiny().split('\n');
    const at = (name: string): number => lines.findIndex((l) => l.startsWith(`layer ${name} `));
    const frame = lines.splice(at('frame'), 10);
    lines.splice(at('sky'), 0, ...frame);
    expect(parseSceneKit(lines.join('\n')).routes[0]!.layers.map((l) => l.name)).toEqual([...SCENE_LAYERS]);
  });

  it('a state layer, a cover or an air layer may have one alternate, and may be left out', () => {
    expect(parseSceneKit(TEXT).routes[0]!.atmosphere).toEqual([]);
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
    expect(faultsOf(noDay)[0]).toMatch(/^line \d+: ramp sky has no day colours: every ramp is written for day, dusk, night, storm, snow$/);
    expect(faultsOf(without('ramp wood night ', ['ramp ']))).toEqual([`line ${lineOf('ramp wood day')}: ramp wood has no night colours: every ramp is written for day, dusk, night, storm, snow`]);
  });

  it('every fault of a kit is found in one reading, each on its own line of the message', () => {
    let text = planted('ramp sky dusk', 'ramp sky dawn');
    text = planted('slot flora0 flora 200 350', 'slot flora0 rock 200 350', text);
    text = planted('water 301 329 water', 'water 329 301 water', text);
    text = planted('line=399 repeat=1 ramps=sky,cloud', 'line=399 repeat=2 ramps=sky,cloud', text);
    const faults = faultsOf(text);
    expect(faults.map((f) => f.replace(/^line \d+: /, ''))).toEqual([
      "unknown light 'dawn': the lights are day, dusk, night, storm, snow",
      'water band 329 to 301: the first row is below the last',
      "unknown slot kind 'rock': the kinds are flora, ground, water, air, herd, settlement, titan, road, spot, shore",
      'repeat=2: write repeat=1 (tiled across the canvas) or repeat=0 (drawn once)',
      'route land: no layer sky (every route has sky, far, middle, near, ground, frame)',
      'water slot water0 needs a water band, and route land has none',
      'water slot water1 needs a water band, and route land has none',
      'route land line 1412: layer ice is drawn in place of the water band, and the route has none'.replace('1412', String(lineOf('layer ice ', text))),
      'route land line 1412: layer dry is drawn in place of the water band, and the route has none'.replace('1412', String(lineOf('layer dry ', text))),
      'ramp sky has no dusk colours: every ramp is written for day, dusk, night, storm, snow',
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
    ['a route twice', (t: string) => `${t}\nroute land wide=0,0 tall=0,0`, 'duplicate route land'],
    ['a layer twice', (t: string) => planted('layer middle ', 'layer far ', t), 'duplicate layer far'],
    ['a ramp light twice', (t: string) => planted('ramp sky dusk', 'ramp sky day', t), 'duplicate ramp sky day'],
    ['a bad colour', (t: string) => planted('3c6eaa', '3c6ea', t), "'3c6ea' is not a colour: write six hex digits, as in 3c6eaa"],
    ['a ramp of three', (t: string) => planted(' 96c8ff', '', t), 'ramp sky day has 3 colours: a ramp is four, dark to light'],
    ['a ramp written light to dark', (t: string) => planted('3c6eaa 5a8cc8 78aae6 96c8ff', '96c8ff 78aae6 5a8cc8 3c6eaa', t), 'ramp sky day is not dark to light: 78aae6 is darker than 96c8ff before it'],
    ['a ramp after a route', (t: string) => `${t}\nramp late day 000000 000000 000000 000000`, 'ramp after a route: write every ramp before the first route'],
    ['an unknown ramp on a layer', (t: string) => planted('ramps=hill', 'ramps=hull', t), 'unknown ramp hull: a ramp is written, with its five lights, before the first route'],
    ['eight ramps on a layer', (t: string) => planted('ramps=hill', 'ramps=sky,cloud,hill,wood,soil,grass,stone,water', t), 'a layer names 1 to 7 ramps; this names 8'],
    ['a ramp twice on a layer', (t: string) => planted('ramps=sky,cloud', 'ramps=sky,sky', t), 'duplicate ramp sky'],
    ['a ramp that falls back to dark in its last step', (t: string) => planted('3c6eaa 5a8cc8 78aae6 96c8ff', '3c6eaa 5a8cc8 78aae6 5a8cc8', t), 'ramp sky day is not dark to light: 5a8cc8 is darker than 78aae6 before it'],
    ['a bare line of a ramp the kit lacks', (t: string) => planted('bare grass soil', 'bare grass sand', t), 'bare names ramp sand, which the kit does not have'],
    ['a ramp shown bare as itself', (t: string) => planted('bare grass soil', 'bare grass grass', t), 'bare grass grass: a ramp is not shown as itself'],
    ['a ramp with two bare lines', (t: string) => planted('bare grass soil', 'bare grass soil\nbare grass stone', t), 'duplicate bare grass'],
    ['a bare line with a value missing', (t: string) => planted('bare grass soil', 'bare grass', t), 'bare needs <ramp> <ramp shown in its place on a world with no plant life>'],
    ['a bare line that leads to another: the ramp shown must stay as it is', (t: string) => planted('bare grass soil', 'bare grass soil\nbare soil stone', t), 'bare grass soil: soil has a bare line of its own (bare soil stone): a ramp is shown as one that is itself on every world'],
    ['a bare line after a route', (t: string) => `${t}\nbare soil stone`, 'bare after a route: write every bare line before the first route'],
    ['a snow layer: snow is a light, not a drawing', (t: string) => `${t}\nlayer ground-snow line=399 repeat=1 ramps=soil\nalt\n1\n`, "unknown layer 'ground-snow'"],
    ['growth on the ground: the ground is bare by colour', (t: string) => `${t}\nlayer ground-growth line=399 repeat=1 ramps=leaf\nalt\n1\n`, "unknown layer 'ground-growth'"],
    ['a weather layer: the weather is not designed yet', (t: string) => `${t}\nlayer weather line=399 repeat=1 ramps=soil\nalt\n1\n`, "unknown layer 'weather'"],
    ['an ambient line: lighting is not a kit\'s to say', (t: string) => planted('bare grass soil', 'ambient night 101830 18', t), "unknown directive 'ambient'"],
    ['a water band with an unknown ramp', (t: string) => planted('water 301 329 water', 'water 301 329 sea', t), 'unknown ramp sea'],
    ['a water band below the canvas', (t: string) => planted('water 301 329', 'water 301 400', t), 'water band 301 to 400 is not on the canvas below its top row (rows 1 to 399)'],
    ['a water band with a value missing', (t: string) => planted('water 301 329 water', 'water 301 329', t), 'water needs <first row> <last row> <ramp>'],
    ['a second water band', (t: string) => planted('water 301 329 water', 'water 301 329 water\nwater 301 329 water', t), 'duplicate water: a route has one band'],
    ['a slot twice', (t: string) => planted('slot flora1 ', 'slot flora0 ', t), 'duplicate slot flora0'],
    ['a slot off the canvas', (t: string) => planted('slot flora0 flora 200 350', 'slot flora0 flora 640 350', t), 'slot flora0 at 640,350 is outside the canvas 640x400'],
    ['a slot with a value missing', (t: string) => planted('slot flora0 flora 200 350', 'slot flora0 flora 200', t), 'slot needs <name> <kind> <x> <ground>; it has 3 values'],
    ['a creature slot in the water band', (t: string) => planted('slot ground0 ground 260 345', 'slot ground0 ground 260 310', t), 'ground slot ground0 stands on row 310, inside the water band (rows 301 to 329): only a water slot, a shore slot or an air slot low over the water is in the band'],
    ['a swimmer out of the water', (t: string) => planted('slot water0 water 250 315', 'slot water0 water 250 350', t), 'water slot water0 is on row 350, outside the water band (rows 301 to 329): a swimmer of this route is in the band'],
    ['a flyer below the horizon', (t: string) => planted('slot air0 air 300 180', 'slot air0 air 300 260', t), 'air slot air0 is on row 260, at or below the horizon (row 250) and outside the water band (rows 301 to 329): a flyer is in the sky, or low over the water'],
    ['a flyer below the water band', (t: string) => planted('slot air0 air 300 180', 'slot air0 air 300 330', t), 'air slot air0 is on row 330, at or below the horizon (row 250) and outside the water band (rows 301 to 329)'],
    ['a shore place out of the water band', (t: string) => planted('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore0 shore 250 330', t), 'shore slot shore0 is on row 330, outside the water band (rows 301 to 329): a shore place is on the waterline, in the band'],
    ['a shore place above the water band', (t: string) => planted('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore0 shore 250 300', t), 'shore slot shore0 is on row 300, outside the water band (rows 301 to 329)'],
    ['a shore place on a route with no water band', () => tiny('slot shore0 shore 10 200'), 'shore slot shore0 needs a water band, and route land has none'],
    ['a shore place under the sea', () => tiny('slot shore0 shore 10 200').replace('route land', 'route reef'), 'shore slot shore0 is on route reef: a shore place is on a bank, and only the land and the island routes have one'],
    ['a kind that is nearly shore', (t: string) => planted('slot water0 water 250 315', 'slot water0 shores 250 315', t), "unknown slot kind 'shores': the kinds are flora, ground, water, air, herd, settlement, titan, road, spot, shore"],
    ['a horizon outside a cut', (t: string) => planted('horizon=250', 'horizon=120', t), 'horizon row 120 is not inside the wide cut (rows 131 to 399): both cuts show sky above it'],
    ['a layer line off the canvas', (t: string) => planted('line=399', 'line=400', t), 'line=400 is off the canvas (rows 0 to 399)'],
    ['a negative drift', (t: string) => planted('drift=24', 'drift=-1', t), 'drift=-1: write 0 to 639'],
    ['a ground that drifts', (t: string) => planted('line=399 repeat=1 ramps=soil,grass\n', 'line=399 repeat=1 ramps=soil,grass drift=8\n', t), 'the ground layer drifts: plants and creatures stand on it at fixed places, so leave drift= out'],
    ['a cover with a drift of its own', (t: string) => planted('repeat=1 ramps=leaf', 'repeat=1 ramps=leaf drift=4', t), 'layer far-growth has a drift of its own: it moves with far, so leave drift= out'],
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
    ['a kit with no route', () => `scene none height=400\n${SCENE_LIGHTS.map((l) => `ramp a ${l} 000000 000000 000000 000000`).join('\n')}`, 'kit none: no route'],
    ['a reserved name', (t: string) => planted('scene temperate', 'scene __proto__', t), "'__proto__' is not a biome name: use letters, digits, _ and -"],
    ['a water state layer with no water band', (t: string) => `${tiny()}\nlayer ice line=399 repeat=1 ramps=a\nalt\n1\n`, 'layer ice is drawn in place of the water band, and the route has none'],
  ])('%s', (_what, change, message) => {
    const faults = faultsOf(change(TEXT));
    expect(faults.some((fault) => fault.includes(message)), `none of:\n${faults.join('\n')}`).toBe(true);
    expect(() => parseSceneKit(change(TEXT))).toThrow(message);
  });

  it('a shore place on the waterline and a flyer low over the water are read: each inside the water band', () => {
    const shore = planted('slot water0 water 250 315', 'slot water0 water 250 315\nslot shore0 shore 240 301\nslot shore1 shore 300 329');
    expect(faultsOf(shore)).toEqual([]);
    const land = parseSceneKit(shore).routes[0]!;
    expect(land.slots.filter((s) => s.kind === 'shore')).toEqual([{ name: 'shore0', kind: 'shore', x: 240, ground: 301 }, { name: 'shore1', kind: 'shore', x: 300, ground: 329 }]);
    // A flyer on the band's first row and on its last; the row before the first is the bank, and refused above.
    for (const row of [301, 329]) expect(faultsOf(planted('slot air0 air 300 180', `slot air0 air 300 ${row}`)), String(row)).toEqual([]);
    expect(faultsOf(planted('slot air0 air 300 180', 'slot air0 air 300 300'))).toHaveLength(1);
    // The island route has a bank too.
    expect(faultsOf(tiny('water 100 300 a\nslot shore0 shore 10 200').replace('route land', 'route island'))).toEqual([]);
    // A route with no horizon has no sky rule for a flyer, with or without a band.
    expect(faultsOf(tiny('water 100 300 a\nslot air0 air 10 350'))).toEqual([]);
  });

  it('a water band may be taller than what is above it, and a cut may show it without the rows above: nothing of them is drawn in it', () => {
    expect(faultsOf(planted('water 301 329', 'water 100 128').replace(/^slot .*\n/gm, '').replace('horizon=250', 'horizon=140'))).toEqual([]);
    expect(faultsOf(tiny('water 100 300 a'))).toEqual([]);
    expect(faultsOf(tiny('water 140 260 a').replace('wide=0,0', 'wide=0,130'))).toEqual([]);
  });

  it('a faulty line is one fault: a ramp line that cannot be read is not also a missing light', () => {
    expect(faultsOf(planted('3c6eaa', 'zzzzzz'))).toHaveLength(1);
    expect(faultsOf(planted(' 96c8ff', ''))).toHaveLength(1);
    // A second line for the same ramp and light is a duplicate, though the first could not be read.
    expect(faultsOf(planted('ramp sky day 3c6eaa', 'ramp sky day zzzzzz 5a8cc8 78aae6 96c8ff\nramp sky day 3c6eaa')).map((f) => f.replace(/^line \d+: /, ''))).toEqual([
      "'zzzzzz' is not a colour: write six hex digits, as in 3c6eaa", 'duplicate ramp sky day',
    ]);
    expect(faultsOf(planted('3c6eaa 5a8cc8 78aae6 96c8ff', '96c8ff 78aae6 5a8cc8 3c6eaa'))).toHaveLength(1);
  });

  it('a kit with more ramps than a scene can hold is refused by name', () => {
    // 1 + 4 x 8190 values of the kit's, then a water band's four mixed colours: the last is 0x7FFC, below the first stood picture's 0x8000.
    expect(MAX_SCENE_RAMPS).toBe(8190);
    const ramps = (count: number): string => Array.from({ length: count }, (_, i) => SCENE_LIGHTS.map((light) => `ramp r${i} ${light} 000000 000000 000000 000000`).join('\n')).join('\n');
    const kit = (count: number): string => tiny().replace('route land', `${ramps(count)}\nroute land`);
    expect(faultsOf(kit(8190))).toEqual(['the kit has 8191 ramps: a scene holds at most 8190']);
    expect(faultsOf(kit(8189))).toEqual([]);
  });
});
