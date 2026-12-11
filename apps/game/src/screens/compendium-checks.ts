/* What the layout check holds the Compendium's gallery and card to, in a browser: each rule answers what is wrong
   in words, or null. They are asked as the sheet opens, and again with each scroll area at its middle and its foot.
   Never part of what a player sees. */
import { TEXT_SIZE_PX } from '../ui';

const within = (inner: DOMRect, outer: DOMRect, by = 0.6): boolean =>
  inner.left >= outer.left - by && inner.right <= outer.right + by && inner.top >= outer.top - by && inner.bottom <= outer.bottom + by;
const named = (control: Element): string => control.getAttribute('aria-label') ?? control.textContent ?? control.className;

/** Whether the eye can tell that a control holds the keyboard's focus: the game's outline, or the kit's skin of that hold. */
function holdSeen(control: HTMLElement, view: Window): boolean {
  const before = control.ownerDocument.activeElement;
  control.focus({ preventScroll: true });
  const style = view.getComputedStyle(control);
  const skin = control.querySelector<HTMLElement>(':scope > canvas.kit-skin[data-when="focus"]');
  const seen = (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) || (skin !== null && view.getComputedStyle(skin).display !== 'none');
  if (before !== null && before !== control && 'focus' in before) (before as HTMLElement).focus({ preventScroll: true }); else if (before !== control) control.blur();
  return seen;
}

/** Whether a row of tabs draws its cue at an edge: the generated box held at that edge. */
function cueDrawn(row: HTMLElement, edge: '::before' | '::after', view: Window): boolean {
  const cue = view.getComputedStyle(row, edge);
  return cue.content !== 'none' && cue.display !== 'none' && cue.position === 'sticky' && Number.parseFloat(cue.width) > 0 && cue.backgroundImage !== 'none';
}

/** The widest a view may be asked to hold the five kinds of tab on one row, in art pixels: a phone 360 CSS pixels
 *  wide whose art pixel is one CSS pixel (pixel ratios 1, 2 and 3), and one of 390 at a ratio of 2.625. */
const KINDS_FIT_FROM = 341;

/**
 * The rows of the filter's tabs, in the gallery and in the list: a row cut at an edge shows it there, and one that is
 * not shows nothing; and in English at the default text, on a view with room for them (`KINDS_FIT_FROM`), the five
 * kinds stand whole on their one row. (A phone 360 wide at a pixel ratio of 2.625 has 315 art pixels across, less
 * than the five need at their snuggest: there the row is cut, and shows it.)
 */
export function tabsArrangement(root: HTMLElement, locale: string): string | null {
  const view = root.ownerDocument.defaultView!;
  const style = view.getComputedStyle(root.ownerDocument.documentElement);
  for (const row of root.querySelectorAll<HTMLElement>('.kit-tabs')) {
    if (typeof row.checkVisibility !== 'function' || !row.checkVisibility()) continue;
    const past = { left: row.scrollLeft, right: row.scrollWidth - row.clientWidth - row.scrollLeft };
    for (const [side, edge] of [['left', '::before'], ['right', '::after']] as const) {
      const [cut, drawn] = [past[side] > 1, cueDrawn(row, edge, view)];
      if (cut && !drawn) return `a row of tabs is cut at its ${side} edge and nothing shows that it scrolls: ${named(row)}`;
      if (!cut && drawn) return `a row of tabs shows at its ${side} edge that it scrolls, with nothing past it: ${named(row)}`;
    }
    const room = view.innerWidth / (parseFloat(style.getPropertyValue('--kit-px')) || 1);
    if (locale === 'en' && parseFloat(style.fontSize) <= TEXT_SIZE_PX[''] && room >= KINDS_FIT_FROM && row.querySelector('[data-ck]') !== null && past.left + past.right > 1) {
      return `the kinds of tab do not stand whole on their row: ${Math.round(row.scrollWidth)} px of tabs in a row of ${Math.round(row.clientWidth)}`;
    }
  }
  return null;
}

/** The rarest find's line beside the list key: never squeezed to nothing, never cut, and beside the key on two lines
 *  at most (longer, it stands under the key). */
function rarestWrong(gallery: HTMLElement): string | null {
  const line = gallery.querySelector<HTMLElement>('.codex-gallery-rarest');
  const key = gallery.querySelector<HTMLElement>('[data-gallery="list"]');
  if (line === null || key === null || !key.checkVisibility()) return null;
  const [box, keyBox, room] = [line.getBoundingClientRect(), key.getBoundingClientRect(), line.parentElement!.getBoundingClientRect()];
  if (box.width < 2 || box.height < 2) return `the rarest line is squeezed to nothing: ${Math.round(box.width)} by ${Math.round(box.height)} px`;
  const words = [...line.querySelectorAll('canvas')].map((word) => word.getBoundingClientRect());
  if (words.some((word) => word.left < box.left - 0.6 || word.right > box.right + 0.6) || line.scrollWidth > line.clientWidth + 1 || box.right > room.right + 0.6) return 'the rarest line is cut: its words run past its box';
  const lines = new Set(words.map((word) => Math.round(word.top))).size;
  const beside = box.top < keyBox.bottom - 1 && box.left >= keyBox.right - 1;
  return beside && lines > 2 ? `the rarest line stands on ${lines} lines beside the list key: past two it goes under the key` : null;
}

