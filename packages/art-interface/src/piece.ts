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

/** The widest and the tallest a piece may be drawn in a sheet. */
export const MAX_PIECE_SIZE = 128;

/**
 * What is wrong with the measures and the pixels of a piece, or undefined. In this order: a margin below 0; the
 * margins of two facing sides leaving no column, or no row, between them; a least size smaller than the two margins
 * and one pixel between them; an inset below 0, or two facing insets leaving no room at the
 * least size; a colour listed twice; a listed colour no pixel uses; a column between the left and right cuts that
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
 * piece's least is drawn at the least, so the picture may be larger than was asked and is never a broken one.
 */
export function drawPiece(piece: Piece, w: number, h: number): PixelBuffer {
  const [outW, outH] = [Math.max(Math.trunc(w), piece.least.w), Math.max(Math.trunc(h), piece.least.h)];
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
 * of the stretch between the cuts. A track and its thumb are two parts of one drawing. Throws RangeError for a part
 * that is empty or leaves the piece.
 */
export function slicePiece(piece: Piece, x0: number, y0: number, x1: number, y1: number): Piece {
  if (x0 < 0 || y0 < 0 || x1 > piece.w || y1 > piece.h || x1 <= x0 || y1 <= y0) throw new RangeError(`no part ${x0},${y0} to ${x1},${y1} in a piece of ${piece.w} by ${piece.h}`);
  const [w, h] = [x1 - x0, y1 - y0];
  const pixels = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) pixels.set(piece.pixels.subarray((y0 + y) * piece.w + x0, (y0 + y) * piece.w + x1), y * w);
  const within = (measure: number, cut: number, length: number): number => Math.min(Math.max(measure - cut, 0), length);
  const fixed = { left: within(piece.fixed.left, x0, w), right: within(piece.fixed.right, piece.w - x1, w), top: within(piece.fixed.top, y0, h), bottom: within(piece.fixed.bottom, piece.h - y1, h) };
  // A part with no stretch of its own is drawn only at its own size.
  const stretchW = fixed.left + fixed.right < w;
  const stretchH = fixed.top + fixed.bottom < h;
  return {
    w, h, pixels, colours: piece.colours,
    fixed: { left: stretchW ? fixed.left : 0, right: stretchW ? fixed.right : 0, top: stretchH ? fixed.top : 0, bottom: stretchH ? fixed.bottom : 0 },
    least: { w: stretchW ? fixed.left + fixed.right + 1 : w, h: stretchH ? fixed.top + fixed.bottom + 1 : h },
    inset: { left: 0, right: 0, top: 0, bottom: 0 },
  };
}

/**
 * The piece drawn for a name the sheet has no piece for: a plain square box, one line of the palette colour `line`
 * about a clear middle, with no cut corner and no mark, so it says on sight that the art is absent. Its middle is
 * clear because a frame's must be: a frame laid over a view or over art hides nothing of it.
 */
export function standInPiece(line: number): Piece {
  const rows = ['111', '101', '111'];
  return {
    w: 3, h: 3, pixels: Uint8Array.from(rows.join(''), Number), colours: [line],
    fixed: { left: 1, right: 1, top: 1, bottom: 1 }, least: { w: 9, h: 9 }, inset: { left: 4, right: 4, top: 4, bottom: 4 },
  };
}
