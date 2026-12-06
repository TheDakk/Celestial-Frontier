import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PIECE_NAMES } from '@cf/art-interface';
import { kitStyleText, placeholderSheet } from '../src/ui';

// What the stylesheet MEANS (which skin shows in which state, the outline of a held control, the prompt of a search
// field) is proved in a browser, by the layout check on the kit's proof. Here: that the stylesheet and the code that
// feeds it name the same things.
const css = readFileSync(new URL('../src/kit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const helpers = readFileSync(new URL('../src/ui/kit.ts', import.meta.url), 'utf8');

describe('the kit stylesheet and the pieces', () => {
  const given = new Set([...kitStyleText(placeholderSheet(), 1, []).matchAll(/--(k[a-z0-9-]+):/g)].map((match) => match[1]!));
  const read = new Set([...css.matchAll(/var\(--(kp-[a-z0-9-]+|kit-px)[,)]/g)].map((match) => match[1]!));
  it('every measure the stylesheet reads is one the kit gives', () => {
    expect([...read].filter((name) => !given.has(name))).toEqual([]);
    expect(read.size).toBeGreaterThan(PIECE_NAMES.length);
    expect(read.has('kit-px')).toBe(true);
  });
  it('every piece of the shared list is worn by a part: whole, or as its track and its thumb', () => {
    const wornBy = (name: string): boolean => helpers.includes(`'${name}'`);
    const unworn = PIECE_NAMES.filter((name) => !(wornBy(name) || (wornBy(`${name}-track`) && wornBy(`${name}-thumb`))));
    expect(unworn).toEqual([]);
  });
  it('every length of the kit is counted in art pixels: none but the finger\'s target, an outline and a hit area is in CSS pixels', () => {
    const fixed = [...css.matchAll(/[^{};]*\b\d+px[^{};]*/g)].map((match) => match[0].trim());
    expect(fixed).toEqual([
      '--pad: 0px',
      '--min-w: 0px',
      '--min-h: 0px',
      'min-width: max(var(--target-min, 44px), var(--min-w))',
      'min-height: max(var(--target-min, 44px), var(--min-h))',
      'line-height: round(up, 1.5em, 1px)',
      'min-height: max(var(--target-min, 44px), var(--kp-slider-thumb-h))',
      '--min-h: max(var(--target-min, 44px), var(--kp-search-field-h))',
      'outline: 2px solid var(--cf-color-accent-teal)',
      'outline-offset: 2px',
      'width: max(12px, var(--kp-scroll-mark-nw))',
    ]);
  });
});
