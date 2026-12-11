/* The Compendium's sifting as two rows of tabs, the kinds and the rarity floor: the gallery's and the list's one
   filter control (LEGACY celestial-frontier.html, v1.8.9, `_codexTabs` 15436-15449: the same choices, the same press).

   A row stands on one line. Where its tabs are wider than it, the row is drawn snugger before it is cut: first with
   less between a tab's mark and its word and between tabs, and its letters a pixel apart in place of two; then with
   the least of both. A row still too long scrolls sideways, shows at each cut edge that it does (the kit's cue), and
   keeps its chosen tab in sight. Nothing is ever drawn smaller, and no tab is under the finger's size. */
import { CODEX_KINGDOM_CHIPS_V1, CODEX_RARITY_CHIPS_V1, type CodexListViewV1 } from '../compendium';
import { mountSideCue, tab, tabs } from '../ui';
import { GALLERY_WORDS } from './compendium-gallery';
import { el } from './dom';

/** How snug a row may be drawn: 0 as the kit draws it, up to this. */
export const TABS_SNUGGEST = 2;

const keyed = <E extends HTMLElement>(made: E, name: string, value: string): E => { made.setAttribute(name, value); return made; };
/** The two rows for a sifting. A tab carries `data-ck` or `data-cr` (`codexChipPressV1` reads a press of it); the
 *  screen hears the press. With `tight`, the letters stand a pixel apart. */
export function filterTabs(view: CodexListViewV1, words: (source: string) => string, tight = false): HTMLElement[] {
  return [
    tabs(words(GALLERY_WORDS.kinds), ...CODEX_KINGDOM_CHIPS_V1.map(([kind, text, mark]) => keyed(tab(words(text), { chosen: view.kingdom === kind, tight, ...(mark === null ? {} : { icon: mark }) }), 'data-ck', kind))),
    tabs(words(GALLERY_WORDS.rarities), ...CODEX_RARITY_CHIPS_V1.map(([floor, text]) => keyed(tab(words(text), { chosen: view.rarityFloor === floor, tight, ...(floor > 0 ? { rarity: floor } : {}) }), 'data-cr', String(floor)))),
  ];
}

export interface FilterTabsView {
  readonly el: HTMLElement;
  /** Shows the rows for a sifting; none for null. A row stays the element it was, scrolled sideways as it was. */
  show(view: CodexListViewV1 | null): void;
  /** Draws every tab again as it stands (another sheet came into use), the rows' places and the focus kept. */
  redraw(): void;
  dispose(): void;
}

export function filterTabsView(words: (source: string) => string): FilterTabsView {
  const host = el('div', { class: 'codex-tabs' });
  let drawn: CodexListViewV1 | null = null;
  let cues: Array<() => void> = [];
  /** The width the rows were last fitted to. */
  let fitted = -1;
  const rows = (): HTMLElement[] => [...host.children] as HTMLElement[];
  const snug = (row: HTMLElement): number => Number(row.dataset['fit'] ?? 0);
  const keyOf = (one: Element | null): string | null => (one instanceof HTMLElement && one.parentElement?.parentElement === host ? one.dataset['ck'] ?? one.dataset['cr'] ?? null : null);
  /** A row's tabs made again for a sifting, as snug as said: the row keeps its place sideways and the focus its tab. */
  const fill = (row: HTMLElement, r: number, view: CodexListViewV1, level: number): void => {
    const held = host.ownerDocument.activeElement;
    const key = held?.parentElement === row ? keyOf(held) : null;
    const at = row.scrollLeft;
    if (level === 0) delete row.dataset['fit']; else row.dataset['fit'] = String(level);
    row.replaceChildren(...filterTabs(view, words, level > 0)[r]!.children);
    row.scrollLeft = at;
    if (key !== null) ([...row.children] as HTMLElement[]).find((one) => keyOf(one) === key)?.focus({ preventScroll: true });
  };
  const whole = (row: HTMLElement): boolean => row.clientWidth === 0 || row.scrollWidth <= row.clientWidth + 1;
  /** The chosen tab of a row brought into sight, where the row is cut. */
  const reveal = (row: HTMLElement): void => {
    const chosen = row.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen === null) return;
    const [room, box] = [row.getBoundingClientRect(), chosen.getBoundingClientRect()];
    if (box.left < room.left) row.scrollLeft -= room.left - box.left;
    else if (box.right > room.right) row.scrollLeft += box.right - room.right;
  };
  /** Each row as loose as it stands whole on its line; the snuggest, and cut, where it never does. */
  const fit = (): void => {
    if (drawn === null) return;
    fitted = host.clientWidth;
    rows().forEach((row, r) => {
      if (snug(row) !== 0) fill(row, r, drawn!, 0);
      for (let level = 1; level <= TABS_SNUGGEST && !whole(row); level++) fill(row, r, drawn!, level);
      reveal(row);
    });
  };
  const view = host.ownerDocument.defaultView;
  const sized = view === null || view.ResizeObserver === undefined ? null : new view.ResizeObserver(() => { if (host.clientWidth !== fitted) fit(); });
  sized?.observe(host);
  const uncue = (): void => { for (const stop of cues.splice(0)) stop(); };
  return {
    el: host,
    show(next) {
      if (next === null) { uncue(); host.replaceChildren(); drawn = null; return; }
      if (drawn === null || host.childElementCount !== 2) {
        uncue();
        host.replaceChildren(...filterTabs(next, words));
        cues = rows().map(mountSideCue);
        drawn = next;
        fit();
        return;
      }
      // Only a row whose choice changed is made again.
      const was = drawn;
      drawn = next;
      rows().forEach((row, r) => {
        if (r === 0 ? was.kingdom === next.kingdom : was.rarityFloor === next.rarityFloor) return;
        fill(row, r, next, snug(row));
        reveal(row);
      });
    },
    redraw() {
      if (drawn === null) return;
      rows().forEach((row, r) => { fill(row, r, drawn!, snug(row)); });
      fit();
    },
    dispose() { uncue(); sized?.disconnect(); },
  };
}
