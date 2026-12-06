// @vitest-environment jsdom
import { crc32, inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { PIECE_NAMES, drawPiece, parseInterfaceSheet, standInPiece, type InterfaceSheet } from '@cf/art-interface';
import { testInterfaceSheetText } from '@cf/art-testparts';
import { SCROLL_THUMB_PX, SLIDER_THUMB_PX, encodePng, installPieces, pieceGaps, piecesStyleText, placeholderSheet, pngAddress, skin, useSheet } from '../src/ui';

afterEach(() => { useSheet(null); pieceGaps.length = 0; document.head.innerHTML = ''; });

/** A PNG as its chunks and, from them, the colour (0xRRGGBB) of each pixel, null where it is clear. Every chunk's
 *  check sum is checked as a browser checks it, and the packed pixels' own as inflating checks it. */
function decode(bytes: Uint8Array): { w: number; h: number; colours: Array<number | null>; kinds: string[] } {
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = new Map<string, Uint8Array>();
  const kinds: string[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    expect(view.getUint32(at + 8 + length), `the check sum of ${kind}`).toBe(crc32(bytes.subarray(at + 4, at + 8 + length)));
    chunks.set(kind, bytes.subarray(at + 8, at + 8 + length));
    kinds.push(kind);
    at += 12 + length;
  }
  const head = chunks.get('IHDR')!;
  const [w, h] = [new DataView(head.buffer, head.byteOffset).getUint32(0), new DataView(head.buffer, head.byteOffset).getUint32(4)];
  expect([...head.subarray(8)]).toEqual([8, 3, 0, 0, 0]);
  const palette = chunks.get('PLTE')!;
  const clear = chunks.get('tRNS')!;
  const raw = inflateSync(chunks.get('IDAT')!);
  expect(raw.length).toBe(h * (w + 1));
  const colours: Array<number | null> = [];
  for (let y = 0; y < h; y++) {
    expect(raw[y * (w + 1)]).toBe(0);
    for (let x = 0; x < w; x++) {
      const index = raw[y * (w + 1) + 1 + x]!;
      colours.push(index < clear.length && clear[index] === 0 ? null : (palette[index * 3]! << 16) | (palette[index * 3 + 1]! << 8) | palette[index * 3 + 2]!);
    }
  }
  return { w, h, colours, kinds };
}
const decodeAddress = (address: string): ReturnType<typeof decode> => {
  expect(address.startsWith('data:image/png;base64,')).toBe(true);
  return decode(Uint8Array.from(atob(address.slice('data:image/png;base64,'.length)), (c) => c.charCodeAt(0)));
};

describe('encodePng', () => {
  it('is a PNG a decoder reads back to the same picture: each value in its colour, 0 clear', () => {
    const picture = { w: 3, h: 2, pixels: [0, 1, 2, 2, 1, 0] };
    const read = decode(encodePng(picture, [0x112233, 0xffe3a0]));
    expect(read).toEqual({ w: 3, h: 2, colours: [null, 0x112233, 0xffe3a0, 0xffe3a0, 0x112233, null], kinds: ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'] });
  });
  it('the same picture is the same bytes, and another picture is not', () => {
    const picture = { w: 2, h: 1, pixels: [1, 0] };
    expect(encodePng(picture, [0xff0000])).toEqual(encodePng({ ...picture }, [0xff0000]));
    expect(encodePng(picture, [0xff0000])).not.toEqual(encodePng({ w: 2, h: 1, pixels: [0, 1] }, [0xff0000]));
    expect(encodePng(picture, [0xff0000])).not.toEqual(encodePng(picture, [0x00ff00]));
  });
  it('a value above the colours is clear, never another colour', () => {
    expect(decode(encodePng({ w: 2, h: 1, pixels: [2, 1] }, [0xabcdef])).colours).toEqual([null, 0xabcdef]);
  });
  it('a picture too large for one stored block reads back whole', () => {
    const [w, h] = [300, 300];
    const pixels = Uint8Array.from({ length: w * h }, (_, i) => (i % 7 === 0 ? 0 : 1 + (i % 2)));
    const read = decode(encodePng({ w, h, pixels }, [0x010203, 0x040506]));
    expect(read.colours).toEqual([...pixels].map((value) => (value === 0 ? null : value === 1 ? 0x010203 : 0x040506)));
  });
  it('refuses a picture with no pixels', () => {
    expect(() => encodePng({ w: 0, h: 4, pixels: [] }, [1])).toThrow(RangeError);
  });
  it('pngAddress is that PNG as an address', () => {
    expect(decodeAddress(pngAddress({ w: 1, h: 1, pixels: [1] }, [0x58d9db])).colours).toEqual([0x58d9db]);
  });
});

const block = (name: string, head: string, rows: readonly string[]): string => `\npiece ${name} ${head}\n${rows.join('\n')}\n`;
const BUTTON = block('button-rest', 'size=7,6 fixed=2,3,2,1 least=6,4 inset=1,2,3,0 colours=1,5,0', ['.111121', '1333321', '1333331', '1333331', '1333331', '2222222']);
/** A slider 20 wide (a track of 7, a thumb of 13) and a scroll mark 20 high (a thumb of 15, a track of 5). */
const SLIDER = block('slider', 'size=20,3 fixed=1,14,1,1 least=16,3 inset=0,0,0,0 colours=1,5', ['.......2222222222222', '.1111112222222222222', '.......2222222222222']);
const SCROLL = block('scroll-mark', 'size=3,20 fixed=1,1,15,2 least=3,18 inset=0,0,0,0 colours=5,1', [...Array.from({ length: 15 }, () => '111'), ...Array.from({ length: 5 }, () => '.2.')]);
const WINDOW = block('viewing-window-frame', 'size=6,6 fixed=2,2,2,2 least=5,5 inset=1,1,1,1 colours=1', ['..11..', '.1..1.', '1....1', '1....1', '.1..1.', '..11..']);
const sheetWith = (...blocks: string[]): InterfaceSheet => parseInterfaceSheet(testInterfaceSheetText() + blocks.join(''));
const valueOf = (text: string, name: string): string => new RegExp(`--kp-${name}:(.*?);(?:--kp-|\\})`).exec(text)?.[1] ?? `(no --kp-${name})`;

describe('piecesStyleText', () => {
  it('gives a piece as a border image cut at its margins, with its inset, its least size and its own size', () => {
    const sheet = sheetWith(BUTTON);
    const text = piecesStyleText(sheet, []);
    expect(text.startsWith(':root{') && text.endsWith('}')).toBe(true);
    const image = valueOf(text, 'button-rest');
    // Top, right, bottom, left, as the stylesheet reads four measures: the margins were written left, right, top, bottom.
    expect(image).toMatch(/^url\("data:image\/png;base64,[A-Za-z0-9+/=]+"\) 2 3 1 2 fill \/ 2px 3px 1px 2px \/ 0 repeat$/);
    expect(['pad', 'w', 'h', 'nw', 'nh'].map((part) => valueOf(text, `button-rest-${part}`))).toEqual(['3px 2px 0px 1px', '6px', '4px', '7px', '6px']);
    // The picture at that address is the piece as drawn, in the palette's colours.
    const piece = sheet.pieces.get('button-rest')!;
    const read = decodeAddress(/url\("([^"]+)"\)/.exec(image)![1]!);
    expect([read.w, read.h]).toEqual([7, 6]);
    expect(read.colours).toEqual([...drawPiece(piece, 7, 6).pixels].map((value) => (value === 0 ? null : sheet.palette.colours[piece.colours[value - 1]!]!)));
  });
  it('names every piece of the shared list; the ones the sheet lacks are the plain box, and are told', () => {
    const lacked: string[] = [];
    const sheet = sheetWith(BUTTON);
    const text = piecesStyleText(sheet, lacked);
    expect(lacked).toEqual(PIECE_NAMES.filter((name) => name !== 'button-rest'));
    const box = standInPiece(sheet.palette.ramps['ink']![1]);
    for (const name of lacked) {
      expect(valueOf(text, name), name).toMatch(/ 1 1 1 1 fill \/ 1px 1px 1px 1px \/ 0 repeat$/);
      expect([valueOf(text, `${name}-w`), valueOf(text, `${name}-pad`)], name).toEqual(['9px', '4px 4px 4px 4px']);
    }
    const read = decodeAddress(/url\("([^"]+)"\)/.exec(valueOf(text, 'tab-rest'))![1]!);
    expect(read.colours).toEqual([...box.pixels].map((value) => (value === 0 ? null : sheet.palette.colours[box.colours[value - 1]!]!)));
    // Its middle is clear: laid over a view, it hides nothing of it.
    expect(read.colours[4]).toBeNull();
    // With every piece drawn, nothing is told.
    const none: string[] = [];
    piecesStyleText(sheetWith(...PIECE_NAMES.map((name) => BUTTON.replace('button-rest', name))), none);
    expect(none).toEqual([]);
  });
  it('the slider gives its track and its thumb apart, and the scroll mark its own', () => {
    const text = piecesStyleText(sheetWith(SLIDER, SCROLL), []);
    expect([SLIDER_THUMB_PX, SCROLL_THUMB_PX]).toEqual([13, 15]);
    expect([valueOf(text, 'slider-thumb-w'), valueOf(text, 'slider-thumb-h')]).toEqual(['13px', '3px']);
    const thumb = decodeAddress(/url\("([^"]+)"\)/.exec(valueOf(text, 'slider-thumb'))![1]!);
    expect([thumb.w, thumb.h, new Set(thumb.colours).size]).toEqual([13, 3, 1]);
    // The track is the first 7 columns, and stretches between its one fixed column and none.
    expect(valueOf(text, 'slider-track')).toMatch(/ 1 1 1 1 fill \/ 1px 1px 1px 1px \/ 0 repeat$/);
    expect(decodeAddress(/url\("([^"]+)"\)/.exec(valueOf(text, 'slider-track'))![1]!).w).toBe(7);
    expect([valueOf(text, 'scroll-mark-thumb-w'), valueOf(text, 'scroll-mark-thumb-h')]).toEqual(['3px', '15px']);
    expect(valueOf(text, 'scroll-mark-track')).toMatch(/ 0 1 2 1 fill \/ 0px 1px 2px 1px \/ 0 repeat$/);
    expect(decodeAddress(/url\("([^"]+)"\)/.exec(valueOf(text, 'scroll-mark-track'))![1]!).h).toBe(5);
  });
  it('a slider the sheet lacks is one plain box for its track and its thumb, and nothing throws', () => {
    const text = piecesStyleText(placeholderSheet(), []);
    expect([valueOf(text, 'slider-thumb-w'), valueOf(text, 'scroll-mark-thumb-h')]).toEqual(['3px', '3px']);
  });
  it('the frame of a window gives its outline, so art under it ends at its cut corners', () => {
    const text = piecesStyleText(sheetWith(WINDOW), []);
    expect(valueOf(text, 'viewing-window-frame-clip')).toBe('polygon(1px 2px,1px 1px,2px 1px,2px 0px,calc(100% - 2px) 0px,calc(100% - 2px) 1px,calc(100% - 1px) 1px,calc(100% - 1px) 2px,'
      + 'calc(100% - 1px) calc(100% - 2px),calc(100% - 1px) calc(100% - 1px),calc(100% - 2px) calc(100% - 1px),calc(100% - 2px) 100%,2px 100%,2px calc(100% - 1px),1px calc(100% - 1px),1px calc(100% - 2px))');
  });
});

describe('installPieces', () => {
  it('writes one style element, and writes it again when another sheet comes into use', () => {
    const stop = installPieces(document);
    installPieces(document);
    const styles = document.head.querySelectorAll('style[data-kit-pieces]');
    expect(styles).toHaveLength(1);
    expect(styles[0]!.textContent).toBe(piecesStyleText(placeholderSheet(), []));
    expect(pieceGaps).toEqual(PIECE_NAMES);
    const sheet = sheetWith(BUTTON);
    useSheet(sheet);
    expect(styles[0]!.textContent).toBe(piecesStyleText(sheet, []));
    // A name is recorded once, however often it is asked for.
    expect(pieceGaps).toEqual(PIECE_NAMES);
    stop();
    expect(document.head.querySelector('style[data-kit-pieces]')).toBeNull();
  });
  it('once given up, a later sheet writes nothing', () => {
    installPieces(document)();
    useSheet(sheetWith(BUTTON));
    expect(document.head.querySelector('style[data-kit-pieces]')).toBeNull();
  });
});

describe('skin', () => {
  it('is hidden from a reader, and wears the piece it is given whatever the state', () => {
    expect([skin().className, skin().getAttribute('aria-hidden'), skin().style.getPropertyValue('--skin')]).toEqual(['kit-skin', 'true', '']);
    expect(skin('tile-brackets').style.getPropertyValue('--skin')).toBe('var(--kp-tile-brackets)');
  });
});
