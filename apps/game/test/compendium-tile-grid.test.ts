// @vitest-environment jsdom
// The windowed grid of the Compendium's tiles: only the tiles in view (and the focused one) exist.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompendiumTileGrid, columnsFor, gridWindow } from '../src/compendium';

/* The measures every case here uses: rows 100 high, 10 apart (a pitch of 110), a view 400 high, one row of overscan.
   1,500 tiles in 2 columns are 750 rows: 750 * 100 + 749 * 10 = 82,490 high. In 5 columns, 300 rows: 32,990 high. */
const at = (count: number, columns: number, scrollTop: number, pinned: number | null = null) =>
  gridWindow({ count, columns, rowHeight: 100, gap: 10, scrollTop, viewHeight: 400, overscanRows: 1, pinned });

describe('gridWindow', () => {
  it('holds only the rows crossing the view, and one row of overscan each side, of 1,500 tiles in 2 columns', () => {
    // Top: rows 0 to 3 start above 400; one row below. 5 rows of 2.
    expect(at(1500, 2, 0)).toEqual({ first: 0, last: 10, totalHeight: 82_490, pinned: null });
    // Middle: 41,250 is the top of row 375 (row 374 ended at 41,240). Rows 375 to 378 start above 41,650. With overscan 374 to 379.
    expect(at(1500, 2, 41_250)).toEqual({ first: 748, last: 760, totalHeight: 82_490, pinned: null });
    // End: 82,090 + 400 is the whole height. Row 746 (82,060 to 82,160) is the first crossing; 745 is the overscan.
    expect(at(1500, 2, 82_090)).toEqual({ first: 1490, last: 1500, totalHeight: 82_490, pinned: null });
  });

  it('does the same in 5 columns', () => {
    expect(at(1500, 5, 0)).toEqual({ first: 0, last: 25, totalHeight: 32_990, pinned: null });
    // 16,500 is the top of row 150; rows 150 to 153 cross; with overscan 149 to 154.
    expect(at(1500, 5, 16_500)).toEqual({ first: 745, last: 775, totalHeight: 32_990, pinned: null });
    // 32,590 + 400 is the whole height. Row 296 (32,560 to 32,660) is the first crossing; 295 is the overscan.
    expect(at(1500, 5, 32_590)).toEqual({ first: 1475, last: 1500, totalHeight: 32_990, pinned: null });
  });

  it('counts a row that is only partly in view, and not one that only touches the view', () => {
    // 50 down: rows 0 to 4 cross (row 4 starts at 440, above 450); row 5 is the overscan.
    expect(at(1500, 2, 50)).toMatchObject({ first: 0, last: 12 });
    // 100 down the view starts in the gap under row 0: row 0 is overscan only, rows 1 to 4 cross, row 5 is overscan.
    expect(at(1500, 2, 100)).toMatchObject({ first: 0, last: 12 });
    // 210 down: row 1 ended at 210 and is overscan; rows 2 to 5 cross (row 5 starts at 550, above 610); row 6 is overscan.
    expect(at(1500, 2, 210)).toMatchObject({ first: 2, last: 14 });
  });

  it('ends at the count when the last row is not full, and is empty for no tiles', () => {
    expect(at(1499, 2, 82_090)).toEqual({ first: 1490, last: 1499, totalHeight: 82_490, pinned: null });
    // 1,501 tiles are 751 rows: 751 * 100 + 750 * 10.
    expect(at(1501, 2, 0).totalHeight).toBe(82_600);
    expect(at(1, 2, 0)).toEqual({ first: 0, last: 1, totalHeight: 100, pinned: null });
    expect(at(0, 2, 0)).toEqual({ first: 0, last: 0, totalHeight: 0, pinned: null });
  });

  it('reports a pinned tile that is out of the window, and not one inside it or past the count', () => {
    expect(at(1500, 2, 41_250, 3)).toEqual({ first: 748, last: 760, totalHeight: 82_490, pinned: 3 });
    expect(at(1500, 2, 41_250, 1499).pinned).toBe(1499);
    expect(at(1500, 2, 41_250, 748).pinned).toBeNull();
    expect(at(1500, 2, 41_250, 759).pinned).toBeNull();
    expect(at(1500, 2, 41_250, 760).pinned).toBe(760);
    expect(at(1500, 2, 41_250, 1500).pinned).toBeNull();
    expect(at(1500, 2, 41_250, -1).pinned).toBeNull();
  });

  it('holds only what crosses a view that lies partly off the grid', () => {
    // The grid starts 300 below the view's top: only its first 100 are in view. Row 0 crosses, row 1 is the overscan.
    expect(at(1500, 2, -300)).toMatchObject({ first: 0, last: 4 });
    // Far past the end nothing crosses: the overscan row alone.
    expect(at(1500, 2, 1_000_000)).toMatchObject({ first: 1498, last: 1500 });
  });
});

