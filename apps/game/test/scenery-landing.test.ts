import { describe, expect, it, vi } from 'vitest';
import { composeScene, parseSceneKit, stoodColours as litColours } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import { WEATHER_EVENT_WORD, landingSceneRoute, seasonAt, timeOfDayAt, weatherEventAt, weatherNow, worldEnvironment } from '@cf/domain-landing';
import { biomeFor } from '@cf/domain-strays';
import recorded from '../../../fixtures/v1/recorded/landing-weather.json' with { type: 'json' };
import {
  createWeatherClock, landingCard, landingLight, landingScene, paintScene, readSceneKits, sceneLayers, stoodColours, type LandingInput,
} from '../src/scenery';

const EARTH = { seed: 133, type: 'terran' };
const landingHeaderText = (header: { lead: string; world: string | null; region: string }): string => `${header.lead} — ${header.world === null ? header.region : `${header.world} · ${header.region}`}`;
const ROWS: ReadonlyArray<readonly string[]> = [['Water', 'Liquid oceans and rivers'], ['Life', 'Complex biosphere'], ['Civilization', 'None detected']];
const earth = (seconds: number, change: Partial<LandingInput> = {}): LandingInput => ({
  planet: EARTH, band: 'temperate', regionKey: 'temperate', route: 'land', worldName: 'Earth', rows: ROWS, seconds, stage: 'wide', ...change,
});
/** The first whole second from `from` at which the scene is as asked. */
function secondWhere(input: (seconds: number) => LandingInput, is: (scene: ReturnType<typeof landingScene>) => boolean, from = 0): number {
  for (let s = from; s < from + 200_000; s++) if (is(landingScene(input(s)))) return s;
  throw new Error('no such second');
}

describe('the clock (the named improvement)', () => {
  it('the same world, region and active-play second give the same scene request before and after a reload', async () => {
    const before = landingScene(earth(1234.5));
    // A reload: the module is read again, and the clock is the stored seconds of active play.
    vi.resetModules();
    const again = await import('../src/scenery');
    const clock = again.createWeatherClock(() => 1_234_500);
    const after = again.landingScene(earth(clock.seconds()));
    expect(after).toEqual(before);
    expect(after.request).toEqual({ worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: before.light, vegetation: true, water: before.request.water });
  });

  it('the weather does not change while a battle is open', () => {
    let ms = 44_000;
    const clock = createWeatherClock(() => ms);
    const calm = landingScene(earth(clock.seconds()));
    // The battle opens at 51 s of play: that is the second held, though the clock is first read much later.
    ms = 51_000;
    clock.hold();
    ms = 900_000;
    expect(clock.seconds()).toBe(51);
    const held = JSON.stringify(landingScene(earth(clock.seconds())));
    // The battle lasts long enough for the spell, the day and the season to turn many times over.
    const seen = new Set<string>();
    for (let step = 0; step < 400; step++) {
      ms += 7_000;
      clock.hold();
      seen.add(JSON.stringify(landingScene(earth(clock.seconds()))));
    }
    expect([...seen]).toEqual([held]);
    // Without the hold the same seconds show other skies: the test can fail.
    const free = new Set<string>();
    for (let at = 900_000; at <= ms; at += 7_000) free.add(landingScene(earth(at / 1000)).light);
    expect(free.size).toBeGreaterThan(1);
    clock.release();
    expect(clock.seconds()).toBe(ms / 1000);
    expect(calm.request.worldSeed).toBe(133);
  });

  it('Earth at the recorded seconds shows the recorded token and time of day', () => {
    type Case = { group: string; input: { seed: number; type: string; band: string }; at: Array<[number, number, string | null, boolean, string, string | null, unknown]> };
    const cases = (recorded as unknown as { cases: Case[] }).cases.filter((one) => one.group === 'world' && one.input.seed === 133 && one.input.type === 'terran');
    expect(cases.map((one) => one.input.band).sort()).toEqual(['cold', 'frozen', 'hot', 'temperate']);
    let rows = 0;
    for (const one of cases) {
      // A row: seconds, season, the token in force, whether it is falling, the time of day.
      for (const [seconds, , token, falling, time] of one.at) {
        const scene = landingScene(earth(seconds, { band: one.input.band }));
        expect([scene.time, scene.weather], `${one.input.band} at ${seconds}`).toEqual([time, falling ? token : null]);
        rows += 1;
      }
    }
    expect(rows).toBeGreaterThan(40);
  });
});

