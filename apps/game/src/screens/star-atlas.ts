/* The Star Atlas: the places the explorer charted, as a list or as a chart, through one of five lenses; a press
   travels, stars, marks home or removes.

   LEGACY celestial-frontier.html, v1.8.9:
   - the dock's button with its count (2382), and `atlas-open` said by each press of that button, with whether the
     press opened the Atlas (14644-14649); an Atlas closed any other way says nothing;
   - the two views and the five lenses, both the session's own and not the save's (14373, 14426, 14540-14551);
   - a row: its name, with the home mark before it; its line; its badge unless it is home; the star, the home mark
     and the cross (14562-14582); the hint under the rows (14584) and under the chart (14554);
   - a press on a row, on Travel Home or on a light of the chart travels there, and travelling closes the Atlas
     (14590-14605, 14638-14642; `goTo` 15554);
   - the home mark says what it did (14613-14615); the cross offers its undo in the list for 8 seconds
     (14518-14519, 14620-14636) and the undo says the row is back (15835).

   - the removal's notice can itself be pressed to undo (14633-14634, 15841);
   - a row that was removed took the focus with it: the first row has it next (14630).

   The legacy game drew a small picture before each view's name, on two lenses and on three notices; here each is
   an icon by name, or left out of a notice, whose carrier shows words alone. The legacy rows also showed a small
   picture of the place: the art of a later task. Where the last row is removed the focus goes to the undo, since
   the legacy game left it nowhere.

   Ported from the painted port's `star-atlas-panel.ts` (its renderer). Not carried: its Travel button beside
   each row and its grouping of nearby lights into a second list (the legacy row is itself the press, and the
   legacy chart travels to the nearest light), and its words. */
import type { SaveStateV2 } from '@cf/persistence';
import {
  ATLAS_CHART_COLOURS, ATLAS_CHART_PIXEL, ATLAS_EMPTY, atlasChart, atlasChartPick, atlasChartPicture, atlasEmptyLens, atlasList, atlasRows,
  type AtlasActionOutcomeV1, type AtlasChange, type AtlasChart, type AtlasFilter, type AtlasPlace, type AtlasRow, type AtlasView,
} from '../atlas';
import { paintPixels } from '../platform/canvas';
import { PANEL_LAYOUT_EVENT, capturePanelRefillFocus, currentSheet, drawLines, icon, interfaceGaps, localizeElement, onSheetChange, translate, type LocaleId, type Toast } from '../ui';
import { el } from './dom';
import type { ScreenDef } from './registry';
import { ATLAS_CATALOG } from './strings';

type AtlasState = Pick<SaveStateV2, 'logMap' | 'homeId' | 'landed' | 'conquered'>;

export interface AtlasPorts {
  live(): AtlasState;
  /** True while this page cannot store a change to the expedition: a change is then refused in words. */
  readOnly(): boolean;
  refuseReadOnly(): void;
  change(change: AtlasChange): Promise<AtlasActionOutcomeV1>;
  /** Travels to a place; true when the explorer went. */
  travel(place: AtlasPlace): boolean;
  /** The galaxy of the map in view; null in the universe. */
  here(): Readonly<{ x: number; y: number }> | null;
  /** Monotonic ms. */
  now(): number;
  /** Closes the Atlas. */
  close(): void;
  toast: Toast;
  locale: LocaleId;
}

/** How long a removed row can be put back. */
const ATLAS_UNDO_MS = 8000;
const FOCUS_KEYS = ['data-view', 'data-filter', 'data-fav', 'data-home', 'data-del', 'data-travel', 'data-atlas'] as const;
const FILTER_TIPS = {
  visited: 'Worlds you have stood on — planetfall charts them automatically', won: 'Worlds you have settled', life: 'Life, signals & civilizations',
} as const;
const data = (text: string, cls: string | null = null): HTMLElement => el('span', { class: cls, 'data-l10n-skip': true }, text);

