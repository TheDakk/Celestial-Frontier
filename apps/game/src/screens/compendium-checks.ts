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

/** The most tiles the gallery may hold at once, however many species there are. */
export const TILES_AT_MOST = 40;

/**
 * The gallery: only the tiles in view exist; every tile is of one size and inside its column; no name stands outside
 * its tile; no row of tabs hides its chosen tab; as it opens, a tile is in sight at the default text on a view of 640
 * or more in height, and anywhere else the grid is one scroll (the view's height) away with the scroll mark drawn; scrolled, a tile
 * pressed stays where it is; and a tab, a tile, each button and the way back show the keyboard's hold.
 */
export function galleryArrangement(root: HTMLElement, sheet: Element | null): string | null {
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
    const rem = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).fontSize);
    if (first >= areaBox.bottom - 1) {
      if (rem <= TEXT_SIZE_PX[''] && view.innerHeight >= 640) return `no tile is in sight as the gallery opens: the first row begins at ${Math.round(first)}, the area ends at ${Math.round(areaBox.bottom)}`;
      const mark = gallery.querySelector<HTMLElement>('.kit-scroll-mark');
      if (mark === null || !mark.checkVisibility()) return 'the grid lies under the foot of its area and no scroll mark is drawn';
      // One scroll: a drag of the view's own height at most (the area itself may be a few rows high on a phone on its side).
      if (first - areaBox.bottom > view.innerHeight) return `the grid is more than one scroll away: its first row begins ${Math.round(first - areaBox.bottom)} px under its area, in a view ${view.innerHeight} high`;
    }
  } else {
    // Scrolled: a tile in sight, not the chosen one, is pressed, and must stand where it stood.
    const pressed = tiles.find((tile, i) => tile.getAttribute('aria-pressed') !== 'true' && boxes[i]!.top >= areaBox.top && boxes[i]!.bottom <= areaBox.bottom);
    if (pressed !== undefined) {
      const [id, top] = [pressed.dataset['gt'], pressed.getBoundingClientRect().top];
      pressed.click();
      const now = [...grid.querySelectorAll<HTMLElement>('.codex-tile')].find((tile) => tile.dataset['gt'] === id);
      const moved = now === undefined ? Number.NaN : now.getBoundingClientRect().top - top;
      if (!(Math.abs(moved) <= 0.6)) return `a tile pressed did not stay under the finger: it moved ${Math.round(moved)} px`;
    }
  }
  const back = sheet?.querySelector<HTMLElement>('.sheet-head [data-codex="gallery"]') ?? null;
  const held = [gallery.querySelector<HTMLElement>('.kit-tab'), tiles[0]!, ...gallery.querySelectorAll<HTMLElement>('.kit-button'), ...(back?.checkVisibility() === true ? [back] : [])];
  for (const control of held) if (control !== null && control.checkVisibility() && !holdSeen(control, view)) return `a control shows no hold of the keyboard: ${named(control).trim()}`;
  return null;
}

/** The card: its way back is in sight on every sheet, and each stat's bar is filled a whole number of kit pixels. */
export function cardArrangement(root: HTMLElement): string | null {
  const view = root.ownerDocument.defaultView!;
  const card = root.querySelector<HTMLElement>('.codex-card');
  if (card === null || typeof card.checkVisibility !== 'function' || !card.checkVisibility()) return null;
  const back = root.querySelector<HTMLElement>('[data-codex="back"]');
  if (back === null || !back.checkVisibility()) return 'the card has no way back in sight';
  if (!holdSeen(back, view)) return 'the card\'s way back shows no hold of the keyboard';
  const px = parseFloat(view.getComputedStyle(root.ownerDocument.documentElement).getPropertyValue('--kit-px'));
  for (const fill of card.querySelectorAll<HTMLElement>('.codex-stat .codex-bar i')) {
    const blocks = fill.getBoundingClientRect().width / px;
    if (!(px > 0) || Math.abs(blocks - Math.round(blocks)) > 0.02) return `a stat's bar is filled a part of a kit pixel: ${blocks.toFixed(2)} of them`;
  }
  return null;
}