/** The box of a specimen as drawn (its canvas is the whole room it was given; the specimen stands on the room's
 *  bottom middle), and what is wrong with how it is drawn: each picture pixel on one whole art pixel, hard-edged. */
function specimenDrawn(art: HTMLCanvasElement, view: Window): { box: { left: number; right: number; top: number; bottom: number } | null; wrong: string | null } {
  const [room, px] = [art.getBoundingClientRect(), parseFloat(view.getComputedStyle(art.ownerDocument.documentElement).getPropertyValue('--kit-px'))];
  if (art.width === 0 || room.width === 0) return { box: null, wrong: null };
  const each = room.width / art.width;
  if (!(px > 0) || Math.abs(each / px - 1) > 0.02 || Math.abs(room.height / art.height / px - 1) > 0.02) return { box: null, wrong: `a picture pixel of it is drawn on ${(each / px).toFixed(2)} art pixels, not on one` };
  if (view.getComputedStyle(art).imageRendering !== 'pixelated') return { box: null, wrong: 'it is drawn smoothed' };
  const [wide, high] = [Math.min(Number(art.dataset['wide']) || 0, art.width) * each, Math.min(Number(art.dataset['high']) || 0, art.height) * each];
  const middle = room.left + room.width / 2;
  return { box: { left: middle - wide / 2, right: middle + wide / 2, top: room.bottom - high, bottom: room.bottom }, wrong: null };
}
const outside = (inner: { left: number; right: number; top: number; bottom: number }, outer: DOMRect): boolean =>
  inner.left < outer.left - 0.6 || inner.right > outer.right + 0.6 || inner.top < outer.top - 0.6 || inner.bottom > outer.bottom + 0.6;

/**
 * The specimens and what stands about them, in the gallery and on the card: the window's specimen whole inside its
 * window, under the window's nameplate and clear of it; a tile's specimen whole inside its tile's room for it; each at a whole scale,
 * hard-edged; the dot of a page not yet opened clear of the tile's name; and the list key drawn.
 */
export function specimenArrangement(root: HTMLElement): string | null {
  const view = root.ownerDocument.defaultView!;
  const seen = (one: Element | null): one is HTMLElement => one instanceof view.HTMLElement && typeof one.checkVisibility === 'function' && one.checkVisibility();
  for (const frame of root.querySelectorAll<HTMLElement>('.codex-window-frame')) {
    if (!seen(frame)) continue;
    const named = frame.querySelector('.kit-window-title')?.textContent ?? '';
    const plate = frame.querySelector<HTMLElement>('.kit-window-title');
    if (!seen(plate) || outside(plate.getBoundingClientRect(), frame.getBoundingClientRect())) return `the window shows no nameplate of its specimen: ${named}`;
    const art = frame.querySelector<HTMLCanvasElement>('canvas.codex-window-specimen');
    if (art === null) continue;
    const drawn = specimenDrawn(art, view);
    if (drawn.wrong !== null) return `the window's specimen is not at a whole scale: ${drawn.wrong} (${named})`;
    if (drawn.box !== null && outside(drawn.box, frame.getBoundingClientRect())) return `the window's specimen stands outside its window: ${named}`;
    // The plate has room of its own: it never lies over what is drawn of the specimen.
    const over = plate.getBoundingClientRect();
    if (drawn.box !== null && Math.min(over.right, drawn.box.right) - Math.max(over.left, drawn.box.left) > 0.6 && Math.min(over.bottom, drawn.box.bottom) - Math.max(over.top, drawn.box.top) > 0.6) {
      return `the window's nameplate stands over its specimen: ${named} (a plate of ${Math.round(over.width)} by ${Math.round(over.height)} px over a specimen of ${Math.round(drawn.box.right - drawn.box.left)} by ${Math.round(drawn.box.bottom - drawn.box.top)})`;
    }
  }
  for (const tile of root.querySelectorAll<HTMLElement>('.codex-tile')) {
    if (!seen(tile)) continue;
    const [room, art, name] = [tile.querySelector<HTMLElement>('.kit-tile-art'), tile.querySelector<HTMLCanvasElement>('.kit-tile-art canvas'), (tile.getAttribute('aria-label') ?? '').split(' · ')[0]];
    if (room !== null && art !== null) {
      const drawn = specimenDrawn(art, view);
      if (drawn.wrong !== null) return `a tile's specimen is not at a whole scale: ${drawn.wrong} (${name})`;
      if (drawn.box !== null && outside(drawn.box, room.getBoundingClientRect())) return `a tile's specimen stands outside its room in the tile: ${name}`;
    }
    const [dot, words] = [tile.querySelector('.codex-tile-unseen')?.getBoundingClientRect(), tile.querySelector('.kit-tile-name')?.getBoundingClientRect()];
    if (dot !== undefined && words !== undefined && (outside(dot, tile.getBoundingClientRect()) || (dot.bottom > words.top + 0.6 && dot.top < words.bottom - 0.6 && dot.right > words.left + 0.6 && dot.left < words.right - 0.6))) {
      return `the dot of a page not yet opened stands over the tile's name, or off its tile: ${name}`;
    }
  }
  const gallery = root.querySelector<HTMLElement>('.codex-gallery');
  if (seen(gallery) && gallery.querySelector('.codex-tile') !== null && !seen(gallery.querySelector('[data-gallery="list"]'))) return 'the gallery shows no list key';
  return null;
}

