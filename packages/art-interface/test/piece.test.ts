import { describe, expect, it } from 'vitest';
import { drawPiece, parseInterfaceSheet, pieceOrStandIn, PIECE_NAMES, slicePiece, standInPiece } from '../src/index';
import type { Piece } from '../src/index';

/** A sheet with one piece, as lines; tests change one thing in it. The piece is 7 by 6: a cut top-left corner, a
 *  mark in its top-right corner, a second line colour along its foot, and one flat field. */
const HEAD = 'piece button-rest size=7,6 fixed=2,3,2,2 least=6,5 inset=1,1,1,1 colours=1,5,0';
const SMALL = [
  'interface 1',            // 1
  'palette',                // 2
  'colour 0 101018',        // 3
  'colour 1 e9edff',        // 4
  'colour 5 ffd27a',        // 5
  'ramp ink 1 1 1 0',       // 6
  'font display line=6 base=5 gap=1 space=3', // 7
  'glyph U+FFFD',           // 8
  '111',                    // 9
  '',                       // 10
  'icon missing size=1',    // 11
  '5',                      // 12
  '',                       // 13
  HEAD,                     // 14
  '.111121',                // 15
  '1333321',                // 16
  '1333331',                // 17
  '1333331',                // 18
  '1333331',                // 19
  '2222222',                // 20
];
const sheetOf = (lines: readonly string[]): string => lines.join('\n');
const withLine = (n: number, text: string): string => sheetOf(SMALL.map((l, i) => (i === n - 1 ? text : l)));
const withHead = (field: string, value: string): string => withLine(14, HEAD.replace(new RegExp(`${field}=[^ ]+`), `${field}=${value}`));
const rowsOf = (picture: { w: number; h: number; pixels: Uint8Array }): string[] =>
  Array.from({ length: picture.h }, (_, y) => [...picture.pixels.subarray(y * picture.w, (y + 1) * picture.w)].map((v) => (v === 0 ? '.' : String(v))).join(''));
const piece = (): Piece => parseInterfaceSheet(sheetOf(SMALL)).pieces.get('button-rest')!;

describe('a piece in the interface sheet', () => {
  it('is read with its size, rows, margins, least size, inset and colours', () => {
    const sheet = parseInterfaceSheet(sheetOf(SMALL));
    expect([...sheet.pieces.keys()]).toEqual(['button-rest']);
    const read = sheet.pieces.get('button-rest')!;
    expect(rowsOf(read)).toEqual(SMALL.slice(14));
    expect({ ...read, pixels: null }).toEqual({ w: 7, h: 6, pixels: null, colours: [1, 5, 0],
      fixed: { left: 2, right: 3, top: 2, bottom: 2 }, least: { w: 6, h: 5 }, inset: { left: 1, right: 1, top: 1, bottom: 1 } });
  });
  it('a sheet with no piece has none, and is as good a sheet', () => {
    expect(parseInterfaceSheet(sheetOf(SMALL.slice(0, 12))).pieces.size).toBe(0);
  });
  it('the shared list names the 24 pieces of the kit, each once, each a name the sheet can hold', () => {
    expect(PIECE_NAMES).toHaveLength(24);
    expect(new Set(PIECE_NAMES).size).toBe(24);
    // The two pieces the app cuts in two have a rule of their own, proved with them (piece-device.test.ts).
    for (const name of PIECE_NAMES.filter((one) => one !== 'slider' && one !== 'scroll-mark')) expect(parseInterfaceSheet(withLine(14, HEAD.replace('button-rest', name))).pieces.has(name)).toBe(true);
  });
  it.each([
    ['a field left out', withLine(14, HEAD.replace(' inset=1,1,1,1', '')), 'line 14: piece needs size, fixed, least, inset and colours'],
    ['a field given twice', withLine(14, `${HEAD} least=6,5`), 'line 14: bad option least'],
    ['a field it does not have', withLine(14, `${HEAD} anchor=0,0`), 'line 14: bad option anchor'],
    ['a bad name', withLine(14, HEAD.replace('button-rest', 'Button')), 'line 14: bad name Button'],
    ['a size of one number', withHead('size', '7'), 'line 14: size takes 2 numbers'],
    ['margins of three numbers', withHead('fixed', '2,3,2'), 'line 14: fixed takes 4 numbers'],
    ['a measure that is no whole number', withHead('least', '6,5.5'), 'line 14: expected an integer'],
    ['a size of nothing', withHead('size', '0,6'), 'line 14: bad piece size 0 by 6'],
    ['a size over the most', withHead('size', '129,6'), 'line 14: bad piece size 129 by 6'],
    ['rows that are not its size', withHead('size', '7,5'), 'line 14: piece button-rest is 7 by 6, not 7 by 5'],
    ['a ragged row', withLine(17, '133333'), 'line 17: row width 6 differs from 7'],
    ['a value above its colours', withLine(17, '1334331'), "line 17: pixel value '4' is above 3"],
    ['a colour the palette lacks', withHead('colours', '1,5,7'), 'line 14: piece button-rest uses colour 7, which is not defined'],
    ['a colour listed twice', withHead('colours', '1,5,1'), 'line 14: piece button-rest: it lists the colour 1 twice'],
    ['a colour no pixel uses', withHead('colours', '1,5,0,3').replace('colour 5 ffd27a', 'colour 5 ffd27a\ncolour 3 000000'), 'line 15: piece button-rest: it lists the colour 3 and no pixel uses it'],
    ['a margin below 0', withHead('fixed', '-1,3,2,2'), 'line 14: piece button-rest: its fixed left margin is below 0'],
    ['margins with no column between', withHead('fixed', '4,3,2,2'), 'line 14: piece button-rest: its fixed left and right margins (4 and 3) leave no column between them in a width of 7'],
    ['margins with no row between', withHead('fixed', '2,3,3,3'), 'line 14: piece button-rest: its fixed top and bottom margins (3 and 3) leave no row between them in a height of 6'],
    ['a least size under its margins', withHead('least', '5,5'), 'line 14: piece button-rest: its least size 5 by 5 is under its margins and one pixel between them (6 by 5)'],
    ['an inset below 0', withHead('inset', '1,1,-1,1'), 'line 14: piece button-rest: its top inset is below 0'],
    ['insets that leave no room', withHead('inset', '3,3,1,1'), 'line 14: piece button-rest: its insets leave no room for contents at its least size (6 by 5)'],
    ['a mark inside the stretch of a row', withHead('fixed', '2,1,2,2'), 'line 14: piece button-rest: row 1 is not the same all along between its left and right cuts (column 6 differs from column 3)'],
    ['a mark inside the stretch of a column', withLine(18, '2333331'), 'line 14: piece button-rest: column 1 is not the same all along between its top and bottom cuts (row 4 differs from row 3)'],
    ['the same name twice', sheetOf([...SMALL, '', ...SMALL.slice(13)]), 'line 22: duplicate piece button-rest'],
  ])('refuses %s', (_what, text, message) => {
    expect(() => parseInterfaceSheet(text)).toThrow(new Error(message));
  });
});

