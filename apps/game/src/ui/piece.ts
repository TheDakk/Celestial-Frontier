/* The stretching pieces of the interface, painted under the parts that wear them. A skin is a canvas as large as
   its part. Its picture holds exactly the device pixels the browser gives that box, and the piece is painted on them
   by the fixed-corner rule at a whole number of device pixels to the art pixel: corners once, each edge the length
   of its side, the middle filled. So no pixel of a piece is ever shared between two colours, at any pixel ratio,
   whole or not, and at any size the layout gives the part. One observer of sizes serves every skin of a page; a skin
   is painted again only when its box, the sheet or the ratio changes. A skin is held only as long as the page or the
   game holds its part: one off the page keeps no picture's size, so it is painted when it comes (back) onto it. A
   piece the sheet lacks is its stand-in. */
import {
  PIECE_NAMES, pieceOrStandIn, pieceRects, scrollMarkParts, sliderParts, type InterfaceSheet, type Piece, type PieceName, type Sides,
} from '@cf/art-interface';
import { currentSheet, onSheetChange } from './sheet-source';

export type { PieceName };
/** What a skin may wear: a piece of the shared list, or one of the two parts of a piece that is cut in two. */
export type WornName = PieceName | 'slider-track' | 'slider-thumb' | 'scroll-mark-track' | 'scroll-mark-thumb';
/** The state a skin shows in; a skin of no state always shows. */
export type SkinState = 'rest' | 'pressed' | 'focus';

/** The pieces the sheet in use lacks, by name: each is drawn as its stand-in. */
export const pieceGaps: string[] = [];

/** How many device pixels an art pixel of the kit is drawn on: the device's pixel ratio to the nearest whole number,
 *  never under one. */
export function kitScale(ratio: number): number {
  return Number.isFinite(ratio) ? Math.max(1, Math.round(ratio)) : 1;
}

const wornBy = new WeakMap<InterfaceSheet, Map<string, { piece: Piece; fills: readonly string[] }>>();
/** The piece of a name in a sheet (its stand-in where the sheet lacks it), and the colour of each of its values. */
export function wornPiece(name: WornName, sheet: InterfaceSheet = currentSheet()): { piece: Piece; fills: readonly string[] } {
  let known = wornBy.get(sheet);
  if (known === undefined) wornBy.set(sheet, known = new Map());
  let worn = known.get(name);
  if (worn === undefined) {
    const whole = (base: string): Piece => pieceOrStandIn(sheet, base, []);
    const piece = name === 'slider-track' ? sliderParts(whole('slider')).track : name === 'slider-thumb' ? sliderParts(whole('slider')).thumb
      : name === 'scroll-mark-track' ? scrollMarkParts(whole('scroll-mark')).track : name === 'scroll-mark-thumb' ? scrollMarkParts(whole('scroll-mark')).thumb : whole(name);
    worn = { piece, fills: ['', ...piece.colours.map((colour) => `#${(sheet.palette.colours[colour] ?? 0).toString(16).padStart(6, '0')}`)] };
    known.set(name, worn);
  }
  return worn;
}

interface Page { observer: ResizeObserver | null; skins: WeakMap<HTMLCanvasElement, { w: number; h: number; sized?: (w: number, h: number) => void }> }
type View = Window & typeof globalThis;
const pages = new WeakMap<View, Page>();

function paint(canvas: HTMLCanvasElement, w: number, h: number, ratio: number): void {
  // Setting the size clears the picture, and makes one picture pixel one device pixel of the box.
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  if (context === null) return;
  const { piece, fills } = wornPiece(canvas.dataset['piece'] as WornName);
  for (const [x, y, rw, rh, value] of pieceRects(piece, w, h, kitScale(ratio))) {
    context.fillStyle = fills[value] ?? '';
    context.fillRect(x, y, rw, rh);
  }
}

/**
 * The device pixels of a skin's box. The browser's own count is taken where it gives one that agrees, within a
 * pixel, with the box's edges each put on the nearest device pixel; where it gives none (an older browser) or one
 * that does not agree (a ratio the browser emulates without counting by it), the edges are what is used.
 */
function deviceBox(canvas: HTMLCanvasElement, told: ResizeObserverSize | undefined, ratio: number): [number, number] {
  const box = canvas.getBoundingClientRect();
  const own: [number, number] = [Math.round(box.right * ratio) - Math.round(box.left * ratio), Math.round(box.bottom * ratio) - Math.round(box.top * ratio)];
  if (told === undefined || Math.abs(told.inlineSize - own[0]) > 1 || Math.abs(told.blockSize - own[1]) > 1) return own;
  return [told.inlineSize, told.blockSize];
}

