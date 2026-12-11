/* ROOM: whether a picture has room to stand on a place of a scene (an IMPROVEMENT on the legacy game, which stood
   its residents wherever the places were, over each other and cut by the frame).

   A picture's drawn box is the smallest box that holds its pixels. Stood on a place, its lowest drawn row is on the
   place's row and its middle drawn column on the place's column (`standPicture`, `paintScene`). A picture has room
   there when that box is wholly inside the scene and in the way of no box already stood (`inTheWay`). Pure, whole
   numbers only. */

/** A box of the scene's pixels, every edge included. */
export interface Rect { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }
/** A picture's drawn box: its width and height, and the columns of it left of its middle drawn column. */
export interface Box { readonly w: number; readonly h: number; readonly left: number }
/** The columns two boxes stood on one row may be into each other. */
export const ROOM_OVERLAP = 2;
/** Two places within this many rows of each other are one row. */
export const ROOM_ROWS = 6;
/** The nearer of two boxes may hide no more than one part in this many of the farther. */
export const ROOM_COVER = 3;

interface Buffer { readonly w: number; readonly h: number; readonly pixels: ArrayLike<number> }
const boxes = new WeakMap<object, Rect>();
/** The drawn columns and rows of a picture, in its own pixels: the smallest box that holds them; `x1` is -1 when it draws nothing. */
export function drawnBox(picture: Buffer): Rect {
  const held = boxes.get(picture.pixels as object);
  if (held !== undefined) return held;
  let [x0, x1, y0, y1] = [picture.w, -1, picture.h, -1];
  for (let y = 0; y < picture.h; y++) {
    for (let x = 0; x < picture.w; x++) {
      if ((picture.pixels[y * picture.w + x] ?? 0) === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = y;
    }
  }
  const box = { x0, x1, y0, y1 };
  boxes.set(picture.pixels as object, box);
  return box;
}

/** A picture's drawn box, or null when it draws nothing. */
export function boxOf(picture: Buffer): Box | null {
  const { x0, x1, y0, y1 } = drawnBox(picture);
  return x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, left: ((x0 + x1) >> 1) - x0 };
}

export interface Standing {
  /** Faces left: the box is turned about its middle drawn column. */
  readonly mirrored?: boolean;
  /** The rows of it that stand below the place's row, under the water's surface. */
  readonly sunk?: number;
  /** Those rows are drawn too (a swimmer, seen through the water): left out, they are not, and take no room (a wader). */
  readonly below?: boolean;
  /** Its place's row is a height, not a distance (the water of the deep and the reef, the air): see `inTheWay`. */
  readonly flat?: boolean;
}

/** Where a box is drawn when it stands on a place: the same arithmetic as `standPicture`. */
export function rectAt(box: Box, at: { readonly x: number; readonly ground: number }, standing: Standing = {}): Rect {
  const x0 = standing.mirrored === true ? at.x - (box.w - 1 - box.left) : at.x - box.left;
  const sunk = standing.sunk ?? 0;
  return { x0, x1: x0 + box.w - 1, y0: at.ground + sunk - box.h + 1, y1: at.ground + (standing.below === true ? sunk : 0) };
}

/** A box stood on a place: where it is drawn, and the row of the place (its depth: a greater row is nearer). */
export interface Placed extends Rect { readonly ground: number; readonly flat?: boolean }
/** A box as it stands on a place. */
export function placedAt(box: Box, at: { readonly x: number; readonly ground: number }, standing: Standing = {}): Placed {
  return { ...rectAt(box, at, standing), ground: at.ground, ...(standing.flat === true ? { flat: true } : {}) };
}

/** The columns and the rows two boxes share: 0 and 0 when they share no pixel. */
function shared(a: Rect, b: Rect): readonly [cols: number, rows: number] {
  const [cols, rows] = [Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1];
  return cols <= 0 || rows <= 0 ? [0, 0] : [cols, rows];
}
const area = (rect: Rect): number => (rect.x1 - rect.x0 + 1) * (rect.y1 - rect.y0 + 1);

/**
 * Whether two stood boxes are in each other's way. Things at different depths may overlap: that is how depth reads,
 * and the painter draws them far to near. What is not allowed: two on one row (their places within `ROOM_ROWS` rows)
 * more than `ROOM_OVERLAP` columns into each other; and, at any depth, the nearer hiding more than one part in
 * `ROOM_COVER` of the farther's box (on one row exactly, of the smaller's). Where either stands on a place whose row
 * is a height and not a distance (`flat`: in the water of the deep or the reef, in the air) there is no nearer and
 * farther: they are in each other's way when they share more than `ROOM_OVERLAP` columns and as many rows.
 */
export function inTheWay(a: Placed, b: Placed): boolean {
  const [cols, rows] = shared(a, b);
  if (cols === 0) return false;
  if (a.flat === true || b.flat === true) return cols > ROOM_OVERLAP && rows > ROOM_OVERLAP;
  if (Math.abs(a.ground - b.ground) <= ROOM_ROWS && cols > ROOM_OVERLAP) return true;
  const farther = a.ground === b.ground ? Math.min(area(a), area(b)) : area(a.ground < b.ground ? a : b);
  return cols * rows * ROOM_COVER > farther;
}

/** Whether a box has room on a place: wholly inside the scene, and in the way of none of `stood` (`inTheWay`). */
export function fits(box: Box, at: { readonly x: number; readonly ground: number }, stood: readonly Placed[], scene: { readonly w: number; readonly h: number }, standing: Standing = {}): boolean {
  const placed = placedAt(box, at, standing);
  if (placed.x0 < 0 || placed.y0 < 0 || placed.x1 >= scene.w || placed.y1 >= scene.h) return false;
  return stood.every((other) => !inTheWay(placed, other));
}

/** A scene's water as the planner and the painter read its depth: the band's last row, and where the scene covers the band (its ground plane). */
export interface Depths { readonly last: number; readonly covered?: ((x: number, y: number) => boolean) | undefined }
/**
 * The rows of open water straight under a place, at its own column (the middle of what stands there), `most` at
 * most: down to the band's last row or the first row that column is covered on, whichever comes first. The bank
 * over a side of the body does not make the water shallower: the painter draws the bank over it there.
 */
export function waterUnder(water: Depths, place: { readonly x: number; readonly ground: number }, most: number): number {
  let rows = 0;
  for (let y = place.ground + 1; rows < most && y <= water.last && water.covered?.(place.x, y) !== true; y++) rows += 1;
  return rows;
}