/** The most tiles the gallery may hold at once, however many species there are. */
export const TILES_AT_MOST = 40;

/**
 * The gallery: only the tiles in view exist; every tile is of one size and inside its column; no name stands outside
 * its tile; no row of tabs hides its chosen tab; as it opens, a tile is in sight at the default text on a view of 640
 * or more in height, and anywhere else the grid is one scroll (the view's height) away with the scroll mark drawn (in a long
 * language, the rows its window stands taller for its plate are not counted); scrolled, a tile
 * pressed stays where it is; and a tab, a tile, each button and the way back show the keyboard's hold.
 */
export function galleryArrangement(root: HTMLElement, sheet: Element | null, locale: string = 'en'): string | null {
  const view = root.ownerDocument.defaultView!;
  const gallery = root.querySelector<HTMLElement>('.codex-gallery');
  const area = gallery?.querySelector<HTMLElement>('.kit-scroll-body') ?? null;
  const grid = gallery?.querySelector<HTMLElement>('.codex-grid') ?? null;
  // (A page that lays nothing out has nothing to judge.)
  if (gallery === null || area === null || grid === null || typeof gallery.checkVisibility !== 'function' || !gallery.checkVisibility()) return null;
  const tiles = [...grid.querySelectorAll<HTMLElement>('.codex-tile')];
  if (tiles.length === 0) return null;
  if (tiles.length >= TILES_AT_MOST) return `the gallery holds ${tiles.length} tiles at once: only those in view, and under ${TILES_AT_MOST}, are to exist`;
  const boxes = tiles.map((tile) => tile.getBoundingClientRect());
  const gridBox = grid.getBoundingClientRect();
  if (boxes.some((box) => Math.abs(box.height - boxes[0]!.height) > 0.6 || Math.abs(box.width - boxes[0]!.width) > 0.6)) return 'the tiles are not of one size';
  if (boxes.some((box) => box.right > gridBox.right + 0.6 || boxes.some((other) => other !== box && Math.abs(other.top - box.top) < 1 && other.left < box.left && other.right > box.left + 0.6))) return 'a tile is wider than its column';
  for (const tile of tiles) {
    const box = tile.getBoundingClientRect();
    if ([...tile.querySelectorAll('.kit-tile-name .kit-label, .kit-tile-name canvas')].some((part) => !within(part.getBoundingClientRect(), box))) return `a name stands outside its tile: ${named(tile).split(' · ')[0]}`;
  }
  for (const row of gallery.querySelectorAll<HTMLElement>('.kit-tabs')) {
    const chosen = row.querySelector('.kit-tab[aria-pressed="true"]');
    const [rowBox, tabBox] = [row.getBoundingClientRect(), chosen?.getBoundingClientRect()];
    if (tabBox !== undefined && (tabBox.left < rowBox.left - 1 || tabBox.right > rowBox.right + 1)) return `a row of tabs hides its chosen tab: ${named(chosen!)}`;
  }
  const areaBox = area.getBoundingClientRect();
  const rarest = rarestWrong(gallery);
  if (rarest !== null) return rarest;
  if (area.scrollTop === 0) {
    const first = Math.min(...boxes.map((box) => box.top));
    // A window that stands taller so its plate does not cover its specimen says by how many rows (`data-plate-room`,
    // in art pixels: at its least): in a long language that much more may lie above the grid. In English the rules
    // are held as they are.
    const stood = area.querySelector<HTMLElement>('.codex-window-stage[data-plate-room]');
    const plateRoom = locale === 'en' || stood === null ? 0 : (Number(stood.dataset['plateRoom']!.split(' ')[0]) || 0) * (parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).getPropertyValue('--kit-px')) || 1);
    const rem = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).fontSize);
    if (first >= areaBox.bottom - 1) {
      // (In the pseudo-locale, whose every label is half as long again and, with a sheet that lacks its letters, set
      // in the device face: only where an art pixel is no larger than a CSS pixel. A known limit of a long language
      // on a small phone whose art pixel is the larger: the grid is then one scroll away, with its mark.)
      const kitPx = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).getPropertyValue('--kit-px')) || 1;
      if (rem <= TEXT_SIZE_PX[''] && view.innerHeight >= 640 && (locale === 'en' || kitPx <= 1) && first - plateRoom >= areaBox.bottom - 1) return `no tile is in sight as the gallery opens: the first row begins at ${Math.round(first)}, the area ends at ${Math.round(areaBox.bottom)}`;
      const mark = gallery.querySelector<HTMLElement>('.kit-scroll-mark');
      if (mark === null || !mark.checkVisibility()) return 'the grid lies under the foot of its area and no scroll mark is drawn';
      // One scroll: a drag of the view's own height at most (the area itself may be a few rows high on a phone on its side).
      if (first - areaBox.bottom - plateRoom > view.innerHeight) return `the grid is more than one scroll away: its first row begins ${Math.round(first - areaBox.bottom)} px under its area, in a view ${view.innerHeight} high`;
    }
  } else {
    // Scrolled: a tile in sight, not the chosen one, is pressed, and must stand where it stood.
    const pressed = tiles.find((tile, i) => tile.getAttribute('aria-pressed') !== 'true' && boxes[i]!.top >= areaBox.top && boxes[i]!.bottom <= areaBox.bottom);
    if (pressed !== undefined) {
      const [id, top] = [pressed.dataset['gt'], pressed.getBoundingClientRect().top];
      pressed.click();
      const now = [...grid.querySelectorAll<HTMLElement>('.codex-tile')].find((tile) => tile.dataset['gt'] === id);
      const moved = now === undefined ? Number.NaN : now.getBoundingClientRect().top - top;
      // To a quarter of a device pixel: at a pixel ratio that is not whole, a line of text a part of a device pixel high would move it by half of one.
      if (!(Math.abs(moved) * view.devicePixelRatio <= 0.25)) return `a tile pressed did not stay under the finger: it moved ${Math.round(moved * 100) / 100} px`;
    }
  }
  const back = sheet?.querySelector<HTMLElement>('.sheet-head [data-codex="gallery"]') ?? null;
  const held = [gallery.querySelector<HTMLElement>('.kit-tab'), tiles[0]!, ...gallery.querySelectorAll<HTMLElement>('.kit-button'), ...(back?.checkVisibility() === true ? [back] : [])];
  for (const control of held) if (control !== null && control.checkVisibility() && !holdSeen(control, view)) return `a control shows no hold of the keyboard: ${named(control).trim()}`;
  return null;
}