describe('the light, in the legacy order', () => {
  it('night, then twilight, then rain, then snow falling or lying, else day', () => {
    expect(landingLight('terran', 'night', 'rain', true)).toBe('night');
    expect(landingLight('terran', 'twilight', 'rain', true)).toBe('dusk');
    expect(landingLight('terran', 'day', 'rain', false)).toBe('storm');
    expect(landingLight('ocean', 'day', 'snow', true)).toBe('snow');
    expect(landingLight('terran', 'day', null, true)).toBe('snow');
    expect(landingLight('terran', 'day', null, false)).toBe('day');
    // Other worlds keep their own colours by day; a desert wears its dust storm; a molten world has no clock.
    expect(landingLight('ice', 'day', 'snow', true)).toBe('day');
    expect(landingLight('desert', 'day', 'dust', false)).toBe('storm');
    expect(landingLight('desert', 'night', 'dust', false)).toBe('night');
    expect(landingLight('lava', 'night', 'ash', false)).toBe('day');
  });

  it('deep winter shows snow on the ground', () => {
    const env = worldEnvironment(EARTH, 'temperate');
    // A day in deep winter under a clear sky: nothing falls, and the snow lies.
    const winter = secondWhere((s) => earth(s), (scene) => scene.time === 'day' && scene.weather === null && scene.snowLying);
    expect(seasonAt(EARTH, env, winter)).toBeLessThan(-0.45);
    const scene = landingScene(earth(winter));
    expect([scene.light, scene.request.light, scene.request.water]).toEqual(['snow', 'snow', 'frozen']);
    // The same hour in summer: no snow, and the river runs.
    const summer = secondWhere((s) => earth(s), (one) => one.time === 'day' && one.weather === null && !one.snowLying);
    expect(seasonAt(EARTH, env, summer)).toBeGreaterThanOrEqual(-0.45);
    expect([landingScene(earth(summer)).light, landingScene(earth(summer)).request.water]).toEqual(['day', 'liquid']);
    // The kit draws the ice in place of the water band, and its snow colours.
    const kit = parseSceneKit(testSceneKitText('land'));
    const names = (request: typeof scene.request): string[] => composeScene(kit, request).steps.map((step) => (step.kind === 'plane' ? step.name : step.kind === 'water' ? 'water' : `(${step.name})`));
    expect(names(scene.request)).toContain('ice');
    expect(names(scene.request)).not.toContain('water');
    expect(names(landingScene(earth(summer)).request)).toContain('water');
    expect(composeScene(kit, scene.request).colours).toEqual([0, ...kit.ramps.flatMap((ramp) => ramp.lights.snow)]);
  });

  it('snow falls as snow in deep winter, and the falling token is the descent\'s own', () => {
    const env = worldEnvironment(EARTH, 'temperate');
    const snowing = secondWhere((s) => earth(s), (scene) => scene.time === 'day' && scene.weather === 'snow');
    expect(weatherNow(EARTH, env, snowing)).toBe('snow');
    expect(landingScene(earth(snowing)).caption).toEqual(['local day', 'snowfall', ...eventWords(landingScene(earth(snowing)))]);
  });

  it('an aurora only at night on a world with a field, and never through rain or snow', () => {
    const night = secondWhere((s) => earth(s), (scene) => scene.time === 'night' && scene.weather === null);
    expect(landingScene(earth(night)).aurora).toBe(true);
    const wet = secondWhere((s) => earth(s), (scene) => scene.time === 'night' && scene.weather !== null);
    expect(landingScene(earth(wet)).aurora).toBe(false);
    const day = secondWhere((s) => earth(s), (scene) => scene.time === 'day');
    expect(landingScene(earth(day)).aurora).toBe(false);
    // Mars has no field: no aurora on any night.
    const mars = (s: number): LandingInput => earth(s, { planet: { seed: 134, type: 'desert' }, band: 'cold', regionKey: null, worldName: 'Mars' });
    expect(worldEnvironment({ seed: 134, type: 'desert' }, 'cold').hasField).toBe(false);
    for (let s = 0; s < 400; s += 7) expect(landingScene(mars(s)).aurora).toBe(false);
  });
});

const eventWords = (scene: ReturnType<typeof landingScene>): string[] => (scene.event === null ? [] : [WEATHER_EVENT_WORD[scene.event]]);

