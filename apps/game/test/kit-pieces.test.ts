// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { PIECE_NAMES, parseInterfaceSheet, pieceRects, sliderParts, standInPiece, type InterfaceSheet, type Piece } from '@cf/art-interface';
import { testInterfacePiecesText, testInterfaceSheetText } from '@cf/art-testparts';
import { currentSheet, installKit, kitScale, kitStyleText, onSheetChange, pieceGaps, placeholderSheet, skin, useSheet, wornPiece } from '../src/ui';
import { box, fillsOf, paintsOf, recordFills, setRatio, stubObservers, watching } from './support/kit-page';

stubObservers();
recordFills();
afterEach(() => { useSheet(null); setRatio(1); document.head.innerHTML = ''; document.body.innerHTML = ''; });

const block = (name: string, head: string, rows: readonly string[]): string => `\npiece ${name} ${head}\n${rows.join('\n')}\n`;
const BUTTON = block('button-rest', 'size=7,6 fixed=2,3,2,1 least=6,4 inset=1,2,3,0 colours=1,5,0', ['.111121', '1333321', '1333331', '1333331', '1333331', '2222222']);
const FOCUS = BUTTON.replace('button-rest', 'button-keyboard-focus');
const WINDOW = block('viewing-window-frame', 'size=6,6 fixed=2,2,2,2 least=5,5 inset=1,1,1,1 colours=1', ['..11..', '.1..1.', '1....1', '1....1', '.1..1.', '..11..']);
const sheetWith = (...blocks: string[]): InterfaceSheet => parseInterfaceSheet(testInterfaceSheetText() + blocks.join(''));
const withPieces = (): InterfaceSheet => parseInterfaceSheet(`${testInterfaceSheetText()}\n${testInterfacePiecesText()}`);
const valueOf = (text: string, name: string): string => new RegExp(`--${name}:(.*?);(?:--|\\})`).exec(text)?.[1] ?? `(no --${name})`;
const art = (n: number): string => `calc(${n}*var(--kit-px))`;
/** What the fixed-corner rule paints on a box, as the colour of each pixel in a sheet's palette. */
function ruled(sheet: InterfaceSheet, piece: Piece, w: number, h: number, k: number): string[][] {
  const rows = Array.from({ length: h }, () => new Array<string>(w).fill(''));
  for (const [x, y, rw, rh, value] of pieceRects(piece, w, h, k)) {
    for (let j = y; j < y + rh; j++) rows[j]!.fill(`#${sheet.palette.colours[piece.colours[value - 1]!]!.toString(16).padStart(6, '0')}`, x, x + rw);
  }
  return rows;
}
const worn = (name: Parameters<typeof skin>[0]): HTMLCanvasElement => document.body.appendChild(skin(name));

describe('kitScale', () => {
  it('is the pixel ratio to the nearest whole number, never under one', () => {
    expect([1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.625, 3, 3.5, 4].map(kitScale)).toEqual([1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4]);
    expect([0.5, 0, Number.NaN, Number.POSITIVE_INFINITY].map(kitScale)).toEqual([1, 1, 1, 1]);
  });
});

