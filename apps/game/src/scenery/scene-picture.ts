/* A landing's scene as one picture a frame: the kit's planes, what the game draws into them (the aurora, the
   settlement), the world's creatures and plants on their places, and what falls from the sky.

   The kit's planes and the two drawings that never move are made once for a scene (`sceneLayers`); a frame lays the
   creatures, the plants and the weather between them in the composer's own order (`paintScene`): what is in the
   water or at the shore under the ground plane, then what stands on the ground, the weather, what is in the air,
   then the kit's frame over them all. A stood picture's setting is that of the place it stands on.

   Drawn by code here, plainly, until each has its art: the aurora (curtains of three solid bands, behind the far
   ridge) and a settlement of its era on the kit's settlement place (blocks in four shades;
   its windows are lit at dusk and at night). What falls (rain, snow, dust, ash) is a stand-in for the drawn weather
   states: plain streaks and flakes by a stream of the world's seed, the same at the same millisecond on every
   device. No dot or checker mesh: every mark is a solid run.

   CONTACT is an improvement on the legacy game (Dakk's rule B of 2026-12-05; the rule is the composer's,
   `@cf/art-scene` `contact.ts`): what stands on the land has a shadow under it on the kit's own pixels; what is in
   the water or at the shore of a scene with liquid water stands part below the surface, with a wake and ripples
   (a swimmer all but its back, seen through the water); what is in the air has neither. A picture stood where the scene marks no place has no contact.

   A picture's value is a place in its colour list. Whole-number arithmetic only. */
import { showColours } from '@cf/art-compose';
import {
  FLORA_BASE, FLORA_SPAN, flattenScene, layShadow, layWaterline, sceneLighting, shadowColour, shadowShade, shadowWidth, standPicture, submergedColour, swimRows, wadeRows, wakeCells, waterSteps,
  type ComposedScene, type SceneKit, type SceneLight, type ScenePicture, type SceneRoute,
} from '@cf/art-scene';
import type { WeatherToken } from '@cf/domain-landing';
import { mulberry32 } from '@cf/domain-rand';
import type { SettlementEra } from './landing-model';
import { drawnBox, waterUnder } from './room';
import { stoodColours, type StoodKind, type StoodSetting } from './stood-light';

export type { StoodSetting };

/** A creature's or a plant's picture: its pixel values, the colour of each value by day (`table`), and the rim it is
 *  lit along when shown (the creature pictures' own three fields). */
export interface ColouredPicture {
  readonly buffer: { readonly w: number; readonly h: number; readonly pixels: Uint8Array };
  readonly table: readonly number[];
  readonly rim: { readonly colour: number; readonly percent: 0 | 50 | 75 };
}
/**
 * A picture stood in the scene: its lowest drawn row on `ground`, its middle drawn column on `x`. `setting` is where
 * it lives; left out, it is that of the scene's place at `x`, `ground` (a ground or a flora place is the land), and a
 * picture stood where the scene marks no place has none: it is drawn among the creatures on the ground.
 */
export interface Stood {
  readonly picture: ColouredPicture; readonly x: number; readonly ground: number; readonly mirrored: boolean; readonly kind: StoodKind;
  readonly setting?: StoodSetting;
  /** Its picture at rest: the shadow's width is measured from it, so a moving picture's shadow does not change with
   *  its pose. Left out, the picture shown is measured. */
  readonly rest?: ColouredPicture;
  /** What it is called in a `clip:` gap. */
  readonly name?: string;
}

export interface SceneLayers {
  readonly w: number;
  readonly h: number;
  /** The colour of each value of the three planes: the kit's, then the aurora's and the settlement's. */
  readonly colours: readonly number[];
  /** Everything behind the swimmers; the ground plane; the kit's frame. A 0 is see-through. */
  readonly behind: Uint16Array;
  readonly ground: Uint16Array;
  readonly frame: Uint16Array;
  /** The setting of each place of the scene a creature or a plant stands on, by `<column>,<row>`. */
  readonly settings: ReadonlyMap<string, StoodSetting>;
  /** How many of `colours` are the kit's own: the values below this are the kit's pixels. */
  readonly kitValues: number;
  /** The scene's band of liquid water (its rows, and the values of its ramp and its mixes); null where there is none, or it is ice or a dry bed. */
  readonly water: { readonly first: number; readonly last: number; readonly base: number; readonly mixes: number } | null;
  readonly gaps: readonly string[];
}
/** The kinds of place something of each setting stands on; where two kinds mark one pixel the later here is its setting. */
const SETTING_OF_PLACE = [['flora', 'land'], ['ground', 'land'], ['air', 'air'], ['water', 'water'], ['shore', 'shore']] as const;

