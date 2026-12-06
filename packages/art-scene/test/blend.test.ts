import { describe, expect, it } from 'vitest';
import { hashBuffer } from '@cf/art-compose';
import { PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_GLOW, PIXEL_OUTLINE } from '@cf/art-format';
import {
  AIR_TINT_TIMES, OUTLINE_SHARE, SCENE_LIGHTS, SCENE_TINT, blendColours, lightColours, sceneLighting, stoodColours,
  type SceneKit, type SceneLayer, type SceneLight, type SceneRamp, type StoodKind, type StoodSetting,
} from '../src/index';
import { DAY, PLACEHOLDER, TEMPERATE, kitOf, temperateRamps } from './light-support';

// The scene's own colour in a stood picture (Dakk's rule B of 2026-12-05): the numbers here are the blend proof's.
const SKY: Record<string, Record<SceneLight, number[]>> = {
  sky: { day: [0x77a4c5, 0x9eb9c7, 0xc2cdc9, 0xe5e0cb], dusk: [0x533f51, 0x785956, 0x9c715b, 0xbe885f], night: [0x354c72, 0x455d85, 0x557398, 0x6886a4], storm: [0x414a50, 0x606970, 0x7d878d, 0x99a3aa], snow: [0x8b9aa5, 0xaab6be, 0xc8d1d5, 0xe5ebec] },
  ridge: { day: [0x526d96, 0x738cac, 0x93aac0, 0xb1c6d4], dusk: [0x473d4d, 0x635159, 0x7e6465, 0x987770], night: [0x283b5c, 0x354d70, 0x425b82, 0x536d91], storm: [0x2c3845, 0x4f5b69, 0x707d8c, 0x909dad], snow: [0x6c7d8e, 0x95a3b0, 0xbcc7d0, 0xe2eaef] },
};
/** The temperate kit with its sky drawn in `sky` first and its far range in `ridge` first, as its kit file has them. */
const KIT: SceneKit = (() => {
  const ramps = [...temperateRamps(), ...Object.entries(SKY).map(([name, lights]): SceneRamp => ({ name, lights: lights as unknown as SceneRamp['lights'] }))];
  const base = kitOf(ramps, ['soil', 'grass', 'stone', 'shale', 'water'], [['distant'], ['spruce', 'distant'], ['willow', 'spruce'], ['canopy', 'bark', 'grass']]);
  const first: Record<string, string[]> = { sky: ['sky', 'stone'], far: ['ridge', 'sky'] };
  return { ...base, routes: [{ ...base.routes[0]!, layers: base.routes[0]!.layers.map((layer): SceneLayer => (first[layer.name] === undefined ? layer : { ...layer, ramps: first[layer.name]! })) }] };
})();
const NAMES = Object.keys(DAY) as (keyof typeof DAY)[];
const KINDS: readonly StoodKind[] = ['animal', 'plant'];
const SETTINGS: readonly StoodSetting[] = ['land', 'water', 'shore', 'air'];
const KEPT = [0, PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_GLOW];
const rgb = (c: number): [number, number, number] => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];
const lightness = (c: number): number => { const [r, g, b] = rgb(c); return (77 * r + 150 * g + 29 * b) >> 8; };
/** p parts in 100 of colour b in a, halves up: this test's own arithmetic, not the rule's. */
const mixed = (a: number, b: number, p: number): number => rgb(a).reduce((out, v, k) => (out << 8) | Math.floor(((100 - p) * v + p * rgb(b)[k]!) / 100 + 0.5), 0);
/** How far a colour is from another: the summed difference of its channels. */
const far = (a: number, b: number): number => rgb(a).reduce((sum, v, k) => sum + Math.abs(v - rgb(b)[k]!), 0);

