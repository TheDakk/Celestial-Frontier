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
  COMPENDIUM_WORDS, CONDITION_HUES, CompendiumVirtualList, DEFAULT_CODEX_LIST_VIEW_V1, codexChipBarV1, codexChipPressV1, codexChipsFilteringV1, codexChipsShownV1,
  codexEmptyNoteV1, codexEntryMatchesV1, codexHeadingV1, codexShelfLabelV1, codexShelfOfV1, compareCodexEntriesV1, compendiumPage, creatureProgression, rarestPage, rowModifiers, rowOrigin,
  shelveCodexRowsV1, woundOf, type CodexListItemV1, type CodexListViewV1, type CompendiumPage, type CompendiumReturnState,
} from '../compendium';
import { TEXT_SIZE_PX, capturePanelRefillFocus, icon, localizeElement, mountScrollCue, skin, titlePlate, translate, type LocaleId, type Toast } from '../ui';
import { FIELD_NOTES_FOLD, specimenCard } from './compendium-detail';
import { GALLERY_WORDS, chosenIn, emptyWords, galleryShown, galleryView, type GalleryView } from './compendium-gallery';
import type { SpecimenFoot, SpecimenScene } from './compendium-scene';
import { compendiumWindow } from './compendium-window';
import { el } from './dom';
import { badgesAlone } from './missions-fixtures';
import type { ScreenDef } from './registry';
import { COMPENDIUM_CATALOG } from './strings';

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
const data = (text: string, cls: string | null = null): HTMLElement => el('span', { class: cls, 'data-l10n-skip': true }, text);
/** The layout check's card of a companion at home, and its mission on the card of one away: the longest row a mission has. */
const SAMPLE_WAY: MissionPageWay = { creatureId: 'sample', away: null };
const SAMPLE_AWAY: NonNullable<MissionPageWay['away']> = {
  missionId: 'mission:1', creatureId: 'sample', speciesId: 'sample', companion: 'Civet', type: 'prospect', length: 'standard', worldName: 'Kepler-442 b Meridian',
  status: 'away', remainingMinutes: 25, claimRefusal: 'mission-not-ready',
};

/** The sheet's own height, in root ems, under which the note stands after the rows (the stylesheet's `30rem`). */
export const SHORT_SHEET_REM = 30;
type Rect = Pick<DOMRect, 'top' | 'bottom'>;
/** For the layout check: what is wrong with the list of a filled Compendium, in words, or null. `sheet` is the room
 *  the sheet gives the list, `note` the note, `rows` the window of the rows and `rem` the root's text size. On a short
 *  sheet the note stands after the rows. `first` is the first species' name where the Compendium stands as it opened:
 *  there a species' name is in sight on every view. */
export function listArrangement(at: { sheet: Rect; note: Rect; rows: Rect; rem: number; first?: Rect | null }): string | null {
  const short = at.sheet.bottom - at.sheet.top <= SHORT_SHEET_REM * at.rem;
  if (short && at.note.top < at.rows.bottom - 1) return 'on a short sheet the note stands before the rows, and pushes the species out of sight';
  if (!short && at.note.bottom > at.rows.top + 1) return 'the note does not stand before the rows';
  if (at.first === undefined) return null;
  if (at.first === null) return 'the Compendium opens with no species drawn';
  return at.first.top < at.sheet.top - 1 || at.first.bottom > at.sheet.bottom + 1
    ? `no species is in sight as the Compendium opens: the first one's name ends at ${Math.round(at.first.bottom)}, the sheet at ${Math.round(at.sheet.bottom)}` : null;
}

/** For the layout check: what is wrong with a row of chips, in words, or null. `tops` is where each chip of the row
 *  stands, in the row's order: a row on two lines or more has no line of one chip. */
