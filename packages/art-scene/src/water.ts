/*
 * The water band of a scene: a calm body with a broken reflection of what stands over it. Nothing above the band is
 * copied into it. The body is three flat tones, light at the far bank and darker toward the viewer, each tone's edge
 * broken into long dashes. Under a mass (what the middle plane or anything after it drew) lies a flat darker reach,
 * as long as a third of the mass above it, with a tongued lower edge, crossed by ripple lines. Over both lie dark and
 * light ripple dashes, and a few glints near the far bank. What is drawn after the band (a swimmer, the ground) has
 * no reflection.
 *
 * The band is laid out on the kit's canvas, not on the cut: every mark is placed by its canvas column, so the wide cut
 * and the tall cut of one world show the same water where they overlap. (A reflection is measured from the masses
 * the cut shows, so within five columns of a cut's side, or under a mass that reaches the cut's top, the two may differ.)
 *
 * Every seeded choice comes from a stream of the scene's own (the world's seed, the region, a name, the renderer's
 * version); each kind of mark has its own stream, so one does not move another. Whole-number arithmetic only.
 */
import { pick } from '@cf/art-recipe';
import { sceneStream } from './pick';
import { SCENE_WIDTH } from './types';

/** The colours a band is shown in beside its ramp's four: mixes of neighbouring shades, in this order. */
export const WATER_MIXES = 4;
/** Source rows of a mass to one row of its reflection. */
const SQUASH = 3;
/** The most rows a reflection reaches into the band. */
const REACH = 22;
/** The rows at the reflection's lower edge that are tongues. */
const TONGUE = 6;
/** Columns that share one reflection length: stepped clusters, never a tooth one pixel wide. */
const BLOCK = 4;

export interface WaterBand {
  /** The band's first and last row in the picture; rows outside the picture are passed over. */
  readonly first: number;
  readonly last: number;
  /** The canvas column of the picture's first column. */
  readonly left: number;
  /** The pixel value of the water ramp's darkest shade; the next three are its lighter ones. */
  readonly base: number;
  /** The pixel value of the first of the band's WATER_MIXES mixed colours. */
  readonly mixes: number;
  readonly worldSeed: number;
  readonly regionKey: string;
}

/** `parts` parts in four of colour `b` in colour `a`, each channel rounded half up. */
const mix4 = (a: number, b: number, parts: number): number => [16, 8, 0].reduce((out, shift) =>
  out | (((((a >>> shift) & 255) * (4 - parts) + ((b >>> shift) & 255) * parts + 2) >> 2) << shift), 0);

/**
 * The band's mixed colours from its ramp's four, dark to light: shades 0 and 1 half and half; 1 and 2 half and
 * half; 1 with a quarter of 0; 2 with a quarter of 3 (the soft end of a glint).
 */
export function waterMixes(ramp: readonly number[]): number[] {
  const [s0, s1, s2, s3] = [ramp[0] ?? 0, ramp[1] ?? 0, ramp[2] ?? 0, ramp[3] ?? 0];
  return [mix4(s0, s1, 2), mix4(s1, s2, 2), mix4(s1, s0, 1), mix4(s2, s3, 1)];
}

/** A band's steps of tone: what a water pixel becomes a step darker and a step lighter, and which values are the band's. */
export interface WaterSteps {
  readonly darker: ReadonlyMap<number, number>;
  readonly lighter: ReadonlyMap<number, number>;
  /** Whether a pixel value is one of the band's eight: its ramp's four and its four mixes. */
  isWater(value: number): boolean;
}
/** The steps of a band: `base` is the value of its ramp's darkest shade, `mixes` of the first of its mixed colours. */
export function waterSteps(base: number, mixes: number): WaterSteps {
  const [s1, s2] = [base + 1, base + 2];
  const [h01, h12, q01] = [mixes, mixes + 1, mixes + 2];
  return {
    darker: new Map([[s2, s1], [h12, q01], [s1, h01], [q01, h01]]),
    lighter: new Map([[s1, h12], [h12, s2], [q01, h12], [h01, s1]]),
    isWater: (value) => (value >= base && value < base + 4) || (value >= mixes && value < mixes + WATER_MIXES),
  };
}

