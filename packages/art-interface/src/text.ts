import type { PixelBuffer } from '@cf/art-compose';
import { BOX_GLYPH, STAND_IN_ICON } from './sheet';
import type { DisplayFont, Drawing, Glyph, InterfaceSheet } from './sheet';
import { standInPiece } from './piece';
import type { Piece } from './piece';

/** What a caller asked for that the sheet lacks, one entry per use: glyph code points, icon names, element names. */
export interface Gaps { glyphs: number[]; icons: string[]; elements: string[] }

/** The glyph drawn for each character of the text, in order; `missing` holds the code point where it is the box. */
function glyphsOf(font: DisplayFont, text: string): Array<{ glyph: Glyph; missing: number | null }> {
  const box = font.glyphs.get(BOX_GLYPH);
  if (box === undefined) throw new Error('the font has no box glyph');
  const out: Array<{ glyph: Glyph; missing: number | null }> = [];
  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? BOX_GLYPH;
    const glyph = font.glyphs.get(codePoint);
    out.push(glyph === undefined ? { glyph: box, missing: codePoint } : { glyph, missing: null });
  }
  return out;
}

const widthOf = (gap: number, glyphs: ReadonlyArray<{ glyph: Glyph }>): number =>
  glyphs.reduce((w, { glyph }) => w + glyph.w, 0) + gap * Math.max(0, glyphs.length - 1);

/** One line of text: the glyph widths plus the gap between neighbours (the font's own, unless `gap` gives another),
 *  and the font's line height. */
export function measureText(font: DisplayFont, text: string, gap: number = font.gap): { w: number; h: number } {
  return { w: widthOf(gap, glyphsOf(font, text)), h: font.line };
}

/** Whether the font draws every character of the text: none of it would be the box. */
export function fontDraws(font: DisplayFont, text: string): boolean {
  return glyphsOf(font, text).every(({ missing }) => missing === null);
}

/**
 * One line of text as pixel values (0 transparent, 1 to 4 the glyphs' ramp), exactly as large as measureText says:
 * each glyph placed from the top of the line box, left to right, the font's gap apart (or `gap`, when given).
 * A missing glyph draws the U+FFFD box and is counted.
 */
export function drawText(font: DisplayFont, text: string, gaps: Gaps, gap: number = font.gap): PixelBuffer {
  const glyphs = glyphsOf(font, text);
  const w = widthOf(gap, glyphs);
  const pixels = new Uint8Array(w * font.line);
  let x = 0;
  for (const { glyph, missing } of glyphs) {
    if (missing !== null) gaps.glyphs.push(missing);
    for (let gy = 0; gy < glyph.h; gy++) {
      for (let gx = 0; gx < glyph.w; gx++) pixels[gy * w + x + gx] = glyph.pixels[gy * glyph.w + gx] ?? 0;
    }
    x += glyph.w + gap;
  }
  return { w, h: font.line, pixels };
}

/** A missing icon draws the icon named 'missing' and is counted. */
export function iconOrStandIn(sheet: InterfaceSheet, name: string, gaps: Gaps): Drawing {
  const found = sheet.icons.get(name);
  if (found !== undefined) return found;
  gaps.icons.push(name);
  const standIn = sheet.icons.get(STAND_IN_ICON);
  if (standIn === undefined) throw new Error('the sheet has no stand-in icon');
  return standIn;
}

/** A missing piece draws a plain box in the sheet's `ink` ramp (its second colour about its last) and is counted. */
export function pieceOrStandIn(sheet: InterfaceSheet, name: string, lacked: string[]): Piece {
  const found = sheet.pieces.get(name);
  if (found !== undefined) return found;
  lacked.push(name);
  const ink = Object.hasOwn(sheet.palette.ramps, 'ink') ? sheet.palette.ramps['ink'] : undefined;
  return standInPiece(ink?.[1] ?? 0, ink?.[3] ?? 0);
}
