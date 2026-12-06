/* The stretching pieces of the interface, given to the page's stylesheet. Each piece of the sheet in use becomes a
   picture the browser draws as a border image, which is the fixed-corner rule itself: the four corners once, each
   edge repeated along its length, the middle filled from the patch between the cuts, one screen pixel per art pixel.
   An element is then dressed by its class alone and takes any size its content gives it: nothing is measured,
   observed or painted again when it changes size. A piece the sheet lacks is the plain box, and is recorded. */
import { PIECE_NAMES, pieceOrStandIn, slicePiece, type InterfaceSheet, type Piece, type PieceName, type Sides } from '@cf/art-interface';
import { pngAddress } from './png';
import { currentSheet, onSheetChange } from './sheet-source';

export type { PieceName };

/** Every piece asked for that the sheet in use lacked, each name once. */
export const pieceGaps: string[] = [];

/** The slider's thumb is the last columns of its piece, and the scroll mark's the first rows of its own: the rest
 *  of each is its track. */
export const SLIDER_THUMB_PX = 13;
export const SCROLL_THUMB_PX = 15;

const sides = (s: Sides, unit: string): string => `${s.top}${unit} ${s.right}${unit} ${s.bottom}${unit} ${s.left}${unit}`;
const addressOf = (sheet: InterfaceSheet, piece: Piece): string => `url("${pngAddress(piece, piece.colours.map((colour) => sheet.palette.colours[colour] ?? 0))}")`;
/** A piece as the value of `border-image`: its picture, cut at its fixed margins, each margin as wide as it is drawn. */
const borderImage = (sheet: InterfaceSheet, piece: Piece): string => `${addressOf(sheet, piece)} ${sides(piece.fixed, '')} fill / ${sides(piece.fixed, 'px')} / 0 repeat`;

/**
 * The outline of a piece as the value of `clip-path`, for what lies under a frame: a polygon that follows the clear
 * pixels at the outside of each row of its four corners, so art under the frame ends where the frame's cut corners
 * do. Whole pixels, measured from the nearer side, so it holds at any size the piece is drawn.
 */
function outline(piece: Piece): string {
  const { w, h, fixed, pixels } = piece;
  /** How many clear pixels row `y` has at its start (`step` 1) or its end (`step` -1), within that corner. */
  const clear = (y: number, step: 1 | -1): number => {
    const most = step === 1 ? fixed.left : fixed.right;
    let count = 0;
    while (count < most && pixels[y * w + (step === 1 ? count : w - 1 - count)] === 0) count++;
    return count;
  };
  const near = (px: number): string => `${px}px`;
  const far = (px: number): string => (px === 0 ? '100%' : `calc(100% - ${px}px)`);
  const points: string[] = [];
  const add = (x: string, y: string): void => { if (points[points.length - 1] !== `${x} ${y}`) points.push(`${x} ${y}`); };
  for (let y = fixed.top - 1; y >= 0; y--) { add(near(clear(y, 1)), near(y + 1)); add(near(clear(y, 1)), near(y)); }
  for (let y = 0; y < fixed.top; y++) { add(far(clear(y, -1)), near(y)); add(far(clear(y, -1)), near(y + 1)); }
  for (let y = h - fixed.bottom; y < h; y++) { add(far(clear(y, -1)), far(h - y)); add(far(clear(y, -1)), far(h - y - 1)); }
  for (let y = h - 1; y >= h - fixed.bottom; y--) { add(near(clear(y, 1)), far(h - y - 1)); add(near(clear(y, 1)), far(h - y)); }
  return points.length < 3 ? 'none' : `polygon(${points.join(',')})`;
}

