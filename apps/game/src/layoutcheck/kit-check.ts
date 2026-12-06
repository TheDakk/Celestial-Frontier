/* What is wrong with the interface kit as a page draws it, read from the page itself: which skin each part shows in
   each state, whether each shown skin holds exactly the device pixels of its box painted by the fixed-corner rule,
   whether letters and marks are whole multiples of device pixels, and the few behaviours only a browser has (the
   search prompt, the bars a mouse needs). The layout check runs it on the kit's proof at every size and pixel ratio. */
import { pieceRects } from '@cf/art-interface';
import { currentSheet, kitScale, wornPiece, type WornName } from '../ui';
import type { LayoutProblem } from './check';

const SLACK = 0.01;
const shown = (el: Element): boolean => el.ownerDocument.defaultView!.getComputedStyle(el).display !== 'none';
/** A name a person can find the part by; a planted fault is named in it. */
function nameOf(el: Element): string {
  const cls = typeof el.className === 'string' && el.className !== '' ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
  const marks = ['data-piece', 'data-fault', 'aria-pressed', 'aria-label'].flatMap((name) => (el.hasAttribute(name) ? [`[${name}="${el.getAttribute(name)}"]`] : []));
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
  return `${el.tagName.toLowerCase()}${cls}${marks.join('')}${text === '' ? '' : ` "${text.slice(0, 24)}"`}`;
}

/** The pieces a part of the kit must show, by what it is and the state it is in. */
function due(el: Element): WornName[] | null {
  const chosen = el.getAttribute('aria-pressed') === 'true';
  const held = el.getAttribute('data-kit-show');
  if (el.matches('.kit-panel')) return ['panel-frame'];
  if (el.matches('.kit-window')) return ['viewing-window-frame'];
  if (el.matches('.kit-window-title')) return ['nameplate'];
  if (el.matches('.kit-title')) return ['title-plate'];
  if (el.matches('.kit-rule')) return ['row-rule'];
  if (el.matches('.kit-button')) {
    if ((el as HTMLButtonElement).disabled) return ['button-refused'];
    if (held === 'pressed' || el.matches(':active')) return ['button-pressed'];
    if (chosen) return ['button-chosen'];
    return [held === 'focus' || el.matches(':focus-visible') ? 'button-keyboard-focus' : 'button-rest'];
  }
  if (el.matches('.kit-tab')) return [chosen ? 'tab-chosen' : 'tab-rest'];
  if (el.matches('.kit-tile')) return [chosen ? 'tile-chosen' : 'tile-rest'];
  if (el.matches('.kit-dock')) return chosen ? ['dock-button', 'tile-brackets'] : ['dock-button'];
  if (el.matches('.kit-nameplate')) return ['nameplate'];
  if (el.matches('.kit-row')) return ['list-row'];
  if (el.matches('.kit-switch-track')) return [el.parentElement?.getAttribute('aria-pressed') === 'true' ? 'switch-on' : 'switch-off'];
  if (el.matches('.kit-badge')) return ['count-badge'];
  if (el.matches('.kit-search')) return ['search-field'];
  if (el.matches('.kit-slider-rail')) return ['slider-thumb', 'slider-track'];
  if (el.matches('.kit-scroll-mark')) return ['scroll-mark-thumb', 'scroll-mark-track'];
  return null;
}

/** How many pixels of a skin's picture are not what the fixed-corner rule paints on a box of its size. */
function mispainted(canvas: HTMLCanvasElement, ratio: number): number {
  const context = canvas.getContext('2d');
  if (context === null || canvas.width === 0 || canvas.height === 0) return canvas.width * canvas.height;
  const { piece, fills } = wornPiece(canvas.dataset['piece'] as WornName);
  const want = new Uint32Array(canvas.width * canvas.height);
  for (const [x, y, w, h, value] of pieceRects(piece, canvas.width, canvas.height, kitScale(ratio))) {
    const colour = 0xff000000 | Number.parseInt((fills[value] ?? '#000000').slice(1), 16);
    for (let j = y; j < y + h; j++) want.fill(colour, j * canvas.width + x, j * canvas.width + x + w);
  }
  const got = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let wrong = 0;
  for (let i = 0; i < want.length; i++) {
    const have = got[i * 4 + 3] === 0 ? 0 : ((got[i * 4 + 3]! << 24) | (got[i * 4]! << 16) | (got[i * 4 + 1]! << 8) | got[i * 4 + 2]!) >>> 0;
    if (have !== want[i]) wrong++;
  }
  return wrong;
}

