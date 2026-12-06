/*
 * The light a plant or a creature standing in a composed scene takes from the scene's kit.
 *
 * A stood picture keeps its pixels; only the colour table it is shown in changes, once a picture a light and a
 * setting. No pixel of the picture and no place in the scene is read, so a pose or a frame never changes the colours.
 * Whole-number arithmetic only. The eye, the eye highlight and the glow stay as by day in every light. A luminous rim
 * is added by the caller after the table, unlit, as `showColours` does.
 *
 * Two rules, one after the other.
 *
 * THE LIGHT (`lightColours`). By day, and under the snow light (the day with snow lying), the table is as it is. What
 * a light is, read from the kit: over the ramps of the route's ground (its water apart) and of its growth layers, the
 * summed colour in the light over the summed colour by day, a channel, as a whole percent; the largest value any of
 * those colours has in the light, a channel (the ceiling); the lightest ground colour; the darkest growth colour.
 *
 * THE SCENE'S OWN COLOUR (`blendColours`; Dakk's rule B of 2026-12-05, from the blend proof), in every light, told
 * the setting the picture lives in (the land, the water, the shore, the air). By day and under snow, what a channel
 * has above the ceiling loses a quarter of the excess (dusk, night and storm keep the light's own halving). Then
 * every colour takes a share of the mean colour of what its setting is seen against: more for a plant than for an
 * animal, twice as much in the air. Then the outline takes half of that mean, a quarter in the air: nothing in a kit
 * is outlined in near-black, and a near-black contour all round is what makes a stood picture read as laid on.
 *
 * Both are improvements on the legacy game, which mixed one fixed colour into every sprite (a blue-grey into a
 * creature at night, a near-black into a plant) and showed it by day as drawn: here the light and the colour come
 * from the scene kit's own ramps.
 */
import { PIXEL_EYE, PIXEL_EYE_HIGHLIGHT, PIXEL_GLOW, PIXEL_OUTLINE, PIXEL_PRIMARY } from '@cf/art-format';
import { SCENE_LIGHTS } from './types';
import type { SceneKit, SceneLight, SceneRamp, SceneRoute } from './types';

// The six numbers Dakk judged on stills on 2026-12-05 (the temperate kit, world 101, the wide stage, rest poses).
/** Hundredths of the light's colour an animal takes; it takes all of the light's darkness. */
export const ANIMAL_COLOUR_SHARE = 60;
/** At dusk and in a storm an animal colour's hue stays within this many units of its day hue: 1536 to the wheel, so 10 degrees. */
export const ANIMAL_HUE_CAP = 43;
/** At dusk and in a storm an animal colour's saturation rises at most this many hundredths above its day saturation. */
export const ANIMAL_SATURATION_CAP = 8;
/** At night an animal's lightest hide step is lifted to this far above the kit's lightest ground colour. */
export const NIGHT_SILHOUETTE_LIFT = 24;
/** Parts in 100 of the kit's darkest growth colour mixed into a plant at night. */
export const NIGHT_PLANT_SHADE = 44;
/** The same at dusk. */
export const DUSK_PLANT_SHADE = 24;

// The numbers of the blend proof's rule B, which Dakk chose on 2026-12-05 (the temperate kit, world 6, the wide stage).
/** Parts in 100 of the setting's mean colour mixed into every colour of a stood picture, in every light. */
export const SCENE_TINT = Object.freeze({ plant: 14, animal: 8 });
/** In the air a picture is seen through more of it: its tint is this many times the share. */
export const AIR_TINT_TIMES = 2;
/** Parts in 100 of the setting's mean colour mixed into the outline, after its tint: on the land and in the water, and in the air (at 50 a flyer's outline turned lighter than the forest behind it and read as a halo). */
export const OUTLINE_SHARE = Object.freeze({ ground: 50, air: 25 });
/** By day what a channel has above the ceiling is shifted right by this: it loses a quarter of the excess. (Halving by day was tried: fruit went brown.) */
const DAY_CEILING_SHIFT = 2;

