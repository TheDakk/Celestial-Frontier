// @vitest-environment jsdom
// The Compendium under real presses and keys: each key goes to the control that holds the focus, each press to the
// control pressed, as a player's do. (The findings of the review of 2026-12-10.)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import { EARTH_PLACE, farBeast, held, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const KITS = (['land', 'island'] as const).map((route) => testSceneKitText(route));
const STYLES = readFileSync(join(import.meta.dirname, '..', 'src', 'compendium-kit.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const civet = () => held('Civet', {}, { where: { ...EARTH_PLACE } });
const frog = () => held('Frog', {}, { where: { ...EARTH_PLACE } });
type Page = Awaited<ReturnType<typeof withCompendium>>;
/** A key pressed by a player: it goes to whatever holds the focus. */
const press = (name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};
/** A press of a control by a pointer or a key: the control takes the focus, then is pressed. */
const tap = (control: HTMLElement): void => { control.focus(); control.click(); };
const pane = (page: Page): string | undefined => page.q<HTMLElement>('.codex').dataset['pane'];
const cardName = (page: Page): string | null => page.card()?.querySelector('[data-sel="codex-name"]')?.textContent ?? null;
const windowName = (page: Page): string | null => page.body().querySelector('[data-sel="codex-window"] .kit-window-title')?.textContent ?? null;
const nameOf = (tile: Element): string => tile.getAttribute('aria-label')!.split(' · ')[0]!;

describe('keys and presses as a player makes them', () => {
  it('Escape in the list returns to the gallery wherever the focus is in the sheet: on the way back in the sheet\'s head, on a row, on the close control', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true });
    tap(page.q('[data-gallery="list"]'));
    // The focus is where opening the list puts it: on the way back, in the sheet's head.
    const back = document.querySelector<HTMLElement>('#panel-compendium .sheet-head [data-codex="gallery"]')!;
    expect([pane(page), document.activeElement === back]).toEqual(['list', true]);
    expect([press('Escape').defaultPrevented, pane(page), page.panels.openId(), document.activeElement === page.q('[data-gallery="list"]')]).toEqual([true, 'gallery', 'compendium', true]);
    // From the sheet's close control, and from a shelf of the list.
    for (const from of ['#panel-compendium .sheet-head [data-pnx]', '#panel-compendium .codex-shelf']) {
      tap(page.q('[data-gallery="list"]'));
      document.querySelector<HTMLElement>(from)!.focus();
      press('Escape');
      expect([from, pane(page), page.panels.openId()]).toEqual([from, 'gallery', 'compendium']);
    }
    // In the gallery, Escape closes the Compendium.
    press('Escape');
    expect(page.panels.openId()).toBeNull();
  });

  it('wide view: Field notes puts the focus on the card\'s way back, which is shown there too; it closes the card, brings the window back and returns the focus to Field notes', async () => {
    // The way back is hidden on no sheet: on a wide view it is the card's way to close.
    expect(/\.codex-back\s*\{[^}]*display:\s*none/.test(STYLES)).toBe(false);
    pretendSize(900, 600);
    try {
      const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS, width: 1280 });
      await settled();
      tap(page.tile('Civet'));
      tap(page.q('[data-gallery="card"]'));
      await settled();
      const back = page.q('[data-codex="back"]');
      expect([cardName(page), document.activeElement === back, back.closest('.codex-detail') !== null, document.activeElement === document.body]).toEqual(['Civet', true, true, false]);
      // With the card open, a tile pressed changes the card to its species and keeps the focus, as a pressed row did.
      const seenBefore = page.specimens.length;
      tap(page.tile('Frog'));
      await settled();
      expect([cardName(page), document.activeElement === page.tile('Frog'), page.tile('Frog').getAttribute('aria-pressed'), page.specimens.length - seenBefore]).toEqual(['Frog', true, 'true', 1]);
      expect((await page.stored()).seenSp.length).toBe(2);
      // The way back closes the card: the window stands in its place again, for the species chosen, and Field notes has the focus.
      tap(page.q('[data-codex="back"]'));
      expect([page.card(), page.q<HTMLElement>('.codex').dataset['view'], windowName(page), document.activeElement === page.q('[data-gallery="card"]')]).toEqual([null, 'list', 'Frog', true]);
    } finally { pretendSize(390, 600); }
  });

  it('narrow sheet, deep in a long gallery: the tile already chosen, pressed again, opens its card; the way back returns to the same place and the same tile', async () => {
    const many = Array.from({ length: 240 }, (_, i) => farBeast(i + 1));
    const page = await withCompendium({ codex: many, gallery: true });
    const scroller = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    const frames: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    try {
      const high = parseFloat(page.q<HTMLElement>('.codex-grid').style.height);
      scroller.scrollTop = Math.round(high / 2);
      scroller.dispatchEvent(new Event('scroll'));
      for (const run of frames.splice(0)) run();
      const tile = page.tiles()[4]!;
      const [id, name, at] = [tile.dataset['gt']!, nameOf(tile), scroller.scrollTop];
      expect([at > 5000, tile.getAttribute('aria-pressed')]).toEqual([true, 'false']);
      // The first press chooses: no card. A reader is told what a second press does.
      tap(tile);
      const chosen = (): HTMLButtonElement => page.tiles().find((one) => one.dataset['gt'] === id)!;
      const told = chosen().getAttribute('aria-describedby')!.split(' ').map((one) => document.getElementById(one)!.textContent);
      expect([page.card(), chosen().getAttribute('aria-pressed'), told.some((words) => words === 'Press again to open its field notes'), told.some((words) => /^Item \d+ of 240$/.test(words!))]).toEqual([null, 'true', true, true]);
      expect(page.tiles().filter((one) => one.dataset['gt'] !== id).every((one) => !one.getAttribute('aria-describedby')!.split(' ').some((part) => document.getElementById(part)!.textContent === 'Press again to open its field notes'))).toBe(true);
      // The second press opens its card.
      tap(chosen());
      await settled();
      expect([cardName(page), page.specimens.map((one) => one.id), page.q<HTMLElement>('.codex').dataset['view']]).toEqual([name, [id], 'detail']);
      // Back: the gallery where it was, the focus on that tile.
      tap(page.q('[data-codex="back"]'));
      for (const run of frames.splice(0)) run();
      expect([page.card(), scroller.scrollTop, document.activeElement === chosen(), chosen().getAttribute('aria-pressed')]).toEqual([null, at, true, 'true']);
    } finally { vi.unstubAllGlobals(); }
  });

  it('behind a card that stands in its place, the gallery is not drawn again; it is drawn on the way back', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true });
    tap(page.tile('Civet'));
    tap(page.tile('Civet'));
    await settled();
    const tiles = page.tiles();
    page.live.codex = [...page.live.codex, held('Platypus')];
    page.env.bus.emit('save:committed', { revision: 91 });
    expect([cardName(page), page.tiles().length, page.tiles().every((tile, i) => tile === tiles[i])]).toEqual(['Civet', 2, true]);
    tap(page.q('[data-codex="back"]'));
    expect(page.tiles().length).toBe(3);
  });

  it('the scroller keeps no anchor of the browser\'s own, and the new stylesheet counts its own lengths in kit pixels', () => {
    expect(/\.codex-gallery \.kit-scroll-body\s*\{[^}]*overflow-anchor:\s*none/.test(STYLES)).toBe(true);
    // (A length of nothing has no unit to count in.)
    expect([...STYLES.matchAll(/[^-\w]([1-9]\d*)px/g)].map((match) => match[0])).toEqual([]);
    expect(/--cf-space/.test(STYLES)).toBe(false);
  });
});
