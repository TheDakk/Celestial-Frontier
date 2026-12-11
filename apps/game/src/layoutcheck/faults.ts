/* Faults planted on a screen so the layout check can be seen to catch each one. Never part of the game. */
import { label, mountScrollCue } from '../ui';

export const FAULTS = ['clipped', 'overlap', 'small', 'see-through', 'wide-caption', 'no-scroll-cue', 'faint-scroll-cue', 'covered-row', 'dock-beside', 'sheet-over-map', 'world-lost',
  'kit-unworn', 'kit-miswear', 'kit-smear', 'kit-prompt', 'kit-soft-label',
  'codex-tile-size', 'codex-name-out', 'codex-many-tiles', 'codex-tile-moves', 'codex-tab-hidden', 'codex-grid-far', 'codex-no-mark', 'codex-no-focus', 'codex-no-back', 'codex-bar-part', 'codex-rarest-cut', 'codex-tabs-cut', 'codex-tabs-no-cue', 'codex-specimen-out', 'codex-specimen-soft', 'codex-tile-art-out', 'codex-no-list-key', 'codex-no-nameplate', 'codex-no-travel', 'codex-dot-over-name', 'codex-plate-over', 'codex-bar-aside', 'codex-name-other', 'codex-picture-other', 'codex-specimen-turned', 'codex-scene-blank', 'codex-bar-long'] as const;
export type Fault = typeof FAULTS[number];
/** The kind of problem each planted fault must be reported as. */
export const FAULT_KINDS = Object.freeze({ clipped: 'clipped-text', overlap: 'overlap', small: 'small-target', 'see-through': 'see-through', 'wide-caption': 'wide-caption', 'no-scroll-cue': 'scroll-cue', 'faint-scroll-cue': 'scroll-cue', 'covered-row': 'overlap', 'dock-beside': 'arrangement', 'sheet-over-map': 'arrangement', 'world-lost': 'arrangement',
  'kit-unworn': 'kit', 'kit-miswear': 'kit', 'kit-smear': 'kit', 'kit-prompt': 'kit', 'kit-soft-label': 'kit',
  'codex-tile-size': 'arrangement', 'codex-name-out': 'arrangement', 'codex-many-tiles': 'arrangement', 'codex-tile-moves': 'arrangement', 'codex-tab-hidden': 'arrangement', 'codex-grid-far': 'arrangement',
  'codex-no-mark': 'arrangement', 'codex-no-focus': 'arrangement', 'codex-no-back': 'arrangement', 'codex-bar-part': 'arrangement', 'codex-rarest-cut': 'arrangement', 'codex-tabs-cut': 'arrangement', 'codex-tabs-no-cue': 'arrangement', 'codex-specimen-out': 'arrangement', 'codex-specimen-soft': 'arrangement', 'codex-tile-art-out': 'arrangement', 'codex-no-list-key': 'arrangement', 'codex-no-nameplate': 'arrangement', 'codex-no-travel': 'arrangement', 'codex-dot-over-name': 'arrangement', 'codex-plate-over': 'arrangement', 'codex-bar-aside': 'arrangement', 'codex-name-other': 'arrangement', 'codex-picture-other': 'arrangement', 'codex-specimen-turned': 'arrangement', 'codex-scene-blank': 'arrangement', 'codex-bar-long': 'arrangement' } as const);
/** The faults of the interface kit that only the tool's own proofs can see, on the kit's proof: a control that shows
 *  no hold of the keyboard (found by walking the focus), and a piece drawn between device pixels (found on a still). */
export const KIT_STILL_FAULTS = Object.freeze(['kit-no-focus', 'kit-blend'] as const);
export type KitStillFault = typeof KIT_STILL_FAULTS[number];
/** The state and the view a fault is proved on, where it is not the map of a phone: a fault of the map beside a sheet
 *  needs the sheet, and a view on which the sheet stands beside the map. */