describe('columnsFor', () => {
  it('is as many tiles of the least width as fit with their gaps', () => {
    expect(columnsFor(346, 110, 8, 2)).toBe(3); // 3 * 110 + 2 * 8 = 346: exactly three
    expect(columnsFor(345, 110, 8, 2)).toBe(2); // one pixel short of three
    expect(columnsFor(590, 110, 8, 2)).toBe(5); // 5 * 110 + 4 * 8 = 582
    expect(columnsFor(1280, 110, 8, 2)).toBe(10); // 10 * 110 + 9 * 8 = 1,172; eleven need 1,290
  });

  it('is never fewer than the least asked for', () => {
    expect(columnsFor(200, 110, 8, 2)).toBe(2);
    expect(columnsFor(0, 110, 8, 2)).toBe(2);
    expect(columnsFor(Number.NaN, 110, 8, 2)).toBe(2);
    expect(columnsFor(500, 0, 0, 3)).toBe(3);
    expect(columnsFor(50, 110, 8, 1)).toBe(1);
  });
});

/* The page of the DOM cases. Frames are held until a test runs them. */
let frames: Array<() => void> = [];
const runFrames = (): void => { const due = frames; frames = []; for (const frame of due) frame(); };

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (callback: () => void): number => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', (handle: number): void => { frames[handle - 1] = () => {}; });
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

interface Page {
  scroller: HTMLDivElement;
  body: HTMLDivElement;
  grid: CompendiumTileGrid;
  measures: { columns: number; rowHeight: number; gap: number; tileWidth?: number; top?: number };
  made: number[];
  released: Array<[number, HTMLButtonElement]>;
  /** The indexes of the tiles in the document, in document order. */
  shown(): number[];
  tile(index: number): HTMLButtonElement | null;
  scrollTo(top: number): void;
}

function pageOf(count: number, columns = 2): Page {
  const scroller = document.createElement('div');
  const body = document.createElement('div');
  scroller.append(body);
  document.body.append(scroller);
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
  const measures: Page['measures'] = { columns, rowHeight: 100, gap: 10 };
  const made: number[] = [];
  const released: Array<[number, HTMLButtonElement]> = [];
  const grid = new CompendiumTileGrid(scroller, body, {
    overscanRows: 1,
    measure: () => measures,
    tileOf(index) {
      made.push(index);
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.textContent = `Species ${index}`;
      return tile;
    },
    release(index, tile) { released.push([index, tile]); },
  });
  grid.setCount(count);
  const tiles = (): HTMLButtonElement[] => [...body.querySelectorAll<HTMLButtonElement>('button')];
  return {
    scroller, body, grid, measures, made, released,
    shown: () => tiles().map((tile) => Number(tile.dataset['gridIndex'])),
    tile: (index) => body.querySelector<HTMLButtonElement>(`button[data-grid-index="${index}"]`),
    scrollTo(top) { scroller.scrollTop = top; scroller.dispatchEvent(new Event('scroll')); runFrames(); },
  };
}

const range = (first: number, last: number): number[] => Array.from({ length: last - first }, (_, i) => first + i);

