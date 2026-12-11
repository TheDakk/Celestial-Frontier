/* The Compendium's gallery, the view it opens in: the kinds and the rarity floor as two rows of tabs, the counts, the
   list key, and every species shown as a tile of one size in a windowed grid, the chosen one pressed. All of it is
   built from the kit's parts and measured in the kit's art pixels. The gallery holds no state of the game: it draws
   the model it is given and says what was pressed. Above the grid is a place for the chosen specimen's window, filled
   by whoever is given it.

   The sifting is the list's (LEGACY celestial-frontier.html, v1.8.9, `_codexTabs` 15436-15449), the order the list's
   (15232), the counts its heading (15242-15244), the empty words its own (15223-15226, 15245-15248). A tile carries
   what a row's name line carries (`spCard` 15250-15282): the name, the dot of a page not yet opened, the scout's mark
   and the wound's. The gallery itself is new: the legacy game has the list alone. */
import { drawText, fontDraws } from '@cf/art-interface';
import { creatureCondition } from '../care';
import {
  CODEX_KINGDOM_CHIPS_V1, CODEX_RARITY_CHIPS_V1, COMPENDIUM_WORDS, CompendiumTileGrid, codexChipsShownV1, codexEmptyNoteV1, codexEntryMatchesV1, codexHeadingV1,
  columnsFor, compareCodexEntriesV1, rarestPage, rowOrigin, shelveCodexRowsV1, specimenArt, woundOf, type CodexListViewV1, type CompendiumPage,
} from '../compendium';
import {
  LABEL_TRACKING, button, capturePanelRefillFocus, currentSheet, hideVisually, icon, kitScale, label, localizeElement, mountScrollCue, onSheetChange, scrollArea, skin, tab, tabs, tile, translate, wornPiece,
  type LocaleId,
} from '../ui';
import { el } from './dom';
import { COMPENDIUM_CATALOG } from './strings';

/** The room a tile gives its specimen, in the kit's art pixels: its height always, and its width in the narrowest
 *  tile there is (the columns are counted by it). A wider tile gives its specimen all the width it has. */
export const TILE_ART = Object.freeze({ w: 128, h: 108 });
/** The least width of a whole tile, in art pixels, on a sheet that is not narrow: there the tiles are large, three
 *  across the broad sheet of a wide view. */
export const TILE_WIDE = 240;
/** The art pixels between two tiles. */
export const TILE_GAP = 6;
/** The words of the gallery that the list does not have. */
export const GALLERY_WORDS = Object.freeze({ kinds: 'Filter by kind', rarities: 'Filter by rarity', list: 'Compendium list', back: 'Back to the gallery', again: 'Press again to open its field notes' });
/** The art pixels above and below a tile's name, and at its sides (kit.css, `.kit-tile-name`). */
const NAME_PAD = Object.freeze({ block: 15, inline: 12 });

export interface GalleryModel {
  /** Every page held. */
  readonly pages: readonly CompendiumPage[];
  /** The sifting: the list's own. */
  readonly view: CodexListViewV1;
  /** The pages whose card has been opened. */
  readonly seen: readonly string[];
  readonly scoutId: string | null;
  readonly tutDone: boolean;
  /** The chosen specimen: one of those shown, or null when none is. */
  readonly chosenId: string | null;
}
export interface GalleryPorts {
  /** A canvas with the species painted on it at rest. Asked only for a tile that is drawn. */
  picture(genome: Readonly<Record<string, unknown>>): HTMLCanvasElement;
  locale: LocaleId;
}
export interface GalleryOn {
  choose(id: string): void;
  openList(): void;
  openCard(id: string): void;
  travel(id: string): void;
}
/** Who fills the window's place: the chosen specimen's window, for a model with a specimen chosen, in a room of at
 *  most `room` art pixels. Its buttons are the gallery's to hear: `data-gallery="card"` and `data-gallery="travel"`.
 *  Its stage (`.codex-window-stage`) gives up rows of its head where the gallery asks (`--codex-window-give`). */