/** The card: its way back is in sight on every sheet, the way to its world is there for a species that has one
 *  (`travels`), every stat's bar begins on one line, and each is filled a whole number of kit pixels. */
export function cardArrangement(root: HTMLElement, travels = false): string | null {
  const view = root.ownerDocument.defaultView!;
  const card = root.querySelector<HTMLElement>('.codex-card');
  if (card === null || typeof card.checkVisibility !== 'function' || !card.checkVisibility()) return null;
  const back = root.querySelector<HTMLElement>('[data-codex="back"]');
  if (back === null || !back.checkVisibility()) return 'the card has no way back in sight';
  if (!holdSeen(back, view)) return 'the card\'s way back shows no hold of the keyboard';
  const travel = card.querySelector<HTMLElement>('[data-codex="travel"]');
  if (travels && (travel === null || !travel.checkVisibility())) return 'the card of a species with a world shows no way back to that world';
  // Every stat's bar begins on one line down the card, whatever its value's figures.
  const starts = [...card.querySelectorAll<HTMLElement>('.codex-stat .codex-bar')].map((bar) => bar.getBoundingClientRect().left);
  if (starts.some((left) => Math.abs(left - starts[0]!) > 0.6)) return `the stats' bars do not begin on one line: they begin at ${starts.map((left) => Math.round(left)).join(', ')} px`;
  const px = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).getPropertyValue('--kit-px'));
  for (const fill of card.querySelectorAll<HTMLElement>('.codex-stat .codex-bar i')) {
    const blocks = fill.getBoundingClientRect().width / px;
    if (!(px > 0) || Math.abs(blocks - Math.round(blocks)) > 0.02) return `a stat's bar is filled a part of a kit pixel: ${blocks.toFixed(2)} of them`;
  }
  return null;
}
