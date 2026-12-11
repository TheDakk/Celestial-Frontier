import { describe, expect, it } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import {
  SHADOW_ROWS, WADE_SIXTEENTHS, WAKE_ROWS, backRows, composeScene, inTheWater, layShadow, layWaterline, parseSceneKit, sceneColours, shadowColour, shadowShade, shadowWidth, submergedColour, swimRows, wadeRows, wakeCells, waterSteps,
} from '../src/index';

const KIT = parseSceneKit(testSceneKitText('land'));
const PLACE = { x: 60, ground: 20 };
const [W, H] = [120, 40];
/** A shadow laid on a field of one value: the columns marked on each row, and whether each row is whole. */
function shadow(place = PLACE, across = 48, seed = 7): Map<number, { xs: number[]; whole: boolean[] }> {
  const pixels = new Uint16Array(W * H).fill(1);
  const rows = new Map<number, { xs: number[]; whole: boolean[] }>();
  layShadow(pixels, W, H, place, across, seed, (value, whole) => (whole ? 3 : 2) + (value === 1 ? 0 : 100));
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === 1) continue;
    const row = rows.get(Math.floor(i / W)) ?? { xs: [], whole: [] };
    row.xs.push(i % W);
    row.whole.push(pixels[i] === 3);
    rows.set(Math.floor(i / W), row);
  }
  return rows;
}

describe('the measures of contact', () => {
  it('a shadow is three quarters of an animal\'s drawn width and five eighths of a plant\'s, in whole columns', () => {
    expect([shadowWidth(64, 'animal'), shadowWidth(64, 'plant')]).toEqual([48, 40]);
    expect([shadowWidth(37, 'animal'), shadowWidth(37, 'plant')]).toEqual([27, 23]);
    expect([shadowWidth(0, 'animal'), shadowWidth(1, 'plant')]).toEqual([0, 0]);
  });

  it('a swimmer stands below the surface but for its back, six sixteenths of one at the shore; what is under water takes half the water\'s colour', () => {
    // At the shore six sixteenths stand below the surface. A swimmer is in the water: all of it but its back, the
    // top eighth of its drawn height and 2 rows at least (the whole of a picture shorter than that).
    expect(WADE_SIXTEENTHS).toEqual({ shore: 6 });
    expect([backRows(160), backRows(32), backRows(21), backRows(16), backRows(8), backRows(2), backRows(1), backRows(0)]).toEqual([20, 4, 2, 2, 2, 2, 1, 0]);
    expect([wadeRows(32, 'water'), wadeRows(32, 'shore')]).toEqual([28, 12]);
    expect([wadeRows(21, 'water'), wadeRows(21, 'shore')]).toEqual([19, 7]);
    expect([wadeRows(160, 'water'), wadeRows(2, 'water'), wadeRows(1, 'water')]).toEqual([140, 0, 0]);
    expect(wadeRows(0, 'water')).toBe(0);
    // A swimmer sits as deep as the water under it allows, and no deeper; it is in the water while a third of it is under.
    expect([swimRows(32, 100), swimRows(32, 28), swimRows(32, 27), swimRows(32, 9), swimRows(32, 0), swimRows(32, -3)]).toEqual([28, 28, 27, 9, 0, 0]);
    expect([inTheWater(30, 10), inTheWater(30, 9), inTheWater(31, 10), inTheWater(18, 9), inTheWater(0, 0)]).toEqual([true, false, false, true, true]);
    // Under the surface a colour is half its own and half the water's there, each channel rounded half up.
    expect(submergedColour(0xff0000, 0x000080).toString(16)).toBe('800040');
    expect(submergedColour(0x102030, 0x102030)).toBe(0x102030);
    expect(submergedColour(0x010101, 0x000000)).toBe(0x010101);
    expect(submergedColour(0xffffff, 0x000000)).toBe(0x808080);
  });

  it('a colour in shadow is three parts in four of the shade when whole and two when half, each channel rounded half up', () => {
    expect(shadowColour(0x645040, 0x181318, true)).toBe(0x2b2222);
    expect(shadowColour(0x645040, 0x181318, false)).toBe(0x3e322c);
    expect(shadowColour(0xffffff, 0x000000, true)).toBe(0x404040);
    expect(shadowColour(0xffffff, 0x000000, false)).toBe(0x808080);
    expect(shadowColour(0x010203, 0x010203, true)).toBe(0x010203);
  });

  it('the shade is the darkest colour the route\'s ground is drawn in, its water apart, each channel halved', () => {
    const route = KIT.routes[0]!;
    const colours = sceneColours(KIT, 'day');
    const ground = route.layers.find((l) => l.name === 'ground')!.ramps;
    const lightness = (c: number): number => (77 * ((c >>> 16) & 255) + 150 * ((c >>> 8) & 255) + 29 * (c & 255)) >> 8;
    const of = (names: readonly string[]): number[] => names.flatMap((name) => [...KIT.ramps.find((r) => r.name === name)!.lights.day]);
    const halved = (c: number): number => ((c >>> 17) & 127) << 16 | ((c >>> 9) & 127) << 8 | ((c >>> 1) & 127);
    const dry = of(ground.filter((name) => name !== route.water!.ramp)).reduce((a, c) => (lightness(c) < lightness(a) ? c : a));
    expect(shadowShade(KIT, 'land', colours)).toBe(halved(dry));
    // A ground that draws puddles in the water ramp, darker than any colour of its own: the water is not the shade.
    const puddled = { ...KIT, routes: [{ ...route, layers: route.layers.map((l) => (l.name === 'ground' ? { ...l, ramps: [...l.ramps, route.water!.ramp] } : l)) }] };
    const blackWater = colours.map((c, v) => (v === 1 + 4 * KIT.ramps.findIndex((r) => r.name === route.water!.ramp) ? 0x000001 : c));
    expect(shadowShade(puddled, 'land', blackWater)).toBe(halved(dry));
    // The same darkness in a ramp of the ground's own is the shade.
    const blackSoil = colours.map((c, v) => (v === 1 + 4 * KIT.ramps.findIndex((r) => r.name === ground[0]) + 3 ? 0x000001 : c));
    expect(shadowShade(puddled, 'land', blackSoil)).toBe(0);
    // It reads the table given: the colours as shown, by this light.
    expect(shadowShade(KIT, 'land', sceneColours(KIT, 'night'))).not.toBe(halved(dry));
    // A route the kit lacks reads its first, as the composer does; a kit whose ground names no ramp of its own has no shade.
    expect(shadowShade(KIT, 'abyss', colours)).toBe(halved(dry));
    const waterOnly = { ...KIT, routes: [{ ...route, layers: route.layers.map((l) => (l.name === 'ground' ? { ...l, ramps: [route.water!.ramp] } : l)) }] };
    expect(shadowShade(waterOnly, 'land', colours)).toBeNull();
  });
});

