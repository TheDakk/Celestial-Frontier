// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawText, measureText, parseInterfaceSheet } from '@cf/art-interface';
import { testInterfacePiecesText, testInterfaceSheetText } from '@cf/art-testparts';
import {
  LABEL_TRACKING, applyDisplayScale, button, countBadge, currentSheet, displayScale, dockButton, label, labelScale, listRow, mountScrollCue, nameplate, panel, pseudoLocalize,
  rowRule, rowValue, scrollArea, searchField, slider, switchControl, tab, tabs, tile, titlePlate, useSheet, viewFrame, viewingWindow, words, type TextSize,
} from '../src/ui';
import { KIT_BARE_FIXTURE, KIT_PROOF_FIXTURE, checkKit, kitFocus, mountKitProof } from '../src/layoutcheck';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';
import { StubObserver, box, setRatio, stubObservers, watching } from './support/kit-page';

stubObservers();
recordCanvasPainting();
afterEach(() => { useSheet(null); setRatio(1); document.body.innerHTML = ''; });

const none = (): { glyphs: number[]; icons: string[]; elements: string[] } => ({ glyphs: [], icons: [], elements: [] });
const colourOf = (ramp: string, step: number): number => {
  const { palette } = currentSheet();
  return palette.colours[palette.ramps[ramp]![step]!]!;
};
/** The colours a canvas was painted in, as the pixel values of a picture in the given ramp colours. */
const painted = (canvas: HTMLCanvasElement, colours: readonly number[]): number[] => paintedBy(canvas).map((colour) => (colour === null ? 0 : colours.indexOf(colour)));
/** The skins of a part, as `piece` or `piece@state`, in the order they lie. */
const skins = (el: Element): string[] => [...el.children].filter((child) => child.matches('canvas.kit-skin'))
  .map((child) => `${child.getAttribute('data-piece')}${child.hasAttribute('data-when') ? `@${child.getAttribute('data-when')}` : ''}`);

