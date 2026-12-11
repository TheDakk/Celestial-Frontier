// @vitest-environment jsdom
// The nameplate on the whole app, the Nameplate rows of Settings (the name and the plate's colour), and the
// objective chip. LEGACY celestial-frontier.html, v1.8.9: the plate 16287-16321; the Settings row 2214, 26146-26150;
// the Nameplate menu 24656-24690; the name dialog 2339-2343, 24576-24650; the chip 24981-25079.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryBackend, initializeFreshV5, type SaveStateV2 } from '@cf/persistence';
import { ASC_CHAPTERS_DATA } from '@cf/scene';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { chromeArrangement, titleDrawn } from '../src/screens/chrome';
import { chipOf, hudScreen, plateCutEarly, plateTooWide } from '../src/screens/hud';
import { HUD_CATALOG, SETTINGS_CATALOG } from '../src/screens/strings';
import { iconOrStandIn } from '@cf/art-interface';
import { LOCALIZED_ATTRIBUTES, PANEL_LAYOUT_EVENT, currentSheet, interfaceGaps, pseudoLocalize, sheetColours, useSheet } from '../src/ui';
import { NOW, SOL_ROUTE, namedState } from './save-support';
import { answerAnotherWitness, bootPage, pretendLayout, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';
const NO_NAME = 'Those characters can’t ride in a name — try letters, numbers or an emoji.';
const GOAL = ASC_CHAPTERS_DATA[0]!.goals[0]!;

/** A page on a stored expedition, past its training unless `change` says otherwise. */
async function withExpedition(change: (state: SaveStateV2) => void = () => {}, options: Parameters<typeof bootPage>[0] & { second?: boolean } = {}) {
  const backend = createMemoryBackend();
  const state = namedState('Vega');
  state.tutDone = true;
  change(state);
  state.savedView = (await bootPage()).nav.solRoute();
  expect((await initializeFreshV5(backend, { state, extensions: {} }, REGISTRY, NOW)).kind).toBe('initialized');
  if (options.second === true) await bootPage({ backend });
  const page = await bootPage({ ...options, backend });
  const pressed: Array<GameEvents['guidance:quest-log']> = [];
  page.env.bus.on('guidance:quest-log', (event) => { pressed.push(event); });
  return Object.assign(page, {
    pressed,
    plate: (): HTMLElement => document.querySelector<HTMLElement>('.hud .nameplate')!,
    chip: (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.hud [data-chip]'),
    set: <E extends HTMLElement = HTMLButtonElement>(key: string, value?: string): E =>
      page.panel().querySelector<E>(value === undefined ? `[data-set="${key}"]` : `[data-set="${key}"][data-value="${value}"]`)!,
    stored: async () => (await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state,
    /** Settings open, with its Nameplate rows unfolded. */
    customize(): void { page.openSettings(); page.control('nameplate').click(); },
  });
}
const type = (input: HTMLInputElement, value: string): void => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
const key = (target: EventTarget, name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
function shownStrings(root: Element): Set<string> {
  const out = new Set<string>();
  const walker = document.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.nodeValue ?? '').trim();
    if (text && !n.parentElement!.closest('[data-l10n-skip]')) out.add(text);
  }
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.closest('[data-l10n-skip]')) continue;
    for (const a of LOCALIZED_ATTRIBUTES) { const v = el.getAttribute(a); if (v) out.add(v); }
  }
  return out;
}

