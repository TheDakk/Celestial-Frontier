// @vitest-environment jsdom
// The Compendium under the keyboard: every control of every view is given the focus and pressed by a key, as a
// player presses it, and the focus is never lost to the page. (The findings of the review of 2026-12-11.)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import { EARTH_PLACE, held, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const KITS = (['land', 'island'] as const).map((route) => testSceneKitText(route));
const civet = () => held('Civet', {}, { where: { ...EARTH_PLACE } });
const frog = () => held('Frog', {}, { where: { ...EARTH_PLACE } });
type Page = Awaited<ReturnType<typeof withCompendium>>;
const sheet = (): HTMLElement => document.querySelector<HTMLElement>('#panel-compendium')!;
/** A key pressed by a player: it goes to whatever holds the focus; Enter on a button presses it, as a browser does. */
function key(name: string): void {
  const held = (document.activeElement ?? document.body) as HTMLElement;
  const down = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  held.dispatchEvent(down);
  if (name === 'Enter' && !down.defaultPrevented && held.isConnected && held instanceof HTMLButtonElement && !held.disabled) held.click();
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true }));
}
/** Whether the stylesheet shows an element of the sheet (jsdom reads no stylesheet: these are shell.css's and
 *  compendium-kit.css's rules of which pane stands where; compendium-pane-rules.test.ts holds this mirror to them). */
function inSight(one: Element): boolean {
  const frame = one.closest<HTMLElement>('.codex');
  const narrow = sheet().dataset['panelW'] === 'narrow';
  for (let at: Element | null = one; at !== null && at !== sheet(); at = at.parentElement) {
    if ((at as HTMLElement).hidden || (at as HTMLElement).style.display === 'none') return false;
    if (frame === null) continue;
    const { pane, view } = frame.dataset;
    if (at.matches('.codex-list') && (pane === 'gallery' || (narrow && view === 'detail'))) return false;
    if (at.matches('.codex-gallery-pane') && (pane === 'list' || (narrow && view === 'detail'))) return false;
    if (at.matches('.codex-detail') && view === 'list') return false;
    if (at.matches('.codex-gallery-side') && (view === 'detail' || at.closest('.codex-gallery')!.getAttribute('data-window') !== 'beside')) return false;
  }
  return true;
}
const controls = (): HTMLElement[] => [...sheet().querySelectorAll<HTMLElement>('button, [tabindex]')].filter((one) => !(one as HTMLButtonElement).disabled && inSight(one));
const named = (one: Element | null): string => (one === null ? 'nothing' : one === document.body ? 'BODY' : `${one.getAttribute('aria-label') ?? one.textContent ?? ''} <${one.tagName.toLowerCase()}${[...one.attributes].filter((a) => a.name.startsWith('data-')).map((a) => ` ${a.name}=${a.value}`).join('')}>`);

/** The views a player can stand in, each reached by presses. */
const VIEWS: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  gallery: async () => {},
  list: async (page) => { page.toList(); await settled(); },
  'card from the gallery': async (page) => { page.q('[data-gallery="card"]').focus(); key('Enter'); await settled(); },
  'card from the list': async (page) => { page.toList(); await settled(); page.shelf(page.body().querySelector<HTMLElement>('.codex-shelf')!.dataset['shelf']!).click(); page.body().querySelector<HTMLElement>('.codex-row')!.focus(); key('Enter'); await settled(); },
};
async function opened(view: string, wide: boolean): Promise<Page> {
  pretendSize(wide ? 900 : 390, 600);
  const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS, width: wide ? 1280 : 390 });
  await settled();
  await VIEWS[view]!(page);
  return page;
}

describe('the focus is never lost to the page', () => {
  for (const wide of [false, true]) for (const view of Object.keys(VIEWS)) {
    it(`${wide ? 'wide' : 'narrow'} sheet, ${view}: every control, pressed by Enter, leaves the focus on a control in sight in the sheet, or closes the sheet and returns it to the dock`, async () => {
      try {
        await opened(view, wide);
        const count = controls().length;
        expect(count).toBeGreaterThan(3);
        const lost: string[] = [];
        for (let i = 0; i < count; i++) {
          const page = await opened(view, wide);
          const control = controls()[i]!;
          const name = named(control);
          control.focus();
          expect([name, document.activeElement === control]).toEqual([name, true]);
          key('Enter');
          await settled();
          const now = document.activeElement;
          const open = page.panels.openId();
          const kept = open === 'compendium' ? now !== null && now !== document.body && sheet().contains(now) && inSight(now)
            : open === null ? now === page.button : now !== null && now !== document.body && document.querySelector(`#panel-${open}`)!.contains(now);
          if (!kept) lost.push(`${name} -> ${named(now)}`);
        }
        expect(lost).toEqual([]);
      } finally { pretendSize(390, 600); }
    }, 120_000);
  }

  it('narrow sheet, a card opened from the list: the head shows no way back while the card stands in the list\'s place; the card\'s own returns to the list, and the head\'s is there again', async () => {
    const page = await opened('card from the list', false);
    const head = (): HTMLElement => document.querySelector<HTMLElement>('#panel-compendium .sheet-head [data-codex="gallery"]')!;
    expect([page.card() !== null, page.q<HTMLElement>('.codex').dataset['pane'], inSight(head())]).toEqual([true, 'list', false]);
    // Escape leaves the card for the list, never the Compendium.
    key('Escape');
    await settled();
    expect([page.card(), page.q<HTMLElement>('.codex').dataset['pane'], page.panels.openId(), inSight(head()), sheet().contains(document.activeElement), document.activeElement === document.body]).toEqual([null, 'list', 'compendium', true, true, false]);
  });

  it('wide view: a row pressed keeps the focus while the card beside it changes; only Field notes moves the focus to the card', async () => {
    try {
      const page = await opened('list', true);
      for (const shelf of page.body().querySelectorAll<HTMLElement>('.codex-shelf[aria-expanded="false"]')) { page.shelf(shelf.dataset['shelf']!).click(); }
      const names = page.rows();
      expect(names.length).toBe(2);
      for (const name of names) {
        page.row(name).focus();
        key('Enter');
        await settled();
        expect([name, page.card()?.querySelector('[data-sel="codex-name"]')?.textContent, document.activeElement === page.row(name), page.row(name).getAttribute('aria-current')]).toEqual([name, name, true, 'true']);
      }
      // The card's way back closes it and the focus stays in the list, on the row that opened it.
      page.q('[data-codex="back"]').focus();
      key('Enter');
      await settled();
      expect([page.card(), document.activeElement === page.row(names[1]!)]).toEqual([null, true]);
    } finally { pretendSize(390, 600); }
  });
});
