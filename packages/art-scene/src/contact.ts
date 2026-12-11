/*
 * Contact: what joins a picture stood in a scene to the place it stands on. Under what stands on the ground lies a
 * shadow on the kit's own pixels; what is at the shore stands part below the surface, with a broken wake under the
 * line and ripples at its sides; what is of the water alone is in it, its back above the surface and the rest seen
 * through the water. What is in the air has none of these.
 *
 * A stood picture keeps its pixels: contact changes only the scene's pixels round it, and how many of the picture's
 * lower rows are drawn. The game draws its pictures itself (it mirrors them and gives each colour a place of its
 * own), so these are the measures and the marks, and the caller says what a marked pixel becomes.
 *
 * Every seeded choice comes from a stream of the place's own (the world's seed, the place, the mark, the renderer's
 * version): the same on every device, and one place's marks never move another's. Whole-number arithmetic only.
 *
 * An improvement on the legacy game, whose sprites end in a clean bottom edge with nothing under them (Dakk's rule B
 * of 2026-12-05, from the blend proof).
 */
import { artStream, pick } from '@cf/art-recipe';
import { SCENE_RENDERER_VERSION } from './pick';
import type { StoodKind } from './light';
import type { SceneKit, SceneRoute } from './types';
import type { WaterSteps } from './water';

export interface ContactPlace { readonly x: number; readonly ground: number }

/** The stream of one mark at one place of one world. */
const contactStream = (worldSeed: number, place: ContactPlace, mark: string): (() => number) =>
  artStream(`scene\u0000${String(worldSeed)}\u0000contact`, `${mark}:${String(place.x)},${String(place.ground)}`, SCENE_RENDERER_VERSION);

/** Sixteenths of a picture's drawn height that stand below the water's surface for a creature of both the ground and the water, at the shore. */
export const WADE_SIXTEENTHS = Object.freeze({ shore: 6 });
/** The fewest rows of its back a swimmer shows above the surface. */
const BACK_ROWS_LEAST = 2;
/** The rows of a swimmer's back that show above the surface: the top eighth of its drawn height, two rows at least (a picture shorter than that, all of it). */
export const backRows = (drawnHeight: number): number => Math.min(drawnHeight, Math.max(BACK_ROWS_LEAST, drawnHeight >> 3));
/**
 * The rows of a picture `drawnHeight` rows tall that stand below the surface. A creature of the water only is IN the
 * water: all of it but its back. One at the shore wades.
 */
export const wadeRows = (drawnHeight: number, setting: 'water' | 'shore'): number =>
  (setting === 'water' ? drawnHeight - backRows(drawnHeight) : (drawnHeight * WADE_SIXTEENTHS.shore) >> 4);

/**
 * The rows of a swimmer `drawnHeight` rows tall that are under the surface where `waterUnder` rows of water lie under
 * its place: all but its back where the water is deep enough, else as many as the water holds. It is never drawn
 * below the water; what does not fit under shows above the surface.
 */
export const swimRows = (drawnHeight: number, waterUnder: number): number => Math.max(0, Math.min(wadeRows(drawnHeight, 'water'), waterUnder));
/** Whether a swimmer with `sunk` of its `drawnHeight` rows under the surface is in the water: a third of it at least. */
export const inTheWater = (drawnHeight: number, sunk: number): boolean => sunk * 3 >= drawnHeight;

/**
 * A colour seen under the water: half its own and half the water's there, each channel rounded half up (the half and
 * half of the band's own mixed tones). `water` is the colour of the water at that pixel as the wake shows it, a step
 * darker: so what is under water is tinted and darkened by the water it is in, row by row, and no colour is made up.
 */
export function submergedColour(colour: number, water: number): number {
  return [16, 8, 0].reduce((out, shift) => out | (((((colour >>> shift) & 255) + ((water >>> shift) & 255)) * 2 + 2) >> 2) << shift, 0);
}

/** How wide a shadow is for a picture `drawnWidth` columns wide: three quarters for an animal, five eighths for a plant. */
export const shadowWidth = (drawnWidth: number, kind: StoodKind): number => (kind === 'plant' ? (drawnWidth * 5) >> 3 : (drawnWidth * 3) >> 2);

/** A shadow's rows: the row from the place's own, the columns cut from each end, and whether it is whole or half. */
export const SHADOW_ROWS: readonly (readonly [number, number, boolean])[] = [[-1, 5, false], [0, 0, true], [1, 1, true], [2, 3, false], [3, 8, false]];
/** Each end of each row of a shadow is moved in by 0 to this many columns less one, seeded: no two shadows are one stamp. */
const SHADOW_FRAY = 3;
/** Parts in four of the shade in a pixel of a whole shadow, and of a half one. */
const SHADOW_PARTS = Object.freeze({ whole: 3, half: 2 });

/**
 * The shade a scene's shadows are mixed toward: the darkest colour the route's ground is drawn in (its water ramp
 * apart), every channel halved. `colours` is the scene's own table, the colour of each kit pixel value as shown
 * (`ComposedScene.colours`, or that table washed by the game). Null when the kit names no ground ramp.
 */