describe('kitStyleText', () => {
  it('one art pixel is a whole number of device pixels at every ratio', () => {
    for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3, 3.5]) {
      const length = valueOf(kitStyleText(placeholderSheet(), ratio, []), 'kit-px');
      expect(length.endsWith('px')).toBe(true);
      expect(Number.parseFloat(length) * ratio, `ratio ${ratio}`).toBeCloseTo(kitScale(ratio), 9);
    }
    expect(valueOf(kitStyleText(placeholderSheet(), 1, []), 'kit-px')).toBe('1px');
    // And one device pixel is given beside it, for a finger's target to be rounded up to.
    expect([1, 1.25, 2, 2.625].map((ratio) => Number.parseFloat(valueOf(kitStyleText(placeholderSheet(), ratio, []), 'kit-dpx')) * ratio)).toEqual([1, 1, 1, 1]);
  });
  it('gives a piece\'s inset, its least size and its own size, counted in art pixels', () => {
    const text = kitStyleText(sheetWith(BUTTON), 1, []);
    expect(text.startsWith(':root{') && text.endsWith('}')).toBe(true);
    // Top, right, bottom, left, as the stylesheet reads four measures: the inset was written left, right, top, bottom.
    expect(valueOf(text, 'kp-button-rest-pad')).toBe([3, 2, 0, 1].map(art).join(' '));
    expect(['w', 'h', 'nw', 'nh'].map((part) => valueOf(text, `kp-button-rest-${part}`))).toEqual([6, 4, 7, 6].map(art));
  });
  it('names every piece of the shared list, and tells the ones the sheet lacks', () => {
    const lacked: string[] = [];
    const text = kitStyleText(sheetWith(BUTTON), 1, lacked);
    expect(lacked).toEqual(PIECE_NAMES.filter((name) => name !== 'button-rest'));
    for (const name of PIECE_NAMES) expect(valueOf(text, `kp-${name}-w`), name).toMatch(/^calc\(\d+\*var\(--kit-px\)\)$/);
    const none: string[] = [];
    kitStyleText(withPieces(), 1, none);
    expect(none).toEqual([]);
  });
  it('gives the size of the slider\'s thumb and of the scroll mark\'s, from the sheet or from the stand-in', () => {
    const drawn = kitStyleText(withPieces(), 1, []);
    expect(['slider-thumb-w', 'slider-thumb-h', 'scroll-mark-thumb-w', 'scroll-mark-thumb-h'].map((name) => valueOf(drawn, `kp-${name}`))).toEqual([13, 12, 4, 15].map(art));
    const lacking = kitStyleText(placeholderSheet(), 1, []);
    expect(['slider-thumb-w', 'slider-thumb-h', 'scroll-mark-thumb-w', 'scroll-mark-thumb-h'].map((name) => valueOf(lacking, `kp-${name}`))).toEqual([13, 13, 3, 15].map(art));
    // A switch that is a stand-in is still as large as a switch.
    expect([valueOf(lacking, 'kp-switch-off-nw'), valueOf(lacking, 'kp-switch-off-nh')]).toEqual([art(22), art(12)]);
  });
  it('gives up the game\'s outline on a held button only where the sheet itself draws the piece of that hold', () => {
    expect(kitStyleText(sheetWith(FOCUS), 1, [])).toContain('--kit-focus-outline:none;');
    expect(kitStyleText(sheetWith(BUTTON), 1, [])).not.toContain('--kit-focus-outline');
    expect(kitStyleText(placeholderSheet(), 1, [])).not.toContain('--kit-focus-outline');
  });
  it('the frame of a window gives its outline, half a pixel inside its line, so art under it ends under that line', () => {
    const u = (n: number): string => `calc(${n}*var(--kit-px))`;
    const f = (n: number): string => `calc(100% - ${n}*var(--kit-px))`;
    expect(valueOf(kitStyleText(sheetWith(WINDOW), 1, []), 'kp-viewing-window-frame-clip')).toBe(`polygon(${[
      [u(1.5), u(2.5)], [u(1.5), u(1.5)], [u(2.5), u(1.5)], [u(2.5), u(0.5)], [f(2.5), u(0.5)], [f(2.5), u(1.5)], [f(1.5), u(1.5)], [f(1.5), u(2.5)],
      [f(1.5), f(2.5)], [f(1.5), f(1.5)], [f(2.5), f(1.5)], [f(2.5), f(0.5)], [u(2.5), f(0.5)], [u(2.5), f(1.5)], [u(1.5), f(1.5)], [u(1.5), f(2.5)],
    ].map((point) => point.join(' ')).join(',')})`);
  });
});