describe('a gas world\'s deck', () => {
  const jupiter = { seed: 135, type: 'gas' };
  const deck = (seconds: number, planet = jupiter, band = 'cold'): LandingInput => earth(seconds, { planet, band, regionKey: 'banded', route: 'deck', worldName: 'Jupiter' });

  it('shows its aurora at every hour: by day, at twilight and at night', () => {
    expect(worldEnvironment(jupiter, 'cold').hasField).toBe(true);
    for (const time of ['day', 'twilight', 'night'] as const) {
      const at = secondWhere(deck, (scene) => scene.time === time);
      expect([landingScene(deck(at)).time, landingScene(deck(at)).aurora], time).toEqual([time, true]);
    }
    // The land's aurora is still the night's alone.
    const day = secondWhere((s) => earth(s), (scene) => scene.time === 'day');
    expect(landingScene(earth(day)).aurora).toBe(false);
  });

  it('asks its weather event of the world\'s anchor biome, not of the region rolled', () => {
    // A gas world whose anchor biome is the hot-glow deck: only that biome rains iron.
    const band = 'hot';
    let planet = jupiter;
    for (let seed = 1; seed < 4000; seed++) {
      if (biomeFor({ seed, type: 'gas' }, band)?.['k'] !== 'hotglow') continue;
      planet = { seed, type: 'gas' };
      break;
    }
    expect(biomeFor(planet, band)?.['k']).toBe('hotglow');
    const raining = secondWhere((s) => deck(s, planet, band), (scene) => scene.event === 'ironrain');
    expect(landingScene(deck(raining, planet, band)).event).toBe('ironrain');
    // The region rolled is `banded`, which has no event of its own.
    expect(weatherEventAt(planet, 'banded', null, raining)).toBeNull();
  });
});

describe('the header and the caption', () => {
  it('the header is by route, and names the world before its region', () => {
    expect(landingHeaderText(landingScene(earth(0)).header)).toBe('Planetfall — Earth · temperate world');
    expect(landingHeaderText(landingScene(earth(0, { worldName: null })).header)).toBe('Planetfall — Temperate world');
    expect(landingHeaderText(landingScene(earth(0, { regionKey: 'opensea', route: 'island' })).header)).toBe('Planetfall — Earth · open-sea world');
    expect(landingHeaderText(landingScene(earth(0, { regionKey: 'coral', route: 'reef' })).header)).toBe('The reef — Earth · coral-shallows world');
    expect(landingHeaderText(landingScene(earth(0, { regionKey: 'abyssal', route: 'abyss', planet: { seed: 7, type: 'ocean' }, worldName: 'Thalassa' })).header)).toMatch(/^The deep — Thalassa · /);
    // A world with no region is named by its type.
    expect(landingHeaderText(landingScene(earth(0, { planet: { seed: 9, type: 'rocky' }, regionKey: null, worldName: 'Mercury' })).header)).toBe('Planetfall — Mercury · rocky world');
    // The deck names the world's anchor biome alone, as the legacy game does.
    const deck = landingScene(earth(0, { planet: { seed: 135, type: 'gas' }, band: 'cold', regionKey: 'banded', route: 'deck', worldName: 'Jupiter' }));
    expect(deck.header.world).toBeNull();
    expect(landingHeaderText(deck.header)).toMatch(/^Cloud deck — \S/);
  });

  it('the caption is the time of day, the weather falling and the event; the sea has none of them', () => {
    const clear = secondWhere((s) => earth(s), (scene) => scene.time === 'day' && scene.weather === null);
    expect(landingScene(earth(clear)).caption).toEqual(['local day']);
    const rain = secondWhere((s) => earth(s), (scene) => scene.time === 'twilight' && scene.weather === 'rain' && scene.event === null);
    expect(landingScene(earth(rain)).caption).toEqual(['local twilight', 'rain']);
    const tornado = secondWhere((s) => earth(s), (scene) => scene.event === 'tornado');
    expect(landingScene(earth(tornado)).caption.slice(1)).toEqual(['rain', 'a tornado on the horizon']);
    expect(landingScene(earth(rain, { regionKey: 'coral', route: 'reef' }))).toMatchObject({ caption: ['beneath the shallows'], time: null, weather: null, light: 'day', aurora: false });
    expect(landingScene(earth(rain, { regionKey: 'abyssal', route: 'abyss' })).caption).toEqual(['beneath the surface']);
    const deck = landingScene(earth(rain, { planet: { seed: 135, type: 'gas' }, band: 'cold', regionKey: 'banded', route: 'deck' }));
    expect(deck.caption).toEqual([`local ${timeOfDayAt(worldEnvironment({ seed: 135, type: 'gas' }, 'cold'), rain)}`]);
    expect(deck.weather).toBeNull();
  });

  it('the route of each fixture world is the landing rule\'s', () => {
    expect([landingSceneRoute('terran', 'temperate'), landingSceneRoute('terran', 'opensea'), landingSceneRoute('terran', 'coral'), landingSceneRoute('gas', 'banded')])
      .toEqual(['land', 'island', 'reef', 'deck']);
  });
});

