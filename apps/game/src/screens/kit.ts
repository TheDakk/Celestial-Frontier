/* The interface kit's parts as elements: frames, plates and controls dressed in the stretching pieces of the
   interface sheet (kit.css says which piece each wears in each state). Every control here is the real one, a button
   or an input, so the keyboard, the focus and a reader meet what they always met; the piece is a picture under it.
   A caller passes text already in the player's language. State is given when the part is made: a screen that
   changes a state draws the part again, as the screens do. */
import { icon, label, mountScrollCue, skin, type IconName } from '../ui';
import { el } from './dom';

type Child = Node | string | null;
const pressed = (on: boolean | undefined): string | null => (on === undefined ? null : String(on));
const mark = (name: IconName | undefined): HTMLElement | null => (name === undefined ? null : icon(name, { decorative: true }));

/** A panel: its frame about whatever it holds. */
export function panel(...children: Child[]): HTMLElement {
  return el('div', { class: 'kit kit-panel' }, skin(), ...children);
}

/** The frame of the whole view: laid over it, it takes no press and hides nothing. Its holder is positioned. */
export function viewFrame(): HTMLElement {
  const frame = skin();
  frame.classList.add('kit-view-frame');
  return frame;
}

/** A window onto art: the art, cut to the frame's outline, the frame over its edge, and the art's name on a plate in
 *  its top corner. */
export function viewingWindow(art: Node, title?: string): HTMLElement {
  return el('div', { class: 'kit kit-window' }, el('span', { class: 'kit-window-art' }, art), skin(),
    title === undefined ? null : el('span', { class: 'kit kit-window-title' }, skin(), label(title)));
}

/** The title of a screen on its plate: a heading of the given level, lettered a multiple larger than a label. */
export function titlePlate(text: string, level: 1 | 2 | 3, leading?: IconName): HTMLElement {
  return el(`h${level}`, { class: 'kit kit-title' }, skin(), mark(leading), label(text, { size: 'title', tone: 'gold' }));
}

/** A running sentence beside the kit's parts: the device face, never the display face, on whole-pixel lines. */
export function words(text: string, tag: 'p' | 'span' = 'p'): HTMLElement {
  return el(tag, { class: 'kit-words' }, text);
}

/** A line between rows. */
export function rowRule(): HTMLElement {
  return el('div', { class: 'kit kit-rule', role: 'separator' }, skin());
}

export interface ButtonOptions {
  /** A mark before the words. */
  icon?: IconName;
  /** Given, the button is one that stays chosen or not (`aria-pressed`); left out, it is a plain button. */
  chosen?: boolean;
  /** A refused button cannot be pressed (`disabled`), and wears the lock before its words. */
  refused?: boolean;
}

/** A button. At rest, pressed, chosen, refused and held by the keyboard it wears the piece of that state. */
export function button(text: string, opts: ButtonOptions = {}): HTMLButtonElement {
  const refused = opts.refused === true;
  return el('button', { type: 'button', class: 'kit kit-press kit-button', 'aria-pressed': pressed(opts.chosen), disabled: refused },
    skin(), mark(refused ? 'lock' : opts.icon), label(text, { tone: refused ? 'dim' : 'ink' }));
}

/** One choice of a row of tabs: a button that is chosen or not. */
export function tab(text: string, opts: { chosen: boolean; icon?: IconName }): HTMLButtonElement {
  return el('button', { type: 'button', class: 'kit kit-press kit-tab', 'aria-pressed': String(opts.chosen) },
    skin(), mark(opts.icon), label(text, { tone: opts.chosen ? 'gold' : 'ink' }));
}

/** A row of tabs under one name: it scrolls sideways when its tabs are wider than it. */
export function tabs(name: string, ...choices: HTMLElement[]): HTMLElement {
  return el('div', { class: 'kit-tabs', role: 'group', 'aria-label': name }, ...choices);
}

/** A tile: a specimen over its name. Chosen, it wears the brackets. */
export function tile(name: string, art: Node, opts: { chosen: boolean }): HTMLButtonElement {
  return el('button', { type: 'button', class: 'kit kit-press kit-tile', 'aria-pressed': String(opts.chosen) },
    skin(), el('span', { class: 'kit-tile-art' }, art), rowRule(), el('span', { class: 'kit-tile-name' }, label(name, { tight: true })));
}

/** The count a dock button or a heading wears. */
export function countBadge(count: number): HTMLElement {
  return el('span', { class: 'kit kit-badge' }, skin(), label(String(count), { tight: true }));
}

/** A button of the dock: its mark, its name, and the count it wears when it has one. Chosen, it wears the brackets. */
export function dockButton(name: string, opts: { icon: IconName; chosen: boolean; count?: number }): HTMLButtonElement {
  return el('button', { type: 'button', class: 'kit kit-press kit-dock', 'aria-pressed': String(opts.chosen) },
    skin(), opts.chosen ? skin('tile-brackets') : null,
    el('span', { class: 'kit-dock-mark' }, mark(opts.icon), opts.count === undefined ? null : countBadge(opts.count)),
    label(name, { tight: true }));
}

