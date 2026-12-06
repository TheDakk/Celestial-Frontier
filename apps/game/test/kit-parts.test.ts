// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { drawText, measureText } from '@cf/art-interface';
import { LABEL_TRACKING, applyDisplayScale, currentSheet, displayScale, label, labelScale, pseudoLocalize, useSheet, type TextSize } from '../src/ui';
import {
  button, countBadge, dockButton, listRow, nameplate, panel, rowRule, rowValue, scrollArea, searchField, slider, switchControl, tab, tabs, tile,
  titlePlate, viewFrame, viewingWindow, words,
} from '../src/screens/kit';
import { KIT_PROOF_FIXTURE, mountKitProof } from '../src/screens/kit-proof';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
afterEach(() => { useSheet(null); document.body.innerHTML = ''; });

const none = (): { glyphs: number[]; icons: string[]; elements: string[] } => ({ glyphs: [], icons: [], elements: [] });
const colourOf = (ramp: string, step: number): number => {
  const { palette } = currentSheet();
  return palette.colours[palette.ramps[ramp]![step]!]!;
};
/** The colours a canvas was painted in, as the pixel values of a picture in the given ramp colours. */
const painted = (canvas: HTMLCanvasElement, colours: readonly number[]): number[] => paintedBy(canvas).map((colour) => (colour === null ? 0 : colours.indexOf(colour)));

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
  it('is shown at a whole multiple: a label at --label-scale, a title at --display-scale, the words a space apart', () => {
    const plain = label('Star Atlas');
    const canvas = plain.querySelector('canvas')!;
    expect([canvas.style.width, canvas.style.height]).toEqual([`calc(${canvas.width}px * var(--scale))`, `calc(${canvas.height}px * var(--scale))`]);
    expect(plain.style.getPropertyValue('--word-gap')).toBe(`${currentSheet().font.space + 4}px`);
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
    expect(made.style.getPropertyValue('--line')).toBe(`${currentSheet().font.line}px`);
    // And text it can letter is never set in the device face.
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
    expect(sizes.map((size) => labelScale(size, 'wide'))).toEqual([1, 2, 3]);
  });
  it('is set on the root beside the display scale', () => {
    applyDisplayScale(document.documentElement, 'fs-xl', 'wide');
    expect(['--display-scale', '--label-scale'].map((name) => document.documentElement.style.getPropertyValue(name))).toEqual(['4', '3']);
    applyDisplayScale(document.documentElement, '', 'compact');
    expect(['--display-scale', '--label-scale'].map((name) => document.documentElement.style.getPropertyValue(name))).toEqual(['2', '1']);
  });
});

const skins = (el: Element): Element[] => [...el.children].filter((child) => child.classList.contains('kit-skin'));