/** Three places of the home galaxy and beyond: what the layout check draws as a filled Atlas. */
const SAMPLE_ROWS: AtlasState['logMap'] = [
  ['p133', { id: 'p133', title: 'Earth', sub: 'Terran (Earth-like) world', badge: 'Home', fav: false, t: 3, where: { type: 'planet', gal: { x: 90, y: -60, seed: 999 }, star: { x: 560, y: 170, seed: 424242 }, pseed: 133 } }],
  ['s424242', { id: 's424242', title: 'Sun (Sol)', sub: 'G-type main-sequence star', badge: '', fav: true, t: 2, where: { type: 'star', gal: { x: 90, y: -60, seed: 999 }, star: { x: 560, y: 170, seed: 424242 } } }],
  ['g7', { id: 'g7', title: 'A far spiral galaxy with a long name', sub: 'Barred spiral galaxy', badge: 'Signal', fav: false, t: 1, where: { type: 'galaxy', gal: { x: 240, y: 130, seed: 7 } } }],
];
const SAMPLE: AtlasState = Object.freeze({ homeId: 'p133', landed: [133], conquered: [], logMap: SAMPLE_ROWS });

export function atlasScreen(ports: AtlasPorts): ScreenDef {
  // The view and the lens are the session's (LEGACY 14373, 14426).
  let view: AtlasView = 'list';
  let filter: AtlasFilter = 'all';
  let removed: { entry: Record<string, unknown>; wasHome: boolean; at: number } | null = null;
  /** The state a fixture of the layout check shows in place of the expedition's. */
  let sample: AtlasState | null = null;
  const state = (): AtlasState => sample ?? ports.live();

  return {
    id: 'atlas',
    dock: { icon: 'atlas', label: 'Star Atlas', count: () => state().logMap.length, pressed(open, ctx) { ctx.bus.emit('atlas:open', { open }); } },
    fixtures: [
      { id: 'atlas-empty', setup() { sample = { ...SAMPLE, logMap: [], homeId: null }; view = 'list'; filter = 'all'; } },
      { id: 'atlas-three', setup() { sample = SAMPLE; view = 'list'; filter = 'all'; } },
      { id: 'atlas-three-chart', setup() { sample = SAMPLE; view = 'chart'; filter = 'all'; } },
    ],
    title: () => el('h2', {}, translate(ATLAS_CATALOG, ports.locale, 'Star Atlas')),
    mount(root, ctx) {
      let live = true;
      let chart: AtlasChart | null = null;
      /** The width the chart was last drawn for. */
      let drawnWidth = 0;
      const redraw = (): void => {
        if (!live) return;
        const restoreFocus = capturePanelRefillFocus(root, FOCUS_KEYS);
        draw();
        restoreFocus();
        // A row that was removed took the focus with it: the first row has it next (LEGACY 14630).
        if (root.ownerDocument.activeElement === root.ownerDocument.body) (root.querySelector<HTMLElement>('[data-travel]') ?? root.querySelector<HTMLElement>('[data-atlas="undo"]'))?.focus();
      };
      const undoStands = (): boolean => removed !== null && ports.now() - removed.at < ATLAS_UNDO_MS;
      /** The interface's own words in the page's locale, for a line composed with a place's name. */
      const words = (source: string): string => translate(ATLAS_CATALOG, ports.locale, source);
      const titleOf = (entry: Record<string, unknown>): string => (typeof entry['title'] === 'string' && entry['title'] !== '' ? entry['title'] : words('Entry'));
      /** Puts the removed row back, if its 8 seconds are not over: the press of the undo row and of the notice. */
      const undo = (): void => {
        const back = removed;
        if (back === null || !undoStands()) { removed = null; redraw(); return; }
        void store({ kind: 'restore', entry: back.entry, wasHome: back.wasHome }).then((outcome) => {
          if (outcome === null) return;
          removed = null;
          ports.toast.show(words('Re-charted'), `${titleOf(back.entry)} ${words('is back in your Star Atlas.')}`, true);
          redraw();
        });
      };

      const item = (row: AtlasRow): HTMLElement => el('div', { class: row.home ? 'atlas-item is-home' : 'atlas-item', 'data-id': row.id },
        el('button', { type: 'button', class: 'atlas-travel', 'data-travel': row.id, 'aria-label': `${words('Travel to')} ${row.title}`, 'data-l10n-skip': true },
          el('span', { class: 'atlas-name' }, ...(row.home ? [el('span', { class: 'atlas-home-mark' }, '⌂')] : []), row.title),
          el('span', { class: 'atlas-sub' }, row.sub)),
        ...(row.home || row.badge === '' ? [] : [data(row.badge, 'atlas-badge')]),
        el('div', { class: 'atlas-acts' },
          el('button', { type: 'button', 'data-fav': row.id, 'aria-pressed': String(row.fav), title: row.fav ? 'Remove favorite' : 'Favorite' }, row.fav ? '★' : '☆'),
          el('button', { type: 'button', 'data-home': row.id, 'aria-pressed': String(row.home), title: row.home ? 'Clear home' : 'Set as home' }, '⌂'),
          el('button', { type: 'button', 'data-del': row.id, title: 'Remove', 'aria-label': 'Remove from Star Atlas' }, '×')));

      function draw(): void {
        chart = null;
        const list = atlasList(state(), filter);
        const undo = undoStands()
          ? [el('button', { type: 'button', class: 'atlas-undo', 'data-atlas': 'undo' }, icon('trash', { decorative: true }), data(titleOf(removed!.entry)), ' removed — tap to undo')]
          : [];
        if (list.total === 0) {
          root.replaceChildren(...undo, el('div', { class: 'atlas-empty' },
            el('p', {}, ATLAS_EMPTY.first), el('p', {}, `${ATLAS_EMPTY.open} `, el('b', {}, ATLAS_EMPTY.button), '.'), el('p', {}, ATLAS_EMPTY.last)));
          localizeElement(root, ATLAS_CATALOG, ports.locale);
          return;
        }
        const tab = (id: AtlasView, name: string): HTMLElement =>
          el('button', { type: 'button', 'data-view': id, 'aria-pressed': String(view === id) }, icon(id, { decorative: true }), el('span', {}, name));
        const lens = (id: AtlasFilter, tip: string | null, ...words: Array<Node | string>): HTMLElement =>
          el('button', { type: 'button', 'data-filter': id, 'aria-pressed': String(filter === id), title: tip, 'aria-label': tip }, ...words);
        const head = el('div', { class: 'atlas-head' },
          el('div', { class: 'atlas-filters', role: 'group', 'aria-label': 'Atlas filter' },
            lens('all', null, 'All'),
            lens('fav', null, '★ ', data(String(list.favourites))),
            lens('visited', FILTER_TIPS.visited, icon('visited', { decorative: true })),
            lens('won', FILTER_TIPS.won, icon('settled', { decorative: true })),
            lens('life', FILTER_TIPS.life, '❋')),
          ...(list.home === null ? [] : [el('button', { type: 'button', class: 'atlas-go-home', 'data-atlas': 'go-home', title: 'Travel to your home' }, '⌂ Travel Home')]));
        const views = el('div', { class: 'atlas-views', role: 'group', 'aria-label': 'Atlas view' }, tab('list', 'List'), tab('chart', 'Chart'));
        if (view === 'chart') {
          drawnWidth = root.clientWidth;
          chart = atlasChart(list.rows, drawnWidth || 300, ports.here());
          const sheet = currentSheet();
          const gaps = { glyphs: [] as number[], icons: [] as string[], elements: [] as string[] };
          const canvas = el('canvas', { class: 'atlas-chart', role: 'img', 'aria-label': 'Star chart of your charted places — use the List view for full keyboard access' });
          paintPixels(canvas, atlasChartPicture(chart, (text) => drawLines(sheet.font, [text], gaps)), ATLAS_CHART_COLOURS);
          // A letter the font does not draw is counted once, like every other missing letter of the interface.
          for (const glyph of gaps.glyphs) if (!interfaceGaps.glyphs.includes(glyph)) interfaceGaps.glyphs.push(glyph);
          Object.assign(canvas.style, { width: `${chart.w}px`, height: `${chart.h}px` });
          root.replaceChildren(...undo, views, head, el('div', { class: 'atlas-chart-wrap' }, canvas),
            el('p', { class: 'sub atlas-hint' }, 'your reach across the universe · tap a light to travel · brighter = more charted there'));
        } else {
          root.replaceChildren(...undo, views, head,
            ...(list.rows.length === 0 ? [el('p', { class: 'atlas-empty' }, atlasEmptyLens(filter))] : list.rows.map(item)),
            el('p', { class: 'sub atlas-hint' }, 'tap an entry to travel · ☆ favorite · ⌂ home · × remove'));
        }
        localizeElement(root, ATLAS_CATALOG, ports.locale);
      }

      const rowOf = (id: string | undefined): AtlasRow | undefined => atlasRows(state()).find((row) => row.id === id);
      const go = (row: AtlasRow | null | undefined): void => {
        if (row?.place != null && ports.travel(row.place)) ports.close();
      };
      /** Stores one press and draws the Atlas again; null when nothing was stored. */
      const store = async (change: AtlasChange): Promise<AtlasActionOutcomeV1 | null> => {
        if (ports.readOnly()) { ports.refuseReadOnly(); return null; }
        const outcome = await ports.change(change);
        redraw();
        return outcome.kind === 'committed' ? outcome : null;
      };
      const onClick = (event: Event): void => {
        const target = event.target instanceof Element ? event.target : null;
        if (target === null) return;
        const pressed = (name: string): string | undefined => target.closest<HTMLElement>(`[data-${name}]`)?.dataset[name];
        const nextView = pressed('view');
        const nextFilter = pressed('filter');
        if (nextView === 'list' || nextView === 'chart') { view = nextView; redraw(); return; }
        if (nextFilter !== undefined) { filter = nextFilter as AtlasFilter; redraw(); return; }
        if (target.closest('canvas.atlas-chart') !== null && chart !== null && event instanceof MouseEvent) {
          const box = (target as HTMLElement).getBoundingClientRect();
          go(rowOf(atlasChartPick(chart, event.clientX - box.left, event.clientY - box.top) ?? undefined));
          return;
        }
        const action = pressed('atlas');
        if (action === 'go-home') { go(atlasList(state(), 'all').home); return; }
        if (action === 'undo') { undo(); return; }
        const [fav, home, del, travel] = [pressed('fav'), pressed('home'), pressed('del'), pressed('travel')];
        if (fav !== undefined) void store({ kind: 'favorite', id: fav, entry: null });
        else if (home !== undefined) {
          const title = rowOf(home)?.title ?? words('This place');
          void store({ kind: 'home', id: home, entry: null }).then((outcome) => {
            if (outcome === null || outcome.kind !== 'committed') return;
            if (outcome.facts.homeId === home) ports.toast.show(words('⌂ Home set'), `“${title}” ${words('is now your home — jump to it anytime from the Star Atlas.')}`, true);
            else ports.toast.show(words('Home cleared'), words('You can set a new home anytime from the Star Atlas.'), true);
          });
        } else if (del !== undefined) {
          void store({ kind: 'remove', id: del }).then((outcome) => {
            const gone = outcome?.kind === 'committed' ? outcome.facts.removed : null;
            if (gone === null) return;
            removed = { ...gone, at: ports.now() };
            ports.toast.show(words('Removed from Atlas'), `${titleOf(gone.entry)} ${words('un-charted. Tap to undo.')}`, true, undo);
            redraw();
          });
        } else if (travel !== undefined) go(rowOf(travel));
      };
      root.addEventListener('click', onClick);
      // The Atlas is drawn before its panel is shown, when it has no width yet: the chart is fitted once it has one.
      const onLayout = (): void => { if (view === 'chart' && root.clientWidth !== drawnWidth) redraw(); };
      root.ownerDocument.addEventListener(PANEL_LAYOUT_EVENT, onLayout);
      draw();
      // The Atlas shows what is stored: a place charted from the card while it is open joins the list.
      const stop = ctx.bus.on('save:committed', redraw);
      // Its icons and the chart's words are the sheet's: another sheet in use, they are drawn again.
      const stopSheet = onSheetChange(redraw);
      return () => {
        live = false;
        sample = null;
        stop();
        stopSheet();
        root.removeEventListener('click', onClick);
        root.ownerDocument.removeEventListener(PANEL_LAYOUT_EVENT, onLayout);
      };
    },
  };
}
