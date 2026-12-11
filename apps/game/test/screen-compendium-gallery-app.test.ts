// @vitest-environment jsdom
// The Compendium's gallery on the whole app: what it opens with, its tabs, its choice, and the way to the list and back.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CODEX_SHELF_ORDER_V1, codexShelfOfV1, compareCodexEntriesV1, compendiumPage } from '../src/compendium';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { farPlant } from './care-support';
import { key } from './screen-map-support';
import { EARTH_PLACE, farBeast, held, shownStrings, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
// A phone's sheet: every element counts as 390 wide and 600 high.
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

/** The name a tile shows a reader, up to its first fact. */
const nameOf = (tile: Element): string => tile.getAttribute('aria-label')!.split(' · ')[0]!;
/** The list's order with every shelf open: the shelves in their order, and on a shelf rarest first, then hybrids, kind and name. */
const listed = <T extends Parameters<typeof compareCodexEntriesV1>[0]>(pages: readonly T[]): T[] =>
  [...pages].sort((a, b) => CODEX_SHELF_ORDER_V1.indexOf(codexShelfOfV1(a)) - CODEX_SHELF_ORDER_V1.indexOf(codexShelfOfV1(b)) || compareCodexEntriesV1(a, b));

describe('the gallery on the whole app', () => {
  // The Civet is of tier 2 and of the caves; the Frog of tier 0; the far beast of tier 3 (Rare), of the land; the far flora of tier 5.
  const rare = farBeast(11);
  const legend = farPlant(7);
  const some = () => [held('Civet', {}, { where: { ...EARTH_PLACE } }), held('Frog'), rare, legend];
  const names = (page: Awaited<ReturnType<typeof withCompendium>>): string[] => page.tiles().map(nameOf);
  /** The names of these pages in the list's order; the Civet, held from a stored save, is of tier 2 and of the caves. */
  const order = (codex: ReadonlyArray<ReturnType<typeof held>> = some()): string[] =>
    listed(codex.map(([, entry]) => compendiumPage(entry.name === 'Civet' ? { ...entry, tier: 2, realm: 'Subterranean Life' } : entry))).map((one) => one.name);

  it('the Compendium opens in the gallery, under its title on the kit\'s plate, with the first specimen chosen', async () => {
    const page = await withCompendium({ codex: some(), gallery: true });
    const title = document.querySelector<HTMLElement>('#panel-compendium .sheet-title h2')!;
    expect([title.classList.contains('kit-title'), title.textContent, title.querySelector('canvas[data-piece="title-plate"]') !== null]).toEqual([true, 'Compendium', true]);
    const close = document.querySelector<HTMLElement>('#panel-compendium .sheet-head [data-pnx]')!;
    expect([close.classList.contains('kit-button'), close.getAttribute('aria-label'), close.querySelector('canvas[data-piece="button-rest"]') !== null]).toEqual([true, 'Close Compendium', true]);
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.rows(), page.shelves(), page.body().querySelector('.codex-list .kit-tabs')]).toEqual(['gallery', [], [], null]);
    // The list's order with every shelf open: four shelves, one species on each.
    expect([names(page), new Set(names(page)).size]).toEqual([order(), 4]);
    expect(page.tiles().map((tile) => tile.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('4 species · 0 hybrids bred');
    // Looking at the gallery opens no card and marks no page seen.
    expect([page.card(), page.specimens]).toEqual([null, []]);
    // Closed, the sheet's close control is the sheet's own again.
    page.button.click();
    expect([close.classList.contains('kit-button'), close.querySelector('canvas.kit-skin')]).toEqual([false, null]);
  });

  it('a tab narrows the tiles exactly as its chip narrowed the rows, keeps the focus, and the counts read as the heading did', async () => {
    const page = await withCompendium({ codex: some(), gallery: true });
    const floor = page.q('[data-cr="3"]');
    expect([floor.textContent, floor.getAttribute('aria-pressed')]).toEqual(['Rare+', 'false']);
    floor.focus();
    floor.click();
    expect([[...names(page)].sort(), page.q('[data-cr="3"]').getAttribute('aria-pressed'), document.activeElement === page.q('[data-cr="3"]')]).toEqual([[legend[1].name, rare[1].name].sort(), 'true', true]);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('2 species shown · 4 species in all');
    page.q('[data-cr="5"]').click();
    expect(names(page)).toEqual([legend[1].name]);
    page.q('[data-cr="6"]').click();
    expect([names(page), page.q<HTMLElement>('[data-sel="codex-none"]').textContent]).toEqual([[], 'No species at Mythic or above yet — the rarest finds live farthest out.']);
    page.q('[data-cr="0"]').click();
    const kind = page.q('[data-ck="Fauna"]');
    kind.focus();
    kind.click();
    expect([[...names(page)].sort(), document.activeElement === page.q('[data-ck="Fauna"]'), page.body().querySelector('[data-sel="codex-none"]')]).toEqual([['Civet', 'Frog', rare[1].name].sort(), true, null]);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('3 fauna shown · 4 species in all');
    page.q('[data-ck="Fungi"]').click();
    expect([names(page), page.q<HTMLElement>('[data-sel="codex-none"]').textContent]).toEqual([[], 'Nothing on this shelf yet — every fungi you catalogue will land here.']);
    // The list behind the list key is sifted by the same choices.
    page.q('[data-ck="Fauna"]').click();
    page.toList();
    expect([[...page.rows()].sort(), page.q('[data-ck="Fauna"]').getAttribute('aria-pressed')]).toEqual([['Civet', 'Frog', rare[1].name].sort(), 'true']);
    // In training no tabs are offered (LEGACY 15438).
    const training = await withCompendium({ codex: some(), gallery: true, change: (state) => { state.tutDone = false; } });
    expect([training.body().querySelectorAll('.kit-tabs').length, training.tiles().length]).toEqual([0, 4]);
  });

  it('a pressed tile is the chosen one, alone; the choice is kept for the session, and no card opens or page is marked seen by it', async () => {
    const page = await withCompendium({ codex: some(), gallery: true });
    const frog = page.tile('Frog');
    frog.focus();
    frog.click();
    expect(page.tiles().filter((tile) => tile.getAttribute('aria-pressed') === 'true').map(nameOf)).toEqual(['Frog']);
    expect([document.activeElement === page.tile('Frog'), page.card(), page.specimens, (await page.stored()).seenSp]).toEqual([true, null, [], []]);
    // Shut and opened again: the Frog is chosen still.
    page.button.click();
    page.button.click();
    expect(page.tiles().filter((tile) => tile.getAttribute('aria-pressed') === 'true').map(nameOf)).toEqual(['Frog']);
  });

  it('when a tab sifts the chosen specimen out, the choice moves to the first shown; with nothing shown nothing is chosen', async () => {
    const page = await withCompendium({ codex: some(), gallery: true });
    page.tile('Frog').click();
    page.q('[data-cr="3"]').click();
    // The Frog (tier 0) is not shown at Rare+: the first shown, the far flora, is chosen.
    expect(page.tiles().map((tile) => [nameOf(tile), tile.getAttribute('aria-pressed')])).toEqual([[legend[1].name, 'true'], [rare[1].name, 'false']]);
    page.q('[data-cr="6"]').click();
    expect(page.tiles()).toEqual([]);
    // Shown again, the choice is where it moved to: it does not jump back.
    page.q('[data-cr="0"]').click();
    expect(page.tiles().filter((tile) => tile.getAttribute('aria-pressed') === 'true').map(nameOf)).toEqual([legend[1].name]);
  });

  it('a species stored while the gallery is open takes its place in the order, and the grid stays where it was scrolled', async () => {
    const page = await withCompendium({ codex: [held('Civet'), rare], gallery: true });
    expect(names(page)).toEqual(order([held('Civet'), rare]));
    const scroller = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    scroller.scrollTop = 37;
    page.tile('Civet').focus();
    page.live.codex = [...page.live.codex, held('Frog')];
    page.env.bus.emit('save:committed', { revision: 77 });
    // The Frog stands on its own shelf, in the shelves' order: between the two, not after them.
    const after = order([held('Civet'), rare, held('Frog')]);
    expect([names(page), after.indexOf('Frog'), scroller.scrollTop, page.button.textContent, document.activeElement === page.tile('Civet')]).toEqual([after, 1, 37, 'Compendium3', true]);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('3 species · 0 hybrids bred');
  });

  it('the list key opens today\'s list; its way back and Escape return to the gallery; Escape in the gallery closes the Compendium', async () => {
    const page = await withCompendium({ codex: some(), gallery: true });
    page.q('[data-gallery="list"]').click();
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.tiles(), page.shelves().length, page.body().querySelectorAll('.codex-list .kit-tabs').length]).toEqual(['list', [], 4, 2]);
    // The way back stands in the sheet's head, beside the title, where it takes no room from the rows.
    const back = document.querySelector<HTMLButtonElement>('#panel-compendium .sheet-head [data-codex="gallery"]')!;
    expect([back.getAttribute('aria-label'), back.style.display, document.activeElement === back, document.querySelector('#panel-compendium .sheet-title')!.textContent]).toEqual(['Back to the gallery', '', true, 'Compendium']);
    back.click();
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.tiles().length, page.shelves(), document.activeElement === page.q('[data-gallery="list"]'), back.style.display]).toEqual(['gallery', 4, [], true, 'none']);
    page.q('[data-gallery="list"]').click();
    key(page.body(), 'Escape');
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.panels.openId()]).toEqual(['gallery', 'compendium']);
    key(page.body(), 'Escape');
    expect(page.panels.openId()).toBeNull();
  });

  it('every string the gallery shows is in its catalogue, and another locale rewrites each', async () => {
    const codex = [held('Civet', { hurt: 0.4 }), held('Frog'), held('Halophile')];
    const page = await withCompendium({ codex, gallery: true, change: (state) => { state.scoutId = codex[0]![0]; } });
    const seen = shownStrings(page.body());
    expect([...seen].filter((words) => !COMPENDIUM_CATALOG.strings.includes(words)).sort()).toEqual([]);
    expect(['Filter by kind', 'Filter by rarity', 'Compendium list', 'Back to the gallery'].filter((words) => !COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    const pseudo = await withCompendium({ codex, gallery: true, change: (state) => { state.scoutId = codex[0]![0]; }, search: '?locale=qps-ploc' });
    expect([...pseudo.body().querySelectorAll('.kit-tabs')].map((row) => row.getAttribute('aria-label'))).toEqual([pseudoLocalize('Filter by kind'), pseudoLocalize('Filter by rarity')]);
    expect([pseudo.q('[data-cr="3"]').textContent, pseudo.q('[data-gallery="list"]').getAttribute('aria-label'), pseudo.q('[data-gallery="list"]').textContent])
      .toEqual([pseudoLocalize('Rare+'), pseudoLocalize('Compendium list'), pseudoLocalize('Compendium')]);
    // A species' own name and its world are the game's text; its rarity, its kind and its marks are the interface's words.
    expect(pseudo.tile('Civet').getAttribute('aria-label')).toBe(['Civet', pseudoLocalize('Notable'), pseudoLocalize('Fauna'), 'Earth', pseudoLocalize('Not yet viewed'), pseudoLocalize('SCOUT'), pseudoLocalize('Injured')].join(' · '));
  });
});