describe('the kit\'s controls are the real ones', () => {
  it('a button is a button with its words as its name; chosen and refused are states a reader is told', () => {
    const plain = button('Field notes', { icon: 'compendium' });
    expect([plain.tagName, plain.type, plain.textContent, plain.hasAttribute('aria-pressed'), plain.disabled]).toEqual(['BUTTON', 'button', 'Field notes', false, false]);
    expect(plain.querySelectorAll('.icon[aria-hidden="true"]')).toHaveLength(1);
    expect([button('A', { chosen: true }).getAttribute('aria-pressed'), button('A', { chosen: false }).getAttribute('aria-pressed')]).toEqual(['true', 'false']);
    const refused = button('Send', { refused: true });
    expect([refused.disabled, refused.textContent, refused.querySelectorAll('.icon')].map((v) => (v instanceof NodeList ? v.length : v))).toEqual([true, 'Send', 1]);
    expect(button('Send').querySelectorAll('.icon')).toHaveLength(0);
  });
  it('every pressed thing is a button of type button with one skin, hidden from a reader, under its contents', () => {
    const made = [button('A'), tab('A', { chosen: false }), tile('A', document.createElement('i'), { chosen: false }), dockButton('A', { icon: 'atlas', chosen: false }),
      nameplate('A', 'rank'), listRow('A', { press: true }), switchControl('A', false, { on: 'On', off: 'Off' })];
    for (const control of made) {
      expect([control.tagName, (control as HTMLButtonElement).type, control.classList.contains('kit')], control.className).toEqual(['BUTTON', 'button', true]);
      const own = control.classList.contains('kit-switch') ? skins(control.querySelector('.kit-switch-track')!) : skins(control);
      expect(own.map((skin) => skin.getAttribute('aria-hidden')), control.className).toEqual(['true']);
    }
    expect(made.slice(0, 5).every((control) => control.firstElementChild!.classList.contains('kit-skin'))).toBe(true);
  });
  it('a tab, a tile and a dock button say whether they are chosen; a chosen dock button wears the brackets', () => {
    expect([tab('All', { chosen: true }), tile('Civet', document.createElement('i'), { chosen: true }), dockButton('Atlas', { icon: 'atlas', chosen: true })]
      .map((control) => control.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);
    const brackets = (control: Element): string[] => skins(control).map((skin) => (skin as HTMLElement).style.getPropertyValue('--skin')).filter((value) => value !== '');
    expect(brackets(dockButton('Atlas', { icon: 'atlas', chosen: true }))).toEqual(['var(--kp-tile-brackets)']);
    expect(brackets(dockButton('Atlas', { icon: 'atlas', chosen: false }))).toEqual([]);
  });
  it('a row of tabs is a named group', () => {
    const row = tabs('Kind of life', tab('All', { chosen: true }), tab('Fauna', { chosen: false }));
    expect([row.getAttribute('role'), row.getAttribute('aria-label'), row.querySelectorAll('button').length]).toEqual(['group', 'Kind of life', 2]);
  });
  it('a tile holds its art over a rule and its name; a dock button wears its count', () => {
    const art = document.createElement('canvas');
    const made = tile('Civet', art, { chosen: false });
    expect([made.querySelector('.kit-tile-art')!.firstChild, made.querySelector('.kit-tile-name')!.textContent, made.textContent]).toEqual([art, 'Civet', 'Civet']);
    expect(made.querySelector('[role="separator"]')).not.toBeNull();
    expect(dockButton('Compendium', { icon: 'compendium', chosen: false, count: 19 }).querySelector('.kit-badge')!.textContent).toBe('19');
    expect(dockButton('Settings', { icon: 'settings', chosen: false }).querySelector('.kit-badge')).toBeNull();
    expect(countBadge(0).textContent).toBe('0');
  });
  it('a switch is a button named for what it switches, on or off; its word is for the eye', () => {
    const on = switchControl('Sound', true, { on: 'On', off: 'Off' });
    const off = switchControl('Sound', false, { on: 'On', off: 'Off' });
    expect([on.getAttribute('aria-label'), on.getAttribute('aria-pressed'), off.getAttribute('aria-pressed')]).toEqual(['Sound', 'true', 'false']);
    expect([on.querySelector('.kit-label')!.textContent, off.querySelector('.kit-label')!.textContent]).toEqual(['On', 'Off']);
    expect(on.querySelector('.kit-label')!.getAttribute('aria-hidden')).toBe('true');
  });
  it('a slider is a range input with a name and its value', () => {
    const made = slider('Sound volume', 70);
    expect([made.tagName, made.type, made.min, made.max, made.value, made.getAttribute('aria-label')]).toEqual(['INPUT', 'range', '0', '100', '70', 'Sound volume']);
  });
  it('a search field is a search input with a name, inside its own label; its lettered prompt is for the eye', () => {
    const { el, input } = searchField('search or paste a code', 'Search');
    expect([el.tagName, input.type, input.getAttribute('aria-label'), input.placeholder, el.contains(input)]).toEqual(['LABEL', 'search', 'search or paste a code', 'Search', true]);
    const prompt = el.querySelector('.kit-label')!;
    expect([prompt.getAttribute('aria-hidden'), prompt.textContent, prompt.previousElementSibling]).toEqual(['true', 'Search', input]);
  });
  it('a row is a plain row with its own control, or one button; its value is lettered at its far end', () => {
    const control = switchControl('Sound', true, { on: 'On', off: 'Off' });
    const plain = listRow('Sound', { icon: 'settings', end: control });
    expect([plain.tagName, plain.querySelector('.kit-row-end')!.firstChild, plain.querySelector('.kit-row-words')!.textContent]).toEqual(['DIV', control, 'Sound']);
    const pressed = listRow('Motion', { end: rowValue('Auto'), press: true });
    expect([pressed.tagName, pressed.textContent]).toEqual(['BUTTON', 'MotionAuto']);
    expect(listRow('Alone').querySelector('.kit-row-end')).toBeNull();
  });
  it('a title is a heading of its level with its text; a panel, a window and a rule hold what they are given', () => {
    const title = titlePlate('Compendium', 2);
    expect([title.tagName, title.textContent, title.querySelector('.kit-label-title') !== null]).toEqual(['H2', 'Compendium', true]);
    expect(titlePlate('Settings', 1).tagName).toBe('H1');
    const inside = document.createElement('p');
    expect(panel(inside).contains(inside)).toBe(true);
    const art = document.createElement('canvas');
    const made = viewingWindow(art, 'Civet');
    // The art is under the frame, and the name over both.
    expect([...made.children].map((child) => child.className)).toEqual(['kit-window-art', 'kit-skin', 'kit kit-window-title']);
    expect([made.querySelector('.kit-window-art')!.firstChild, made.textContent]).toEqual([art, 'Civet']);
    expect(viewingWindow(art).querySelector('.kit-window-title')).toBeNull();
    expect(rowRule().getAttribute('role')).toBe('separator');
    expect([viewFrame().getAttribute('aria-hidden'), viewFrame().classList.contains('kit-view-frame')]).toEqual(['true', true]);
  });
});

describe('scrollArea', () => {
  /** jsdom lays nothing out: the sizes a browser would measure are given. */
  const sized = (area: ReturnType<typeof scrollArea>, sizes: { content: number; window: number; thumb: number }): void => {
    Object.defineProperty(area.body, 'scrollHeight', { configurable: true, value: sizes.content });
    Object.defineProperty(area.body, 'clientHeight', { configurable: true, value: sizes.window });
    const mark = area.el.querySelector<HTMLElement>('.kit-scroll-mark')!;
    Object.defineProperty(mark, 'clientHeight', { configurable: true, value: sizes.window });
    Object.defineProperty(mark.querySelector('.kit-scroll-thumb')!, 'offsetHeight', { configurable: true, value: sizes.thumb });
  };
  const scrollTo = (area: ReturnType<typeof scrollArea>, top: number): string => {
    area.body.scrollTop = top;
    area.body.dispatchEvent(new Event('scroll'));
    return area.el.querySelector<HTMLElement>('.kit-scroll-thumb')!.style.transform;
  };
  it('the thumb stands where the window is in the content, by whole pixels, from the head to the foot', () => {
    const area = scrollArea();
    document.body.append(area.el);
    sized(area, { content: 1000, window: 400, thumb: 15 });
    expect(scrollTo(area, 0)).toBe('translateY(0px)');
    expect(scrollTo(area, 600)).toBe('translateY(385px)');
    expect(scrollTo(area, 100)).toBe('translateY(64px)');
    expect(area.el.querySelector<HTMLElement>('.kit-scroll-mark')!.hidden).toBe(false);
    expect(area.el.querySelector('.kit-scroll-mark')!.getAttribute('aria-hidden')).toBe('true');
    area.dispose();
  });
  it('the mark is out of sight while everything fits, and the area wears the game\'s cue while it does not', () => {
    const area = scrollArea();
    document.body.append(area.el);
    sized(area, { content: 300, window: 400, thumb: 15 });
    scrollTo(area, 0);
    expect([area.el.querySelector<HTMLElement>('.kit-scroll-mark')!.hidden, area.body.hasAttribute('data-more-below')]).toEqual([true, false]);
    sized(area, { content: 900, window: 400, thumb: 15 });
    scrollTo(area, 0);
    expect([area.el.querySelector<HTMLElement>('.kit-scroll-mark')!.hidden, area.body.hasAttribute('data-more-below')]).toEqual([false, true]);
    area.dispose();
  });
  it('given up, it no longer follows the scroll', () => {
    const area = scrollArea();
    document.body.append(area.el);
    sized(area, { content: 1000, window: 400, thumb: 15 });
    scrollTo(area, 0);
    area.dispose();
    expect(scrollTo(area, 600)).toBe('translateY(0px)');
  });
});

describe('the proof of the kit', () => {
  const count = (host: Element, selector: string): number => host.querySelectorAll(selector).length;
  it('shows every part of the kit, in every state it has, as one modal view', () => {
    const host = document.body.appendChild(document.createElement('div'));
    mountKitProof(host, 'en');
    expect(KIT_PROOF_FIXTURE).toBe('interface-kit');
    const proof = host.querySelector('.kit-proof')!;
    expect([proof.getAttribute('role'), proof.getAttribute('aria-modal'), proof.getAttribute('aria-label')]).toEqual(['dialog', 'true', 'Interface kit proof']);
    const states = {
      panel: count(proof, '.kit-panel'), viewFrame: count(proof, '.kit-view-frame'), window: count(proof, '.kit-window'), title: count(proof, 'h2.kit-title'),
      tabRest: count(proof, '.kit-tab[aria-pressed="false"]'), tabChosen: count(proof, '.kit-tab[aria-pressed="true"]'),
      buttonRest: count(proof, '.kit-button:not([aria-pressed]):not(:disabled):not([data-kit-show])'), buttonPressed: count(proof, '.kit-button[data-kit-show="pressed"]'),
      buttonChosen: count(proof, '.kit-button[aria-pressed="true"]'), buttonRefused: count(proof, '.kit-button:disabled'), buttonFocus: count(proof, '.kit-button[data-kit-show="focus"]'),
      tileRest: count(proof, '.kit-tile[aria-pressed="false"]'), tileChosen: count(proof, '.kit-tile[aria-pressed="true"]'),
      row: count(proof, 'div.kit-row'), rowPressed: count(proof, 'button.kit-row'), switchOn: count(proof, '.kit-switch[aria-pressed="true"]'), switchOff: count(proof, '.kit-switch[aria-pressed="false"]'),
      slider: count(proof, 'input.kit-slider'), badge: count(proof, '.kit-panel > div > .kit-badge'), dockRest: count(proof, '.kit-dock[aria-pressed="false"]'),
      dockChosen: count(proof, '.kit-dock[aria-pressed="true"]'), nameplate: count(proof, '.kit-nameplate'), search: count(proof, '.kit-search input[type="search"]'),
      rule: count(proof, '.kit-panel > .kit-rule'), scrollMark: count(proof, '.kit-scroll-mark'),
    };
    expect(states).toEqual({ panel: 2, viewFrame: 1, window: 1, title: 1, tabRest: 4, tabChosen: 1, buttonRest: 1, buttonPressed: 1, buttonChosen: 1, buttonRefused: 1, buttonFocus: 1,
      tileRest: 1, tileChosen: 1, row: 3, rowPressed: 1, switchOn: 1, switchOff: 1, slider: 1, badge: 1, dockRest: 3, dockChosen: 1, nameplate: 1, search: 1, rule: 1, scrollMark: 1 });
    // A running sentence stays in the device face: it is text, not a label.
    const sentence = proof.querySelector('p')!;
    expect([sentence.textContent, sentence.className, sentence.querySelector('canvas'), sentence.closest('.kit-label')]).toEqual(['An omnivore of subterranean caverns, active only at night.', 'kit-words', null, null]);
    expect([words('A sentence.').tagName, words('A sentence.', 'span').tagName, words('A sentence.').textContent]).toEqual(['P', 'SPAN', 'A sentence.']);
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