export type GalleryWindow = (model: GalleryModel, on: GalleryOn, room: { readonly w: number; readonly h: number }) => HTMLElement | null;
export interface GalleryView {
  readonly el: HTMLElement;
  /** Draws the gallery for a model (the one it was made with, when none is given), keeping the focus and the scroll. */
  refresh(model?: GalleryModel): void;
  /** Another specimen is chosen: the two tiles' state and the window change, and nothing else is made again. The
   *  tiles stay where they are in the view, whatever the window's new height. */
  choose(id: string): void;
  /** Gives the focus to a species' tile without scrolling; false when it is not among those shown. */
  focusTile(id: string): boolean;
  /** Where the grid stands and which tile has the focus; and back to it. */
  capture(): unknown;
  restore(state: unknown): void;
  dispose(): void;
}

/** The pages a sifting shows, in the order the list has them with every shelf open: shelf by shelf, and on a shelf
 *  rarest first, then hybrids, then kind, then name. */
export function galleryShown(pages: readonly CompendiumPage[], view: CodexListViewV1): CompendiumPage[] {
  const rows = pages.filter((page) => codexEntryMatchesV1(page, view)).sort(compareCodexEntriesV1).map((value) => ({ value }));
  return shelveCodexRowsV1(rows, new Set(), true).flatMap((item) => (item.type === 'entry' ? [item.row.value] : []));
}

/** The chosen specimen among those shown: the one last chosen while it is shown, else the first, else none. */
export const chosenIn = (shown: readonly CompendiumPage[], chosen: string | null): string | null =>
  (shown.some((page) => page.id === chosen) ? chosen : shown[0]?.id ?? null);

const keyed = <E extends HTMLElement>(made: E, name: string, value: string): E => { made.setAttribute(name, value); return made; };
/** The sifting as two rows of tabs, the kinds and the rarity floor: the gallery's and the list's one filter control.
 *  A tab carries `data-ck` or `data-cr` (`codexChipPressV1` reads a press of it); the screen hears the press. */
export function filterTabs(view: CodexListViewV1, words: (source: string) => string): HTMLElement[] {
  return [
    tabs(words(GALLERY_WORDS.kinds), ...CODEX_KINGDOM_CHIPS_V1.map(([kind, text, mark]) => keyed(tab(words(text), { chosen: view.kingdom === kind, ...(mark === null ? {} : { icon: mark }) }), 'data-ck', kind))),
    tabs(words(GALLERY_WORDS.rarities), ...CODEX_RARITY_CHIPS_V1.map(([floor, text]) => keyed(tab(words(text), { chosen: view.rarityFloor === floor, ...(floor > 0 ? { rarity: floor } : {}) }), 'data-cr', String(floor)))),
  ];
}
/** The sifting's two rows of tabs, kept: shown for another sifting, a row stays the element it was (and scrolled
 *  sideways as it was), only a tab whose state changed is made again, and the chosen one is brought into view. */
export function filterTabsView(words: (source: string) => string): { readonly el: HTMLElement; show(view: CodexListViewV1 | null): void } {
  const host = el('div', { class: 'codex-tabs' });
  let drawn: CodexListViewV1 | null = null;
  return {
    el: host,
    show(view) {
      if (view === null) { host.replaceChildren(); drawn = null; return; }
      const fresh = filterTabs(view, words);
      if (drawn === null || host.childElementCount !== fresh.length) host.replaceChildren(...fresh);
      else if (drawn.kingdom !== view.kingdom || drawn.rarityFloor !== view.rarityFloor) {
        [...host.children].forEach((row, r) => [...row.children].forEach((old) => {
          const made = fresh[r]!.children[0]!;
          // Each fresh tab is taken in turn; one whose state is the old one's is let go.
          if (made.getAttribute('aria-pressed') === old.getAttribute('aria-pressed')) { made.remove(); return; }
          const held = old.ownerDocument.activeElement === old;
          old.replaceWith(made);
          if (held) (made as HTMLElement).focus({ preventScroll: true });
          if (made.getAttribute('aria-pressed') === 'true') (made as HTMLElement).scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }));
      }
      drawn = view;
    },
  };
}
/** The list's heading, its two counts at the two ends of a line; a reader meets it whole, the dot between them. */
export function countsLine(view: CodexListViewV1, pages: readonly CompendiumPage[], shown: number): HTMLElement {
  const counts = codexHeadingV1(view, { shown, total: pages.length, hybrids: pages.filter((page) => page.hybrid).length }).split(' · ');
  const dot = el('span', {}, ' · ');
  hideVisually(dot);
  return el('p', { class: 'codex-gallery-count', 'data-sel': 'codex-heading', 'data-l10n-skip': true },
    ...counts.flatMap((count, i) => [...(i === 0 ? [] : [dot.cloneNode(true)]), label(count, { tone: i === 0 ? 'cyan' : 'dim' })]));
}