describe('a shadow', () => {
  it('lies on the place\'s row, one above and three below: whole on the row and the one under it, half on the others, narrower away from the feet', () => {
    expect(SHADOW_ROWS).toEqual([[-1, 5, false], [0, 0, true], [1, 1, true], [2, 3, false], [3, 8, false]]);
    for (let seed = 1; seed <= 40; seed++) {
      const rows = shadow(PLACE, 48, seed);
      expect([...rows.keys()].sort((a, b) => a - b)).toEqual([19, 20, 21, 22, 23]);
      // It starts two columns right of centred: column 60 - 24 + 2.
      const left = 38;
      for (const [dy, cut, whole] of SHADOW_ROWS) {
        const row = rows.get(PLACE.ground + dy)!;
        expect(row.whole.every((one) => one === whole)).toBe(true);
        // One unbroken run, each end moved in by 0 to 2 columns.
        expect(row.xs).toEqual(Array.from({ length: row.xs.length }, (_, k) => row.xs[0]! + k));
        expect(row.xs[0]! - (left + cut)).toBeGreaterThanOrEqual(0);
        expect(row.xs[0]! - (left + cut)).toBeLessThanOrEqual(2);
        expect(left + 48 - cut - 1 - row.xs.at(-1)!).toBeGreaterThanOrEqual(0);
        expect(left + 48 - cut - 1 - row.xs.at(-1)!).toBeLessThanOrEqual(2);
      }
    }
  });

  it('is the same on every laying, and another world or another place frays its ends otherwise', () => {
    const say = (rows: ReturnType<typeof shadow>, dx = 0): string => JSON.stringify([...rows].map(([y, row]) => [y, row.xs[0]! - dx, row.xs.length]));
    expect(say(shadow())).toBe(say(shadow()));
    expect(new Set(Array.from({ length: 30 }, (_, seed) => say(shadow(PLACE, 48, seed)))).size).toBeGreaterThan(20);
    expect(new Set(Array.from({ length: 30 }, (_, k) => say(shadow({ x: 40 + k, ground: 20 }, 48, 7), k))).size).toBeGreaterThan(20);
  });

  it('asks of every pixel in it what it becomes, and changes nothing else; what falls off the picture is dropped', () => {
    const pixels = new Uint16Array(W * H).fill(5);
    const asked: number[] = [];
    layShadow(pixels, W, H, PLACE, 48, 7, (value) => { asked.push(value); return value; });
    expect(asked.length).toBeGreaterThan(150);
    expect(asked.every((v) => v === 5)).toBe(true);
    expect(pixels.every((v) => v === 5)).toBe(true);
    for (const place of [{ x: 2, ground: 0 }, { x: W - 2, ground: H - 1 }, { x: -200, ground: 20 }, { x: 60, ground: 500 }]) {
      const edge = new Uint16Array(W * H).fill(1);
      expect(() => layShadow(edge, W, H, place, 48, 7, () => 2)).not.toThrow();
      expect(edge.length).toBe(W * H);
    }
    // A shadow that crosses a side edge of the picture is cut there: it never runs onto the far end of another row.
    for (const [place, from, to] of [[{ x: 2, ground: 20 }, 0, 28], [{ x: W - 2, ground: 20 }, W - 24, W], [{ x: -10, ground: 20 }, 0, 16], [{ x: W + 10, ground: 20 }, W - 12, W]] as const) {
      const side = new Uint16Array(W * H).fill(1);
      layShadow(side, W, H, place, 48, 7, () => 2);
      const marks = [...side].flatMap((v, i) => (v === 2 ? [[i % W, Math.floor(i / W)] as const] : []));
      expect(marks.length, `place ${place.x}`).toBeGreaterThan(20);
      for (const [x, y] of marks) {
        expect(x, `place ${place.x} row ${y}`).toBeGreaterThanOrEqual(from);
        expect(x).toBeLessThan(to);
        expect(y).toBeGreaterThanOrEqual(19);
        expect(y).toBeLessThanOrEqual(23);
      }
    }
    // A picture with no width has no shadow.
    const none = new Uint16Array(W * H).fill(1);
    layShadow(none, W, H, PLACE, 0, 7, () => 2);
    expect(none.every((v) => v === 1)).toBe(true);
  });
});

