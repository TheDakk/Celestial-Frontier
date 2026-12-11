/* The shell around every screen: the stage the map is drawn on, the solid bar behind the nameplate and the search
   field, the dock that lists the screens that ask for
   an entry, one panel per docked screen, the standing notices and the toast. Its arrangement for each size
   class is in the stylesheet, keyed on the root's data-size-class. */
import { mountPanelContainer, type ResizeObserverLike } from '../layout';
import { icon, mountScrollCue, onSheetChange, type PanelManager } from '../ui';
import { el } from './dom';
import type { ScreenContext, ScreenDef } from './registry';

export interface Chrome {
  readonly stage: HTMLElement;
  readonly notices: HTMLElement;
  readonly toast: HTMLElement;
  dispose(): void;
}

/** For the layout check: what is wrong with the dock's arrangement on this view, in words, or null. On a compact
 *  view the dock is one row of tiles, in the order registered, each its icon above its name (Dakk's decision of
 *  2026-12-05). The other views' docks are held by the rest of the check. */
export function dockArrangement(root: ParentNode, sizeClass: string): string | null {
  if (sizeClass !== 'compact') return null;
  const tiles = [...root.querySelectorAll<HTMLElement>('.dock .dock-button')];
  const boxes = tiles.map((tile) => tile.getBoundingClientRect());
  for (let i = 1; i < tiles.length; i++) {
    const [before, here] = [boxes[i - 1]!, boxes[i]!];
    if (Math.abs(here.top - boxes[0]!.top) > 1 || here.left < before.right - 1) return `the dock is not one row: its entry ${i + 1} of ${tiles.length} stands at ${Math.round(here.left)}, ${Math.round(here.top)}, the one before it at ${Math.round(before.left)}, ${Math.round(before.top)}`;
  }
  for (const [i, tile] of tiles.entries()) {
    const mark = tile.querySelector('.icon')?.getBoundingClientRect();
    const name = tile.querySelector('.dock-label')?.getBoundingClientRect();
    if (mark === undefined || name === undefined || mark.bottom > name.top + 1) return `the dock's entry ${i + 1} does not stand its icon above its name`;
    // A count stands beside the icon, on the icon's line: never under the name or on a line of its own.
    const count = tile.querySelector('.dock-count')?.getBoundingClientRect();
    if (count !== undefined && (count.left < mark.right - 1 || count.top + count.height / 2 < mark.top || count.top + count.height / 2 > mark.bottom || count.bottom > name.top + 1)) {
      return `the dock's entry ${i + 1} does not stand its count beside its icon`;
    }
  }
  return null;
}

/** For the layout check: what is wrong when the page draws the game's title, in words, or null. The legacy bar draws
 *  none at any size (LEGACY 79), whatever is open; the heading is kept for a reader, cut to a point. */
export function titleDrawn(root: ParentNode): string | null {
  const title = root.querySelector(':scope > h1')?.getBoundingClientRect();
  return title !== undefined && (title.width > 1 || title.height > 1) ? `the top bar draws the title, ${Math.round(title.width)} by ${Math.round(title.height)} px` : null;
}

/** The open sheet's box and the map's, where both are laid out. */
function sheetAndMap(root: ParentNode): { sheet: DOMRect; map: DOMRect } | null {
  const sheet = root.querySelector('.panel[aria-hidden="false"]')?.getBoundingClientRect();
  const map = root.querySelector('.stage .map-area')?.getBoundingClientRect();
  return sheet === undefined || map === undefined || sheet.width === 0 ? null : { sheet, map };
}

/** For the layout check: what is wrong with the map beside an open sheet on this view, in words, or null. On a medium
 *  view a sheet stands down the right side, and the map keeps to the room it leaves. On a wide view a sheet may lie
 *  over the map's edge, never over its middle, where the system's star or the place travelled to is drawn: beside a
 *  broad sheet the map keeps to the room that is left. A compact sheet lies across the foot of the whole map. */
export function mapBesideSheet(root: ParentNode, sizeClass: string): string | null {
  const boxes = sizeClass === 'medium' || sizeClass === 'wide' ? sheetAndMap(root) : null;
  if (boxes === null) return null;
  const { sheet, map } = boxes;
  const middle = map.left + map.width / 2;
  if (sizeClass === 'wide') return middle > sheet.left - 1 ? `the open sheet lies over the middle of the map: its middle is at ${Math.round(middle)}, the sheet begins at ${Math.round(sheet.left)}` : null;
  return map.right > sheet.left + 1 ? `the map runs ${Math.round(map.right - sheet.left)} px under the open sheet: its middle is at ${Math.round(middle)}, the sheet begins at ${Math.round(sheet.left)}` : null;
}

/** For the layout check: the names the map shows in sight, each once: those of its words that lie wholly inside the
 *  map's own box. Words cut by its edge are those of a world at the edge or past it: not counted. */
export function mapNames(root: ParentNode): string[] {
  const map = root.querySelector('.stage .map-area')?.getBoundingClientRect();
  if (map === undefined) return [];
  const names = [...root.querySelectorAll<HTMLElement>('.stage .map-captions canvas[data-caption]')].filter((words) => {
    const box = words.getBoundingClientRect();
    return box.left >= map.left - 1 && box.right <= map.right + 1 && box.top >= map.top - 1 && box.bottom <= map.bottom + 1;
  }).map((words) => words.dataset.caption!);
  return [...new Set(names)];
}

/** For the layout check: what the map has lost from sight beside an open sheet, in words, or null. Where the map
 *  keeps to the room a sheet leaves, everything it named before the sheet opened (`namedBefore`) is still named in
 *  sight: its zoom is fitted to the narrower room. A map that does not stand beside the sheet is not judged here. */