describe('the nameplate', () => {
  it('the mark before the name is the drawn icon `rank`, on the plate of the bar and on the menu\'s: a reader hears the name and the rank alone', async () => {
    interfaceGaps.icons.length = 0;
    const page = await withExpedition();
    const sheet = currentSheet();
    /** The mark of a plate: its first child, before the words. */
    const markOf = (plate: HTMLElement): HTMLElement => plate.firstElementChild as HTMLElement;
    /** What a reader is given of a plate: its text outside anything hidden from it. */
    const heard = (plate: HTMLElement): string => [...plate.childNodes].filter((node) => !(node instanceof HTMLElement && node.getAttribute('aria-hidden') === 'true')).map((node) => node.textContent).join('');
    const drawing = (name: string): Array<number | null> => Array.from(iconOrStandIn(sheet, name, { glyphs: [], icons: [], elements: [] }).pixels, (v) => (v === 0 ? null : sheetColours(sheet)[v]!));
    page.customize();
    for (const plate of [page.plate(), page.set('nameplate-preview')]) {
      const mark = markOf(plate);
      expect([mark.className, mark.getAttribute('aria-hidden'), mark.hasAttribute('role'), mark.hasAttribute('aria-label'), mark.nextSibling?.textContent]).toEqual(['icon', 'true', false, false, 'Vega — Cadet']);
      // The drawing asked for is `rank`: the sheet's own once it holds one, the stand-in until then.
      expect(paintedBy(mark.querySelector('canvas')!)).toEqual(drawing('rank'));
      expect([heard(plate), plate.textContent, plate.hasAttribute('aria-label')]).toEqual(['Vega — Cadet', 'Vega — Cadet', false]);
      // No character of a font stands for it.
      expect(plate.textContent).not.toMatch(/[\u2700-\u27bf]/u);
    }
    // While the sheet draws no `rank`, the name is among what the sheet lacks (Status counts each name once).
    expect(new Set(interfaceGaps.icons).has('rank')).toBe(!sheet.icons.has('rank'));
    // The plate is drawn again with its mark when the name changes.
    page.live.explorerName = 'Nova';
    page.env.bus.emit('settings:changed', { field: 'explorerName' });
    expect([markOf(page.plate()).className, heard(page.plate()), page.plate().querySelectorAll('.icon').length]).toEqual(['icon', 'Nova — Cadet', 1]);
    // A pack arrives whose sheet draws `rank` another way: the plate shows the pack's drawing at once, with no reload.
    const packs = { ...sheet, icons: new Map([...sheet.icons, ['rank', sheet.icons.get('settings')!]]) };
    const before = paintedBy(markOf(page.plate()).querySelector('canvas')!);
    useSheet(packs);
    try {
      page.env.bus.emit('pack:status', { name: 'interface', state: 'ready', detail: null });
      const after = paintedBy(markOf(page.plate()).querySelector('canvas')!);
      expect(after).toEqual(Array.from(packs.icons.get('rank')!.pixels, (v) => (v === 0 ? null : sheetColours(packs)[v]!)));
      expect(after).not.toEqual(before);
    } finally { useSheet(null); }
  });

  it('stands on the page from the start: the mark, the name and the rank, on the rank\'s colour with its ink', async () => {
    const page = await withExpedition();
    expect([page.plate().textContent, page.plate().style.backgroundColor, page.plate().style.color, page.plate().dataset.foil]).toEqual(['Vega — Cadet', 'rgb(159, 182, 214)', 'rgb(26, 18, 6)', 'false']);
    // A new expedition has no name yet: the plate is the rank alone (LEGACY 16320).
    const fresh = await bootPage();
    expect(document.querySelector('.hud .nameplate')!.textContent).toBe('Cadet');
    expect(fresh.live.explorerName).toBe('');
  });

  it('stands in the top bar on one line: it begins the bar at every size, and is ended by the search field, cut with an ellipsis', async () => {
    const page = await withExpedition();
    const bar = document.querySelector<HTMLElement>('.stage .hud-plate')!;
    expect([bar.contains(page.plate()), bar.dataset.layoutAllow, document.querySelector('.stage .hud-chip-slot')!.contains(page.chip())]).toEqual([true, 'ellipsis', true]);
    const rect = (el: Element, box: Partial<DOMRect>): void => { Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, ...box }) }); };
    const title = document.querySelector('#app > h1')!;
    const search = document.querySelector('.stage .search')!;
    // A wide view, the field beginning at 420 on the plate's row: the plate has from the bar's own margin to 408.
    // Whatever room the page's heading is given, the plate is not moved to the right of it: the bar draws no title.
    rect(title, { left: 12, right: 185, width: 173 });
    rect(search, { left: 420, top: 8, width: 180 });
    rect(bar, { left: 12, top: 8, bottom: 52 });
    page.env.bus.emit('layout:size-class', { sizeClass: 'wide', width: 1280, height: 800 });
    expect([bar.style.left, bar.style.maxWidth]).toEqual(['', '396px']);
    // A compact view: the same, and the field still ends it.
    rect(search, { left: 238, top: 8, width: 140 });
    page.env.bus.emit('layout:size-class', { sizeClass: 'compact', width: 390, height: 844 });
    expect([bar.style.left, bar.style.maxWidth]).toEqual(['', '214px']);
    // The narrowest screens keep the one row: the field ends the plate there too.
    rect(search, { left: 219, top: 8, width: 109 });
    page.env.bus.emit('layout:size-class', { sizeClass: 'compact', width: 340, height: 640 });
    expect(bar.style.maxWidth).toBe('195px');
  });

  it('the bar is drawn again when a pack\'s sheet comes into use, once, and never for the outcome of any other pack', async () => {
    const page = await withExpedition();
    const mark = (): Element => page.plate().firstElementChild!;
    const first = mark();
    // Several hundred packs told, none of them a sheet: the plate's mark is the node it was.
    for (let i = 0; i < 954; i++) page.env.bus.emit('pack:status', { name: `species-quadruped-${i}`, state: i % 7 === 0 ? 'standin' : 'ready', detail: null });
    expect(mark()).toBe(first);
    // The sheet in use changes: drawn again, at the change itself, and not again when that pack's outcome is told.
    try {
      useSheet({ ...currentSheet() });
      const second = mark();
      expect(second).not.toBe(first);
      page.env.bus.emit('pack:status', { name: 'interface', state: 'ready', detail: null });
      expect(mark()).toBe(second);
    } finally { useSheet(null); }
  });

  it('the plate is placed again whenever the bar changes: the view\'s size, the card or the pair, a board laid out, an art pack arriving', async () => {
    // A resize observer the test can fire: jsdom has none of its own.
    const observers: Array<{ fire(): void; targets: Element[] }> = [];
    vi.stubGlobal('ResizeObserver', class {
      private readonly targets: Element[] = [];
      constructor(listener: (entries: unknown[], observer: unknown) => void) {
        observers.push({ targets: this.targets, fire: () => { listener(this.targets.map((target) => ({ target, contentRect: target.getBoundingClientRect() })), this); } });
      }
      observe(target: Element): void { this.targets.push(target); }
      unobserve(): void {}
      disconnect(): void { this.targets.length = 0; }
    });
    try {
      const page = await withExpedition();
      const stage = document.querySelector<HTMLElement>('.stage')!;
      const bar = stage.querySelector<HTMLElement>('.hud-plate')!;
      const search = stage.querySelector('.search')!;
      const rect = (el: Element, box: Partial<DOMRect>): void => { Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, ...box }) }); };
      rect(bar, { left: 12, top: 8, bottom: 52 });
      /** The field moved to begin at `left`; what the plate's room is after `change`. */
      const after = async (left: number, change: () => void): Promise<string> => {
        rect(search, { left, top: 8, width: 140 });
        change();
        await Promise.resolve();
        return bar.style.maxWidth;
      };
      // A board laid out with no card and no pair changes nothing of the stage's own: only the event says so.
      expect(await after(500, () => { document.dispatchEvent(new Event(PANEL_LAYOUT_EVENT)); })).toBe('476px');
      expect(await after(400, () => { stage.dataset['card'] = 'open'; })).toBe('376px');
      expect(await after(300, () => { stage.dataset['pair'] = 'atlas'; })).toBe('276px');
      // An art pack's sheet coming into use; the outcome of a pack that brings no sheet moves nothing.
      expect(await after(250, () => { page.env.bus.emit('pack:status', { name: 'species-quadruped-civet', state: 'ready', detail: null }); })).toBe('276px');
      try {
        expect(await after(250, () => { useSheet({ ...currentSheet() }); })).toBe('226px');
      } finally { useSheet(null); }
      const sized = observers.filter((observer) => observer.targets.includes(stage));
      expect(sized.length).toBeGreaterThan(0);
      expect(await after(350, () => { for (const observer of sized) observer.fire(); })).toBe('326px');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Settings has the Nameplate row; Customize unfolds the plate, Change name and the eleven colours, and folds them again', async () => {
    const page = await withExpedition((state) => { state.stats = { ...state.stats, bestRank: 2 }; });
    page.openSettings();
    const customize = page.control('nameplate');
    expect([customize.textContent, customize.title, customize.getAttribute('aria-expanded'), page.set<HTMLElement>('nameplate-menu').hidden])
      .toEqual(['Customize', 'Change your explorer name and pick your nameplate color.', 'false', true]);
    customize.focus();
    customize.click();
    expect([page.control('nameplate').getAttribute('aria-expanded'), document.activeElement === page.control('nameplate'), page.set<HTMLElement>('nameplate-menu').hidden]).toEqual(['true', true, false]);
    expect([page.set('nameplate-preview').textContent, page.set('nameplate-rename').textContent]).toEqual(['Vega — Cadet', '✎ Change name']);
    const plates = [...page.panel().querySelectorAll<HTMLButtonElement>('[data-set="plate"]')];
    expect(plates.map((plate) => plate.dataset.value)).toEqual(['-1', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(plates.map((plate) => plate.disabled)).toEqual([false, false, false, false, true, true, true, true, true, true, true]);
    expect(plates.map((plate) => plate.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false']);
    expect([plates[0]!.textContent, plates[0]!.title, plates[2]!.title, plates[4]!.title]).toEqual(['A', 'Match current rank', 'Scout', 'Voyager — reach this rank to unlock']);
    expect([plates[2]!.style.backgroundColor, plates[10]!.dataset.foil]).toEqual(['rgb(127, 230, 160)', 'true']);
    expect(page.panel().textContent).toContain('Colours unlock as you climb the ranks; the iridescent foil arrives at Eternal Frontier.');
    page.control('nameplate').click();
    expect(page.set<HTMLElement>('nameplate-menu').hidden).toBe(true);
  });

  it('a colour pressed is the plate\'s at once and is stored after the save loop runs; a locked one takes no press', async () => {
    const page = await withExpedition((state) => { state.stats = { ...state.stats, bestRank: 2 }; });
    page.customize();
    page.set('plate', '2').focus();
    page.set('plate', '2').click();
    expect([page.live.nameHue, page.plate().style.backgroundColor, page.set('nameplate-preview').style.backgroundColor, page.set('plate', '2').getAttribute('aria-pressed'), page.set('plate', '-1').getAttribute('aria-pressed')])
      .toEqual([2, 'rgb(127, 208, 255)', 'rgb(127, 208, 255)', 'true', 'false']);
    expect(document.activeElement).toBe(page.set('plate', '2'));
    await page.loop.flush();
    expect((await page.stored()).nameHue).toBe(2);
    page.set('plate', '5').click();
    await page.loop.flush();
    expect([page.live.nameHue, (await page.stored()).nameHue]).toEqual([2, 2]);
    page.set('plate', '-1').click();
    await page.loop.flush();
    expect([(await page.stored()).nameHue, page.plate().style.backgroundColor]).toEqual([-1, 'rgb(159, 182, 214)']);
  });

  it('Change name opens the editor; a name is saved through a receipt, said, and worn by the plate; the focus goes back to Change name', async () => {
    const page = await withExpedition();
    page.customize();
    const committed: Array<GameEvents['outcome:committed']> = [];
    page.env.bus.on('outcome:committed', (event) => { committed.push(event); });
    page.set('nameplate-rename').click();
    const input = page.set<HTMLInputElement>('nameplate-name');
    expect([page.set('nameplate-rename').getAttribute('aria-expanded'), document.activeElement === input, input.value, input.placeholder, input.maxLength, page.set('nameplate-save').textContent, page.set('nameplate-save').disabled])
      .toEqual(['true', true, 'Vega', 'Your explorer name', 24, 'Save name', false]);
    expect(page.set<HTMLElement>('nameplate-editor').textContent).toContain('Change your explorer nameWhat shall the stars call you?');
    // Save is offered only while something of the name would be kept (LEGACY 24647).
    type(input, '  <>  ');
    expect(page.set('nameplate-save').disabled).toBe(true);
    type(input, ' Nova <Prime> ');
    expect(page.set('nameplate-save').disabled).toBe(false);
    page.set('nameplate-save').click();
    await settled();
    expect([(await page.stored()).explorerName, page.live.explorerName, committed.map((event) => event.kind)]).toEqual(['Nova Prime', 'Nova Prime', ['explorer-name']]);
    expect([page.plate().textContent, page.set('nameplate-preview').textContent, page.chrome.toast.textContent])
      .toEqual(['Nova Prime — Cadet', 'Nova Prime — Cadet', 'Welcome, Nova PrimeThe frontier is yours. Your name rides on everything you discover and share.']);
    expect([page.panel().querySelector('[data-set="nameplate-editor"]'), document.activeElement === page.set('nameplate-rename')]).toEqual([null, true]);
    // The welcome is an ordinary notice, as the legacy game's (24634): it does not push another aside.
    expect(page.chrome.toast.getAttribute('aria-live')).toBe('polite');
  });

  it('Enter saves; a name with nothing left of it is not taken and the editor says why; Escape and Cancel close the editor alone', async () => {
    const page = await withExpedition();
    page.customize();
    page.set('nameplate-rename').click();
    // Nothing typed at all: Enter does nothing, and says nothing (LEGACY 24646).
    type(page.set<HTMLInputElement>('nameplate-name'), '   ');
    key(page.set('nameplate-name'), 'Enter');
    await settled();
    expect([page.live.explorerName, page.panel().querySelector('[data-set="nameplate-error"]'), page.panel().querySelector('[data-set="nameplate-editor"]') === null]).toEqual(['Vega', null, false]);
    type(page.set<HTMLInputElement>('nameplate-name'), '<>');
    key(page.set('nameplate-name'), 'Enter');
    await settled();
    expect([page.set<HTMLElement>('nameplate-error').textContent, page.set<HTMLElement>('nameplate-error').getAttribute('role'), document.activeElement === page.set('nameplate-name'), page.live.explorerName])
      .toEqual([NO_NAME, 'alert', true, 'Vega']);
    type(page.set<HTMLInputElement>('nameplate-name'), 'Lyra');
    key(page.set('nameplate-name'), 'Enter');
    await settled();
    expect([(await page.stored()).explorerName, page.panel().querySelector('[data-set="nameplate-editor"]')]).toEqual(['Lyra', null]);
    // The name already held is welcomed again and nothing is written (LEGACY 24628-24634).
    const revision = page.runtime.revision;
    page.set('nameplate-rename').click();
    page.set('nameplate-save').click();
    await settled();
    expect([page.runtime.revision, page.chrome.toast.textContent, page.panel().querySelector('[data-set="nameplate-editor"]')])
      .toEqual([revision, 'Welcome, LyraThe frontier is yours. Your name rides on everything you discover and share.', null]);
    // Escape closes the editor and nothing else: Settings stays open.
    page.set('nameplate-rename').click();
    type(page.set<HTMLInputElement>('nameplate-name'), 'Orion');
    const escape = key(page.set('nameplate-name'), 'Escape');
    expect([escape.defaultPrevented, page.panels.openId(), page.panel().querySelector('[data-set="nameplate-editor"]'), document.activeElement === page.set('nameplate-rename')]).toEqual([true, 'settings', null, true]);
    page.set('nameplate-rename').click();
    expect(page.set<HTMLInputElement>('nameplate-name').value).toBe('Lyra');
    page.set('nameplate-cancel').click();
    expect([page.panel().querySelector('[data-set="nameplate-editor"]'), page.live.explorerName, (await page.stored()).explorerName]).toEqual([null, 'Lyra', 'Lyra']);
  });

  it('a name of "Explorer" is no name yet: the field starts empty for it (LEGACY 24578); a locked colour wears a lock', async () => {
    const page = await withExpedition((state) => { state.explorerName = 'Explorer'; state.stats = { ...state.stats, bestRank: 2 }; });
    page.customize();
    page.set('nameplate-rename').click();
    expect([page.set<HTMLInputElement>('nameplate-name').value, page.set('nameplate-save').disabled]).toEqual(['', true]);
    expect(['-1', '2', '3', '9'].map((value) => page.set('plate', value).querySelector('.icon') !== null)).toEqual([false, false, true, true]);
  });

  it('a page that cannot store the expedition refuses a name and a colour with the read-only words and changes nothing', async () => {
    const page = await withExpedition((state) => { state.stats = { ...state.stats, bestRank: 2 }; }, { second: true });
    page.customize();
    page.set('plate', '1').click();
    expect([page.chrome.toast.textContent, page.live.nameHue, page.plate().style.backgroundColor]).toEqual([READ_ONLY, -1, 'rgb(159, 182, 214)']);
    page.chrome.toast.textContent = '';
    page.set('nameplate-rename').click();
    type(page.set<HTMLInputElement>('nameplate-name'), 'Nova');
    page.set('nameplate-save').click();
    await settled();
    expect([page.chrome.toast.textContent, page.live.explorerName, (await page.stored()).explorerName, page.plate().textContent]).toEqual([READ_ONLY, 'Vega', 'Vega', 'Vega — Cadet']);
  });

  it('a name stored otherwise than it was staged stops the page: it writes no more, says so and reloads', async () => {
    const page = await withExpedition();
    answerAnotherWitness(page);
    page.customize();
    page.set('nameplate-rename').click();
    type(page.set<HTMLInputElement>('nameplate-name'), 'Nova');
    page.set('nameplate-save').click();
    await settled();
    expect([page.loop.status, page.loop.mayWrite(), page.reloads, page.chrome.toast.textContent]).toEqual(['reload-required', false, 1, 'Reload requiredAnother save authority won. This page is now read-only so no progress can be overwritten.']);
  });

  it('every string of the Nameplate rows is in the Settings catalogue and another locale rewrites each; the plate and the name are data', async () => {
    const english = await withExpedition((state) => { state.stats = { ...state.stats, bestRank: 2 }; });
    english.customize();
    english.set('nameplate-rename').click();
    type(english.set<HTMLInputElement>('nameplate-name'), '<>');
    key(english.set('nameplate-name'), 'Enter');
    await settled();
    const menu = english.set<HTMLElement>('nameplate-menu');
    const strings = [...shownStrings(menu), 'Customize', 'Nameplate', 'Change your explorer name and pick your nameplate color.'];
    expect(strings).toContain(NO_NAME);
    for (const words of strings) expect(SETTINGS_CATALOG.strings, words).toContain(words);
    const pseudo = await withExpedition((state) => { state.stats = { ...state.stats, bestRank: 2 }; }, { search: '?locale=qps-ploc' });
    pseudo.customize();
    pseudo.set('nameplate-rename').click();
    expect([pseudo.control('nameplate').textContent, pseudo.set('nameplate-rename').textContent, pseudo.set('nameplate-save').textContent, pseudo.set<HTMLInputElement>('nameplate-name').placeholder, pseudo.set('plate', '4').title])
      .toEqual([pseudoLocalize('Customize'), pseudoLocalize('✎ Change name'), pseudoLocalize('Save name'), pseudoLocalize('Your explorer name'), `Pioneer ${pseudoLocalize('— reach this rank to unlock')}`]);
    expect([pseudo.set('nameplate-preview').textContent, pseudo.plate().textContent]).toEqual(['Vega — Cadet', 'Vega — Cadet']);
    type(pseudo.set<HTMLInputElement>('nameplate-name'), 'Nova');
    pseudo.set('nameplate-save').click();
    await settled();
    expect(pseudo.chrome.toast.textContent).toBe(`${pseudoLocalize('Welcome,')} Nova${pseudoLocalize('The frontier is yours. Your name rides on everything you discover and share.')}`);
  });
});

