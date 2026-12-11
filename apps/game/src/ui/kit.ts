/* The interface kit's parts as elements: frames, plates and controls dressed in the stretching pieces of the
   interface sheet (kit.css arranges them and says which skin shows in which state). Every control here is the real
   one, a button or an input, so the keyboard, the focus and a reader meet what they always met; the piece is a
   picture under it. A caller passes text already in the player's language. State is given when the part is made: a
   screen that changes a state draws the part again, as the screens do. */
import { icon, type IconName } from './icon';
import { label } from './label';
import { skin } from './piece';
import { mountScrollCue } from './scroll-cue';

type Child = Node | string | null;
/** An element with attributes and children; an attribute given as null is left out. */
function make<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Readonly<Record<string, string | null>>, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== null) node.setAttribute(name, value);
  node.append(...children.filter((child): child is Node | string => child !== null));
  return node;
}
const mark = (name: IconName | undefined): HTMLElement | null => (name === undefined ? null : icon(name, { decorative: true }));
/** A length of whole device pixels as CSS pixels. */
const css = (device: number, view: Window | null): string => `${device / (view?.devicePixelRatio ?? 1)}px`;

/** A panel: its frame about whatever it holds. */
export function panel(...children: Child[]): HTMLElement {
  return make('div', { class: 'kit kit-panel' }, skin('panel-frame'), ...children);
}

/** The frame of the whole view: laid over it, it takes no press and hides nothing. Its holder is positioned. */
export function viewFrame(): HTMLElement {
  const frame = skin('whole-view-frame');
  frame.classList.add('kit-view-frame');
  return frame;
}

/** A window onto art: the art, cut to the frame's outline, the frame over its edge, and the art's name on a plate in
 *  its top corner; with `rarity` (a raw grade), in that rarity's colour. */
export function viewingWindow(art: Node, title?: string, rarity?: number): HTMLElement {
  return make('div', { class: 'kit kit-window' }, make('span', { class: 'kit-window-art' }, art), skin('viewing-window-frame'),
    title === undefined ? null : make('span', { class: 'kit kit-window-title' }, skin('nameplate'), label(title, rarity === undefined ? {} : { rarity })));
}

/** The title of a screen on its plate: a heading of the given level, lettered a multiple larger than a label. */
export function titlePlate(text: string, level: 1 | 2 | 3, leading?: IconName): HTMLElement {
  return make(`h${level}`, { class: 'kit kit-title' }, skin('title-plate'), mark(leading), label(text, { size: 'title', tone: 'gold' }));
}

/** A running sentence beside the kit's parts: the device face, never the display face, on whole-pixel lines. */
export function words(text: string, tag: 'p' | 'span' = 'p'): HTMLElement {
  return make(tag, { class: 'kit-words' }, text);
}

/** A line between rows: a separator a reader is told of. */
export function rowRule(): HTMLElement {
  return make('div', { class: 'kit kit-rule', role: 'separator' }, skin('row-rule'));
}

export interface ButtonOptions {
  /** A mark before the words. */
  icon?: IconName;
  /** Given, the button is one that stays chosen or not (`aria-pressed`); left out, it is a plain button. */
  chosen?: boolean;
  /** A refused button cannot be pressed (`disabled`), and wears the lock before its words. Given as words, they are
   *  why it is refused, and the button's `title`, as the game's refused buttons say why. */
  refused?: boolean | string;
}

/**
 * A button. It wears the piece of its state: at rest, pressed, chosen, refused. A plain button held by the keyboard
 * wears the piece of that hold; a chosen one keeps its own piece there, under the game's outline.
 */
export function button(text: string, opts: ButtonOptions = {}): HTMLButtonElement {
  const refused = opts.refused !== undefined && opts.refused !== false;
  const skins = refused ? [skin('button-refused')]
    : opts.chosen === true ? [skin('button-chosen', 'rest'), skin('button-pressed', 'pressed')]
      : [skin('button-rest', 'rest'), skin('button-pressed', 'pressed'), skin('button-keyboard-focus', 'focus')];
  return make('button', {
    type: 'button', class: 'kit kit-press kit-button', 'aria-pressed': opts.chosen === undefined ? null : String(opts.chosen),
    disabled: refused ? '' : null, title: typeof opts.refused === 'string' ? opts.refused : null,
  }, ...skins, mark(refused ? 'lock' : opts.icon), label(text, { tone: refused ? 'dim' : 'ink' }));
}

