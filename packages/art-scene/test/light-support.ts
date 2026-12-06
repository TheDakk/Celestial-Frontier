// What the light and the blend tests read: the placeholder kit, the accepted temperate kit's ramps, and four day tables.
import { testSceneKitText } from '@cf/art-testparts';
import { parseSceneKit, type SceneKit, type SceneLayer, type SceneRamp } from '../src/index';

/** The placeholder land kit (art-testparts): flat bands, its ground in `soil` and `grass`, one growth layer in `leaf`. */
export const PLACEHOLDER = parseSceneKit(testSceneKitText('land'));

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
export function temperateRamps(): SceneRamp[] {
  const lights = new Map<string, Record<string, number[]>>();
  for (const line of TEMPERATE_RAMPS.trim().split('\n')) {
    const [name, light, ...colours] = line.split(' ');
    lights.set(name!, { ...lights.get(name!), [light!]: colours.map((c) => parseInt(c, 16)) });
  }
  return [...lights].map(([name, of]) => ({ name, lights: of as unknown as SceneRamp['lights'] }));
}
/** A kit whose first route's ground and growth layers draw in the ramps named, on the placeholder kit's drawings. */
export function kitOf(ramps: readonly SceneRamp[], ground: readonly string[], growth: readonly (readonly string[])[], water: string | null = 'water'): SceneKit {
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
export const TEMPERATE = kitOf(temperateRamps(), ['soil', 'grass', 'stone', 'shale', 'water'], [['distant'], ['spruce', 'distant'], ['willow', 'spruce'], ['canopy', 'bark', 'grass']]);

// The day tables of four pictures of the judged still, as the game's creature door builds them (29 entries).
export const DAY = {
  platypus: [0x000000, 0x493328, 0x715038, 0x946b45, 0xb88c58, 0x393c43, 0x55575b, 0x747777, 0x9a9c98, 0x76604b, 0x987c5c, 0xbaa081, 0xddcaab, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x514527, 0x897038, 0xc99e50, 0xeac575, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x281c16, 0x3e2c1f, 0x513b26, 0x654d30],
  oryx: [0x000000, 0x816551, 0xa38267, 0xc29e80, 0xd7b79a, 0x302b2b, 0x48403a, 0x65564b, 0x807061, 0x92847b, 0xb8a79a, 0xd7c7b8, 0xeee4d7, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x514527, 0x897038, 0xc99e50, 0xeac575, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x47382d, 0x5a4839, 0x6b5746, 0x766555],
  luminous: [0x000000, 0x7a652a, 0xa07d28, 0xcc9b2d, 0xd7cd59, 0x6f845b, 0x9eb082, 0xcbe0a9, 0xdbeeb3, 0xa18c47, 0xd1ca70, 0xdbce75, 0xdbd793, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0x306219, 0x66a516, 0x96e128, 0xcaff60, 0x624a39, 0x8c6c3a, 0xf1c778, 0xf1eeb2, 0x433817, 0x584516, 0x705519, 0x767131],
  cranberry: [0x000000, 0x23483c, 0x306219, 0x586907, 0x8dbb75, 0x4e332b, 0x895832, 0xc98a3c, 0xd5ba8e, 0x4a2234, 0x8e2d43, 0xd33b46, 0xff8874, 0x241921, 0xfff0bf, 0x9ff6e9, 0x171923, 0xb98518, 0xe2ac39, 0xf6c655, 0xffe898, 0x572f30, 0x895832, 0xffc37b, 0xfff0bf, 0x132821, 0x1a360e, 0x303a04, 0x4e6740],
} as const;
