/* What the layout check holds the Compendium's CONTENT to, in a browser, beside where its boxes lie: what a page
   alone can honestly tell without being a copy of the code. The nameplate names the chosen tile's species; the window
   and the chosen tile show one picture, facing one way; a window that stands in a scene shows a scene, not one
   colour, and a species with a world has one; and no bar is filled past its track. Each rule answers what is wrong
   in words, or null. Never part of what a player sees. */

const shownOne = (one: Element | null): one is HTMLElement => one !== null && typeof (one as HTMLElement).checkVisibility === 'function' && (one as HTMLElement).checkVisibility();

/** A specimen as its picture drew it: its drawn pixels taken back to one a picture pixel, row by row (a specimen's
 *  canvas holds its picture at a whole scale, standing on the bottom middle: `specimenArt`). Null for a canvas that
 *  holds none, or whose room cuts its picture (then it is another picture). */
function nativePixels(art: HTMLCanvasElement): { w: number; h: number; pixels: Uint32Array } | null {
  const [scale, wide, high] = [Number(art.dataset['scale']), Number(art.dataset['wide']), Number(art.dataset['high'])];
  if (!(scale >= 1) || !(wide > 0) || !(high > 0) || wide > art.width || high > art.height) return null;
  const image = art.getContext('2d')?.getImageData(0, 0, art.width, art.height);
  if (image === undefined) return null;
  const [w, h, left, top] = [wide / scale, high / scale, Math.floor((art.width - wide) / 2), art.height - high];
  const from = new Uint32Array(image.data.buffer);
  const pixels = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pixels[y * w + x] = from[(top + y * scale) * art.width + left + x * scale]!;
  return { w, h, pixels };
}

/** How an element is turned on the screen by its own styles and those of what holds it, up to `within`. */
function turnOf(one: HTMLElement, within: Element, view: Window): string {
  const out: string[] = [];
  for (let at: HTMLElement | null = one; at !== null && at !== within.parentElement; at = at.parentElement) {
    const style = view.getComputedStyle(at);
    const matrix = /^matrix\(([^)]*)\)$/.exec(style.transform)?.[1]?.split(',').map(Number);
    // Where it is moved to is no turn: only what flips, stretches or turns it.
    const turned = style.transform === 'none' ? '' : matrix === undefined ? style.transform : matrix.slice(0, 4).map((value) => Math.round(value * 1000) / 1000).join(',');
    out.push([turned === '1,0,0,1' ? '' : turned, style.scale === 'none' ? '' : style.scale, style.rotate === 'none' ? '' : style.rotate].join('|'));
  }
  return out.filter((turn) => turn !== '||').join(' ');
}

/** The gallery: the window's nameplate says the chosen tile's name, and its specimen is the chosen tile's picture,
 *  pixel for pixel at their scales, facing the same way. (A chosen tile scrolled out of the grid's window is not in
 *  the document: there is then nothing to hold the window to.) */
function chosenWrong(root: HTMLElement, view: Window): string | null {
  const gallery = root.querySelector<HTMLElement>('.codex-gallery');
  const frame = gallery?.querySelector<HTMLElement>('.codex-window-frame') ?? null;
  const tile = gallery?.querySelector<HTMLElement>('.codex-tile[aria-pressed="true"]') ?? null;
  if (!shownOne(gallery) || !shownOne(frame) || !shownOne(tile)) return null;
  const [name, said] = [(tile.getAttribute('aria-label') ?? '').split(' · ')[0]!, frame.querySelector('.kit-window-title')?.textContent ?? ''];
  if (said !== name) return `the window's nameplate names another than the chosen tile: "${said}" over the window of ${name}`;
  const [inWindow, inTile] = [frame.querySelector<HTMLCanvasElement>('canvas.codex-window-specimen'), tile.querySelector<HTMLCanvasElement>('.kit-tile-art canvas')];
  if (inWindow === null || inTile === null) return `the chosen specimen is not drawn in its ${inWindow === null ? 'window' : 'tile'}: ${name}`;
  const [a, b] = [nativePixels(inWindow), nativePixels(inTile)];
  if (a !== null && b !== null && (a.w !== b.w || a.h !== b.h || a.pixels.some((pixel, i) => pixel !== b.pixels[i]))) {
    return `the window's specimen is not the picture of its chosen tile: ${name} (${a.w} by ${a.h} picture pixels in the window, ${b.w} by ${b.h} in the tile${a.w === b.w && a.h === b.h ? `, ${a.pixels.filter((pixel, i) => pixel !== b.pixels[i]).length} of them other` : ''})`;
  }
  const [turnedWindow, turnedTile] = [turnOf(inWindow, frame, view), turnOf(inTile, tile, view)];
  return turnedWindow === turnedTile ? null : `the window's specimen is turned as its tile's is not: ${name} (${turnedWindow || 'not turned'} in the window, ${turnedTile || 'not turned'} in the tile)`;
}

/** Every window in sight: one that stands in a scene shows a picture of more than one colour, and the window of a
 *  species with a world (it has the key that goes there) stands in a scene. The layout check always has kits. */
function sceneWrong(root: HTMLElement): string | null {
  for (const frame of root.querySelectorAll<HTMLElement>('.codex-window-frame')) {
    if (!shownOne(frame)) continue;
    const [stage, name] = [frame.querySelector<HTMLElement>('.codex-window-stage'), frame.querySelector('.kit-window-title')?.textContent ?? ''];
    if (stage === null) continue;
    const travels = frame.closest('.codex-window, .codex-card')?.querySelector('[data-gallery="travel"], [data-codex="travel"]') != null;
    if (stage.dataset['scene'] === 'none' || stage.dataset['scene'] === undefined) {
      if (travels) return `the window of a species with a world stands in no scene: ${name}`;
      continue;
    }
    const scene = stage.querySelector<HTMLCanvasElement>('canvas.codex-window-scene');
    const image = scene === null || scene.width === 0 || scene.height === 0 ? undefined : scene.getContext('2d')?.getImageData(0, 0, scene.width, scene.height);
    if (scene === null || !shownOne(scene) || image === undefined) return `the window's scene is not drawn: ${name}`;
    const pixels = new Uint32Array(image.data.buffer);
    if (pixels.every((pixel) => pixel === pixels[0])) return `the window's scene is one colour: ${name}`;
  }
  return null;
}

/** The card: no bar is filled past its track. */
function barsWrong(root: HTMLElement): string | null {
  for (const bar of root.querySelectorAll<HTMLElement>('.codex-card .codex-bar')) {
    const fill = bar.querySelector<HTMLElement>(':scope > i');
    if (!shownOne(bar) || fill === null) continue;
    const [track, filled] = [bar.getBoundingClientRect(), fill.getBoundingClientRect()];
    if (filled.width > track.width + 0.6 || filled.left < track.left - 0.6 || filled.right > track.right + 0.6) {
      return `a bar is filled longer than its track: ${Math.round(filled.width)} px in a track of ${Math.round(track.width)} (${bar.closest<HTMLElement>('[data-stat]')?.dataset['stat'] ?? 'the level'})`;
    }
  }
  return null;
}

/** What is wrong with what the Compendium shows, in words, or null. */
export function contentArrangement(root: HTMLElement): string | null {
  const view = root.ownerDocument.defaultView!;
  return chosenWrong(root, view) ?? sceneWrong(root) ?? barsWrong(root);
}