describe('the Compendium tile grid', () => {
  it('never holds more than the rows in view and their overscan, of 1,500 tiles, after any scroll', () => {
    for (const columns of [2, 5]) {
      const page = pageOf(1500, columns);
      // At most 5 rows cross a view of 400 at a pitch of 110; one row of overscan each side.
      const most = (5 + 2 * 1) * columns;
      expect(page.body.style.height).toBe(columns === 2 ? '82490px' : '32990px');
      expect(page.shown()).toEqual(range(0, 5 * columns));
      for (const top of [50, 5000, 41_250, 123, 82_090, 16_500, 9_999_999, 0]) {
        page.scrollTo(top);
        expect(page.shown().length, `${columns} columns at ${top}`).toBeLessThanOrEqual(most);
        expect(page.shown().length, `${columns} columns at ${top}`).toBeGreaterThan(0);
      }
      page.scrollTo(columns === 2 ? 41_250 : 16_500);
      expect(page.shown()).toEqual(columns === 2 ? range(748, 760) : range(745, 775));
      page.grid.dispose();
    }
  });

  it('places each tile by its row and column, in the body', () => {
    const page = pageOf(1500, 2);
    page.scrollTo(41_250);
    const [left, right] = [page.tile(750)!, page.tile(751)!];
    expect(left.parentElement).toBe(page.body);
    expect([left.style.position, left.style.top, right.style.top]).toEqual(['absolute', '41250px', '41250px']);
    // Two columns 10 apart: each half of what the gap leaves, the second one column and one gap along.
    // (The test page writes a division by 2 as a product by 0.5.)
    expect([left.style.left, left.style.width]).toEqual(['calc(0 * (100% + 10px))', 'calc(0.5 * (100% - 10px))']);
    expect([right.style.left, right.style.width]).toEqual(['calc(0.5 * (100% + 10px))', 'calc(0.5 * (100% - 10px))']);
    expect(left.style.height).toBe('100px');
    // A width told in pixels is used as it is.
    page.measures.tileWidth = 120;
    page.grid.refresh();
    expect([page.tile(751)!.style.left, page.tile(751)!.style.width]).toEqual(['130px', '120px']);
    page.grid.dispose();
  });

  it('gives back each tile that leaves, once, and all of them at the end', () => {
    const page = pageOf(1500, 2);
    const first = page.tile(0)!;
    page.scrollTo(41_250);
    // The ten of the top are gone; the twelve of the middle are held.
    expect(page.released.map(([index]) => index)).toEqual(range(0, 10));
    expect(page.released[0]![1]).toBe(first);
    expect(first.isConnected).toBe(false);
    page.scrollTo(41_360); // one row on: row 374 leaves, row 380 comes
    expect(page.released.map(([index]) => index)).toEqual([...range(0, 10), 748, 749]);
    expect(page.made).toEqual([...range(0, 10), ...range(748, 760), 760, 761]);
    page.grid.dispose();
    expect(page.released.map(([index]) => index).sort((a, b) => a - b)).toEqual([...page.made].sort((a, b) => a - b));
    expect(page.shown()).toEqual([]);
  });

  it('keeps the focused tile through a scroll away and back', () => {
    const page = pageOf(1500, 2);
    const tile = page.tile(3)!;
    tile.focus();
    page.scrollTo(41_250);
    expect(page.shown()).toEqual([3, ...range(748, 760)]);
    expect(tile.isConnected).toBe(true);
    expect(document.activeElement).toBe(tile);
    expect(tile.style.top).toBe('110px');
    expect(page.released.map(([index]) => index)).not.toContain(3);
    page.scrollTo(0);
    expect(page.shown()).toEqual(range(0, 10));
    expect(page.tile(3)).toBe(tile);
    expect(document.activeElement).toBe(tile);
    expect(page.made.filter((index) => index === 3)).toEqual([3]);
    page.grid.dispose();
  });

  it('lets go of the pinned tile once focus has left the grid', async () => {
    const page = pageOf(1500, 2);
    const outside = document.createElement('button');
    document.body.append(outside);
    page.tile(3)!.focus();
    page.scrollTo(41_250);
    expect(page.shown()).toContain(3);
    outside.focus();
    await Promise.resolve();
    runFrames();
    expect(page.shown()).toEqual(range(748, 760));
    page.grid.dispose();
  });

  it('refresh draws the tiles in view again, with focus on the same index and the scroll where it was', () => {
    const page = pageOf(1500, 2);
    page.scrollTo(41_250);
    const before = page.tile(751)!;
    before.focus();
    page.made.length = 0;
    page.grid.refresh();
    const after = page.tile(751)!;
    expect(after).not.toBe(before);
    expect(before.isConnected).toBe(false);
    expect(document.activeElement).toBe(after);
    expect(page.made).toEqual(range(748, 760));
    expect(page.released.filter(([, tile]) => tile === before).map(([index]) => index)).toEqual([751]);
    expect(page.scroller.scrollTop).toBe(41_250);
    expect(page.shown()).toEqual(range(748, 760));
    // A focused tile out of view is drawn again too, and keeps focus.
    page.tile(751)!.focus();
    page.scrollTo(0);
    page.grid.refresh();
    expect(page.shown()).toEqual([...range(0, 10), 751]);
    expect(document.activeElement).toBe(page.tile(751));
    // Focus that was not in the grid is not taken.
    (document.activeElement as HTMLElement).blur();
    page.grid.refresh();
    expect(document.activeElement).toBe(document.body);
    page.grid.dispose();
  });

  it('capture then restore returns to the same first tile, the same place in its row, and the same focus', async () => {
    const page = pageOf(1500, 2);
    page.scrollTo(41_300); // 50 into row 375, whose first tile is 750
    page.tile(751)!.focus();
    const firstShown = page.shown()[0];
    const state = page.grid.capture();
    expect(state).toEqual({ anchor: 750, offset: 50, scrollTop: 41_300, focused: 751 });
    (document.activeElement as HTMLElement).blur();
    await Promise.resolve(); // focus has left the grid: its tile is let go
    page.scrollTo(0);
    expect(page.shown()).toEqual(range(0, 10));
    page.grid.restore(state);
    expect(page.scroller.scrollTop).toBe(41_300);
    expect(page.shown()[0]).toBe(firstShown);
    expect(page.grid.capture()).toEqual(state);
    expect(document.activeElement).toBe(page.tile(751));
    page.grid.dispose();

    // In another grid of 5 columns the same tile leads: tile 750 is in row 150, at 16,500.
    const wide = pageOf(1500, 5);
    wide.grid.restore(state);
    expect(wide.scroller.scrollTop).toBe(16_550);
    expect(wide.grid.capture()).toMatchObject({ anchor: 750, offset: 50 });
    expect(document.activeElement).toBe(wide.tile(751));
    // What is not a captured state changes nothing.
    wide.grid.restore(null);
    wide.grid.restore({ anchor: 'x' });
    expect(wide.scroller.scrollTop).toBe(16_550);
    wide.grid.dispose();
  });

  it('keeps the first tile in view when the measures change under it', () => {
    const page = pageOf(1500, 2);
    page.scrollTo(41_300);
    page.measures.columns = 5; // the gallery grew wider
    page.grid.refresh();
    expect(page.scroller.scrollTop).toBe(16_550);
    expect(page.body.style.height).toBe('32990px');
    // 16,550 is 50 into row 150: rows 150 to 154 cross (row 154 starts at 16,940, above 16,950); with overscan 149 to 155.
    expect(page.shown()).toEqual(range(745, 780));
    page.grid.dispose();
  });

  it('tells a reader each tile\'s place in words, as the list does, and claims no list semantics for a button', () => {
    const page = pageOf(1500, 2);
    const other = pageOf(3, 2);
    const first = page.tile(0)!;
    const description = document.getElementById(first.getAttribute('aria-describedby')!)!;
    expect(description.textContent).toBe('Item 1 of 1500');
    expect(description.hasAttribute('data-l10n-skip')).toBe(true);
    expect([description.style.position, description.style.width, description.style.overflow]).toEqual(['absolute', '1px', 'hidden']);
    expect(description.hasAttribute('aria-hidden')).toBe(false);
    expect([first.getAttribute('role'), first.hasAttribute('aria-setsize'), first.hasAttribute('aria-posinset'), page.body.getAttribute('role')])
      .toEqual([null, false, false, null]);
    expect(document.getElementById(other.tile(2)!.getAttribute('aria-describedby')!)!.textContent).toBe('Item 3 of 3');
    expect(other.tile(0)!.getAttribute('aria-describedby')).not.toBe(first.getAttribute('aria-describedby'));
    // Each id is one element's.
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The descriptions leave with their tiles.
    page.scrollTo(41_250);
    expect(description.isConnected).toBe(false);
    expect(page.body.querySelectorAll('span').length).toBe(page.shown().length);
    page.grid.dispose();
    other.grid.dispose();
    expect(document.querySelectorAll('span').length).toBe(0);
  });

  it('setCount holds the tiles still in the count, says the new count, and drops the rest', () => {
    const page = pageOf(1500, 2);
    const first = page.tile(0)!;
    page.tile(7)!.focus();
    page.grid.setCount(6);
    expect(page.shown()).toEqual(range(0, 6));
    expect(page.tile(0)).toBe(first);
    expect(document.getElementById(first.getAttribute('aria-describedby')!)!.textContent).toBe('Item 1 of 6');
    expect(page.body.style.height).toBe('320px'); // 3 rows and 2 gaps
    expect(page.released.map(([index]) => index)).toEqual([6, 7, 8, 9]);
    page.grid.setCount(0);
    expect(page.shown()).toEqual([]);
    expect(page.body.style.height).toBe('0px');
    page.grid.dispose();
  });

  it('refresh with a count makes each tile of the new count once, and keeps the focus only on a tile that is still one', () => {
    const page = pageOf(1500, 2);
    page.tile(7)!.focus();
    page.made.length = 0;
    page.grid.refresh(8);
    expect([page.made, page.shown(), document.activeElement === page.tile(7), page.body.style.height]).toEqual([range(0, 8), range(0, 8), true, '430px']);
    expect(document.getElementById(page.tile(7)!.getAttribute('aria-describedby')!)!.textContent).toBe('Item 8 of 8');
    page.made.length = 0;
    page.grid.refresh(6);
    expect([page.made, page.shown(), document.activeElement === document.body]).toEqual([range(0, 6), range(0, 6), true]);
    page.grid.dispose();
  });

  it('focusIndex gives a tile the focus where the view is, holding it when it is out of view', () => {
    const page = pageOf(1500, 2);
    expect([page.grid.focusIndex(900), page.shown(), document.activeElement === page.tile(900), page.scroller.scrollTop]).toEqual([true, [...range(0, 10), 900], true, 0]);
    expect([page.grid.focusIndex(2), page.shown(), document.activeElement === page.tile(2)]).toEqual([true, range(0, 10), true]);
    expect([page.grid.focusIndex(1500), page.grid.focusIndex(-1), document.activeElement === page.tile(2)]).toEqual([false, false, true]);
    page.grid.dispose();
  });

  it('answers a burst of scrolls in one frame, and not before it', () => {
    const page = pageOf(1500, 2);
    for (const top of [1000, 20_000, 41_250]) { page.scroller.scrollTop = top; page.scroller.dispatchEvent(new Event('scroll')); }
    expect(frames.length).toBe(1);
    expect(page.shown()).toEqual(range(0, 10));
    runFrames();
    expect(page.shown()).toEqual(range(748, 760));
    expect(page.made).toEqual([...range(0, 10), ...range(748, 760)]);
    // After the end nothing is listened to, and a frame already asked for does nothing.
    page.scroller.scrollTop = 0;
    page.scroller.dispatchEvent(new Event('scroll'));
    page.grid.dispose();
    runFrames();
    page.scroller.dispatchEvent(new Event('scroll'));
    runFrames();
    expect(page.shown()).toEqual([]);
  });

  it('scrollToIndex brings a tile\'s row into view by the least scroll', () => {
    const page = pageOf(1500, 2);
    page.grid.scrollToIndex(1499); // row 749 ends at 82,490: the view's end is put there
    expect(page.scroller.scrollTop).toBe(82_090);
    expect(page.tile(1499)).not.toBeNull();
    page.grid.scrollToIndex(1494); // row 747 (82,170 to 82,270) is in view already
    expect(page.scroller.scrollTop).toBe(82_090);
    page.grid.scrollToIndex(700); // row 350 starts at 38,500, above the view: its top is put at the view's top
    expect(page.scroller.scrollTop).toBe(38_500);
    expect(page.tile(700)).not.toBeNull();
    page.grid.scrollToIndex(5000); // not a tile
    expect(page.scroller.scrollTop).toBe(38_500);
    page.grid.dispose();
  });

  it('counts the view from where the body lies in the scroller', () => {
    const page = pageOf(0, 2);
    // 300 of other parts lie above the grid in the same scroller.
    page.measures.top = 300;
    page.grid.setCount(1500);
    expect(page.shown()).toEqual(range(0, 4)); // 100 of the grid in view: row 0, and row 1 as overscan
    page.scrollTo(41_550); // the grid's 41,250
    expect(page.shown()).toEqual(range(748, 760));
    expect(page.grid.capture()).toEqual({ anchor: 750, offset: 0, scrollTop: 41_550, focused: null });
    page.grid.scrollToIndex(0);
    expect(page.scroller.scrollTop).toBe(300);
    page.grid.dispose();
  });

  it('measures again when the scroller changes size', () => {
    const watched: Array<{ target: Element; tell: () => void }> = [];
    let disconnected = 0;
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly listener: () => void) {}
      observe(target: Element): void { watched.push({ target, tell: this.listener }); }
      disconnect(): void { disconnected++; }
    });
    const page = pageOf(1500, 2);
    expect(watched.map(({ target }) => target)).toEqual([page.scroller]);
    page.measures.columns = 5;
    watched[0]!.tell();
    expect(page.shown()).toEqual(range(0, 10)); // not before its frame
    runFrames();
    expect(page.shown()).toEqual(range(0, 25));
    page.grid.dispose();
    expect(disconnected).toBe(1);
  });

  it('refuses a tile that is not a native button', () => {
    const scroller = document.createElement('div');
    const body = scroller.appendChild(document.createElement('div'));
    document.body.append(scroller);
    const grid = new CompendiumTileGrid(scroller, body, {
      measure: () => ({ columns: 2, rowHeight: 100, gap: 10 }),
      tileOf: () => document.createElement('div') as unknown as HTMLButtonElement,
    });
    expect(() => grid.setCount(4)).toThrow('Compendium tiles must be native type=button controls');
  });
});
