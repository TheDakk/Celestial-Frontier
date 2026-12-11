import { createFrameCoalescer, hideVisually } from '../ui';

/* The Compendium's gallery: a grid of tiles of one height, of which only those in view exist. Each tile is placed
   absolutely in a body as tall as the whole grid, so a tile that is not there keeps its place. The focused tile
   stays in the document wherever the view goes, alone, without the rows between it and the view. A scroll is
   answered once a frame. A reader is told each tile's place in words, as the list of rows tells it. */

export interface GridWindowInput {
  readonly count: number;
  readonly columns: number;
  readonly rowHeight: number;
  readonly gap: number;
  /** Where the view starts, counted from the grid's top: under 0 when the grid starts lower than the view does. */
  readonly scrollTop: number;
  readonly viewHeight: number;
  readonly overscanRows: number;
  /** The tile that must stay whatever the view: the focused one. */
  readonly pinned: number | null;
}

export interface GridWindow {
  /** The first tile held. */
  readonly first: number;
  /** One past the last tile held. */
  readonly last: number;
  readonly totalHeight: number;
  /** The pinned tile when it is a tile and lies outside `first` to `last`: it is held as well, alone. */
  readonly pinned: number | null;
}

/** The tiles a view holds: the rows that cross it, and `overscanRows` whole rows before and after them. */
export function gridWindow(input: GridWindowInput): GridWindow {
  const columns = Math.max(1, Math.floor(input.columns) || 1);
  const count = Math.max(0, Math.floor(input.count) || 0);
  const rows = Math.ceil(count / columns);
  const pitch = input.rowHeight + input.gap;
  const totalHeight = rows === 0 ? 0 : rows * input.rowHeight + (rows - 1) * input.gap;
  if (rows === 0 || !(pitch > 0)) return { first: 0, last: 0, totalHeight, pinned: null };
  const overscan = Math.max(0, Math.floor(input.overscanRows) || 0);
  const within = (row: number, least: number): number => Math.min(rows, Math.max(least, row));
  // Row r lies from r * pitch to r * pitch + rowHeight: the first whose end is past the view's start, and one past
  // the last whose start is before the view's end.
  const crossFirst = within(Math.floor((input.scrollTop + input.gap) / pitch), 0);
  const crossLast = within(Math.ceil((input.scrollTop + Math.max(0, input.viewHeight)) / pitch), crossFirst);
  const first = Math.max(0, crossFirst - overscan) * columns;
  const last = Math.min(count, Math.min(rows, crossLast + overscan) * columns);
  const pin = input.pinned;
  const pinned = pin !== null && Number.isInteger(pin) && pin >= 0 && pin < count && (pin < first || pin >= last) ? pin : null;
  return { first, last, totalHeight, pinned };
}

/** How many tiles of at least `tileLeast` fit side by side in `width` with `gap` between them; never under `atLeast`. */
export function columnsFor(width: number, tileLeast: number, gap: number, atLeast: number): number {
  const fit = Math.floor((width + gap) / (tileLeast + gap));
  return Number.isFinite(fit) ? Math.max(atLeast, fit) : atLeast;
}

/** The grid's measures now, in CSS pixels. */
export interface TileGridMeasure {
  readonly columns: number;
  readonly rowHeight: number;
  readonly gap: number;
  /** A tile's width. Without it the columns share the body's width evenly. */
  readonly tileWidth?: number;
  /** How far below the top of the scroller's contents the body starts, when other parts lie above it. */
  readonly top?: number;
}

export interface TileGridOptions {
  /** The tile of an index: a native button, made new at each call. */
  tileOf(index: number): HTMLButtonElement;
  /** Told of each tile as it leaves the document: its pictures and skins can be let go. */
  release?(index: number, tile: HTMLButtonElement): void;
  measure(): TileGridMeasure;
  /** Whole rows held before and after the view. 2 without it. */
  readonly overscanRows?: number;
}

/** Where a grid was: the first tile of the row at the view's top, how far into that row, and the focused tile. */
export interface TileGridState {
  readonly anchor: number;
  readonly offset: number;
  readonly scrollTop: number;
  readonly focused: number | null;
}

const isState = (state: unknown): state is TileGridState => {
  const s = state as Partial<TileGridState> | null;
  return typeof s === 'object' && s !== null && Number.isFinite(s.anchor) && Number.isFinite(s.offset) && Number.isFinite(s.scrollTop)
    && (s.focused === null || Number.isInteger(s.focused));
};

interface Live { readonly tile: HTMLButtonElement; readonly place: HTMLSpanElement }

let nextGrid = 0;
function placePrefix(): string {
  let prefix = '';
  do prefix = `compendium-tile-position-${++nextGrid}`; while (document.querySelector(`[id^="${prefix}-"]`));
  return prefix;
}

