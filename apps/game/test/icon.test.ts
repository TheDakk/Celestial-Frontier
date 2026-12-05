// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { currentSheet, icon, interfaceGaps } from '../src/ui';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
afterEach(() => { interfaceGaps.glyphs.length = 0; interfaceGaps.icons.length = 0; });

/** The colours the current sheet shows a drawing in: null where it is transparent, the ink ramp for 1-4, the accent ramp for 5-8. */
function shown(name: string): Array<number | null> {
  const sheet = currentSheet();
  const colour = (ramp: string, step: number): number => sheet.palette.colours[sheet.palette.ramps[ramp]![step]!]!;
  return Array.from(sheet.icons.get(name)!.pixels, (v) => (v === 0 ? null : v <= 4 ? colour('ink', v - 1) : colour('accent', v - 5)));
}

describe('icon', () => {
  it('an icon with a label is an image with that name; a decorative icon is hidden from a reader', () => {
    const labelled = icon('settings', { label: 'Settings' });
    expect(labelled.getAttribute('role')).toBe('img');
    expect(labelled.getAttribute('aria-label')).toBe('Settings');
    expect(labelled.hasAttribute('aria-hidden')).toBe(false);
    expect(labelled.textContent).toBe('');
    const decorative = icon('settings', { decorative: true });
    expect(decorative.getAttribute('aria-hidden')).toBe('true');
    expect(decorative.hasAttribute('role')).toBe(false);
    expect(decorative.hasAttribute('aria-label')).toBe(false);
  });
  it('draws the named icon from the current sheet, in the ink and accent ramps, at its own size', () => {
    const canvas = icon('settings', { decorative: true }).querySelector('canvas')!;
    expect([canvas.width, canvas.height, canvas.style.width, canvas.style.height]).toEqual([16, 16, '16px', '16px']);
    expect(paintedBy(canvas)).toEqual(shown('settings'));
    expect(new Set(paintedBy(canvas)).size).toBeGreaterThan(3);
    expect(interfaceGaps.icons).toEqual([]);
  });
  it('a listed icon the sheet does not draw shows the stand-in and adds one gap', () => {
    const el = icon('atlas', { label: 'Star Atlas' });
    expect(paintedBy(el.querySelector('canvas')!)).toEqual(shown('missing'));
    expect(el.getAttribute('aria-label')).toBe('Star Atlas');
    expect(interfaceGaps.icons).toEqual(['atlas']);
  });
  it('a missing icon drawn many times is recorded once: the list of what the sheet lacks does not grow with every draw', () => {
    for (let i = 0; i < 500; i++) {
      const el = icon(i % 2 === 0 ? 'atlas' : 'missions', { decorative: true });
      // Every one of them still shows the stand-in.
      if (i < 4) expect(paintedBy(el.querySelector('canvas')!)).toEqual(shown('missing'));
    }
    for (let i = 0; i < 100; i++) icon('settings', { decorative: true });
    expect(interfaceGaps.icons).toEqual(['atlas', 'missions']);
  });
  it('a name outside the shared list is refused by the type check, and would show the stand-in', () => {
    // @ts-expect-error 'rocket' is not in the shared icon list: a screen that asks for an unlisted name does not compile.
    const el = icon('rocket', { decorative: true });
    expect(paintedBy(el.querySelector('canvas')!)).toEqual(shown('missing'));
    expect(interfaceGaps.icons).toEqual(['rocket']);
  });
});
