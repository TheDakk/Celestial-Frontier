import { describe, expect, it } from 'vitest';
import { PIXEL_EYE } from '@cf/art-format';
import { composeScene, parseSceneKit, shadowColour, shadowShade, waterSteps } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import { paintScene, sceneLayers, stoodResident, type Resident, type SceneLayers, type Stood } from '../src/scenery';

// How a picture stood in a landing's scene is joined to it: the point it is drawn at, and its contact with its place.
const kit = parseSceneKit(testSceneKitText('land'));
const scene = (light: 'day' | 'night', water: 'liquid' | 'frozen' = 'liquid') => composeScene(kit, { worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light, vegetation: true, water });
const still = { swimmers: [], stood: [], falling: null, seed: 133, ms: 0 } as const;
const plain = { seed: 133, light: 'night', aurora: false, era: 'none', tint: null } as const;
const rim = { colour: 0, percent: 0 } as const;
const PINK = 0xff00ff;
/** A picture's colours with one entry pink: the eye, which is shown as given in every light and setting, so the picture's own pixels can be told from the scene's. */
const PINK_TABLE = Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? PINK : 0));
/** A whole block of that pink. */
const block = (w: number, h: number) => ({ buffer: { w, h, pixels: new Uint8Array(w * h).fill(PIXEL_EYE) }, table: PINK_TABLE, rim });