export function chipAlone(tops: readonly number[]): string | null {
  const lines = new Map<number, number>();
  for (const top of tops) lines.set(Math.round(top), (lines.get(Math.round(top)) ?? 0) + 1);
  return lines.size > 1 && [...lines.values()].includes(1) ? `a chip stands alone on a line of its row: its ${tops.length} chips stand ${[...lines.values()].join(' and ')} to a line` : null;
}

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
  const fixture = (id: string, rows: () => readonly [string, CodexEntry][], pick: string | null, way: MissionPageWay | null = null, shows: Pane = 'list'): ScreenDef['fixtures'][number] => ({
    id,
    setup() {
      sampleWay = way;
      const codex = rows();
      sample = { codex: [...codex], seenSp: codex.slice(3).map(([key]) => key), scoutId: codex[1]?.[0] ?? null, tutDone: true, cardExpand: FIELD_NOTES_FOLD };
      view = DEFAULT_CODEX_LIST_VIEW_V1;
      pane = shows;
      chosen = null;
      openShelves.clear();
      // A filled Compendium is drawn with every shelf open.
      for (const [, entry] of codex) openShelves.add(codexShelfOfV1(entry));
      selected = pick === null ? null : codex.find(([, entry]) => entry.name === pick)?.[0] ?? null;
    },
    arranged(root) {
      // The card of a companion away: its mission's row is drawn, and its badge keeps the row's last name with it.
      if (way?.away != null) {
        if (root.querySelector('[data-sel="codex-mission"]') === null) return 'the card of a companion away shows no row of its mission';
        const alone = badgesAlone(root);
        if (alone !== null) return alone;
      }
      const [note, rows] = [root.querySelector('.codex-note'), root.querySelector('.codex-rows')];
      // The empty Compendium has no rows, and a card on a narrow sheet stands in place of the list.
      const view = root.ownerDocument.defaultView!;
      if (note === null || rows === null || view.getComputedStyle(root.querySelector('.codex-list')!).display === 'none') return null;
      for (const chips of root.querySelectorAll('.codex-chip-row')) {
        const alone = chipAlone([...chips.querySelectorAll('.codex-chip')].map((chip) => chip.getBoundingClientRect().top));
        if (alone !== null) return alone;
      }
      const rem = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).fontSize);
      // As it opened: nothing of the list scrolled yet. Judged at every text size in English. In the pseudo-locale
      // at the smallest only: at the largest, on a tablet on its side under touch, its chips are four lines of 44 px
      // and the 330 px sheet has no room for a species under them (a known limit).
      const opened = (ports.locale === 'en' || rem <= TEXT_SIZE_PX['']) && [rows, root.querySelector('.codex-list')!].every((pane) => pane.scrollTop === 0);
      return listArrangement({
        sheet: root.getBoundingClientRect(), note: note.getBoundingClientRect(), rows: rows.getBoundingClientRect(), rem,
        ...(opened ? { first: root.querySelector('.codex-row .codex-row-name')?.getBoundingClientRect() ?? null } : {}),
      });
    },
  });

  return {
    id: 'compendium',
    dock: { icon: 'compendium', label: COMPENDIUM_WORDS.title, count: () => state().codex.length, pressed(open, ctx) { ctx.bus.emit('compendium:open', { open }); } },
    fixtures: [fixture('compendium-empty', () => [], null, null, 'gallery'), fixture('compendium-gallery', ports.sample, null, null, 'gallery'), fixture('compendium-nineteen', ports.sample, null),
      fixture('compendium-detail-civet', ports.sample, 'Civet', SAMPLE_WAY), fixture('compendium-detail-away', ports.sample, 'Civet', { ...SAMPLE_WAY, away: SAMPLE_AWAY })],
    // The title on its plate, and beside it the place of the list's way back to the gallery.
    title: () => el('div', { class: 'codex-title-row' }, titlePlate(translate(COMPENDIUM_CATALOG, ports.locale, COMPENDIUM_WORDS.title), 2), el('span', { class: 'codex-title-keys' })),
    mount(root, ctx) {
      let live = true;
      const head = el('div', { class: 'codex-head' });
      const scroller = el('div', { class: 'codex-rows', role: 'group', 'aria-label': translate(COMPENDIUM_CATALOG, ports.locale, 'Compendium species') });
      const listPane = el('div', { class: 'codex-list' }, head, scroller);
      const galleryPane = el('div', { class: 'codex-gallery-pane' });
      const cardPane = el('div', { class: 'codex-detail' });
      const frame = el('div', { class: 'codex', 'data-view': 'list', 'data-pane': pane }, galleryPane, listPane, cardPane);
      root.append(frame);
      // The sheet's own close control wears the kit's button while the Compendium is shown, beside its title's plate.
      const closer = root.closest('.panel')?.querySelector<HTMLElement>(':scope > .sheet-head [data-pnx]') ?? null;
      const worn = closer === null ? [] : [skin('button-rest', 'rest'), skin('button-pressed', 'pressed'), skin('button-keyboard-focus', 'focus')];
      closer?.classList.add('kit', 'kit-press', 'kit-button');
      closer?.prepend(...worn);
      // The list's way back to the gallery stands in the sheet's head, beside the title: it takes no room from the
      // rows, and stays in reach while they scroll.
      const toGallery = el('button', { type: 'button', class: 'kit kit-press kit-button codex-to-gallery', 'data-codex': 'gallery', 'aria-label': translate(COMPENDIUM_CATALOG, ports.locale, GALLERY_WORDS.back) },
        skin('button-rest', 'rest'), skin('button-pressed', 'pressed'), skin('button-keyboard-focus', 'focus'), icon('back', { decorative: true }));
      toGallery.addEventListener('click', () => { showPane('gallery'); });
      root.closest('.panel')?.querySelector('.codex-title-keys')?.replaceChildren(toGallery);
      // The page says the Compendium is open: on a wide view its sheet is broader than the others.
      const body = root.ownerDocument.body;
      body.classList.add('codex-open');
      let list: CompendiumVirtualList<CompendiumPage | null> | null = null;
      let gallery: GalleryView | null = null;
      /** Where the gallery stood when a card took its place. */
      let galleryReturn: unknown = null;
      // The sheet changed its width class, so its panes changed their size with nothing in them changing: the rows
      // in view and the cues at the panes' feet are judged again.
      const panes = [scroller, listPane, cardPane];
      const stopCues = panes.map(mountScrollCue);
      const win = root.ownerDocument.defaultView!;
      const resized = new win.MutationObserver(() => {
        list?.refreshWindow();
        // The window stands above the grid on a narrow sheet and beside it on any other.
        if (pane === 'gallery') gallery?.refresh();
        for (const pane of panes) pane.dispatchEvent(new win.Event('scroll'));
      });
      const sheet = root.closest('.panel');
      if (sheet !== null) resized.observe(sheet, { attributes: true, attributeFilter: ['data-panel-w'] });
      /** Where the list stood when a card took its place: it stands there again on the way back. */
      let returnTo: CompendiumReturnState | null = null;
      const words = (source: string): string => translate(COMPENDIUM_CATALOG, ports.locale, source);
      const pages = (): CompendiumPage[] => state().codex.map(([, entry]) => compendiumPage(entry));

      const rowOf = (page: CompendiumPage): HTMLButtonElement => {
        const now = state();
        const wound = creatureCondition(woundOf(page.genome));
        const sub = [page.biome, page.role].filter(Boolean).join(' · ');
        const origin = el('span', { class: 'codex-row-origin' });
        if (page.rarity !== null) {
          const rarity = el('span', { class: 'codex-rarity' }, page.rarity.name);
          rarity.style.color = page.rarity.hex;
          origin.append(rarity, ' · ');
        }
        // A species' kind is one of four fixed words; the world it came from is the game's own text.
        if (page.hybrid) origin.append(data(rowOrigin(page)));
        else origin.append(el('span', { class: 'codex-kind' }, rowOrigin(page)), ' · ', data(page.from));
        const picture = ports.picture(page.genome);
        picture.classList.add('codex-thumb');
        return el('button', { type: 'button', class: 'codex-row', 'data-codex': 'page', 'data-id': page.id, 'aria-current': selected === page.id ? 'true' : null },
          picture,
          el('span', { class: 'codex-row-words' },
            el('span', { class: 'codex-row-name' }, ...(page.icon === null ? [] : [icon(page.icon, { decorative: true })]), data(page.name),
              ...(now.seenSp.includes(page.id) ? [] : [el('span', { class: 'codex-new', title: COMPENDIUM_WORDS.unseen, role: 'img', 'aria-label': COMPENDIUM_WORDS.unseen })]),
              ...(now.scoutId === page.id ? [el('span', { class: 'codex-scout' }, COMPENDIUM_WORDS.scout)] : []),
              ...(wound.h > 0 ? [woundWord(wound.label)] : [])),
            data(page.diet === null ? page.desc : `${page.desc} · ${page.diet}`, 'codex-row-line'),
            ...(sub === '' ? [] : [data(sub, 'codex-row-sub')]),
            ...(page.mods.length === 0 ? [] : [el('span', { class: 'codex-mods', 'data-l10n-skip': true }, ...rowModifiers(page).map((mod) => el('em', {}, mod)))]),
            origin));
      };
      const woundWord = (label: string): HTMLElement => {
        const word = el('span', { class: 'codex-wound', 'data-condition': label }, label);
        word.style.color = CONDITION_HUES[label] ?? '';
        return word;
      };
      const shelfOf = (header: Extract<CodexListItemV1<Row>, { type: 'shelf' }>['header']): HTMLButtonElement => {
        const label = codexShelfLabelV1(header.shelf);
        return el('button', { type: 'button', class: 'codex-shelf', 'data-codex': 'shelf', 'data-shelf': header.shelf, 'aria-expanded': String(header.open) },
          icon(header.open ? 'fold-open' : 'fold-closed', { decorative: true }),
          ...(label.icon === null ? [] : [icon(label.icon, { decorative: true })]),
          el('span', { class: 'codex-shelf-name' }, label.text),
          el('span', { class: 'codex-shelf-count' }, data(String(header.count)), ...(header.hybrids > 0 ? [' · ', data(String(header.hybrids)), ' hybrid'] : [])));
      };

      function drawList(keep: CompendiumReturnState | null): void {
        const now = state();
        const all = pages();
        list?.dispose();
        list = null;
        if (all.length === 0) {
          head.replaceChildren(emptyWords(ports.locale));
          scroller.replaceChildren();
          scroller.hidden = true;
          return;
        }
        scroller.hidden = false;
        const shown = all.filter((page) => codexEntryMatchesV1(page, view)).sort(compareCodexEntriesV1);
        const rarest = rarestPage(all);
        const rarestLine = rarest === null || rarest.rarity === null ? [] : [el('span', { class: 'codex-rarest' }, COMPENDIUM_WORDS.rarest, ' ', data(`${rarest.rarity.name} ${rarest.name}`))];
        if (rarestLine[0] !== undefined && rarest?.rarity != null) rarestLine[0].style.color = rarest.rarity.hex;
        const none = codexEmptyNoteV1(view, shown.length);
        head.replaceChildren(
          ...(codexChipsShownV1({ tutDone: now.tutDone, species: all.length }) ? [codexChipBarV1(view)] : []),
          el('p', { class: 'sub codex-note' }, COMPENDIUM_WORDS.note, ' ', ...rarestLine),
          el('p', { class: 'codex-heading', 'data-sel': 'codex-heading', 'data-l10n-skip': true }, codexHeadingV1(view, { shown: shown.length, total: all.length, hybrids: all.filter((page) => page.hybrid).length })),
          ...(none === null ? [] : [el('p', { class: 'codex-empty', 'data-sel': 'codex-none', 'data-l10n-skip': true }, none)]));
        localizeElement(head, COMPENDIUM_CATALOG, ports.locale);
        const items = shelveCodexRowsV1(shown.map((value, sourceIndex): Row => ({ logicalId: value.id, sourceIndex, value })), openShelves, codexChipsFilteringV1(view));
        list = new CompendiumVirtualList<CompendiumPage | null>({
          scroller,
          rows: items.map((item, sourceIndex) => (item.type === 'shelf'
            ? { logicalId: `shelf:${item.header.shelf}`, sourceIndex, value: null }
            : { logicalId: item.row.logicalId, sourceIndex, value: item.row.value })),
          mountRow(row) {
            const item = items[row.sourceIndex]!;
            const element = item.type === 'shelf' ? shelfOf(item.header) : rowOf(item.row.value);
            localizeElement(element, COMPENDIUM_CATALOG, ports.locale);
            return { element };
          },
        });
        if (keep !== null) list.restoreState(keep);
      }

      function drawCard(): void {
        const entry = selected === null ? undefined : state().codex.find(([id]) => id === selected)?.[1];
        frame.dataset.view = entry === undefined ? 'list' : 'detail';
        if (entry === undefined) { selected = null; cardPane.replaceChildren(); return; }
        const page = compendiumPage(entry);
        const wound = creatureCondition(woundOf(page.genome));
        const back = el('button', { type: 'button', class: 'codex-back', 'data-codex': 'back' }, icon('back', { decorative: true }), el('span', {}, COMPENDIUM_WORDS.title));
        cardPane.replaceChildren(back, specimenCard({
          page, progression: creatureProgression(page.genome), condition: { label: wound.label, hurt: wound.h },
          cardExpand: state().cardExpand, picture: () => ports.picture(page.genome), words, missions: wayOf(page.id),
        }));
        localizeElement(cardPane, COMPENDIUM_CATALOG, ports.locale);
      }
      /** The gallery drawn for what is stored now; the choice moves to the first shown when what was chosen is not. */
      function drawGallery(): void {
        const now = state();
        const all = pages();
        chosen = chosenIn(galleryShown(all, view), chosen);
        const model = { pages: all, view, seen: now.seenSp, scoutId: now.scoutId, tutDone: now.tutDone, chosenId: chosen };
        if (gallery === null) {
          gallery = galleryView(model, ports, {
            choose(id) { chosen = id; redraw(); },
            kind(kingdom) { view = Object.freeze({ ...view, kingdom }); redraw(); },
            rarity(rarityFloor) { view = Object.freeze({ ...view, rarityFloor }); redraw(); },
            openList() { showPane('list'); },
            openCard: show,
            travel(id) { travelTo(pages().find((one) => one.id === id)); },
          }, windowOf);
          galleryPane.replaceChildren(gallery.el);
        }
        gallery.refresh(model);
      }
      /** The view that stands where the card does not: only the one shown is drawn. */
      function drawPane(keep: CompendiumReturnState | null): void {
        frame.dataset.pane = pane;
        toGallery.style.display = pane === 'list' ? '' : 'none';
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
        drawPane(list?.captureState() ?? null);
        drawCard();
        restoreFocus();
      };
      /** From the gallery to the list, or back: the focus goes to the way back, or to the key that led away. */
      function showPane(next: Pane): void {
        pane = next;
        drawPane(null);
        (next === 'list' ? toGallery : root.querySelector<HTMLElement>('[data-gallery="list"]'))?.focus();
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
        selected = id;
        redraw();
        ctx.bus.emit('compendium:specimen', { id });
        ports.seen(id);
        cardPane.querySelector<HTMLElement>('[data-codex="back"]')?.focus();
      };
      const backToList = (): void => {
        const keep = returnTo;
        selected = null;
        returnTo = null;
        drawCard();
        drawPane(keep);
        if (pane === 'gallery') {
          gallery?.restore(galleryReturn);
          // From a card the window's button opened, the focus goes back to that button.
          if (!frame.contains(root.ownerDocument.activeElement)) root.querySelector<HTMLElement>('[data-gallery="card"]')?.focus();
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
      root.addEventListener('keydown', onKey);
      drawPane(null);
      drawCard();
      // The Compendium shows what is stored: a species caught while it is open joins its shelf.
      const stops = [ctx.bus.on('save:committed', redraw), ctx.bus.on('creature:catalogue', redraw), ctx.bus.on('scene:kits', redraw)];
      return () => {
        live = false;
        sample = null;
        for (const stop of stopCues) stop();
        resized.disconnect();
        list?.dispose();
        gallery?.dispose();
        for (const worn1 of worn) worn1.remove();
        closer?.classList.remove('kit', 'kit-press', 'kit-button');
        toGallery.remove();
        for (const stop of stops) stop();
        root.removeEventListener('click', onClick);
        root.removeEventListener('keydown', onKey);
        body.classList.remove('codex-open');
        frame.remove();
      };
    },
  };
}
