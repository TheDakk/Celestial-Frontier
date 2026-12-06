import type { PixelBuffer } from '@cf/art-compose';

/** Four measures of a piece, in art pixels from each of its sides. */
export interface Sides { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }

/**
 * A stretching piece of the interface: a frame, a plate, a control. `pixels` are w by h values: 0 is clear, and a
 * value v is the palette colour numbered `colours[v - 1]`. `fixed` are its four margins that never stretch: the
 * corners are drawn once, and between the cuts every column is the same as every other, and every row, so the
 * piece is drawn at any size from `least` up. `inset` is how far its contents stand in from each side.
 */
export interface Piece {
  readonly w: number; readonly h: number; readonly pixels: Uint8Array; readonly colours: readonly number[];
  readonly fixed: Sides; readonly least: { readonly w: number; readonly h: number }; readonly inset: Sides;
}

/** The widest and the tallest a piece may be drawn in a sheet, and the largest least size it may ask for. */
export const MAX_PIECE_SIZE = 128;
export const MAX_PIECE_LEAST = 4 * MAX_PIECE_SIZE;
/** The slider's thumb is the last columns of its piece, and the scroll mark's the first rows of its own: the rest of
 *  each is its track. The app cuts them there, so a sheet's piece must keep its thumb whole inside its fixed margin. */
export const SLIDER_THUMB_COLUMNS = 13;
export const SCROLL_THUMB_ROWS = 15;

/**
 * What is wrong with the measures and the pixels of a piece, or undefined. In this order: a margin below 0; the
 * margins of two facing sides leaving no column, or no row, between them; a least size smaller than the two margins
 * and one pixel between them, or larger than MAX_PIECE_LEAST; an inset below 0, or two facing insets leaving no
 * room at the least size; a colour listed twice; a listed colour no pixel uses; a column between the left and right cuts that
 * differs from the first of them; a row between the top and bottom cuts that differs from the first of them.
 */
export function pieceFault(piece: Piece): string | undefined {
  const { w, h, pixels, colours, fixed, least, inset } = piece;
  const sides = ['left', 'right', 'top', 'bottom'] as const;
  for (const side of sides) if (fixed[side] < 0) return `its fixed ${side} margin is below 0`;
  if (fixed.left + fixed.right >= w) return `its fixed left and right margins (${fixed.left} and ${fixed.right}) leave no column between them in a width of ${w}`;
  if (fixed.top + fixed.bottom >= h) return `its fixed top and bottom margins (${fixed.top} and ${fixed.bottom}) leave no row between them in a height of ${h}`;
  const [needW, needH] = [fixed.left + fixed.right + 1, fixed.top + fixed.bottom + 1];
  if (least.w < needW || least.h < needH) return `its least size ${least.w} by ${least.h} is under its margins and one pixel between them (${needW} by ${needH})`;
  if (least.w > MAX_PIECE_LEAST || least.h > MAX_PIECE_LEAST) return `its least size ${least.w} by ${least.h} is over the most (${MAX_PIECE_LEAST} by ${MAX_PIECE_LEAST})`;
  for (const side of sides) if (inset[side] < 0) return `its ${side} inset is below 0`;
  if (inset.left + inset.right >= least.w || inset.top + inset.bottom >= least.h) return `its insets leave no room for contents at its least size (${least.w} by ${least.h})`;
  const twice = colours.find((colour, i) => colours.indexOf(colour) !== i);
  if (twice !== undefined) return `it lists the colour ${twice} twice`;
  const unused = colours.findIndex((_, i) => !pixels.includes(i + 1));
  if (unused !== -1) return `it lists the colour ${colours[unused]} and no pixel uses it`;
  for (let y = 0; y < h; y++) for (let x = fixed.left + 1; x < w - fixed.right; x++) {
    if (pixels[y * w + x] !== pixels[y * w + fixed.left]) return `row ${y + 1} is not the same all along between its left and right cuts (column ${x + 1} differs from column ${fixed.left + 1})`;
  }
  for (let x = 0; x < w; x++) for (let y = fixed.top + 1; y < h - fixed.bottom; y++) {
    if (pixels[y * w + x] !== pixels[fixed.top * w + x]) return `column ${x + 1} is not the same all along between its top and bottom cuts (row ${y + 1} differs from row ${fixed.top + 1})`;
  }
  return undefined;
}