const AURORA = 0;
const SETTLEMENT = 1;
const AURORA_COLOURS: readonly number[] = [0, 0x25545f, 0x2f7f78, 0x58b99a];
/** A settlement's four shades, dark to light, by the light: the lightest is its windows. */
const SETTLEMENT_COLOURS: Readonly<Record<SceneLight, readonly number[]>> = Object.freeze({
  day: [0, 0x3b3f4c, 0x676c7a, 0x9a9faa, 0xc9ccd2], dusk: [0, 0x33303f, 0x5b5263, 0x857686, 0xf2c36b],
  night: [0, 0x10131f, 0x1f2536, 0x33394e, 0xf2c36b], storm: [0, 0x2a2f3b, 0x4a505e, 0x717784, 0x9da2ad],
  snow: [0, 0x474c5a, 0x7a808e, 0xb3b8c3, 0xe6e9ee],
});

/** The aurora's height: it hangs in the upper half of the sky, its foot no lower than half way to the horizon. */
const AURORA_HEIGHT = 44;
/** A ribbon of light across the sky, `w` wide: three solid bands, light above dark, on a wandering edge of the world's own. */
function auroraPicture(w: number, seed: number): { w: number; h: number; pixels: Uint8Array } {
  const h = AURORA_HEIGHT;
  const pixels = new Uint8Array(w * h);
  const draw = mulberry32((seed ^ 0xa0a0) >>> 0);
  // A ribbon in columns four pixels wide: its upper edge wanders a step at a time, and each column trails a ray of its own length.
  const step = 4;
  let top = 4 + Math.floor(draw() * 8);
  for (let x = 0; x < w; x += step) {
    top = Math.max(0, Math.min(14, top + Math.floor(draw() * 5) - 2));
    const ray = 12 + Math.floor(draw() * 18);
    for (let y = top; y < Math.min(h, top + ray); y++) {
      const value = y - top < 3 ? 3 : y - top < 9 ? 2 : 1;
      for (let dx = 0; dx < step && x + dx < w; dx++) pixels[y * w + x + dx] = value;
    }
  }
  return { w, h, pixels };
}

/** A settlement of an era, in four shades: huts, a town of gabled houses, or towers and a dome. */
function settlementPicture(era: Exclude<SettlementEra, 'none'>, seed: number): { w: number; h: number; pixels: Uint8Array } {
  const [count, least, most, width] = era === 'iron' ? [4, 4, 6, 7] : era === 'town' ? [6, 6, 11, 6] : [5, 10, 22, 5];
  const w = count * (width + 2);
  const h = most + 3;
  const pixels = new Uint8Array(w * h);
  const draw = mulberry32((seed ^ 0xc171) >>> 0);
  for (let b = 0; b < count; b++) {
    const tall = least + Math.floor(draw() * (most - least + 1));
    const left = b * (width + 2) + 1;
    for (let y = h - tall; y < h; y++) {
      for (let x = left; x < left + width; x++) pixels[y * w + x] = x === left ? 1 : x === left + width - 1 ? 3 : 2;
    }
    // A roof a step wider than its walls, or a tower's cap; then a window to each floor.
    for (let x = left - 1; x <= left + width; x++) pixels[(h - tall - 1) * w + Math.max(0, Math.min(w - 1, x))] = 1;
    if (era !== 'iron') for (let x = left + 1; x < left + width - 1; x++) pixels[(h - tall - 2) * w + x] = 1;
    for (let y = h - tall + 2; y < h - 1; y += 3) pixels[y * w + left + (width >> 1)] = 4;
  }
  return { w, h, pixels };
}

/** A colour a part of the way to another: `percent` parts of `tint` in 100, each channel rounded half up. */
const mixed = (colour: number, tint: number, percent: number): number => [16, 8, 0].reduce((out, shift) => {
  const [a, b] = [(colour >>> shift) & 255, (tint >>> shift) & 255];
  return out | (Math.floor((a * (100 - percent) + b * percent + 50) / 100) << shift);
}, 0);