/** The nameplate: the explorer's rank mark and name, a button. */
export function nameplate(name: string, rank: IconName): HTMLButtonElement {
  return el('button', { type: 'button', class: 'kit kit-press kit-nameplate' }, skin(), mark(rank), label(name));
}

/**
 * A row of a list: a mark, its words, and at the far end a value or a control. With `press` the whole row is one
 * button (a row that opens its choices) and `end` is what it shows there; without, it is a plain row and `end` holds
 * its own control.
 */
export function listRow(text: string, opts: { icon?: IconName; end?: Node | null; press?: boolean } = {}): HTMLElement {
  const parts: Child[] = [skin(), mark(opts.icon), label(text), opts.end === undefined || opts.end === null ? null : el('span', { class: 'kit-row-end' }, opts.end)];
  const row = opts.press === true ? el('button', { type: 'button', class: 'kit kit-row' }, ...parts) : el('div', { class: 'kit kit-row' }, ...parts);
  row.querySelector(':scope > .kit-label')?.classList.add('kit-row-words');
  return row;
}

/** The value a row shows at its far end: a word in the value's colour. */
export function rowValue(text: string): HTMLElement {
  return label(text, { tone: 'cyan' });
}

/**
 * A switch: a button that is on or off (`aria-pressed`, as the game's toggles are), named for a reader by what it
 * switches. It shows its state twice: in a word, and by its thumb.
 */
export function switchControl(name: string, on: boolean, words: { on: string; off: string }): HTMLButtonElement {
  const word = label(on ? words.on : words.off, { tone: on ? 'ink' : 'dim' });
  word.setAttribute('aria-hidden', 'true');
  return el('button', { type: 'button', class: 'kit kit-press kit-switch', 'aria-pressed': String(on), 'aria-label': name },
    word, el('span', { class: 'kit kit-switch-track' }, skin()));
}

/** A slider: a real range input from 0 to 100, named for a reader. */
export function slider(name: string, value: number): HTMLInputElement {
  return el('input', { type: 'range', class: 'kit-slider', min: '0', max: '100', value: String(value), 'aria-label': name });
}

/** A search field: a real search input behind the search mark. Its prompt is lettered in the empty field. */
export function searchField(name: string, prompt: string): { el: HTMLElement; input: HTMLInputElement } {
  const input = el('input', { type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: prompt, 'aria-label': name, 'data-l10n-skip': true });
  const shown = label(prompt);
  shown.setAttribute('aria-hidden', 'true');
  // The prompt stands in the field it prompts for: the layout check is told the two share their place by design.
  shown.setAttribute('data-layout-allow', 'overlap');
  return { el: el('label', { class: 'kit kit-search' }, skin(), mark('search'), el('span', { class: 'kit-search-box' }, input, shown)), input };
}

/**
 * A scroll area with the kit's mark at its far edge: the thumb stands where the window is in the content, by whole
 * pixels, and the mark is out of sight while everything fits. The area scrolls as any does and wears the game's cue
 * along its foot; the mark only shows where it is.
 * Returns the holder, the area to fill, and the call that gives the mark up.
 */
export function scrollArea(): { el: HTMLElement; body: HTMLElement; dispose(): void } {
  const body = el('div', { class: 'kit-scroll-body' });
  const thumb = el('span', { class: 'kit-scroll-thumb' });
  const track = el('span', { class: 'kit-scroll-mark', 'aria-hidden': 'true' }, skin(), thumb);
  const holder = el('div', { class: 'kit-scroll' }, body, track);
  const view = holder.ownerDocument.defaultView;
  const place = (): void => {
    const hidden = body.scrollHeight - body.clientHeight;
    track.hidden = hidden <= 1;
    const run = Math.max(track.clientHeight - thumb.offsetHeight, 0);
    thumb.style.transform = `translateY(${hidden <= 1 ? 0 : Math.round((run * body.scrollTop) / hidden)}px)`;
  };
  // Its content drawn again, its own size changed (as when it is first shown), or the view's: each moves the thumb.
  const observer = view === null ? null : new view.MutationObserver(place);
  observer?.observe(body, { childList: true, subtree: true, characterData: true });
  const sized = view === null || view.ResizeObserver === undefined ? null : new view.ResizeObserver(place);
  sized?.observe(body);
  body.addEventListener('scroll', place, { passive: true });
  view?.addEventListener('resize', place);
  const cue = mountScrollCue(body);
  place();
  return { el: holder, body, dispose() { cue(); observer?.disconnect(); sized?.disconnect(); body.removeEventListener('scroll', place); view?.removeEventListener('resize', place); } };
}
