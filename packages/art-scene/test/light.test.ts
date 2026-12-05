import { describe, expect, it } from 'vitest';
import { hashBuffer } from '@cf/art-compose';
import { PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_GLOW, PIXEL_OUTLINE } from '@cf/art-format';
import { testSceneKitText } from '@cf/art-testparts';
import {
  ANIMAL_COLOUR_SHARE, ANIMAL_HUE_CAP, ANIMAL_SATURATION_CAP, DUSK_PLANT_SHADE, NIGHT_PLANT_SHADE, NIGHT_SILHOUETTE_LIFT, SCENE_LIGHTS,
  lightColours, parseSceneKit, sceneLighting, stoodColours,
  type SceneKit, type SceneLayer, type SceneLight, type SceneRamp, type StoodKind,
} from '../src/index';

/** The placeholder land kit (art-testparts): flat bands, its ground in `soil` and `grass`, one growth layer in `leaf`. */
const PLACEHOLDER = parseSceneKit(testSceneKitText('land'));

/*
 * The ramps the rule reads from the accepted temperate kit, and its water ramp, copied here as the inputs the still
 * Dakk judged was worked from: the expectations below are that still's numbers, so they need its kit's colours. The
 * kit itself is art and is not on this branch; the placeholder kit carries these ramps on its own layers.
 */
const TEMPERATE_RAMPS = `
distant day 254260 42607a 5d7c92 7798a9
distant dusk 3b3242 504452 645562 776571
distant night 192e48 223954 2a435f 344f6e
distant storm 24303e 3f4e5d 596a7b 728597
distant snow 5a6d7c 80919e a3b4be c6d5dd
spruce day 102e35 234142 35524e 47635a
spruce dusk 26242f 39333e 4b414d 5d4f5b
spruce night 102335 182e42 20394b 294454
spruce storm 16212b 2b3945 3f505d 536675
spruce snow 324656 5e7280 889ca8 b1c4ce
willow day 091f2a 1f3632 344c39 486140
willow dusk 201c22 38302d 4e4338 645542
willow night 0c1d2b 132939 1e3542 28414b
willow storm 111e25 2a3938 42534a 596c5c
willow snow 283b4b 5a6d79 8a9ca5 b8cacf
bark day 1a161e 45302b 6d4837 946043
bark dusk 1b1720 392c2c 554037 705342
bark night 101520 202635 33394a 485063
bark storm 15181d 323131 4d4844 685f56
bark snow 2c343e 5d6469 8c9192 b9bdb9
grass day 253329 4d5531 727439 969341
grass dusk 262225 413a32 5a503d 726649
grass night 192d34 2a4047 3b5459 50676a
grass storm 1a2120 384135 545f49 707c5c
grass snow 5a6b7a 8f9ba1 c1c7c5 f1f3e9
soil day 302631 53403d 745849 947054
soil dusk 2e2228 4e3b37 6b5245 886953
soil night 212535 323546 444657 585a67
soil storm 212124 433e3c 635953 827469
soil snow 4f5d69 7f8990 abb3b5 d7dbd9
stone day 1a2130 3f4755 636a79 858d9b
stone dusk 211e28 443b41 655659 857070
stone night 111d30 27354d 3d4f69 586c86
stone storm 161c22 3b424a 5d6770 7f8a94
stone snow 344354 6d7b88 a2b0b9 d6e4e9
shale day 342a30 56484b 766565 95817e
shale dusk 2e232d 4c3c40 695452 856b64
shale night 202639 31394c 465164 5b6778
shale storm 202328 444548 656565 868482
shale snow 3f4d5c 737f8a a4aeb6 d4dbe0
water day 103744 24606b 377682 bedee0
water dusk 342e42 584653 886469 c5a094
water night 10283c 20445d 386780 85a8ba
water storm 173740 30545d 567c83 a0b7bc
water snow 334e60 526e7f 829da9 c9dbdf
canopy day 10231f 3e4a24 696f29 93932d
canopy dusk 1e1923 3c342d 584d36 74653f
canopy night 0b1826 172c35 253c43 385054
canopy storm 0f1a1d 303a2d 4e593c 6c764a
canopy snow 283743 606e75 94a2a4 c7d4d1
`;
function temperateRamps(): SceneRamp[] {
  const lights = new Map<string, Record<string, number[]>>();
  for (const line of TEMPERATE_RAMPS.trim().split('\n')) {
    const [name, light, ...colours] = line.split(' ');
    lights.set(name!, { ...lights.get(name!), [light!]: colours.map((c) => parseInt(c, 16)) });
  }
  return [...lights].map(([name, of]) => ({ name, lights: of as unknown as SceneRamp['lights'] }));
}
/** A kit whose first route's ground and growth layers draw in the ramps named, on the placeholder kit's drawings. */
function kitOf(ramps: readonly SceneRamp[], ground: readonly string[], growth: readonly (readonly string[])[], water: string | null = 'water'): SceneKit {
  const route = PLACEHOLDER.routes[0]!;
  const cover = route.covers[0]!;
  const names = ['far-growth', 'middle-growth', 'near-growth', 'frame-growth'] as const;
  return {
    ...PLACEHOLDER, ramps,
    routes: [{
      ...route,
      water: water === null ? null : { ...route.water!, ramp: water },
      layers: route.layers.map((layer): SceneLayer => (layer.name === 'ground' ? { ...layer, ramps: ground } : layer)),
      covers: growth.map((list, i): SceneLayer => ({ ...cover, name: names[i]!, ramps: list })),
    }],
  };
}
/** The temperate kit's ground and growth layers, as its kit file lists their ramps. */
const TEMPERATE = kitOf(temperateRamps(), ['soil', 'grass', 'stone', 'shale', 'water'], [['distant'], ['spruce', 'distant'], ['willow', 'spruce'], ['canopy', 'bark', 'grass']]);