/**
 * The planes of a scene with what never moves drawn into them. `seed` is the world's; `aurora` and `era` are the
 * landing's; `tint` is the region's signature colour and its strength (`sceneTint`), washed over the kit's colours.
 */
export function sceneLayers(scene: ComposedScene, input: Readonly<{
  seed: number; light: SceneLight; aurora: boolean; era: SettlementEra; tint: { readonly colour: number; readonly percent: number } | null;
}>): SceneLayers {
  const { seed, light, aurora, era, tint } = input;
  const { w, h } = scene;
  const gaps: string[] = [];
  const cut = scene.steps.findIndex((step) => step.kind === 'insert' && step.name === 'swimmers');
  const behind = flattenScene({ ...scene, steps: scene.steps.slice(0, cut) }, (point, picture: ScenePicture) => {
    if (point === 'sky-bodies' && aurora && scene.horizon !== null) {
      standPicture(picture, auroraPicture(w, seed), { x: w >> 1, ground: Math.max(AURORA_HEIGHT, scene.horizon >> 1) }, AURORA);
    }
    if (point === 'midground' && era !== 'none') {
      const place = scene.slots.settlement[0];
      if (place === undefined) gaps.push('places:settlement');
      else standPicture(picture, settlementPicture(era, seed), place, SETTLEMENT);
    }
  }).pixels;
  const plane = (name: string): Uint16Array => {
    const step = scene.steps.find((one) => one.kind === 'plane' && one.name === name);
    return step?.kind === 'plane' ? step.buffer.pixels : new Uint16Array(w * h);
  };
  // The values of a stood drawing follow the kit's: 32 places for each.
  const kitCount = scene.colours.length;
  for (let i = 0; i < behind.length; i++) if (behind[i]! >= FLORA_BASE) behind[i] = kitCount + (behind[i]! - FLORA_BASE);
  const padded = (table: readonly number[]): number[] => Array.from({ length: FLORA_SPAN }, (_, i) => table[i] ?? 0);
  const kitColours = tint === null ? scene.colours : scene.colours.map((colour, i) => (i === 0 ? 0 : mixed(colour, tint.colour, tint.percent)));
  const settings = new Map<string, StoodSetting>();
  for (const [kind, setting] of SETTING_OF_PLACE) for (const place of scene.slots[kind] ?? []) settings.set(`${place.x},${place.ground}`, setting);
  const band = scene.steps.find((step) => step.kind === 'water');
  return {
    w, h, colours: [...kitColours, ...padded(AURORA_COLOURS), ...padded(SETTLEMENT_COLOURS[light])], behind, ground: plane('ground'), frame: plane('frame'), settings, kitValues: kitCount,
    water: band?.kind === 'water' ? { first: band.first, last: band.last, base: band.base, mixes: band.mixes } : null, gaps,
  };
}

/** How many marks fall of each weather, on a scene of 480 by 270: fewer on a smaller one. */
const FALLING: Readonly<Record<WeatherToken, { readonly count: number; readonly colour: number; readonly speed: number; readonly length: number; readonly lean: number }>> = Object.freeze({
  rain: { count: 110, colour: 0xb9cdf2, speed: 300, length: 5, lean: 1 },
  snow: { count: 80, colour: 0xffffff, speed: 34, length: 1, lean: 0 },
  dust: { count: 90, colour: 0xd9b98a, speed: 90, length: 4, lean: 4 },
  ash: { count: 60, colour: 0x8d8a86, speed: 22, length: 1, lean: 0 },
  haze: { count: 0, colour: 0, speed: 0, length: 0, lean: 0 },
});

