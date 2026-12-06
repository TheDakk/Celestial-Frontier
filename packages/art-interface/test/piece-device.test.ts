import { describe, expect, it } from 'vitest';
import {
  MAX_PIECE_LEAST, PIECE_NAMES, SCROLL_THUMB_ROWS, SLIDER_THUMB_COLUMNS, drawPiece, parseInterfaceSheet, partFault, pieceFault, pieceRects,
  scrollMarkParts, sliderParts, standInPiece,
} from '../src/index';
import type { Piece, PieceRect } from '../src/index';

const HEAD = ['interface 1', 'palette', 'colour 0 101018', 'colour 1 e9edff', 'colour 5 ffd27a', 'ramp ink 1 1 1 0',
  'font display line=6 base=5 gap=1 space=3', 'glyph U+FFFD', '111', '', 'icon missing size=1', '5', ''];
const sheetWith = (...lines: string[]): string => [...HEAD, ...lines].join('\n');
const pieceOf = (name: string, head: string, rows: readonly string[]): Piece => parseInterfaceSheet(sheetWith(`piece ${name} ${head}`, ...rows)).pieces.get(name)!;
/** A piece 7 by 6: a cut top-left corner, a mark in its top-right corner, a second colour along its foot. */
const ROWS = ['.111121', '1333321', '1333331', '1333331', '1333331', '2222222'];
const piece = (): Piece => pieceOf('button-rest', 'size=7,6 fixed=2,3,2,2 least=6,5 inset=1,1,1,1 colours=1,5,0', ROWS);

/** The rectangles filled on a box of w by h, as rows of pixel values; a pixel filled twice is a fault of its own. */
function raster(rects: readonly PieceRect[], w: number, h: number): string[] {
  const grid = Array.from({ length: h }, () => new Array<string>(w).fill('.'));
  for (const [x, y, rw, rh, value] of rects) {
    for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) {
      if (i < 0 || j < 0 || i >= w || j >= h) throw new Error(`a rectangle leaves the box at ${i},${j}`);
      if (grid[j]![i] !== '.') throw new Error(`pixel ${i},${j} is filled twice`);
      grid[j]![i] = String(value);
    }
  }
  return grid.map((row) => row.join(''));
}
const rowsOf = (picture: { w: number; h: number; pixels: Uint8Array }): string[] =>
  Array.from({ length: picture.h }, (_, y) => [...picture.pixels.subarray(y * picture.w, (y + 1) * picture.w)].map((v) => (v === 0 ? '.' : String(v))).join(''));
/** Each character `k` times, each row `k` times. */
const enlarged = (rows: readonly string[], k: number): string[] => rows.flatMap((row) => Array.from({ length: k }, () => [...row].map((c) => c.repeat(k)).join('')));