export class CompendiumTileGrid {
  private readonly live = new Map<number, Live>();
  private readonly prefix = placePrefix();
  private readonly overscan: number;
  private readonly frame: { request(): void; cancel(): void };
  private readonly observer: { disconnect(): void } | null;
  private count = 0;
  private focused: number | null = null;
  /** The measures of the last drawing: what a change of measures is told from. */
  private drawn: { columns: number; pitch: number } | null = null;
  private disposed = false;

  constructor(private readonly scroller: HTMLElement, private readonly body: HTMLElement, private readonly opts: TileGridOptions) {
    this.overscan = opts.overscanRows ?? 2;
    this.frame = typeof requestAnimationFrame === 'function'
      ? createFrameCoalescer((run) => requestAnimationFrame(run), (handle) => cancelAnimationFrame(handle), () => this.render())
      : { request: () => this.render(), cancel: () => {} };
    body.style.position = 'relative';
    scroller.addEventListener('scroll', this.onScroll, { passive: true });
    body.addEventListener('focusin', this.onFocusIn);
    body.addEventListener('focusout', this.onFocusOut);
    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.frame.request());
    (this.observer as ResizeObserver | null)?.observe(scroller);
  }

  /** How many tiles there are. Tiles held stay as they are: `refresh` draws them again when what they show changed. */
  setCount(n: number): void {
    this.count = Math.max(0, Math.floor(n) || 0);
    this.render();
    for (const [index, { place }] of this.live) place.textContent = this.placeWords(index);
  }

  /** Draws the tiles in view again, each made new, with focus on the tile of the index that had it. With `count`,
   *  that is how many tiles there are from now on: the tiles are made once, for the new count. */
  refresh(count?: number): void {
    if (this.disposed) return;
    if (count !== undefined) this.count = Math.max(0, Math.floor(count) || 0);
    const focused = this.focusedNow();
    this.focused = focused !== null && focused < this.count ? focused : null;
    for (const index of this.held()) this.drop(index);
    this.render();
    if (this.focused !== null) this.live.get(this.focused)?.tile.focus({ preventScroll: true });
  }

  /** Gives the focus to tile `i`, wherever the view is, without scrolling: out of view it is held as the focused
   *  tile is. False when `i` is no tile. */
  focusIndex(i: number): boolean {
    if (this.disposed || !Number.isInteger(i) || i < 0 || i >= this.count) return false;
    this.focused = i;
    this.render();
    this.live.get(i)?.tile.focus({ preventScroll: true });
    return this.focusedNow() === i;
  }

  /** Scrolls, by the least that does it, until the row of tile `i` is in view. */
  scrollToIndex(i: number): void {
    if (this.disposed || !Number.isInteger(i) || i < 0 || i >= this.count) return;
    const m = this.opts.measure();
    const top = Math.floor(i / Math.max(1, m.columns)) * (m.rowHeight + m.gap);
    const view = this.viewHeight();
    const at = this.scroller.scrollTop - (m.top ?? 0);
    if (top < at) this.scroller.scrollTop = top + (m.top ?? 0);
    else if (top + m.rowHeight > at + view) this.scroller.scrollTop = top + m.rowHeight - view + (m.top ?? 0);
    this.render();
  }

  /** Where the grid is, to come back to after the view was another's. */
  capture(): unknown {
    const m = this.opts.measure();
    const state: TileGridState = { ...this.anchorOf(m.columns, m.rowHeight + m.gap, m.top ?? 0), scrollTop: this.scroller.scrollTop, focused: this.focusedNow() };
    return state;
  }

  /** Back to a captured place: the same first tile, whatever the columns are now, and the same focused tile. */
  restore(state: unknown): void {
    if (this.disposed || !isState(state)) return;
    const m = this.opts.measure();
    this.body.style.height = `${this.windowAt(m, 0).totalHeight}px`;
    this.scroller.scrollTop = state.anchor >= 0 && state.anchor < this.count
      ? Math.max(0, this.topOf(state.anchor, m.columns, m.rowHeight + m.gap) + state.offset + (m.top ?? 0))
      : state.scrollTop;
    this.drawn = null;
    this.focused = state.focused !== null && state.focused >= 0 && state.focused < this.count ? state.focused : null;
    this.render();
    if (this.focused !== null) this.live.get(this.focused)?.tile.focus({ preventScroll: true });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.frame.cancel();
    this.scroller.removeEventListener('scroll', this.onScroll);
    this.body.removeEventListener('focusin', this.onFocusIn);
    this.body.removeEventListener('focusout', this.onFocusOut);
    this.observer?.disconnect();
    for (const index of this.held()) this.drop(index);
  }

  private readonly onScroll = (): void => this.frame.request();

  private readonly onFocusIn = (): void => {
    const focused = this.focusedNow();
    if (focused !== null) this.focused = focused;
  };

  private readonly onFocusOut = (): void => {
    queueMicrotask(() => {
      if (this.disposed || this.body.contains(document.activeElement)) return;
      this.focused = null;
      this.frame.request();
    });
  };

  /** The index of the tile that has focus now, if one of this grid's has. */
  private focusedNow(): number | null {
    const active = document.activeElement instanceof Element ? document.activeElement.closest<HTMLElement>('[data-grid-index]') : null;
    if (active === null || !this.body.contains(active)) return null;
    const index = Number(active.dataset['gridIndex']);
    return this.live.get(index)?.tile === active ? index : null;
  }

  private held(): number[] {
    return [...this.live.keys()].sort((a, b) => a - b);
  }

  private placeWords(index: number): string {
    return `Item ${index + 1} of ${this.count}`;
  }

  private viewHeight(): number {
    return this.scroller.clientHeight || this.scroller.getBoundingClientRect().height || 480;
  }

  private topOf(index: number, columns: number, pitch: number): number {
    return Math.floor(index / Math.max(1, columns)) * pitch;
  }

  /** The first tile of the row at the view's top, and how far the view's top is into that row. */
  private anchorOf(columns: number, pitch: number, top: number): { anchor: number; offset: number } {
    const cols = Math.max(1, columns);
    const at = this.scroller.scrollTop - top;
    const rows = Math.ceil(this.count / cols);
    const row = rows === 0 || !(pitch > 0) ? 0 : Math.min(rows - 1, Math.max(0, Math.floor(at / pitch)));
    return { anchor: row * cols, offset: at - row * pitch };
  }

  private windowAt(m: TileGridMeasure, scrollTop: number): GridWindow {
    return gridWindow({
      count: this.count, columns: m.columns, rowHeight: m.rowHeight, gap: m.gap, scrollTop,
      viewHeight: this.viewHeight(), overscanRows: this.overscan, pinned: this.focused,
    });
  }

  private drop(index: number): void {
    const held = this.live.get(index);
    if (held === undefined) return;
    this.live.delete(index);
    held.tile.remove();
    held.place.remove();
    this.opts.release?.(index, held.tile);
  }

  private mount(index: number): void {
    const tile = this.opts.tileOf(index);
    if (!(tile instanceof HTMLButtonElement) || tile.type !== 'button') throw new Error('Compendium tiles must be native type=button controls');
    tile.dataset['gridIndex'] = String(index);
    const place = document.createElement('span');
    place.id = `${this.prefix}-${index + 1}`;
    hideVisually(place);
    // A line composed with two counts: data, like every other such line.
    place.dataset['l10nSkip'] = '';
    place.textContent = this.placeWords(index);
    // What the tile's maker already says of it is kept, its place said after.
    tile.setAttribute('aria-describedby', [tile.getAttribute('aria-describedby'), place.id].filter(Boolean).join(' '));
    tile.style.position = 'absolute';
    // In the document in the order of the grid, so Tab walks it in that order.
    let next: number | null = null;
    for (const other of this.live.keys()) if (other > index && (next === null || other < next)) next = other;
    this.body.insertBefore(tile, next === null ? null : this.live.get(next)!.tile);
    tile.after(place);
    this.live.set(index, { tile, place });
  }

  private render(): void {
    if (this.disposed) return;
    const m = this.opts.measure();
    const columns = Math.max(1, Math.floor(m.columns) || 1);
    const pitch = m.rowHeight + m.gap;
    const top = m.top ?? 0;
    // Other columns or another row height: the tile that led the view leads it still.
    const moved = this.drawn !== null && (this.drawn.columns !== columns || this.drawn.pitch !== pitch)
      ? this.anchorOf(this.drawn.columns, this.drawn.pitch, top) : null;
    this.drawn = { columns, pitch };
    this.body.style.height = `${this.windowAt(m, 0).totalHeight}px`;
    if (moved !== null && moved.anchor < this.count)
      this.scroller.scrollTop = Math.max(0, this.topOf(moved.anchor, columns, pitch) + moved.offset + top);
    const window = this.windowAt(m, this.scroller.scrollTop - top);
    const wanted = (index: number): boolean => (index >= window.first && index < window.last) || index === window.pinned;
    for (const index of this.held()) if (!wanted(index)) this.drop(index);
    for (let index = window.first; index < window.last; index++) if (!this.live.has(index)) this.mount(index);
    if (window.pinned !== null && !this.live.has(window.pinned)) this.mount(window.pinned);
    const width = m.tileWidth;
    for (const [index, { tile }] of this.live) {
      const column = index % columns;
      tile.style.top = `${this.topOf(index, columns, pitch)}px`;
      tile.style.height = `${m.rowHeight}px`;
      tile.style.left = width === undefined ? `calc(${column} * (100% + ${m.gap}px) / ${columns})` : `${column * (width + m.gap)}px`;
      tile.style.width = width === undefined ? `calc((100% - ${(columns - 1) * m.gap}px) / ${columns})` : `${width}px`;
    }
  }
}