/** Draws what falls at `ms` into `pixels` in the value `value`. */
function drawFalling(pixels: Uint16Array, w: number, h: number, token: WeatherToken, seed: number, ms: number, value: number): void {
  const fall = FALLING[token];
  const count = Math.floor(fall.count * w * h / (480 * 270));
  const draw = mulberry32((seed ^ 0xfa11) >>> 0);
  for (let i = 0; i < count; i++) {
    const x0 = Math.floor(draw() * w);
    const y0 = Math.floor(draw() * (h + fall.length));
    const speed = fall.speed + Math.floor(draw() * (fall.speed >> 1));
    const travel = Math.floor(speed * ms / 1000);
    const y = (y0 + travel) % (h + fall.length) - fall.length;
    // Snow and ash drift a pixel either way as they fall; rain and dust lean with the wind.
    const drift = fall.lean === 0 ? (Math.floor(travel / 12 + i) % 3) - 1 : Math.floor(travel * fall.lean / 4);
    for (let step = 0; step < fall.length; step++) {
      const py = fall.lean > 1 ? y : y + step;
      const px = (((x0 + drift + (fall.lean > 1 ? step : Math.floor(step * fall.lean / 4))) % w) + w) % w;
      if (py >= 0 && py < h) pixels[py * w + px] = value;
    }
    // Every third flake of snow is two pixels wide: a solid cluster.
    if (token === 'snow' && i % 3 === 0 && y >= 0 && y < h) pixels[y * w + ((((x0 + drift + 1) % w) + w) % w)] = value;
  }
}

/** What the painter is given of a landing's stood pictures, by route: on the deep and the reef the animals of the
 *  water go under the ground plane as `swimmers`, and the sea floor's own (animals and plants on the land's places)
 *  over it; everywhere else all are `stood`, and the painter finds each one's point by its setting. */
export function sceneCast(route: SceneRoute, all: readonly Stood[]): { readonly swimmers: readonly Stood[]; readonly stood: readonly Stood[] } {
  if (route !== 'reef' && route !== 'abyss') return { swimmers: [], stood: all };
  const swims = (one: Stood): boolean => one.kind === 'animal' && one.setting === 'water';
  return { swimmers: all.filter(swims), stood: all.filter((one) => !swims(one)) };
}

/** A scene's water as the planner reads it (`planResidents`): the band's rows, and where the ground plane covers it. Null with no liquid band. */
export function sceneWater(layers: SceneLayers): { readonly first: number; readonly last: number; readonly covered: (x: number, y: number) => boolean } | null {
  if (layers.water === null) return null;
  const { w, h, ground } = layers;
  return { first: layers.water.first, last: layers.water.last, covered: (x, y) => x >= 0 && x < w && y >= 0 && y < h && ground[y * w + x] !== 0 };
}

export interface SceneFrame {
  readonly w: number; readonly h: number; readonly pixels: Uint16Array; readonly colours: readonly number[];
  /** `clip:<name>` for each animal some drawn part of which fell outside the scene and was dropped, each once. */
  readonly gaps: readonly string[];
}

/**
 * One frame of a scene. `swimmers` are drawn under the ground plane, and with them each of `stood` whose setting is
 * the water or the shore; the rest of `stood` over the ground; `falling` is the weather falling, or null; then each
 * of `stood` whose setting is the air; then the kit's frame lies over them all. At each of those points `stood` is
 * drawn far to near, creatures and plants together: in the order of the rows they stand on, whatever order they are
 * given in; on one row the plants first, and two of a kind in the order given. (An IMPROVEMENT on the legacy order,
 * creatures then plants, by which a far plant was drawn over a near creature.) Every stood picture's colours pass
 * through `stoodColours` (the light of this kit, light and route,
 * and the scene's own colour for the picture's setting), and its rim is added after, unlit. `ms` moves what falls.
 *
 * Contact, by a picture's setting, with a kit: on the land a shadow is laid on the kit's pixels before the picture is
 * stood (never on water, never on another stood picture); at the shore of a scene with liquid water, on a place
 * inside the band, the picture's lower sixteenths stand below the place's row and are not drawn, but as a wake, and
 * the waterline is drawn at its sides; in the water there, a swimmer is IN it, as deep as the water under its place
 * allows (to the band's last row or the ground plane over it, whichever is first) and to its back at most: what
 * does not fit under shows above the place's row in its own colours, the waterline lies across it on the row
 * under, and below that the rest of it shows in its own colours through the water's (`submergedColour`); in the
 * air, and with no setting, nothing.
 *
 * The points by setting and the waterline are of a bank: a landing by the land or the island route. On the deep, the
 * reef and a deck (`route`, whatever kit stands in for theirs) the pictures are drawn as the legacy game orders
 * them, `swimmers` under the ground plane and `stood` over it under the weather, and nothing wades: there the
 * swimmer is under the water, not at its surface. On the deep and the reef what stands on the land's places is on
 * the SEA FLOOR: it has no shadow, takes the scene's colour as what is in the water does, and is seen through the
 * water as a swimmer under the surface is (`submergedColour`, with the mean of the route's water ramp).
 *
 * `shadows` are shadows laid by the same rule for what is stood on the land by another hand (a specimen drawn over
 * the frame at a scale of its own): each on its place, `across` columns wide, on the kit's pixels over the ground.
 */