// The day tables of four pictures of the judged still, as the game's creature door builds them (29 entries).
const DAY = {
  platypus: [0x000000, 0x493328, 0x715038, 0x946b45, 0xb88c58, 0x393c43, 0x55575b, 0x747777, 0x9a9c98, 0x76604b, 0x987c5c, 0xbaa081, 0xddcaab, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x514527, 0x897038, 0xc99e50, 0xeac575, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x281c16, 0x3e2c1f, 0x513b26, 0x654d30],
  oryx: [0x000000, 0x816551, 0xa38267, 0xc29e80, 0xd7b79a, 0x302b2b, 0x48403a, 0x65564b, 0x807061, 0x92847b, 0xb8a79a, 0xd7c7b8, 0xeee4d7, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x514527, 0x897038, 0xc99e50, 0xeac575, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x47382d, 0x5a4839, 0x6b5746, 0x766555],
  luminous: [0x000000, 0x7a652a, 0xa07d28, 0xcc9b2d, 0xd7cd59, 0x6f845b, 0x9eb082, 0xcbe0a9, 0xdbeeb3, 0xa18c47, 0xd1ca70, 0xdbce75, 0xdbd793, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x306219, 0x66a516, 0x96e128, 0xcaff60, 0x624a39, 0x8c6c3a, 0xf1c778, 0xf1eeb2, 0x433817, 0x584516, 0x705519, 0x767131],
  cranberry: [0x000000, 0x23483c, 0x306219, 0x586907, 0x8dbb75, 0x4e332b, 0x895832, 0xc98a3c, 0xd5ba8e, 0x4a2234, 0x8e2d43, 0xd33b46, 0xff8874, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0xb98518, 0xe2ac39, 0xf6c655, 0xffe898, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x132821, 0x1a360e, 0x303a04, 0x4e6740],
} as const;
const KIND: Record<keyof typeof DAY, StoodKind> = { platypus: 'animal', oryx: 'animal', luminous: 'animal', cranberry: 'plant' };
const NAMES = Object.keys(DAY) as (keyof typeof DAY)[];
const LIT: readonly SceneLight[] = ['dusk', 'night', 'storm'];
const KITS: readonly (readonly [string, SceneKit])[] = [['temperate', TEMPERATE], ['placeholder', PLACEHOLDER]];
const KINDS: readonly StoodKind[] = ['animal', 'plant'];