/** The lift never adds more than this many hundredths of the lightest hide step's own lightness. */
const LIFT_MOST = 50;
/** family: whether the hue and saturation caps hold. lift: what the silhouette floor stands above the lightest ground colour. plant: the plant's parts of the shade. */
interface LightRule { readonly family: boolean; readonly lift: number; readonly plant: number }
/** The lights that change a stood picture. Day and snow are not here: the table is shown as it is. */
const RULES: Readonly<Partial<Record<SceneLight, LightRule>>> = {
  dusk: { family: true, lift: 0, plant: DUSK_PLANT_SHADE },
  night: { family: false, lift: NIGHT_SILHOUETTE_LIFT, plant: NIGHT_PLANT_SHADE },
  storm: { family: true, lift: 0, plant: 0 },
};

/** What stands: a plant (a fungus or a microbe with it: what the game stands at a scene's `plants` point) or an animal. */
export type StoodKind = 'plant' | 'animal';
/** Where a stood picture lives in the scene: on the land, in the water, at the shore (part in the water) or in the air. */
export type StoodSetting = 'land' | 'water' | 'shore' | 'air';
type Triple = readonly [number, number, number];
/** A light's numbers, read from a kit. `sceneLighting` makes one; `lightColours` uses it. */
export interface SceneLighting {
  readonly light: SceneLight;
  /** False by day and under snow: nothing is changed. */
  readonly lit: boolean;
  /** Red, green, blue: the light's colour over the day's, a whole percent, on the kit's ground and growth ramps. */
  readonly percent: Triple;
  /** The same with only ANIMAL_COLOUR_SHARE hundredths of its distance from the mean kept: an animal's percent. */
  readonly animalPercent: Triple;
  /** The largest value a channel has on those ramps in the light; what a lit channel has above it is halved, and by day and under snow it loses a quarter. */
  readonly ceiling: Triple;
  /**
   * The mean colour (0xRRGGBB) of what each setting is seen against, in the light: the summed channels of the ramps'
   * colours over their count, halves up. The land: the ground's ramps (its water apart) and the growth's. The water:
   * the route's water ramp. The air: the first ramp the sky layer names and the first the far layer names. Null
   * where the kit names no such ramp.
   */
  readonly means: Readonly<Record<'land' | 'water' | 'air', number | null>>;
  /** The lightness an animal's lightest hide step is lifted toward, or null when the kit names no ground ramp. */
  readonly floor: number | null;
  /** The darkest growth colour in the light (0xRRGGBB), or null when the kit names no growth ramp. */
  readonly shade: number | null;
  /** Parts in 100 of the shade in a plant colour. */
  readonly plantShare: number;
  /** Whether an animal's hue and saturation are held near the day's. */
  readonly family: boolean;
}

const channels = (c: number): [number, number, number] => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];
const rgb = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;
const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
/** floor(a / b) for whole 0 <= a < 2^31 and whole 1 <= b < 2^30, by shift and subtract: nothing is divided, no fraction is ever held. */
function quotient(a: number, b: number): number {
  let q = 0, rest = 0;
  for (let bit = 30; bit >= 0; bit--) {
    rest = (rest << 1) | ((a >> bit) & 1);
    if (rest >= b) { rest -= b; q |= 1 << bit; }
  }
  return q;
}
/** floor(a / b) for whole a of either sign under 2^31 and whole b of 1 or more. Every sum here is far inside that: a kit's most ramps, summed and times 100, are under 2^30. */
const fdiv = (a: number, b: number): number => (a >= 0 ? quotient(a, b) : -quotient(b - 1 - a, b));
/** round(n / 100), halves up, for 0 <= n <= 25550, as art-format's colour mixes have it. */
const hundredths = (n: number): number => ((n + 50) * 5243) >>> 19;
/** Lightness of a colour, 0 to 255. */
const lightness = (c: number): number => { const [r, g, b] = channels(c); return (77 * r + 150 * g + 29 * b) >> 8; };
/** p parts in 100 of colour t mixed into c. */
const mix = (c: number, t: number, p: number): number => {
  const a = channels(c), b = channels(t);
  return rgb(hundredths((100 - p) * a[0] + p * b[0]), hundredths((100 - p) * a[1] + p * b[1]), hundredths((100 - p) * a[2] + p * b[2]));
};
/** Hue as a whole number 0 to 1535, 256 to each sixth of the wheel; -1 for a grey. */
function hueOf(c: number): number {
  const [r, g, b] = channels(c), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (d === 0) return -1;
  const q = (n: number): number => fdiv(n * 512 + d, 2 * d); // round(256 n / d)
  const h = mx === r ? q(g - b) : mx === g ? 512 + q(b - r) : 1024 + q(r - g);
  return (h + 1536) % 1536;
}
/** The colour of hue h whose largest channel is mx and smallest mn. */
function withHue(h: number, mx: number, mn: number): number {
  const f = h & 255, d = mx - mn, up = mn + ((d * f + 128) >> 8), down = mn + ((d * (256 - f) + 128) >> 8);
  switch (h >> 8) {
    case 0: return rgb(mx, up, mn);
    case 1: return rgb(down, mx, mn);
    case 2: return rgb(mn, mx, up);
    case 3: return rgb(mn, down, mx);
    case 4: return rgb(up, mn, mx);
    default: return rgb(mx, mn, down);
  }
}

