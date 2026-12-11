// @vitest-environment jsdom
// The Compendium's gallery: the view it opens in. Two rows of tabs, the counts, and a windowed grid of specimen tiles.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CODEX_SHELF_ORDER_V1, DEFAULT_CODEX_LIST_VIEW_V1, codexShelfOfV1, compareCodexEntriesV1, compendiumPage, type CompendiumPage } from '../src/compendium';
import { paintPixels } from '../src/platform/canvas';
import { chosenIn, galleryShown, galleryView, type GalleryModel, type GalleryOn } from '../src/screens/compendium-gallery';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize, wornPiece } from '../src/ui';
import { farPlant } from './care-support';
import { key } from './screen-map-support';
import { EARTH_PLACE, farBeast, held, shownStrings, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
// A phone's sheet: every element counts as 390 wide and 600 high.
pretendSize(390, 600);
let frames: Array<() => void> = [];
const runFrames = (): void => { const due = frames; frames = []; for (const frame of due) frame(); };
beforeEach(() => {
  vi.restoreAllMocks();
  recordCanvasPainting();
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (callback: () => void): number => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', (): void => {});
});
afterEach(() => { vi.unstubAllGlobals(); });

const EMPTY = 'Your Compendium is empty.Land on a living world and survey its biosphere — then Tame its beasts and Scavenge its growth. Every catch earns its page here; the rare ones will make you work for it.'
  + 'Your catches then interbreed and evolve on their own, so new hybrids keep appearing the more you explore.';
/** The name a tile shows a reader, up to its first fact. */
const nameOf = (tile: Element): string => tile.getAttribute('aria-label')!.split(' · ')[0]!;
const pressed = (root: Element, selector: string): string[] => [...root.querySelectorAll(`${selector}[aria-pressed="true"]`)].map((one) => one.textContent!);

/* The gallery alone, on a page of its own. */
interface Alone {
  view: ReturnType<typeof galleryView>;
  model: GalleryModel;
  /** The genomes a picture was asked for, in the order asked. */
  pictures: unknown[];
  heard: string[];
  on: GalleryOn;
  tiles(): HTMLButtonElement[];
  scroller(): HTMLElement;
}
function alone(pages: readonly CompendiumPage[], more: Partial<GalleryModel> = {}, slot?: Parameters<typeof galleryView>[3]): Alone {
  const model: GalleryModel = { pages, view: DEFAULT_CODEX_LIST_VIEW_V1, seen: pages.map((page) => page.id), scoutId: null, tutDone: true, chosenId: pages[0]?.id ?? null, ...more };
  const pictures: unknown[] = [];
  const heard: string[] = [];
  const on: GalleryOn = {
    choose: (id) => { heard.push(`choose ${id}`); }, kind: (kind) => { heard.push(`kind ${kind}`); }, rarity: (floor) => { heard.push(`rarity ${floor}`); },
    openList: () => { heard.push('list'); }, openCard: (id) => { heard.push(`card ${id}`); }, travel: (id) => { heard.push(`travel ${id}`); },
  };
  const view = galleryView(model, {
    locale: 'en',
    picture(genome) {
      pictures.push(genome);
      const canvas = document.createElement('canvas');
      // A small picture, 48 by 32, with a patch of 30 by 20 drawn.
      const pixels = new Uint8Array(48 * 32);
      for (let y = 6; y < 26; y++) pixels.fill(1, y * 48 + 9, y * 48 + 39);
      paintPixels(canvas, { w: 48, h: 32, pixels }, [0, 0x33aa55]);
      return canvas;
    },
  }, on, slot);
  document.body.replaceChildren(view.el);
  view.refresh();
  return { view, model, pictures, heard, on, tiles: () => [...view.el.querySelectorAll<HTMLButtonElement>('.codex-tile')], scroller: () => view.el.querySelector<HTMLElement>('.kit-scroll-body')! };
}
/** The list's order with every shelf open: the shelves in their order, and on a shelf rarest first, then hybrids, kind and name. */
const listed = <T extends Parameters<typeof compareCodexEntriesV1>[0]>(pages: readonly T[]): T[] =>
  [...pages].sort((a, b) => CODEX_SHELF_ORDER_V1.indexOf(codexShelfOfV1(a)) - CODEX_SHELF_ORDER_V1.indexOf(codexShelfOfV1(b)) || compareCodexEntriesV1(a, b));
const beasts = (count: number): CompendiumPage[] => Array.from({ length: count }, (_, i) => compendiumPage(farBeast(i + 1)[1]));

describe('the gallery by itself', () => {
  it('the kinds and the rarity floor are two named rows of tabs, five and four, with exactly one chosen in each', () => {
    const page = alone(beasts(3));
    const rows = [...page.view.el.querySelectorAll<HTMLElement>('[role="group"]')];
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['Filter by kind', 'Filter by rarity']);
    expect(rows.map((row) => [...row.querySelectorAll('button')].map((tab) => tab.textContent))).toEqual([['All', 'Fauna', 'Flora', 'Fungi', 'Microbes'], ['All', 'Rare+', 'Legendary+', 'Mythic+']]);
    expect(rows.every((row) => row.classList.contains('kit-tabs') && [...row.querySelectorAll('button')].every((tab) => tab.classList.contains('kit-tab') && tab.type === 'button'))).toBe(true);
    expect(rows.map((row) => pressed(row, 'button'))).toEqual([['All'], ['All']]);
    page.view.refresh({ ...page.model, view: { kingdom: 'Flora', rarityFloor: 5 } });
    expect([...page.view.el.querySelectorAll<HTMLElement>('[role="group"]')].map((row) => pressed(row, 'button'))).toEqual([['Flora'], ['Legendary+']]);
    // A press says which choice was pressed; the gallery changes nothing of itself.
    page.view.el.querySelector<HTMLElement>('[data-gk="Fauna"]')!.click();
    page.view.el.querySelector<HTMLElement>('[data-gr="3"]')!.click();
    expect(page.heard).toEqual(['kind Fauna', 'rarity 3']);
    expect([...page.view.el.querySelectorAll<HTMLElement>('[role="group"]')].map((row) => pressed(row, 'button'))).toEqual([['Flora'], ['Legendary+']]);
    page.view.dispose();
  });

  it('before training there are no rows of tabs; with no species there are today\'s empty words and nothing else', () => {
    const training = alone(beasts(3), { tutDone: false });
    expect([training.view.el.querySelectorAll('[role="group"]').length, training.tiles().length, training.view.el.querySelector('[data-sel="codex-heading"]')!.textContent]).toEqual([0, 3, '3 species · 0 hybrids bred']);
    training.view.dispose();
    const none = alone([]);
    expect(none.view.el.querySelector('[data-sel="codex-empty"]')!.textContent!.replace(/\s+/g, ' ')).toBe(EMPTY);
    expect([none.view.el.querySelectorAll('[role="group"], .codex-tile, [data-gallery="list"], [data-sel="codex-heading"]').length, none.pictures.length]).toEqual([0, 0]);
    none.view.dispose();
  });

  it('the tiles stand in the list\'s order with every shelf open: shelf by shelf, and on a shelf rarest first, then hybrids, then kind, then name', () => {
    const pages = [...beasts(12), compendiumPage(farPlant(7)[1]), compendiumPage(held('Platypus', { parents: [1, 2], gen: 2 })[1]), compendiumPage(held('Halophile')[1])];
    const page = alone(pages);
    const order = listed(pages).map((one) => one.id);
    // Neither the order stored nor the order of rarity alone: the shelves come first.
    expect(order).not.toEqual(pages.map((one) => one.id));
    expect(order).not.toEqual([...pages].sort(compareCodexEntriesV1).map((one) => one.id));
    expect(new Set(pages.map((one) => codexShelfOfV1(one))).size).toBeGreaterThan(2);
    expect(galleryShown(pages, DEFAULT_CODEX_LIST_VIEW_V1).map((one) => one.id)).toEqual(order);
    // The tiles the window holds are the first of that order.
    const drawn = page.tiles().map((tile) => tile.dataset['gt']);
    expect([drawn.length > 7, drawn]).toEqual([true, order.slice(0, drawn.length)]);
    page.view.dispose();
  });

  it('of 1,500 species only the tiles in view exist, and a picture was asked for those alone', () => {
    const pages = beasts(1500);
    const page = alone(pages);
    const order = galleryShown(pages, DEFAULT_CODEX_LIST_VIEW_V1);
    const first = page.tiles();
    expect(first.length).toBeGreaterThan(3);
    expect(first.length).toBeLessThan(40);
    expect(first.map((tile) => tile.dataset['gt'])).toEqual(order.slice(0, first.length).map((one) => one.id));
    expect(page.pictures).toEqual(order.slice(0, first.length).map((one) => one.genome));
    // Scrolled to the middle: still a screenful, a picture asked for each tile that came and for no other.
    const high = parseFloat(page.view.el.querySelector<HTMLElement>('.codex-grid')!.style.height);
    expect(high).toBeGreaterThan(50_000);
    page.pictures.length = 0;
    page.scroller().scrollTop = Math.round(high / 2);
    page.scroller().dispatchEvent(new Event('scroll'));
    runFrames();
    const middle = page.tiles();
    expect(middle.length).toBeLessThan(40);
    expect(middle.some((tile) => first.includes(tile))).toBe(false);
    expect(page.pictures).toEqual(middle.map((tile) => order.find((one) => one.id === tile.dataset['gt'])!.genome));
    // The tiles that left hold no picture any more: every canvas of theirs is of no size.
    expect(first.every((tile) => !tile.isConnected && [...tile.querySelectorAll('canvas')].every((canvas) => canvas.width === 0 && canvas.height === 0))).toBe(true);
    expect(middle.every((tile) => tile.querySelector<HTMLCanvasElement>('canvas.specimen-art')!.width > 0)).toBe(true);
    page.view.dispose();
    expect(middle.every((tile) => !tile.isConnected)).toBe(true);
  });

  it('a tile is a kit tile of one fixed size on whole pixels, two to a row on a phone, with its specimen by the rule', () => {
    const page = alone(beasts(5));
    const tiles = page.tiles();
    expect(tiles.every((tile) => tile.classList.contains('kit-tile') && tile.type === 'button')).toBe(true);
    const sizes = new Set(tiles.map((tile) => `${tile.style.width} ${tile.style.height}`));
    expect(sizes.size).toBe(1);
    expect([...sizes][0]).toMatch(/^\d+px \d+px$/);
    const wide = parseFloat(tiles[0]!.style.width);
    // Two columns in 390, 6 apart: 192 each.
    expect([wide, tiles.map((tile) => tile.style.left)]).toEqual([192, ['0px', '198px', '0px', '198px', '0px']]);
    // The specimen has the tile's width inside its frame and 108 of height: the drawn patch of 30 by 20 is shown
    // five times (108 / 20 = 5.4; the width allows that or more).
    const art = tiles[0]!.querySelector<HTMLCanvasElement>('.kit-tile-art canvas.specimen-art')!;
    const pad = wornPiece('tile-rest').piece.inset;
    expect([art.width, art.height, art.dataset['scale'], art.style.width]).toEqual([192 - pad.left - pad.right, 108, '5', `calc(${192 - pad.left - pad.right} * var(--kit-px))`]);
    expect(art.width).toBeGreaterThanOrEqual(150);
    page.view.dispose();
  });

  it('on a sheet that is not narrow the tiles are large: three across the broad sheet of a wide view, where a narrow sheet of that width would hold five', () => {
    pretendSize(770, 600);
    try {
      const page = alone(beasts(7));
      const lefts = (): string[] => [...new Set(page.tiles().map((tile) => tile.style.left))];
      // Tiles of 240 at least, 6 apart: three fit 770 (3 * 240 + 2 * 6 = 732; four need 978). Each (770 - 12) / 3 = 252 wide.
      expect([lefts(), page.tiles()[0]!.style.width]).toEqual([['0px', '258px', '516px'], '252px']);
      // The specimen has all of that width, and is larger for it only where the height of 108 allows.
      expect(page.tiles()[0]!.querySelector<HTMLCanvasElement>('canvas.specimen-art')!.width).toBeGreaterThan(230);
      page.view.dispose();
      // The same width on a narrow sheet (a phone on its side): tiles of the phone's size, as many as fit.
      const pad = wornPiece('tile-rest').piece.inset;
      const fit = Math.floor((770 + 6) / (pad.left + 128 + pad.right + 6));
      const narrow = alone(beasts(7));
      const sheet = document.createElement('div');
      sheet.dataset['panelW'] = 'narrow';
      document.body.append(sheet);
      sheet.append(narrow.view.el);
      narrow.view.refresh();
      expect([fit > 3, new Set(narrow.tiles().map((tile) => tile.style.left)).size]).toEqual([true, fit]);
      narrow.view.dispose();
    } finally { pretendSize(390, 600); }
  });

  it('a name too long for its tile is one line cut with an ellipsis, the tile no higher, and a reader is given it whole', () => {
    const [plain, long] = beasts(2) as [CompendiumPage, CompendiumPage];
    const name = 'Extraordinarily Long-Named Wanderer Of The Outermost Reaches';
    const page = alone([plain, { ...long, name }]);
    const tile = page.tiles().find((one) => one.dataset['gt'] === long.id)!;
    const other = page.tiles().find((one) => one.dataset['gt'] === plain.id)!;
    const shown = tile.querySelector('.kit-tile-name')!.textContent!;
    expect(shown.length).toBeLessThan(name.length);
    expect(/(…|\.\.\.)$/.test(shown) && name.startsWith(shown.replace(/(…|\.\.\.)$/, '').trimEnd())).toBe(true);
    expect([nameOf(tile), tile.style.height]).toEqual([name, other.style.height]);
    expect(other.querySelector('.kit-tile-name')!.textContent).toBe(plain.name);
    page.view.dispose();
  });

  it('a tile\'s name for a reader carries its name, rarity, kind and world, and the unseen, scout and wound words when true; the three marks are drawn only then', () => {
    const civet = compendiumPage(held('Civet', { hurt: 0.4 }, { where: { ...EARTH_PLACE }, tier: 2 })[1]);
    const frog = compendiumPage(held('Frog')[1]);
    const hybrid = compendiumPage(held('Platypus', { parents: [1, 2], gen: 2 }, { hybrid: true, tier: 1 })[1]);
    const page = alone([civet, frog, hybrid], { seen: [frog.id, hybrid.id], scoutId: civet.id });
    const tile = (one: CompendiumPage): HTMLButtonElement => page.tiles().find((made) => made.dataset['gt'] === one.id)!;
    expect(tile(civet).getAttribute('aria-label')).toBe('Civet · Notable · Fauna · Earth · Not yet viewed · SCOUT · Injured');
    expect(tile(frog).getAttribute('aria-label')).toBe('Frog · Common · Fauna · Earth');
    expect(tile(hybrid).getAttribute('aria-label')).toBe('Platypus · Uncommon · Hybrid · gen 2');
    const marks = (one: CompendiumPage): Array<boolean | number> => [tile(one).hasAttribute('data-unseen'), tile(one).hasAttribute('data-scout'), tile(one).hasAttribute('data-wound'),
      tile(one).querySelectorAll('.codex-tile-unseen').length, tile(one).querySelectorAll('.codex-tile-marks .icon').length];
    expect([marks(civet), marks(frog), marks(hybrid)]).toEqual([[true, true, true, 1, 2], [false, false, false, 0, 0], [false, false, false, 0, 0]]);
    // The marks are for the eye: the name says them.
    expect([...tile(civet).querySelectorAll('.codex-tile-unseen, .codex-tile-marks')].every((mark) => mark.getAttribute('aria-hidden') === 'true')).toBe(true);
    // One mark alone.
    page.view.refresh({ ...page.model, seen: [civet.id, frog.id, hybrid.id], scoutId: frog.id });
    expect([marks(civet), marks(frog)]).toEqual([[false, false, true, 0, 1], [false, true, false, 0, 1]]);
    page.view.dispose();
  });

  it('a press of a tile says which was chosen; the chosen tile alone is pressed, and keeps the focus when the gallery is drawn again', () => {
    const pages = beasts(4);
    const page = alone(pages);
    const order = galleryShown(pages, DEFAULT_CODEX_LIST_VIEW_V1);
    expect(page.tiles().filter((tile) => tile.getAttribute('aria-pressed') === 'true').map((tile) => tile.dataset['gt'])).toEqual([pages[0]!.id]);
    const third = page.tiles()[2]!;
    third.focus();
    third.click();
    expect(page.heard).toEqual([`choose ${order[2]!.id}`]);
    page.view.refresh({ ...page.model, chosenId: order[2]!.id });
    expect(page.tiles().map((tile) => tile.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false']);
    expect(document.activeElement).toBe(page.tiles()[2]);
    expect(page.tiles()[2]!.querySelector('canvas[data-piece="tile-chosen"]')).not.toBeNull();
    page.view.dispose();
  });

  it('the choice is the one last made while it is shown, else the first shown, else none', () => {
    const pages = galleryShown(beasts(4), DEFAULT_CODEX_LIST_VIEW_V1);
    expect([chosenIn(pages, pages[2]!.id), chosenIn(pages, null), chosenIn(pages, 'gone'), chosenIn([], pages[2]!.id)]).toEqual([pages[2]!.id, pages[0]!.id, pages[0]!.id, null]);
  });

  it('the window\'s place is filled by whoever is given it, for the chosen specimen: beside the grid, and above it in the one scrolling area of a narrow sheet; with nothing chosen it stays empty', () => {
    const pages = beasts(3);
    const asked: Array<[string | null, GalleryOn, { w: number; h: number }]> = [];
    const page = alone(pages, {}, (model, on, room) => {
      asked.push([model.chosenId, on, { ...room }]);
      const box = document.createElement('div');
      box.className = 'test-window';
      box.append(Object.assign(document.createElement('button'), { type: 'button', textContent: 'notes' }), Object.assign(document.createElement('button'), { type: 'button', textContent: 'world' }));
      box.children[0]!.setAttribute('data-gallery', 'card');
      box.children[1]!.setAttribute('data-gallery', 'travel');
      return box;
    });
    // Beside the grid: a room as wide as its column (390 here), of the scene's own shape (9 to 16).
    expect(asked).toEqual([[pages[0]!.id, page.on, { w: 390, h: 219 }]]);
    const box = (): Element => page.view.el.querySelector('.test-window')!;
    expect([page.view.el.dataset['window'], box().closest('.codex-gallery-side') !== null, page.scroller().contains(box())]).toEqual(['beside', true, false]);
    // Its two buttons are the gallery's to hear, for the chosen specimen.
    box().querySelector<HTMLElement>('[data-gallery="card"]')!.click();
    box().querySelector<HTMLElement>('[data-gallery="travel"]')!.click();
    expect(page.heard).toEqual([`card ${pages[0]!.id}`, `travel ${pages[0]!.id}`]);
    // On a narrow sheet: in the scrolling area, before the keys and the grid, in a lower room (44 rows to 100 columns).
    const sheet = document.createElement('div');
    sheet.dataset['panelW'] = 'narrow';
    document.body.append(sheet);
    sheet.append(page.view.el);
    page.view.refresh();
    expect([asked.length, asked[1]![2], page.view.el.dataset['window'], page.scroller().contains(box())]).toEqual([2, { w: 390, h: 172 }, 'above', true]);
    const follows = (later: string): boolean => Boolean(box().compareDocumentPosition(page.view.el.querySelector(later)!) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect([follows('[data-gallery="list"]'), follows('.codex-grid')]).toEqual([true, true]);
    page.view.refresh({ ...page.model, view: { kingdom: 'Fungi', rarityFloor: 0 }, chosenId: null });
    expect([asked.length, page.view.el.querySelector('.test-window'), page.tiles().length, page.view.el.dataset['window']]).toEqual([2, null, 0, 'none']);
    page.view.dispose();
    // Given to no one, the place holds nothing.
    const bare = alone(pages);
    expect([bare.view.el.querySelector('.codex-gallery-window')!.childNodes.length, bare.view.el.dataset['window']]).toEqual([0, 'none']);
    bare.view.dispose();
  });

  it('on a narrow sheet the window gives up rows of its head until a whole row of tiles is in view under it', () => {
    const page = alone(beasts(4), {}, () => document.createElement('div'));
    const sheet = document.createElement('div');
    sheet.dataset['panelW'] = 'narrow';
    document.body.append(sheet);
    sheet.append(page.view.el);
    const place = page.view.el.querySelector<HTMLElement>('.codex-gallery-window')!;
    const row = (): number => parseFloat(page.tiles()[0]!.style.height);
    const stands = (top: number): string => {
      Object.defineProperty(page.view.el.querySelector('.codex-grid')!, 'offsetTop', { configurable: true, value: top });
      page.view.refresh();
      return place.style.getPropertyValue('--codex-window-give');
    };
    // The area is 600 high. The grid 400 down: a row fits under it, nothing is given.
    expect([row() > 100 && row() < 200, stands(400)]).toEqual([true, '0']);
    // The grid 520 down: the row ends 520 + its height - 600 past the foot, and the window gives exactly that.
    expect(stands(520)).toBe(String(520 + row() - 600));
    page.view.dispose();
  });

  it('beside the list key stands the rarest find, as the list\'s note names it', () => {
    const pages = [compendiumPage(held('Frog')[1]), compendiumPage({ ...farPlant(7)[1], tier: 5 }), compendiumPage({ ...farBeast(11)[1], tier: 3 })];
    const page = alone(pages);
    const rarest = page.view.el.querySelector('.codex-gallery-keys [data-sel="codex-gallery-rarest"]')!;
    expect([pages[1]!.rarity!.name, rarest.textContent]).toEqual(['Legendary', `Rarest: Legendary ${pages[1]!.name}`]);
    // With nothing graded above the least, no find is named.
    const plain = alone([compendiumPage(held('Frog')[1])]);
    expect(plain.view.el.querySelector('[data-sel="codex-gallery-rarest"]')).toBeNull();
    page.view.dispose();
    plain.view.dispose();
  });

  it('the list key is a kit button named for the list, and says it was pressed', () => {
    const page = alone(beasts(2));
    const listKey = page.view.el.querySelector<HTMLButtonElement>('[data-gallery="list"]')!;
    expect([listKey.classList.contains('kit-button'), listKey.textContent, listKey.getAttribute('aria-label'), listKey.querySelector('.icon') !== null]).toEqual([true, 'Compendium', 'Compendium list', true]);
    listKey.click();
    expect(page.heard).toEqual(['list']);
    page.view.dispose();
  });
});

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
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.rows(), page.shelves(), page.body().querySelector('.codex-chips')]).toEqual(['gallery', [], [], null]);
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
    const floor = page.q('[data-gr="3"]');
    expect([floor.textContent, floor.getAttribute('aria-pressed')]).toEqual(['Rare+', 'false']);
    floor.focus();
    floor.click();
    expect([[...names(page)].sort(), page.q('[data-gr="3"]').getAttribute('aria-pressed'), document.activeElement === page.q('[data-gr="3"]')]).toEqual([[legend[1].name, rare[1].name].sort(), 'true', true]);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('2 species shown · 4 species in all');
    page.q('[data-gr="5"]').click();
    expect(names(page)).toEqual([legend[1].name]);
    page.q('[data-gr="6"]').click();
    expect([names(page), page.q<HTMLElement>('[data-sel="codex-none"]').textContent]).toEqual([[], 'No species at Mythic or above yet — the rarest finds live farthest out.']);
    page.q('[data-gr="0"]').click();
    const kind = page.q('[data-gk="Fauna"]');
    kind.focus();
    kind.click();
    expect([[...names(page)].sort(), document.activeElement === page.q('[data-gk="Fauna"]'), page.body().querySelector('[data-sel="codex-none"]')]).toEqual([['Civet', 'Frog', rare[1].name].sort(), true, null]);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('3 fauna shown · 4 species in all');
    page.q('[data-gk="Fungi"]').click();
    expect([names(page), page.q<HTMLElement>('[data-sel="codex-none"]').textContent]).toEqual([[], 'Nothing on this shelf yet — every fungi you catalogue will land here.']);
    // The list behind the list key is sifted by the same choices.
    page.q('[data-gk="Fauna"]').click();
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
    page.q('[data-gr="3"]').click();
    // The Frog (tier 0) is not shown at Rare+: the first shown, the far flora, is chosen.
    expect(page.tiles().map((tile) => [nameOf(tile), tile.getAttribute('aria-pressed')])).toEqual([[legend[1].name, 'true'], [rare[1].name, 'false']]);
    page.q('[data-gr="6"]').click();
    expect(page.tiles()).toEqual([]);
    // Shown again, the choice is where it moved to: it does not jump back.
    page.q('[data-gr="0"]').click();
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
    expect([page.q<HTMLElement>('.codex').dataset['pane'], page.tiles(), page.shelves().length, page.body().querySelector('.codex-chips') !== null]).toEqual(['list', [], 4, true]);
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
    expect([pseudo.q('[data-gr="3"]').textContent, pseudo.q('[data-gallery="list"]').getAttribute('aria-label'), pseudo.q('[data-gallery="list"]').textContent])
      .toEqual([pseudoLocalize('Rare+'), pseudoLocalize('Compendium list'), pseudoLocalize('Compendium')]);
    // A species' own name and its world are the game's text; its rarity, its kind and its marks are the interface's words.
    expect(pseudo.tile('Civet').getAttribute('aria-label')).toBe(['Civet', pseudoLocalize('Notable'), pseudoLocalize('Fauna'), 'Earth', pseudoLocalize('Not yet viewed'), pseudoLocalize('SCOUT'), pseudoLocalize('Injured')].join(' · '));
  });
});