/**
 * What is wrong with a piece the app cuts in two, by its name, or undefined: the slider's right margin must hold its
 * whole thumb (SLIDER_THUMB_COLUMNS), and the scroll mark's top margin its own (SCROLL_THUMB_ROWS), so the thumb
 * never holds a part of the stretch and the track keeps a stretch of its own. A piece of any other name has no such rule.
 */
export function partFault(name: string, piece: Piece): string | undefined {
  if (name === 'slider' && piece.fixed.right < SLIDER_THUMB_COLUMNS) return `its fixed right margin (${piece.fixed.right}) does not hold its thumb, the last ${SLIDER_THUMB_COLUMNS} columns`;
  if (name === 'scroll-mark' && piece.fixed.top < SCROLL_THUMB_ROWS) return `its fixed top margin (${piece.fixed.top}) does not hold its thumb, the first ${SCROLL_THUMB_ROWS} rows`;
  return undefined;
}

/** Where a pixel of the drawn length comes from in the piece's own: the leading margin as it is, the trailing
 *  margin as it is, and between them the stretch between the cuts, repeated from its start. */
function sourceOf(at: number, drawn: number, own: number, lead: number, trail: number): number {
  if (at < lead) return at;
  if (at >= drawn - trail) return own - (drawn - at);
  return lead + ((at - lead) % (own - lead - trail));
}

/**
 * A piece drawn `w` by `h`, as pixel values of its own colours: the four corners once, each edge repeated along its
 * length, and the middle from the patch between the cuts. Whole pixels only: nothing is scaled. A size under the
 * piece's least, or one that is no finite number, is drawn at the least, so the picture may be larger than was asked
 * and is never a broken one.
 */
export function drawPiece(piece: Piece, w: number, h: number): PixelBuffer {
  const atLeast = (asked: number, least: number): number => (Number.isFinite(asked) ? Math.max(Math.trunc(asked), least) : least);
  const [outW, outH] = [atLeast(w, piece.least.w), atLeast(h, piece.least.h)];
  const pixels = new Uint8Array(outW * outH);
  const columns = Array.from({ length: outW }, (_, x) => sourceOf(x, outW, piece.w, piece.fixed.left, piece.fixed.right));
  for (let y = 0; y < outH; y++) {
    const from = sourceOf(y, outH, piece.h, piece.fixed.top, piece.fixed.bottom) * piece.w;
    for (let x = 0; x < outW; x++) pixels[y * outW + x] = piece.pixels[from + (columns[x] ?? 0)] ?? 0;
  }
  return { w: outW, h: outH, pixels };
}

/**
 * The part of a piece from column `x0` up to `x1` and row `y0` up to `y1` (the ends not included), as a piece of
 * its own: the margins and insets that fall inside the part are kept, and it stretches wherever the part holds some
 * of the stretch between the cuts; a part with none is all margin, and its least size is its own (asked larger, its
 * last column or row is what repeats). A track and its thumb are two parts of one drawing. Throws RangeError for a
 * part that is empty or leaves the piece.
 */