/** One choice of a row of tabs: a button that is chosen or not. */
export function tab(text: string, opts: { chosen: boolean; icon?: IconName; /** A raw rarity grade: the word is in that rarity's colour, chosen or not. */ rarity?: number; /** Its letters a pixel apart, where its row is short of room. */ tight?: boolean }): HTMLButtonElement {
  return make('button', { type: 'button', class: 'kit kit-press kit-tab', 'aria-pressed': String(opts.chosen) },
    skin(opts.chosen ? 'tab-chosen' : 'tab-rest'), mark(opts.icon), label(text, { tone: opts.chosen ? 'gold' : 'ink', tight: opts.tight === true, ...(opts.rarity === undefined ? {} : { rarity: opts.rarity }) }));
}

/** A row of tabs under one name: it scrolls sideways when its tabs are wider than it (`mountSideCue` shows where it is cut). */
export function tabs(name: string, ...choices: HTMLElement[]): HTMLElement {
  return make('div', { class: 'kit-tabs', role: 'group', 'aria-label': name }, ...choices);
}

/** A tile: a specimen over a line and its name. Chosen, it wears the brackets. The line is for the eye alone. */
export function tile(name: string, art: Node, opts: { chosen: boolean }): HTMLButtonElement {
  return make('button', { type: 'button', class: 'kit kit-press kit-tile', 'aria-pressed': String(opts.chosen) },
    skin(opts.chosen ? 'tile-chosen' : 'tile-rest'), make('span', { class: 'kit-tile-art' }, art),
    make('span', { class: 'kit kit-rule', 'aria-hidden': 'true' }, skin('row-rule')), make('span', { class: 'kit-tile-name' }, label(name, { tight: true })));
}

/** The count a dock button or a heading wears. */
export function countBadge(count: number): HTMLElement {
  return make('span', { class: 'kit kit-badge' }, skin('count-badge'), label(String(count), { tight: true }));
}

/** A button of the dock: its mark, its name, then the count it wears when it has one (a reader hears the name
 *  first, as on the game's dock). Chosen, it wears the brackets. */
export function dockButton(name: string, opts: { icon: IconName; chosen: boolean; count?: number }): HTMLButtonElement {
  return make('button', { type: 'button', class: 'kit kit-press kit-dock', 'aria-pressed': String(opts.chosen) },
    skin('dock-button'), opts.chosen ? skin('tile-brackets') : null, mark(opts.icon), label(name, { tight: true }),
    opts.count === undefined ? null : countBadge(opts.count));
}

/** The nameplate: the explorer's rank mark and name, a button. */
export function nameplate(name: string, rank: IconName): HTMLButtonElement {
  return make('button', { type: 'button', class: 'kit kit-press kit-nameplate' }, skin('nameplate'), mark(rank), label(name));
}

/**
 * A row of a list: a mark, its words, and at the far end a value or a control. With `press` the whole row is one
 * button (a row that opens its choices) and `end` is what it shows there; without, it is a plain row and `end` holds
 * its own control.
 */
export function listRow(text: string, opts: { icon?: IconName; end?: Node | null; press?: boolean } = {}): HTMLElement {
  const said = label(text);
  said.classList.add('kit-row-words');
  const parts: Child[] = [skin('list-row'), mark(opts.icon), said, opts.end === undefined || opts.end === null ? null : make('span', { class: 'kit-row-end' }, opts.end)];
  return opts.press === true ? make('button', { type: 'button', class: 'kit kit-row' }, ...parts) : make('div', { class: 'kit kit-row' }, ...parts);
}

/** The value a row shows at its far end: a word in the value's colour. */
export function rowValue(text: string): HTMLElement {
  return label(text, { tone: 'cyan' });
}

/**
 * A switch: a button that is on or off (`aria-pressed`, as the game's toggles are), named for a reader by what it
 * switches. It shows its state twice: in a word, and by its thumb.
 */
export function switchControl(name: string, on: boolean, said: { on: string; off: string }): HTMLButtonElement {
  const word = label(on ? said.on : said.off, { tone: on ? 'ink' : 'dim' });
  word.setAttribute('aria-hidden', 'true');
  return make('button', { type: 'button', class: 'kit kit-press kit-switch', 'aria-pressed': String(on), 'aria-label': name },
    word, make('span', { class: 'kit kit-switch-track' }, skin(on ? 'switch-on' : 'switch-off')));
}

/**
 * A slider: a real range input from 0 to 100, named for a reader, that draws nothing of its own; under it the
 * track, and the thumb where the value is, on whole device pixels. Keys, drags and a reader work the input as ever.
 */