describe('a body in the water', () => {
  const scene = composeScene(KIT, { worldSeed: 101, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', vegetation: true, water: 'liquid' });
  const band = scene.steps.find((s) => s.kind === 'water')!;
  if (band.kind !== 'water') throw new Error('no band');
  const steps = waterSteps(band.base, band.mixes);

  it('the band\'s steps of tone: eight values are water, a step darker and a step lighter stay in the band', () => {
    const values = [band.base, band.base + 1, band.base + 2, band.base + 3, band.mixes, band.mixes + 1, band.mixes + 2, band.mixes + 3];
    for (const v of values) expect(steps.isWater(v)).toBe(true);
    for (const v of [0, band.base - 1, band.base + 4, band.mixes - 1, band.mixes + 4]) expect(steps.isWater(v), String(v)).toBe(false);
    const light = (v: number): number => { const c = scene.colours[v]!; return 77 * ((c >>> 16) & 255) + 150 * ((c >>> 8) & 255) + 29 * (c & 255); };
    expect(steps.darker.size).toBe(4);
    expect(steps.lighter.size).toBe(4);
    for (const [from, to] of steps.darker) { expect(values).toContain(to); expect(light(to)).toBeLessThan(light(from)); }
    for (const [from, to] of steps.lighter) { expect(values).toContain(to); expect(light(to)).toBeGreaterThan(light(from)); }
  });

  it('its wake is kept in cells of five columns, thinning by row: about 73, 51 and 29 in 100', () => {
    expect(WAKE_ROWS).toBe(3);
    const kept = [0, 0, 0];
    let runs = 0;
    for (let seed = 0; seed < 60; seed++) {
      const wake = wakeCells(480, { x: 200, ground: 180 }, seed);
      for (let below = 1; below <= 3; below++) {
        let run = 0;
        for (let x = 0; x < 480; x++) {
          // A cell starts two columns further left with each row: a run begins on a cell's first column.
          if (wake(x, below) && run === 0 && x > 0) expect((x + 2 * below) % 5, `row ${below} run at ${x}`).toBe(0);
          if (wake(x, below)) { kept[below - 1]! += 1; run += 1; } else { if (run > 0) { expect(run % 5 === 0 || x - run === 0, `run of ${run} at ${x}`).toBe(true); runs += 1; } run = 0; }
        }
      }
      // Nothing off the picture, and no row but the three under the surface.
      expect([wake(-1, 1), wake(480, 1), wake(10, 0), wake(10, 4)]).toEqual([false, false, false, false]);
    }
    expect(runs).toBeGreaterThan(1000);
    const percent = kept.map((n) => Math.round(n * 100 / (60 * 480)));
    for (const [k, want] of [73, 51, 29].entries()) expect(Math.abs(percent[k]! - want), `row ${k + 1}: ${percent[k]}`).toBeLessThanOrEqual(4);
    // The same on every asking; another place has another wake.
    const say = (place: { x: number; ground: number }): string => { const wake = wakeCells(480, place, 7); return Array.from({ length: 480 }, (_, x) => (wake(x, 1) ? '1' : '0')).join(''); };
    expect(say({ x: 200, ground: 180 })).toBe(say({ x: 200, ground: 180 }));
    expect(say({ x: 201, ground: 180 })).not.toBe(say({ x: 200, ground: 180 }));
  });

  it('its waterline lightens the water beside it on the surface and two rows under, and darkens it under the body: only water, and no row past the band', () => {
    const [w, h] = [100, 20];
    const tone = band.base + 1;
    for (let seed = 0; seed < 30; seed++) {
      const pixels = new Uint16Array(w * h).fill(tone);
      // A rock in the water left of the body, and the bank under row 12.
      for (let y = 0; y < h; y++) pixels[y * w + 33] = 999;
      layWaterline(pixels, w, h, { x: 50, ground: 10 }, 10, 40, 60, 12, steps, seed);
      const at = (x: number, y: number): number => pixels[y * w + x]!;
      const lighter = steps.lighter.get(tone)!, darker = steps.darker.get(tone)!;
      const row = (y: number, v: number): number[] => Array.from({ length: w }, (_, x) => x).filter((x) => at(x, y) === v);
      // On the surface: 4 to 7 columns out from the left, one more on the right, and nothing between.
      const [l, r] = [row(10, lighter).filter((x) => x < 40), row(10, lighter).filter((x) => x > 60)];
      expect(l.length).toBeGreaterThanOrEqual(3); // the rock takes one column of a run that reaches it
      expect(l.at(-1)).toBe(39);
      expect(r[0]).toBe(61);
      expect(r.length).toBeGreaterThanOrEqual(5);
      expect(r.length).toBeLessThanOrEqual(8);
      expect(row(10, lighter).filter((x) => x >= 40 && x <= 60)).toEqual([]);
      // Two rows under: a second dash further out each side.
      expect(Math.max(...row(12, lighter).filter((x) => x < 40))).toBe(37);
      expect(Math.min(...row(12, lighter).filter((x) => x > 60))).toBe(63);
      // One row under, beneath the body: darker from two columns in, but for one column in eight.
      expect(row(11, darker)).toEqual(Array.from({ length: 17 }, (_, k) => 42 + k).filter((x) => (x & 7) !== 3));
      // The rock is not water and is never changed; nothing but those three rows is touched.
      for (let y = 0; y < h; y++) expect(at(33, y)).toBe(999);
      for (let y = 0; y < h; y++) if (y < 10 || y > 12) for (let x = 0; x < w; x++) if (x !== 33) expect(at(x, y)).toBe(tone);
    }
    // The band ends a row under the surface: the dash two rows under is not drawn.
    const short = new Uint16Array(w * h).fill(tone);
    layWaterline(short, w, h, { x: 50, ground: 10 }, 10, 40, 60, 11, steps, 3);
    expect(short.slice(12 * w, 13 * w).every((v) => v === tone)).toBe(true);
    expect(short.slice(11 * w, 12 * w).some((v) => v !== tone)).toBe(true);
    // The lightest tone has no lighter step, and stays.
    const top = new Uint16Array(w * h).fill(band.base + 2);
    layWaterline(top, w, h, { x: 50, ground: 10 }, 10, 40, 60, 12, steps, 3);
    expect(top.slice(10 * w, 11 * w).every((v) => v === band.base + 2)).toBe(true);
    // At the picture's edge nothing is written outside it.
    const edge = new Uint16Array(w * h).fill(tone);
    expect(() => layWaterline(edge, w, h, { x: 1, ground: 19 }, 19, 0, 99, 19, steps, 3)).not.toThrow();
  });
});