export function slicePiece(piece: Piece, x0: number, y0: number, x1: number, y1: number): Piece {
  if (x0 < 0 || y0 < 0 || x1 > piece.w || y1 > piece.h || x1 <= x0 || y1 <= y0) throw new RangeError(`no part ${x0},${y0} to ${x1},${y1} in a piece of ${piece.w} by ${piece.h}`);
  const [w, h] = [x1 - x0, y1 - y0];
  const pixels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) pixels.set(piece.pixels.subarray((y0 + y) * piece.w + x0, (y0 + y) * piece.w + x1), y * w);
  const within = (measure: number, cut: number, length: number): number => Math.min(Math.max(measure - cut, 0), length);
  const fixed = { left: within(piece.fixed.left, x0, w), right: within(piece.fixed.right, piece.w - x1, w), top: within(piece.fixed.top, y0, h), bottom: within(piece.fixed.bottom, piece.h - y1, h) };
  // A part with no stretch of its own is all margin but its last column (or row), which is what repeats if it is
  // ever asked larger, and it is never drawn under its own size.
  const stretchW = fixed.left + fixed.right < w;
  const stretchH = fixed.top + fixed.bottom < h;
  return {
    w, h, pixels, colours: piece.colours,
    fixed: { left: stretchW ? fixed.left : w - 1, right: stretchW ? fixed.right : 0, top: stretchH ? fixed.top : h - 1, bottom: stretchH ? fixed.bottom : 0 },
    least: { w: stretchW ? fixed.left + fixed.right + 1 : w, h: stretchH ? fixed.top + fixed.bottom + 1 : h },
    inset: { left: 0, right: 0, top: 0, bottom: 0 },
  };
}

/** A track and its thumb, cut from one piece at `at` columns (or rows) from its start. A piece too small to cut
 *  stands whole for both. */
function parts(piece: Piece, at: number, across: boolean): { first: Piece; second: Piece } {
  if (at <= 0 || at >= (across ? piece.w : piece.h)) return { first: piece, second: piece };
  return across
    ? { first: slicePiece(piece, 0, 0, at, piece.h), second: slicePiece(piece, at, 0, piece.w, piece.h) }
    : { first: slicePiece(piece, 0, 0, piece.w, at), second: slicePiece(piece, 0, at, piece.w, piece.h) };
}
/** The slider's track and its thumb: the thumb is its last SLIDER_THUMB_COLUMNS columns. */
export function sliderParts(piece: Piece): { track: Piece; thumb: Piece } {
  const { first, second } = parts(piece, piece.w - SLIDER_THUMB_COLUMNS, true);
  return { track: first, thumb: second };
}
/** The scroll mark's thumb and its track: the thumb is its first SCROLL_THUMB_ROWS rows. */
export function scrollMarkParts(piece: Piece): { track: Piece; thumb: Piece } {
  const { first, second } = parts(piece, SCROLL_THUMB_ROWS, false);
  return { track: second, thumb: first };
}

/** One filled rectangle of a piece drawn on device pixels: its place, its size, and the piece's pixel value there. */
export type PieceRect = readonly [x: number, y: number, w: number, h: number, value: number];

/** The spans of one side of a piece drawn `drawn` device pixels long at `k` device pixels to the art pixel: each art
 *  pixel of the leading margin `k` long, each of the trailing margin `k` long up to the far end, and whatever lies
 *  between them one span of the stretch. Where the two margins do not both fit, the trailing one is kept whole. */
function spans(drawn: number, own: number, lead: number, trail: number, k: number): Array<[from: number, to: number, source: number]> {
  const end = Math.max(drawn - trail * k, 0);
  const start = Math.min(lead * k, end);
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < lead && i * k < start; i++) out.push([i * k, Math.min((i + 1) * k, start), i]);
  if (end > start) out.push([start, end, lead]);
  for (let i = 0; i < trail; i++) out.push([end + i * k, Math.min(end + (i + 1) * k, drawn), own - trail + i]);
  return out.filter(([from, to]) => to > from);
}

/**
 * A piece drawn on a box of `w` by `h` DEVICE pixels, at `k` device pixels to the art pixel, as the rectangles to
 * fill: every art pixel of its four corners is a square of `k`, each edge runs the length of its side, and the middle
 * fills what is left. The stretch between the cuts is flat, so it takes any length, a whole multiple of `k` or not:
 * that is what lets a box of any device size be drawn with no pixel shared between two colours. Clear pixels give no
 * rectangle; neighbours of one value along a row are one rectangle.
 */
