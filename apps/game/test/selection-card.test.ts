// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Descriptor } from '@cf/domain-descriptors';
import { createSearchBox } from '../src/screens/search-box';
import { createSelectionCard, type CardPorts } from '../src/screens/selection-card';
import { SURVEY_CATALOG } from '../src/screens/strings';
import type { SurveyWorld } from '../src/world';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
beforeEach(() => { document.body.innerHTML = '<button id="opener">map</button><div id="host"></div>'; });

const host = (): HTMLElement => document.getElementById('host')!;
const GALAXY: Descriptor = {
  title: 'Kaaeper <Galaxy>', sub: 'Spiral galaxy', badge: 'Home',
  rows: [['Spectral class', 'Royal Blue — Exotic', 'grade'], ['Stars', '~200 billion stars'], ['Note', 'Our home galaxy', 'note']],
  designation: { tier: 4, name: 'Exotic' },
};

describe('the survey card', () => {
  it('shows the title, the subtitle with its badge, the rarity and the rows, as text', () => {
    const changes = vi.fn();
    const card = createSelectionCard(host(), changes);
    expect([card.open, card.el.hidden, card.el.getAttribute('aria-hidden')]).toEqual([false, true, 'true']);
    card.show(GALAXY, null, null);
    expect([card.open, card.el.hidden, card.el.getAttribute('aria-hidden'), changes.mock.calls.length]).toEqual([true, false, 'false', 1]);
    expect(card.el.querySelector('h2')!.textContent).toBe('Kaaeper <Galaxy>');
    expect(card.el.querySelector('[data-sel="sub"]')!.textContent).toBe('Spiral galaxy · Home');
    expect([...card.el.querySelectorAll<HTMLElement>('.survey-row')].map((row) => [row.dataset.row, row.dataset.cls, row.lastChild!.textContent]))
      .toEqual([['Rarity', '', 'Exotic'], ['Stars', '', '~200 billion stars'], ['Note', 'note', 'Our home galaxy']]);
    expect(card.el.querySelector('[data-act="travel"]')).toBeNull();
  });

  it('a card whose rows run below its foot shows that it scrolls', async () => {
    const card = createSelectionCard(host());
    // jsdom lays nothing out: the card's window is 200 pixels over 500 of rows once it is drawn.
    Object.defineProperty(card.el, 'clientHeight', { configurable: true, get: () => 200 });
    Object.defineProperty(card.el, 'scrollHeight', { configurable: true, get: () => (card.el.childElementCount === 0 ? 200 : 500) });
    card.show(GALAXY, null, null);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(card.el.hasAttribute('data-more-below')).toBe(true);
    card.hide();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(card.el.hasAttribute('data-more-below')).toBe(false);
  });

  it('a world\'s grade is unread until the world is grounded; a grade that is missing or malformed shows none', () => {
    const card = createSelectionCard(host());
    const rarity = (d: Descriptor): boolean => { card.show(d, null, null); return card.el.querySelector('[data-row="Rarity"]') !== null; };
    // A card that knows nothing of the expedition reads a world from orbit (LEGACY 13822-13830).
    expect(rarity({ ...GALAXY, planetSeed: 133 })).toBe(true);
    expect(card.el.querySelector('[data-row="Rarity"]')!.lastChild!.textContent).toBe('Unread — land to reveal this world’s grade');
    expect(rarity({ title: 'x', rows: [] })).toBe(false);
    expect(rarity({ ...GALAXY, designation: { tier: 99, name: 'Exotic' } })).toBe(false);
    expect(rarity({ ...GALAXY, designation: { tier: 4 } })).toBe(false);
    expect(rarity(GALAXY)).toBe(true);
  });

  it('its action travels; its close control hides it and gives the focus back to what opened it', () => {
    const card = createSelectionCard(host());
    const opener = document.getElementById('opener')!;
    const run = vi.fn();
    card.show(GALAXY, { label: 'Enter galaxy', run }, opener);
    card.focusPrimary();
    const travel = card.el.querySelector<HTMLButtonElement>('[data-act="travel"]')!;
    expect([travel.textContent, document.activeElement === travel]).toEqual(['Enter galaxy', true]);
    travel.click();
    expect(run).toHaveBeenCalledOnce();
    const close = card.el.querySelector<HTMLButtonElement>('[data-survey-close]')!;
    expect(close.getAttribute('aria-label')).toBe('Close Survey card');
    close.click();
    expect([card.open, card.el.childElementCount, document.activeElement === opener]).toEqual([false, 0, true]);
    // With no action the close control is the card's first stop; a hidden card runs nothing.
    card.show(GALAXY, null, null);
    card.focusPrimary();
    expect(document.activeElement).toBe(card.el.querySelector('[data-survey-close]'));
    card.hide();
    expect([card.open, run.mock.calls.length]).toEqual([false, 1]);
  });
});