export function lostBesideSheet(root: ParentNode, namedBefore: readonly string[]): string | null {
  const boxes = sheetAndMap(root);
  if (boxes === null || boxes.map.right > boxes.sheet.left + 1) return null;
  const now = new Set(mapNames(root));
  const lost = namedBefore.filter((name) => !now.has(name));
  return lost.length > 0 ? `beside the open sheet the map has lost ${lost.join(', ')}: in sight before the sheet opened, out of sight in the ${Math.round(boxes.map.width)} px that are left` : null;
}

/** For the layout check: everything wrong with the chrome about a state, whatever the state: each with the part it
 *  is about. The page of the layout check asks this in every case; `namedBefore` is what the map named in sight
 *  before the state's sheet opened. */
export function chromeArrangement(root: ParentNode, sizeClass: string, namedBefore: readonly string[] = []): Array<readonly [part: string, wrong: string]> {
  return ([['bar', titleDrawn(root)], ['dock', dockArrangement(root, sizeClass)], ['map', mapBesideSheet(root, sizeClass)], ['map', lostBesideSheet(root, namedBefore)]] as const)
    .flatMap(([part, wrong]) => (wrong === null ? [] : [[part, wrong] as const]));
}

export function mountChrome(root: HTMLElement, deps: {
  screens: readonly ScreenDef[];
  ctx: ScreenContext;
  panels: PanelManager;
  /** Watches a panel's own width (the layout system's observer in the browser). */
  panelObserver: (onWidth: (width: number) => void) => ResizeObserverLike;
}): Chrome {
  // The nameplate and the search field stand on the bar, so both read over whatever the map shows.
  const bar = el('div', { class: 'top-bar', 'aria-hidden': 'true' });
  const stage = el('main', { class: 'stage' });
  const notices = el('div', { class: 'notices', 'data-panel-boundary': true });
  const dock = el('nav', { class: 'dock', 'aria-label': 'Panels', 'data-panel-boundary': true });
  const toast = el('div', { class: 'toast' });
  root.replaceChildren(bar, stage, notices, dock, toast);
  const disposers: Array<() => void> = [];
  /** What is drawn from the interface sheet, drawn again: asked each time another sheet comes into use (the
   *  interface pack is the last to load, after the dock is on the screen). */
  const fromSheet: Array<() => void> = [];
  disposers.push(onSheetChange(() => { for (const again of fromSheet) again(); }));
  // The dock's own height, measured where it lies along the foot: what stands over it starts where it begins,
  // however many rows its buttons take.
  const dockWidth = (): void => {
    const along = root.ownerDocument.defaultView!.getComputedStyle(dock).flexDirection !== 'column';
    if (along && dock.offsetHeight > 0) root.style.setProperty('--dock-size', `${dock.offsetHeight}px`);
    else root.style.removeProperty('--dock-size');
  };
  const dockWatch = deps.panelObserver(dockWidth);
  dockWatch.observe(dock);
  disposers.push(() => dockWatch.disconnect());

  for (const screen of deps.screens) {
    if (screen.dock === undefined) {
      disposers.push(screen.mount(stage, deps.ctx));
      continue;
    }
    const { count } = screen.dock;
    const counted = count === undefined ? null : el('span', { class: 'dock-count', 'data-l10n-skip': true });
    const showCount = (): void => { if (counted !== null) counted.textContent = String(count!()); };
    showCount();
    const button = el('button', { type: 'button', class: 'dock-button', 'data-screen': screen.id },
      icon(screen.dock.icon, { decorative: true }), el('span', { class: 'dock-label' }, screen.dock.label), counted);
    if (counted !== null) disposers.push(deps.ctx.bus.on('save:committed', showCount));
    // The button stays the one it is (the focus and its count with it): only its icon is made again.
    const mark = screen.dock.icon;
    fromSheet.push(() => { button.querySelector(':scope > .icon')?.replaceWith(icon(mark, { decorative: true })); });
    // Heard before the panel manager toggles: the press opens the screen when its panel is not the one open.
    const { pressed } = screen.dock;
    if (pressed !== undefined) button.addEventListener('click', () => { pressed(deps.panels.openId() !== screen.id, deps.ctx); });
    dock.append(button);
    // The header holds the panel's title and its close control on a solid bar: the rows scroll under it.
    const title = el('div', { class: 'sheet-title' });
    const body = el('div', { class: 'panel-body' });
    const panel = el('aside', { class: 'panel', id: `panel-${screen.id}`, 'aria-label': screen.dock.label }, el('header', { class: 'sheet-head' }, title), body);
    root.append(panel);
    let unmount: (() => void) | null = null;
    // An open panel's title is lettered from the sheet. (A title that holds a control is its screen's own to draw again.)
    fromSheet.push(() => { if (unmount !== null && screen.title !== undefined && title.querySelector('button') === null) title.replaceChildren(screen.title()); });
    deps.panels.register({
      id: screen.id, el: panel, btns: [button],
      onOpen: () => {
        showCount();
        title.replaceChildren(...(screen.title === undefined ? [] : [screen.title()]));
        unmount = screen.mount(body, deps.ctx);
      },
      onClose: () => { unmount?.(); unmount = null; body.replaceChildren(); title.replaceChildren(); },
    });
    disposers.push(mountPanelContainer(panel, deps.panelObserver), mountScrollCue(panel), () => unmount?.());
  }
  dockWidth();
  return { stage, notices, toast, dispose: () => { for (const dispose of disposers) dispose(); } };
}