function pageOf(view: View): Page {
  let page = pages.get(view);
  if (page !== undefined) return page;
  const skins: Page['skins'] = new WeakMap();
  // Where the browser cannot tell of sizes (a test page without layout) nothing is painted, and nothing fails.
  const observer = view.ResizeObserver === undefined ? null : new view.ResizeObserver((entries) => {
    for (const entry of entries) {
      const canvas = entry.target as HTMLCanvasElement;
      const held = skins.get(canvas);
      if (held === undefined) continue;
      // A skin off the page has no box: it is painted when it is on the page (again), whatever size it had.
      if (!canvas.isConnected) { [held.w, held.h] = [0, 0]; continue; }
      const [w, h] = deviceBox(canvas, entry.devicePixelContentBoxSize?.[0], view.devicePixelRatio);
      if (w === held.w && h === held.h) continue;
      [held.w, held.h] = [w, h];
      if (w > 0 && h > 0) paint(canvas, w, h, view.devicePixelRatio);
      held.sized?.(w, h);
    }
  });
  pages.set(view, page = { observer, skins });
  return page;
}

/** Paints every skin on a page again, each on the device pixels its box has NOW: for another sheet, or another pixel
 *  ratio, at which the same box is another count of device pixels. */
function paintAll(view: View): void {
  const { skins } = pageOf(view);
  for (const canvas of view.document.querySelectorAll<HTMLCanvasElement>('canvas.kit-skin')) {
    const held = skins.get(canvas);
    if (held === undefined) continue;
    const [w, h] = deviceBox(canvas, undefined, view.devicePixelRatio);
    const moved = w !== held.w || h !== held.h;
    [held.w, held.h] = [w, h];
    if (w > 0 && h > 0) paint(canvas, w, h, view.devicePixelRatio);
    if (moved) held.sized?.(w, h);
  }
}

/**
 * The part of an element that wears a piece: a canvas as large as the element, under its contents, hidden from a
 * reader, painted whenever its box changes. With `when` it shows only in that state of its element (the stylesheet
 * says so); without, always. `sized` is told the device pixels of its box each time they change: what stands on it
 * (a thumb on its track) is placed from them.
 */
export function skin(piece: WornName, when?: SkinState, sized?: (w: number, h: number) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'kit-skin';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset['piece'] = piece;
  if (when !== undefined) canvas.dataset['when'] = when;
  const view = canvas.ownerDocument.defaultView;
  if (view !== null) {
    const page = pageOf(view);
    page.skins.set(canvas, sized === undefined ? { w: 0, h: 0 } : { w: 0, h: 0, sized });
    // The box in device pixels, where the browser tells it; else the box in CSS pixels, turned to device pixels above.
    try { page.observer?.observe(canvas, { box: 'device-pixel-content-box' }); } catch { page.observer?.observe(canvas); }
  }
  return canvas;
}

const sides = (s: Sides): string => [s.top, s.right, s.bottom, s.left].map((n) => `calc(${n}*var(--kit-px))`).join(' ');
const art = (n: number): string => `calc(${n}*var(--kit-px))`;

/**
 * The outline of a frame as the value of `clip-path`, for the art under it: a polygon that follows the clear pixels
 * at the outside of each row of its four corners, half an art pixel inside the frame's line, so the art ends under
 * that line at the frame's cut corners and never beside it.
 */
