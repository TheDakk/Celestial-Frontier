import { describe, expect, it } from 'vitest';
import { PIXEL_EYE } from '@cf/art-format';
import { composeScene, parseSceneKit, shadowColour, shadowShade, submergedColour, waterSteps } from '@cf/art-scene';
import { testSceneKitText } from '@cf/art-testparts';
import { paintScene, sceneLayers, stoodResident, type Resident, type SceneFrame, type SceneLayers, type Stood } from '../src/scenery';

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

describe('far to near, all together', () => {
  const composed = scene('day');
  const layers = sceneLayers(composed, { ...plain, light: 'day' });
  const GREEN = 0x00ff00;
  /** A whole block of one colour, shown as given in every light and setting (the eye's value). */
  const solid = (w: number, h: number, colour: number) => ({ buffer: { w, h, pixels: new Uint8Array(w * h).fill(PIXEL_EYE) }, table: Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? colour : 0)), rim });
  const [W, H] = [40, 20];
  /** The frame's colour on every pixel both boxes cover and the kit's frame leaves open: `a` stands `dx` columns right of `b` and `dy` rows nearer. */
  const shared = (frame: SceneFrame, at: { x: number; ground: number }, dx: number, dy: number): Set<number> => {
    const seen = new Set<number>();
    const left = (x: number): number => x - ((W - 1) >> 1);
    for (let y = at.ground + dy - H + 1; y <= at.ground; y++) for (let x = left(at.x) + dx; x < left(at.x) + W; x++) if (layers.frame[y * frame.w + x] === 0) seen.add(frame.colours[frame.pixels[y * frame.w + x]!]!);
    return seen;
  };
  const paint = (stood: readonly Stood[], extra: Partial<Parameters<typeof paintScene>[4]> = {}) => paintScene(layers, kit, 'day', 'land', { ...still, stood, ...extra });
  const orders = <T,>(a: T, b: T): T[][] => [[a, b], [b, a]];

  it('a near animal is drawn over a far plant whose box it overlaps, and a near plant over a far animal: whatever order they are given in', () => {
    const place = composed.slots.ground[0]!;
    const far = { x: place.x, ground: place.ground - 6 };
    const near = { x: place.x + 12, ground: place.ground };
    for (const [farKind, nearKind] of [['plant', 'animal'], ['animal', 'plant'], ['animal', 'animal'], ['plant', 'plant']] as const) {
      const a: Stood = { picture: solid(W, H, GREEN), ...far, mirrored: false, kind: farKind };
      const b: Stood = { picture: solid(W, H, PINK), ...near, mirrored: false, kind: nearKind };
      for (const stood of orders(a, b)) {
        const frame = paint(stood);
        // Where both stand, the near one's colour alone; the far one is still seen where the near one is not.
        expect(shared(frame, far, 12, 6), `${farKind} far, ${nearKind} near`).toEqual(new Set([PINK]));
        expect(frame.pixels.some((v) => frame.colours[v] === GREEN)).toBe(true);
      }
    }
  });

  it('on the same row an animal is drawn over a plant, whatever order they are given in; two of a kind keep the order given', () => {
    const place = composed.slots.ground[0]!;
    const plant: Stood = { picture: solid(W, H, GREEN), x: place.x, ground: place.ground, mirrored: false, kind: 'plant' };
    const animal: Stood = { picture: solid(W, H, PINK), x: place.x + 12, ground: place.ground, mirrored: false, kind: 'animal' };
    for (const stood of orders(plant, animal)) expect(shared(paint(stood), place, 12, 0)).toEqual(new Set([PINK]));
    // The other way about in columns: still the animal.
    for (const stood of orders({ ...animal, x: place.x }, { ...plant, x: place.x + 12 })) expect(shared(paint(stood), place, 12, 0)).toEqual(new Set([PINK]));
    const second: Stood = { ...animal, picture: solid(W, H, GREEN), x: place.x };
    expect(shared(paint([second, animal]), place, 12, 0)).toEqual(new Set([PINK]));
    expect(shared(paint([animal, second]), place, 12, 0)).toEqual(new Set([GREEN]));
  });

  it('the order is within a point: what is in the water stays under the ground plane and what is in the air over the weather, among others nearer and farther', () => {
    // A pixel the ground plane draws and the frame does not: a picture in the water there is hidden, however near.
    const on = layers.ground.findIndex((v, i) => v !== 0 && layers.frame[i] === 0);
    const [gx, gy] = [on % layers.w, Math.floor(on / layers.w)];
    const BLUE = 0x0000ff;
    const wet: Stood = { picture: solid(1, 1, BLUE), x: gx, ground: gy, mirrored: false, kind: 'animal', setting: 'water' };
    const place = composed.slots.ground[0]!;
    const plant: Stood = { picture: solid(W, H, GREEN), x: place.x, ground: Math.min(place.ground, gy - 1), mirrored: false, kind: 'plant', setting: 'land' };
    const air = composed.slots.air[0]!;
    const flyer: Stood = { picture: solid(60, 40, PINK), x: air.x, ground: air.ground, mirrored: false, kind: 'animal', setting: 'air' };
    const count = (frame: SceneFrame, colour: number): number => frame.pixels.reduce((n, v) => n + (frame.colours[v] === colour ? 1 : 0), 0);
    const whole = count(paint([flyer]), PINK);
    for (const stood of [[wet, plant, flyer], [flyer, plant, wet], [plant, flyer, wet]]) {
      const frame = paint(stood, { falling: 'rain', ms: 400 });
      expect(count(frame, BLUE)).toBe(0);
      expect(count(frame, PINK)).toBe(whole);
      expect(count(frame, GREEN)).toBeGreaterThan(0);
    }
    // The same picture said to be of the land is seen: the ground plane hid it, not the order.
    expect(count(paint([{ ...wet, setting: 'land' }, plant, flyer]), BLUE)).toBe(1);
    // In the water too the nearer is over the farther: two waders in the band, given either way.
    const band = layers.water!;
    const row = band.first + 30 <= band.last ? band.first + 30 : band.last;
    const pool = composed.slots.water[0]!;
    const [back, front] = [{ x: pool.x, ground: row - 4 }, { x: pool.x + 12, ground: row }];
    for (const stood of orders<Stood>({ picture: solid(W, H, GREEN), ...back, mirrored: false, kind: 'animal', setting: 'shore' }, { picture: solid(W, H, PINK), ...front, mirrored: false, kind: 'animal', setting: 'shore' })) {
      const frame = paintScene({ ...layers, ground: new Uint16Array(layers.ground.length), frame: new Uint16Array(layers.frame.length) }, kit, 'day', 'land', { ...still, stood });
      // Above the far one's surface row both are drawn whole: where they overlap there, the near one.
      const seen = new Set<number>();
      for (let y = front.ground - H + 9; y <= back.ground; y++) for (let x = front.x - ((W - 1) >> 1); x < back.x - ((W - 1) >> 1) + W; x++) seen.add(frame.colours[frame.pixels[y * frame.w + x]!]!);
      expect(seen).toEqual(new Set([PINK]));
    }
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

  it('at the shore a picture stands six sixteenths below the surface, with a wake and a waterline, all in the band\'s own tones', () => {
    const band = layers.water!;
    const steps = waterSteps(band.base, band.mixes);
    const [tall, under] = [32, 12];
    for (const place of composed.slots.water) {
      const stood: Stood = { ...stoodOn(place, block(30, tall)), setting: 'shore' };
      const frame = paint([stood]);
      const rows = [...frame.pixels].flatMap((v, i) => (frame.colours[v] === PINK ? [Math.floor(i / frame.w)] : []));
      // Its top is the drawn height less the rows under water above the surface, and nothing of it is drawn below the surface.
      expect(Math.max(...rows), place.name).toBe(place.ground);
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
      expect(deep.length, `${place.name} wake`).toBeGreaterThan(4);
      expect(deep.length).toBeLessThan(2 * 27);
      for (const [, , now, was] of deep) expect(lightness(now)).toBeLessThan(lightness(was));
    }
  });

  it('a swimmer is in the water, not on it: its back alone above the surface, the waterline across it, and the rest under water in the water\'s own colour', () => {
    const band = layers.water!;
    const steps = waterSteps(band.base, band.mixes);
    const GOLD = 0xffd020;
    const gold = { buffer: { w: 30, h: 0, pixels: new Uint8Array(0) }, table: Array.from({ length: PIXEL_EYE + 1 }, (_, v) => (v === PIXEL_EYE ? GOLD : 0)), rim };
    const body = (tall: number) => ({ ...gold, buffer: { w: 30, h: tall, pixels: new Uint8Array(30 * tall).fill(PIXEL_EYE) } });
    // A body 9 rows tall shows the 2 rows of back every swimmer shows. A taller one sits as deep as the water under
    // its place allows and no deeper: what does not fit below shows above the surface, in its own colours.
    const sat = new Map<number, number[]>();
    for (const [tall, back] of [[32, 4], [9, 2], [16, 2]] as const) {
      for (const place of composed.slots.water) {
        const frame = paint([{ picture: body(tall), x: place.x, ground: place.ground, mirrored: false, kind: 'animal', setting: 'water' }]);
        const label = `${tall} tall on ${place.name}`;
        const colourAt = (x: number, y: number): number => frame.colours[frame.pixels[y * frame.w + x]!]!;
        // The rows of water under the place at the body's columns: to the band's last row or the ground plane, whichever is first.
        let under = 0;
        while (place.ground + under + 1 <= band.last && Array.from({ length: 30 }, (_, k) => layers.ground[(place.ground + under + 1) * frame.w + place.x - 14 + k]).every((v) => v === 0)) under += 1;
        const sunk = Math.min(tall - back, under);
        const above = tall - sunk;
        sat.set(tall, [...(sat.get(tall) ?? []), above]);
        const own = [...frame.pixels].flatMap((v, i) => (frame.colours[v] === GOLD ? [Math.floor(i / frame.w)] : []));
        // In its own colour: what is above the surface alone, its last row on the place's row.
        expect([Math.min(...own), Math.max(...own)], label).toEqual([place.ground - above + 1, place.ground]);
        expect(own).toHaveLength(30 * above);
        const [left, right] = [place.x - 14, place.x + 15];
        // The waterline: the row under the surface is water across the whole body, a step darker but for one column in eight.
        let [darker, kept] = [0, 0];
        for (let x = left; x <= right; x++) {
          const [now, was] = [frame.pixels[(place.ground + 1) * frame.w + x]!, bare.pixels[(place.ground + 1) * frame.w + x]!];
          expect(steps.isWater(now), `${label} line at ${x}`).toBe(true);
          if (now === was) kept += 1; else { expect(now).toBe(steps.darker.get(was) ?? was); darker += 1; }
        }
        expect(darker).toBeGreaterThan(15);
        expect(kept).toBeGreaterThan(0);
        // Under it, every pixel of the body down to its foot or the band's last row: where the scene shows the water
        // there, the body's colour half and half with the water's own a step darker (the wake's tone); never lighter
        // than the lighter of the two, and never the body's own colour.
        let [tinted, tones] = [0, new Set<number>()];
        const foot = place.ground + sunk;
        expect(foot).toBeLessThanOrEqual(band.last);
        for (let y = place.ground + 2; y <= foot + 4 && y < frame.h; y++) {
          for (let x = left; x <= right; x++) {
            const i = y * frame.w + x;
            const open = layers.ground[i] === 0 && layers.frame[i] === 0 && steps.isWater(bare.pixels[i]!);
            // Past its foot, past the band, or where the scene does not show the water: nothing of it.
            if (y > foot || y > band.last || !open) { expect(colourAt(x, y), `${label} ${x},${y}`).toBe(bare.colours[bare.pixels[i]!]); continue; }
            const water = bare.colours[steps.darker.get(bare.pixels[i]!) ?? bare.pixels[i]!]!;
            expect(colourAt(x, y), `${label} ${x},${y}`).toBe(submergedColour(GOLD, water));
            expect(lightness(colourAt(x, y))).toBeLessThanOrEqual(Math.max(lightness(GOLD), lightness(water)));
            expect(lightness(colourAt(x, y))).toBeLessThan(lightness(GOLD));
            tinted += 1;
            tones.add(colourAt(x, y));
          }
        }
        expect(sunk).toBeGreaterThan(4);
        expect(tinted, label).toBeGreaterThan(30 * 3);
        // The water's own tones show through: more than one where the band has ripples under it (a tall body crosses some).
        if (tall === 32) expect(tones.size).toBeGreaterThan(1);
        // Beside it on the surface row, the ripples: lighter water, as at the shore.
        const beside = changed(frame).filter(([x, y]) => y === place.ground && (x < left || x > right));
        expect(beside.length).toBeGreaterThan(0);
        for (const [, , now, was] of beside) expect(lightness(now)).toBeGreaterThan(lightness(was));
      }
    }
    // The short body is in to its back on both places; the tall one shows more than its back, for want of depth.
    expect(sat.get(9)).toEqual([2, 2]);
    for (const above of sat.get(32)!) expect(above).toBeGreaterThan(4);
    // By its place alone, with no setting said, a picture on a water place is in the water.
    expect(changed(paint([stoodOn(on('water'), block(30, 32))]))).toEqual(changed(paint([{ ...stoodOn(on('water'), block(30, 32)), setting: 'water' }])));
    // Where the water is ice there is no surface: the swimmer is whole on its place in its own colour.
    const iced = sceneLayers(scene('day', 'frozen'), { ...plain, light: 'day' });
    expect(iced.water).toBeNull();
    const frozen = paintScene(iced, kit, 'day', 'land', { ...still, stood: [{ picture: body(32), x: on('water').x, ground: on('water').ground, mirrored: false, kind: 'animal', setting: 'water' }] });
    expect(frozen.pixels.reduce((n, v) => n + (frozen.colours[v] === GOLD ? 1 : 0), 0)).toBeGreaterThan(30 * 20);
  });

  it('the waterline is at the sides of the body as it is drawn: a lopsided picture, facing either way', () => {
    const place = on('water');
    // A block above the surface with one leg down its left side: on the surface row only the leg is drawn (columns 0 to 9 of 30).
    const pixels = Uint8Array.from({ length: 30 * 32 }, (_, i) => (i < 30 * 16 || i % 30 < 10 ? PIXEL_EYE : 0));
    const lopsided = { buffer: { w: 30, h: 32, pixels }, table: PINK_TABLE, rim };
    for (const mirrored of [false, true]) {
      const frame = paint([{ picture: lopsided, x: place.x, ground: place.ground, mirrored, kind: 'animal', setting: 'shore' }]);
      const row = (y: number): number[] => Array.from({ length: frame.w }, (_, x) => x).filter((x) => frame.colours[frame.pixels[y * frame.w + x]!] === PINK);
      // The leg on the surface row: left of the middle as drawn, right of it mirrored.
      const leg = row(place.ground);
      expect([leg[0], leg.at(-1)], `mirrored ${mirrored}`).toEqual(mirrored ? [place.x + 5, place.x + 14] : [place.x - 14, place.x - 5]);
      const ripples = changed(frame).filter(([, y]) => y === place.ground).map(([x]) => x);
      expect(ripples.length).toBeGreaterThan(0);
      // Every ripple on the surface is within eight columns of the leg's own sides, and none is under the block's far half.
      for (const x of ripples) expect(x >= leg[0]! - 8 && x <= leg.at(-1)! + 9 && (x < leg[0]! || x > leg.at(-1)!), `mirrored ${mirrored} ripple at ${x}, leg ${leg[0]} to ${leg.at(-1)}`).toBe(true);
      // The darker row under the body is under the leg, not under where the leg would be facing the other way.
      for (const [x] of changed(frame).filter(([, y]) => y === place.ground + 1)) expect(x >= leg[0]! && x <= leg.at(-1)!).toBe(true);
    }
  });

  it('a surface is of the band and of a bank: off the band, on the deep, the reef and a deck nothing wades, and the wake never leaves the band', () => {
    // A picture of water everywhere, in the band's own tone, with the band on rows 10 to 20.
    const [w, h] = [60, 40];
    const tone = layers.water!.base + 1;
    const sea: SceneLayers = { ...layers, w, h, behind: new Uint16Array(w * h).fill(tone), ground: new Uint16Array(w * h), frame: new Uint16Array(w * h), settings: new Map(), water: { ...layers.water!, first: 10, last: 20 } };
    const swimmer = (ground: number): Stood => ({ picture: block(20, 16), x: 30, ground, mirrored: false, kind: 'animal', setting: 'water' });
    const look = (frame: ReturnType<typeof paint>) => {
      const pink = [...frame.pixels].flatMap((v, i) => (frame.colours[v] === PINK ? [Math.floor(i / w)] : []));
      const marks = [...frame.pixels].flatMap((v, i) => (v !== tone && frame.colours[v] !== PINK ? [Math.floor(i / w)] : []));
      return { top: Math.min(...pink), foot: Math.max(...pink), marks };
    };
    // In the band, with 5 rows of water under its place: 5 of its 16 rows are under, the other 11 above the surface; marks from the surface row down to the band's last, where the body shows under water.
    const inBand = look(paint([swimmer(15)], sea));
    expect([inBand.top, inBand.foot]).toEqual([5, 15]);
    expect([Math.min(...inBand.marks), Math.max(...inBand.marks)]).toEqual([15, 20]);
    // On the band's last row but one: the wake's rows past the band are not drawn, though the water there is the same tone.
    const atFoot = look(paint([swimmer(19)], sea));
    expect(atFoot.foot).toBe(19);
    expect(atFoot.marks.length).toBeGreaterThan(0);
    expect(Math.max(...atFoot.marks)).toBe(20);
    // Off the band, above it and below: the picture is whole on its place and no water changes.
    for (const ground of [9, 21, 30]) {
      const off = look(paint([swimmer(ground)], sea));
      expect([off.top, off.foot, off.marks], `row ${ground}`).toEqual([Math.max(0, ground - 15), ground, []]);
    }
    // Under the sea and on a deck, whatever kit stands in: the same swimmer in the same band is whole, given either way.
    for (const route of ['reef', 'abyss', 'deck'] as const) {
      for (const input of [{ swimmers: [swimmer(15)], stood: [] }, { swimmers: [], stood: [swimmer(15)] }]) {
        const under = look(paintScene(sea, kit, 'day', route, { ...still, ...input }));
        expect([under.top, under.foot, under.marks], route).toEqual([0, 15, []]);
      }
    }
    expect(look(paintScene(sea, kit, 'day', 'island', { ...still, stood: [swimmer(15)] }))).toEqual(inBand);
  });

  it('on the deep, the reef and a deck the pictures keep the legacy order: under the weather, and over the ground plane unless given as swimmers', () => {
    const pinks = (frame: ReturnType<typeof paint>): number => frame.pixels.reduce((n, v) => n + (frame.colours[v] === PINK ? 1 : 0), 0);
    const air = on('air');
    const flyer: Stood = { picture: block(60, 40), x: air.x, ground: air.ground, mirrored: false, kind: 'animal' };
    const whole = pinks(paint([flyer]));
    const rained = (route: 'land' | 'deck' | 'reef'): number => pinks(paintScene(layers, kit, 'day', route, { ...still, stood: [flyer], falling: 'rain', ms: 400 }));
    // On a bank the air is over the weather; on a deck the rain crosses the flyer, as the legacy game draws it.
    expect(rained('land')).toBe(whole);
    expect(rained('deck')).toBeLessThan(whole);
    expect(rained('reef')).toBeLessThan(whole);
    // A picture on a water place the ground plane covers: hidden on a bank, drawn over the plane on the reef unless it is given as a swimmer.
    const covered = layers.ground.findIndex((v, i) => v !== 0 && layers.frame[i] === 0);
    const one: Stood = { picture: block(1, 1), x: covered % layers.w, ground: Math.floor(covered / layers.w), mirrored: false, kind: 'animal', setting: 'water' };
    const shown = (route: 'land' | 'reef' | 'abyss', input: { swimmers: Stood[]; stood: Stood[] }): number => pinks(paintScene(layers, kit, 'day', route, { ...still, ...input }));
    expect(shown('land', { swimmers: [], stood: [one] })).toBe(0);
    for (const route of ['reef', 'abyss'] as const) {
      expect(shown(route, { swimmers: [], stood: [one] }), route).toBe(1);
      expect(shown(route, { swimmers: [one], stood: [] }), route).toBe(0);
    }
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