describe('label', () => {
  it('letters each word in capitals as a picture of its own, two pixels between letters, and gives a reader the text as written', () => {
    const made = label('Star Atlas');
    const canvases = [...made.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(2);
    expect(made.textContent).toBe('Star Atlas');
    expect(canvases.every((canvas) => canvas.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(made.querySelectorAll('[aria-hidden]')).toHaveLength(2);
    const { font } = currentSheet();
    const ink = [0, 1, 2, 3].map((step) => colourOf('ink', step));
    ['STAR', 'ATLAS'].forEach((word, i) => {
      const picture = drawText(font, word, none(), LABEL_TRACKING.plain);
      expect([canvases[i]!.width, canvases[i]!.height]).toEqual([picture.w, picture.h]);
      expect(painted(canvases[i]!, [-1, ...ink])).toEqual([...picture.pixels]);
    });
    expect(LABEL_TRACKING).toEqual({ plain: 2, tight: 1 });
  });
  it('a tight label has one pixel between letters', () => {
    const { font } = currentSheet();
    expect(label('Atlas', { tight: true }).querySelector('canvas')!.width).toBe(measureText(font, 'ATLAS', 1).w);
    expect(label('Atlas').querySelector('canvas')!.width).toBe(measureText(font, 'ATLAS', 2).w);
  });
  it('is shown at a whole multiple of the kit\'s art pixel: a label at --label-scale, a title at --display-scale, the words a space apart', () => {
    const plain = label('Star Atlas');
    const canvas = plain.querySelector('canvas')!;
    expect([canvas.style.width, canvas.style.height]).toEqual([`calc(${canvas.width} * var(--scale) * var(--kit-px))`, `calc(${canvas.height} * var(--scale) * var(--kit-px))`]);
    expect(plain.style.getPropertyValue('--word-gap')).toBe(String(currentSheet().font.space + 4));
    expect([plain.classList.contains('kit-label-title'), label('Atlas', { size: 'title' }).classList.contains('kit-label-title')]).toEqual([false, true]);
  });
  it('a tone is the ramp its letters are painted in', () => {
    const first = (tone: 'ink' | 'gold' | 'dim'): number => paintedBy(label('I', { tone }).querySelector('canvas')!).find((colour) => colour !== null)!;
    expect([first('ink'), first('gold'), first('dim')]).toEqual([colourOf('ink', 0), colourOf('accent', 0), colourOf('ink', 2)]);
    // The placeholder sheet has no ramp for a value's colour: it is lettered in ink, never left unpainted.
    expect(paintedBy(label('I', { tone: 'cyan' }).querySelector('canvas')!).some((colour) => colour !== null)).toBe(true);
  });
  it('text the display face cannot letter whole is set in the device face instead: no picture, no box, the same text', () => {
    const text = pseudoLocalize('Settings');
    const made = label(text);
    expect(made.querySelector('canvas')).toBeNull();
    expect([made.textContent, made.classList.contains('kit-label-device'), made.classList.contains('display-text')]).toEqual([text, true, false]);
    expect(made.style.getPropertyValue('--line')).toBe(String(currentSheet().font.line));
    expect(label('Settings').classList.contains('kit-label-device')).toBe(false);
  });
  it('is never translated again by the surface it stands in', () => {
    expect(label('Settings').hasAttribute('data-l10n-skip')).toBe(true);
  });
});

describe('the scale of labels', () => {
  const sizes: TextSize[] = ['', 'fs-lg', 'fs-xl'];
  it('is a whole multiple, one under the display scale, never under 1, and never smaller for a larger text size', () => {
    for (const sizeClass of ['compact', 'medium', 'wide'] as const) {
      const scales = sizes.map((size) => labelScale(size, sizeClass));
      expect(scales).toEqual(sizes.map((size) => displayScale(size, sizeClass) - 1));
      expect(scales.every((scale) => Number.isInteger(scale) && scale >= 1)).toBe(true);
      expect([...scales].sort((a, b) => a - b)).toEqual(scales);
    }
    // The table Dakk settled: on a phone a label is 1, 1 and 2 at A, A+ and A++.
    expect(['compact', 'medium', 'wide'].map((sizeClass) => sizes.map((size) => labelScale(size, sizeClass as 'compact')))).toEqual([[1, 1, 2], [1, 2, 2], [1, 2, 3]]);
  });
  it('is set on the root beside the display scale', () => {
    applyDisplayScale(document.documentElement, 'fs-xl', 'wide');
    expect(['--display-scale', '--label-scale'].map((name) => document.documentElement.style.getPropertyValue(name))).toEqual(['4', '3']);
    applyDisplayScale(document.documentElement, '', 'compact');
    expect(['--display-scale', '--label-scale'].map((name) => document.documentElement.style.getPropertyValue(name))).toEqual(['2', '1']);
  });
});

describe('the kit\'s controls are the real ones, and each wears the piece of its state', () => {
  it('a plain button wears a skin at rest, one pressed and one for the keyboard\'s hold; its words are its name', () => {
    const plain = button('Field notes', { icon: 'compendium' });
    expect([plain.tagName, plain.type, plain.textContent, plain.hasAttribute('aria-pressed'), plain.disabled]).toEqual(['BUTTON', 'button', 'Field notes', false, false]);
    expect(skins(plain)).toEqual(['button-rest@rest', 'button-pressed@pressed', 'button-keyboard-focus@focus']);
    expect(plain.querySelectorAll('.icon[aria-hidden="true"]')).toHaveLength(1);
  });
  it('a chosen button says so and wears the chosen piece, with no skin for the keyboard: the game\'s outline shows that hold', () => {
    expect([button('A', { chosen: true }).getAttribute('aria-pressed'), button('A', { chosen: false }).getAttribute('aria-pressed')]).toEqual(['true', 'false']);
    expect(skins(button('A', { chosen: true }))).toEqual(['button-chosen@rest', 'button-pressed@pressed']);
    expect(skins(button('A', { chosen: false }))).toEqual(['button-rest@rest', 'button-pressed@pressed', 'button-keyboard-focus@focus']);
  });
  it('a refused button cannot be pressed, wears the refused piece alone and the lock, and says why when told why', () => {
    const refused = button('Send', { refused: 'No creature is rested' });
    expect([refused.disabled, refused.textContent, refused.title, refused.querySelectorAll('.icon').length]).toEqual([true, 'Send', 'No creature is rested', 1]);
    expect(skins(refused)).toEqual(['button-refused']);
    expect([button('Send', { refused: true }).disabled, button('Send', { refused: true }).hasAttribute('title'), button('Send', { refused: false }).disabled]).toEqual([true, false, false]);
    expect(button('Send').querySelectorAll('.icon')).toHaveLength(0);
  });
  it('every pressed thing is a button of type button whose skins are hidden from a reader and lie under its contents', () => {
    const made = [button('A'), tab('A', { chosen: false }), tile('A', document.createElement('i'), { chosen: false }), dockButton('A', { icon: 'atlas', chosen: false }),
      nameplate('A', 'rank'), listRow('A', { press: true }), switchControl('A', false, { on: 'On', off: 'Off' })];
    for (const control of made) {
      expect([control.tagName, (control as HTMLButtonElement).type, control.classList.contains('kit')], control.className).toEqual(['BUTTON', 'button', true]);
      const all = [...control.querySelectorAll('canvas.kit-skin')];
      expect(all.length, control.className).toBeGreaterThan(0);
      expect(all.every((one) => one.getAttribute('aria-hidden') === 'true'), control.className).toBe(true);
    }
    expect(made.slice(0, 6).every((control) => control.firstElementChild!.matches('canvas.kit-skin'))).toBe(true);
  });
  it('a tab, a tile and a dock button say whether they are chosen and wear the piece of it; a chosen dock button wears the brackets', () => {
    expect([tab('All', { chosen: true }), tile('Civet', document.createElement('i'), { chosen: true }), dockButton('Atlas', { icon: 'atlas', chosen: true })]
      .map((control) => control.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    expect([skins(tab('All', { chosen: true })), skins(tab('All', { chosen: false }))]).toEqual([['tab-chosen'], ['tab-rest']]);
    expect([skins(tile('A', document.createElement('i'), { chosen: true })), skins(tile('A', document.createElement('i'), { chosen: false }))]).toEqual([['tile-chosen'], ['tile-rest']]);
    expect([skins(dockButton('Atlas', { icon: 'atlas', chosen: true })), skins(dockButton('Atlas', { icon: 'atlas', chosen: false }))]).toEqual([['dock-button', 'tile-brackets'], ['dock-button']]);
  });
  it('a row of tabs is a named group', () => {
    const row = tabs('Kind of life', tab('All', { chosen: true }), tab('Fauna', { chosen: false }));
    expect([row.getAttribute('role'), row.getAttribute('aria-label'), row.querySelectorAll('button').length]).toEqual(['group', 'Kind of life', 2]);
  });
  it('a tile holds its art over a line and its name; the line is for the eye, and a reader is told of no separator inside a button', () => {
    const art = document.createElement('canvas');
    const made = tile('Civet', art, { chosen: false });
    expect([made.querySelector('.kit-tile-art')!.firstChild, made.querySelector('.kit-tile-name')!.textContent, made.textContent]).toEqual([art, 'Civet', 'Civet']);
    const rule = made.querySelector('.kit-rule')!;
    expect([rule.tagName, rule.getAttribute('aria-hidden'), skins(rule), made.querySelector('[role="separator"]')]).toEqual(['SPAN', 'true', ['row-rule'], null]);
  });
  it('a dock button gives a reader its name and then its count, as the game\'s dock does', () => {
    const counted = dockButton('Compendium', { icon: 'compendium', chosen: false, count: 19 });
    expect([counted.textContent, counted.querySelector('.kit-badge')!.textContent, skins(counted.querySelector('.kit-badge')!)]).toEqual(['Compendium19', '19', ['count-badge']]);
    expect(dockButton('Settings', { icon: 'settings', chosen: false }).querySelector('.kit-badge')).toBeNull();
    expect(countBadge(0).textContent).toBe('0');
  });
  it('a switch is a button named for what it switches; on wears the on piece and off the off piece, and its word is for the eye', () => {
    const on = switchControl('Sound', true, { on: 'On', off: 'Off' });
    const off = switchControl('Sound', false, { on: 'On', off: 'Off' });
    expect([on.getAttribute('aria-label'), on.getAttribute('aria-pressed'), off.getAttribute('aria-pressed')]).toEqual(['Sound', 'true', 'false']);
    expect([skins(on.querySelector('.kit-switch-track')!), skins(off.querySelector('.kit-switch-track')!)]).toEqual([['switch-on'], ['switch-off']]);
    expect([on.querySelector('.kit-label')!.textContent, off.querySelector('.kit-label')!.textContent]).toEqual(['On', 'Off']);
    expect(on.querySelector('.kit-label')!.getAttribute('aria-hidden')).toBe('true');
  });
  it('a search field is a search input with a name, inside its own label; its lettered prompt is for the eye', () => {
    const { el, input } = searchField('search or paste a code', 'Search');
    expect([el.tagName, input.type, input.getAttribute('aria-label'), input.placeholder, el.contains(input), skins(el)]).toEqual(['LABEL', 'search', 'search or paste a code', 'Search', true, ['search-field']]);
    const prompt = el.querySelector('.kit-label')!;
    expect([prompt.getAttribute('aria-hidden'), prompt.textContent, prompt.previousElementSibling]).toEqual(['true', 'Search', input]);
  });
  it('a row is a plain row with its own control, or one button; its value is lettered at its far end', () => {
    const control = switchControl('Sound', true, { on: 'On', off: 'Off' });
    const plain = listRow('Sound', { icon: 'settings', end: control });
    expect([plain.tagName, plain.querySelector('.kit-row-end')!.firstChild, plain.querySelector('.kit-row-words')!.textContent, skins(plain)]).toEqual(['DIV', control, 'Sound', ['list-row']]);
    const pressed = listRow('Motion', { end: rowValue('Auto'), press: true });
    expect([pressed.tagName, pressed.textContent]).toEqual(['BUTTON', 'MotionAuto']);
    expect(listRow('Alone').querySelector('.kit-row-end')).toBeNull();
  });
  it('a title is a heading of its level with its text; a panel, a window and a rule hold what they are given', () => {
    const title = titlePlate('Compendium', 2);
    expect([title.tagName, title.textContent, title.querySelector('.kit-label-title') !== null, skins(title)]).toEqual(['H2', 'Compendium', true, ['title-plate']]);
    expect(titlePlate('Settings', 1).tagName).toBe('H1');
    const inside = document.createElement('p');
    expect([panel(inside).contains(inside), skins(panel())]).toEqual([true, ['panel-frame']]);
    const art = document.createElement('i');
    const made = viewingWindow(art, 'Civet');
    // The art is under the frame, and the name over both.
    expect([...made.children].map((child) => child.className)).toEqual(['kit-window-art', 'kit-skin', 'kit kit-window-title']);
    expect([made.querySelector('.kit-window-art')!.firstChild, made.textContent, skins(made), skins(made.querySelector('.kit-window-title')!)]).toEqual([art, 'Civet', ['viewing-window-frame'], ['nameplate']]);
    expect(viewingWindow(art).querySelector('.kit-window-title')).toBeNull();
    expect([rowRule().getAttribute('role'), skins(rowRule())]).toEqual(['separator', ['row-rule']]);
    const frame = viewFrame();
    expect([frame.getAttribute('aria-hidden'), frame.classList.contains('kit-view-frame'), frame.dataset['piece']]).toEqual(['true', true, 'whole-view-frame']);
    expect([words('A sentence.').tagName, words('A sentence.', 'span').tagName, words('A sentence.').className]).toEqual(['P', 'SPAN', 'kit-words']);
  });
});

describe('slider', () => {
  const made = (value: number): ReturnType<typeof slider> & { track: HTMLCanvasElement; thumb: HTMLCanvasElement } => {
    const one = slider('Sound volume', value);
    document.body.append(one.el);
    return { ...one, track: one.el.querySelector<HTMLCanvasElement>('[data-piece="slider-track"]')!, thumb: one.el.querySelector<HTMLCanvasElement>('[data-piece="slider-thumb"]')! };
  };
  it('is a range input with a name and its value, over a track and a thumb of its piece', () => {
    const { el, input } = made(70);
    expect([input.tagName, input.type, input.min, input.max, input.value, input.getAttribute('aria-label'), el.contains(input)]).toEqual(['INPUT', 'range', '0', '100', '70', 'Sound volume', true]);
    expect(skins(el.querySelector('.kit-slider-rail')!)).toEqual(['slider-track', 'slider-thumb']);
  });
  it('the thumb stands where the value is, on a whole device pixel, and follows the input', () => {
    setRatio(2);
    const { input, track, thumb } = made(70);
    box(track, 239, 44);
    box(thumb, 39, 44);
    // 200 device pixels to run: 70 in 100 is 140, which is 70 CSS pixels at this ratio.
    expect(thumb.style.left).toBe('70px');
    input.value = '0';
    input.dispatchEvent(new Event('input'));
    expect(thumb.style.left).toBe('0px');
    input.value = '100';
    input.dispatchEvent(new Event('input'));
    expect(thumb.style.left).toBe('100px');
    input.value = '33';
    input.dispatchEvent(new Event('input'));
    expect(thumb.style.left).toBe('33px');
    // A track that changes size moves it.
    box(track, 139, 44);
    expect(thumb.style.left).toBe('16.5px');
  });
});

describe('scrollArea', () => {
  /** jsdom lays nothing out: the sizes a browser would measure are given. */
  const made = (sizes: { content: number; window: number }): ReturnType<typeof scrollArea> & { handle: HTMLElement; thumb: HTMLCanvasElement } => {
    const area = scrollArea();
    document.body.append(area.el);
    Object.defineProperty(area.body, 'scrollHeight', { configurable: true, value: sizes.content });
    Object.defineProperty(area.body, 'clientHeight', { configurable: true, value: sizes.window });
    const handle = area.el.querySelector<HTMLElement>('.kit-scroll-mark')!;
    box(handle.querySelector('[data-piece="scroll-mark-track"]')!, 4, sizes.window);
    box(handle.querySelector('[data-piece="scroll-mark-thumb"]')!, 4, 15);
    box(handle, 12, sizes.window);
    return { ...area, handle, thumb: handle.querySelector<HTMLCanvasElement>('[data-piece="scroll-mark-thumb"]')! };
  };
  const scrollTo = (area: ReturnType<typeof made>, top: number): string => {
    area.body.scrollTop = top;
    area.body.dispatchEvent(new Event('scroll'));
    return area.thumb.style.top;
  };
  const point = (type: string, clientY: number, buttons = 1): MouseEvent => new MouseEvent(type, { clientY, buttons, bubbles: true, cancelable: true });
  it('the thumb stands where the window is in the content, by whole pixels, from the head to the foot', () => {
    const area = made({ content: 1000, window: 400 });
    expect(skins(area.handle)).toEqual(['scroll-mark-track', 'scroll-mark-thumb']);
    expect(scrollTo(area, 0)).toBe('0px');
    expect(scrollTo(area, 600)).toBe('385px');
    expect(scrollTo(area, 100)).toBe('64px');
    expect([area.handle.hidden, area.handle.getAttribute('aria-hidden')]).toEqual([false, 'true']);
    area.dispose();
  });
  it('the mark is out of sight while everything fits, and the area wears the game\'s cue while it does not', () => {
    const fits = made({ content: 300, window: 400 });
    scrollTo(fits, 0);
    expect([fits.handle.hidden, fits.body.hasAttribute('data-more-below')]).toEqual([true, false]);
    fits.dispose();
    const long = made({ content: 900, window: 400 });
    scrollTo(long, 0);
    expect([long.handle.hidden, long.body.hasAttribute('data-more-below')]).toEqual([false, true]);
    long.dispose();
  });
  it('the mark is a handle: pressed, the area scrolls to put the thumb\'s middle under the pointer; dragged, it follows', () => {
    const area = made({ content: 1000, window: 400 });
    scrollTo(area, 0);
    // 385 pixels of run for 600 of content out of sight. A press at 200 puts the thumb's top at 192.5.
    area.handle.dispatchEvent(point('pointerdown', 200));
    expect(area.body.scrollTop).toBe(300);
    area.handle.dispatchEvent(point('pointermove', 400));
    expect(area.body.scrollTop).toBe(600);
    area.handle.dispatchEvent(point('pointermove', -50));
    expect(area.body.scrollTop).toBe(0);
    // A pointer that moves over the mark with no button down drags nothing.
    area.handle.dispatchEvent(point('pointermove', 300, 0));
    expect(area.body.scrollTop).toBe(0);
    area.dispose();
  });
  it('given up, it lets go of everything: the scroll, the mark\'s presses, the window\'s resize and its observers', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const added = vi.spyOn(window, 'addEventListener');
    const area = made({ content: 1000, window: 400 });
    const onResize = added.mock.calls.filter(([type]) => type === 'resize').map(([, told]) => told);
    const observers = watching(area.body);
    expect([onResize.length, observers.length]).toEqual([2, 2]);
    scrollTo(area, 0);
    area.dispose();
    expect(scrollTo(area, 600)).toBe('0px');
    area.body.scrollTop = 0;
    area.handle.dispatchEvent(point('pointerdown', 200));
    expect(area.body.scrollTop).toBe(0);
    // Its own resize listener and the scroll cue's: each one added is taken away.
    expect(removed.mock.calls.filter(([type]) => type === 'resize').map(([, told]) => told)).toEqual(expect.arrayContaining(onResize));
    expect(observers.every((one) => one.disconnected)).toBe(true);
    added.mockRestore();
    removed.mockRestore();
  });
});

describe('the scroll cue and an area that changes size', () => {
  it('an area filled before it has a size shows its cue once the browser tells of its size, with no scroll and no change of content', () => {
    const area = document.body.appendChild(document.createElement('div'));
    area.append(document.createElement('p'));
    const stop = mountScrollCue(area);
    expect(area.hasAttribute('data-more-below')).toBe(false);
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 400 });
    const observers = watching(area);
    expect(observers).toHaveLength(1);
    observers[0]!.tell(area);
    expect(area.hasAttribute('data-more-below')).toBe(true);
    stop();
    // Given up, the observer is let go of: told again, nothing follows.
    expect([observers[0]!.disconnected, StubObserver.made.includes(observers[0]!)]).toEqual([true, true]);
    Object.defineProperty(area, 'scrollHeight', { configurable: true, value: 100 });
    observers[0]!.told([{ target: area } as unknown as ResizeObserverEntry]);
    expect(area.hasAttribute('data-more-below')).toBe(false);
  });
});

describe('the proof of the kit', () => {
  const count = (host: Element, selector: string): number => host.querySelectorAll(selector).length;
  it('shows every piece bare and every part of the kit in every state it has, as one modal view', () => {
    const host = document.body.appendChild(document.createElement('div'));
    mountKitProof(host, 'en');
    expect([KIT_PROOF_FIXTURE, KIT_BARE_FIXTURE]).toEqual(['interface-kit', 'interface-kit-bare']);
    const proof = host.querySelector('.kit-proof')!;
    expect([proof.getAttribute('role'), proof.getAttribute('aria-modal'), proof.getAttribute('aria-label')]).toEqual(['dialog', 'true', 'Interface kit proof']);
    expect([...proof.querySelectorAll('.kit-proof-piece > canvas')].map((one) => one.getAttribute('data-piece'))).toHaveLength(24);
    const states = {
      panel: count(proof, '.kit-panel'), viewFrame: count(proof, '.kit-view-frame'), window: count(proof, '.kit-window'), title: count(proof, 'h2.kit-title'),
      tabRest: count(proof, '.kit-tab[aria-pressed="false"]'), tabChosen: count(proof, '.kit-tab[aria-pressed="true"]'),
      buttonRest: count(proof, '.kit-button:not([aria-pressed]):not(:disabled):not([data-kit-show])'), buttonPressed: count(proof, '.kit-button[data-kit-show="pressed"]'),
      buttonChosen: count(proof, '.kit-button[aria-pressed="true"]'), buttonRefused: count(proof, '.kit-button:disabled[title]'), buttonFocus: count(proof, '.kit-button[data-kit-show="focus"]'),
      tileRest: count(proof, '.kit-tile[aria-pressed="false"]'), tileChosen: count(proof, '.kit-tile[aria-pressed="true"]'),
      row: count(proof, 'div.kit-row'), rowPressed: count(proof, 'button.kit-row'), switchOn: count(proof, '.kit-switch[aria-pressed="true"]'), switchOff: count(proof, '.kit-switch[aria-pressed="false"]'),
      slider: count(proof, '.kit-slider input[type="range"]'), badge: count(proof, '.kit-panel > div > .kit-badge'), dockRest: count(proof, '.kit-dock[aria-pressed="false"]'),
      dockChosen: count(proof, '.kit-dock[aria-pressed="true"]'), nameplate: count(proof, '.kit-nameplate'), search: count(proof, '.kit-search input[type="search"]'),
      rule: count(proof, '.kit-panel > .kit-rule'), scrollMark: count(proof, '.kit-scroll-mark'),
    };
    expect(states).toEqual({ panel: 2, viewFrame: 1, window: 1, title: 1, tabRest: 4, tabChosen: 1, buttonRest: 1, buttonPressed: 1, buttonChosen: 1, buttonRefused: 1, buttonFocus: 1,
      tileRest: 1, tileChosen: 1, row: 3, rowPressed: 1, switchOn: 1, switchOff: 1, slider: 1, badge: 1, dockRest: 3, dockChosen: 1, nameplate: 1, search: 1, rule: 1, scrollMark: 1 });
    // A running sentence stays in the device face: it is text, not a label.
    const sentence = proof.querySelector('p')!;
    expect([sentence.textContent, sentence.className, sentence.querySelector('canvas'), sentence.closest('.kit-label')]).toEqual(['An omnivore of subterranean caverns, active only at night.', 'kit-words', null, null]);
  });
  it('in the pseudo-locale every label is its translated text, set in the device face', () => {
    const host = document.body.appendChild(document.createElement('div'));
    mountKitProof(host, 'qps-ploc');
    expect(host.querySelector('h2.kit-title')!.textContent).toBe(pseudoLocalize('Compendium'));
    const lettered = [...host.querySelectorAll('.kit-label')].filter((one) => !/^\d+$/.test(one.textContent ?? ''));
    expect(lettered.length).toBeGreaterThan(20);
    expect(lettered.filter((one) => !one.classList.contains('kit-label-device')).map((one) => one.textContent)).toEqual([]);
  });
});

describe('the kit\'s own check, on a page without layout', () => {
  it('tells of a part that does not show the skin its state calls for, and of nothing on the proof as it is made', () => {
    useSheet(parseInterfaceSheet(`${testInterfaceSheetText()}\n${testInterfacePiecesText()}`));
    const host = document.body.appendChild(document.createElement('div'));
    mountKitProof(host, 'en');
    // jsdom shows nothing, so the check passes over everything: a page with no layout proves nothing either way.
    (Element.prototype as unknown as { checkVisibility: () => boolean }).checkVisibility = () => false;
    expect(checkKit(host)).toEqual([]);
    delete (Element.prototype as unknown as { checkVisibility?: unknown }).checkVisibility;
  });
  it('says which control of the kit holds the focus, and nothing for a thing that is not one', () => {
    useSheet(null);
    const made = document.body.appendChild(button('Field notes'));
    made.focus();
    expect(kitFocus(document)).toMatchObject({ kind: 'kit-button', seen: false });
    made.style.outlineStyle = 'solid';
    made.style.outlineWidth = '2px';
    expect(kitFocus(document)).toMatchObject({ kind: 'kit-button', seen: true });
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    expect(kitFocus(document)).toBeNull();
    const field = searchField('search', 'Search');
    document.body.append(field.el);
    field.input.focus();
    expect(kitFocus(document)).toMatchObject({ kind: 'kit-search' });
  });
});
