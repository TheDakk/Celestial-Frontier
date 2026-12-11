// @vitest-environment jsdom
// The chosen specimen's window in the Compendium's gallery: the specimen in the scene of its home world, what its
// card and its row say of it, and the ways to its field notes and back to its world.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import { compendiumPage } from '../src/compendium';
import { paintPixels } from '../src/platform/canvas';
import { settleWindows, specimenFrame, type WindowPorts } from '../src/screens/compendium-window';
import { pseudoLocalize } from '../src/ui';
import { key } from './screen-map-support';
import { EARTH_PLACE, held, withCompendium } from './screen-compendium-support';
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
    // The scene: Earth's temperate land (the land region its landings most often meet), by the land route, in that region's own kit; 390 wide and 172 high (44 rows to 100 columns), one art pixel to the kit pixel.
    const scene = stage(page).querySelector<HTMLCanvasElement>('canvas.codex-window-scene')!;
    expect([stage(page).dataset['scene'], scene.width, scene.height, scene.style.width, scene.style.height]).toEqual(['temperate', 390, 172, 'calc(390 * var(--kit-px))', 'calc(172 * var(--kit-px))']);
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
    // The Frog is chosen as the gallery opens (it stands first); a press of the chosen tile would open its card.
    page.tile('Civet').click();
    page.tile('Frog').click();
    expect([text(windowOf(page), '.kit-window-title'), chosen(page), page.card()]).toEqual(['Frog', ['Frog'], null]);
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
    // The Frog, which stands first, is the chosen one.
    const scroller = page.q<HTMLElement>('.codex-gallery .kit-scroll-body');
    scroller.scrollTop = 41;
    page.tile('Frog').focus();
    const specimenColours = (): number => new Set(paintedBy(stage(page).querySelector<HTMLCanvasElement>('canvas.specimen-art')!)).size;
    expect([stage(page).dataset['scene'], stage(page).querySelector('canvas.codex-window-scene'), specimenColours() <= 3]).toEqual(['none', null, true]);
    kitsArrive(KITS);
    await settled();
    expect([stage(page).dataset['scene'], stage(page).querySelector('canvas.codex-window-scene') !== null, text(windowOf(page), '.kit-window-title')]).toEqual(['temperate', true, 'Frog']);
    expect([chosen(page), scroller.scrollTop, document.activeElement === page.tile('Frog')]).toEqual([['Frog'], 41, true]);
    // The parts packs: the specimen in the window is the drawn creature now, not the marked tile.
    partsArrive([testPartsText()]);
    await settled();
    expect([specimenColours() > 3, chosen(page), scroller.scrollTop, document.activeElement === page.tile('Frog'), stage(page).dataset['scene']]).toEqual([true, ['Frog'], 41, true, 'temperate']);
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

  it('a nameplate that would stand over the specimen is given room of its own: the window is made taller by what the plate needs, its scene with it, and gives none of it up; a plate beside the specimen changes nothing', () => {
    const asked: number[] = [];
    const ports: WindowPorts = {
      locale: 'en',
      picture() {
        const canvas = document.createElement('canvas');
        const pixels = new Uint8Array(48 * 32);
        for (let y = 6; y < 26; y++) pixels.fill(1, y * 48 + 9, y * 48 + 39);
        paintPixels(canvas, { w: 48, h: 32, pixels }, [0, 0x33aa55]);
        return canvas;
      },
      // A scene of the size asked, the specimen's place in its middle, 12 rows of ground under its feet.
      scene(_page, size) {
        asked.push(size.h);
        return { w: size.w, h: size.h, pixels: new Uint16Array(size.w * size.h), colours: [0x102030], stand: { x: size.w >> 1, ground: size.h - 13 }, regionKey: 'r', route: 'land', kit: 'k', standIn: false, shadow: false };
      },
    };
    const page = compendiumPage(civet()[1]);
    /** The frame laid out one CSS pixel to the art pixel, its plate `wide` by `high` at the frame's (9, 8). */
    const laid = (wide: number, high: number) => {
      asked.length = 0;
      const frame = specimenFrame(page, ports, { w: 300, h: 132 }, 'ink');
      document.body.replaceChildren(frame);
      const [stage, art, plate] = [frame.querySelector<HTMLElement>('.codex-window-stage')!, frame.querySelector<HTMLCanvasElement>('canvas.specimen-art')!, frame.querySelector<HTMLElement>('.kit-window-title')!];
      const box = (left: number, top: number, w: number, h: number) => () => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON() {} });
      frame.getBoundingClientRect = box(0, 0, 300, 132);
      art.getBoundingClientRect = box(150 - art.width / 2, 0, art.width, art.height);
      plate.getBoundingClientRect = box(9, 8, wide, high);
      const drawn = { wide: Number(art.dataset['wide']), high: Number(art.dataset['high']) };
      settleWindows(document.body);
      const read = (name: string): number => Number(stage.style.getPropertyValue(name));
      return { stage, art, drawn, asked: [...asked], tall: read('--codex-window-h'), least: read('--codex-window-min') };
    };
    // The specimen is drawn 30 by 20 at a whole scale, about the middle column (150): a plate 40 wide ends left of it.
    const beside = laid(40, 20);
    expect([beside.drawn.wide % 30, beside.drawn.wide <= 180, 150 - beside.drawn.wide / 2 > 49]).toEqual([0, true, true]);
    expect([beside.asked, beside.tall, beside.least, beside.stage.dataset['plateRoom']]).toEqual([[132], 132, beside.drawn.high + 12 + 10, undefined]);
    // A plate 200 wide and 60 high lies over it: the window is as tall as the plate's foot (68), 2 clear, the specimen and its 12 of ground.
    const over = laid(200, 60);
    const tall = 68 + 2 + over.drawn.high + 12;
    expect(tall).toBeGreaterThan(132);
    expect([over.asked, over.tall, over.least, over.stage.dataset['plateRoom'], over.art.style.bottom]).toEqual([[132, tall], tall, tall, `${tall - (over.drawn.high + 22)} ${tall - 132}`, 'calc(12 * var(--kit-px))']);
    expect(over.stage.querySelector<HTMLCanvasElement>('canvas.codex-window-scene')!.height).toBe(tall);
    // A low plate over it in a window already tall enough: nothing grows, and the stage gives up no row under the plate's room.
    const low = laid(200, 10);
    expect([low.asked, low.tall, low.least, low.stage.dataset['plateRoom']]).toEqual([[132], 132, 18 + 2 + low.drawn.high + 12, '10 0']);
  });
});