describe('pieceRects', () => {
  it('at one device pixel to the art pixel it is drawPiece, at every size from the least up', () => {
    for (let w = 6; w <= 23; w++) for (let h = 5; h <= 14; h++) {
      expect(raster(pieceRects(piece(), w, h, 1), w, h), `${w} by ${h}`).toEqual(rowsOf(drawPiece(piece(), w, h)));
    }
  });
  it('at k device pixels to the art pixel, a box that is a whole multiple is the drawn piece enlarged k times', () => {
    for (const k of [2, 3, 4]) expect(raster(pieceRects(piece(), 9 * k, 7 * k, k), 9 * k, 7 * k), `k ${k}`).toEqual(enlarged(rowsOf(drawPiece(piece(), 9, 7)), k));
  });
  it('a box that is no whole multiple keeps every corner pixel a square of k, and takes the odd pixels in its stretch', () => {
    const [w, h, k] = [26, 20, 3];
    const drawn = raster(pieceRects(piece(), w, h, k), w, h);
    const whole = enlarged(ROWS, k);
    // The four corners are the piece's own, enlarged: 2 and 3 columns, 2 and 2 rows of art, 3 device pixels each.
    for (let y = 0; y < 6; y++) {
      expect(drawn[y]!.slice(0, 6), `top row ${y}`).toBe(whole[y]!.slice(0, 6));
      expect(drawn[y]!.slice(w - 9), `top row ${y}`).toBe(whole[y]!.slice(21 - 9));
      expect(drawn[h - 6 + y]!.slice(0, 6), `foot row ${y}`).toBe(whole[18 - 6 + y]!.slice(0, 6));
      expect(drawn[h - 6 + y]!.slice(w - 9), `foot row ${y}`).toBe(whole[18 - 6 + y]!.slice(21 - 9));
    }
    // Between them one value runs the whole stretch: 26 - 15 = 11 device pixels across, 20 - 12 = 8 down.
    expect(drawn[0]!.slice(6, w - 9)).toBe('1'.repeat(11));
    expect(drawn.slice(6, h - 6).map((row) => row[0])).toEqual(new Array(8).fill('1'));
    expect(drawn.slice(6, h - 6).every((row) => row === `111${'3'.repeat(20)}111`)).toBe(true);
  });
  it('fills no pixel twice and none outside the box, at any size and multiple, even a box too small for its corners', () => {
    for (const k of [1, 2, 3, 4]) for (let w = 1; w <= 40; w += 3) for (let h = 1; h <= 30; h += 2) {
      expect(() => raster(pieceRects(piece(), w, h, k), w, h), `${w} by ${h} at ${k}`).not.toThrow();
    }
    expect(pieceRects(piece(), 0, 0, 2)).toEqual([]);
  });
  it('neighbours of one value along a row are one rectangle: a flat box is few', () => {
    const flat = pieceOf('tab-rest', 'size=3,3 fixed=1,1,1,1 least=3,3 inset=0,0,0,0 colours=1', ['111', '111', '111']);
    expect(pieceRects(flat, 300, 200, 3)).toEqual([[0, 0, 300, 3, 1], [0, 3, 300, 194, 1], [0, 197, 300, 3, 1]]);
  });
});

describe('the pieces the app cuts in two', () => {
  // The thumb's first column is drawn like the track, so the flat-stretch rule alone would pass a margin of 12.
  const sliderRows = ['........222222222222', '.1111111222222222222', '........222222222222'];
  const slider = (fixed: string): string => sheetWith(`piece slider size=20,3 fixed=${fixed} least=16,3 inset=0,0,0,0 colours=1,5`, ...sliderRows);
  const scrollRows = [...Array.from({ length: 14 }, () => '111'), ...Array.from({ length: 6 }, () => '.2.')];
  const scroll = (fixed: string): string => sheetWith(`piece scroll-mark size=3,20 fixed=${fixed} least=3,18 inset=0,0,0,0 colours=5,1`, ...scrollRows);
  it('a slider whose right margin holds its 13 columns of thumb is read; one whose margin is narrower is refused', () => {
    expect(SLIDER_THUMB_COLUMNS).toBe(13);
    expect(parseInterfaceSheet(slider('1,13,1,1')).pieces.has('slider')).toBe(true);
    expect(() => parseInterfaceSheet(slider('1,12,1,1'))).toThrow(new Error('line 14: piece slider: its fixed right margin (12) does not hold its thumb, the last 13 columns'));
  });
  it('a scroll mark whose top margin holds its 15 rows of thumb is read; one whose margin is shorter is refused', () => {
    expect(SCROLL_THUMB_ROWS).toBe(15);
    expect(parseInterfaceSheet(scroll('1,1,15,2')).pieces.has('scroll-mark')).toBe(true);
    expect(() => parseInterfaceSheet(scroll('1,1,14,2'))).toThrow(new Error('line 14: piece scroll-mark: its fixed top margin (14) does not hold its thumb, the first 15 rows'));
  });
  it('the rule is of those two names alone', () => {
    const other = parseInterfaceSheet(slider('1,12,1,1').replace('piece slider', 'piece tab-rest')).pieces.get('tab-rest')!;
    expect(partFault('tab-rest', other)).toBeUndefined();
    expect(partFault('slider', other)).toMatch(/does not hold its thumb/);
  });
  it('the slider is cut into a track that stretches and a thumb that is whole; the scroll mark likewise', () => {
    const { track, thumb } = sliderParts(parseInterfaceSheet(slider('1,13,1,1')).pieces.get('slider')!);
    expect([rowsOf(track), rowsOf(thumb)]).toEqual([['.......', '.111111', '.......'], ['.222222222222', '1222222222222', '.222222222222']]);
    expect([track.fixed.left, track.fixed.right, track.least.w, thumb.least.w]).toEqual([1, 0, 2, 13]);
    // The thumb has no stretch: on device pixels it is itself, every pixel a square, at one to one and at three.
    expect(raster(pieceRects(thumb, 13, 3, 1), 13, 3)).toEqual(rowsOf(thumb));
    expect(raster(pieceRects(thumb, 39, 9, 3), 39, 9)).toEqual(enlarged(rowsOf(thumb), 3));
    const mark = scrollMarkParts(parseInterfaceSheet(scroll('1,1,15,2')).pieces.get('scroll-mark')!);
    expect([mark.thumb.h, mark.track.h, mark.track.fixed.top, mark.track.fixed.bottom, mark.thumb.least.h]).toEqual([15, 5, 0, 2, 15]);
    expect(raster(pieceRects(mark.thumb, 6, 30, 2), 6, 30)).toEqual(enlarged(rowsOf(mark.thumb), 2));
    expect(rowsOf(mark.track)[0]).toBe('.2.');
  });
});