/**
 * Every fault of the kit drawn in `host`, each a problem of kind `kit`:
 * - a part that does not show exactly the skins its state calls for;
 * - a shown skin whose picture is not as many pixels as its box has device pixels, or is not painted by the rule;
 * - a lettered word or a mark not shown at a whole number of device pixels to its own pixel, or not left unsmoothed;
 * - a search prompt that does not stand in the empty field, or stays over typed text;
 * - under a mouse, a row of tabs with no bar to drag, or a scroll mark that takes no pointer.
 */
export function checkKit(host: HTMLElement): LayoutProblem[] {
  const view = host.ownerDocument.defaultView!;
  const ratio = view.devicePixelRatio;
  const problems: LayoutProblem[] = [];
  const say = (el: Element, detail: string): void => { problems.push({ kind: 'kit', ids: [nameOf(el)], detail }); };

  for (const el of host.querySelectorAll('.kit, .kit-slider-rail, .kit-scroll-mark')) {
    if (!el.checkVisibility()) continue;
    const pieces = due(el);
    if (pieces === null) continue;
    const worn = [...el.children].filter((child) => child.matches('canvas.kit-skin') && shown(child)).map((child) => child.getAttribute('data-piece') ?? '').sort();
    if (worn.join(' ') !== [...pieces].sort().join(' ')) say(el, `it shows ${worn.join(' and ') || 'no skin'}, and its state calls for ${pieces.join(' and ')}`);
  }
  for (const canvas of host.querySelectorAll<HTMLCanvasElement>('canvas.kit-skin')) {
    if (!canvas.checkVisibility()) continue;
    const box = canvas.getBoundingClientRect();
    const [w, h] = [Math.round(box.right * ratio) - Math.round(box.left * ratio), Math.round(box.bottom * ratio) - Math.round(box.top * ratio)];
    if (Math.abs(canvas.width - w) > 1 || Math.abs(canvas.height - h) > 1) { say(canvas, `its picture is ${canvas.width} by ${canvas.height} on a box of ${w} by ${h} device pixels`); continue; }
    const wrong = mispainted(canvas, ratio);
    if (wrong > 0) say(canvas, `${wrong} of its ${canvas.width * canvas.height} pixels are not what the fixed-corner rule paints`);
  }
  const k = kitScale(ratio);
  for (const canvas of host.querySelectorAll<HTMLCanvasElement>('.kit-label canvas, .kit .icon > canvas')) {
    if (!canvas.checkVisibility() || canvas.width === 0) continue;
    const lettered = canvas.closest('.kit-label');
    const scale = lettered === null ? 1 : Number(view.getComputedStyle(lettered).getPropertyValue('--scale'));
    const each = (canvas.getBoundingClientRect().width * ratio) / canvas.width;
    if (Math.abs(each - scale * k) > SLACK) say(canvas, `each of its pixels is ${Math.round(each * 1000) / 1000} device pixels wide, not ${scale * k}`);
    if (view.getComputedStyle(canvas).imageRendering !== 'pixelated') say(canvas, 'it is smoothed when enlarged');
  }
  for (const field of host.querySelectorAll('.kit-search')) {
    const input = field.querySelector('input');
    const prompt = field.querySelector('.kit-search-box > .kit-label');
    if (input === null || prompt === null || !field.checkVisibility()) continue;
    const seen = (): boolean => view.getComputedStyle(prompt).visibility === 'visible';
    const before = input.value;
    input.value = '';
    if (!seen()) say(prompt, 'the prompt does not stand in the empty field');
    input.value = 'typed';
    if (seen()) say(prompt, 'the prompt stays over typed text');
    input.value = before;
  }
  if (host.ownerDocument.documentElement.dataset['input'] === 'mouse') {
    for (const row of host.querySelectorAll('.kit-tabs')) if (view.getComputedStyle(row).scrollbarWidth === 'none') say(row, 'under a mouse the row of tabs has no bar to drag');
    for (const handle of host.querySelectorAll('.kit-scroll-mark')) if (view.getComputedStyle(handle).pointerEvents === 'none') say(handle, 'under a mouse the scroll mark takes no pointer');
  }
  return problems;
}