const UNLIT: Triple = [100, 100, 100];
const NO_CEILING: Triple = [255, 255, 255];

/**
 * A light's numbers for a kit. `route` is the scene's route; a kit that lacks it gives its first, as the composer
 * does. The ramps are the kit's own as written, whether or not the world has plant life. A kit with no ground ramp
 * gives no floor (no animal is lifted), one with no growth ramp no shade (a plant takes the light and no more), and
 * one with neither changes nothing but through its ceiling: nothing here throws for a ramp that is missing.
 */
export function sceneLighting(kit: SceneKit, light: SceneLight, route?: SceneRoute): SceneLighting {
  if (!(SCENE_LIGHTS as readonly string[]).includes(light)) throw new Error(`scene: no light ${String(light)}`);
  const rule = RULES[light];
  const from = kit.routes.find((r) => r.route === route) ?? kit.routes[0];
  const water = from?.water?.ramp;
  const named = new Map(kit.ramps.map((ramp) => [ramp.name, ramp]));
  const held = (names: readonly (string | undefined)[]) => [...new Set(names)].flatMap((name) => { const ramp = name === undefined ? undefined : named.get(name); return ramp === undefined ? [] : [ramp]; });
  const ramps = (layer: string): readonly string[] => from?.layers.find((one) => one.name === layer)?.ramps ?? [];
  const ground = held(ramps('ground').filter((name) => name !== water));
  const growth = held((from?.covers ?? []).flatMap((layer) => layer.ramps));
  const both = [...new Set([...ground, ...growth])];
  /** The mean colour of some ramps in the light: each channel's sum over the count, halves up. */
  const meanOf = (of: readonly SceneRamp[]): number | null => {
    const sum = [0, 0, 0], n = of.length * 4;
    for (const ramp of of) for (const c of ramp.lights[light]) channels(c).forEach((v, k) => { sum[k]! += v; });
    return n === 0 ? null : rgb(fdiv(sum[0]! + (n >> 1), n), fdiv(sum[1]! + (n >> 1), n), fdiv(sum[2]! + (n >> 1), n));
  };
  const means = { land: meanOf(both), water: meanOf(held([water])), air: meanOf(held([ramps('sky')[0], ramps('far')[0]])) };
  if (rule === undefined) {
    // By day and under snow the light changes nothing; the ceiling is the scene's own, for the blend.
    const high = [0, 0, 0];
    for (const ramp of both) for (const c of ramp.lights[light]) channels(c).forEach((v, k) => { high[k] = Math.max(high[k]!, v); });
    const ceiling: Triple = both.length === 0 ? NO_CEILING : [high[0]!, high[1]!, high[2]!];
    return { light, lit: false, percent: UNLIT, animalPercent: UNLIT, ceiling, means, floor: null, shade: null, plantShare: 0, family: false };
  }

  const day = [0, 0, 0], lit = [0, 0, 0], top = [0, 0, 0];
  for (const ramp of both) {
    for (const c of ramp.lights.day) channels(c).forEach((v, k) => { day[k]! += v; });
    for (const c of ramp.lights[light]) channels(c).forEach((v, k) => { lit[k]! += v; top[k] = Math.max(top[k]!, v); });
  }
  const one = (k: number): number => (day[k]! === 0 ? 100 : fdiv(100 * lit[k]! + (day[k]! >> 1), day[k]!)); // halves up
  const percent: Triple = [one(0), one(1), one(2)];
  const mean = (77 * percent[0] + 150 * percent[1] + 29 * percent[2] + 128) >> 8;
  const soft = (p: number): number => mean + fdiv((p - mean) * ANIMAL_COLOUR_SHARE + 50, 100);
  const ceiling: Triple = both.length === 0 ? NO_CEILING : [top[0]!, top[1]!, top[2]!];

  let floor: number | null = null;
  for (const ramp of ground) for (const c of ramp.lights[light]) floor = Math.max(floor ?? 0, lightness(c) + rule.lift);
  // The darkest growth colour; the first found, in the kit's order, wins a tie.
  let shade: number | null = null;
  for (const ramp of growth) for (const c of ramp.lights[light]) if (shade === null || lightness(c) < lightness(shade)) shade = c;
  return { light, lit: true, percent, animalPercent: [soft(percent[0]), soft(percent[1]), soft(percent[2])], ceiling, means, floor, shade, plantShare: rule.plant, family: rule.family };
}