describe('what the card decides', () => {
  it('the settlement is by the Civilization and Tech era rows', () => {
    expect(landingCard([]).era).toBe('none');
    expect(landingCard([['Civilization', 'None detected'], ['Tech era', 'Industrial']]).era).toBe('none');
    expect(landingCard([['Civilization', 'Scattered villages']]).era).toBe('iron');
    expect(landingCard([['Civilization', 'City-states'], ['Tech era', 'Industrial age']]).era).toBe('town');
    expect(landingCard([['Civilization', 'Global'], ['Tech era', 'Modern']]).era).toBe('town');
    expect(landingCard([['Civilization', 'Global'], ['Tech era', 'Spacefaring']]).era).toBe('space');
  });

  it('the river is the Water row\'s, and plant life the Life row\'s', () => {
    expect(landingCard([]).water).toBe('liquid');
    expect(landingCard([['Water', 'Molten; glowing rivers of rock']]).water).toBe('none');
    expect(landingCard([['Water', 'Abundant — frozen, with possible subsurface seas']]).water).toBe('frozen');
    expect(landingCard([['Water', 'Trace vapour']]).water).toBe('none');
    expect(landingCard([['Life', 'Microbial mats']]).vegetation).toBe(false);
    expect(landingCard([['Life', 'No known life']]).vegetation).toBe(false);
    expect(landingCard([['Life', 'Complex biosphere']]).vegetation).toBe(true);
    expect(landingScene(earth(0, { rows: [['Life', 'No known life']] })).request.vegetation).toBe(false);
  });
});

describe('the kits loaded', () => {
  it('a region is shown with its own kit, else with a counted stand-in for its route', () => {
    const kits = readSceneKits([testSceneKitText('land'), testSceneKitText('reef'), 'not a kit']);
    expect(kits.kitFor('temperate', 'land')).toMatchObject({ kit: { biome: 'temperate' }, gap: null });
    expect(kits.kitFor('savanna', 'land')).toMatchObject({ kit: { biome: 'temperate' }, gap: 'kit:savanna' });
    expect(kits.kitFor('kelp', 'reef')).toMatchObject({ kit: { biome: 'coral' }, gap: 'kit:kelp' });
    expect(kits.kitFor('banded', 'deck')).toMatchObject({ kit: { biome: 'temperate' }, gap: 'kit:banded' });
    expect(readSceneKits([]).kitFor('temperate', 'land')).toBeNull();
  });
});