function outline(piece: Piece): string {
  const { w, h, fixed, pixels } = piece;
  /** How many clear pixels row `y` has at its start (`step` 1) or its end (`step` -1), within that corner. */
  const clear = (y: number, step: 1 | -1): number => {
    const most = step === 1 ? fixed.left : fixed.right;
    let count = 0;
    while (count < most && pixels[y * w + (step === 1 ? count : w - 1 - count)] === 0) count++;
    return count + 0.5;
  };
  const near = (n: number): string => art(n);
  const far = (n: number): string => `calc(100% - ${n}*var(--kit-px))`;
  const points: string[] = [];
  const add = (x: string, y: string): void => { if (points[points.length - 1] !== `${x} ${y}`) points.push(`${x} ${y}`); };
  const rows = (from: number, to: number): number[] => Array.from({ length: Math.abs(to - from) }, (_, i) => (to > from ? from + i : from - 1 - i));
  for (const y of rows(fixed.top, 0)) { add(near(clear(y, 1)), near(y + 1.5)); add(near(clear(y, 1)), near(y + 0.5)); }
  for (const y of rows(0, fixed.top)) { add(far(clear(y, -1)), near(y + 0.5)); add(far(clear(y, -1)), near(y + 1.5)); }
  for (const y of rows(h - fixed.bottom, h)) { add(far(clear(y, -1)), far(h - y + 0.5)); add(far(clear(y, -1)), far(h - y - 0.5)); }
  for (const y of rows(h, h - fixed.bottom)) { add(near(clear(y, 1)), far(h - y - 0.5)); add(near(clear(y, 1)), far(h - y + 0.5)); }
  return points.length < 3 ? 'none' : `polygon(${points.join(',')})`;
}

/**
 * What the stylesheet needs of a sheet's pieces at a pixel ratio, as the text of one rule on the root. `--kit-px`:
 * one art pixel, as a length that is a whole number of device pixels; `--kit-dpx`: one device pixel (a finger's
 * target is rounded UP to it, so the browser never draws a control a part of a pixel under that size). For each name of the shared list
 * `--kp-<name>-pad` (its content inset), `-w` and `-h` (its least size) and `-nw` and `-nh` (its size as drawn); for
 * the slider's and the scroll mark's thumbs `--kp-<name>-thumb-w` and `-h`; for the window's frame its outline,
 * `--kp-viewing-window-frame-clip`. `--kit-focus-outline: none` only where the sheet itself draws the piece of a
 * button held by the keyboard: a stand-in shows nothing, and the game's outline must stay. Names the sheet lacks are
 * added to `lacked`.
 */
export function kitStyleText(sheet: InterfaceSheet, ratio: number, lacked: string[]): string {
  const whole = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const lines: string[] = [`--kit-px:${kitScale(ratio) / whole}px;`, `--kit-dpx:${1 / whole}px;`];
  const set = (name: string, value: string): void => { lines.push(`--kp-${name}:${value};`); };
  for (const name of PIECE_NAMES) {
    const piece = pieceOrStandIn(sheet, name, lacked);
    set(`${name}-pad`, sides(piece.inset));
    set(`${name}-w`, art(piece.least.w));
    set(`${name}-h`, art(piece.least.h));
    set(`${name}-nw`, art(piece.w));
    set(`${name}-nh`, art(piece.h));
    const thumb = name === 'slider' ? sliderParts(piece).thumb : name === 'scroll-mark' ? scrollMarkParts(piece).thumb : null;
    if (thumb !== null) { set(`${name}-thumb-w`, art(thumb.w)); set(`${name}-thumb-h`, art(thumb.h)); }
    if (name === 'viewing-window-frame') set(`${name}-clip`, outline(piece));
  }
  if (sheet.pieces.has('button-keyboard-focus')) lines.push('--kit-focus-outline:none;');
  return `:root{${lines.join('')}}`;
}

const MARK = 'data-kit-pieces';

/**
 * Gives the kit to a page: one style element in its head with the measures of the sheet in use at the page's pixel
 * ratio. It is written again, and every skin painted again, whenever another sheet comes into use or the ratio
 * changes (a window moved to another screen, a zoom). Until this is called the kit's parts have no measures.
 * Returns the call that gives it up.
 */
export function installKit(doc: Document): () => void {
  const view = doc.defaultView;
  const style = doc.head.querySelector<HTMLStyleElement>(`style[${MARK}]`) ?? doc.head.appendChild(doc.createElement('style'));
  style.setAttribute(MARK, '');
  let query: MediaQueryList | undefined;
  const write = (): void => {
    const ratio = view?.devicePixelRatio ?? 1;
    const lacked: string[] = [];
    style.textContent = kitStyleText(currentSheet(), ratio, lacked);
    pieceGaps.splice(0, pieceGaps.length, ...lacked);
    if (view === null) return;
    paintAll(view);
    // Told once when the ratio is no longer this one; then asked again for the new one.
    query?.removeEventListener('change', write);
    query = view.matchMedia?.(`(resolution: ${ratio}dppx)`);
    query?.addEventListener('change', write);
  };
  write();
  const stop = onSheetChange(write);
  return () => { stop(); query?.removeEventListener('change', write); style.remove(); };
}