describe('the objective chip', () => {
  it('is not shown in training; after it the chip shows the chapter\'s next goal with "p / n"', async () => {
    const training = await withExpedition((state) => { state.tutDone = false; });
    expect(training.chip()).toBeNull();
    const page = await withExpedition((state) => { state.ascProg = { [GOAL.id]: 1 }; });
    const chip = page.chip()!;
    expect([chip.dataset.chip, chip.querySelector('.chip-text')!.textContent, chip.querySelector('.chip-count')!.textContent, chip.querySelector('.chip-more')])
      .toEqual(['objective', GOAL.t.slice(0, 34), `${Math.min(1, GOAL.n)} / ${GOAL.n}`, null]);
    expect(chip.textContent).toBe(`${GOAL.t.slice(0, 34)} · ${Math.min(1, GOAL.n)} / ${GOAL.n}`);
  });

  it('an accepted charter outranks the chapter, and the others accepted are counted after it (LEGACY 24996-24999, 25062-25064)', async () => {
    const page = await withExpedition((state) => { state.chacc = ['st-mercury', 'st-land']; state.chProg = { 'st-mercury': 0 }; });
    const chip = page.chip()!;
    expect([chip.querySelector('.chip-count')!.textContent, chip.querySelector('.chip-more')!.textContent, chip.textContent!.endsWith(' · 0 / 1 +1')]).toEqual(['0 / 1', '+1', true]);
  });

  it('pressing it emits guidance:quest-log: the chip is the quest log\'s handle, and a suggestion names where it leads', async () => {
    const page = await withExpedition();
    page.chip()!.click();
    expect(page.pressed).toEqual([{ opens: null }]);
    // With no objective at all the chip offers the best action at once (LEGACY 25022-25023): here a charter to accept.
    const adrift = await withExpedition((state) => { state.ascCh = ASC_CHAPTERS_DATA.length; });
    const chip = adrift.chip()!;
    expect([chip.dataset.chip, chip.querySelector('.chip-count'), chip.querySelector('.chip-text')!.textContent!.startsWith('Accept a charter — ')]).toEqual(['suggestion', null, true]);
    chip.click();
    expect(adrift.pressed).toEqual([{ opens: 'charters' }]);
  });

  it('offers the way forward in place of the goal once the explorer has stalled (LEGACY 25052-25060)', async () => {
    const page = await withExpedition();
    expect([chipOf(page.live, 0, false)!.kind, chipOf(page.live, 0, true)!.kind]).toEqual(['objective', 'suggestion']);
    const host = document.createElement('div');
    const ctx = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    hudScreen({ live: () => page.live, activePlayMs: () => 0, stalled: () => true, locale: 'en' }).mount(host, ctx);
    expect(host.querySelector<HTMLElement>('[data-chip]')!.dataset.chip).toBe('suggestion');
  });

  it('a suggestion says where it leads: the map with nothing charted, the Star Atlas with a place charted (LEGACY 25342-25351)', async () => {
    // Three Charters accepted is the most: none waits to be accepted, so the way forward is a place to go.
    const page = await withExpedition((state) => { state.chacc = ['st-land', 'st-mercury', 'st-mine']; });
    const host = document.createElement('div');
    const ctx = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    hudScreen({ live: () => page.live, activePlayMs: () => 0, stalled: () => true, locale: 'en' }).mount(host, ctx);
    const chip = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('[data-chip]')!;
    expect(chip().querySelector('.chip-text')!.textContent).toBe('Survey a world and press Land');
    chip().click();
    page.live.logMap = [['p133', { id: 'p133', title: 'Earth' }]];
    page.env.bus.emit('save:committed', { revision: 5 });
    // A suggestion is cut at 44 characters, as the legacy chip cuts it (25056).
    expect(chip().querySelector('.chip-text')!.textContent).toBe('Land on a living world and Scavenge for flor');
    chip().click();
    expect(page.pressed).toEqual([{ opens: 'map' }, { opens: 'atlas' }]);
  });

  it('follows what is stored, keeps the focus across the redraw, and marks progress that moved on its own goal', async () => {
    const page = await withExpedition();
    page.chip()!.focus();
    page.live.ascProg = { [GOAL.id]: 1 };
    page.env.bus.emit('save:committed', { revision: 2 });
    expect([page.chip()!.querySelector('.chip-count')!.textContent, document.activeElement === page.chip(), page.chip()!.dataset.moved]).toEqual([`${Math.min(1, GOAL.n)} / ${GOAL.n}`, true, 'true']);
    // Drawn again with nothing moved, it is no longer marked.
    page.env.bus.emit('save:committed', { revision: 3 });
    expect(page.chip()!.dataset.moved).toBe('false');
    // Training begun again takes the chip away.
    page.live.tutDone = false;
    page.env.bus.emit('save:committed', { revision: 4 });
    expect(page.chip()).toBeNull();
  });

  it('its own words are in the catalogue and another locale rewrites them; the goal and the count are the game\'s', async () => {
    const english = await withExpedition((state) => { state.chacc = ['st-land', 'st-mercury']; });
    // Of everything that stands over the map, the plate included, one mark is the interface's own.
    expect([...shownStrings(document.querySelector('.hud')!)]).toEqual(['·']);
    expect(HUD_CATALOG.strings).toContain('·');
    const pseudo = await withExpedition((state) => { state.chacc = ['st-land', 'st-mercury']; }, { search: '?locale=qps-ploc' });
    expect([...shownStrings(pseudo.chip()!)]).toEqual([pseudoLocalize('·')]);
    expect([pseudo.chip()!.querySelector('.chip-count')!.textContent, pseudo.chip()!.querySelector('.chip-text')!.textContent]).toEqual(['0 / 1', english.chip()!.querySelector('.chip-text')!.textContent]);
  });

  it('the plate takes at most 58% of a view up to 900 px wide and the lesser of 38% and 340 px of a wider one, and each state says so to the layout check (LEGACY 1511 inside 1503, and 96)', async () => {
    expect([plateTooWide(208, 360), plateTooWide(209, 360), plateTooWide(198, 340)]).toEqual([null, null, null]);
    expect([plateTooWide(211, 360), plateTooWide(340, 340)]).toEqual(['the plate is 211 px wide, over 58% of a view of 360', 'the plate is 340 px wide, over 58% of a view of 340']);
    // The rule changes at the legacy game's breakpoint, 900 px, not with the size class: a tablet keeps the 58%.
    expect([[446, 768], [490, 844], [523, 900], [341, 901], [341, 1280], [341, 1920]].map(([plate, view]) => plateTooWide(plate!, view!))).toEqual([null, null, null, null, null, null]);
    expect([[448, 768], [492, 844], [525, 900], [343, 901], [343, 1280]].map(([plate, view]) => plateTooWide(plate!, view!))).toEqual([
      'the plate is 448 px wide, over 58% of a view of 768', 'the plate is 492 px wide, over 58% of a view of 844', 'the plate is 525 px wide, over 58% of a view of 900',
      'the plate is 343 px wide, over the lesser of 38% and 340 px of a view of 901', 'the plate is 343 px wide, over the lesser of 38% and 340 px of a view of 1280']);
    // A name cut short of what the rule and the bar's room both give it is said too: (plate, its words, room, view).
    expect([plateCutEarly(445, 520, 600, 768), plateCutEarly(300, 520, 300, 768), plateCutEarly(292, 292, 600, 768), plateCutEarly(340, 520, 900, 1280)]).toEqual([null, null, null, null]);
    expect([plateCutEarly(292, 520, 600, 768), plateCutEarly(321, 520, 600, 844), plateCutEarly(340, 520, 600, 900)])
      .toEqual(['the plate is cut at 292 px where a view of 768 gives it 445', 'the plate is cut at 321 px where a view of 844 gives it 490', 'the plate is cut at 340 px where a view of 900 gives it 522']);
    // Each state of the bar measures the plate that is drawn, on the view it is drawn in.
    const page = await bootPage();
    const hud = page.registry.screens().find((screen) => screen.id === 'hud')!;
    const compact = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    const plate = document.querySelector('.hud .nameplate')!;
    const wide = (width: number): void => { Object.defineProperty(plate, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 12, top: 8, right: 12 + width, bottom: 32, width, height: 24 }) }); };
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(360);
    for (const state of hud.fixtures) {
      wide(200);
      expect([state.id, state.arranged?.(document.querySelector<HTMLElement>('.stage')!, compact)]).toEqual([state.id, null]);
      wide(300);
      expect([state.id, state.arranged?.(document.querySelector<HTMLElement>('.stage')!, compact)]).toEqual([state.id, 'the plate is 300 px wide, over 58% of a view of 360']);
      // On a tablet, the same plate with its words cut where the desktop's rule would cut them.
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(768);
      wide(292);
      expect([state.id, state.arranged?.(document.querySelector<HTMLElement>('.stage')!, compact)]).toEqual([state.id, null]);
      vi.spyOn(plate, 'scrollWidth', 'get').mockReturnValue(120);
      expect([state.id, state.arranged?.(document.querySelector<HTMLElement>('.stage')!, compact)]).toEqual([state.id, 'the plate is cut at 292 px where a view of 768 gives it 445']);
      vi.spyOn(plate, 'scrollWidth', 'get').mockReturnValue(0);
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(360);
    }
  });

  it('the top bar draws no title at any size, whatever is open, and the layout check is told in every case when one is drawn (LEGACY 79)', async () => {
    const page = await bootPage();
    const app = document.getElementById('app')!;
    // The heading is still the page's, for a reader.
    const title = document.querySelector('#app > h1')!;
    expect(title.textContent).toBe('Celestial Frontier');
    const drawn = (width: number, height: number): void => { Object.defineProperty(title, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 12, top: 18, right: 12 + width, bottom: 18 + height, width, height }) }); };
    const told = (): Array<string | null> => {
      const sizes = ['compact', 'medium', 'wide'].map((sizeClass) => chromeArrangement(app, sizeClass).find(([part]) => part === 'bar')?.[1] ?? null);
      return [titleDrawn(app), ...sizes];
    };
    for (const open of [false, true]) {
      // With the map alone, and with a panel open over it: the rule is the chrome's, not one state's.
      if (open) document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
      expect(page.panels.openId()).toBe(open ? 'settings' : null);
      drawn(1, 1);
      expect(told()).toEqual([null, null, null, null]);
      drawn(184, 24);
      expect(told()).toEqual(Array.from({ length: 4 }, () => 'the top bar draws the title, 184 by 24 px'));
      drawn(1, 24);
      expect(told()[0]).toBe('the top bar draws the title, 1 by 24 px');
    }
    // The plate begins the bar: nothing moves it to the right of a title.
    expect(document.querySelector<HTMLElement>('.hud-plate')!.style.left).toBe('');
  });

  it('the page offers the nameplate and the chip to the layout check in four states', async () => {
    const page = await bootPage();
    const hud = page.registry.screens().find((screen) => screen.id === 'hud')!;
    expect(hud.fixtures.map((fixture) => fixture.id)).toEqual(['hud-objective', 'hud-charter', 'hud-charter-card', 'hud-suggestion']);
    const ctx = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    // A short ordinary name, then the longest the game keeps (24 characters).
    hud.fixtures[0]!.setup(ctx);
    expect([document.querySelector('.hud .nameplate')!.textContent, document.querySelector<HTMLElement>('.hud [data-chip]')!.dataset.chip]).toEqual(['Dakk — Cadet', 'objective']);
    hud.fixtures[1]!.setup(ctx);
    expect([document.querySelector('.hud .nameplate')!.textContent, document.querySelector('.hud .chip-more')!.textContent]).toEqual(['Wwwwwwww Mmmmmmmm Wwwwww — Cadet', '+2']);
    // The same chip for the state the layout check opens a card over.
    hud.fixtures[2]!.setup(ctx);
    expect([document.querySelector('.hud .chip-more')!.textContent, document.querySelector<HTMLElement>('.hud [data-chip]')!.dataset.chip]).toEqual(['+2', 'objective']);
    hud.fixtures[3]!.setup(ctx);
    expect(document.querySelector<HTMLElement>('.hud [data-chip]')!.dataset.chip).toBe('suggestion');
    expect(page.registry.screens().find((screen) => screen.id === 'settings')!.fixtures.map((fixture) => fixture.id)).toContain('settings-nameplate');
  });
});