export function slider(name: string, value: number): { el: HTMLElement; input: HTMLInputElement } {
  const input = make('input', { type: 'range', class: 'kit-slider-input', min: '0', max: '100', value: String(value), 'aria-label': name });
  let run = 0;
  const place = (): void => {
    const [min, max] = [Number(input.min), Number(input.max)];
    const share = max > min ? (Number(input.value) - min) / (max - min) : 0;
    thumb.style.left = css(Math.round(run * share), thumb.ownerDocument.defaultView);
  };
  let thumbWide = 0;
  const thumb = skin('slider-thumb', undefined, (w) => { thumbWide = w; run = Math.max(wide - thumbWide, 0); place(); });
  thumb.classList.add('kit-slider-thumb');
  let wide = 0;
  const track = skin('slider-track', undefined, (w) => { wide = w; run = Math.max(wide - thumbWide, 0); place(); });
  input.addEventListener('input', place);
  return { el: make('span', { class: 'kit kit-slider' }, make('span', { class: 'kit-slider-rail' }, track, thumb), input), input };
}

/** A search field: a real search input behind the search mark. Its prompt is lettered in the field while it is empty. */
export function searchField(name: string, prompt: string): { el: HTMLElement; input: HTMLInputElement } {
  const input = make('input', { type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: prompt, 'aria-label': name, 'data-l10n-skip': '' });
  const shown = label(prompt);
  shown.setAttribute('aria-hidden', 'true');
  // The prompt stands in the field it prompts for: the layout check is told the two share their place by design.
  shown.setAttribute('data-layout-allow', 'overlap');
  return { el: make('label', { class: 'kit kit-search' }, skin('search-field'), mark('search'), make('span', { class: 'kit-search-box' }, input, shown)), input };
}

/**
 * A scroll area with the kit's mark at its far edge: the thumb stands where the window is in the content, on whole
 * device pixels, and the mark is out of sight while everything fits. The area scrolls as any does and wears the
 * game's cue along its foot. The mark is a handle too: pressed or dragged with a pointer it scrolls the area, so a
 * mouse without a wheel can. Returns the holder, the area to fill, and the call that gives all of it up.
 */
export function scrollArea(): { el: HTMLElement; body: HTMLElement; dispose(): void } {
  const body = make('div', { class: 'kit-scroll-body' });
  let [high, thumbHigh] = [0, 0];
  const place = (): void => {
    const hidden = body.scrollHeight - body.clientHeight;
    handle.hidden = hidden <= 1;
    const run = Math.max(high - thumbHigh, 0);
    thumb.style.top = css(hidden <= 1 ? 0 : Math.round((run * body.scrollTop) / hidden), body.ownerDocument.defaultView);
  };
  const thumb = skin('scroll-mark-thumb', undefined, (_, h) => { thumbHigh = h; place(); });
  thumb.classList.add('kit-scroll-thumb');
  const handle = make('span', { class: 'kit-scroll-mark', 'aria-hidden': 'true' }, skin('scroll-mark-track', undefined, (_, h) => { high = h; place(); }), thumb);
  const holder = make('div', { class: 'kit-scroll' }, body, handle);
  const view = holder.ownerDocument.defaultView;
  /** The pointer's height on the mark is the middle of the thumb: the area scrolls to where that puts it. */
  const drag = (event: Event): void => {
    const pointer = event as PointerEvent;
    if (event.type === 'pointermove' && pointer.buttons === 0) return;
    if (event.type === 'pointerdown') handle.setPointerCapture?.(pointer.pointerId);
    const box = handle.getBoundingClientRect();
    const half = thumb.getBoundingClientRect().height / 2;
    const run = box.height - 2 * half;
    const share = run <= 0 ? 0 : Math.min(Math.max((pointer.clientY - box.top - half) / run, 0), 1);
    body.scrollTop = Math.round(share * (body.scrollHeight - body.clientHeight));
    event.preventDefault();
  };
  handle.addEventListener('pointerdown', drag);
  handle.addEventListener('pointermove', drag);
  // Its content drawn again, its own size changed (as when it is first shown), or the view's: each moves the thumb.
  const observer = view === null ? null : new view.MutationObserver(place);
  observer?.observe(body, { childList: true, subtree: true, characterData: true });
  const sized = view === null || view.ResizeObserver === undefined ? null : new view.ResizeObserver(place);
  sized?.observe(body);
  body.addEventListener('scroll', place, { passive: true });
  view?.addEventListener('resize', place);
  const cue = mountScrollCue(body);
  place();
  return {
    el: holder, body,
    dispose() {
      cue(); observer?.disconnect(); sized?.disconnect(); body.removeEventListener('scroll', place); view?.removeEventListener('resize', place);
      handle.removeEventListener('pointerdown', drag); handle.removeEventListener('pointermove', drag);
    },
  };
}