/** The kinds of control the kit has, by the class each wears. */
export const KIT_CONTROLS = Object.freeze(['kit-button', 'kit-tab', 'kit-tile', 'kit-dock', 'kit-nameplate', 'kit-row', 'kit-switch', 'kit-slider-input', 'kit-search'] as const);

/**
 * The control of the kit that holds the focus now, and whether the eye can tell: the game's outline on it (or on
 * the field about it), or the skin of the keyboard's hold where the sheet really draws that piece. Null when the
 * focus is on no control of the kit.
 */
export function kitFocus(doc: Document): { kind: string; name: string; seen: boolean } | null {
  const active = doc.activeElement;
  const view = doc.defaultView!;
  if (active === null) return null;
  const control = active.matches('.kit-search input') ? active.closest('.kit-search')! : active;
  const kind = KIT_CONTROLS.find((one) => control.classList.contains(one));
  if (kind === undefined) return null;
  const outlined = (el: Element): boolean => { const style = view.getComputedStyle(el); return style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0; };
  const skin = [...control.children].find((child) => child.matches('canvas.kit-skin[data-when="focus"]'));
  const drawn = skin !== undefined && shown(skin) && currentSheet().pieces.has(skin.getAttribute('data-piece') ?? '');
  return { kind, name: nameOf(control), seen: outlined(control) || outlined(active) || drawn };
}

/** One piece of the proof's gallery as the page lays it out: its box in device pixels and what the fixed-corner
 *  rule paints there, for a still to be held to. `back` is the colour behind it. */
export interface KitSample { name: string; x: number; y: number; w: number; h: number; rects: Array<readonly [number, number, number, number, string]>; back: string }

/** Every bare piece of the proof's gallery that lies whole inside the view. */
export function kitSamples(host: HTMLElement): KitSample[] {
  const view = host.ownerDocument.defaultView!;
  const ratio = view.devicePixelRatio;
  const hex = (colour: string): string => `#${(/\d+/g.exec(colour) === null ? [0, 0, 0] : colour.match(/\d+/g)!.slice(0, 3).map(Number)).map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  const back = hex(view.getComputedStyle(host.querySelector('.kit-proof') ?? host).backgroundColor);
  const samples: KitSample[] = [];
  for (const canvas of host.querySelectorAll<HTMLCanvasElement>('.kit-proof-piece > canvas.kit-skin')) {
    const box = canvas.getBoundingClientRect();
    if (box.top < 0 || box.left < 0 || box.bottom > view.innerHeight || box.right > view.innerWidth) continue;
    const [x, y] = [Math.round(box.left * ratio), Math.round(box.top * ratio)];
    const [w, h] = [Math.round(box.right * ratio) - x, Math.round(box.bottom * ratio) - y];
    const { piece, fills } = wornPiece(canvas.dataset['piece'] as WornName);
    samples.push({ name: canvas.dataset['piece'] ?? '', x, y, w, h, back, rects: pieceRects(piece, w, h, kitScale(ratio)).map(([rx, ry, rw, rh, value]) => [rx, ry, rw, rh, fills[value] ?? back] as const) });
  }
  return samples;
}