describe('a skin', () => {
  it('is a canvas hidden from a reader that says what it wears and when it shows', () => {
    const plain = skin('panel-frame');
    expect([plain.tagName, plain.className, plain.getAttribute('aria-hidden'), plain.dataset['piece'], plain.dataset['when']]).toEqual(['CANVAS', 'kit-skin', 'true', 'panel-frame', undefined]);
    expect(skin('button-pressed', 'pressed').dataset['when']).toBe('pressed');
  });
  it('is painted on the device pixels of its box by the fixed-corner rule, in the sheet\'s colours', () => {
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    const canvas = worn('button-rest');
    box(canvas, 20, 11);
    expect([canvas.width, canvas.height]).toEqual([20, 11]);
    expect(fillsOf(canvas).rows).toEqual(ruled(sheet, sheet.pieces.get('button-rest')!, 20, 11, 1));
    // The piece's own corner, a pixel each.
    expect(fillsOf(canvas).rows[0]!.slice(0, 3)).toEqual(['', '#e9edff', '#e9edff']);
  });
  it('at a ratio that is no whole number every art pixel of a corner is a whole square of device pixels', () => {
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    setRatio(2.625);
    const canvas = worn('button-rest');
    box(canvas, 53, 29, [7, 3]);
    const { rows } = fillsOf(canvas);
    expect([canvas.width, canvas.height]).toEqual([53, 29]);
    expect(rows).toEqual(ruled(sheet, sheet.pieces.get('button-rest')!, 53, 29, 3));
    // The clear corner pixel is 3 by 3, and the line beside it begins at the fourth device pixel.
    expect([0, 1, 2].map((y) => rows[y]!.slice(0, 4))).toEqual(new Array(3).fill(['', '', '', '#e9edff']));
    // No pixel holds any colour but the piece's own three.
    expect(new Set(rows.flat())).toEqual(new Set(['', '#e9edff', '#ffd27a', '#101018']));
  });
  it('the box is the browser\'s own count of device pixels where that agrees with its edges, and its edges where it does not', () => {
    useSheet(sheetWith(BUTTON));
    setRatio(2.625);
    const agreed = worn('button-rest');
    box(agreed, 53, 29, [0, 0], [54, 29]);
    expect([agreed.width, agreed.height]).toEqual([54, 29]);
    // A browser that emulates the ratio counts in CSS pixels: 20 by 11 here. The edges are right; the count is not.
    const emulated = worn('button-rest');
    box(emulated, 53, 29, [0, 0], [20, 11]);
    expect([emulated.width, emulated.height]).toEqual([53, 29]);
  });
  it('a piece the sheet lacks is painted as its stand-in, and nothing throws', () => {
    const canvas = worn('tab-chosen');
    box(canvas, 12, 10);
    const line = `#${placeholderSheet().palette.colours[placeholderSheet().palette.ramps['ink']![1]]!.toString(16).padStart(6, '0')}`;
    expect(fillsOf(canvas).rows[0]).toEqual(new Array(12).fill(line));
    expect(fillsOf(canvas).rows[5]).toEqual([line, ...new Array(10).fill(''), line]);
    expect(wornPiece('tab-chosen').piece).toEqual(standInPiece('tab-chosen', placeholderSheet().palette.ramps['ink']![1]));
  });
  it('wears the track or the thumb of a piece that is cut in two', () => {
    const sheet = withPieces();
    useSheet(sheet);
    expect(wornPiece('slider-thumb').piece).toEqual(sliderParts(sheet.pieces.get('slider')!).thumb);
    expect([wornPiece('slider-track').piece.w, wornPiece('scroll-mark-thumb').piece.h, wornPiece('scroll-mark-track').piece.h]).toEqual([8, 15, 6]);
  });
  it('is painted again when its box changes, and not when it is told of the same box', () => {
    useSheet(sheetWith(BUTTON));
    const canvas = worn('button-rest');
    box(canvas, 20, 11);
    box(canvas, 20, 11);
    expect(paintsOf(canvas)).toBe(1);
    box(canvas, 30, 11);
    expect([paintsOf(canvas), canvas.width]).toEqual([2, 30]);
  });
  it('tells what stands on it the device pixels of its box', () => {
    const told: number[][] = [];
    const canvas = document.body.appendChild(skin('slider-track', undefined, (w, h) => told.push([w, h])));
    box(canvas, 200, 22);
    box(canvas, 180, 22);
    expect(told).toEqual([[200, 22], [180, 22]]);
  });
  it('a skin not on show has no box and is not painted', () => {
    const canvas = worn('button-rest');
    box(canvas, 0, 0);
    expect(paintsOf(canvas)).toBe(0);
  });
  it('a part put on the page after it is made is painted when it arrives', () => {
    useSheet(sheetWith(BUTTON));
    const canvas = skin('button-rest');
    // The browser tells of a new element once while it is still off the page: that must not lose it.
    box(canvas, 0, 0);
    document.body.append(canvas);
    box(canvas, 20, 11);
    expect([paintsOf(canvas), canvas.width, canvas.height]).toEqual([1, 20, 11]);
  });
  it('a part taken off the page and put back is painted on the box it comes back to, even one of the size it left with', () => {
    useSheet(sheetWith(BUTTON));
    const canvas = worn('button-rest');
    box(canvas, 30, 11);
    canvas.remove();
    box(canvas, 0, 0);
    document.body.append(canvas);
    box(canvas, 20, 11);
    expect([paintsOf(canvas), canvas.width]).toEqual([2, 20]);
    canvas.remove();
    box(canvas, 0, 0);
    document.body.append(canvas);
    box(canvas, 20, 11);
    expect([paintsOf(canvas), canvas.width]).toEqual([3, 20]);
    expect(watching(canvas)).toHaveLength(1);
  });
});