/** What an empty Compendium says (LEGACY 15223-15226): the list's words and the gallery's. */
export function emptyWords(locale: LocaleId): HTMLElement {
  const { head, how, after } = COMPENDIUM_WORDS.empty;
  const words = el('div', { class: 'codex-empty', 'data-sel': 'codex-empty' },
    el('p', {}, head),
    el('p', {}, `${how[0]} `, icon('paw', { decorative: true }), el('b', {}, how[1]), ` ${how[2]} `, icon('flora', { decorative: true }), el('b', {}, how[3]), ` ${how[4]}`),
    el('p', {}, after));
  localizeElement(words, COMPENDIUM_CATALOG, locale);
  return words;
}

/** A name as one line of at most `room` art pixels at a label's scale: cut, with an ellipsis, where it is longer.
 *  A name the display face cannot letter is left whole: it is set in the device face, which the stylesheet cuts. */
export function oneLine(name: string, room: number, scale: number): string {
  const { font } = currentSheet();
  const tracking = LABEL_TRACKING.tight;
  const lettered = (text: string): string | null => (fontDraws(font, text.toUpperCase()) ? text.toUpperCase() : fontDraws(font, text) ? text : null);
  const wide = (text: string): number => {
    const parts = (lettered(text) ?? '').split(/\s+/).filter((part) => part !== '');
    return scale * parts.reduce((sum, part, i) => sum + drawText(font, part, { glyphs: [], icons: [], elements: [] }, tracking).w + (i === 0 ? 0 : font.space + 2 * tracking), 0);
  };
  if (lettered(name) === null || wide(name) <= room) return name;
  const end = fontDraws(font, '…') ? '…' : '...';
  for (let kept = name.length - 1; kept > 0; kept--) {
    const cut = `${name.slice(0, kept).trimEnd()}${end}`;
    if (wide(cut) <= room) return cut;
  }
  return end;
}

let hints = 0;

