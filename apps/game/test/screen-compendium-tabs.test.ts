// @vitest-environment jsdom
// The Compendium's two rows of filter tabs: a row too long for its line is drawn snugger before it is cut, and a row
// that is cut says at which edge. (jsdom lays nothing out: a row's width is counted here as the stylesheet lays it.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CODEX_LIST_VIEW_V1 } from '../src/compendium';
import { TABS_SNUGGEST, filterTabs, filterTabsView } from '../src/screens/compendium-tabs';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); document.body.replaceChildren(); });

/** What compendium-kit.css and kit.css give a row at each snugness, in art pixels: between a tab's mark and its word, and between tabs. */
const GAPS = [[6, 2], [3, 1], [2, 0]] as const;
const FINGER = 44;
/** A row's width as the stylesheet lays it out: each tab its piece's 3 a side, its mark of 16, the gap, its words; never under the finger's size. */
function widthOf(row: Element): number {
  const [inner, between] = GAPS[Number((row as HTMLElement).dataset['fit'] ?? 0)]!;
  const tabs = [...row.children].map((tab) => {
    const words = [...tab.querySelectorAll<HTMLCanvasElement>('.kit-label canvas')];
    const said = words.reduce((sum, word) => sum + word.width, 0) + (words.length - 1) * 8;
    return Math.max(FINGER, 6 + (tab.querySelector('.icon') === null ? 0 : 16 + inner) + said);
  });
  return tabs.reduce((sum, wide) => sum + wide, 0) + (tabs.length - 1) * between;
}
let room = 0;
const sized: Array<() => void> = [];
function layOut(): void {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) { return this.matches('.kit-tabs, .codex-tabs') ? room : 0; } });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get(this: HTMLElement) { return this.matches('.kit-tabs') ? widthOf(this) : 0; } });
  vi.stubGlobal('ResizeObserver', class { constructor(private readonly told: () => void) { sized.push(() => { this.told(); }); } observe(): void {} disconnect(): void {} });
}
afterEach(() => { vi.unstubAllGlobals(); sized.length = 0; });
const said = (source: string): string => source;
const view = DEFAULT_CODEX_LIST_VIEW_V1;
/** The kind row's width at each snugness. */
const kindWide = (): number[] => [0, 1, 2].map((level) => {
  const row = filterTabs(view, said, level > 0)[0]!;
  if (level > 0) row.dataset['fit'] = String(level);
  return widthOf(row);
});
const shown = (roomNow: number): { kinds: HTMLElement; rarities: HTMLElement; tabs: ReturnType<typeof filterTabsView> } => {
  room = roomNow;
  const tabs = filterTabsView(said);
  document.body.append(tabs.el);
  tabs.show(view);
  const [kinds, rarities] = [...tabs.el.children] as HTMLElement[];
  return { kinds: kinds!, rarities: rarities!, tabs };
};
/** What watches a row's tabs is told of a change after the change is made. */
const told = async (): Promise<void> => { for (let i = 0; i < 3; i++) await Promise.resolve(); };
const letters = (row: Element): string[] => [...row.querySelectorAll<HTMLCanvasElement>('.kit-label canvas')].map((word) => `${word.style.width} ${word.style.height}`);

describe('a row of the Compendium\'s filter tabs on its line', () => {
  beforeEach(layOut);

  it('snugger is narrower at each step, with every tab and every word still there and no letter drawn smaller', () => {
    const [loose, snug, snuggest] = kindWide();
    expect([TABS_SNUGGEST, loose! > snug!, snug! > snuggest!]).toEqual([2, true, true]);
    const plain = filterTabs(view, said)[0]!;
    const tight = filterTabs(view, said, true)[0]!;
    expect([...tight.children].map((tab) => tab.textContent)).toEqual(['All', 'Fauna', 'Flora', 'Fungi', 'Microbes']);
    expect([...tight.children].map((tab) => tab.textContent)).toEqual([...plain.children].map((tab) => tab.textContent));
    // The letters keep their height and their multiple (`--scale` is the stylesheet's): only what lies between them is less.
    expect(letters(tight).map((one) => one.split(' ')[1])).toEqual(letters(plain).map((one) => one.split(' ')[1]));
    expect(letters(tight).every((one) => /^calc\(\d+ \* var\(--scale\) \* var\(--kit-px\)\) calc\(\d+ \* var\(--scale\) \* var\(--kit-px\)\)$/.test(one))).toBe(true);
  });

  it('a row that stands whole on its line is drawn as the kit draws it, and shows no cut', () => {
    const { kinds, rarities } = shown(kindWide()[0]!);
    expect([kinds.dataset['fit'], rarities.dataset['fit'], kinds.hasAttribute('data-more-right'), kinds.hasAttribute('data-more-left')]).toEqual([undefined, undefined, false, false]);
  });

  it('a row a pixel too long is drawn snug, and whole; the other row stays as it was', async () => {
    const [loose, snug] = kindWide();
    const { kinds, rarities } = shown(loose! - 2);
    await told();
    expect([kinds.dataset['fit'], widthOf(kinds) === snug, rarities.dataset['fit'], kinds.hasAttribute('data-more-right')]).toEqual(['1', true, undefined, false]);
    expect(kinds.children.length).toBe(5);
  });

  it('a row too long even at its snuggest is cut, and says at which edge; scrolled, at both, then at the other', () => {
    const [, , snuggest] = kindWide();
    const { kinds } = shown(snuggest! - 40);
    expect([kinds.dataset['fit'], kinds.hasAttribute('data-more-right'), kinds.hasAttribute('data-more-left')]).toEqual(['2', true, false]);
    for (const [at, left, right] of [[20, true, true], [40, true, false], [0, false, true]] as const) {
      kinds.scrollLeft = at;
      kinds.dispatchEvent(new Event('scroll'));
      expect([at, kinds.hasAttribute('data-more-left'), kinds.hasAttribute('data-more-right')]).toEqual([at, left, right]);
    }
  });

  it('when its line grows the row is drawn loose again; a tab pressed keeps the row, its place sideways and the focus', async () => {
    const [loose, , snuggest] = kindWide();
    const { kinds, tabs } = shown(snuggest! - 40);
    kinds.scrollLeft = 30;
    const flora = kinds.querySelector<HTMLElement>('[data-ck="Flora"]')!;
    flora.focus();
    tabs.show({ ...view, kingdom: 'Flora' });
    const now = tabs.el.children[0] as HTMLElement;
    expect([now === kinds, now.scrollLeft, now.dataset['fit'], document.activeElement === now.querySelector('[data-ck="Flora"]'), now.querySelector('[data-ck="Flora"]')!.getAttribute('aria-pressed')]).toEqual([true, 30, '2', true, 'true']);
    room = loose! + 10;
    for (const again of sized) again();
    await told();
    expect([now === tabs.el.children[0], now.dataset['fit'], now.hasAttribute('data-more-right'), document.activeElement === now.querySelector('[data-ck="Flora"]')]).toEqual([true, undefined, false, true]);
  });
});
