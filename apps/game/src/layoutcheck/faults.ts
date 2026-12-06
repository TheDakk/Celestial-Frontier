/* Faults planted on a screen so the layout check can be seen to catch each one. Never part of the game. */
import { mountScrollCue } from '../ui';

export const FAULTS = ['clipped', 'overlap', 'small', 'see-through', 'wide-caption', 'no-scroll-cue', 'faint-scroll-cue', 'covered-row', 'dock-beside', 'sheet-over-map', 'world-lost',
  'kit-unworn', 'kit-miswear', 'kit-smear', 'kit-prompt', 'kit-soft-label'] as const;
export type Fault = typeof FAULTS[number];
/** The kind of problem each planted fault must be reported as. */
export const FAULT_KINDS = Object.freeze({ clipped: 'clipped-text', overlap: 'overlap', small: 'small-target', 'see-through': 'see-through', 'wide-caption': 'wide-caption', 'no-scroll-cue': 'scroll-cue', 'faint-scroll-cue': 'scroll-cue', 'covered-row': 'overlap', 'dock-beside': 'arrangement', 'sheet-over-map': 'arrangement', 'world-lost': 'arrangement',
  'kit-unworn': 'kit', 'kit-miswear': 'kit', 'kit-smear': 'kit', 'kit-prompt': 'kit', 'kit-soft-label': 'kit' } as const);
/** The faults of the interface kit that only the tool's own proofs can see, on the kit's proof: a control that shows
 *  no hold of the keyboard (found by walking the focus), and a piece drawn between device pixels (found on a still). */
export const KIT_STILL_FAULTS = Object.freeze(['kit-no-focus', 'kit-blend'] as const);
export type KitStillFault = typeof KIT_STILL_FAULTS[number];
/** The state and the view a fault is proved on, where it is not the map of a phone: a fault of the map beside a sheet
 *  needs the sheet, and a view on which the sheet stands beside the map. */
export const FAULT_STATES = Object.freeze({ 'sheet-over-map': ['compendium-nineteen', 1280, 800], 'world-lost': ['settings', 768, 1024],
  'kit-unworn': ['interface-kit', 390, 844], 'kit-miswear': ['interface-kit', 390, 844], 'kit-smear': ['interface-kit', 390, 844],
  'kit-prompt': ['interface-kit', 390, 844], 'kit-soft-label': ['interface-kit', 390, 844] } as const);

/** Plants one fault in the app drawn in `host`: a label cut off by its box, two buttons sharing 10 pixels, a 30 pixel
 *  button, a sheet the map shows through, words of the map wider than the view, a list that scrolls and does not
 *  show it, one whose cue has no line along its foot, one whose floating control comes to lie over a row only once
 *  it is scrolled, a phone's dock with each name beside its icon (a fault of the chrome's own arrangement, which
 *  every case is asked for), a map that keeps the whole view under an open sheet, or a map that no longer names a
 *  world it named before its sheet opened. On the proof of the interface kit: a switch whose skin is not shown, a
 *  refused button that wears the piece of one at rest, a panel whose picture has half the pixels of its box, a search
 *  prompt that stays over typed text, a title whose letters are smoothed, every outline taken away, or the bare
 *  pieces drawn between device pixels. */