export const FAULT_STATES = Object.freeze({ 'sheet-over-map': ['compendium-nineteen', 1280, 800], 'world-lost': ['settings', 768, 1024],
  'kit-unworn': ['interface-kit', 390, 844], 'kit-miswear': ['interface-kit', 390, 844], 'kit-smear': ['interface-kit', 390, 844],
  'kit-prompt': ['interface-kit', 390, 844], 'kit-soft-label': ['interface-kit', 390, 844],
  // The Compendium's own rules, each on a state and a view that asks it.
  'codex-tile-size': ['compendium-gallery', 390, 844], 'codex-name-out': ['compendium-gallery', 390, 844], 'codex-many-tiles': ['compendium-many', 390, 844], 'codex-tile-moves': ['compendium-many', 390, 844],
  'codex-tab-hidden': ['compendium-gallery', 390, 844], 'codex-grid-far': ['compendium-gallery', 390, 844], 'codex-no-mark': ['compendium-gallery', 844, 390], 'codex-no-focus': ['compendium-gallery', 390, 844],
  'codex-no-back': ['compendium-detail-civet', 1280, 800], 'codex-bar-part': ['compendium-detail-civet', 390, 844], 'codex-rarest-cut': ['compendium-gallery', 390, 844], 'codex-tabs-cut': ['compendium-gallery', 390, 844], 'codex-tabs-no-cue': ['compendium-gallery', 390, 844], 'codex-specimen-out': ['compendium-gallery', 390, 844], 'codex-specimen-soft': ['compendium-gallery', 390, 844], 'codex-tile-art-out': ['compendium-gallery', 390, 844], 'codex-no-list-key': ['compendium-gallery', 390, 844], 'codex-no-nameplate': ['compendium-gallery', 390, 844], 'codex-no-travel': ['compendium-detail-civet', 390, 844], 'codex-dot-over-name': ['compendium-gallery', 390, 844], 'codex-plate-over': ['compendium-gallery', 390, 844], 'codex-bar-aside': ['compendium-detail-civet', 390, 844], 'codex-name-other': ['compendium-gallery', 390, 844], 'codex-picture-other': ['compendium-gallery', 390, 844], 'codex-specimen-turned': ['compendium-gallery', 390, 844], 'codex-scene-blank': ['compendium-gallery', 390, 844], 'codex-bar-long': ['compendium-detail-civet', 390, 844] } as const);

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
  if (fault.startsWith('codex-')) {
    // On the Compendium: a tile of another size, a name pushed out of its tile, 45 tiles more than the view holds, a
    // press that moves the grid, a row of tabs scrolled off its chosen tab, the grid pushed a long way down, the
    // scroll mark taken away, the outline of a held tab and tile taken away, the card's way back hidden, a bar filled a third of a pixel more,
    // the rarest line squeezed to nothing beside the list key, the tabs of a row spread too far apart for their line, a row of tabs cut with its cue taken away,
    // the window's specimen moved out of its window, or drawn at 1.3 times; a tile's specimen moved out of its room; the list key, the window's
    // nameplate or the card's way to its world taken away; the dot of an unopened page put over its tile's name.
    // (And the faults planted below, each said where it is planted.)
    const first = host.querySelector<HTMLElement>('.codex-tile');
    const grid = host.querySelector<HTMLElement>('.codex-grid');
    if (fault === 'codex-tile-size') first!.style.height = `${first!.getBoundingClientRect().height - 30}px`;
    if (fault === 'codex-name-out') first!.querySelector<HTMLElement>('.kit-tile-name')!.style.transform = 'translateY(14px)';
    if (fault === 'codex-many-tiles') for (let i = 0; i < 45; i++) grid!.append(Object.assign(first!.cloneNode(false) as HTMLElement, { hidden: true }));
    if (fault === 'codex-tile-moves') grid!.addEventListener('click', () => { host.querySelector<HTMLElement>('.codex-gallery .kit-scroll-body')!.scrollTop += 17; });
    if (fault === 'codex-tab-hidden') { const row = host.querySelector<HTMLElement>('.codex-gallery .kit-tabs')!; row.style.maxWidth = '60px'; row.scrollLeft = row.scrollWidth; }
    if (fault === 'codex-grid-far') grid!.before(make('div', '', { height: '900px' }));
    if (fault === 'codex-no-mark') host.append(make('style', '.codex-gallery .kit-scroll-mark { display: none !important; }', {}));
    if (fault === 'codex-no-focus') host.append(make('style', '#panel-compendium .kit-tab, #panel-compendium .kit-tile { outline: none !important; }', {}));
    if (fault === 'codex-no-back') host.querySelector<HTMLElement>('[data-codex="back"]')!.style.display = 'none';
    if (fault === 'codex-rarest-cut') host.querySelector<HTMLElement>('.codex-gallery-rarest')!.style.flex = '0 0 0px';
    if (fault === 'codex-tabs-cut') host.querySelector<HTMLElement>('.codex-gallery .kit-tabs')!.style.gap = '30px';
    if (fault === 'codex-tabs-no-cue') { host.querySelector<HTMLElement>('.codex-gallery .kit-tabs')!.style.maxWidth = '200px'; host.append(make('style', '.kit-tabs::before, .kit-tabs::after { content: none !important; }', {})); }
    if (fault === 'codex-specimen-out') host.querySelector<HTMLElement>('.codex-window-specimen')!.style.left = '-60px';
    if (fault === 'codex-specimen-soft') { const art = host.querySelector<HTMLElement>('.codex-window-specimen')!; art.style.width = `${art.getBoundingClientRect().width * 1.3}px`; }
    if (fault === 'codex-tile-art-out') { const art = first!.querySelector<HTMLElement>('.kit-tile-art canvas')!; art.style.transform = 'translateY(-70%)'; art.style.position = 'relative'; art.style.top = `${-art.getBoundingClientRect().height}px`; }
    if (fault === 'codex-no-list-key') host.querySelector<HTMLElement>('[data-gallery="list"]')!.style.display = 'none';
    if (fault === 'codex-no-nameplate') host.querySelector<HTMLElement>('.codex-window-frame .kit-window-title')!.style.display = 'none';
    if (fault === 'codex-no-travel') host.querySelector<HTMLElement>('.codex-card [data-codex="travel"]')!.remove();
    if (fault === 'codex-dot-over-name') { const dot = host.querySelector<HTMLElement>('.codex-tile-unseen')!; const name = dot.parentElement!.querySelector('.kit-tile-name')!.getBoundingClientRect(); dot.style.top = `${name.top - dot.parentElement!.getBoundingClientRect().top + 2}px`; }
    // The window's nameplate moved down over its specimen.
    if (fault === 'codex-plate-over') {
      const [plate, art] = [host.querySelector<HTMLElement>('.codex-window-frame .kit-window-title')!, host.querySelector<HTMLElement>('.codex-window-specimen')!];
      const [from, to] = [plate.getBoundingClientRect(), art.getBoundingClientRect()];
      Object.assign(plate.style, { top: `${to.bottom - from.bottom - 2}px`, left: `${to.left + to.width / 2 - from.left - from.width / 2}px` });
    }
    // One stat's value given 20 px more room than the others': its bar begins left of theirs.
    if (fault === 'codex-bar-aside') { const value = host.querySelector<HTMLElement>('.codex-stat .codex-stat-value')!; value.style.minWidth = `${value.getBoundingClientRect().width + 20}px`; }
    // What the Compendium shows, not where: the window's plate lettered with another name (its own letters, turned
    // about, so the plate keeps its size); the chosen tile painted with another tile's picture; the window's specimen
    // flipped; its scene painted over in one colour; a bar filled 30 art pixels past its track.
    if (fault === 'codex-name-other') { const name = host.querySelector<HTMLElement>('.codex-gallery .codex-window-frame .kit-window-title > .kit-label')!; name.replaceWith(label([...name.textContent ?? ''].reverse().join(''))); }
    if (fault === 'codex-picture-other') {
      const inked = (tile: Element): { art: HTMLCanvasElement; image: ImageData } => { const art = tile.querySelector<HTMLCanvasElement>('.kit-tile-art canvas')!; return { art, image: art.getContext('2d')!.getImageData(0, 0, art.width, art.height) }; };
      const mine = inked(host.querySelector('.codex-tile[aria-pressed="true"]')!);
      const other = [...host.querySelectorAll('.codex-tile[aria-pressed="false"]')].map(inked).find((one) => one.art.width === mine.art.width && one.image.data.some((value, i) => value !== mine.image.data[i]))!;
      mine.art.getContext('2d')!.putImageData(other.image, 0, 0);
      for (const key of ['scale', 'wide', 'high']) mine.art.dataset[key] = other.art.dataset[key]!;
    }
    if (fault === 'codex-specimen-turned') host.querySelector<HTMLElement>('.codex-window-specimen')!.style.transform = 'scaleX(-1)';
    if (fault === 'codex-scene-blank') { const scene = host.querySelector<HTMLCanvasElement>('canvas.codex-window-scene')!; const pen = scene.getContext('2d')!; pen.fillStyle = '#27445c'; pen.fillRect(0, 0, scene.width, scene.height); }
    if (fault === 'codex-bar-long') host.querySelector<HTMLElement>('.codex-stat .codex-bar i')!.style.width = 'calc(130 * var(--kit-px))';
    if (fault === 'codex-bar-part') { const fill = host.querySelector<HTMLElement>('.codex-stat .codex-bar i')!; fill.style.width = `${fill.getBoundingClientRect().width + 0.4}px`; }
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
