// @vitest-environment jsdom
// The objective chip of the top bar, and what the bar tells the layout check of the plate, the title and its states.
// LEGACY celestial-frontier.html, v1.8.9: the chip 24981-25079. The nameplate itself: screen-nameplate.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ASC_CHAPTERS_DATA } from '@cf/scene';
import { chromeArrangement, titleDrawn } from '../src/screens/chrome';
import { chipOf, hudScreen, plateCutEarly, plateTooWide } from '../src/screens/hud';
import { HUD_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { shownStrings, withExpedition } from './nameplate-support';
import { bootPage, pretendLayout } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const GOAL = ASC_CHAPTERS_DATA[0]!.goals[0]!;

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