export function plantFault(fault: Fault | KitStillFault, host: HTMLElement): void {
  const doc = host.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, style: Partial<CSSStyleDeclaration>): HTMLElementTagNameMap[K] => {
    const el = doc.createElement(tag);
    el.textContent = text;
    el.dataset.fault = fault;
    Object.assign(el.style, style);
    return el;
  };
  if (fault === 'dock-beside') {
    for (const label of host.querySelectorAll<HTMLElement>('.dock .dock-label')) Object.assign(label.style, { gridRow: '1', gridColumn: 'auto' });
    return;
  }
  if (fault === 'sheet-over-map') {
    host.querySelector<HTMLElement>('.stage .map-area')!.style.right = '0';
    return;
  }
  if (fault === 'world-lost') {
    // Home's own name: Sol's opening view names it at every size.
    host.querySelector('.stage .map-captions canvas[data-caption="Earth"]')!.remove();
    return;
  }
  if (fault.startsWith('kit-')) {
    const marked = <T extends HTMLElement>(found: T | null): T => { found!.dataset.fault = fault; return found!; };
    if (fault === 'kit-unworn') marked(marked(host.querySelector<HTMLElement>('.kit-switch-track')).querySelector<HTMLElement>('canvas.kit-skin')).style.display = 'none';
    if (fault === 'kit-miswear') marked(marked(host.querySelector<HTMLElement>('.kit-button:disabled')).querySelector<HTMLElement>('canvas.kit-skin')).dataset.piece = 'button-rest';
    if (fault === 'kit-smear') { const skin = marked(host.querySelector<HTMLCanvasElement>('.kit-panel > canvas.kit-skin')); skin.width = skin.width >> 1; }
    if (fault === 'kit-prompt') marked(host.querySelector<HTMLElement>('.kit-search-box > .kit-label')).style.visibility = 'visible';
    if (fault === 'kit-soft-label') marked(host.querySelector<HTMLElement>('.kit-title .kit-label canvas')).style.imageRendering = 'auto';
    if (fault === 'kit-no-focus') host.append(make('style', '.kit-proof *, .kit-proof *:focus-visible { outline: none !important; }', {}));
    if (fault === 'kit-blend') host.append(make('style', '.kit-proof-piece > canvas { transform: translate(0.4px, 0.4px); }', {}));
    return;
  }
  if (fault === 'wide-caption') {
    const view = doc.defaultView!;
    host.querySelector('.map-captions')!.append(Object.assign(make('canvas', '', { left: '-30px', top: '240px', width: `${view.innerWidth + 60}px`, height: '16px' }),
      { width: 8, height: 2 }));
    host.querySelector<HTMLElement>('.map-captions canvas[data-fault]')!.dataset.caption = 'a planted caption wider than the view';
    return;
  }
  // A sheet in the middle of the view: solid, but for the fault that makes it see-through.
  const sheet = make('div', '', { position: 'absolute', zIndex: '9', left: '24px', top: '160px', width: '260px', padding: '8px', background: fault === 'see-through' ? 'rgba(10,16,30,.84)' : '#0a101e' });
  if (fault === 'clipped') sheet.append(make('div', 'A label too long for the box it was given', { width: '70px', whiteSpace: 'nowrap', overflow: 'hidden' }));
  if (fault === 'overlap') sheet.append(make('button', 'First', {}), make('button', 'Second', { marginLeft: '-10px' }));
  if (fault === 'small') sheet.append(make('button', 'x', { minWidth: '0', minHeight: '0', width: '30px', height: '30px', padding: '0' }));
  if (fault === 'see-through') sheet.append(make('div', 'A sheet the map shows through', {}));
  if (fault === 'no-scroll-cue') {
    const list = make('div', '', { height: '60px', overflowY: 'auto' });
    list.append(make('div', 'A list longer than its window', { height: '200px' }));
    sheet.append(list);
  }
  if (fault === 'faint-scroll-cue' || fault === 'covered-row') {
    const list = make('div', '', { height: '60px', overflowY: 'auto' });
    list.append(make('div', 'A list longer than its window', { height: '200px' }));
    if (fault === 'covered-row') list.prepend(make('button', 'x', { position: 'sticky', top: '0', float: 'right' }));
    if (fault === 'covered-row') list.append(make('button', 'A row at the foot', { float: 'right' }));
    sheet.append(list);
    host.append(sheet);
    // The game's own cue; the faint one keeps its glow and loses the line that makes it seen.
    mountScrollCue(list);
    if (fault === 'faint-scroll-cue') list.style.boxShadow = 'none';
    return;
  }
  host.append(sheet);
}