describe('installKit', () => {
  it('writes one style element for the sheet in use and the page\'s ratio', () => {
    setRatio(2.625);
    const stop = installKit(document);
    const again = installKit(document);
    const styles = document.head.querySelectorAll('style[data-kit-pieces]');
    expect(styles).toHaveLength(1);
    expect(styles[0]!.textContent).toBe(kitStyleText(placeholderSheet(), 2.625, []));
    again();
    stop();
  });
  it('a skin off the page when another sheet comes into use is not painted then, and is painted from that sheet when it comes back', () => {
    const stop = installKit(document);
    const canvas = worn('button-rest');
    box(canvas, 20, 11);
    canvas.remove();
    box(canvas, 0, 0);
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    expect(paintsOf(canvas)).toBe(1);
    document.body.append(canvas);
    box(canvas, 20, 11);
    expect(fillsOf(canvas).rows).toEqual(ruled(sheet, sheet.pieces.get('button-rest')!, 20, 11, 1));
    stop();
  });
  it('when another sheet comes into use the style is written again and every skin painted again', () => {
    const stop = installKit(document);
    const canvas = worn('button-rest');
    box(canvas, 20, 11);
    const before = fillsOf(canvas).rows;
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    expect(document.head.querySelector('style[data-kit-pieces]')!.textContent).toBe(kitStyleText(sheet, 1, []));
    expect(fillsOf(canvas).rows).toEqual(ruled(sheet, sheet.pieces.get('button-rest')!, 20, 11, 1));
    expect(fillsOf(canvas).rows).not.toEqual(before);
    stop();
  });
  it('pieceGaps names the pieces the sheet in use lacks, and no others', () => {
    const stop = installKit(document);
    expect(pieceGaps).toEqual(PIECE_NAMES);
    useSheet(sheetWith(BUTTON));
    expect(pieceGaps).toEqual(PIECE_NAMES.filter((name) => name !== 'button-rest'));
    useSheet(withPieces());
    expect(pieceGaps).toEqual([]);
    useSheet(null);
    expect(pieceGaps).toEqual(PIECE_NAMES);
    stop();
  });
  it('when the pixel ratio changes the style is written and every skin painted for the new one', () => {
    const asked: Array<{ query: string; listeners: Set<() => void> }> = [];
    (window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => {
      const one = { query, listeners: new Set<() => void>() };
      asked.push(one);
      return { addEventListener: (_: string, told: () => void) => one.listeners.add(told), removeEventListener: (_: string, told: () => void) => one.listeners.delete(told) };
    };
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    const stop = installKit(document);
    const canvas = worn('button-rest');
    box(canvas, 20, 11);
    expect(asked.map((one) => one.query)).toEqual(['(resolution: 1dppx)']);
    setRatio(2);
    for (const told of [...asked[0]!.listeners]) told();
    expect(document.head.querySelector('style[data-kit-pieces]')!.textContent).toBe(kitStyleText(sheet, 2, []));
    // The same box is twice the device pixels at twice the ratio: the picture is 40 by 22 now, not the 20 by 11 it was.
    expect([canvas.width, canvas.height]).toEqual([40, 22]);
    expect(fillsOf(canvas).rows).toEqual(ruled(sheet, sheet.pieces.get('button-rest')!, 40, 22, 2));
    // It listens for the ratio it has now, and no longer for the one it had.
    expect([asked.map((one) => one.query), asked[0]!.listeners.size, asked[1]!.listeners.size]).toEqual([['(resolution: 1dppx)', '(resolution: 2dppx)'], 0, 1]);
    stop();
    expect(asked[1]!.listeners.size).toBe(0);
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });
  it('given up, the style is gone and a later sheet writes nothing', () => {
    installKit(document)();
    useSheet(sheetWith(BUTTON));
    expect(document.head.querySelector('style[data-kit-pieces]')).toBeNull();
  });
});

describe('a watcher of the sheet', () => {
  it('is told of each sheet that comes into use, until it gives that up', () => {
    let told = 0;
    const stop = onSheetChange(() => { told += 1; });
    useSheet(sheetWith(BUTTON));
    stop();
    useSheet(null);
    expect(told).toBe(1);
  });
  it('one that fails does not stop the sheet coming into use, nor the watchers after it', () => {
    let told = 0;
    const stops = [onSheetChange(() => { throw new Error('a watcher failed'); }), onSheetChange(() => { told += 1; })];
    const sheet = sheetWith(BUTTON);
    expect(() => useSheet(sheet)).not.toThrow();
    expect([currentSheet(), told]).toEqual([sheet, 1]);
    for (const stop of stops) stop();
  });
});
