/* ROOM: whether a picture has room to stand on a place of a scene (an IMPROVEMENT on the legacy game, which stood
   its residents wherever the places were, over each other and cut by the frame).

   A picture's drawn box is the smallest box that holds its pixels. Stood on a place, its lowest drawn row is on the
   place's row and its middle drawn column on the place's column (`standPicture`, `paintScene`). A picture has room
   there when that box is wholly inside the scene and is no more than `ROOM_OVERLAP` columns into any box already
   stood that shares a row with it. Pure, whole numbers only. */

/** A box of the scene's pixels, every edge included. */
export interface Rect { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }
/** A picture's drawn box: its width and height, and the columns of it left of its middle drawn column. */
export interface Box { readonly w: number; readonly h: number; readonly left: number }
/** The columns two stood boxes may be into each other. */
export const ROOM_OVERLAP = 2;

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
}

/** Where a box is drawn when it stands on a place: the same arithmetic as `standPicture`. */
export function rectAt(box: Box, at: { readonly x: number; readonly ground: number }, standing: Standing = {}): Rect {
  const x0 = standing.mirrored === true ? at.x - (box.w - 1 - box.left) : at.x - box.left;
  const sunk = standing.sunk ?? 0;
  return { x0, x1: x0 + box.w - 1, y0: at.ground + sunk - box.h + 1, y1: at.ground + (standing.below === true ? sunk : 0) };
}

/** The columns two boxes are into each other; 0 when they share no row. */
export function overlap(a: Rect, b: Rect): number {
  if (Math.min(a.y1, b.y1) < Math.max(a.y0, b.y0)) return 0;
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1);
}

/** Whether a box has room on a place: wholly inside the scene, and no more than `ROOM_OVERLAP` columns into any of `stood`. */
export function fits(box: Box, at: { readonly x: number; readonly ground: number }, stood: readonly Rect[], scene: { readonly w: number; readonly h: number }, standing: Standing = {}): boolean {
  const rect = rectAt(box, at, standing);
  if (rect.x0 < 0 || rect.y0 < 0 || rect.x1 >= scene.w || rect.y1 >= scene.h) return false;
  return stood.every((other) => overlap(rect, other) <= ROOM_OVERLAP);
}