export function galleryView(first: GalleryModel, ports: GalleryPorts, on: GalleryOn, windowOf?: GalleryWindow): GalleryView {
  let model = first;
  let shown: CompendiumPage[] = [];
  const words = (source: string): string => translate(COMPENDIUM_CATALOG, ports.locale, source);
  const tabRows = filterTabsView(words);
  const counts = el('div', { class: 'codex-gallery-counts' });
  const head = el('div', { class: 'codex-gallery-head' }, tabRows.el, counts);
  /** What a reader is told of the chosen tile, beside its name and its place. */
  const hint = el('span', { id: `codex-tile-hint-${++hints}`, 'data-l10n-skip': true }, words(GALLERY_WORDS.again));
  hideVisually(hint);
  const windowPlace = el('div', { class: 'codex-gallery-window' });
  const keys = el('div', { class: 'codex-gallery-keys' });
  const none = el('div', { class: 'codex-gallery-none' });
  const gridBody = el('div', { class: 'codex-grid' });
  const area = scrollArea();
  area.body.append(keys, none, gridBody);
  // The window's place: above the keys in the one scrolling area of a narrow sheet (it scrolls away with the grid);
  // beside the grid, in a column of its own, on any other.
  const side = el('div', { class: 'codex-gallery-side' });
  const empty = el('div', { class: 'codex-gallery-empty' });
  const root = el('div', { class: 'codex-gallery' }, head, el('div', { class: 'codex-gallery-main' }, area.el, side), empty, hint);
  const narrowSheet = (): boolean => root.closest('[data-panel-w="narrow"]') !== null;
  const pixel = (): number => { const ratio = root.ownerDocument.defaultView?.devicePixelRatio || 1; return kitScale(ratio) / ratio; };
  /** On a narrow sheet the window's stage gives up rows of its head, down to its least, until a whole row of tiles
   *  is in view under it as the gallery opens. */
  let rowHigh = 0;
  const fitWindow = (rowHeight: number): void => {
    rowHigh = rowHeight;
    windowPlace.style.setProperty('--codex-window-give', '0');
    if (windowPlace.parentElement !== area.body || windowPlace.childElementCount === 0) return;
    const over = gridBody.offsetTop + rowHeight - area.body.clientHeight;
    if (over > 0) windowPlace.style.setProperty('--codex-window-give', String(Math.ceil(over / pixel())));
  };
  const stopCue = mountScrollCue(empty);
  /** The rarest find stands beside the list key while it is whole there on one line or two; where it would be cut,
   *  squeezed or longer, it goes under the key, on a row of its own. */
  const seatRarest = (): void => {
    const line = keys.querySelector<HTMLElement>('.codex-gallery-rarest');
    if (line === null) return;
    keys.removeAttribute('data-rarest');
    const words = [...line.querySelectorAll('canvas')].map((word) => word.getBoundingClientRect());
    const [box, style] = [line.getBoundingClientRect(), root.ownerDocument.defaultView!.getComputedStyle(line)];
    // A line of words: each a picture. In the device face (a script the pixel face lacks): the line's own height.
    const lines = words.length > 0 ? new Set(words.map((word) => Math.round(word.top))).size : Math.round(box.height / (parseFloat(style.lineHeight) || box.height || 1));
    if (lines > 2 || words.some((word) => word.width > box.width + 0.5) || line.scrollWidth > line.clientWidth + 1 || (box.width < 1 && keys.clientWidth > 0)) keys.setAttribute('data-rarest', 'under');
  };
  const view = root.ownerDocument.defaultView;
  const keysSized = view === null || view.ResizeObserver === undefined ? null : new view.ResizeObserver(seatRarest);
  keysSized?.observe(keys);

  /** The art pixels a tile's name has and the scale its letters are shown at, as last measured; and the width, in
   *  art pixels, the tiles in the document were made for. */
  let nameRoom = 0;
  let nameScale = 1;
  let artRoom: number = TILE_ART.w;
  let wideNow = 0;
  let madeWide: number | null = null;
  let again = false;
  /** The width of the window's place, in art pixels, the window in the document was made for; null with no window. */
  let roomMade: number | null = null;
  const roomNow = (narrow: boolean): number => Math.floor((narrow ? gridBody : side).clientWidth / pixel());
  const measure = (): { columns: number; rowHeight: number; gap: number; top: number; tileWidth?: number } => {
    const px = pixel();
    const pad = wornPiece('tile-rest').piece.inset;
    nameScale = Number(root.ownerDocument.documentElement.style.getPropertyValue('--label-scale')) || 1;
    const high = pad.top + TILE_ART.h + wornPiece('row-rule').piece.h + NAME_PAD.block + currentSheet().font.line * nameScale + pad.bottom;
    const room = Math.floor(gridBody.clientWidth / px);
    const narrow = narrowSheet();
    fitWindow(high * px);
    // A window made for another width (the sheet was not yet shown, or has changed): the gallery is drawn again, once.
    if (roomMade !== null && roomMade !== roomNow(narrow) && !again) {
      again = true;
      queueMicrotask(() => { again = false; if (!disposed) refresh(); });
    }
    const columns = columnsFor(room, narrow ? pad.left + TILE_ART.w + pad.right : TILE_WIDE, TILE_GAP, 2);
    wideNow = Math.floor((room - (columns - 1) * TILE_GAP) / columns);
    artRoom = Math.max(1, wideNow - pad.left - pad.right);
    nameRoom = artRoom - NAME_PAD.inline;
    // Tiles of another width were made with names cut for it: they are made again, once.
    if (madeWide !== null && madeWide !== wideNow && !again) {
      again = true;
      queueMicrotask(() => { again = false; if (!disposed) drawTiles(); });
    }
    return { columns, rowHeight: high * px, gap: TILE_GAP * px, top: gridBody.offsetTop, ...(wideNow > 0 ? { tileWidth: wideNow * px } : {}) };
  };
  /** Makes the tiles in view anew; with a count, for that many species. */
  const drawTiles = (count?: number): void => {
    madeWide = null;
    grid.refresh(count);
    madeWide = wideNow;
  };

  /** What a reader is told of a tile: what its row's name line and origin say, in words. */
  const said = (page: CompendiumPage, marks: { unseen: boolean; scout: boolean; wound: string | null }): string => [
    page.name, ...(page.rarity === null ? [] : [words(page.rarity.name)]), ...(page.hybrid ? [rowOrigin(page)] : [words(rowOrigin(page)), page.from]),
    ...(marks.unseen ? [words(COMPENDIUM_WORDS.unseen)] : []), ...(marks.scout ? [words(COMPENDIUM_WORDS.scout)] : []), ...(marks.wound === null ? [] : [words(marks.wound)]),
  ].filter((part) => part !== '').join(' · ');

  const tileOf = (index: number): HTMLButtonElement => {
    const page = shown[index]!;
    const wound = creatureCondition(woundOf(page.genome));
    const marks = { unseen: !model.seen.includes(page.id), scout: model.scoutId === page.id, wound: wound.h > 0 ? wound.label : null };
    const made = tile(oneLine(page.name, nameRoom, nameScale), specimenArt(ports.picture(page.genome), { w: artRoom, h: TILE_ART.h }), { chosen: page.id === model.chosenId });
    made.classList.add('codex-tile');
    if (page.id === model.chosenId) made.setAttribute('aria-describedby', hint.id);
    made.dataset['gt'] = page.id;
    // Its words are composed here, in the player's language.
    made.setAttribute('data-l10n-skip', '');
    made.setAttribute('aria-label', said(page, marks));
    if (page.rarity !== null) made.dataset['rarity'] = String(page.rarity.tier);
    if (marks.unseen) { made.setAttribute('data-unseen', ''); made.append(el('span', { class: 'codex-tile-unseen', 'aria-hidden': 'true' })); }
    if (marks.scout) made.setAttribute('data-scout', '');
    if (marks.wound !== null) made.setAttribute('data-wound', marks.wound);
    if (marks.scout || marks.wound !== null) {
      made.append(el('span', { class: 'codex-tile-marks', 'aria-hidden': 'true' },
        marks.scout ? icon('scout', { decorative: true }) : null, marks.wound === null ? null : icon('wound', { decorative: true })));
    }
    return made;
  };
  let disposed = false;
  const grid = new CompendiumTileGrid(area.body, gridBody, {
    measure, tileOf,
    // A tile that left holds no picture: its specimen and its skins give their pixels up.
    release(_, gone) { for (const canvas of gone.querySelectorAll('canvas')) [canvas.width, canvas.height] = [0, 0]; },
  });
  const stopSheet = onSheetChange(() => { if (!disposed) drawTiles(); });

  const onClick = (event: Event): void => {
    const pressed = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-gt], [data-gallery]') : null;
    if (pressed === null || !root.contains(pressed)) return;
    const { gt } = pressed.dataset;
    // The chosen tile pressed again opens its card: the window may be far out of sight above a long grid.
    if (gt !== undefined) { if (gt === model.chosenId) on.openCard(gt); else on.choose(gt); }
    else if (pressed.dataset['gallery'] === 'list') on.openList();
    else if (pressed.dataset['gallery'] === 'card' && model.chosenId !== null) on.openCard(model.chosenId);
    else if (pressed.dataset['gallery'] === 'travel' && model.chosenId !== null) on.travel(model.chosenId);
  };
  root.addEventListener('click', onClick);

  /** The window of the chosen specimen, in its place. With `keep`, on a narrow sheet, the view moves by as much as
   *  the grid did under the window's new height: what was pressed stays under the finger. */
  function drawWindow(keep: boolean): void {
    const chosen = model.chosenId !== null && shown.some((page) => page.id === model.chosenId);
    const narrow = narrowSheet();
    if (narrow && windowPlace.parentElement !== area.body) area.body.prepend(windowPlace);
    else if (!narrow && windowPlace.parentElement !== side) side.replaceChildren(windowPlace);
    root.dataset['window'] = chosen && windowOf !== undefined ? (narrow ? 'above' : 'beside') : 'none';
    // The window's room: as wide as its place; its height the scene's own shape beside the grid, lower above it.
    const wide = roomNow(narrow);
    const shownWindow = chosen ? windowOf?.(model, on, { w: wide, h: narrow ? Math.round(wide * 0.44) : Math.round(wide * 9 / 16) }) ?? null : null;
    // Measured where the grid is drawn, to the part of a pixel: at a pixel ratio that is not whole a kit pixel is not a whole CSS pixel.
    const before = gridBody.getBoundingClientRect().top;
    windowPlace.replaceChildren(...(shownWindow === null ? [] : [shownWindow]));
    roomMade = shownWindow === null ? null : wide;
    if (!keep || !narrow) return;
    fitWindow(rowHigh);
    const moved = gridBody.getBoundingClientRect().top - before;
    if (moved !== 0) area.body.scrollTop += moved;
  }
  /** A tile's state as chosen or not: what it says, the piece it wears, and what a reader is told a press does. */
  const mark = (made: HTMLElement, chosen: boolean): void => {
    made.setAttribute('aria-pressed', String(chosen));
    made.querySelector(':scope > canvas.kit-skin')?.replaceWith(skin(chosen ? 'tile-chosen' : 'tile-rest'));
    const told = (made.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '' && id !== hint.id);
    made.setAttribute('aria-describedby', [...(chosen ? [hint.id] : []), ...told].join(' '));
  };
  function choose(id: string): void {
    if (disposed || id === model.chosenId) return;
    const was = model.chosenId;
    model = { ...model, chosenId: id };
    for (const made of gridBody.querySelectorAll<HTMLElement>('[data-gt]')) if (made.dataset['gt'] === was || made.dataset['gt'] === id) mark(made, made.dataset['gt'] === id);
    drawWindow(true);
  }

  function refresh(next: GalleryModel = model): void {
    if (disposed) return;
    model = next;
    const restoreFocus = capturePanelRefillFocus(root, ['data-ck', 'data-cr', 'data-gallery']);
    const filled = model.pages.length > 0;
    area.el.style.display = filled ? '' : 'none';
    empty.replaceChildren(...(filled ? [] : [emptyWords(ports.locale)]));
    shown = filled ? galleryShown(model.pages, model.view) : [];
    tabRows.show(filled && codexChipsShownV1({ tutDone: model.tutDone, species: model.pages.length }) ? model.view : null);
    counts.replaceChildren(...(filled ? [countsLine(model.view, model.pages, shown.length)] : []));
    drawWindow(false);
    const listKey = keyed(keyed(button(words(COMPENDIUM_WORDS.title), { icon: 'list' }), 'data-gallery', 'list'), 'aria-label', words(GALLERY_WORDS.list));
    // Beside the list key, the rarest find, as the list's note names it (LEGACY 15234-15236).
    const rarest = rarestPage(model.pages);
    const rarestLine = rarest === null || rarest.rarity === null ? null : label(`${words(COMPENDIUM_WORDS.rarest)} ${words(rarest.rarity.name)} ${rarest.name}`, { tone: 'gold' });
    rarestLine?.classList.add('codex-gallery-rarest');
    rarestLine?.setAttribute('data-sel', 'codex-gallery-rarest');
    keys.replaceChildren(...(filled ? [listKey, ...(rarestLine === null ? [] : [rarestLine])] : []));
    seatRarest();
    const note = filled ? codexEmptyNoteV1(model.view, shown.length) : null;
    none.replaceChildren(...(note === null ? [] : [el('p', { class: 'codex-empty kit-words', 'data-sel': 'codex-none', 'data-l10n-skip': true }, note)]));
    // The focus is a species', not a place's: where the order moved under it, it goes with its species.
    const focused = root.ownerDocument.activeElement instanceof HTMLElement && gridBody.contains(root.ownerDocument.activeElement)
      ? root.ownerDocument.activeElement.closest<HTMLElement>('[data-gt]')?.dataset['gt'] ?? null : null;
    drawTiles(shown.length);
    if (focused !== null && root.ownerDocument.activeElement?.closest<HTMLElement>('[data-gt]')?.dataset['gt'] !== focused) {
      grid.focusIndex(shown.findIndex((page) => page.id === focused));
    }
    restoreFocus();
  }

  return {
    el: root,
    refresh,
    choose,
    focusTile: (id) => grid.focusIndex(shown.findIndex((page) => page.id === id)),
    capture: () => grid.capture(),
    restore: (state) => grid.restore(state),
    dispose() {
      if (disposed) return;
      disposed = true;
      stopSheet();
      stopCue();
      keysSized?.disconnect();
      root.removeEventListener('click', onClick);
      grid.dispose();
      area.dispose();
      root.remove();
    },
  };
}