describe('the measures a piece may ask for', () => {
  it('a least size over the most is refused; the most itself is read', () => {
    const head = (least: string): string => sheetWith(`piece tab-rest size=3,3 fixed=1,1,1,1 least=${least} inset=0,0,0,0 colours=1`, '111', '111', '111');
    expect(parseInterfaceSheet(head(`${MAX_PIECE_LEAST},${MAX_PIECE_LEAST}`)).pieces.has('tab-rest')).toBe(true);
    expect(() => parseInterfaceSheet(head(`${MAX_PIECE_LEAST + 1},3`))).toThrow(new Error(`line 14: piece tab-rest: its least size ${MAX_PIECE_LEAST + 1} by 3 is over the most (512 by 512)`));
  });
  it('a size that is no finite number is drawn at the least, and nothing throws', () => {
    const least = drawPiece(piece(), 6, 5);
    expect(drawPiece(piece(), Number.NaN, Number.NaN)).toEqual(least);
    expect(drawPiece(piece(), Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY)).toEqual(least);
  });
});

describe('the stand-in for each piece', () => {
  it('keeps every rule a sheet\'s piece must, by its own name', () => {
    for (const name of PIECE_NAMES) {
      const standIn = standInPiece(name, 2);
      expect([name, pieceFault(standIn), partFault(name, standIn)]).toEqual([name, undefined, undefined]);
      expect(standIn.colours).toEqual([2]);
    }
  });
  it('is the plain box for a frame or a button, with a clear middle', () => {
    expect(rowsOf(standInPiece('panel-frame', 1))).toEqual(['111', '1.1', '111']);
    expect(standInPiece('button-rest', 1)).toEqual(standInPiece('whole-view-frame', 1));
  });
  it('a switch can be read: off is a hollow thumb at the near end, on a solid one at the far end, each large enough to see', () => {
    const [off, on] = [standInPiece('switch-off', 1), standInPiece('switch-on', 1)];
    expect([off.w, off.h, on.w, on.h]).toEqual([22, 12, 22, 12]);
    expect(rowsOf(off)[5]).toBe('1.1......1...........1');
    expect(rowsOf(on)[5]).toBe('1...........11111111.1');
    expect(rowsOf(off)).not.toEqual(rowsOf(on));
  });
  it('the slider has a thumb a finger can see on its line, and the scroll mark a thumb over its track', () => {
    const { track, thumb } = sliderParts(standInPiece('slider', 1));
    expect([thumb.w, thumb.h, track.w]).toEqual([13, 13, 8]);
    expect(rowsOf(thumb)[0]).toBe('1111111111111');
    // Drawn, the thumb is the hollow box it is, not one column smeared across.
    expect(raster(pieceRects(thumb, 13, 13, 1), 13, 13)).toEqual(rowsOf(thumb));
    expect(rowsOf(thumb)[6]).toBe('1...........1');
    expect(rowsOf(track)[6]).toBe('11111111');
    const mark = scrollMarkParts(standInPiece('scroll-mark', 1));
    expect([mark.thumb.h, rowsOf(mark.thumb)[0], rowsOf(mark.track)[0]]).toEqual([15, '111', '.1.']);
  });
});