/**
 * Dashes along one row of the canvas: the row is cut into cells `cell` wide, the cut moved left by a seeded amount; a cell
 * holds a dash `percent` times in 100; the dash is `min` to `min + span - 1` long (the cell at most) and starts at a
 * seeded column of its cell. One dash a cell, so dashes never make a mesh. `put` is called for each pixel of a dash
 * with its column, its place in the dash and the dash's length.
 */
function dashes(draws: () => number, cell: number, min: number, span: number, percent: number, put: (x: number, k: number, length: number) => void): void {
  for (let x0 = -pick(draws, cell); x0 < SCENE_WIDTH; x0 += cell) {
    const held = pick(draws, 100) < percent;
    const length = Math.min(cell, min + pick(draws, span));
    const start = x0 + pick(draws, cell - length + 1);
    if (!held) continue;
    for (let x = Math.max(0, start); x < start + length && x < SCENE_WIDTH; x++) put(x, x - start, length);
  }
}

/**
 * Paints the band into `pixels` (`w` by `h`, row-major). `mass` holds 1 for each pixel a mass drew: the reflection
 * under a column is as long as a third of the unbroken run of mass straight above the band there.
 */
export function paintWater(pixels: Uint16Array, mass: Uint8Array, w: number, h: number, band: WaterBand): void {
  const { first, left, base, mixes } = band;
  const rows = band.last - first + 1;
  const [s1, s2, s3] = [base + 1, base + 2, base + 3];
  const [h01, h12, q01, q23] = [mixes, mixes + 1, mixes + 2, mixes + 3];
  const stream = (name: string): (() => number) => sceneStream(band.worldSeed, band.regionKey, `water:${name}`);
  /** Dashes on band row `d`, counted from the far bank; `put` is given the pixel's place in `pixels`. A row outside the picture draws its numbers and paints nothing. */
  const row = (draws: () => number, d: number, cell: number, min: number, span: number, percent: number, put: (i: number, k: number, length: number) => void): void => {
    const y = first + d;
    const shown = d >= 0 && d < rows && y >= 0 && y < h;
    dashes(draws, cell, min, span, percent, (x, k, length) => { if (shown && x >= left && x < left + w) put(y * w + x - left, k, length); });
  };
  const change = (map: ReadonlyMap<number, number>) => (i: number): void => { pixels[i] = map.get(pixels[i]!) ?? pixels[i]!; };

  // The body: a tone a row, in three steps; a step starts at its 64ths of the band.
  const tones: readonly (readonly [number, number])[] = [[0, s2], [18, h12], [32, s1]];
  const starts = tones.map(([at]) => (at * rows) >> 6);
  for (let d = 0; d < rows; d++) {
    const y = first + d;
    if (y < 0 || y >= h) continue;
    let tone = s2;
    for (let k = 0; k < tones.length; k++) if (d >= starts[k]!) tone = tones[k]![1];
    pixels.fill(tone, y * w, (y + 1) * w);
  }
  // Each step's edge is broken: dashes of the lower tone on the two rows above it, of the upper on it and the row below.
  const edges = stream('body');
  for (let k = 1; k < tones.length; k++) {
    const edge = starts[k]!;
    const [upper, lower] = [tones[k - 1]![1], tones[k]![1]];
    row(edges, edge - 2, 40, 6, 12, 30, (i) => { pixels[i] = lower; });
    row(edges, edge - 1, 28, 8, 14, 60, (i) => { pixels[i] = lower; });
    row(edges, edge, 28, 8, 14, 45, (i) => { pixels[i] = upper; });
    row(edges, edge + 1, 40, 6, 12, 20, (i) => { pixels[i] = upper; });
  }

  // The reflection's length under each column: a third of the mass straight above, the longest of each block of columns.
  const length = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    // One row of reflection for each SQUASH rows of mass, REACH at most: no more of the mass is read.
    let n = 0;
    for (let y = first - 1; y >= 0 && y < h && n < REACH * SQUASH && mass[y * w + x] === 1; y--) n++;
    let reach = 0;
    for (let counted = SQUASH; counted <= n; counted += SQUASH) reach++;
    length[x] = reach;
  }
  for (let x0 = -(left % BLOCK); x0 < w; x0 += BLOCK) {
    const [from, to] = [Math.max(0, x0), Math.min(w, x0 + BLOCK)];
    let most = 0;
    for (let x = from; x < to; x++) most = Math.max(most, length[x]!);
    length.fill(most, from, to);
  }
  // Its lower edge is tongues: TONGUE rows come off every length, and each cell of columns gives back a tongue of
  // 0 to TONGUE rows that narrows two columns a side with each row. A cell is an even number of columns wide, so a
  // tongue's tip is two columns and every step of the edge falls on an even column.
  const tongues = stream('tongues');
  for (let x0 = -left; x0 < SCENE_WIDTH - left;) {
    const wide = 12 + 2 * pick(tongues, 5);
    const tongue = pick(tongues, TONGUE + 1);
    for (let x = Math.max(0, x0); x < x0 + wide && x < w; x++) {
      const solid = Math.max(0, length[x]! - TONGUE);
      length[x] = solid === 0 ? 0 : solid + Math.min(tongue, Math.min(x - x0, x0 + wide - 1 - x) >> 1);
    }
    x0 += wide;
  }
  // A reflected pixel is a step and a half darker than the body there, in one flat tone. An odd row reads its column
  // one or two pixels to a side; one row in four from the third is a ripple line, which keeps the reflection in dashes only.
  const deeper = new Map([[s2, q01], [h12, h01], [s1, h01]]);
  const wobble = stream('reflection');
  const lines = stream('lines');
  const keep = new Uint8Array(w);
  for (let d = 0; d < REACH && d < rows; d++) {
    const [far, side, line] = [pick(wobble, 2), pick(wobble, 2), pick(wobble, 4)];
    const shift = (d & 1) === 0 ? 0 : (1 + far) * (side === 0 ? 1 : -1);
    const broken = d >= 2 && line === 0;
    keep.fill(broken ? 0 : 1);
    if (broken) dashes(lines, 24, 6, 14, 45, (x) => { if (x >= left && x < left + w) keep[x - left] = 1; });
    const y = first + d;
    if (y < 0 || y >= h) continue;
    for (let x = 0; x < w; x++) {
      if (keep[x] === 0 || length[Math.min(w - 1, Math.max(0, x + shift))]! <= d) continue;
      pixels[y * w + x] = deeper.get(pixels[y * w + x]!) ?? pixels[y * w + x]!;
    }
  }

  // Ripples: dashes a step darker, then a step lighter, than what they lie on; short and close far off, long and sparse near.
  const steps = waterSteps(base, mixes);
  const darker = change(steps.darker);
  const dark = stream('dark');
  for (let d = 1; d < rows; d++) row(dark, d, 24 + (d >> 1), 3 + (d >> 3), 4 + (d >> 2), 16, darker);
  const lighter = change(steps.lighter);
  const light = stream('light');
  for (let d = 4; d < rows; d++) row(light, d, 30 + (d >> 1), 4 + (d >> 3), 5 + (d >> 2), 18, lighter);
  // Glints near the far bank: the ramp's lightest colour, with a softer pixel at each end.
  const glints = stream('glints');
  for (let d = 2; d < (rows * 2) >> 3; d++) row(glints, d, 56, 3, 4, 9, (i, k, n) => { pixels[i] = k === 0 || k === n - 1 ? q23 : s3; });
}