describe('the scene\'s own colour in a stood picture (the named improvement)', () => {
  it('holds the proof\'s numbers', () => {
    expect([SCENE_TINT.plant, SCENE_TINT.animal, AIR_TINT_TIMES, OUTLINE_SHARE.ground, OUTLINE_SHARE.air]).toEqual([14, 8, 2, 50, 25]);
  });

  it('reads the mean colour of each setting from the kit, as the proof has them for the temperate kit by day', () => {
    const day = sceneLighting(KIT, 'day', 'land');
    expect(day.means).toEqual({ land: 0x4f5349, water: 0x4a7b84, air: 0x99aebf });
    // The day's ceiling is the largest value of each channel on the ground and growth ramps: 96 98 a9.
    expect(day.ceiling).toEqual([0x96, 0x98, 0xa9]);
    expect(day.lit).toBe(false);
    // Each light has its own means.
    const say = (light: SceneLight): string => JSON.stringify(sceneLighting(KIT, light, 'land').means);
    expect(new Set(SCENE_LIGHTS.map(say)).size).toBe(5);
    // The water's mean by hand: its ramp's four colours by night, each channel's sum over four, halves up.
    expect(sceneLighting(KIT, 'night', 'land').means.water).toBe(0x3b5f75);
    // The air is the first ramp the sky layer names and the first the far layer names, and no other of theirs.
    const other = { ...KIT, routes: [{ ...KIT.routes[0]!, layers: KIT.routes[0]!.layers.map((l) => (l.name === 'sky' ? { ...l, ramps: ['stone', 'sky'] } : l)) }] };
    expect(sceneLighting(other, 'day', 'land').means.air).not.toBe(0x99aebf);
    expect(sceneLighting(other, 'day', 'land').means.land).toBe(0x4f5349);
  });

  it('by day softens the outline toward the scene: near-black 171923 becomes 353938 on an animal and 373a39 on a plant, on the land', () => {
    expect(DAY.platypus[PIXEL_OUTLINE]).toBe(0x171923);
    // An animal: 8 parts in 100 of 4f5349, then half of it. A plant: 14 parts, then half.
    expect(stoodColours(KIT, 'day', DAY.platypus, 'animal', 'land', 'land')[PIXEL_OUTLINE]).toBe(0x353938);
    expect(stoodColours(KIT, 'day', DAY.cranberry, 'plant', 'land', 'land')[PIXEL_OUTLINE]).toBe(0x373a39);
    // In the water it goes toward the water, in the air a quarter of the way toward the sky after twice the tint.
    expect(stoodColours(KIT, 'day', DAY.platypus, 'animal', 'land', 'water')[PIXEL_OUTLINE]).toBe(mixed(mixed(0x171923, 0x4a7b84, 8), 0x4a7b84, 50));
    expect(stoodColours(KIT, 'day', DAY.platypus, 'animal', 'land', 'air')[PIXEL_OUTLINE]).toBe(mixed(mixed(0x171923, 0x99aebf, 16), 0x99aebf, 25));
    expect(stoodColours(KIT, 'day', DAY.platypus, 'animal', 'land', 'air')[PIXEL_OUTLINE]).toBe(0x47505d);
  });

  it('by day a channel above the ceiling loses a quarter of its excess before the tint: a plant\'s brightest red, ff8874, is shown d0816e', () => {
    expect(DAY.cranberry[12]).toBe(0xff8874);
    // Red 255 is 105 over the ceiling of 150 and loses 26: 229. Then 14 parts in 100 of 4f5349.
    expect(stoodColours(KIT, 'day', DAY.cranberry, 'plant', 'land', 'land')[12]).toBe(0xd0816e);
    // A colour under the ceiling in every channel takes the tint alone.
    expect(DAY.platypus[1]).toBe(0x493328);
    expect(stoodColours(KIT, 'day', DAY.platypus, 'animal', 'land', 'land')[1]).toBe(mixed(0x493328, 0x4f5349, 8));
    // No colour of a stood picture is as it was drawn by day, the kept entries apart: the day case is no longer "unchanged".
    for (const name of NAMES) {
      const out = stoodColours(KIT, 'day', DAY[name], 'animal', 'land', 'land');
      for (let v = 1; v < 29; v++) if (!KEPT.includes(v)) expect(out[v], `${name} entry ${v}`).not.toBe(DAY[name][v]);
    }
  });

  it('is the light, then the ceiling by day and under snow, then the tint, then the outline: every entry, light, kind and setting by this test\'s own arithmetic', () => {
    let checked = 0;
    for (const light of SCENE_LIGHTS) {
      const lighting = sceneLighting(KIT, light, 'land');
      for (const kind of KINDS) for (const setting of SETTINGS) for (const name of NAMES) {
        const lit = lightColours(lighting, DAY[name], kind);
        const out = stoodColours(KIT, light, DAY[name], kind, 'land', setting);
        const mean = lighting.means[setting === 'shore' ? 'water' : setting]!;
        const tint = (kind === 'plant' ? 14 : 8) * (setting === 'air' ? 2 : 1);
        expect(out.length).toBe(29);
        for (let v = 0; v < 29; v++) {
          if (KEPT.includes(v)) { expect(out[v]).toBe(DAY[name][v]); continue; }
          let c = lit[v]!;
          if (light === 'day' || light === 'snow') c = rgb(c).reduce((o, x, k) => (o << 8) | (x > lighting.ceiling[k]! ? x - Math.floor((x - lighting.ceiling[k]!) / 4) : x), 0);
          c = mixed(c, mean, tint);
          if (v === PIXEL_OUTLINE) c = mixed(c, mean, setting === 'air' ? 25 : 50);
          expect(out[v], `${light} ${kind} ${setting} ${name} entry ${v}`).toBe(c);
          checked++;
        }
        // Through either door.
        expect(blendColours(lighting, lit, kind, setting)).toEqual(out);
      }
    }
    expect(checked).toBe(5 * 2 * 4 * 4 * 25);
    // By day and under snow the light leaves the table as it is; at dusk, by night and in a storm the ceiling is the light's own halving, not the day's quarter.
    for (const light of ['day', 'snow'] as const) expect(lightColours(sceneLighting(KIT, light, 'land'), DAY.oryx, 'animal')).toEqual(DAY.oryx);
  });

  it('the setting says which colour: the land, the water and the air give three tables, and the shore is the water\'s', () => {
    for (const light of SCENE_LIGHTS) for (const kind of KINDS) {
      const of = (setting: StoodSetting): string => JSON.stringify(stoodColours(KIT, light, DAY.platypus, kind, 'land', setting));
      expect(new Set([of('land'), of('water'), of('air')]).size, `${light} ${kind}`).toBe(3);
      expect(of('shore')).toBe(of('water'));
      // Not said, it is the land.
      expect(JSON.stringify(stoodColours(KIT, light, DAY.platypus, kind, 'land'))).toBe(of('land'));
    }
  });

  it('in every light every colour ends nearer its setting\'s mean, the outline nearest of all, and a plant nearer than an animal', () => {
    for (const light of SCENE_LIGHTS) {
      const lighting = sceneLighting(KIT, light, 'land');
      for (const setting of SETTINGS) {
        const mean = lighting.means[setting === 'shore' ? 'water' : setting]!;
        for (const name of NAMES) {
          const [animal, plant] = KINDS.map((kind) => [lightColours(lighting, DAY[name], kind), stoodColours(KIT, light, DAY[name], kind, 'land', setting)] as const);
          for (let v = 1; v < 29; v++) {
            if (KEPT.includes(v)) continue;
            for (const [was, now] of [animal!, plant!]) expect(far(now[v]!, mean), `${light} ${setting} ${name} entry ${v}`).toBeLessThanOrEqual(far(was[v]!, mean));
          }
          // The outline: at least a quarter of the way to the mean (in the air), and on the land and in the water at least half.
          const [was, now] = animal!;
          expect(far(now[PIXEL_OUTLINE]!, mean) * (setting === 'air' ? 3 : 2)).toBeLessThanOrEqual(far(was[PIXEL_OUTLINE]!, mean) * (setting === 'air' ? 2 : 1) + 6);
        }
      }
      // The same day table as a plant and as an animal, by day (the light gives both the same): the plant takes more of the scene.
      if (!lighting.lit) {
        const [animal, plant] = KINDS.map((kind) => stoodColours(KIT, light, DAY.oryx, kind, 'land', 'land'));
        const total = (table: readonly number[]): number => table.reduce((sum, c, v) => sum + (KEPT.includes(v) ? 0 : far(c, lighting.means.land!)), 0);
        expect(total(plant!)).toBeLessThan(total(animal!));
      }
    }
    // By day the near-black outline is lighter than it was drawn, in every setting.
    for (const setting of SETTINGS) expect(lightness(stoodColours(KIT, 'day', DAY.oryx, 'animal', 'land', setting)[PIXEL_OUTLINE]!), setting).toBeGreaterThan(lightness(0x171923) + 20);
  });

  it('a kit with no water or no sky of its own gives the land\'s mean; one with no ramp at all gives the ceiling alone, and nothing faults', () => {
    // The temperate ramps on the placeholder's layers: its sky and far layers name ramps the kit does not hold.
    const day = sceneLighting(TEMPERATE, 'day', 'land');
    expect(day.means).toEqual({ land: 0x4f5349, water: 0x4a7b84, air: null });
    expect(stoodColours(TEMPERATE, 'day', DAY.oryx, 'animal', 'land', 'air')[5]).toBe(mixed(DAY.oryx[5]!, 0x4f5349, 16));
    const dry = kitOf(temperateRamps(), ['soil', 'grass'], [['bark']], null);
    expect(sceneLighting(dry, 'day', 'land').means.water).toBeNull();
    expect(stoodColours(dry, 'day', DAY.oryx, 'animal', 'land', 'water')).toEqual(stoodColours(dry, 'day', DAY.oryx, 'animal', 'land', 'land'));
    // No route: no ramp is read, the ceiling is the whole range, and the table is as the light left it.
    const noRoute: SceneKit = { ...TEMPERATE, routes: [] };
    expect(sceneLighting(noRoute, 'day').means).toEqual({ land: null, water: null, air: null });
    for (const setting of SETTINGS) expect(stoodColours(noRoute, 'day', DAY.oryx, 'animal', undefined, setting)).toEqual(DAY.oryx);
    // A kit whose ground names only its water has no land to read: no tint, no ceiling.
    const neither = kitOf(temperateRamps(), ['water'], []);
    expect(stoodColours(neither, 'day', DAY.oryx, 'animal', 'land', 'land')).toEqual(DAY.oryx);
    // But a swimmer there still takes the water's.
    expect(stoodColours(neither, 'day', DAY.oryx, 'animal', 'land', 'water')[5]).toBe(mixed(DAY.oryx[5]!, 0x4a7b84, 8));
    const tables: (readonly number[])[] = [DAY.platypus.map(() => 0), DAY.platypus.map(() => 0xffffff), [], [0, 0x808080], DAY.oryx];
    for (const kit of [KIT, TEMPERATE, PLACEHOLDER, dry, noRoute, neither]) for (const light of SCENE_LIGHTS) for (const kind of KINDS) for (const setting of SETTINGS) for (const table of tables) {
      const out = stoodColours(kit, light, table, kind, 'land', setting);
      expect(out.length).toBe(table.length);
      for (const c of out) expect(Number.isInteger(c) && c >= 0 && c <= 0xffffff, `${kit.biome} ${light} ${kind} ${setting}: ${String(c)}`).toBe(true);
    }
  });

  it('answers with a table of its own, the same on every asking: one hash for every light, kind, setting and picture on both kits', () => {
    const all: number[] = [];
    for (const kit of [KIT, PLACEHOLDER]) for (const light of SCENE_LIGHTS) for (const kind of KINDS) for (const setting of SETTINGS) for (const name of NAMES) {
      const out = stoodColours(kit, light, DAY[name], kind, 'land', setting);
      expect(stoodColours(kit, light, DAY[name], kind, 'land', setting)).toEqual(out);
      expect(out).not.toBe(DAY[name]);
      all.push(...out);
    }
    expect(all.length).toBe(2 * 5 * 2 * 4 * 4 * 29);
    expect(hashBuffer({ w: all.length, h: 1, pixels: Uint32Array.from(all) })).toBe('65ab9da5');
  });

  it('refuses a light, a kind or a setting it does not know', () => {
    expect(() => stoodColours(KIT, 'rain' as SceneLight, DAY.oryx, 'animal')).toThrow('no light rain');
    expect(() => stoodColours(KIT, 'night', DAY.oryx, 'creature' as StoodKind)).toThrow('no stood kind creature');
    expect(() => stoodColours(KIT, 'day', DAY.oryx, 'animal', 'land', 'sea' as StoodSetting)).toThrow('no setting sea');
    expect(() => blendColours(sceneLighting(KIT, 'day'), DAY.oryx, 'creature' as StoodKind, 'land')).toThrow('no stood kind creature');
  });
});
