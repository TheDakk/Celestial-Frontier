/* The Atlas's chart: every charted place of a lens plotted across the universe, clustered by its galaxy.

   LEGACY celestial-frontier.html, v1.8.9, `_paintAtlasChart` 14428-14514 and its press 14590-14600:
   - the chart is as wide as the Atlas less 26, at least 240, and 0.94 as tall (14431);
   - places are grouped by their galaxy's position to a tenth (14458); a row with no galaxy is left out;
   - the chart fits the groups and the galaxy in view, across at least 24 units, 44 from each edge (14464-14473);
   - in a group the first place sits on the middle and the rest ring it by the golden angle (14495);
   - a place is a light in the colour of its kind, larger when it is home, ringed when a favourite (14497-14502);
   - home is named above its light, and favourites while fewer than seven places are named (14503-14509), in the
     order drawn;
   - the galaxy in view is a crosshair marked "you", under the lights (14476-14484);
   - the same 140 stars every time, from one fixed seed (14439, 14450-14453);
   - a press travels to the nearest light within 16 (14597-14598).

   The picture is drawn in whole pixels, two screen pixels each, with solid colours: the legacy game's soft glows
   and its three faint colour washes are the art layer, drawn here as stepped discs and left out. The fixed star
   field skips the nine random values the washes took, so its stars stand where the legacy game's do. */
import { mulberry32 } from '@cf/domain-rand';
import { cos, sin } from '@cf/domain-rand/exact-maths';
import type { AtlasRow } from './entries';

/** Screen pixels to one pixel of the picture. */
export const ATLAS_CHART_PIXEL = 2;
/** A press reaches a light this near, in screen pixels. */
const ATLAS_CHART_PICK = 16;
const ATLAS_CHART_EMPTY = 'Nothing charted with a mapped location yet.';
const STAR_SEED = 777001;
const GOLDEN = 2.399963;
/** A favourite is named while fewer places than this are named, home among them. */
const LABELLED_PLACES = 7;

/** The colours of the chart, by their number in a picture; 0 is clear. */
export const ATLAS_CHART_COLOURS: readonly number[] = Object.freeze([
  0, 0x04050c, 0x2a3048, 0x565e80, 0x9aa2c4, 0x141a3a, 0x4a5066,
  0x7fe6a0, 0xffd96a, 0x9fb6d6, 0xbfe8ff, 0xc8b28a, 0xcdbcff, 0xcfd6f2, 0xf0cf8a,
]);
const SPACE = 1, STAR_DIM = 2, STAR_MID = 3, STAR_LIT = 4, HALO = 5, CROSS = 6, HOME_WORDS = 14;
/** The colour of a place by the first letter of its id: world, star, moon, comet, belt, galaxy, radio galaxy. */
const KIND: Readonly<Record<string, number>> = Object.freeze({ p: 7, s: 8, m: 9, c: 10, b: 11, g: 12, r: 12 });
const OTHER = 13;

export interface AtlasChartLight {
  readonly id: string;
  /** Screen pixels from the chart's corner. */
  readonly x: number;
  readonly y: number;
  readonly colour: number;
  readonly home: boolean;
  readonly fav: boolean;
  /** The words above the light; null for a light with none. */
  readonly label: string | null;
}
export interface AtlasChart {
  /** Screen pixels. */
  readonly w: number;
  readonly h: number;
  readonly lights: readonly AtlasChartLight[];
  /** One per galaxy with a charted place: its middle and how wide its glow is. */
  readonly halos: readonly Readonly<{ x: number; y: number; r: number }>[];
  readonly here: Readonly<{ x: number; y: number }> | null;
}

