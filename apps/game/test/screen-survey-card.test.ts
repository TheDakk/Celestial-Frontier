// @vitest-environment jsdom
// The survey card of a world on the whole app: its rows and folds, its life, the Now line, the Atlas row and Land.
// LEGACY celestial-frontier.html, v1.8.9, `renderPanel` 13696-14137 and the card's presses 14231-14363.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RARITY_V17 } from '@cf/domain-speciestraits';
import { biomeFor } from '@cf/domain-strays';
import { createSessionRNG } from '@cf/domain-sessionrng';
import { createMemoryBackend, initializeFreshV5, prepareF4AuthorityUpdate } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { SURVEY_CATALOG } from '../src/screens/strings';
import { LOCALIZED_ATTRIBUTES, pseudoLocalize } from '../src/ui';
import { SOL, solWorld, waveOffSession, worldFacts } from './landing-support';
import { NOW, SOL_ROUTE, dump, namedState } from './save-support';
import { canvas, card, cardTitle, key, rest, type Page } from './screen-map-support';
import { answerAnotherWitness, bootPage, pretendLayout, pretendSize, runFrames, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(800, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';
const stored = async (page: Page) => (await bootSave({ backend: page.backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state;
const control = (act: string): HTMLButtonElement => card().querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
const foldHead = (id: string): HTMLButtonElement => card().querySelector<HTMLButtonElement>(`[data-fold="${id}"]`)!;
const row = (name: string): string | null => card().querySelector<HTMLElement>(`.survey-row[data-row="${name}"]`)?.textContent ?? null;

/** A page in the Sol system with the card of the named world open, by the keyboard as a player may. */
async function withCard(world: string, options: Parameters<typeof bootPage>[0] = {}) {
  const page = await bootPage({ width: 800, height: 600, ...options });
  rest(page);
  const events = { added: [] as Array<GameEvents['atlas:add']>, surveyed: [] as Array<GameEvents['survey:done']>, arrived: [] as Array<GameEvents['landing:arrived']> };
  page.env.bus.on('atlas:add', (event) => { events.added.push(event); });
  page.env.bus.on('survey:done', (event) => { events.surveyed.push(event); });
  page.env.bus.on('landing:arrived', (event) => { events.arrived.push(event); });
  canvas().focus();
  const held = (): string => document.querySelector('.map-focus span')?.textContent ?? '';
  for (let i = 0; i < 40 && held() !== world; i++) { key(canvas(), 'ArrowRight'); runFrames(page, 1); }
  key(canvas(), 'Enter');
  await settled();
  expect(cardTitle()).toBe(world);
  return Object.assign(page, events);
}

/** Every string a reader or the eye meets in an element, leaving out the parts marked as data. */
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

describe('the survey card of Earth', () => {
  it('shows the Atlas row and Land, the grade, the environment and census folded, the scan\'s row, the Now line and how the world is known', async () => {
    await withCard('Earth');
    expect([control('add').textContent, control('add').title]).toEqual(['+ Add to Star Atlas', 'Bookmark this place — travel back anytime from the Star Atlas.']);
    expect([control('fav').textContent, control('fav').getAttribute('aria-pressed'), control('fav').getAttribute('aria-label')]).toEqual(['☆', 'false', 'Favorite — also saves to your Star Atlas']);
    expect([control('home').textContent, control('home').getAttribute('aria-pressed'), control('home').getAttribute('aria-label')]).toEqual(['⌂', 'false', 'Set as home — also saves to your Star Atlas']);
    expect([control('land').textContent, control('land').title]).toEqual(['Land', 'Drop out of orbit and stand on this world — ground surveys open a world’s secrets.']);
    // Home is grounded from the start: its grade reads, and Earth is given no biome.
    expect([row('Rarity'), row('Biome')]).toEqual(['RarityLegendary', null]);
    // Both folds are closed at first: the head gives the climate and the gravity, the rows are held back.
    const environment = foldHead('1');
    expect([environment.getAttribute('aria-expanded'), environment.textContent, environment.title]).toEqual(['false', 'EnvironmentMild · Earth-like gravity', 'The full environmental survey — atmosphere, water, weather and more']);
    const body = environment.parentElement!.querySelector<HTMLElement>('.fold-body')!;
    expect([body.hidden, [...body.querySelectorAll<HTMLElement>('.survey-row')].map((one) => one.dataset.row)])
      .toEqual([true, ['Made of', 'Atmosphere', 'Climate', 'Water', 'Gravity', 'Magnetism', 'Weather', 'Seasons']]);
    const census = foldHead('2');
    expect([census.getAttribute('aria-expanded'), census.textContent, census.title]).toEqual(['false', 'CivilizationHumanity — That’s us.', 'The census — tech era, local calendar and population']);
    expect([...census.parentElement!.querySelectorAll<HTMLElement>('.fold-body .survey-row')].map((one) => one.dataset.row)).toEqual(['Tech era', 'Local year', 'Population']);
    // Earth's strongest beast makes the scan a risk: the row says so, with its warning mark (LEGACY 13935-13941).
    expect(row('discover')).toBe('Discover Life — 19 life forms detected · 22% danger');
    expect(card().querySelector('[data-row="discover"] [title]')!.getAttribute('title')).toMatch(/^Hostile wildlife may wound you for \d+ HP — conquer the world first to discover life safely$/);
    expect(card().querySelector('[data-row="species"]')).toBeNull();
    expect(row('Now')).toMatch(/^Now(clear sky|rain|snowfall) · (spring|autumn|high summer|deep winter) · local (day|twilight|night)$/);
    expect(card().querySelector('.survey-tag')!.textContent).toBe('Procedural survey');
    // In the card's order: the life of the world, then its people and the signal (LEGACY 13994).
    const order = [...card().querySelectorAll<HTMLElement>(':scope > .survey-row, :scope > .fold')].map((one) => one.dataset.row ?? one.querySelector<HTMLElement>('.fold-head')!.dataset.fold);
    expect(order).toEqual(['Rarity', 'Life', 'Flora', 'Fauna', '1', 'Now', 'discover', '2', '⟁ Signal']);
  });

  it('opening the card is the survey: the world\'s type joins the record and the survey is said', async () => {
    const page = await withCard('Earth');
    expect(page.surveyed.map((event) => event.address.key)).toHaveLength(1);
    expect((await stored(page)).ptypesSeen).toEqual(['terran']);
  });

  it('a press on a fold opens it in place, keeps the focus on it, and its bit is stored', async () => {
    const page = await withCard('Earth');
    foldHead('1').focus();
    foldHead('1').click();
    expect([page.live.cardExpand, foldHead('1').getAttribute('aria-expanded'), foldHead('1').parentElement!.querySelector<HTMLElement>('.fold-body')!.hidden]).toEqual([1, 'true', false]);
    expect(document.activeElement).toBe(foldHead('1'));
    foldHead('2').focus();
    foldHead('2').click();
    expect([page.live.cardExpand, foldHead('2').getAttribute('aria-expanded'), document.activeElement === foldHead('2')]).toEqual([3, 'true', true]);
    await page.loop.flush();
    expect((await stored(page)).cardExpand).toBe(3);
    foldHead('1').click();
    await page.loop.flush();
    expect([(await stored(page)).cardExpand, foldHead('1').getAttribute('aria-expanded')]).toEqual([2, 'false']);
  });

  it('Add charts Earth, says atlas:add with p133, stores the row and keeps the focus; a second press removes it', async () => {
    const page = await withCard('Earth');
    control('add').focus();
    control('add').click();
    await settled();
    expect(page.added).toEqual([{ id: 'p133' }]);
    expect((await stored(page)).logMap.map(([id, entry]) => [id, entry['title'], entry['fav']])).toEqual([['p133', 'Earth', false]]);
    const charted = control('del');
    expect([charted.textContent, charted.title, document.activeElement === charted, card().querySelector('[data-act="add"]')]).toEqual(['✓ In Star Atlas', 'Remove from your Star Atlas.', true, null]);
    charted.click();
    await settled();
    expect([(await stored(page)).logMap, control('add').textContent, page.added.length]).toEqual([[], '+ Add to Star Atlas', 1]);
  });

  it('the star charts Earth, makes it a favourite and unlocks Curator; the home mark makes it home; both are stored and shown', async () => {
    const page = await withCard('Earth');
    control('fav').focus();
    control('fav').click();
    await settled();
    expect([control('fav').textContent, control('fav').getAttribute('aria-pressed'), control('fav').getAttribute('aria-label'), document.activeElement === control('fav')])
      .toEqual(['★', 'true', 'Remove favorite', true]);
    control('home').click();
    await settled();
    expect([control('home').getAttribute('aria-pressed'), control('home').getAttribute('aria-label')]).toEqual(['true', 'Clear home']);
    const state = await stored(page);
    expect([state.logMap.map(([id, entry]) => [id, entry['fav']]), state.homeId, state.unlocked.includes('curator'), page.added]).toEqual([[['p133', true]], 'p133', true, [{ id: 'p133' }]]);
    control('home').click();
    await settled();
    expect([(await stored(page)).homeId, control('home').getAttribute('aria-pressed')]).toEqual([null, 'false']);
  });

  it('the card and the Atlas follow each other: a place charted on the card joins the open Atlas, a row starred or removed there shows on the card', async () => {
    await withCard('Earth');
    document.querySelector<HTMLElement>('.dock [data-screen="atlas"]')!.click();
    expect(document.querySelector('#panel-atlas .atlas-item')).toBeNull();
    control('add').click();
    await settled();
    expect([...document.querySelectorAll<HTMLElement>('#panel-atlas .atlas-item')].map((item) => item.dataset.id)).toEqual(['p133']);
    document.querySelector<HTMLElement>('#panel-atlas [data-fav="p133"]')!.click();
    await settled();
    expect([control('fav').textContent, control('del').textContent]).toEqual(['★', '✓ In Star Atlas']);
    document.querySelector<HTMLElement>('#panel-atlas [data-del="p133"]')!.click();
    await settled();
    expect([control('fav').textContent, control('add').textContent, cardTitle()]).toEqual(['☆', '+ Add to Star Atlas', 'Earth']);
  });

  it('Land stands on Earth at once: the landing is stored and said, and the card says so', async () => {
    const page = await withCard('Earth');
    control('land').click();
    await settled();
    expect(page.arrived.map((event) => [event.address.planet.seed, event.firstLanding])).toEqual([[133, true]]);
    const state = await stored(page);
    expect(state.landed).toEqual([133]);
    expect(card().querySelector('.survey-tag')!.textContent).toBe('Ground-surveyed');
    // Home charts nothing by itself (LEGACY 13201-13202: no field samples and no Atlas entry on Earth).
    expect([state.logMap, page.added]).toEqual([[], []]);
  });

  it('after training too, standing on home charts nothing', async () => {
    const page = await withCard('Earth', { backend: await pastTraining() });
    control('land').click();
    await settled();
    expect([page.arrived.map((event) => event.address.planet.seed), (await stored(page)).logMap, page.added]).toEqual([[133], [], []]);
  });

  it('scanned, its roster folds: the first 8 species, the other 11 counted, opened for this card alone and never stored', async () => {
    const page = await withCard('Earth');
    page.live.surveyedSet = [133];
    key(document, 'Escape');
    key(canvas(), 'Enter');
    await settled();
    const life = foldHead('life');
    expect([life.getAttribute('aria-expanded'), life.title]).toEqual(['false', 'This world’s living roster — tame beasts and scavenge growths to fill your Compendium']);
    expect(life.textContent).toContain('Life forms0 / 19 in your Compendium — tame and scavenge the rest');
    expect(life.textContent).toContain(' · top 8 shown');
    const rows = [...life.parentElement!.querySelectorAll<HTMLElement>('.fold-body .survey-row')];
    expect([rows.length, rows[0]!.textContent, rows[8]!.textContent]).toEqual([9, 'FloraPersimmon — violet glass-needle thickets', '+11more species — open the Compendium to see them all']);
    expect(row('discover')).toBeNull();
    const before = await dump(page.backend);
    life.focus();
    life.click();
    expect([foldHead('life').getAttribute('aria-expanded'), document.activeElement === foldHead('life'), page.live.cardExpand]).toEqual(['true', true, 0]);
    await page.loop.flush();
    expect(await dump(page.backend)).toEqual(before);
  });

  it('every string the card shows is in its catalogue, and another locale rewrites each', async () => {
    const page = await withCard('Earth');
    page.live.cardExpand = 3;
    control('fav').click();
    await settled();
    const shown = shownStrings(card());
    // Its roster once scanned, with the rest counted; then a world read from orbit; then home stood on.
    page.live.surveyedSet = [133];
    key(document, 'Escape');
    key(canvas(), 'Enter');
    await settled();
    for (const text of shownStrings(card())) shown.add(text);
    control('land').click();
    await settled();
    for (const text of shownStrings(card())) shown.add(text);
    await withCard('Mars');
    for (const text of shownStrings(card())) shown.add(text);
    expect([...shown].filter((text) => !SURVEY_CATALOG.strings.includes(text))).toEqual([]);
    for (const text of ['✓ In Star Atlas', 'Land', 'Environment', 'Rarity', 'Now', 'Discover Life', 'Procedural survey', 'Close Survey card', 'Remove favorite',
      'Life forms', 'more species — open the Compendium to see them all', '· top 8 shown', 'Ground-surveyed', 'Biome', 'Unread — land to reveal this world’s grade', '— land for the full survey']) {
      expect(shown, text).toContain(text);
    }

    await withCard('Earth', { search: '?locale=qps-ploc' });
    expect(control('land').textContent).toBe(pseudoLocalize('Land'));
    expect(control('add').textContent).toBe(pseudoLocalize('+ Add to Star Atlas'));
    expect(foldHead('1').querySelector('.fold-key')!.textContent).toBe(pseudoLocalize('Environment'));
    // The game's own words for this world stay as generated.
    expect(card().querySelector('[data-sel="title"]')!.textContent).toBe('Earth');
  });
});

/** A stored expedition past its training, in the Sol system; `extensions` may seed its session. */
async function pastTraining(extensions: Parameters<typeof initializeFreshV5>[1]['extensions'] = {}) {
  const backend = createMemoryBackend();
  const past = namedState('Vega');
  past.tutDone = true;
  past.savedView = (await bootPage()).nav.solRoute();
  expect((await initializeFreshV5(backend, { state: past, extensions }, REGISTRY, NOW)).kind).toBe('initialized');
  return backend;
}

describe('the survey card of a world read from orbit', () => {
  it('Mars hides its grade, names its biome, sums its environment in one line and offers Land', async () => {
    const page = await withCard('Mars');
    expect(row('Rarity')).toBe('RarityUnread — land to reveal this world’s grade');
    expect(row('Biome')).toMatch(/^Biome.+/);
    expect(card().querySelector('[data-fold="1"]')).toBeNull();
    expect(row('Environment')).toMatch(/^Environment.+ — land for the full survey$/);
    expect([control('land').textContent, row('discover'), card().querySelector('[data-fold="life"]')]).toEqual(['Land', null, null]);
    // The card is named by the biome, and so is its Atlas entry (LEGACY 14135, 14410-14415).
    const mars = worldFacts(solWorld(SOL.mars));
    const biome = biomeFor(mars.planet, mars.band)!;
    expect([card().querySelector('[data-sel="sub"]')!.textContent, row('Biome')]).toEqual([biome['n'], `Biome${String(biome['f'])}`]);
    control('add').click();
    await settled();
    expect((await stored(page)).logMap.map(([id, entry]) => [id, entry['title'], entry['sub']])).toEqual([['p134', 'Mars', biome['n']]]);
  });

  it('Land on a world never stood on rolls the descent: a wave-off says so and charts nothing; a landing after training charts the world', async () => {
    // Past training, on a session whose first descent roll is a wave-off at any odds.
    const backend = await pastTraining(prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(waveOffSession(0.97)).state()).extensions);
    const page = await withCard('Mars', { backend });
    let waveOffs = 0;
    for (let press = 0; press < 8 && page.arrived.length === 0; press++) {
      page.chrome.toast.replaceChildren();
      control('land').click();
      await settled();
      if (page.arrived.length === 0) {
        waveOffs += 1;
        expect(page.chrome.toast.textContent).toMatch(/^Wave-offThe descent went sour and you pulled back to orbit.*next attempt \d+%\.$/);
        expect([page.live.logMap, card().querySelector('.survey-tag')!.textContent]).toEqual([[], 'Procedural survey']);
      }
    }
    expect(waveOffs).toBeGreaterThan(0);
    expect(page.arrived.map((event) => [event.address.planet.seed, event.firstLanding])).toEqual([[134, true]]);
    const state = await stored(page);
    expect([state.landed, state.logMap.map(([id, entry]) => [id, entry['title']]), page.added]).toEqual([[134], [['p134', 'Mars']], [{ id: 'p134' }]]);
    // Stood on, the world reads from the ground: its grade, its environment in full, and the foot of the card.
    expect(RARITY_V17.map((rarity) => `Rarity${rarity.name}`)).toContain(row('Rarity'));
    expect([card().querySelector('[data-fold="1"]') !== null, card().querySelector('.survey-tag')!.textContent, control('del').textContent])
      .toEqual([true, 'Ground-surveyed', '✓ In Star Atlas']);
  });
});

describe('an action stored otherwise than it was staged', () => {
  // The ledger of milestone 4 (tasks 18 and 19, owed to the first screen task): the page stops on a
  // `committed-convergence` answer. Storage here answers each receipt with a witness that is not the action's.
  const RELOAD = 'Reload requiredAnother save authority won. This page is now read-only so no progress can be overwritten.';
  const storeAnother = (page: Page): void => { answerAnotherWitness(page); };
  const stopped = async (page: Page): Promise<void> => {
    await settled();
    expect([page.loop.status, page.loop.mayWrite(), page.reloads, page.chrome.toast.textContent]).toEqual(['reload-required', false, 1, RELOAD]);
  };

  it('a survey: the page stops writing, says so and reloads', async () => {
    const page = await bootPage({ width: 800, height: 600 });
    rest(page);
    storeAnother(page);
    canvas().focus();
    key(canvas(), 'Enter');
    expect(cardTitle()).toBe('Earth');
    await stopped(page);
  });

  it('a change to the Atlas: the same, and the press is not shown as charted twice', async () => {
    const page = await withCard('Earth');
    storeAnother(page);
    control('add').click();
    await stopped(page);
    // The page is read-only from here: a further press is refused in the read-only words.
    page.chrome.toast.replaceChildren();
    control('fav').click();
    await settled();
    expect(page.chrome.toast.textContent).toBe(READ_ONLY);
  });

  it('a landing: the same', async () => {
    const page = await withCard('Earth');
    storeAnother(page);
    control('land').click();
    await stopped(page);
  });
});

describe('the card and a board', () => {
  // LEGACY celestial-frontier.html, v1.8.9: opening any board closes the survey card, once training is done
  // (`closePanels` 26469-26473; the card's own entry among the boards, 26459-26466).
  const open = (id: string): void => { document.querySelector<HTMLElement>(`.dock [data-screen="${id}"]`)!.click(); };
  const stage = (): HTMLElement => document.querySelector<HTMLElement>('.stage')!;

  it('on a compact and on a medium view, opening the Atlas or Settings closes the card', async () => {
    for (const [width, height] of [[390, 844], [800, 600]] as const) {
      for (const board of ['atlas', 'settings']) {
        const page = await withCard('Earth', { backend: await pastTraining(), width, height });
        open(board);
        expect([cardTitle(), page.panels.openId()], `${board} at ${width}`).toEqual([null, board]);
      }
    }
  });

  it('during training the card stays when a board opens: the lesson needs it', async () => {
    const page = await withCard('Earth', { width: 390, height: 844 });
    expect(page.live.tutDone).toBe(false);
    open('atlas');
    expect([cardTitle(), page.panels.openId()]).toEqual(['Earth', 'atlas']);
  });

  it('on a wide view of 1280 or more the Atlas stands beside the card, and any other board closes it', async () => {
    pretendSize(1280, 800);
    try {
      const page = await withCard('Earth', { backend: await pastTraining(), width: 1280, height: 800 });
      expect(stage().dataset.pair).toBeUndefined();
      open('atlas');
      expect([cardTitle(), page.panels.openId(), stage().dataset.pair]).toEqual(['Earth', 'atlas', 'atlas']);
      // Closing the Atlas, or the card, ends the pair.
      open('atlas');
      expect([cardTitle(), stage().dataset.pair]).toEqual(['Earth', undefined]);
      open('atlas');
      key(document, 'Escape');
      key(document, 'Escape');
      expect([cardTitle(), page.panels.openId(), stage().dataset.pair]).toEqual([null, null, undefined]);
      await withCard('Earth', { backend: await pastTraining(), width: 1280, height: 800 });
      open('settings');
      expect([cardTitle(), stage().dataset.pair]).toEqual([null, undefined]);
    } finally { pretendSize(800, 600); }
  });

  it('a wide view under 1280 has no room for the pair: the card yields there too', async () => {
    pretendSize(1100, 700);
    try {
      await withCard('Earth', { backend: await pastTraining(), width: 1100, height: 700 });
      open('atlas');
      expect([cardTitle(), stage().dataset.pair]).toEqual([null, undefined]);
      // Nor has a view that is broad but too low to be a wide one (a medium view, by its height).
      pretendSize(1300, 500);
      await withCard('Earth', { backend: await pastTraining(), width: 1300, height: 500 });
      expect(document.documentElement.dataset.sizeClass).toBe('medium');
      open('atlas');
      expect([cardTitle(), stage().dataset.pair]).toEqual([null, undefined]);
    } finally { pretendSize(800, 600); }
  });

  it('the map is drawn again when a board opens or closes beside the card', async () => {
    pretendSize(1280, 800);
    try {
      const page = await withCard('Earth', { backend: await pastTraining(), width: 1280, height: 800 });
      // With motion reduced the map comes to rest and asks for no frame until something changes.
      page.live.motionMode = 1;
      runFrames(page, 5);
      expect(page.frames).toHaveLength(0);
      open('atlas');
      expect(page.frames).toHaveLength(1);
      runFrames(page, 2);
      expect(page.frames).toHaveLength(0);
      open('atlas');
      expect(page.frames).toHaveLength(1);
    } finally { pretendSize(800, 600); }
  });
});

describe('the states the layout check draws', () => {
  it('the map offers the card of home with its folds open and closed and of a world read from orbit; the Atlas offers itself empty and filled', async () => {
    const page = await bootPage({ width: 800, height: 600 });
    rest(page);
    const screens = page.registry.screens();
    const ids = screens.flatMap((screen) => screen.fixtures.map((state) => state.id));
    expect(ids).toEqual(expect.arrayContaining(['survey-earth', 'survey-earth-folded', 'survey-mars', 'survey-earth-atlas', 'atlas-empty', 'atlas-three']));
    const ctx = { bus: page.env.bus, sizeClass: () => 'wide' as const, inputMode: () => 'mouse' as const };
    const state = (id: string) => screens.flatMap((screen) => screen.fixtures).find((one) => one.id === id)!;
    state('survey-mars').setup(ctx);
    expect([cardTitle(), card().querySelector('[data-fold="1"]')]).toEqual(['Mars', null]);
    state('survey-earth').setup(ctx);
    expect([cardTitle(), foldHead('1').getAttribute('aria-expanded'), foldHead('2').getAttribute('aria-expanded')]).toEqual(['Earth', 'true', 'true']);
    state('survey-earth-folded').setup(ctx);
    expect([cardTitle(), foldHead('1').getAttribute('aria-expanded'), foldHead('2').getAttribute('aria-expanded')]).toEqual(['Earth', 'false', 'false']);

    // The card with the Atlas: past training, so the card yields where the view has no room for both.
    state('survey-earth-atlas').setup(ctx);
    expect([cardTitle(), page.panels.openId(), page.live.tutDone]).toEqual([null, 'atlas', true]);
    page.panels.close();
    // The filled Atlas is a sample shown in place of the expedition's own, for as long as it is open.
    const dock = document.querySelector<HTMLElement>('.dock [data-screen="atlas"]')!;
    state('atlas-three').setup(ctx);
    dock.click();
    expect([document.querySelectorAll('#panel-atlas .atlas-item').length, dock.textContent, page.live.logMap]).toEqual([3, 'Star Atlas3', []]);
    dock.click();
    dock.click();
    expect([document.querySelector('#panel-atlas .atlas-empty') !== null, dock.textContent]).toEqual([true, 'Star Atlas0']);
  });
});

describe('a page that cannot store the expedition', () => {
  it('refuses each press of the card with the read-only words and changes nothing', async () => {
    const first = await bootPage();
    const page = await withCard('Earth', { backend: first.backend });
    expect(page.runtime.diagnostics().leaseOwned).toBe(false);
    const rows = await dump(page.backend);
    for (const press of [() => control('add').click(), () => control('fav').click(), () => control('home').click(), () => control('land').click(), () => foldHead('1').click(), () => foldHead('2').click()]) {
      page.chrome.toast.replaceChildren();
      press();
      await settled();
      expect(page.chrome.toast.textContent).toBe(READ_ONLY);
    }
    expect([page.live.cardExpand, page.live.logMap, page.live.homeId, page.live.landed, foldHead('1').getAttribute('aria-expanded'), control('add').textContent, page.added, page.arrived])
      .toEqual([0, [], null, [], 'false', '+ Add to Star Atlas', [], []]);
    expect({ ...(await dump(page.backend)), meta: null }).toEqual({ ...rows, meta: null });
  });
});