describe('drawPiece', () => {
  it('at its own size it is the piece as drawn', () => {
    expect(rowsOf(drawPiece(piece(), 7, 6))).toEqual(SMALL.slice(14));
  });
  it('wider and taller, the corners are drawn once, the edges repeat along their length and the middle fills', () => {
    expect(rowsOf(drawPiece(piece(), 11, 9))).toEqual([
      '.1111111121',
      '13333333321',
      '13333333331',
      '13333333331',
      '13333333331',
      '13333333331',
      '13333333331',
      '13333333331',
      '22222222222',
    ]);
  });
  it('at its least size it keeps every corner whole', () => {
    expect(rowsOf(drawPiece(piece(), 6, 5))).toEqual(['.11121', '133321', '133331', '133331', '222222']);
  });
  it('asked for less than its least, it is drawn at its least: larger than asked, never broken', () => {
    expect(drawPiece(piece(), 2, 1)).toEqual(drawPiece(piece(), 6, 5));
    expect(drawPiece(piece(), 2, 8).h).toBe(8);
  });
  it('every size from the least up is drawn at exactly that size, with the four corners of the piece', () => {
    const own = drawPiece(piece(), 7, 6);
    for (let w = 6; w <= 40; w++) for (let h = 5; h <= 20; h++) {
      const drawn = drawPiece(piece(), w, h);
      expect([drawn.w, drawn.h, drawn.pixels.length]).toEqual([w, h, w * h]);
      expect([drawn.pixels[0], drawn.pixels[w - 2], drawn.pixels[(h - 1) * w], drawn.pixels[h * w - 1]]).toEqual([own.pixels[0], own.pixels[5], own.pixels[35], own.pixels[41]]);
    }
  });
});

describe('slicePiece', () => {
  it('a part with some of the stretch still stretches, with the margins that fall inside it', () => {
    const left = slicePiece(piece(), 0, 0, 4, 6);
    expect(rowsOf(left)).toEqual(['.111', '1333', '1333', '1333', '1333', '2222']);
    expect([left.fixed, left.least]).toEqual([{ left: 2, right: 0, top: 2, bottom: 2 }, { w: 3, h: 5 }]);
    expect(rowsOf(drawPiece(left, 6, 6))[0]).toBe('.11111');
  });
  it('a part that is all margin is drawn only at its own size', () => {
    const cap = slicePiece(piece(), 4, 0, 7, 6);
    expect(rowsOf(cap).slice(0, 2)).toEqual(['121', '321']);
    // All of it is margin but its last column, so every pixel of it is drawn where it lies.
    expect([cap.fixed.left, cap.fixed.right, cap.least.w]).toEqual([2, 0, 3]);
    expect(rowsOf(drawPiece(cap, 3, 6))).toEqual(rowsOf(cap));
    expect(rowsOf(drawPiece(cap, 5, 6))[0]).toBe('12111');
    expect(drawPiece(cap, 3, 9).h).toBe(9);
  });
  it('refuses a part that is empty or leaves the piece', () => {
    expect(() => slicePiece(piece(), 3, 0, 3, 6)).toThrow(RangeError);
    expect(() => slicePiece(piece(), 0, 0, 8, 6)).toThrow(RangeError);
  });
});

describe('a piece the sheet lacks', () => {
  it('is a plain box, a line of the ink ramp about a clear middle, and is counted; a piece the sheet draws is itself, and is not', () => {
    const sheet = parseInterfaceSheet(sheetOf(SMALL));
    const lacked: string[] = [];
    expect(pieceOrStandIn(sheet, 'button-rest', lacked)).toBe(sheet.pieces.get('button-rest'));
    expect(lacked).toEqual([]);
    const standIn = pieceOrStandIn(sheet, 'tab-rest', lacked);
    expect(lacked).toEqual(['tab-rest']);
    expect(standIn).toEqual(standInPiece('tab-rest', 1));
    expect(rowsOf(drawPiece(standIn, 9, 9))).toEqual(['111111111', ...Array.from({ length: 7 }, () => '1.......1'), '111111111']);
  });
});
