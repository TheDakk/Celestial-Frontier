// @vitest-environment jsdom
// The head of the Compendium's sheet: its title is lettered at one size in the gallery, the list and the card of one
// sheet at one text size. (jsdom lays nothing out: the boxes a browser would give are given here, and the layout
// check holds the real ones.)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compendiumHead, compendiumTitle } from '../src/screens/compendium-head';
import { SHORT_SHEET_REM } from '../src/screens/compendium-list';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); document.documentElement.style.fontSize = '16px'; });

/** A sheet `high` CSS pixels high whose head has room for the way back beside the title's plate only while the title
 *  is lettered at `fits` or smaller: lettered larger, the way back (while it is shown) falls to a row under the plate. */
function sheet(high: number, fits: number) {
  document.body.innerHTML = '<section class="panel" id="panel-compendium"><div class="sheet-head"><div class="sheet-title"></div><button data-pnx></button></div></section>';
  const panel = document.querySelector<HTMLElement>('.panel')!;
  panel.querySelector('.sheet-title')!.append(compendiumTitle('en'));
  Object.defineProperty(panel, 'clientHeight', { configurable: true, get: () => high });
  const title = (): HTMLElement => panel.querySelector<HTMLElement>('.kit-label-title')!;
  // The stylesheet letters a title twice a label's size (kit.css, `.kit-label-title`).
  const lettered = (): number => Number(title().style.getPropertyValue('--scale')) || 2;
  vi.restoreAllMocks();
  recordCanvasPainting();
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    const style = computed(el, pseudo);
    return el === title() ? new Proxy(style, { get: (target, name) => (name === 'getPropertyValue' ? (prop: string) => (prop === '--scale' ? String(lettered()) : target.getPropertyValue(prop)) : Reflect.get(target, name)) }) : style;
  });
  const box = (top: number, bottom: number): DOMRect => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect;
  const head = compendiumHead(panel, 'en', () => undefined);
  panel.querySelector<HTMLElement>('.kit-title')!.getBoundingClientRect = () => box(0, 40);
  head.back.getBoundingClientRect = () => (head.back.style.display !== 'none' && lettered() > fits ? box(44, 88) : box(0, 40));
  return { head, lettered };
}
const SHORT = SHORT_SHEET_REM * 16 - 10;

describe('the title of the Compendium\'s sheet', () => {
  it('is lettered at one size in the gallery, the list and the card of a short sheet: the size that keeps the way back on the plate\'s row where it is shown', () => {
    const { head, lettered } = sheet(SHORT, 1);
    const sizes: Record<string, number> = {};
    // The gallery and the card show no way back in the head; the list shows it.
    for (const [view, back] of [['gallery', false], ['list', true], ['card', false], ['gallery again', false]] as const) { head.showBack(back); sizes[view] = lettered(); }
    expect(sizes).toEqual({ gallery: 1, list: 1, card: 1, 'gallery again': 1 });
    // And the way back is shown, or not, as the view asked: measuring changed nothing a player sees.
    expect(head.back.style.display).toBe('none');
    head.showBack(true);
    expect(head.back.style.display).toBe('');
  });

  it('keeps its own size wherever the way back has room beside it, and on a sheet that is not short', () => {
    for (const [high, fits] of [[SHORT, 2], [SHORT + 400, 1]] as const) {
      const { head, lettered } = sheet(high, fits);
      const sizes = [false, true, false].map((back) => { head.showBack(back); return lettered(); });
      expect([high, fits, sizes]).toEqual([high, fits, [2, 2, 2]]);
    }
  });
});