/** The chart of these rows in an Atlas `width` wide, with the galaxy in view at `here`. */
export function atlasChart(rows: readonly AtlasRow[], width: number, here: Readonly<{ x: number; y: number }> | null): AtlasChart {
  const w = Math.max(240, Math.round(width) - 26);
  const h = Math.round(w * 0.94);
  const groups = new Map<string, { x: number; y: number; rows: AtlasRow[] }>();
  for (const row of rows) {
    if (row.place === null) continue;
    const { x, y } = row.place.gal;
    const key = `${Math.round(x * 10)}|${Math.round(y * 10)}`;
    const group = groups.get(key) ?? { x, y, rows: [] };
    groups.set(key, group);
    group.rows.push(row);
  }
  if (groups.size === 0) return Object.freeze({ w, h, lights: Object.freeze([]), halos: Object.freeze([]), here: null });
  const xs = [...groups.values()].map((group) => group.x).concat(here === null ? [] : [here.x]);
  const ys = [...groups.values()].map((group) => group.y).concat(here === null ? [] : [here.y]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = (Math.min(w, h) - 44 * 2) / Math.max(maxX - minX, maxY - minY, 24);
  const at = (x: number, y: number): { x: number; y: number } =>
    ({ x: x * scale + (w - (maxX - minX) * scale) / 2 - minX * scale, y: y * scale + (h - (maxY - minY) * scale) / 2 - minY * scale });
  const lights: AtlasChartLight[] = [];
  const halos: Array<{ x: number; y: number; r: number }> = [];
  let labelled = 0;
  for (const group of groups.values()) {
    const base = at(group.x, group.y);
    halos.push({ ...base, r: 14 + 4 * Math.sqrt(group.rows.length) });
    group.rows.forEach((row, i) => {
      const radius = i === 0 ? 0 : 9 + ((i * 7) % 3) * 2.4;
      let label: string | null = null;
      if (row.home) label = `⌂ ${row.title.slice(0, 14)}`;
      else if (row.fav && labelled < LABELLED_PLACES) label = `★ ${row.title.slice(0, 12)}`;
      if (label !== null) labelled += 1;
      lights.push(Object.freeze({
        id: row.id, x: base.x + cos(i * GOLDEN) * radius, y: base.y + sin(i * GOLDEN) * radius,
        colour: KIND[row.id[0] ?? ''] ?? OTHER, home: row.home, fav: row.fav, label,
      }));
    });
  }
  return Object.freeze({ w, h, lights: Object.freeze(lights), halos: Object.freeze(halos), here: here === null ? null : Object.freeze(at(here.x, here.y)) });
}

/** The light a press at this point of the chart travels to: the nearest within reach, or null. */
export function atlasChartPick(chart: AtlasChart, x: number, y: number): string | null {
  let best: AtlasChartLight | null = null;
  let distance = Infinity;   // squared: the nearest light is found without a root
  for (const light of chart.lights) {
    const d = (light.x - x) * (light.x - x) + (light.y - y) * (light.y - y);
    if (d < distance) { distance = d; best = light; }
  }
  return best !== null && distance <= ATLAS_CHART_PICK * ATLAS_CHART_PICK ? best.id : null;
}

type Picture = { w: number; h: number; pixels: Uint8Array };

/** The chart's picture, in the colours of `ATLAS_CHART_COLOURS`. `letter` draws words as a picture whose every
    pixel that is not 0 is ink. */
export function atlasChartPicture(chart: AtlasChart, letter: (text: string) => { w: number; h: number; pixels: ArrayLike<number> }): Picture {
  const w = Math.round(chart.w / ATLAS_CHART_PIXEL);
  const h = Math.round(chart.h / ATLAS_CHART_PIXEL);
  const pixels = new Uint8Array(w * h).fill(SPACE);
  const dot = (x: number, y: number, colour: number): void => { if (x >= 0 && y >= 0 && x < w && y < h) pixels[y * w + x] = colour; };
  const disc = (cx: number, cy: number, r: number, colour: number, ringOnly = false): void => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (d <= r * r && (!ringOnly || d > (r - 1) * (r - 1))) dot(cx + x, cy + y, colour);
    }
  };
  const words = (text: string, cx: number, top: number, colour: number): void => {
    const drawn = letter(text);
    const left = Math.round(cx - drawn.w / 2);
    for (let y = 0; y < drawn.h; y++) for (let x = 0; x < drawn.w; x++) if ((drawn.pixels[y * drawn.w + x] ?? 0) !== 0) dot(left + x, top + y, colour);
  };
  const px = (value: number): number => Math.round(value / ATLAS_CHART_PIXEL);

  const random = mulberry32(STAR_SEED);
  for (let i = 0; i < 9; i++) random();   // the three washes' draws
  for (let i = 0; i < 140; i++) {
    const light = 0.10 + random() * 0.45;
    const x = Math.floor(random() * w), y = Math.floor(random() * h);
    random();   // the legacy star's width
    dot(x, y, light < 0.25 ? STAR_DIM : light < 0.4 ? STAR_MID : STAR_LIT);
  }
  if (chart.lights.length === 0) {
    words(ATLAS_CHART_EMPTY, w >> 1, (h >> 1) - 4, STAR_LIT);
    return { w, h, pixels };
  }
  for (const halo of chart.halos) disc(px(halo.x), px(halo.y), px(halo.r), HALO);
  if (chart.here !== null) {
    const [x, y] = [px(chart.here.x), px(chart.here.y)];
    disc(x, y, 4, CROSS, true);
    for (let i = 3; i <= 7; i++) { dot(x - i, y, CROSS); dot(x + i, y, CROSS); dot(x, y - i, CROSS); dot(x, y + i, CROSS); }
    words('you', x, y + 8, CROSS);
  }
  for (const light of chart.lights) {
    const [x, y] = [px(light.x), px(light.y)];
    disc(x, y, light.home ? 3 : 2, light.colour);
    if (light.fav) disc(x, y, 4, light.colour, true);
    if (light.label !== null) words(light.label, x, y - (light.home ? 14 : 13), light.home ? HOME_WORDS : light.colour);
  }
  return { w, h, pixels };
}