export function paintScene(layers: SceneLayers, kit: SceneKit | null, light: SceneLight, route: SceneRoute, input: Readonly<{
  swimmers: readonly Stood[]; stood: readonly Stood[]; falling: WeatherToken | null; seed: number; ms: number;
  shadows?: readonly { readonly x: number; readonly ground: number; readonly across: number }[];
}>): SceneFrame {
  const { w, h } = layers;
  const pixels = Uint16Array.from(layers.behind);
  const colours = [...layers.colours];
  const places = new Map<number, number>();
  const clipped = new Set<string>();
  const banked = route === 'land' || route === 'island';
  const deep = route === 'reef' || route === 'abyss';
  // The water's own colour on the deep and the reef: the mean of the route's water ramp in this light; null where the kit names none.
  const sea = deep && kit !== null ? sceneLighting(kit, light, route).means.water : null;
  const settingOf = (one: Stood): StoodSetting | null => one.setting ?? layers.settings.get(`${one.x},${one.ground}`) ?? null;

  // The water: the values of the band, and of the route's water ramp wherever the kit draws in it (a puddle on the bank).
  const band = layers.water === null ? null : { ...layers.water, steps: waterSteps(layers.water.base, layers.water.mixes) };
  const waterRamp = kit === null ? -1 : kit.ramps.findIndex((ramp) => ramp.name === (kit.routes.find((r) => r.route === route) ?? kit.routes[0])?.water?.ramp);
  const isWater = (value: number): boolean => (waterRamp >= 0 && value >= 1 + 4 * waterRamp && value < 5 + 4 * waterRamp) || (band !== null && band.steps.isWater(value));
  // The shadow: a kit pixel in shadow is a colour of its own, half or whole, added to the frame's colours when first met.
  const shade = kit === null ? null : shadowShade(kit, route, layers.colours);
  const shadows = new Map<number, number>();
  /** For a shadow's value: the kit value under it, and whether it is whole. */
  const under = new Map<number, readonly [number, boolean]>();
  const shadowed = (value: number, whole: boolean): number => {
    const held = under.get(value);
    if (held !== undefined) return whole && !held[1] ? shadowed(held[0], true) : value; // a whole shadow over a half one is whole
    // A frame's values end at 65535: past it a pixel is left unshaded.
    if (shade === null || value <= 0 || value >= layers.kitValues || isWater(value) || colours.length > 0xffff) return value;
    const key = value * 2 + (whole ? 1 : 0);
    let place = shadows.get(key);
    if (place === undefined) {
      place = colours.length;
      shadows.set(key, place);
      under.set(place, [value, whole]);
      colours.push(shadowColour(colours[value]!, shade, whole));
    }
    return place;
  };

  const covered = (x: number, y: number): boolean => x >= 0 && x < w && y >= 0 && y < h && layers.ground[y * w + x] !== 0;
  const stand = (one: Stood): void => {
    const picture = one.picture.buffer;
    const setting = kit === null ? null : settingOf(one);
    // On the sea floor (a ground or a flora place of the deep or the reef) a picture is seen against the water, and through it.
    const seabed = deep && setting === 'land';
    // A picture on no place of the scene is coloured as on the land.
    const shown = showColours(picture, stoodColours(kit, light, route, one.picture.table, one.kind, seabed ? 'water' : setting ?? 'land'), one.picture.rim);
    const { x0, x1, y0, y1 } = drawnBox(picture);
    if (x1 < 0) return;
    const middle = (x0 + x1) >> 1;
    const column = (px: number): number => one.x + (one.mirrored ? middle - px : px - middle);
    if (setting === 'land' && !seabed) {
      const rest = drawnBox((one.rest ?? one.picture).buffer);
      if (rest.x1 >= 0) layShadow(pixels, w, h, one, shadowWidth(rest.x1 - rest.x0 + 1, one.kind), input.seed, shadowed);
    }
    // In the water: the rows below the surface, which is the place's row.
    const wet = banked && band !== null && (setting === 'water' || setting === 'shore') && one.ground >= band.first && one.ground <= band.last ? band : null;
    // A swimmer sits as deep as the water under its own column allows: to the band's last row or the ground plane there.
    const [left, right] = [column(one.mirrored ? x1 : x0), column(one.mirrored ? x0 : x1)];
    const tall = y1 - y0 + 1;
    const wade = wet === null ? 0 : setting === 'water' ? swimRows(tall, waterUnder({ last: wet.last, covered }, one, tall)) : wadeRows(tall, 'shore');
    const swims = wet !== null && setting === 'water';
    const wake = wet === null || swims ? null : wakeCells(w, one, input.seed);
    // An animal cut by the scene's edge: said, for the planner stands none where it does not fit (`room.ts`). A plant
    // at the frame's side is framing, as it always was.
    const top = y0 + one.ground + wade - y1;
    if (one.kind === 'animal' && (left < 0 || right >= w || top < 0 || one.ground + (swims ? wade : 0) >= h)) clipped.add(`clip:${one.name ?? 'unnamed'}`);
    for (let py = y0; py <= y1; py++) {
      const y = py + one.ground + wade - y1;
      if (y < 0 || y >= h) continue;
      for (let px = x0; px <= x1; px++) {
        const x = column(px);
        if ((picture.pixels[py * picture.w + px] ?? 0) === 0 || x < 0 || x >= w) continue;
        const i = y * w + x;
        let colour = shown[py * picture.w + px]!;
        if (seabed && sea !== null) colour = submergedColour(colour, sea);
        if (wet !== null && y > one.ground) {
          if (y > wet.last || !wet.steps.isWater(pixels[i]!)) continue;
          if (!swims) {
            if (wake!(x, y - one.ground)) pixels[i] = wet.steps.darker.get(pixels[i]!) ?? pixels[i]!;
            continue;
          }
          // A swimmer under the surface: the row under it is the waterline's; below, its own colour through the
          // water's there, a step darker as under a wake.
          if (y === one.ground + 1) continue;
          colour = submergedColour(colour, colours[wet.steps.darker.get(pixels[i]!) ?? pixels[i]!]!);
        }
        let place = places.get(colour);
        if (place === undefined) {
          place = colours.length;
          places.set(colour, place);
          colours.push(colour);
        }
        pixels[i] = place;
      }
    }
    if (wet !== null) {
      // Where the body meets the surface: the drawn columns of the picture's row on the line.
      const py = y1 - wade;
      let [from, to] = [w, -1];
      for (let px = x0; px <= x1; px++) {
        if ((picture.pixels[py * picture.w + px] ?? 0) === 0) continue;
        from = Math.min(from, column(px));
        to = Math.max(to, column(px));
      }
      if (to >= 0) layWaterline(pixels, w, h, one, one.ground, from, to, wet.last, wet.steps, input.seed);
    }
  };
  const lay = (plane: Uint16Array): void => { for (let i = 0; i < plane.length; i++) if (plane[i] !== 0) pixels[i] = plane[i]!; };
  const inWater = (one: Stood): boolean => { const setting = settingOf(one); return banked && (setting === 'water' || setting === 'shore'); };
  const flying = (one: Stood): boolean => banked && settingOf(one) === 'air';
  // Far to near, animals and plants together: by the row each stands on; on one row plants first, then the order given.
  const stood = input.stood.map((one, i) => ({ one, i })).sort((a, b) => a.one.ground - b.one.ground || Number(a.one.kind === 'animal') - Number(b.one.kind === 'animal') || a.i - b.i).map(({ one }) => one);
  for (const one of input.swimmers) stand(one);
  for (const one of stood) if (inWater(one)) stand(one);
  lay(layers.ground);
  for (const shadow of input.shadows ?? []) if (kit !== null) layShadow(pixels, w, h, shadow, shadow.across, input.seed, shadowed);
  for (const one of stood) if (!inWater(one) && !flying(one)) stand(one);
  if (input.falling !== null && FALLING[input.falling].count > 0) {
    colours.push(FALLING[input.falling].colour);
    drawFalling(pixels, w, h, input.falling, input.seed, input.ms, colours.length - 1);
  }
  for (const one of stood) if (flying(one)) stand(one);
  lay(layers.frame);
  return { w, h, pixels, colours, gaps: [...clipped] };
}