/** A colour under the light: each channel its percent, held to 255, then what it has above the ceiling halved. */
function lightColour(c: number, percent: Triple, ceiling: Triple): number {
  const [r, g, b] = channels(c);
  const one = (v: number, k: 0 | 1 | 2): number => {
    const x = clamp(fdiv(v * percent[k] + 50, 100));
    return x > ceiling[k] ? ceiling[k] + ((x - ceiling[k]) >> 1) : x;
  };
  return rgb(one(r, 0), one(g, 1), one(b, 2));
}

/** An animal's lit colour held to its day colour's family: the hue within the cap, the saturation at most the cap above. */
function keepFamily(dayColour: number, lit: number): number {
  let out = lit;
  const dayHue = hueOf(dayColour), litHue = hueOf(out);
  if (dayHue >= 0 && litHue >= 0) { // a colour grey by day, or grey when lit, has no hue to hold
    const turn = ((litHue - dayHue + 768 + 1536) % 1536) - 768; // -768 to 767, the short way round
    if (turn > ANIMAL_HUE_CAP || turn < -ANIMAL_HUE_CAP) {
      const [r, g, b] = channels(out);
      out = withHue((dayHue + (turn > 0 ? ANIMAL_HUE_CAP : -ANIMAL_HUE_CAP) + 1536) % 1536, Math.max(r, g, b), Math.min(r, g, b));
    }
  }
  const [dr, dg, db] = channels(dayColour), dayMost = Math.max(dr, dg, db), daySpread = dayMost - Math.min(dr, dg, db);
  const [r, g, b] = channels(out), most = Math.max(r, g, b), spread = most - Math.min(r, g, b);
  // the most spread allowed: the day saturation's share of the lit maximum, and the cap's hundredths of it more
  const allowed = (dayMost === 0 ? 0 : fdiv(most * daySpread, dayMost)) + fdiv(most * ANIMAL_SATURATION_CAP, 100);
  if (spread > allowed) {
    const y = lightness(out);
    const drawn = (v: number): number => clamp(y + fdiv((v - y) * allowed * 2 + spread, 2 * spread));
    out = rgb(drawn(r), drawn(g), drawn(b));
  }
  return out;
}

/** Whether a table entry is shown as given in every light and setting: nothing, the eye, its highlight, the glow. */
const kept = (v: number): boolean => v === 0 || v === PIXEL_EYE || v === PIXEL_EYE_HIGHLIGHT || v === PIXEL_GLOW;

/**
 * THE LIGHT. The colours a stood picture is shown in under a light: `table` is its own colour table by day (a creature
 * picture's 29 entries), and the answer a new table of the same length. Entry 0, the eye, the eye highlight and the
 * glow are as given. A table that is all black, or shorter than a creature's, is answered without a fault.
 */
