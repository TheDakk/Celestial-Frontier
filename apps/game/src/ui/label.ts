/* A label in the pixel display face: the words of a control, a name, a number, a title. Each word is a picture of
   its own, so the browser breaks a long label between words as it would any text and the control grows by a line.
   The letters are shown at a whole multiple of the kit's art pixel (--kit-px, itself a whole number of device
   pixels): --label-scale for a label, --display-scale for a title. A reader is given the text as it was written. Running sentences are not labels: they stay in the device face. */
import { drawText, fontDraws } from '@cf/art-interface';
import { displayRarity } from '@cf/domain-speciestraits';
import { paintPixels } from '../platform/canvas';
import { hideVisually } from './hidden';
import { currentSheet } from './sheet-source';

/** `label`: a control, a name, a number. `title`: the heading of a screen, a multiple larger. */
export type LabelSize = 'label' | 'title';
/** The colours of the letters: `ink` plain, `gold` a title or a chosen thing, `cyan` a value, `dim` a thing at rest or refused. */
export type LabelTone = 'ink' | 'gold' | 'cyan' | 'dim';
export interface LabelOptions {
  size?: LabelSize; tone?: LabelTone; /** One pixel between letters in place of two: a dock name, a compact caption. */ tight?: boolean;
  /** A raw rarity grade, 0 to 14: the letters are in that rarity's own colour, of the game's rarity table (the one
   *  colour for every step of the letters: the table has no ramp), in place of the tone's. */
  rarity?: number;
}

/** The pixels between the letters of a label, and of a tight one. The font's own gap is for the map's captions. */
export const LABEL_TRACKING = Object.freeze({ plain: 2, tight: 1 });
/** A line of label is this many pixels higher than the font's line box, so wrapped lines stand clear of each other. */
export const LABEL_LEADING = 2;

/** The ramp each tone is drawn in, and how many steps into it the letters start. A sheet without the ramp uses `ink`. */
const TONES: Readonly<Record<LabelTone, readonly [ramp: string, from: number]>> = Object.freeze({ ink: ['ink', 0], gold: ['accent', 0], cyan: ['selection', 1], dim: ['ink', 2] });

/** The colour of a rarity, from the game's own table; null for a grade the table does not hold. */
function rarityColour(grade: number | undefined): number | null {
  if (grade === undefined || !Number.isInteger(grade) || grade < 0 || grade > 14) return null;
  const hex = displayRarity(grade)?.hex;
  return typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : null;
}

function coloursOf(tone: LabelTone, rarity?: number): number[] {
  const own = rarityColour(rarity);
  if (own !== null) return [0, own, own, own, own];
  const { palette } = currentSheet();
  const [name, from] = TONES[tone];
  const ramp = (Object.hasOwn(palette.ramps, name) ? palette.ramps[name] : undefined) ?? palette.ramps['ink'] ?? [0, 0, 0, 0];
  return [0, ...[0, 1, 2, 3].map((step) => palette.colours[ramp[Math.min(step + from, 3)] ?? 0] ?? 0)];
}

/**
 * A label. Its letters are capitals, as the interface letters every label. Where the display face has a glyph for
 * every character, each word is a canvas hidden from a reader and the text sits beside them, out of sight, so the
 * label's content is exactly its text. Where it lacks one (another script, an accented letter) the whole label is
 * set in the device face instead, at a whole pixel size that follows the same multiple: never a box among letters.
 * The text is the caller's own, already in the player's language: the label is marked `data-l10n-skip`.
 */
export function label(text: string, opts: LabelOptions = {}): HTMLElement {
  const el = document.createElement('span');
  const tone = opts.tone ?? 'ink';
  el.className = `kit-label display-text${opts.size === 'title' ? ' kit-label-title' : ''}`;
  el.dataset['tone'] = tone;
  if (rarityColour(opts.rarity) !== null) el.dataset['rarity'] = String(opts.rarity);
  el.setAttribute('data-l10n-skip', '');
  const { font } = currentSheet();
  el.style.setProperty('--line-gap', String(LABEL_LEADING));
  const capitals = text.toUpperCase();
  const drawn = fontDraws(font, capitals) ? capitals : fontDraws(font, text) ? text : null;
  if (drawn === null) {
    el.classList.remove('display-text');
    el.classList.add('kit-label-device');
    el.style.setProperty('--line', String(font.line));
    el.style.color = `#${(coloursOf(tone, opts.rarity)[1] ?? 0).toString(16).padStart(6, '0')}`;
    el.textContent = text;
    return el;
  }
  const tracking = opts.tight === true ? LABEL_TRACKING.tight : LABEL_TRACKING.plain;
  el.style.setProperty('--word-gap', String(font.space + 2 * tracking));
  const colours = coloursOf(tone, opts.rarity);
  for (const word of drawn.split(/\s+/).filter((one) => one !== '')) {
    const picture = drawText(font, word, { glyphs: [], icons: [], elements: [] }, tracking);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    paintPixels(canvas, picture, colours);
    canvas.style.width = `calc(${picture.w} * var(--scale) * var(--kit-px))`;
    canvas.style.height = `calc(${picture.h} * var(--scale) * var(--kit-px))`;
    el.append(canvas);
  }
  const reading = document.createElement('span');
  reading.textContent = text;
  hideVisually(reading);
  el.append(reading);
  return el;
}
