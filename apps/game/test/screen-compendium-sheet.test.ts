// @vitest-environment jsdom
// The interface sheet arriving while the Compendium is open (the interface pack is the last of the packs to load):
// everything the Compendium drew from the placeholder sheet is drawn again from the new one, and what the player had
// chosen, scrolled to and focused stays as it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterfaceSheet } from '@cf/art-interface';
import { testSceneKitText } from '@cf/art-testparts';
import { placeholderSheet, useSheet } from '../src/ui';
import { EARTH_PLACE, held, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });
afterEach(() => { useSheet(null); });

const KITS = (['land', 'island'] as const).map((route) => testSceneKitText(route));
const civet = () => held('Civet', {}, { where: { ...EARTH_PLACE } });
const frog = () => held('Frog', {}, { where: { ...EARTH_PLACE } });
/** The sheet a pack brings: the placeholder's drawings, every colour another. */
function packSheet(): { sheet: InterfaceSheet; old: Set<number>; fresh: Set<number> } {
  const from = placeholderSheet();
  const colours = from.palette.colours.map((colour) => colour ^ 0x030507);
  const [old, fresh] = [new Set(from.palette.colours), new Set(colours)];
  // No colour of the one sheet is a colour of the other: a canvas tells which sheet painted it.
  expect([...fresh].filter((colour) => old.has(colour))).toEqual([]);
  return { sheet: { ...from, palette: { ...from.palette, colours } }, old, fresh };
}
const sheetEl = (): HTMLElement => document.querySelector<HTMLElement>('#panel-compendium')!;
/** What in the Compendium's sheet is still painted in a colour of the old sheet: each icon and each word of a label,
 *  named. (A rarity's word is in the rarity table's colour, of no sheet; a specimen and its scene are not the sheet's.) */
function stale(old: Set<number>, fresh: Set<number>): string[] {
  const out: string[] = [];
  let seen = 0;
  for (const canvas of sheetEl().querySelectorAll<HTMLCanvasElement>('.icon > canvas, .kit-label:not([data-rarity]) > canvas')) {
    let painted: Array<number | null>;
    try { painted = paintedBy(canvas); } catch { continue; }
    const inks = painted.filter((colour): colour is number => colour !== null);
    if (inks.length === 0) continue;
    seen += 1;
    if (inks.some((colour) => old.has(colour)) || !inks.every((colour) => fresh.has(colour))) {
      const owner = canvas.closest('button, h2, p, .kit-window-title, [data-sel]') ?? canvas.parentElement!;
      out.push(`${canvas.parentElement!.className.split(' ')[0]} of ${(owner.getAttribute('aria-label') ?? owner.textContent ?? '').trim().slice(0, 30)}`);
    }
  }
  // The proof must never pass for want of things to look at.
  expect(seen).toBeGreaterThan(10);
  return [...new Set(out)];
}
const tap = (control: HTMLElement): void => { control.focus(); control.click(); };
const nameOf = (tile: Element): string => tile.getAttribute('aria-label')!.split(' · ')[0]!;

describe('the interface sheet arrives while the Compendium is open', () => {
  it('gallery: the title, the close control, both rows of tabs, the counts, the window, the keys and the tiles are drawn from the new sheet; the chosen tab and tile, the rows\' place sideways, the grid\'s place and the focus are kept', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS });
    await settled();
    const { sheet, old, fresh } = packSheet();
    // The tile that is not the one chosen as the gallery opens is chosen; then a kind.
    const other = nameOf(page.tiles().find((tile) => tile.getAttribute('aria-pressed') === 'false')!);
    const first = nameOf(page.tiles().find((tile) => tile.getAttribute('aria-pressed') === 'true')!);
    tap(page.tile(other));
    tap(page.q('[data-ck="Fauna"]'));
    const rows = [...page.body().querySelectorAll<HTMLElement>('.codex-gallery .kit-tabs')];
    const area = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    rows[0]!.scrollLeft = 30;
    rows[1]!.scrollLeft = 7;
    area.scrollTop = 12;
    expect([document.activeElement === page.q('[data-ck="Fauna"]'), page.q('[data-ck="Fauna"]').getAttribute('aria-pressed'), page.tile(other).getAttribute('aria-pressed'), page.card()]).toEqual([true, 'true', 'true', null]);
    // Everything is the placeholder's before.
    expect(stale(fresh, old)).toEqual([]);
    useSheet(sheet);
    await settled();
    expect(stale(old, fresh)).toEqual([]);
    const now = [...page.body().querySelectorAll<HTMLElement>('.codex-gallery .kit-tabs')];
    expect([now[0] === rows[0], now[1] === rows[1], now[0]!.scrollLeft, now[1]!.scrollLeft, area.scrollTop]).toEqual([true, true, 30, 7, 12]);
    expect([page.q('[data-ck="Fauna"]').getAttribute('aria-pressed'), document.activeElement === page.q('[data-ck="Fauna"]'), page.tile(other).getAttribute('aria-pressed'), page.tiles().length]).toEqual(['true', true, 'true', 2]);
    // A tile holding the focus keeps it too.
    page.tile(first).focus();
    useSheet({ ...sheet });
    await settled();
    expect([document.activeElement === page.tile(first), stale(old, fresh)]).toEqual([true, []]);
  });

  it('list: the head\'s way back, the tabs, the shelves and the rows are drawn from the new sheet; the row holding the focus keeps it', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], scenes: KITS });
    await settled();
    const { sheet, old, fresh } = packSheet();
    for (const shelf of [...page.body().querySelectorAll<HTMLElement>('.codex-shelf')].map((one) => one.dataset['shelf']!)) page.shelf(shelf).click();
    const name = page.rows()[0]!;
    page.row(name).focus();
    const rows = [...page.body().querySelectorAll<HTMLElement>('.codex-list .kit-tabs')];
    rows[0]!.scrollLeft = 21;
    useSheet(sheet);
    await settled();
    expect(stale(old, fresh)).toEqual([]);
    expect([page.rows().length, document.activeElement === page.row(name), page.body().querySelector('.codex-list .kit-tabs') === rows[0], rows[0]!.scrollLeft]).toEqual([2, true, true, 21]);
  });

  it('a card on a narrow sheet: the card and the head are drawn from the new sheet, the focus kept; on the way back the gallery behind it is the new sheet\'s too, tabs and all', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS });
    await settled();
    const { sheet, old, fresh } = packSheet();
    // The chosen tile pressed again opens its card.
    tap(page.tiles().find((tile) => tile.getAttribute('aria-pressed') === 'true')!);
    await settled();
    expect([page.card() !== null, document.activeElement === page.q('[data-codex="back"]')]).toEqual([true, true]);
    useSheet(sheet);
    await settled();
    expect([page.card() !== null, document.activeElement === page.q('[data-codex="back"]')]).toEqual([true, true]);
    tap(page.q('[data-codex="back"]'));
    await settled();
    expect([page.card(), stale(old, fresh)]).toEqual([null, []]);
  });
});