export function shadowShade(kit: SceneKit, route: SceneRoute | undefined, colours: readonly number[]): number | null {
  const from = kit.routes.find((r) => r.route === route) ?? kit.routes[0];
  const water = from?.water?.ramp;
  const names = (from?.layers.find((layer) => layer.name === 'ground')?.ramps ?? []).filter((name) => name !== water);
  let darkest: number | null = null;
  let least = 0;
  for (const name of names) {
    const ramp = kit.ramps.findIndex((one) => one.name === name);
    if (ramp < 0) continue;
    for (let shade = 0; shade < 4; shade++) {
      const c = colours[1 + 4 * ramp + shade];
      if (c === undefined) continue;
      const y = (77 * ((c >>> 16) & 255) + 150 * ((c >>> 8) & 255) + 29 * (c & 255)) >> 8;
      if (darkest === null || y < least) { darkest = c; least = y; } // the first found wins a tie
    }
  }
  return darkest === null ? null : (((darkest >>> 16) & 255) >> 1) << 16 | (((darkest >>> 8) & 255) >> 1) << 8 | ((darkest & 255) >> 1);
}

/** A colour in shadow: three parts in four of the shade in a whole shadow, two in a half one, each channel rounded half up. */
export function shadowColour(colour: number, shade: number, whole: boolean): number {
  const parts = whole ? SHADOW_PARTS.whole : SHADOW_PARTS.half;
  return [16, 8, 0].reduce((out, shift) => out | (((((colour >>> shift) & 255) * (4 - parts) + ((shade >>> shift) & 255) * parts + 2) >> 2) << shift), 0);
}

/**
 * Lays the shadow of what stands on `place` into `pixels` (`w` by `h`, row-major): a flat lozenge `across` columns
 * wide on the place's row, a row above it and three below, starting two columns right of centred. For each pixel in
 * it `shaded` is asked what the pixel's value becomes in a whole or a half shadow; it answers the value unchanged
 * for what takes no shadow (water, another stood picture). Lay it before the picture is stood.
 */
export function layShadow(pixels: Uint16Array, w: number, h: number, place: ContactPlace, across: number, worldSeed: number, shaded: (value: number, whole: boolean) => number): void {
  const draws = contactStream(worldSeed, place, 'shadow');
  const left = place.x - (across >> 1) + 2;
  for (const [dy, cut, whole] of SHADOW_ROWS) {
    const [from, to] = [left + cut + pick(draws, SHADOW_FRAY), left + across - cut - pick(draws, SHADOW_FRAY)];
    const y = place.ground + dy;
    if (y < 0 || y >= h) continue;
    for (let x = Math.max(0, from); x < to && x < w; x++) pixels[y * w + x] = shaded(pixels[y * w + x]!, whole);
  }
}

/** The rows under the surface a body shows through as a wake. */
export const WAKE_ROWS = 3;
/** A wake is kept in cells this many columns wide, moved two columns a row; the cells kept in 100, by row. */
const WAKE_CELL = 5;
const WAKE_KEPT = [73, 51, 29] as const;

/**
 * Where the wake of a body in the water at `place` is drawn, in a picture `w` wide: `kept(x, below)` for column `x`
 * of the row `below` (1 to WAKE_ROWS) under the surface. The cells are laid out on the picture, not on the body, so
 * a body that moves keeps the same wake where it still is.
 */
export function wakeCells(w: number, place: ContactPlace, worldSeed: number): (x: number, below: number) => boolean {
  const draws = contactStream(worldSeed, place, 'wake');
  const rows = WAKE_KEPT.map((percent, k) => {
    const row = new Uint8Array(w);
    // Row `below` is cut into cells from two columns left of the row above it.
    for (let start = -2 * (k + 1); start < w; start += WAKE_CELL) {
      const kept = pick(draws, 100) < percent;
      if (kept && start + WAKE_CELL > 0) row.fill(1, Math.max(0, start), Math.min(w, start + WAKE_CELL));
    }
    return row;
  });
  return (x, below) => below >= 1 && below <= WAKE_ROWS && x >= 0 && x < w && rows[below - 1]![x] === 1;
}

/**
 * Draws the waterline of a body that meets the surface on row `line` between columns `left` and `right`: the water a
 * step lighter for 4 to 7 columns (seeded) out from each side; two rows below, a second light dash set further out;
 * one row below, under the body, a step darker but for one column in eight. Only water is changed (`steps`), and no
 * row past `last`, the band's own.
 */
export function layWaterline(pixels: Uint16Array, w: number, h: number, place: ContactPlace, line: number, left: number, right: number, last: number, steps: WaterSteps, worldSeed: number): void {
  const out = 4 + pick(contactStream(worldSeed, place, 'waterline'), 4);
  const change = (x: number, y: number, to: ReadonlyMap<number, number>): void => {
    if (x < 0 || x >= w || y < 0 || y >= h || y > last) return;
    const v = pixels[y * w + x]!;
    if (steps.isWater(v)) pixels[y * w + x] = to.get(v) ?? v;
  };
  for (let x = left - out; x < left; x++) change(x, line, steps.lighter);
  for (let x = right + 1; x <= right + out + 1; x++) change(x, line, steps.lighter);
  for (let x = left - out - 3; x < left - 2; x++) change(x, line + 2, steps.lighter);
  for (let x = right + 3; x <= right + out + 3; x++) change(x, line + 2, steps.lighter);
  for (let x = left + 2; x <= right - 2; x++) if ((x & 7) !== 3) change(x, line + 1, steps.darker);
}