describe('the survey card of a world, from what the join knows of it', () => {
  const WORLD: Descriptor = {
    title: 'Kaum', sub: 'Terran world', planetSeed: 77, logId: 'p77', badge: 'Civilized', designation: { tier: 6, name: 'Mythic' },
    rows: [['Spectral class', 'Violet — Mythic', 'grade'], ['Climate', 'Warm, with long dry seasons'], ['Gravity', 'Light gravity'], ['Life', 'Abundant', 'bio'],
      ['Fauna', 'Grazers', 'bio', 'sp:1'], ['Flora', 'Reeds', 'bio', 'sp:2'], ['Civilization', 'The Kaumi — a river people', 'civ'], ['Tech era', 'Bronze age', 'civ']],
  };
  const world = (more: Partial<SurveyWorld> = {}): SurveyWorld => ({
    grounded: false, landed: false, known: false, biome: { name: 'Crystal world', full: 'singing glass under a hard light', rare: true },
    life: { kind: 'signatures', total: 2 }, now: { weather: 'dust', season: null, time: 'day' }, ...more,
  });
  const cardOf = (known: SurveyWorld, more: Partial<CardPorts> = {}) => {
    const ports: CardPorts = { facts: () => ({ atlas: { charted: false, fav: false, home: false }, world: known, discover: null, rosterLine: null, cardExpand: 0 }), press: vi.fn(), fold: vi.fn(), locale: 'en', ...more };
    const card = createSelectionCard(host(), () => undefined, ports);
    card.show(WORLD, null, null);
    return { card, ports, text: (name: string): string | null => card.el.querySelector<HTMLElement>(`[data-row="${name}"]`)?.textContent ?? null };
  };

  it('from orbit: named by its biome, its grade unread, its life a count of signatures, its people only signals', () => {
    const { card, text } = cardOf(world());
    expect(card.el.querySelector('[data-sel="sub"]')!.textContent).toBe('Crystal world · Civilized');
    expect([text('Rarity'), text('Biome'), text('Environment'), text('life'), text('Civilization'), text('Now')]).toEqual([
      'RarityUnread — land to reveal this world’s grade', 'Biomesinging glass under a hard light', 'EnvironmentWarm · Light gravity — land for the full survey',
      '2 life signatures — land to survey the biosphere', 'CivilizationSignals from an organized world — land to make contact', 'Nowdust storm · local day',
    ]);
    expect([card.el.querySelector('[data-fold]'), card.el.querySelector('[data-row="Tech era"]'), card.el.querySelector('.survey-tag')!.textContent]).toEqual([null, null, 'Procedural survey']);
  });

  it('stood on and its people met: the grade reads, a rare biome says so, the folds stand, and the foot says ground-surveyed', () => {
    const { card, text } = cardOf(world({ grounded: true, landed: true, known: true, life: null }));
    expect([text('Rarity'), text('Biome'), card.el.querySelector('.survey-tag')!.textContent]).toEqual(['RarityMythic', 'Biomesinging glass under a hard light — a rare kind of world', 'Ground-surveyed']);
    expect([...card.el.querySelectorAll<HTMLElement>('[data-fold]')].map((head) => [head.dataset.fold, head.getAttribute('aria-expanded')])).toEqual([['1', 'false'], ['2', 'false']]);
    expect(text('Tech era')).toBe('Tech eraBronze age');
  });

  it('the roster\'s line has one wording, the capture card\'s; where that cannot be said the fold shows none; "top 8 shown" only when more are counted', () => {
    const row = (id: string) => ({ speciesId: id, kind: 'Fauna', text: `Beast ${id}`, tier: null });
    const roster = (more: number): SurveyWorld => world({ grounded: true, life: { kind: 'roster', total: 2 + more, catalogued: 1, shown: [row('1'), row('2')], more } });
    const head = (known: SurveyWorld, rosterLine: string | null): string => {
      const { card } = cardOf(known, { facts: () => ({ atlas: null, world: known, discover: null, rosterLine, cardExpand: 0 }) });
      const text = card.el.querySelector('[data-fold="life"]')!.textContent!;
      card.hide();
      return text;
    };
    const line = '1 / 2 in your Compendium — tame and scavenge the rest · 3 attempts left';
    expect(head(roster(0), line)).toBe(`Life forms${line}`);
    expect(head(roster(4), line)).toBe(`Life forms${line} · top 8 shown`);
    expect(head(roster(0), null)).toBe('Life forms');
    expect(head(roster(4), null)).toBe('Life forms');
  });

  it('the roster\'s fold is open for one place at a time, by the card\'s id, for the session (LEGACY 13115, 14285)', () => {
    const known = world({ grounded: true, life: { kind: 'roster', total: 1, catalogued: 0, shown: [{ speciesId: '1', kind: 'Fauna', text: 'Grazers', tier: null }], more: 0 } });
    const { card } = cardOf(known);
    const open = (): string | null => card.el.querySelector('[data-fold="life"]')!.getAttribute('aria-expanded');
    card.el.querySelector<HTMLElement>('[data-fold="life"]')!.click();
    expect(open()).toBe('true');
    const OSUM = { ...WORLD, title: 'Osum', logId: 'p78', planetSeed: 78 };
    // Another place's roster is folded; the first place's is still open when its card comes back, closed or not between.
    card.show(OSUM, null, null);
    expect(open()).toBe('false');
    card.hide();
    card.show(WORLD, null, null);
    expect(open()).toBe('true');
    // Opening the other place's fold takes the one open place: the first is folded again.
    card.show(OSUM, null, null);
    card.el.querySelector<HTMLElement>('[data-fold="life"]')!.click();
    expect(open()).toBe('true');
    card.show(WORLD, null, null);
    expect(open()).toBe('false');
  });

  it('every word of those states that is the interface\'s own is in the catalogue', () => {
    for (const known of [world(), world({ grounded: true, landed: true, known: true }), world({ now: { weather: null, season: 'high summer', time: 'night' } })]) {
      const { card } = cardOf(known);
      const shown: string[] = [];
      const walker = document.createTreeWalker(card.el, 4);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const words = (n.nodeValue ?? '').trim();
        if (words && !n.parentElement!.closest('[data-l10n-skip]')) shown.push(words);
      }
      expect(shown.filter((words) => !SURVEY_CATALOG.strings.includes(words))).toEqual([]);
      expect(shown).toEqual(expect.arrayContaining(['life signatures', '— land to survey the biosphere', 'Biome']));
      card.hide();
    }
  });

  it('a press goes to the join once and the card is drawn again from what it then knows, the focus kept', async () => {
    let charted = false;
    const press = vi.fn(() => { charted = true; });
    const fold = vi.fn();
    const { card } = cardOf(world({ grounded: true }), {
      press, fold,
      facts: () => ({ atlas: { charted, fav: false, home: false }, world: world({ grounded: true }), discover: null, rosterLine: null, cardExpand: fold.mock.calls.length % 2 }),
    });
    const add = card.el.querySelector<HTMLButtonElement>('[data-act="add"]')!;
    add.focus();
    add.click();
    await Promise.resolve();
    await Promise.resolve();
    const now = card.el.querySelector<HTMLButtonElement>('[data-key="atlas"]')!;
    expect([press.mock.calls, now.dataset.act, now.textContent, document.activeElement === now]).toEqual([[['add', WORLD]], 'del', '✓ In Star Atlas', true]);
    card.el.querySelector<HTMLButtonElement>('[data-fold="1"]')!.click();
    expect([fold.mock.calls, card.el.querySelector('[data-fold="1"]')!.getAttribute('aria-expanded')]).toEqual([[[1]], 'true']);
    // Asked to refresh, the card is drawn again only when what the join knows has changed: a reader is not disturbed.
    const head = card.el.querySelector('[data-fold="1"]');
    card.refresh();
    expect(card.el.querySelector('[data-fold="1"]')).toBe(head);
    charted = false;
    card.refresh();
    expect([card.el.querySelector('[data-fold="1"]') === head, card.el.querySelector('[data-key="atlas"]')!.textContent]).toEqual([false, '+ Add to Star Atlas']);
    // A press that settles after the card has closed draws nothing.
    card.el.querySelector<HTMLButtonElement>('[data-act="land"]')!.click();
    card.hide();
    await Promise.resolve();
    await Promise.resolve();
    expect([card.open, card.el.childElementCount, press.mock.calls.length]).toEqual([false, 0, 2]);
  });
});

describe('the search field', () => {
  it('hands its text over on Enter, and clears and lets go only when that travelled', () => {
    const asked: string[] = [];
    let travels = false;
    const search = createSearchBox(host(), (text) => { asked.push(text); return travels; });
    expect(search.el.getAttribute('aria-label')).toBe('search or paste a code');
    search.el.focus();
    search.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    search.el.value = 'CF1-abc';
    search.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    search.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect([asked, search.el.value, document.activeElement === search.el]).toEqual([['CF1-abc'], 'CF1-abc', true]);
    travels = true;
    search.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect([asked.length, search.el.value, document.activeElement === search.el, search.blurIfFocused()]).toEqual([2, '', false, false]);
    search.el.focus();
    expect([search.blurIfFocused(), document.activeElement === search.el]).toEqual([true, false]);
  });
});
