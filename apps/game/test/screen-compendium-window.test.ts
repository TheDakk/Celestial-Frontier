// @vitest-environment jsdom
// The chosen specimen's window in the Compendium's gallery: the specimen in the scene of its home world, what its
// card and its row say of it, and the ways to its field notes and back to its world.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import { compendiumPage, specimenArt } from '../src/compendium';
import { pseudoLocalize } from '../src/ui';
import { key } from './screen-map-support';
import { EARTH_PLACE, held, paintedHash, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const KITS = (['land', 'island', 'reef', 'abyss', 'deck'] as const).map((route) => testSceneKitText(route));
const civet = (creature: Record<string, unknown> = {}) => held('Civet', creature, { where: { ...EARTH_PLACE } });
const frog = () => held('Frog', {}, { where: { ...EARTH_PLACE } });
type Page = Awaited<ReturnType<typeof withCompendium>>;
const windowOf = (page: Page): HTMLElement => page.q<HTMLElement>('[data-sel="codex-window"]');
const stage = (page: Page): HTMLElement => windowOf(page).querySelector<HTMLElement>('.codex-window-stage')!;
const text = (root: Element, selector: string): string => root.querySelector(selector)!.textContent!;
const chosen = (page: Page): string[] => page.tiles().filter((tile) => tile.getAttribute('aria-pressed') === 'true').map((tile) => tile.getAttribute('aria-label')!.split(' · ')[0]!);

describe('the chosen specimen\'s window', () => {
  it('shows the chosen specimen standing in the scene of its home world, under its name, above the keys and the grid of a phone', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS });
    await settled();
    const first = chosen(page)[0]!;
    const shown = windowOf(page);
    expect([shown.dataset['id'] === page.tiles()[0]!.dataset['gt'], text(shown, '.kit-window-title'), shown.querySelector('canvas[data-piece="viewing-window-frame"]') !== null]).toEqual([true, first, true]);
    // The scene: Earth's open sea (the region its landings most often meet), by the island route, in that region's own kit; 390 wide and 172 high (44 rows to 100 columns), one art pixel to the kit pixel.
    const scene = stage(page).querySelector<HTMLCanvasElement>('canvas.codex-window-scene')!;
    expect([stage(page).dataset['scene'], scene.width, scene.height, scene.style.width, scene.style.height]).toEqual(['opensea', 390, 172, 'calc(390 * var(--kit-px))', 'calc(172 * var(--kit-px))']);
    expect(new Set(paintedBy(scene)).size).toBeGreaterThan(8);
    // The specimen: by the specimen rule, in a room of 192 by 108 at most, its feet on the scene's place, its shadow under it.
    const specimen = stage(page).querySelector<HTMLCanvasElement>('canvas.specimen-art')!;
    expect([specimen.width, specimen.height, Number(specimen.dataset['scale']) >= 1, stage(page).dataset['shadow']]).toEqual([192, 108, true, 'true']);
    expect([specimen.style.position, /^calc\(\d+ \* var\(--kit-px\)\)$/.test(specimen.style.left), specimen.style.bottom]).toEqual(['absolute', true, 'calc(12 * var(--kit-px))']);
    // On the phone's narrow sheet it stands in the scrolling area, before the list key and the grid.
    const scroller = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    const follows = (later: string): boolean => Boolean(shown.compareDocumentPosition(page.q(later)) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect([document.getElementById('panel-compendium')!.dataset['panelW'], scroller.contains(shown), follows('[data-gallery="list"]'), follows('.codex-grid')]).toEqual(['narrow', true, true, true]);
    expect(page.body().querySelectorAll('[data-gallery="list"]').length).toBe(1);
  });

  it('says what the card and the row say of the species: the rarity, the realm and the world, and its line', async () => {
    const page = await withCompendium({ codex: [civet({ hurt: 0.4 }), frog()], gallery: true, scenes: KITS });
    page.tile('Civet').click();
    const entry = (await page.stored()).codex.find(([, one]) => one.name === 'Civet')![1];
    const [origin, line] = [text(windowOf(page), '[data-sel="codex-window-origin"]'), text(windowOf(page), '[data-sel="codex-window-desc"]')];
    expect([origin, line]).toEqual(['Notable · Subterranean Life · Earth', compendiumPage(entry).desc]);
    // Choosing it opened no card and marked no page seen.
    expect([page.card(), page.specimens, (await page.stored()).seenSp]).toEqual([null, [], []]);
    // The card says the same under the name, and the row begins with the same line.
    page.q('[data-gallery="card"]').click();
    expect(text(page.card()!, '[data-sel="codex-origin"]')).toBe(origin);
    page.q('[data-codex="back"]').click();
    page.toList();
    page.q('[data-ck="Fauna"]').click();
    expect(page.row('Civet').querySelector('.codex-row-line')!.textContent!.startsWith(line)).toBe(true);
  });

  it('a tile chosen changes the window to its species; Field notes opens that species\' card, and the way back returns to the button', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS });
    page.tile('Frog').click();
    expect([text(windowOf(page), '.kit-window-title'), chosen(page)]).toEqual(['Frog', ['Frog']]);
    page.tile('Civet').click();
    expect(text(windowOf(page), '.kit-window-title')).toBe('Civet');
    const notes = page.q('[data-gallery="card"]');
    expect([notes.textContent, notes.classList.contains('kit-button')]).toEqual(['Field notes', true]);
    notes.focus();
    notes.click();
    await settled();
    const id = page.live.codex.find(([, one]) => one.name === 'Civet')![0];
    expect([text(page.card()!, '[data-sel="codex-name"]'), page.specimens, (await page.stored()).seenSp, page.q<HTMLElement>('.codex').dataset['view']]).toEqual(['Civet', [{ id }], [id], 'detail']);
    page.q('[data-codex="back"]').click();
    expect([page.card(), page.q<HTMLElement>('.codex').dataset['pane'], chosen(page), document.activeElement === page.q('[data-gallery="card"]')]).toEqual([null, 'gallery', ['Civet'], true]);
    // Escape from the card does the same.
    page.q('[data-gallery="card"]').click();
    key(page.card()!, 'Escape');
    expect([page.card(), page.panels.openId(), text(windowOf(page), '.kit-window-title')]).toEqual([null, 'compendium', 'Civet']);
  });

  it('the world\'s button is the card\'s way back to it, in the card\'s words; a hybrid and a species with no world have none, and no scene', async () => {
    const hybrid = held('Platypus', { parents: [1, 2], gen: 2 }, { where: { ...EARTH_PLACE } });
    const page = await withCompendium({ codex: [civet(), held('Frog'), hybrid], gallery: true, scenes: KITS });
    await settled();
    page.tile('Civet').click();
    const travel = page.q('[data-gallery="travel"]');
    expect([travel.textContent, travel.getAttribute('aria-label'), travel.title, travel.classList.contains('kit-button')]).toEqual(['Earth', 'Travel to Earth', 'Travel to Earth', true]);
    // A species with no world stored: no button, and the window's plain fill with the specimen in it.
    page.tile('Frog').click();
    expect([page.body().querySelector('[data-gallery="travel"]'), stage(page).dataset['scene'], stage(page).querySelector('canvas.codex-window-scene'), stage(page).querySelector('canvas.specimen-art') !== null, stage(page).dataset['shadow']])
      .toEqual([null, 'none', null, true, undefined]);
    // A hybrid, though its place is stored: the same, as its card offers no way back.
    expect((await page.stored()).codex.map(([, one]) => one.hybrid)).toEqual([false, false, true]);
    page.tile('Platypus').click();
    expect([page.body().querySelector('[data-gallery="travel"]'), stage(page).dataset['scene'], text(windowOf(page), '[data-sel="codex-window-origin"]')]).toEqual([null, 'none', 'Uncommon · Hybrid · generation 2']);
    page.q('[data-gallery="card"]').click();
    expect(page.body().querySelector('[data-codex="travel"]')).toBeNull();
    page.q('[data-codex="back"]').click();
    // Pressed, the button closes the Compendium, sends the ship and says so, as the card's does (LEGACY 15341-15345).
    page.tile('Civet').click();
    page.q('[data-gallery="travel"]').click();
    expect([page.panels.openId(), page.nav.nav.mode, page.chrome.toast.textContent]).toEqual([null, 'system', 'Course PlottedReturning to Earth — where you first catalogued Civet.']);
  });

  it('with no kit loaded the window is its plain fill; when the kits and the packs arrive it is drawn again, the chosen tile, the scroll and the focus kept', async () => {
    let kitsArrive: (texts: readonly string[]) => void = () => {};
    let partsArrive: (texts: readonly string[]) => void = () => {};
    const page = await withCompendium({
      codex: [civet(), frog()], gallery: true,
      scenes: new Promise((resolve) => { kitsArrive = resolve; }), parts: new Promise((resolve) => { partsArrive = resolve; }),
    });
    page.tile('Frog').click();
    const scroller = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    scroller.scrollTop = 41;
    page.tile('Frog').focus();
    const specimenColours = (): number => new Set(paintedBy(stage(page).querySelector<HTMLCanvasElement>('canvas.specimen-art')!)).size;
    expect([stage(page).dataset['scene'], stage(page).querySelector('canvas.codex-window-scene'), specimenColours() <= 3]).toEqual(['none', null, true]);
    kitsArrive(KITS);
    await settled();
    expect([stage(page).dataset['scene'], stage(page).querySelector('canvas.codex-window-scene') !== null, text(windowOf(page), '.kit-window-title')]).toEqual(['opensea', true, 'Frog']);
    expect([chosen(page), scroller.scrollTop, document.activeElement === page.tile('Frog')]).toEqual([['Frog'], 41, true]);
    // The parts packs: the specimen in the window is the drawn creature now, not the marked tile.
    partsArrive([testPartsText()]);
    await settled();
    expect([specimenColours() > 3, chosen(page), scroller.scrollTop, document.activeElement === page.tile('Frog'), stage(page).dataset['scene']]).toEqual([true, ['Frog'], 41, true, 'opensea']);
  });

  it('the specimen in the window, in its tile and on its card come from one picture', async () => {
    const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS });
    page.tile('Civet').click();
    const inWindow = stage(page).querySelector<HTMLCanvasElement>('canvas.specimen-art')!;
    const inTile = page.tile('Civet').querySelector<HTMLCanvasElement>('canvas.specimen-art')!;
    const [windowHash, tileHash] = [paintedHash(inWindow), paintedHash(inTile)];
    const rooms = [{ w: inWindow.width, h: inWindow.height }, { w: inTile.width, h: inTile.height }];
    page.q('[data-gallery="card"]').click();
    const onCard = page.card()!.querySelector<HTMLCanvasElement>('.codex-portrait canvas')!;
    // The card's picture, put through the specimen rule for each room, is what each shows.
    expect([paintedHash(specimenArt(onCard, rooms[0]!)), paintedHash(specimenArt(onCard, rooms[1]!))]).toEqual([windowHash, tileHash]);
    expect(new Set(paintedBy(onCard)).size).toBeGreaterThan(3);
    // The instrument tells two creatures apart.
    page.q('[data-codex="back"]').click();
    page.tile('Frog').click();
    expect(paintedHash(stage(page).querySelector<HTMLCanvasElement>('canvas.specimen-art')!)).not.toBe(windowHash);
  });

  it('on a sheet that is not narrow the window stands beside the grid, in a room of the scene\'s own shape; with the card open the card stands there', async () => {
    pretendSize(900, 600);
    try {
      const page = await withCompendium({ codex: [civet(), frog()], gallery: true, scenes: KITS, width: 1280 });
      await settled();
      expect(document.getElementById('panel-compendium')!.dataset['panelW']).toBe('broad');
      const scene = stage(page).querySelector<HTMLCanvasElement>('canvas.codex-window-scene')!;
      // Its column is wider than the scene: the window is the scene's own size, 480 by 270 (9 rows to 16 columns), and no larger.
      expect([page.q<HTMLElement>('.codex-gallery').dataset['window'], windowOf(page).closest('.codex-gallery-side') !== null, scene.width, scene.height]).toEqual(['beside', true, 480, 270]);
      expect(page.q<HTMLElement>('.codex-gallery .kit-scroll-body').contains(windowOf(page))).toBe(false);
    } finally { pretendSize(390, 600); }
  });

  it('its own words are in the Compendium\'s catalogue, and another locale rewrites them; the species\' are data', async () => {
    const pseudo = await withCompendium({ codex: [civet()], gallery: true, scenes: KITS, search: '?locale=qps-ploc' });
    expect([pseudo.q('[data-gallery="card"]').textContent, pseudo.q('[data-gallery="travel"]').getAttribute('aria-label'), pseudo.q('[data-gallery="travel"]').textContent])
      .toEqual([pseudoLocalize('Field notes'), `${pseudoLocalize('Travel to')} Earth`, 'Earth']);
    expect([text(windowOf(pseudo), '.kit-window-title'), text(windowOf(pseudo), '[data-sel="codex-window-origin"]')]).toEqual(['Civet', `${pseudoLocalize('Notable')} · Subterranean Life · Earth`]);
    expect(text(pseudo.body(), '[data-sel="codex-gallery-rarest"]')).toBe(`${pseudoLocalize('Rarest:')} ${pseudoLocalize('Notable')} Civet`);
  });
});
