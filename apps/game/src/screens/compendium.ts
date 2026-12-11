/* The Compendium: every species the expedition has catalogued, on its shelves, sifted by kind and by rarity, and
   the specimen card of the one pressed.

   LEGACY celestial-frontier.html, v1.8.9:
   - the dock's button with its count, and `codex-open` said by each press of that button (15354-15359);
   - an empty Compendium says how it fills (15223-15226);
   - with a species held, after training: the kingdom chips and the rarity floor (`_codexTabs` 15436-15449), the note
     with the rarest find (15237-15241), the heading (15242-15244), the words of an empty sifting (15245-15248), then
     the shelves, each closed until pressed and laid open by a sifting, with its count and its hybrids
     (15288-15306); the chips, the shelves opened and the sifting are the session's, never the save's (15308, 15323);
   - a row (`spCard` 15250-15282) opens its card and says `specimen` (15349-15352, 15165); the card's page is then
     seen (15020);
   - the world a species came from is a way back to it: the Compendium closes, the ship goes, and the game says so
     (15337-15347).
   The legacy card stood over the page as a box of its own. Here it is part of the Compendium's sheet: beside the
   list where the sheet is broad (a wide view), in place of the list, with a way back, where it is not.

   The Compendium opens in its gallery (`compendium-gallery.ts`), a named improvement: the same species, sifted by
   the same choices, as tiles. The list stands behind the gallery's list key with everything it had, and a way back.

   Ported from the painted port's Compendium wiring in `main.ts` (`fillCodex`), over the list, chips and shelves of
   `compendium/`. Not carried: its text search and Shelves chip (the legacy game has neither), its fixture rows and
   its memory budgets. */
import type { CodexEntry, SaveStateV2 } from '@cf/persistence';
import { creatureCondition, type MissionPageWay } from '../care';
import {
  COMPENDIUM_WORDS, CompendiumVirtualList, DEFAULT_CODEX_LIST_VIEW_V1, codexChipPressV1, codexChipsFilteringV1, codexChipsShownV1, codexEntryMatchesV1, codexShelfOfV1, compareCodexEntriesV1, compendiumPage,
  creatureProgression, shelveCodexRowsV1, woundOf, type CodexListViewV1, type CompendiumPage, type CompendiumReturnState,
} from '../compendium';
import { button, capturePanelRefillFocus, kitScale, localizeElement, mountScrollCue, onSheetChange, translate, type LocaleId, type Toast } from '../ui';
import { FIELD_NOTES_FOLD, specimenCard } from './compendium-detail';
import { chosenIn, emptyWords, galleryShown, galleryView, type GalleryView } from './compendium-gallery';
import type { SpecimenFoot, SpecimenScene } from './compendium-scene';
import { compendiumWindow, settleWindows, specimenFrame } from './compendium-window';
import { SAMPLE_AWAY, SAMPLE_WAY, compendiumArranged, longestName, manyRows } from './compendium-fixtures';
import { compendiumHead, compendiumTitle } from './compendium-head';
import { listHead, pageRow, shelfRow } from './compendium-list';
import { filterTabsView } from './compendium-tabs';
import { el } from './dom';
import type { ScreenDef } from './registry';
import { COMPENDIUM_CATALOG } from './strings';

export { manyRows } from './compendium-fixtures';
export { SHORT_SHEET_REM, chipAlone, listArrangement } from './compendium-list';

type CompendiumState = Pick<SaveStateV2, 'codex' | 'seenSp' | 'scoutId' | 'tutDone' | 'cardExpand'>;
export interface CompendiumPorts {
  live(): CompendiumState;
  /** A canvas with the species painted on it at rest: the first frame of its resting loop. */
  picture(genome: Readonly<Record<string, unknown>>): HTMLCanvasElement;
  /** The day scene of the world a species was first catalogued on, at most `size` art pixels, with the shadow of a
   *  specimen this wide; null for a hybrid, a species with no world, a world that is not found, and with no kit loaded. */
  scene(page: CompendiumPage, size: { readonly w: number; readonly h: number }, foot?: SpecimenFoot): SpecimenScene | null;
  /** True while this page cannot store a change to the expedition. */
  readOnly(): boolean;
  refuseReadOnly(): void;
  /** A page's card was opened: it is seen from now on. */
  seen(id: string): void;
  /** The save's fold bits were changed: ask for them to be stored. */
  foldsChanged(): void;
  /** Sends the ship to a place; what refuses the journey says so itself. */
  travel(place: unknown): void;
  /** Closes the Compendium. */
  close(): void;
  /** The rows the layout check draws as a filled Compendium. */
  sample(): readonly [string, CodexEntry][];
  /** What a page shows of the missions: the creature it is and its mission; null on a page with no way to them. */
  missions(pageId: string): MissionPageWay | null;
  /** Opens the Missions screen with this creature chosen; the Compendium closes. */
  openMissions(creatureId: string): void;
  toast: Toast;
  locale: LocaleId;
}