describe('where a stood picture is drawn', () => {
  it('a picture is drawn at the point of its setting: the water and the shore under the ground plane, the air over the weather', () => {
    const composed = scene('day');
    const layers = sceneLayers(composed, { ...plain, light: 'day' });
    // The setting of a place is its kind's: a ground or a flora place is the land.
    const kinds = (['flora', 'ground', 'water', 'air'] as const).flatMap((kind) => composed.slots[kind].map((slot) => [`${slot.x},${slot.ground}`, kind === 'flora' || kind === 'ground' ? 'land' : kind] as const));
    expect(kinds.length).toBeGreaterThan(8);
    expect([...layers.settings].sort()).toEqual([...kinds].sort());
    const reds = (frame: { pixels: Uint16Array; colours: readonly number[] }): number => frame.pixels.reduce((n, v) => n + (frame.colours[v] === PINK ? 1 : 0), 0);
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
});

describe('contact (the named improvement)', () => {
  const composed = scene('day');
  const layers = sceneLayers(composed, { ...plain, light: 'day' });
  const paint = (stood: readonly Stood[], of: SceneLayers = layers, seed = 133) => paintScene(of, kit, 'day', 'land', { ...still, stood, seed });
  const bare = paint([]);
  const lightness = (c: number): number => (77 * ((c >>> 16) & 255) + 150 * ((c >>> 8) & 255) + 29 * (c & 255)) >> 8;
  /** Every pixel the frame shows otherwise than the bare scene, the picture's own apart: [x, y, colour now, colour bare]. */
  const changed = (frame: ReturnType<typeof paint>): (readonly [number, number, number, number])[] => [...frame.pixels].flatMap((v, i) => {
    const [now, was] = [frame.colours[v]!, bare.colours[bare.pixels[i]!]!];
    return now === was || now === PINK ? [] : [[i % frame.w, Math.floor(i / frame.w), now, was] as const];
  });
  const on = (kind: 'ground' | 'flora' | 'water' | 'air', n = 0) => composed.slots[kind][n]!;
  const stoodOn = (place: { x: number; ground: number }, picture = block(40, 20), kind: 'animal' | 'plant' = 'animal'): Stood => ({ picture, x: place.x, ground: place.ground, mirrored: false, kind });
  const shade = shadowShade(kit, 'land', layers.colours)!;

  it('what stands on the ground always has a shadow under it: on every ground and flora place, darker kit pixels on the five rows round its feet', () => {
    expect(composed.slots.ground.length + composed.slots.flora.length).toBeGreaterThan(4);
    for (const kind of ['ground', 'flora'] as const) {
      for (const place of composed.slots[kind]) {
        const marks = changed(paint([stoodOn(place, block(40, 20), kind === 'flora' ? 'plant' : 'animal')]));
        expect(marks.length, `${kind} ${place.name}`).toBeGreaterThan(20);
        for (const [x, y, now, was] of marks) {
          expect(y).toBeGreaterThanOrEqual(place.ground - 1);
          expect(y).toBeLessThanOrEqual(place.ground + 3);
          expect(lightness(now), `${x},${y}`).toBeLessThanOrEqual(lightness(was));
          // Its colour is the kit's own there, mixed toward the scene's shade: half or whole.
          expect([shadowColour(was, shade, true), shadowColour(was, shade, false)]).toContain(now);
        }
        // The rows under the foot row are in whole shadow, the outer ones in half.
        expect(marks.filter(([, y]) => y === place.ground + 1).every(([, , now, was]) => now === shadowColour(was, shade, true))).toBe(true);
        expect(marks.filter(([, y]) => y === place.ground + 3).every(([, , now, was]) => now === shadowColour(was, shade, false))).toBe(true);
        expect(marks.some(([, y]) => y === place.ground + 1)).toBe(true);
      }
    }
    // The shade is the darkest colour of the ground's ramps, each channel halved.
    const soil = kit.routes[0]!.layers.find((l) => l.name === 'ground')!.ramps.filter((name) => name !== kit.routes[0]!.water!.ramp)
      .flatMap((name) => { const at = kit.ramps.findIndex((r) => r.name === name); return composed.colours.slice(1 + 4 * at, 5 + 4 * at); });
    const darkest = soil.reduce((a, c) => (lightness(c) < lightness(a) ? c : a));
    expect(shade).toBe(((darkest >>> 17) & 127) << 16 | ((darkest >>> 9) & 127) << 8 | ((darkest >>> 1) & 127));
  });

  it('a flyer never has a shadow, nor a waterline: nothing of the scene round it changes, on any air place or with the setting said', () => {
    expect(composed.slots.air.length).toBeGreaterThan(1);
    for (const place of composed.slots.air) expect(changed(paint([stoodOn(place)])), place.name).toEqual([]);
    // Said to be in the air while standing on a ground place, or over the water: still nothing.
    for (const place of [on('ground'), on('water')]) expect(changed(paint([{ ...stoodOn(place), setting: 'air' }]))).toEqual([]);
    // And the same picture on the same ground place with no setting said has one: the check sees a shadow when there is one.
    expect(changed(paint([stoodOn(on('ground'))])).length).toBeGreaterThan(20);
    // A picture stood where the scene marks no place has no contact.
    expect(changed(paint([{ ...stoodOn(on('ground')), x: on('ground').x + 1 }]))).toEqual([]);
  });

  it('a shadow is three quarters of an animal\'s drawn width and five eighths of a plant\'s, and is measured from the rest pose', () => {
    const place = on('ground');
    const widest = (stood: Stood): number => {
      const xs = changed(paint([stood])).filter(([, y]) => y === place.ground + 1).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs) + 1;
    };
    // The row under the feet is whole but for a column at each end and a seeded 0 to 2 more: a tall thin picture hides none of it.
    const thin = (w: number) => ({ buffer: { w, h: 2, pixels: Uint8Array.from({ length: w * 2 }, (_, i) => (i < w ? PIXEL_EYE : 0)) }, table: PINK_TABLE, rim });
    const animal = widest(stoodOn(place, thin(64)));
    const plant = widest(stoodOn(place, thin(64), 'plant'));
    expect(animal).toBeLessThanOrEqual(48 - 2);
    expect(animal).toBeGreaterThanOrEqual(48 - 6);
    expect(plant).toBeLessThanOrEqual(40 - 2);
    expect(plant).toBeGreaterThanOrEqual(40 - 6);
    // A pose wider than the rest: with the rest given the shadow is the rest's, the same pixels as at rest.
    const shadowOf = (stood: Stood): string => JSON.stringify(changed(paint([stood])).filter(([, y]) => y >= place.ground + 1));
    const [rest, lunge] = [thin(40), thin(64)];
    expect(shadowOf({ ...stoodOn(place, lunge), rest })).toBe(shadowOf(stoodOn(place, rest)));
    expect(shadowOf(stoodOn(place, lunge))).not.toBe(shadowOf(stoodOn(place, rest)));
  });

  it('a resident\'s shadow does not shift during its alert pose: the screen stands it with its rest picture, and its setting', () => {
    const place = on('ground');
    const thin = (w: number) => ({ buffer: { w, h: 2, pixels: Uint8Array.from({ length: w * 2 }, (_, i) => (i < w ? PIXEL_EYE : 0)) }, table: PINK_TABLE, rim });
    // A species whose alert pose is half again as wide as its rest.
    const asked: string[] = [];
    const picture = (_genome: unknown, pose: string) => { asked.push(pose); return pose === 'rest' ? thin(40) : thin(64); };
    const resident: Resident = { genome: { seed: 1 }, kind: 'animal', setting: 'land', place: { x: place.x, ground: place.ground }, mirrored: false, alertEveryMs: 7000 };
    const shadowOf = (stood: Stood): string => JSON.stringify(changed(paint([stood])).filter(([, y]) => y !== place.ground));
    const [resting, alert] = [stoodResident(resident, { pose: 'rest', mirrored: false, gaps: [] }, picture), stoodResident(resident, { pose: 'alert', mirrored: true, gaps: [] }, picture)];
    expect(asked).toEqual(['rest', 'rest', 'alert', 'rest']);
    expect([alert.picture.buffer.w, alert.rest.buffer.w, alert.mirrored, alert.x, alert.ground, alert.kind, alert.setting]).toEqual([64, 40, true, place.x, place.ground, 'animal', 'land']);
    expect(shadowOf(resting).length).toBeGreaterThan(200);
    expect(shadowOf(alert)).toBe(shadowOf(resting));
    // Stood without its rest picture, the same alert pose moves the shadow: the check sees a shift when there is one.
    const { rest: _rest, ...bare } = alert;
    expect(shadowOf(bare)).not.toBe(shadowOf(resting));
    // Its setting is the resident's own, said to the painter: a flyer over a ground place has no shadow.
    expect(changed(paint([stoodResident({ ...resident, setting: 'air' }, { pose: 'rest', mirrored: false, gaps: [] }, picture)]))).toEqual([]);
  });

  it('a shadow lies on the kit\'s own pixels only: never on water, never on another stood picture; a whole shadow over a half one is whole', () => {
    // A scene of one soil colour with a pool in the water ramp's values across its right half, and a place in the middle.
    const [w, h] = [80, 40];
    const waterAt = kit.ramps.findIndex((r) => r.name === kit.routes[0]!.water!.ramp);
    const soilAt = kit.ramps.findIndex((r) => r.name === kit.routes[0]!.layers.find((l) => l.name === 'ground')!.ramps.find((name) => name !== kit.routes[0]!.water!.ramp));
    const [soil, pool] = [1 + 4 * soilAt + 2, 1 + 4 * waterAt + 1];
    const ground = Uint16Array.from({ length: w * h }, (_, i) => (i % w < 40 ? soil : pool));
    const flat: SceneLayers = { ...layers, w, h, behind: new Uint16Array(w * h), ground, frame: new Uint16Array(w * h), settings: new Map([['40,20', 'land'], ['40,21', 'land']]), water: null };
    const one = { picture: block(60, 4), x: 40, ground: 20, mirrored: false, kind: 'animal' } as const;
    const frame = paint([one], flat);
    const shadowsAt = (of: ReturnType<typeof paint>): number[] => [...of.pixels].flatMap((v, i) => (v !== ground[i] && of.colours[v] !== PINK ? [i] : []));
    const marks = shadowsAt(frame);
    expect(marks.length).toBeGreaterThan(40);
    // Every one is on the soil, none on the pool, though the shadow reaches across it.
    expect(marks.every((i) => i % w < 40)).toBe(true);
    expect(marks.some((i) => i % w >= 30)).toBe(true);
    // A second thing, a row nearer, two pixels wide with a shadow as wide as the first's: its shadow's upper row
    // crosses the first picture's foot row and does not darken it.
    const two = paint([one, { picture: block(2, 1), rest: block(60, 4), x: 40, ground: 21, mirrored: false, kind: 'animal' }], flat);
    const pink = (of: ReturnType<typeof paint>): number => of.pixels.reduce((n, v) => n + (of.colours[v] === PINK ? 1 : 0), 0);
    expect(pink(two)).toBe(pink(frame) + 2);
    for (let x = 11; x <= 70; x++) expect(two.colours[two.pixels[20 * w + x]!], String(x)).toBe(PINK);
    // Where two shadows cross, a whole one wins and nothing is shaded twice: two tones only.
    const [whole, half] = [shadowColour(layers.colours[soil]!, shade, true), shadowColour(layers.colours[soil]!, shade, false)];
    expect(whole).not.toBe(half);
    expect([...new Set(shadowsAt(two).map((i) => two.colours[two.pixels[i]!]!))].sort()).toEqual([whole, half].sort());
    const at = (of: ReturnType<typeof paint>, x: number, y: number): number => of.colours[of.pixels[y * w + x]!]!;
    // Row 22: half under the first alone, whole once the second's whole row lies over it. Row 23: half and half is half.
    expect([at(frame, 30, 22), at(two, 30, 22)]).toEqual([half, whole]);
    expect([at(frame, 34, 23), at(two, 34, 23)]).toEqual([half, half]);
    // With no kit there is no shade to give: the picture is stood and nothing else changes.
    const kitless = paintScene(flat, null, 'day', 'land', { ...still, stood: [one] });
    expect(shadowsAt(kitless)).toEqual([]);
  });

  it('what is in the water stands part below the surface: seven sixteenths of a swimmer, six of one at the shore, with a wake and a waterline, all in the band\'s own tones', () => {
    const band = layers.water!;
    const steps = waterSteps(band.base, band.mixes);
    const tall = 32;
    for (const [setting, under] of [['water', 14], ['shore', 12]] as const) {
      for (const place of composed.slots.water) {
        const stood: Stood = { ...stoodOn(place, block(30, tall)), setting };
        const frame = paint([stood]);
        const rows = [...frame.pixels].flatMap((v, i) => (frame.colours[v] === PINK ? [Math.floor(i / frame.w)] : []));
        // Its top is the drawn height less the rows under water above the surface, and nothing of it is drawn below the surface.
        expect(Math.max(...rows), `${setting} ${place.name}`).toBe(place.ground);
        expect(Math.min(...rows)).toBe(place.ground - (tall - under) + 1);
        const marks = changed(frame);
        expect(marks.length).toBeGreaterThan(10);
        for (const [x, y] of marks) {
          // Only water is changed, to a tone of the band; on the surface row and the three under it.
          const [now, was] = [frame.pixels[y * frame.w + x]!, bare.pixels[y * frame.w + x]!];
          expect(steps.isWater(was) && steps.isWater(now), `${x},${y}`).toBe(true);
          expect(y).toBeGreaterThanOrEqual(place.ground);
          expect(y).toBeLessThanOrEqual(place.ground + 3);
          expect(y).toBeLessThanOrEqual(band.last);
        }
        // On the surface row the ripples are beside the body and lighter; under the body the wake is darker.
        const beside = marks.filter(([, y]) => y === place.ground);
        expect(beside.length).toBeGreaterThan(0);
        for (const [x, , now, was] of beside) {
          expect(x < place.x - 14 || x > place.x + 14).toBe(true);
          expect(lightness(now)).toBeGreaterThan(lightness(was));
        }
        const wake = marks.filter(([x, y]) => y === place.ground + 1 && x > place.x - 14 && x < place.x + 14);
        expect(wake.length).toBeGreaterThan(8);
        for (const [, , now, was] of wake) expect(lightness(now)).toBeLessThan(lightness(was));
        // Two and three rows under, beneath the body, there is nothing but the wake: broken, and thinner than the body.
        const deep = marks.filter(([x, y]) => y >= place.ground + 2 && x > place.x - 14 && x < place.x + 14);
        expect(deep.length, `${setting} ${place.name} wake`).toBeGreaterThan(4);
        expect(deep.length).toBeLessThan(2 * 27);
        for (const [, , now, was] of deep) expect(lightness(now)).toBeLessThan(lightness(was));
      }
    }
    // By its place alone, with no setting said, a picture on a water place is in the water.
    expect(changed(paint([stoodOn(on('water'), block(30, tall))]))).toEqual(changed(paint([{ ...stoodOn(on('water'), block(30, tall)), setting: 'water' }])));
  });

  it('where the water is ice there is no surface to stand in: the picture is whole and nothing round it changes', () => {
    const frozen = sceneLayers(scene('day', 'frozen'), { ...plain, light: 'day' });
    expect(frozen.water).toBeNull();
    const place = on('water');
    const icy = paintScene(frozen, kit, 'day', 'land', { ...still, stood: [{ ...stoodOn(place, block(30, 32)), setting: 'water' }] });
    const none = paintScene(frozen, kit, 'day', 'land', still);
    const rows = [...icy.pixels].flatMap((v, i) => (icy.colours[v] === PINK ? [Math.floor(i / icy.w)] : []));
    expect([Math.min(...rows), Math.max(...rows)]).toEqual([place.ground - 31, place.ground]);
    expect([...icy.pixels].filter((v, i) => icy.colours[v] !== PINK && icy.colours[v] !== none.colours[none.pixels[i]!]).length).toBe(0);
  });

  it('contact is the same bytes on every painting, and its seeded marks are the world\'s own', () => {
    const stood = [stoodOn(on('ground')), stoodOn(on('flora'), block(30, 30), 'plant'), stoodOn(on('water'), block(30, 32)), stoodOn(on('air'))];
    const [a, b] = [paint(stood), paint(stood)];
    expect(a.pixels).toEqual(b.pixels);
    expect(a.colours).toEqual(b.colours);
    const worlds = new Set([133, 134, 135, 136, 137, 138].map((seed) => JSON.stringify(changed(paint(stood, layers, seed)))));
    expect(worlds.size).toBeGreaterThan(3);
  });
});
