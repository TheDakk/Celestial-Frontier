// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createBus } from '../src/bus';
import type { GameEvents } from '../src/events';
import { createScreenRegistry, type ScreenContext, type ScreenDef } from '../src/screens/registry';
import { chromeArrangement, dockArrangement, lostBesideSheet, mapBesideSheet, mapNames, mountChrome } from '../src/screens/chrome';
import { createPanelManager } from '../src/ui';
import { pretendLayout } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();

const ctx: ScreenContext = { bus: createBus<GameEvents>(), sizeClass: () => 'compact', inputMode: () => 'mouse' };
function screen(id: string, dock?: NonNullable<ScreenDef['dock']>): ScreenDef & { unmount: ReturnType<typeof vi.fn<() => void>> } {
  const unmount = vi.fn<() => void>();
  return { id, ...(dock === undefined ? {} : { dock }), fixtures: [], unmount, mount(root) { root.append(`${id} is shown`); return unmount; } };
}

describe('the shell chrome', () => {
  it('the dock of a compact view is one row of tiles, each its icon above its name, and says so to the layout check when it is not', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const registry = createScreenRegistry();
    for (const def of [screen('map'), screen('atlas', { icon: 'atlas', label: 'Star Atlas', count: () => 3 }), screen('compendium', { icon: 'compendium', label: 'Compendium', count: () => 19 }),
      screen('settings', { icon: 'settings', label: 'Settings' }), screen('missions', { icon: 'missions', label: 'Missions' })]) registry.registerScreen(def);
    const panels = createPanelManager(document);
    mountChrome(document.getElementById('app')!, { screens: registry.screens(), ctx, panels, panelObserver: () => ({ observe() {}, disconnect() {} }) });
    const tiles = [...document.querySelectorAll<HTMLElement>('.dock .dock-button')];
    // Each entry: its icon, hidden from a reader, then its name, then its count where it has one.
    expect(tiles.map((tile) => [...tile.children].map((part) => part.className))).toEqual([['icon', 'dock-label', 'dock-count'], ['icon', 'dock-label', 'dock-count'], ['icon', 'dock-label'], ['icon', 'dock-label']]);
    expect(tiles.map((tile) => tile.textContent)).toEqual(['Star Atlas3', 'Compendium19', 'Settings', 'Missions']);
    const rect = (el: Element, left: number, top: number, width: number, height: number): void => {
      Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left, top, width, height, right: left + width, bottom: top + height }) });
    };
    /** Lays the tiles out: `rows` is how many stand on the first row; `beside` puts each icon beside its name. */
    const lay = (rows: number, beside = false, count: 'beside' | 'under' | 'before' = 'beside'): void => {
      tiles.forEach((tile, i) => {
        const [x, y] = i < rows ? [4 + i * 96, 780] : [4 + (i - rows) * 96, 836];
        rect(tile, x, y, 92, 52);
        rect(tile.querySelector('.icon')!, beside ? x + 6 : x + 38, beside ? y + 18 : y + 6, 16, 16);
        rect(tile.querySelector('.dock-label')!, beside ? x + 26 : x + 10, beside ? y + 18 : y + 26, 60, 16);
        const counted = tile.querySelector('.dock-count');
        if (counted !== null) rect(counted, count === 'before' ? x + 14 : count === 'under' ? x + 36 : x + 58, count === 'under' ? y + 44 : y + 5, 20, 18);
      });
    };
    const root = document.getElementById('app')!;
    lay(4);
    expect(dockArrangement(root, 'compact')).toBeNull();
    // Three and one, as it was: the fourth entry alone on a second row.
    lay(3);
    expect(dockArrangement(root, 'compact')).toBe('the dock is not one row: its entry 4 of 4 stands at 4, 836, the one before it at 196, 780');
    lay(2);
    expect(dockArrangement(root, 'compact')).toBe('the dock is not one row: its entry 3 of 4 stands at 4, 836, the one before it at 100, 780');
    // One row, but the icon beside the name.
    lay(4, true);
    expect(dockArrangement(root, 'compact')).toBe('the dock\'s entry 1 does not stand its icon above its name');
    // The tiles right, but a count on a third line under the name, or before the icon.
    lay(4, false, 'under');
    expect(dockArrangement(root, 'compact')).toBe('the dock\'s entry 1 does not stand its count beside its icon');
    lay(4, false, 'before');
    expect(dockArrangement(root, 'compact')).toBe('the dock\'s entry 1 does not stand its count beside its icon');
    // The layout check asks the chrome's rules together, each named by its part.
    expect(chromeArrangement(root, 'compact')).toEqual([['dock', 'the dock\'s entry 1 does not stand its count beside its icon']]);
    lay(4);
    expect(chromeArrangement(root, 'compact')).toEqual([]);
    lay(4, true);
    // The rule is the compact view's: a medium dock is a row of icons beside names, a wide one a column.
    expect([dockArrangement(root, 'medium'), dockArrangement(root, 'wide')]).toEqual([null, null]);
    panels.dispose();
  });

  it('beside an open sheet of a medium view the map keeps to the room the sheet leaves, and says so to the layout check when it runs under it', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const registry = createScreenRegistry();
    const map: ScreenDef = { id: 'map', fixtures: [], mount(root) { const area = document.createElement('div'); area.className = 'map-area'; root.append(area); return () => area.remove(); } };
    for (const def of [map, screen('settings', { icon: 'settings', label: 'Settings' })]) registry.registerScreen(def);
    const panels = createPanelManager(document);
    mountChrome(document.getElementById('app')!, { screens: registry.screens(), ctx, panels, panelObserver: () => ({ observe() {}, disconnect() {} }) });
    const root = document.getElementById('app')!;
    const rect = (el: Element, left: number, width: number): void => {
      Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left, top: 60, width, height: 900, right: left + width, bottom: 960 }) });
    };
    const area = document.querySelector('.stage .map-area')!;
    // No sheet open: the map has the whole view.
    rect(area, 0, 768);
    rect(document.getElementById('panel-settings')!, 368, 400);
    expect(mapBesideSheet(root, 'medium')).toBeNull();
    // The sheet opens over the right 400 px of 768: a map still 768 wide has its middle, 384, under it.
    document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
    expect(panels.openId()).toBe('settings');
    expect(mapBesideSheet(root, 'medium')).toBe('the map runs 400 px under the open sheet: its middle is at 384, the sheet begins at 368');
    expect(chromeArrangement(root, 'medium')).toEqual([['map', 'the map runs 400 px under the open sheet: its middle is at 384, the sheet begins at 368']]);
    // The map in the 368 px the sheet leaves: its middle is in sight.
    rect(area, 0, 368);
    expect(mapBesideSheet(root, 'medium')).toBeNull();
    // A compact sheet lies across the foot of the whole map: it is not judged.
    rect(area, 0, 768);
    expect(mapBesideSheet(root, 'compact')).toBeNull();
    panels.dispose();
  });

  it('a sheet of a wide view never lies over the middle of the map, and the layout check is told when one does', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const registry = createScreenRegistry();
    const map: ScreenDef = { id: 'map', fixtures: [], mount(root) { const area = document.createElement('div'); area.className = 'map-area'; root.append(area); return () => area.remove(); } };
    for (const def of [map, screen('settings', { icon: 'settings', label: 'Settings' })]) registry.registerScreen(def);
    const panels = createPanelManager(document);
    mountChrome(document.getElementById('app')!, { screens: registry.screens(), ctx, panels, panelObserver: () => ({ observe() {}, disconnect() {} }) });
    const root = document.getElementById('app')!;
    const rect = (el: Element, left: number, width: number): void => {
      Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left, top: 0, width, height: 800, right: left + width, bottom: 800 }) });
    };
    const area = document.querySelector('.stage .map-area')!;
    const sheet = document.getElementById('panel-settings')!;
    // A broad sheet, 820 px of 1280, that is not open: nothing to judge.
    rect(area, 0, 1280);
    rect(sheet, 460, 820);
    expect(mapBesideSheet(root, 'wide')).toBeNull();
    document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
    // Open over a map that keeps the whole view: the map's middle, 640, is under it.
    expect(mapBesideSheet(root, 'wide')).toBe('the open sheet lies over the middle of the map: its middle is at 640, the sheet begins at 460');
    expect(chromeArrangement(root, 'wide')).toEqual([['map', 'the open sheet lies over the middle of the map: its middle is at 640, the sheet begins at 460']]);
    // A sheet that begins on the very middle hides half of what is drawn there.
    rect(sheet, 640, 640);
    expect(mapBesideSheet(root, 'wide')).not.toBeNull();
    // The map in the 460 px the broad sheet leaves: its middle, 230, is in sight.
    rect(sheet, 460, 820);
    rect(area, 0, 460);
    expect(mapBesideSheet(root, 'wide')).toBeNull();
    // A sheet of 440 px lies over the edge of a whole map and leaves its middle in sight: no fault.
    rect(area, 0, 1280);
    rect(sheet, 840, 440);
    expect(mapBesideSheet(root, 'wide')).toBeNull();
    panels.dispose();
  });

  it('beside a sheet the map still names in sight what it named before the sheet opened, and the layout check is told what it has lost', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const registry = createScreenRegistry();
    const captions = document.createElement('div');
    captions.className = 'map-captions';
    const map: ScreenDef = { id: 'map', fixtures: [], mount(root) { const area = document.createElement('div'); area.className = 'map-area'; area.append(captions); root.append(area); return () => area.remove(); } };
    for (const def of [map, screen('settings', { icon: 'settings', label: 'Settings' })]) registry.registerScreen(def);
    const panels = createPanelManager(document);
    mountChrome(document.getElementById('app')!, { screens: registry.screens(), ctx, panels, panelObserver: () => ({ observe() {}, disconnect() {} }) });
    const root = document.getElementById('app')!;
    const rect = (el: Element, left: number, width: number, top = 60, height = 900): void => {
      Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left, top, width, height, right: left + width, bottom: top + height }) });
    };
    const name = (text: string, left: number, top = 400): HTMLElement => {
      const words = document.createElement('canvas');
      words.dataset.caption = text;
      rect(words, left, 40, top, 12);
      captions.append(words);
      return words;
    };
    const area = document.querySelector('.stage .map-area')!;
    rect(area, 0, 768);
    rect(document.getElementById('panel-settings')!, 368, 400);
    const [, mars, neptune] = [name('Earth', 300), name('Mars', 420), name('Neptune', 700)];
    // Words wholly in the map's box are in sight, to its very edge; words cut by its edge or outside it are not.
    name('Halley', 728);
    name('Ceres', 760);
    name('Eris', 300, 961);
    name('Sedna', -20);
    expect(mapNames(root)).toEqual(['Earth', 'Mars', 'Neptune', 'Halley']);
    const before = ['Earth', 'Mars', 'Neptune'];
    // No sheet open: nothing is judged, whatever is named.
    neptune.remove();
    expect(lostBesideSheet(root, before)).toBeNull();
    captions.append(neptune);
    document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
    // The map under the sheet is another rule's fault; this one judges a map that stands beside its sheet.
    expect(lostBesideSheet(root, before)).toBeNull();
    // Beside the sheet with its zoom kept: Mars and Neptune stand where the map's box no longer reaches.
    rect(area, 0, 368);
    expect(lostBesideSheet(root, before)).toBe('beside the open sheet the map has lost Mars, Neptune: in sight before the sheet opened, out of sight in the 368 px that are left');
    expect(chromeArrangement(root, 'medium', before)).toEqual([['map', 'beside the open sheet the map has lost Mars, Neptune: in sight before the sheet opened, out of sight in the 368 px that are left']]);
    // A name the map no longer draws is lost as well.
    rect(mars, 200, 40, 400, 12);
    neptune.remove();
    expect(lostBesideSheet(root, before)).toBe('beside the open sheet the map has lost Neptune: in sight before the sheet opened, out of sight in the 368 px that are left');
    // Fitted to the room: all three are named in it.
    rect(neptune, 320, 40, 400, 12);
    captions.append(neptune);
    expect([lostBesideSheet(root, before), chromeArrangement(root, 'medium', before)]).toEqual([null, []]);
    panels.dispose();
  });

  it('the dock shows exactly the registered screens that ask for a dock entry', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const registry = createScreenRegistry();
    const [map, settings, guide] = [screen('map'), screen('settings', { icon: 'settings', label: 'Settings' }), screen('guide', { icon: 'missing', label: 'Guide' })];
    for (const def of [map, settings, guide]) registry.registerScreen(def);
    expect(() => registry.registerScreen(screen('guide'))).toThrow('already registered');
    const panels = createPanelManager(document);
    const widths: HTMLElement[] = [];
    const told: Array<(width: number) => void> = [];
    const chrome = mountChrome(document.getElementById('app')!, {
      screens: registry.screens(), ctx, panels,
      panelObserver: (onWidth) => ({ observe: (el) => { widths.push(el as HTMLElement); told.push(onWidth); }, disconnect() {} }),
    });

    const buttons = [...document.querySelectorAll<HTMLElement>('.dock button')];
    expect(buttons.map((b) => [b.dataset.screen, b.textContent])).toEqual([['settings', 'Settings'], ['guide', 'Guide']]);
    // The bar behind the title and the search field is the first thing drawn: everything else stands on it or under it.
    const bar = document.querySelector('#app > .top-bar')!;
    expect([document.getElementById('app')!.firstElementChild, bar.getAttribute('aria-hidden'), bar.textContent]).toEqual([bar, 'true', '']);
    // A screen with no dock entry is drawn on the stage at once; a docked one only while its panel is open.
    expect(chrome.stage.textContent).toBe('map is shown');
    expect(document.getElementById('panel-settings')!.textContent).toBe('');
    buttons[0]!.click();
    expect([panels.openId(), document.querySelector('#panel-settings .panel-body')!.textContent]).toEqual(['settings', 'settings is shown']);
    buttons[1]!.click();
    expect([panels.openId(), document.querySelector('#panel-settings .panel-body')!.textContent, settings.unmount.mock.calls.length]).toEqual(['guide', '', 1]);
    // The dock is measured: along the foot it gives the page its height, however many rows its buttons take; down the side, none.
    expect(widths[0]!.className).toBe('dock');
    const dock = document.querySelector<HTMLElement>('.dock')!;
    Object.defineProperty(dock, 'offsetHeight', { configurable: true, value: 112 });
    told[0]!(300);
    expect(document.getElementById('app')!.style.getPropertyValue('--dock-size')).toBe('112px');
    dock.style.flexDirection = 'column';
    told[0]!(96);
    expect(document.getElementById('app')!.style.getPropertyValue('--dock-size')).toBe('');
    // Each panel is laid out by its own width.
    expect(widths.slice(1).map((el) => [el.id, el.dataset.panelW])).toEqual([['panel-settings', 'narrow'], ['panel-guide', 'narrow']]);
    panels.dispose();
  });

  it('a panel has a header that holds its close control and its title, apart from the rows that scroll', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const panels = createPanelManager(document);
    const titled: ScreenDef = { ...screen('settings', { icon: 'settings', label: 'Settings' }), title: () => Object.assign(document.createElement('h2'), { textContent: 'Settings' }) };
    mountChrome(document.getElementById('app')!, {
      screens: [titled, screen('guide', { icon: 'missing', label: 'Guide' })], ctx, panels,
      panelObserver: () => ({ observe() {}, disconnect() {} }),
    });
    const panel = document.getElementById('panel-settings')!;
    const [head, body] = [...panel.children] as [HTMLElement, HTMLElement];
    expect([panel.children.length, head.className, body.className]).toEqual([2, 'sheet-head', 'panel-body']);
    // Shut, the header holds only the close control; open, the screen's title too, and the rows are in the body alone.
    expect([head.children.length, head.firstElementChild!.getAttribute('aria-label'), head.textContent]).toEqual([2, 'Close Settings', '']);
    document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
    expect([head.querySelector('h2')!.textContent, body.textContent, body.querySelector('h2, [data-pnx]')]).toEqual(['Settings', 'settings is shown', null]);
    expect(document.activeElement).toBe(head.firstElementChild);
    // A screen that names no title has a header with its close control alone.
    document.querySelector<HTMLElement>('.dock [data-screen="guide"]')!.click();
    expect([head.textContent, document.querySelector('#panel-guide .sheet-head')!.textContent]).toEqual(['', '']);
    panels.dispose();
  });

  it('a panel whose content runs below its foot shows that it scrolls, until its foot is reached', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const panels = createPanelManager(document);
    mountChrome(document.getElementById('app')!, {
      screens: [screen('settings', { icon: 'settings', label: 'Settings' })], ctx, panels,
      panelObserver: () => ({ observe() {}, disconnect() {} }),
    });
    const panel = document.getElementById('panel-settings')!;
    // jsdom lays nothing out: the panel's window is 300 pixels over 900 of content once it is drawn.
    Object.defineProperty(panel, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(panel, 'scrollHeight', { configurable: true, get: () => (panel.textContent === '' ? 300 : 900) });
    expect(panel.hasAttribute('data-more-below')).toBe(false);
    document.querySelector<HTMLElement>('.dock button')!.click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(panel.hasAttribute('data-more-below')).toBe(true);
    panel.scrollTop = 600;
    panel.dispatchEvent(new Event('scroll'));
    expect(panel.hasAttribute('data-more-below')).toBe(false);
    panels.dispose();
  });
});