export function pieceRects(piece: Piece, w: number, h: number, k: number): PieceRect[] {
  const across = spans(w, piece.w, piece.fixed.left, piece.fixed.right, k);
  const rects: PieceRect[] = [];
  for (const [y0, y1, sy] of spans(h, piece.h, piece.fixed.top, piece.fixed.bottom, k)) {
    let run: [number, number, number] | undefined;
    const close = (): void => { if (run !== undefined && run[2] !== 0) rects.push([run[0], y0, run[1] - run[0], y1 - y0, run[2]]); };
    for (const [x0, x1, sx] of across) {
      const value = piece.pixels[sy * piece.w + sx] ?? 0;
      if (run !== undefined && run[2] === value && run[1] === x0) { run[1] = x1; continue; }
      close();
      run = [x0, x1, value];
    }
    close();
  }
  return rects;
}

const boxOf = (rows: readonly string[], fixed: Sides, least: { w: number; h: number }, inset: number, line: number): Piece => ({
  w: (rows[0] ?? '').length, h: rows.length, pixels: Uint8Array.from(rows.join(''), (c) => (c === '1' ? 1 : 0)), colours: [line],
  fixed, least, inset: { left: inset, right: inset, top: inset, bottom: inset },
});
/** Rows of `w` characters: `at(x, y)` says whether the pixel is drawn. */
const rowsOf = (w: number, h: number, at: (x: number, y: number) => boolean): string[] =>
  Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (at(x, y) ? '1' : '.')).join(''));
const edge = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1 && (x === x0 || x === x1 || y === y0 || y === y1);

/**
 * The piece drawn for a name the sheet has no piece for, in one palette colour `line`: a plain square box, one line
 * about a clear middle, with no cut corner and no mark, so it says on sight that the art is absent. Its middle is
 * clear because a frame's must be: a frame laid over a view or over art hides nothing of it. The controls that are
 * read by their drawing keep enough of one to be worked: a switch is a box with a hollow thumb at its near end when
 * off and a solid one at its far end when on; the slider is a line with a box for its thumb; the scroll mark is a
 * solid thumb over a line. Each keeps the rules a sheet's piece must.
 */
export function standInPiece(name: string, line: number): Piece {
  if (name === 'switch-off' || name === 'switch-on') {
    const on = name === 'switch-on';
    const [x0, x1] = on ? [12, 19] : [2, 9];
    return boxOf(rowsOf(22, 12, (x, y) => edge(x, y, 0, 0, 21, 11) || (on ? x >= x0 && x <= x1 && y >= 2 && y <= 9 : edge(x, y, x0, 2, x1, 9))),
      { left: 10, right: 10, top: 5, bottom: 5 }, { w: 22, h: 12 }, 0, line);
  }
  if (name === 'slider') {
    return boxOf(rowsOf(8 + SLIDER_THUMB_COLUMNS, 13, (x, y) => (x < 8 ? y === 6 : edge(x, y, 8, 0, 20, 12))),
      { left: 1, right: SLIDER_THUMB_COLUMNS, top: 6, bottom: 6 }, { w: 15, h: 13 }, 0, line);
  }
  if (name === 'scroll-mark') {
    return boxOf(rowsOf(3, SCROLL_THUMB_ROWS + 4, (x, y) => y < SCROLL_THUMB_ROWS || x === 1),
      { left: 1, right: 1, top: SCROLL_THUMB_ROWS, bottom: 1 }, { w: 3, h: SCROLL_THUMB_ROWS + 3 }, 0, line);
  }
  return boxOf(['111', '1.1', '111'], { left: 1, right: 1, top: 1, bottom: 1 }, { w: 9, h: 9 }, 4, line);
}