const rgb = (c: number): [number, number, number] => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];
const lightness = (c: number): number => { const [r, g, b] = rgb(c); return (77 * r + 150 * g + 29 * b) >> 8; };
/** Hue in degrees, by the common formula, or null for a grey: a measure of this test's own, not the rule's. */
function degrees(c: number): number | null {
  const [r, g, b] = rgb(c), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (d === 0) return null;
  const h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return ((h * 60) + 360) % 360;
}
const saturation = (c: number): number => { const [r, g, b] = rgb(c), mx = Math.max(r, g, b); return mx === 0 ? 0 : (100 * (mx - Math.min(r, g, b))) / mx; };
const RAMP_STARTS = [1, 5, 9, 17, 21, 25];
/** The steps of a table's ramps that are lighter than the step below by day and darker than it in `lit`. */
function turnedOver(day: readonly number[], lit: readonly number[]): string[] {
  const out: string[] = [];
  for (const lo of RAMP_STARTS) for (let i = lo; i < lo + 3; i++) {
    if (lightness(day[i + 1]!) > lightness(day[i]!) && lightness(lit[i + 1]!) < lightness(lit[i]!)) out.push(`entry ${i + 1} under ${i}`);
  }
  return out;
}

describe('the light a stood picture takes from the scene kit', () => {
  it('reads each light\'s numbers from the temperate kit as the judged still has them', () => {
    const of = (light: SceneLight) => { const l = sceneLighting(TEMPERATE, light, 'land'); return [l.percent, l.animalPercent, l.ceiling, l.floor, l.shade, l.plantShare]; };
    expect(of('dusk')).toEqual([[100, 79, 88], [94, 82, 87], [136, 112, 113], 118, 0x1b1720, 24]);
    expect(of('night')).toEqual([[55, 72, 104], [61, 72, 91], [91, 108, 134], 128, 0x101520, 44]);
    expect(of('storm')).toEqual([[87, 92, 103], [89, 92, 99], [134, 138, 151], 135, 0x0f1a1d, 0]);
  });

  it('holds the six judged numbers', () => {
    expect([ANIMAL_COLOUR_SHARE, ANIMAL_HUE_CAP, ANIMAL_SATURATION_CAP, NIGHT_SILHOUETTE_LIFT, NIGHT_PLANT_SHADE, DUSK_PLANT_SHADE]).toEqual([60, 43, 8, 24, 44, 24]);
  });

  it('gives the judged still\'s colours: the platypus by night, at dusk and in a storm', () => {
    expect(stoodColours(TEMPERATE, 'night', DAY.platypus, 'animal', 'land')).toEqual([0x000000, 0x3a2f2e, 0x5a4b42, 0x756452, 0x848468, 0x2d374e, 0x43526b, 0x5c708d, 0x748bac, 0x5e5a59, 0x78746d, 0x808c93, 0x8897ae, 0x241921, 0xfff0bf, 0x9ff6e9, 0x0e1220, 0x3f412d, 0x6d6942, 0x888d5c, 0x8d9780, 0x452c39, 0x6d523c, 0x949587, 0x8fa3b3, 0x1f1a1a, 0x322a24, 0x40372e, 0x504739]);
    expect(stoodColours(TEMPERATE, 'dusk', DAY.platypus, 'animal', 'land')).toEqual([0x000000, 0x452a23, 0x6a4231, 0x89583c, 0x9a714d, 0x31323a, 0x474850, 0x636b6d, 0x868b7d, 0x6f5041, 0x8b6650, 0x9b8070, 0xac9683, 0x241921, 0xfff0bf, 0x9ff6e9, 0x15151e, 0x4c3922, 0x815c31, 0xa27946, 0xb28d66, 0x52272a, 0x81482c, 0xbc8a6b, 0xbca88b, 0x261713, 0x3a241b, 0x4c3021, 0x5f3f2a]);
    expect(stoodColours(TEMPERATE, 'storm', DAY.platypus, 'animal', 'land')).toEqual([0x000000, 0x423029, 0x694d39, 0x896647, 0x9b865a, 0x353943, 0x4f535b, 0x6d7678, 0x909a8b, 0x6c5b4c, 0x8b765e, 0x9a9284, 0xa8a5a3, 0x241921, 0xfff0bf, 0x9ff6e9, 0x141722, 0x4a4128, 0x7e6a39, 0xa19151, 0xaea276, 0x502d32, 0x7e5434, 0xb7a17c, 0xb7b6ad, 0x251b17, 0x382920, 0x4b3827, 0x5c4931]);
  });

  it('gives the judged still\'s colours: the oryx at dusk and by night, a luminous creature by night', () => {
    expect(stoodColours(TEMPERATE, 'dusk', DAY.oryx, 'animal', 'land')).toEqual([0x000000, 0x795346, 0x906b5a, 0x9f7d6f, 0xa9897b, 0x2b2425, 0x443732, 0x5f4941, 0x785f54, 0x88716b, 0x9a837b, 0xa99288, 0xb4a195, 0x241921, 0xfff0bf, 0x9ff6e9, 0x15151e, 0x4c3922, 0x815c31, 0xa27946, 0xb28d66, 0x52272a, 0x81482c, 0xbc8a6b, 0xbca88b, 0x432e27, 0x553c32, 0x65493d, 0x6f564a]);
    expect(stoodColours(TEMPERATE, 'night', DAY.oryx, 'animal', 'land')).toEqual([0x000000, 0x544e4f, 0x666565, 0x70777d, 0x778193, 0x1f212a, 0x2f3138, 0x424248, 0x54575f, 0x606678, 0x6c7a93, 0x7685a0, 0x7d90af, 0x241921, 0xfff0bf, 0x9ff6e9, 0x0e1220, 0x343525, 0x595636, 0x72764e, 0x7d8571, 0x39252f, 0x5a4431, 0x838477, 0x8193a2, 0x2e2b2c, 0x3a3737, 0x454344, 0x4d4e52]);
    expect(stoodColours(TEMPERATE, 'night', DAY.luminous, 'animal', 'land')).toEqual([0x000000, 0x504f29, 0x666127, 0x75782d, 0x798c59, 0x4a675a, 0x668081, 0x73919b, 0x78959e, 0x666e47, 0x76896f, 0x798b73, 0x798d91, 0x241921, 0xfff0bf, 0x9ff6e9, 0x0e1220, 0x1f4c19, 0x447b16, 0x639327, 0x739d5e, 0x423a39, 0x5d553a, 0x818776, 0x7f949e, 0x2c2b17, 0x3b3616, 0x4a4219, 0x4e5831]);
  });

  it('gives the judged still\'s colours: a plant by night, at dusk and in a storm', () => {
    expect(stoodColours(TEMPERATE, 'night', DAY.cranberry, 'plant', 'land')).toEqual([0x000000, 0x122631, 0x16311d, 0x223412, 0x334d52, 0x1f1e27, 0x312d2b, 0x404131, 0x414d5d, 0x1e172c, 0x331b35, 0x412137, 0x474052, 0x241921, 0xfff0bf, 0x9ff6e9, 0x0e1322, 0x3d3f1c, 0x434a2f, 0x464f3f, 0x475660, 0x221c2a, 0x312d2b, 0x474f56, 0x47586b, 0x0d1921, 0x0f1f16, 0x162110, 0x1f3334]);
    expect(stoodColours(TEMPERATE, 'dusk', DAY.cranberry, 'plant', 'land')).toEqual([0x000000, 0x213130, 0x2b4018, 0x49450c, 0x6f6856, 0x422425, 0x6e3b29, 0x865830, 0x8b6862, 0x3f1a2b, 0x702135, 0x8a2937, 0x9b5755, 0x241921, 0xfff0bf, 0x9ff6e9, 0x18151f, 0x805518, 0x90642e, 0x986b41, 0x9b7565, 0x492228, 0x6e3b29, 0x9b6b5a, 0x9b7872, 0x151e1e, 0x1a2611, 0x2b280b, 0x424332]);
    expect(stoodColours(TEMPERATE, 'storm', DAY.cranberry, 'plant', 'land')).toEqual([0x000000, 0x1e423e, 0x2a5a1a, 0x4d6107, 0x7b9b79, 0x442f2c, 0x775134, 0x9a7f3e, 0x9f9a92, 0x401f36, 0x7c2945, 0x9f3648, 0xb27d77, 0x241921, 0xfff0bf, 0x9ff6e9, 0x141724, 0x937a19, 0xa5943b, 0xaea058, 0xb2af9a, 0x4c2b31, 0x775134, 0xb29e7f, 0xb2b3ae, 0x112522, 0x17320e, 0x2a3504, 0x445f42]);
  });

  it('lights a plant and an animal differently: a plant is the darker by night and at dusk', () => {
    for (const light of ['night', 'dusk'] as const) {
      const plant = stoodColours(TEMPERATE, light, DAY.platypus, 'plant'), animal = stoodColours(TEMPERATE, light, DAY.platypus, 'animal');
      for (let v = 1; v <= 12; v++) expect(lightness(plant[v]!), `${light} entry ${v}`).toBeLessThan(lightness(animal[v]!));
    }
  });

  it('changes nothing by day or under the snow light, and answers with a table of its own', () => {
    for (const [, kit] of KITS) for (const light of ['day', 'snow'] as const) for (const kind of KINDS) for (const name of NAMES) {
      const out = stoodColours(kit, light, DAY[name], kind);
      expect(out).toEqual(DAY[name]);
      expect(out).not.toBe(DAY[name]);
    }
  });

  it('leaves the eye, the eye highlight, the glow and entry 0 as by day in every light, and changes the hide', () => {
    for (const [label, kit] of KITS) for (const light of SCENE_LIGHTS) for (const kind of KINDS) for (const name of NAMES) {
      const out = stoodColours(kit, light, DAY[name], kind);
      for (const v of [0, PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_GLOW]) expect(out[v], `${label} ${light} ${kind} ${name} entry ${v}`).toBe(DAY[name][v]);
      if (LIT.includes(light)) expect(out.slice(1, 13), `${label} ${light} ${kind} ${name}`).not.toEqual(DAY[name].slice(1, 13));
    }
  });

  it('turns no ramp step over: a lighter step never ends darker than the step below it', () => {
    // On the temperate kit, the kit the rule was judged on. The rule does not promise it of every kit: see the next test.
    for (const light of LIT) for (const kind of KINDS) for (const name of NAMES) {
      expect(turnedOver(DAY[name], stoodColours(TEMPERATE, light, DAY[name], kind)), `${light} ${kind} ${name}`).toEqual([]);
    }
    // the measure sees a step turned over
    const spoiled = [...DAY.oryx]; [spoiled[3], spoiled[4]] = [spoiled[4]!, spoiled[3]!];
    expect(turnedOver(DAY.oryx, spoiled)).toEqual(['entry 4 under 3']);
  });

  it('on the placeholder kit, whose dusk is half again as red as its day, turns one step over by one of lightness', () => {
    // What the rule does, held so a change is seen: two steps six apart in lightness by day (193 and 199) end 190 and 189.
    const turned = KINDS.flatMap((kind) => LIT.flatMap((light) => NAMES.flatMap((name) => turnedOver(DAY[name], stoodColours(PLACEHOLDER, light, DAY[name], kind)).map((step) => `${light} ${kind} ${name} ${step}`))));
    expect(turned).toEqual(['dusk animal luminous entry 11 under 10']);
    const out = stoodColours(PLACEHOLDER, 'dusk', DAY.luminous, 'animal');
    expect([lightness(out[10]!), lightness(out[11]!)]).toEqual([190, 189]);
  });

  it('keeps an animal in its colour family at dusk and in a storm: hue within ten degrees, saturation eight hundredths', () => {
    let hues = 0;
    for (const light of ['dusk', 'storm'] as const) for (const name of ['platypus', 'oryx', 'luminous'] as const) {
      const lighting = sceneLighting(TEMPERATE, light);
      // the lift multiplies every channel alike, so it is left out here: the family is measured on what it is given
      const out = lightColours({ ...lighting, floor: null }, DAY[name], 'animal');
      for (let v = 1; v < 29; v++) {
        if (v === PIXEL_EYE || v === PIXEL_EYE_HIGHLIGHT || v === PIXEL_GLOW) continue;
        const was = degrees(DAY[name][v]!), is = degrees(out[v]!);
        if (was !== null && is !== null) {
          const turn = Math.abs(((is - was + 540) % 360) - 180);
          // 43 of 1536 is 10.1 degrees; a channel is a whole number, so a dark colour's hue is worth a few degrees a step
          expect(turn, `${light} ${name} entry ${v} hue`).toBeLessThanOrEqual(10.1 + 360 / (6 * Math.max(1, Math.max(...rgb(out[v]!)) - Math.min(...rgb(out[v]!)))));
          hues++;
        }
        expect(saturation(out[v]!), `${light} ${name} entry ${v} saturation`).toBeLessThanOrEqual(saturation(DAY[name][v]!) + ANIMAL_SATURATION_CAP + 200 / Math.max(1, Math.max(...rgb(out[v]!))));
      }
    }
    expect(hues).toBeGreaterThan(100);
    // white has no hue to hold: its tint at dusk is held by the saturation cap alone
    const white = stoodColours(TEMPERATE, 'dusk', DAY.oryx.map(() => 0xffffff), 'animal');
    expect(white[4]).toBe(0xb3a4a8);
    expect(saturation(white[4]!)).toBeLessThanOrEqual(ANIMAL_SATURATION_CAP + 1);
  });

  it('lifts a dark animal toward the kit\'s lightest ground colour by night, and never its outline', () => {
    const lighting = sceneLighting(TEMPERATE, 'night');
    const unlifted = lightColours({ ...lighting, floor: null }, DAY.platypus, 'animal');
    const out = lightColours(lighting, DAY.platypus, 'animal');
    expect(lightness(unlifted[4]!)).toBe(98);
    expect(lightness(out[4]!)).toBe(128); // the floor: lightest ground 104 and the lift of 24
    expect(out[PIXEL_OUTLINE]).toBe(unlifted[PIXEL_OUTLINE]);
    for (let v = 1; v <= 12; v++) expect(lightness(out[v]!), `entry ${v}`).toBeGreaterThanOrEqual(lightness(unlifted[v]!));
    // at most half the step's own lightness: a hide whose lightest step is 40 by night gains 20 and no more
    const dark = lightColours(lighting, DAY.platypus.map((c, v) => (v >= 1 && v <= 4 ? 0x404040 : c)), 'animal');
    const darkUnlifted = lightColours({ ...lighting, floor: null }, DAY.platypus.map((c, v) => (v >= 1 && v <= 4 ? 0x404040 : c)), 'animal');
    expect(lightness(dark[4]!) - lightness(darkUnlifted[4]!)).toBe(lightness(darkUnlifted[4]!) >> 1);
    // an animal already above the floor is not lifted
    expect(lightColours(sceneLighting(TEMPERATE, 'dusk'), DAY.oryx, 'animal')).toEqual(lightColours({ ...sceneLighting(TEMPERATE, 'dusk'), floor: null }, DAY.oryx, 'animal'));
  });

  it('reads the kit and copies none of it: another kit\'s ramps give other colours', () => {
    const ramps = temperateRamps();
    const with_ = (name: string, light: SceneLight, colours: [number, number, number, number]): SceneKit =>
      kitOf(ramps.map((r) => (r.name === name ? { ...r, lights: { ...r.lights, [light]: colours } } : r)), ['soil', 'grass', 'stone', 'shale', 'water'], [['distant'], ['spruce', 'distant'], ['willow', 'spruce'], ['canopy', 'bark', 'grass']]);
    // a lighter ground by night lifts the floor
    const paler = with_('stone', 'night', [0x111d30, 0x27354d, 0x3d4f69, 0x7c90aa]);
    expect(sceneLighting(paler, 'night').floor).toBe(140 + 24);
    expect(stoodColours(paler, 'night', DAY.platypus, 'animal')).not.toEqual(stoodColours(TEMPERATE, 'night', DAY.platypus, 'animal'));
    // a darker growth colour is the plants' shade
    const darker = with_('willow', 'night', [0x02040a, 0x132939, 0x1e3542, 0x28414b]);
    expect(sceneLighting(darker, 'night').shade).toBe(0x02040a);
    expect(stoodColours(darker, 'night', DAY.cranberry, 'plant')).not.toEqual(stoodColours(TEMPERATE, 'night', DAY.cranberry, 'plant'));
    // the water's ramp is no ground: the temperate water's lightest colour (lightness 159 by night) is not the floor
    expect(sceneLighting(kitOf(ramps, ['soil', 'grass', 'stone', 'shale', 'water'], [['bark']], null), 'night').floor).toBe(159 + 24);
    expect(sceneLighting(TEMPERATE, 'night').floor).toBe(104 + 24);
    // the placeholder kit is another kit
    expect(sceneLighting(PLACEHOLDER, 'night').percent).not.toEqual(sceneLighting(TEMPERATE, 'night').percent);
    // the route asked for is the one read; a kit that lacks it gives its first
    expect(sceneLighting(TEMPERATE, 'night', 'abyss')).toEqual(sceneLighting(TEMPERATE, 'night', 'land'));
  });

  it('is the same through either door, and stable: one hash for every light, kind and picture on both kits', () => {
    const all: number[] = [];
    for (const [, kit] of KITS) for (const light of SCENE_LIGHTS) for (const kind of KINDS) for (const name of NAMES) {
      const out = stoodColours(kit, light, DAY[name], kind, 'land');
      expect(lightColours(sceneLighting(kit, light, 'land'), DAY[name], kind)).toEqual(out);
      expect(stoodColours(kit, light, DAY[name], kind, 'land')).toEqual(out);
      all.push(...out);
    }
    expect(all.length).toBe(2 * 5 * 2 * 4 * 29);
    expect(hashBuffer({ w: all.length, h: 1, pixels: Uint32Array.from(all) })).toBe('97b9b59a');
  });

  it('answers a black animal, a white one, a short table and a kit with ramps missing without a fault', () => {
    const noGround = kitOf(temperateRamps(), [], [['bark']]);
    const noGrowth = kitOf(temperateRamps(), ['soil'], []);
    const neither = kitOf(temperateRamps(), ['water'], []);
    const unknown = kitOf(temperateRamps(), ['nowhere'], [['nothing']]);
    const blackKit = kitOf(temperateRamps().map((r) => ({ ...r, lights: { ...r.lights, day: [0, 0, 0, 0], night: [0, 0, 0, 0] } as SceneRamp['lights'] })), ['soil'], [['bark']]);
    const noRoute: SceneKit = { ...TEMPERATE, routes: [] };
    const tables: (readonly number[])[] = [DAY.platypus.map(() => 0), DAY.platypus.map(() => 0xffffff), DAY.platypus.map((c, v) => (v === 4 ? 0 : c)), DAY.platypus.map((c, v) => (v === 4 ? 0x000003 : c)), [], [0, 0x808080], DAY.oryx];
    for (const kit of [TEMPERATE, PLACEHOLDER, noGround, noGrowth, neither, unknown, blackKit, noRoute]) for (const light of SCENE_LIGHTS) for (const kind of KINDS) for (const table of tables) {
      const out = stoodColours(kit, light, table, kind);
      expect(out.length).toBe(table.length);
      for (const c of out) expect(Number.isInteger(c) && c >= 0 && c <= 0xffffff, `${kit.biome} ${light} ${kind}: ${String(c)}`).toBe(true);
    }
    // a black animal stays black, and a black hide is not lifted
    expect(stoodColours(TEMPERATE, 'night', DAY.platypus.map(() => 0), 'animal')).toEqual(DAY.platypus.map(() => 0));
    // a colour too dark to have a lightness (its blue alone, 3) is lit and not lifted, on a hide that is
    const faint = DAY.platypus.map((c, v) => (v === 5 ? 0x000003 : c));
    expect(stoodColours(TEMPERATE, 'night', faint, 'animal')[5]).toBe(0x000003);
    expect(stoodColours(TEMPERATE, 'night', faint, 'animal')[4]).toBe(0x848468);
    // a hide whose lightest step is black gains nothing, and the rest of the animal is as the light leaves it
    const blackHide = DAY.platypus.map((c, v) => (v === 4 ? 0 : c));
    expect(stoodColours(TEMPERATE, 'night', blackHide, 'animal')).toEqual(lightColours({ ...sceneLighting(TEMPERATE, 'night'), floor: null }, blackHide, 'animal'));
    expect(sceneLighting(noGround, 'night').floor).toBeNull();
    expect(sceneLighting(noGrowth, 'night').shade).toBeNull();
    // with no ground ramp no animal is lifted; with no growth ramp a plant takes the light and no shade
    expect(stoodColours(noGround, 'night', DAY.platypus, 'animal')[4]).not.toBe(stoodColours(TEMPERATE, 'night', DAY.platypus, 'animal')[4]);
    expect(lightness(stoodColours(noGrowth, 'night', DAY.cranberry, 'plant')[4]!)).toBeGreaterThan(lightness(stoodColours(TEMPERATE, 'night', DAY.cranberry, 'plant')[4]!));
    // a kit black by day has no ratio to read: the percent is 100, nothing is divided by nothing
    expect(sceneLighting(blackKit, 'night').percent).toEqual([100, 100, 100]);
    expect(sceneLighting(noRoute, 'night').ceiling).toEqual([255, 255, 255]);
  });

  it('refuses a light or a kind it does not know', () => {
    expect(() => stoodColours(TEMPERATE, 'rain' as SceneLight, DAY.oryx, 'animal')).toThrow('no light rain');
    expect(() => stoodColours(TEMPERATE, 'night', DAY.oryx, 'creature' as StoodKind)).toThrow('no stood kind creature');
  });
});