export function lightColours(lighting: SceneLighting, table: readonly number[], kind: StoodKind): number[] {
  if (kind !== 'plant' && kind !== 'animal') throw new Error(`scene: no stood kind ${String(kind)}`);
  if (!lighting.lit) return [...table];
  if (kind === 'plant') {
    const { shade, plantShare } = lighting;
    return table.map((c, v) => {
      if (kept(v)) return c;
      const lit = lightColour(c, lighting.percent, lighting.ceiling);
      return shade === null ? lit : mix(lit, shade, plantShare);
    });
  }
  const lit = table.map((c, v) => {
    if (kept(v)) return c;
    const under = lightColour(c, lighting.animalPercent, lighting.ceiling);
    return lighting.family ? keepFamily(c, under) : under;
  });
  // The silhouette: the lightest hide step is lifted toward the floor, by at most LIFT_MOST hundredths of its own lightness.
  const top = lightness(lit[PIXEL_PRIMARY + 3] ?? 0);
  if (lighting.floor === null || top >= lighting.floor) return lit;
  const add = Math.min(lighting.floor - top, fdiv(top * LIFT_MOST, 100)); // nothing for a black hide
  return lit.map((c, v) => {
    if (kept(v) || v === PIXEL_OUTLINE) return c; // the outline stays as dark as the light leaves it
    const y = lightness(c);
    if (y === 0) return c; // so top is 1 or more below, where y <= top
    // whole on the dark steps, fading to nothing at white (y > top means top < 255)
    const gain = y <= top ? fdiv(add * y, top) : fdiv(add * (255 - y), 255 - top);
    const [r, g, b] = channels(c);
    const up = (x: number): number => clamp(fdiv(x * (y + gain) * 2 + y, 2 * y));
    return rgb(up(r), up(g), up(b));
  });
}

/** The mean colour a setting is seen against: the shore's is the water's; a scene with no water or no sky of its own gives the land's. */
function meanFor(lighting: SceneLighting, setting: StoodSetting): number | null {
  const { land, water, air } = lighting.means;
  return setting === 'air' ? air ?? land : setting === 'land' ? land : water ?? land;
}

/**
 * THE SCENE'S OWN COLOUR. `table` is a stood picture's colours after the light (`lightColours`); the answer a new
 * table of the same length, for a picture of this kind living in this setting. Entry 0, the eye, the eye highlight
 * and the glow are as given. By day and under snow a channel above the ceiling loses a quarter of its excess; every
 * colour then takes its share of the setting's mean; the outline then takes its own. A kit that names no ramp for
 * the setting or the land has no mean to give: only the ceiling is applied.
 */
export function blendColours(lighting: SceneLighting, table: readonly number[], kind: StoodKind, setting: StoodSetting): number[] {
  if (kind !== 'plant' && kind !== 'animal') throw new Error(`scene: no stood kind ${String(kind)}`);
  if (setting !== 'land' && setting !== 'water' && setting !== 'shore' && setting !== 'air') throw new Error(`scene: no setting ${String(setting)}`);
  const mean = meanFor(lighting, setting);
  const tint = SCENE_TINT[kind] * (setting === 'air' ? AIR_TINT_TIMES : 1);
  const outline = setting === 'air' ? OUTLINE_SHARE.air : OUTLINE_SHARE.ground;
  const { ceiling } = lighting;
  const under = (x: number, k: 0 | 1 | 2): number => (x > ceiling[k] ? x - ((x - ceiling[k]) >> DAY_CEILING_SHIFT) : x);
  return table.map((c, v) => {
    if (kept(v)) return c;
    let out = c;
    if (!lighting.lit) { const [r, g, b] = channels(out); out = rgb(under(r, 0), under(g, 1), under(b, 2)); }
    if (mean === null) return out;
    out = mix(out, mean, tint);
    return v === PIXEL_OUTLINE ? mix(out, mean, outline) : out;
  });
}

/**
 * The one call for a screen: the colours to show a stood picture in, given the scene's kit and light (the same two
 * `composeScene` was given, and its route), the picture's own colour table by day, whether it is a plant or an
 * animal, and the setting it lives in (the land when not said): the light, then the scene's own colour. For many
 * pictures in one scene, `sceneLighting` once, then `lightColours` and `blendColours` for each, gives the same.
 */
export function stoodColours(kit: SceneKit, light: SceneLight, table: readonly number[], kind: StoodKind, route?: SceneRoute, setting: StoodSetting = 'land'): number[] {
  const lighting = sceneLighting(kit, light, route);
  return blendColours(lighting, lightColours(lighting, table, kind), kind, setting);
}