/**
 * The custom properties that give a sheet's pieces to the stylesheet, as the text of one rule on the root. For each
 * name of the shared list: `--kp-<name>` (its border image), `--kp-<name>-pad` (its content inset), `--kp-<name>-w`
 * and `-h` (its least size) and `--kp-<name>-nw` and `-nh` (its size as drawn). The slider and the scroll mark also
 * give their two parts: `--kp-slider-track` and `--kp-scroll-mark-track` (border images), and `--kp-slider-thumb`
 * and `--kp-scroll-mark-thumb` (pictures) with `-w` and `-h`. The window's frame also gives its outline,
 * `--kp-viewing-window-frame-clip`, for the art under it. Names the sheet lacks are added to `lacked`.
 */
export function piecesStyleText(sheet: InterfaceSheet, lacked: string[]): string {
  const lines: string[] = [];
  const set = (name: string, value: string): void => { lines.push(`--kp-${name}:${value};`); };
  const picture = (name: string, part: Piece): void => {
    set(name, addressOf(sheet, part));
    set(`${name}-w`, `${part.w}px`);
    set(`${name}-h`, `${part.h}px`);
  };
  for (const name of PIECE_NAMES) {
    const piece = pieceOrStandIn(sheet, name, lacked);
    set(name, borderImage(sheet, piece));
    set(`${name}-pad`, sides(piece.inset, 'px'));
    set(`${name}-w`, `${piece.least.w}px`);
    set(`${name}-h`, `${piece.least.h}px`);
    set(`${name}-nw`, `${piece.w}px`);
    set(`${name}-nh`, `${piece.h}px`);
    if (name === 'viewing-window-frame') set(`${name}-clip`, outline(piece));
    // A piece too small to hold a thumb and a track (the plain box) stands for both.
    if (name === 'slider') {
      const cut = piece.w > SLIDER_THUMB_PX ? piece.w - SLIDER_THUMB_PX : 0;
      set('slider-track', borderImage(sheet, cut === 0 ? piece : slicePiece(piece, 0, 0, cut, piece.h)));
      picture('slider-thumb', cut === 0 ? piece : slicePiece(piece, cut, 0, piece.w, piece.h));
    }
    if (name === 'scroll-mark') {
      const cut = piece.h > SCROLL_THUMB_PX ? SCROLL_THUMB_PX : 0;
      set('scroll-mark-track', borderImage(sheet, cut === 0 ? piece : slicePiece(piece, 0, cut, piece.w, piece.h)));
      picture('scroll-mark-thumb', cut === 0 ? piece : slicePiece(piece, 0, 0, piece.w, cut));
    }
  }
  return `:root{${lines.join('')}}`;
}

const texts = new WeakMap<InterfaceSheet, { text: string; lacked: readonly string[] }>();
const MARK = 'data-kit-pieces';

/**
 * Gives the pieces of the sheet in use to a page: one style element in its head, written again whenever another
 * sheet comes into use. Until this is called nothing dressed in a piece is drawn. Returns the call that gives it up.
 */
export function installPieces(doc: Document): () => void {
  const style = doc.head.querySelector<HTMLStyleElement>(`style[${MARK}]`) ?? doc.head.appendChild(doc.createElement('style'));
  style.setAttribute(MARK, '');
  const write = (): void => {
    const sheet = currentSheet();
    let made = texts.get(sheet);
    if (made === undefined) {
      const lacked: string[] = [];
      made = { text: piecesStyleText(sheet, lacked), lacked };
      texts.set(sheet, made);
    }
    for (const name of made.lacked) if (!pieceGaps.includes(name)) pieceGaps.push(name);
    style.textContent = made.text;
  };
  write();
  const stop = onSheetChange(write);
  return () => { stop(); style.remove(); };
}

/**
 * The part of an element that wears its piece: a box as large as the element, under its contents, hidden from a
 * reader. Which piece it wears is the stylesheet's to say, by the element's class and state; with `piece` it wears
 * that one whatever the state (an overlay: the brackets about a chosen thing, a frame over art).
 */
export function skin(piece?: PieceName): HTMLElement {
  const el = document.createElement('span');
  el.className = 'kit-skin';
  el.setAttribute('aria-hidden', 'true');
  if (piece !== undefined) el.style.setProperty('--skin', `var(--kp-${piece})`);
  return el;
}