type Row = Readonly<{ logicalId: string; sourceIndex: number; value: CompendiumPage }>;
const FOCUS_KEYS = ['data-codex', 'data-ck', 'data-cr'] as const;
/** The two views that stand where the card does not: the gallery of tiles, and the list of rows. */
type Pane = 'gallery' | 'list';
export function compendiumScreen(ports: CompendiumPorts): ScreenDef {
  const windowOf = compendiumWindow(ports);
  // The sifting, the shelves opened and the card shown are the session's (LEGACY 15308, 15323); so are the view
  // shown, gallery or list, and the specimen chosen in the gallery.
  let view: CodexListViewV1 = DEFAULT_CODEX_LIST_VIEW_V1;
  let pane: Pane = 'gallery';
  let chosen: string | null = null;
  const openShelves = new Set<string>();
  let selected: string | null = null;
  /** The state a fixture of the layout check shows in place of the expedition's. */
  let sample: CompendiumState | null = null;
  const state = (): CompendiumState => sample ?? ports.live();
  /** What a fixture's card shows of the missions. */
  let sampleWay: MissionPageWay | null = null;
  const wayOf = (pageId: string): MissionPageWay | null => (sample !== null ? sampleWay : ports.missions(pageId));
  /** A state of the layout check: these rows, with the card of the species named `pick` open (`longest`: of the one
   *  with the longest name), in the list or the gallery; in the gallery `choice` says which specimen is chosen. */
  const fixture = (id: string, rows: () => readonly [string, CodexEntry][], pick: string | 'longest' | null, way: MissionPageWay | null = null, shows: Pane = 'list', choice: 'first' | 'longest' = 'first'): ScreenDef['fixtures'][number] => ({
    id,
    setup() {
      sampleWay = way;
      const codex = rows();
      const idOf = (name: string | null): string | null => (name === null ? null : codex.find(([, entry]) => entry.name === name)?.[0] ?? null);
      sample = { codex: [...codex], seenSp: codex.slice(3).map(([key]) => key), scoutId: codex[1]?.[0] ?? null, tutDone: true, cardExpand: FIELD_NOTES_FOLD };
      view = DEFAULT_CODEX_LIST_VIEW_V1;
      pane = shows;
      chosen = choice === 'longest' ? idOf(longestName(codex)) : null;
      openShelves.clear();
      // A filled Compendium is drawn with every shelf open.
      for (const [, entry] of codex) openShelves.add(codexShelfOfV1(entry));
      selected = idOf(pick === 'longest' ? longestName(codex) : pick);
    },
    arranged: (root) => {
      const shown = selected === null ? undefined : state().codex.find(([id]) => id === selected)?.[1];
      return compendiumArranged(root, way, ports.locale, shown !== undefined && shown.where !== null && shown.hybrid !== true);
    },
  });

  return {
    id: 'compendium',
    dock: { icon: 'compendium', label: COMPENDIUM_WORDS.title, count: () => state().codex.length, pressed(open, ctx) { ctx.bus.emit('compendium:open', { open }); } },
    // (The longest names leave a window's plate least room: the sample's own, in the gallery's window and the card's;
    // and among the 240, whose gallery opens with its longest chosen.)
    fixtures: [fixture('compendium-empty', () => [], null, null, 'gallery'), fixture('compendium-gallery', ports.sample, null, null, 'gallery'),
      fixture('compendium-many', () => manyRows(ports.sample()), null, null, 'gallery', 'longest'), fixture('compendium-nineteen', ports.sample, null),
      fixture('compendium-detail-civet', ports.sample, 'Civet', SAMPLE_WAY), fixture('compendium-detail-away', ports.sample, 'Civet', { ...SAMPLE_WAY, away: SAMPLE_AWAY }),
      fixture('compendium-named', ports.sample, null, null, 'gallery', 'longest'), fixture('compendium-named-card', ports.sample, 'longest'),
      fixture('compendium-long-card', () => manyRows(ports.sample()), 'longest')],
    // The title on its plate, and beside it the place of the list's way back to the gallery.
    title: () => compendiumTitle(ports.locale),
    mount(root, ctx) {
      let live = true;
      const head = el('div', { class: 'codex-head' });
      const scroller = el('div', { class: 'codex-rows', role: 'group', 'aria-label': translate(COMPENDIUM_CATALOG, ports.locale, 'Compendium species') });
      const listPane = el('div', { class: 'codex-list' }, head, scroller);
      const galleryPane = el('div', { class: 'codex-gallery-pane' });
      const cardPane = el('div', { class: 'codex-detail' });
      const frame = el('div', { class: 'codex', 'data-view': 'list', 'data-pane': pane }, galleryPane, listPane, cardPane);
      root.append(frame);
      const sheetHead = compendiumHead(root.closest('.panel'), ports.locale, () => { showPane('gallery'); });
      // The page says the Compendium is open: on a wide view its sheet is broader than the others.
      const body = root.ownerDocument.body;
      body.classList.add('codex-open');
      let list: CompendiumVirtualList<CompendiumPage | null> | null = null;
      let gallery: GalleryView | null = null;
      /** Where the gallery stood when a card took its place. */
      let galleryReturn: unknown = null;
      /** Whether the open card was opened by a press of its tile, not by the window's button. */
      let fromTile = false;
      // The sheet changed its width class, so its panes changed their size with nothing in them changing: the rows
      // in view and the cues at the panes' feet are judged again.
      const panes = [scroller, listPane, cardPane];
      const stopCues = panes.map(mountScrollCue);
      const win = root.ownerDocument.defaultView!;
      const resized = new win.MutationObserver(() => {
        list?.refreshWindow();
        seatBack();
        // The window stands above the grid on a narrow sheet and beside it on any other.
        if (pane === 'gallery') gallery?.refresh();
        for (const pane of panes) pane.dispatchEvent(new win.Event('scroll'));
      });
      const sheet = root.closest('.panel');
      if (sheet !== null) resized.observe(sheet, { attributes: true, attributeFilter: ['data-panel-w'] });
      /** Where the list stood when a card took its place: it stands there again on the way back. */
      let returnTo: CompendiumReturnState | null = null;
      const words = (source: string): string => translate(COMPENDIUM_CATALOG, ports.locale, source);
      const listTabs = filterTabsView(words);
      const narrowNow = (): boolean => root.closest('[data-panel-w="narrow"]') !== null;
      const pages = (): CompendiumPage[] => state().codex.map(([, entry]) => compendiumPage(entry));

      function drawList(keep: CompendiumReturnState | null): void {
        const now = state();
        const all = pages();
        list?.dispose();
        list = null;
        if (all.length === 0) {
          listTabs.show(null);
          head.replaceChildren(emptyWords(ports.locale));
          scroller.replaceChildren();
          scroller.hidden = true;
          return;
        }
        scroller.hidden = false;
        const shown = all.filter((page) => codexEntryMatchesV1(page, view)).sort(compareCodexEntriesV1);
        // The tabs' rows are kept as they stand (their sideways scroll with them); what follows them is made again.
        listTabs.show(codexChipsShownV1({ tutDone: now.tutDone, species: all.length }) ? view : null);
        const under = listHead({ view, all, shown: shown.length });
        for (const part of under) localizeElement(part, COMPENDIUM_CATALOG, ports.locale);
        if (listTabs.el.parentElement !== head) head.replaceChildren(listTabs.el);
        while (head.lastChild !== listTabs.el) head.lastChild!.remove();
        head.append(...under);
        const items = shelveCodexRowsV1(shown.map((value, sourceIndex): Row => ({ logicalId: value.id, sourceIndex, value })), openShelves, codexChipsFilteringV1(view));
        list = new CompendiumVirtualList<CompendiumPage | null>({
          scroller,
          rows: items.map((item, sourceIndex) => (item.type === 'shelf'
            ? { logicalId: `shelf:${item.header.shelf}`, sourceIndex, value: null }
            : { logicalId: item.row.logicalId, sourceIndex, value: item.row.value })),
          mountRow(row) {
            const item = items[row.sourceIndex]!;
            const element = item.type === 'shelf' ? shelfRow(item.header, words) : pageRow(item.row.value, words, { picture: ports.picture, selected: selected === item.row.value.id, seen: now.seenSp.includes(item.row.value.id), scout: now.scoutId === item.row.value.id });
            localizeElement(element, COMPENDIUM_CATALOG, ports.locale);
            return { element };
          },
        });
        if (keep !== null) list.restoreState(keep);
      }

      /** The card's width in the kit's art pixels, and the width the card in the document was made for. */
      const cardWide = (): number => { const ratio = win.devicePixelRatio || 1; return Math.floor(cardPane.clientWidth * ratio / kitScale(ratio)); };
      let cardMade: number | null = null;
      // A card made for another width (the sheet was not yet shown, or has changed) is made again, the focus kept.
      const cardSized = win.ResizeObserver === undefined ? null : new win.ResizeObserver(() => {
        if (!live || selected === null || cardMade === cardWide() || cardPane.clientWidth === 0) return;
        const restoreFocus = capturePanelRefillFocus(root, FOCUS_KEYS);
        drawCard();
        restoreFocus();
      });
      cardSized?.observe(cardPane);
      function drawCard(): void {
        const entry = selected === null ? undefined : state().codex.find(([id]) => id === selected)?.[1];
        frame.dataset.view = entry === undefined ? 'list' : 'detail';
        if (entry === undefined) selected = null;
        seatBack();
        if (entry === undefined) { cardPane.replaceChildren(); return; }
        const page = compendiumPage(entry);
        const wound = creatureCondition(woundOf(page.genome));
        const back = button(words(COMPENDIUM_WORDS.title), { icon: 'back' });
        back.classList.add('codex-back');
        back.setAttribute('data-codex', 'back');
        // The card's portrait: the gallery's window of the species, as wide as the card, without the plate.
        const wide = cardWide();
        cardMade = wide;
        const narrow = root.closest('[data-panel-w="narrow"]') !== null;
        cardPane.replaceChildren(back, specimenCard({
          page, progression: creatureProgression(page.genome), condition: { label: wound.label, hurt: wound.h },
          cardExpand: state().cardExpand, words, missions: wayOf(page.id),
          portrait: () => specimenFrame(page, ports, { w: wide, h: Math.round(narrow ? wide * 0.44 : wide * 9 / 16) }, 'rarity'),
        }));
        localizeElement(cardPane, COMPENDIUM_CATALOG, ports.locale);
        settleWindows(cardPane);
      }
      /** The gallery drawn for what is stored now; the choice moves to the first shown when what was chosen is not. */
      function drawGallery(): void {
        const now = state();
        const all = pages();
        chosen = chosenIn(galleryShown(all, view), chosen);
        const model = { pages: all, view, seen: now.seenSp, scoutId: now.scoutId, tutDone: now.tutDone, chosenId: chosen };
        if (gallery === null) {
          gallery = galleryView(model, ports, {
            choose(id) {
              // Only the choice changes: the gallery marks its two tiles and draws the window, and nothing else.
              chosen = id;
              gallery?.choose(id);
              // Beside the gallery, an open card follows the tile pressed, as it followed a row pressed: the page is seen.
              if (selected === null || selected === id) return;
              selected = id;
              drawCard();
              ctx.bus.emit('compendium:specimen', { id });
              ports.seen(id);
            },
            openList() { showPane('list'); },
            openCard: show,
            travel(id) { travelTo(pages().find((one) => one.id === id)); },
          }, windowOf, settleWindows);
          galleryPane.replaceChildren(gallery.el);
        }
        gallery.refresh(model);
      }
      /** The head's way back to the gallery is the list's: it is shown with the list, and never while a card stands in
       *  the list's place (there the card's own way back is the one way, and returns to the list). */
      const seatBack = (): void => { sheetHead.showBack(pane === 'list' && !(selected !== null && narrowNow())); };
      /** The view that stands where the card does not: only the one shown is drawn. */
      function drawPane(keep: CompendiumReturnState | null): void {
        frame.dataset.pane = pane;
        seatBack();
        if (pane === 'gallery') {
          list?.dispose();
          list = null;
          head.replaceChildren();
          scroller.replaceChildren();
          drawGallery();
        } else {
          gallery?.dispose();
          gallery = null;
          drawList(keep);
        }
      }
      const redraw = (): void => {
        if (!live) return;
        const restoreFocus = capturePanelRefillFocus(root, FOCUS_KEYS);
        // A gallery hidden behind the card that stands in its place has no size to be drawn at: it is drawn on the way back.
        if (!(pane === 'gallery' && gallery !== null && selected !== null && narrowNow())) drawPane(list?.captureState() ?? null);
        const at = cardPane.scrollTop;
        drawCard();
        cardPane.scrollTop = at;
        restoreFocus();
      };
      /** From the gallery to the list, or back: the focus goes to the way back, or to the key that led away. */
      function showPane(next: Pane): void {
        pane = next;
        drawPane(null);
        (next === 'list' ? sheetHead.back : root.querySelector<HTMLElement>('[data-gallery="list"]'))?.focus();
      }
      const travelTo = (page: CompendiumPage | undefined): void => {
        if (page === undefined || page.where === null) return;
        // The Compendium closes, the ship is sent, and the game says where (LEGACY 15341-15345).
        ports.close();
        ports.travel(page.where);
        ports.toast.show(words(COMPENDIUM_WORDS.travel.title), `${words(COMPENDIUM_WORDS.travel.returning)} ${page.from} ${words(COMPENDIUM_WORDS.travel.where)} ${page.name}.`);
      };

      const show = (id: string): void => {
        returnTo = list?.captureState() ?? null;
        galleryReturn = gallery?.capture() ?? null;
        const from = root.ownerDocument.activeElement;
        fromTile = from?.closest('[data-gt]') != null || (pane === 'gallery' && root.querySelector('[data-gallery="card"]') === null);
        selected = id;
        redraw();
        ctx.bus.emit('compendium:specimen', { id });
        ports.seen(id);
        // The focus goes to the card where the card took the place of what was pressed: a narrow sheet's pane, or
        // the window whose Field notes opened it. Beside a list or a gallery, a row or a tile pressed keeps it.
        if (narrowNow() || from?.closest('[data-gallery="card"]') != null || !frame.contains(root.ownerDocument.activeElement)) cardPane.querySelector<HTMLElement>('[data-codex="back"]')?.focus();
      };
      const backToList = (): void => {
        const keep = returnTo;
        selected = null;
        returnTo = null;
        drawCard();
        drawPane(keep);
        if (pane === 'gallery') {
          gallery?.restore(galleryReturn);
          // The focus goes back to what opened the card: the tile pressed a second time, or the window's button.
          if (!frame.contains(root.ownerDocument.activeElement) && !(fromTile && chosen !== null && gallery?.focusTile(chosen) === true)) {
            root.querySelector<HTMLElement>('[data-gallery="card"]')?.focus();
          }
        }
        else if (keep === null || keep.focusedLogicalId === null) list?.focusFirst();
      };
      const onClick = (event: Event): void => {
        const target = event.target instanceof Element ? event.target : null;
        if (target === null) return;
        const chip = target.closest<HTMLElement>('[data-ck], [data-cr]');
        const sifted = chip === null ? null : codexChipPressV1(view, { ck: chip.dataset.ck, cr: chip.dataset.cr });
        if (sifted !== null) { view = sifted; redraw(); return; }
        const pressed = target.closest<HTMLElement>('[data-codex]');
        const act = pressed?.dataset.codex;
        if (act === 'shelf') {
          const shelf = pressed!.dataset.shelf!;
          if (openShelves.has(shelf)) openShelves.delete(shelf); else openShelves.add(shelf);
          redraw();
        } else if (act === 'page') show(pressed!.dataset.id!);
        else if (act === 'back') backToList();
        else if (act === 'notes') {
          if (ports.readOnly()) { ports.refuseReadOnly(); return; }
          ports.live().cardExpand ^= FIELD_NOTES_FOLD;
          ports.foldsChanged();
          redraw();
        } else if (act === 'missions') {
          const way = selected === null ? null : wayOf(selected);
          if (way !== null) ports.openMissions(way.creatureId);
        } else if (act === 'travel') {
          travelTo(selected === null ? undefined : pages().find((one) => one.id === selected));
        }
      };
      // Escape leaves the card first, where the card stands in place of the list or the gallery; then the list, for
      // the gallery; the sheet closes on the next.
      const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return;
        const carded = selected !== null && root.closest('[data-panel-w="narrow"]') !== null;
        if (!carded && pane !== 'list') return;
        event.preventDefault();
        event.stopPropagation();
        if (carded) backToList(); else showPane('gallery');
      };
      root.addEventListener('click', onClick);
      // Heard on the whole sheet: the way back and the close control stand in its head, outside the body.
      const keyed: HTMLElement = root.closest<HTMLElement>('.panel') ?? root;
      keyed.addEventListener('keydown', onKey);
      drawPane(null);
      drawCard();
      // The Compendium shows what is stored: a species caught while it is open joins its shelf.
      const stops = [ctx.bus.on('save:committed', redraw), ctx.bus.on('creature:catalogue', redraw), ctx.bus.on('scene:kits', redraw),
        // Another sheet came into use: the head, the list's kept tabs and everything drawn are drawn again from it.
        onSheetChange(() => { if (!live) return; sheetHead.redraw(); listTabs.redraw(); redraw(); })];
      return () => {
        live = false;
        sample = null;
        for (const stop of stopCues) stop();
        resized.disconnect();
        cardSized?.disconnect();
        list?.dispose();
        gallery?.dispose();
        sheetHead.dispose();
        listTabs.dispose();
        for (const stop of stops) stop();
        root.removeEventListener('click', onClick);
        keyed.removeEventListener('keydown', onKey);
        body.classList.remove('codex-open');
        frame.remove();
      };
    },
  };
}