describe('the picture of a scene', () => {
  const kit = parseSceneKit(testSceneKitText('land'));
  const scene = (light: 'day' | 'night', water: 'liquid' | 'frozen' = 'liquid') => composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light, vegetation: true, water });
  const still = { swimmers: [], stood: [], falling: null, seed: 133, ms: 0 } as const;
  const plain = { seed: 133, light: 'night', aurora: false, era: 'none', tint: null } as const;
  const count = (frame: { pixels: Uint16Array }, from: number, to: number): number => frame.pixels.reduce((n, v) => n + (v >= from && v < to ? 1 : 0), 0);

  it('an aurora and a settlement are drawn into the planes, and only when asked', () => {
    const composed = scene('night');
    const kitValues = composed.colours.length;
    const bare = paintScene(sceneLayers(composed, plain), kit, 'night', 'land', still);
    expect(bare.colours.slice(0, kitValues)).toEqual(composed.colours);
    expect(count(bare, kitValues, kitValues + 64)).toBe(0);
    const lit = paintScene(sceneLayers(composed, { ...plain, aurora: true }), kit, 'night', 'land', still);
    expect(count(lit, kitValues, kitValues + 32)).toBeGreaterThan(400);
    expect(count(lit, kitValues + 32, kitValues + 64)).toBe(0);
    const town = paintScene(sceneLayers(composed, { ...plain, era: 'town' }), kit, 'night', 'land', still);
    expect(count(town, kitValues + 32, kitValues + 64)).toBeGreaterThan(60);
    // The settlement stands on the kit's settlement place: its lowest row is the place's.
    const place = composed.slots.settlement[0]!;
    const rows = [...town.pixels].flatMap((v, i) => (v >= kitValues + 32 && v < kitValues + 64 ? [Math.floor(i / town.w)] : []));
    expect(Math.max(...rows)).toBe(place.ground);
  });

  it('a stood picture is drawn in its own colours, its feet on its place, and the kit\'s frame lies over it', () => {
    const composed = scene('day');
    const layers = sceneLayers(composed, { ...plain, light: 'day' });
    const rim = { colour: 0, percent: 0 } as const;
    const picture = { buffer: { w: 3, h: 2, pixels: Uint8Array.from([1, 2, 0, 1, 1, 0]) }, table: [0, 0xff0000, 0x00ff00], rim };
    const frame = paintScene(layers, kit, 'day', 'land', { ...still, stood: [{ picture, x: 100, ground: 40, mirrored: false, kind: 'animal' }] });
    const at = (x: number, y: number): number => frame.colours[frame.pixels[y * frame.w + x]!]!;
    // Its drawn columns are 0 and 1: the middle one, 0, stands on the place's column.
    expect([at(100, 40), at(101, 40), at(100, 39), at(101, 39)]).toEqual([0xff0000, 0xff0000, 0xff0000, 0x00ff00]);
    const turned = paintScene(layers, kit, 'day', 'land', { ...still, stood: [{ picture, x: 100, ground: 40, mirrored: true, kind: 'animal' }] });
    expect(turned.colours[turned.pixels[39 * turned.w + 99]!]).toBe(0x00ff00);
    // The kit's frame lies over a picture stood behind it: a block stood across the frame's edge shows only where the frame is not drawn.
    const edge = layers.frame.findIndex((v, i) => v !== 0 && layers.frame[i - layers.w] === 0 && i > layers.w * 8);
    const [ex, ey] = [edge % layers.w, Math.floor(edge / layers.w)];
    const over = paintScene(layers, kit, 'day', 'land', { ...still, stood: [{ picture: { buffer: { w: 1, h: 8, pixels: new Uint8Array(8).fill(1) }, table: [0, 0xff0000], rim }, x: ex, ground: ey + 3, mirrored: false, kind: 'plant' }] });
    expect(over.pixels[edge]).toBe(layers.frame[edge]);
    expect(over.colours[over.pixels[edge - layers.w]!]).toBe(0xff0000);
  });

  it('a picture is drawn at the point of its setting: the water and the shore under the ground plane, the air over the weather', () => {
    const composed = scene('day');
    const layers = sceneLayers(composed, { ...plain, light: 'day' });
    // The setting of a place is its kind's: a ground or a flora place is the land.
    const kinds = (['flora', 'ground', 'water', 'air'] as const).flatMap((kind) => composed.slots[kind].map((slot) => [`${slot.x},${slot.ground}`, kind === 'flora' || kind === 'ground' ? 'land' : kind] as const));
    expect(kinds.length).toBeGreaterThan(8);
    expect([...layers.settings].sort()).toEqual([...kinds].sort());
    const rim = { colour: 0, percent: 0 } as const;
    const block = (w: number, h: number) => ({ buffer: { w, h, pixels: new Uint8Array(w * h).fill(1) }, table: [0, 0xff00ff], rim });
    const reds = (frame: { pixels: Uint16Array; colours: readonly number[] }): number => frame.pixels.reduce((n, v) => n + (frame.colours[v] === 0xff00ff ? 1 : 0), 0);
    // A pixel the ground plane draws and the frame does not.
    const on = layers.ground.findIndex((v, i) => v !== 0 && layers.frame[i] === 0);
    const [gx, gy] = [on % layers.w, Math.floor(on / layers.w)];
    const one = { picture: block(1, 1), x: gx, ground: gy, mirrored: false, kind: 'animal' } as const;
    const shown = (stood: Parameters<typeof paintScene>[4]['stood'], of = layers) => reds(paintScene(of, kit, 'day', 'land', { ...still, stood }));
    // No place there and no setting said: among the creatures on the ground, over the plane.
    expect(shown([one])).toBe(1);
    expect(shown([{ ...one, setting: 'land' }])).toBe(1);
    // In the water or at the shore, said or by its place: under the ground plane, which hides it.
    expect(shown([{ ...one, setting: 'water' }])).toBe(0);
    expect(shown([{ ...one, setting: 'shore' }])).toBe(0);
    for (const setting of ['water', 'shore'] as const) expect(shown([one], { ...layers, settings: new Map([[`${gx},${gy}`, setting]]) }), setting).toBe(0);
    // What is said wins over the place.
    expect(shown([{ ...one, setting: 'land' }], { ...layers, settings: new Map([[`${gx},${gy}`, 'water']]) })).toBe(1);
    // In the air: over the weather. A block the rain crosses on the ground is whole in the air.
    const air = composed.slots.air[0]!;
    const big = { picture: block(60, 40), x: air.x, ground: air.ground, mirrored: false, kind: 'animal' } as const;
    const rained = (stood: typeof big | (typeof big & { setting: 'land' })): number => reds(paintScene(layers, kit, 'day', 'land', { ...still, stood: [stood], falling: 'rain', ms: 400 }));
    const whole = reds(paintScene(layers, kit, 'day', 'land', { ...still, stood: [big] }));
    expect(whole).toBeGreaterThan(1000);
    expect(rained(big)).toBe(whole);
    expect(rained({ ...big, setting: 'land' })).toBeLessThan(whole);
  });

  it('a stood picture takes the scene\'s light through the one seam: by day its own colours, at night the composer\'s for its kind', () => {
    const table = Array.from({ length: 29 }, (_, v) => (v === 0 ? 0 : 0x406080 + v));
    const picture = { buffer: { w: 1, h: 1, pixels: Uint8Array.from([3]) }, table, rim: { colour: 0, percent: 0 } as const };
    const shownAt = (light: 'day' | 'night', kind: 'animal' | 'plant'): number => {
      const frame = paintScene(sceneLayers(scene(light), { ...plain, light }), kit, light, 'land', { ...still, stood: [{ picture, x: 50, ground: 30, mirrored: false, kind }] });
      return frame.colours[frame.pixels[30 * frame.w + 50]!]!;
    };
    expect(shownAt('day', 'animal')).toBe(table[3]);
    expect(shownAt('night', 'animal')).toBe(litColours(kit, 'night', table, 'animal', 'land')[3]);
    expect(shownAt('night', 'plant')).toBe(litColours(kit, 'night', table, 'plant', 'land')[3]);
    expect(shownAt('night', 'animal')).not.toBe(table[3]);
    expect(stoodColours(null, 'night', 'land', table, 'animal')).toBe(table);
  });

  it('what falls moves with the clock, is the same at the same millisecond, and is nothing under a clear sky', () => {
    const layers = sceneLayers(scene('day'), { ...plain, light: 'day' });
    const fallen = (token: 'rain' | 'snow' | 'haze' | null, ms: number) => paintScene(layers, kit, 'day', 'land', { ...still, falling: token, ms });
    const clear = fallen(null, 0);
    const differing = (a: { pixels: Uint16Array }, b: { pixels: Uint16Array }): number => a.pixels.reduce((n, v, i) => n + (v === b.pixels[i] ? 0 : 1), 0);
    expect(differing(fallen('rain', 500), clear)).toBeGreaterThan(200);
    expect(differing(fallen('snow', 500), clear)).toBeGreaterThan(60);
    expect(fallen('rain', 500).pixels).toEqual(fallen('rain', 500).pixels);
    expect(differing(fallen('rain', 500), fallen('rain', 700))).toBeGreaterThan(100);
    expect(differing(fallen('haze', 500), clear)).toBe(0);
  });

  it('the region\'s tint washes the kit\'s colours and nothing else', () => {
    const composed = scene('night');
    const tinted = sceneLayers(composed, { ...plain, aurora: true, tint: { colour: 0x6f9a52, percent: 8 } });
    const untinted = sceneLayers(composed, { ...plain, aurora: true });
    // 8 parts in 100 of 0x6f9a52 on 0x003296, each channel rounded half up.
    expect(composed.colours[1]).toBe(0x003296);
    expect(tinted.colours[1]).toBe((Math.floor((0x00 * 92 + 0x6f * 8 + 50) / 100) << 16) | (Math.floor((0x32 * 92 + 0x9a * 8 + 50) / 100) << 8) | Math.floor((0x96 * 92 + 0x52 * 8 + 50) / 100));
    expect(tinted.colours.slice(composed.colours.length)).toEqual(untinted.colours.slice(composed.colours.length));
    expect(tinted.colours[0]).toBe(0);
  });
});
