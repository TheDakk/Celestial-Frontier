// @vitest-environment jsdom
// The Star Atlas on the whole app: its list and chart, its lenses, travel, the star, the home mark, removal and undo.
// LEGACY celestial-frontier.html, v1.8.9: `renderLog` 14515-14586, the Atlas's presses 14587-14649, the undo 15827-15838.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryBackend, initializeFreshV5 } from '@cf/persistence';
import { ascHintFor } from '@cf/scene';
import { ATLAS_CHART_COLOURS, atlasChart, atlasEntryOf, atlasRows } from '../src/atlas';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { ATLAS_CATALOG } from '../src/screens/strings';
import { LOCALIZED_ATTRIBUTES, interfaceGaps, pseudoLocalize } from '../src/ui';
import { HOME as HOME_GALAXY, SOL as SOL_STAR } from './nav-support';
import { NOW, SOL_ROUTE, dump, namedState } from './save-support';
import { answerAnotherWitness, bootPage, pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(400, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';
const gal = { x: HOME_GALAXY.x, y: HOME_GALAXY.y, seed: HOME_GALAXY.seed };
const sol = { x: SOL_STAR.x, y: SOL_STAR.y, seed: SOL_STAR.seed };
const entry = (logId: string, title: string, where: unknown, t: number, more: Record<string, unknown> = {}): [string, Record<string, unknown>] =>
  [logId, { ...atlasEntryOf({ logId, title, sub: `About ${title}`, where }, null, t)!, ...more }];
const EARTH = entry('p133', 'Earth', { type: 'planet', gal, star: sol, pseed: 133 }, NOW + 1, { badge: 'Home' });
const SUN = entry(`s${sol.seed}`, 'Sun (Sol)', { type: 'star', gal, star: sol }, NOW + 2, { fav: true });
const MILKY = entry(`g${gal.seed}`, 'Milky Way', { type: 'galaxy', gal }, NOW + 3);

/** A page on a stored expedition whose Atlas holds these rows, with the Atlas open. */
async function withAtlas(rows: Array<[string, Record<string, unknown>]>, options: { homeId?: string | null; landed?: number[]; search?: string; second?: boolean; closed?: boolean } = {}) {
  const backend = createMemoryBackend();
  const state = namedState('Vega');
  state.logMap = rows;
  state.homeId = options.homeId ?? null;
  state.landed = options.landed ?? [];
  state.savedView = (await bootPage()).nav.solRoute();
  expect((await initializeFreshV5(backend, { state, extensions: {} }, REGISTRY, NOW)).kind).toBe('initialized');
  if (options.second === true) await bootPage({ backend });
  const page = await bootPage({ backend, search: options.search ?? '' });
  const opened: Array<GameEvents['atlas:open']> = [];
  page.env.bus.on('atlas:open', (event) => { opened.push(event); });
  const button = document.querySelector<HTMLElement>('.dock [data-screen="atlas"]')!;
  if (options.closed !== true) button.click();
  const body = (): HTMLElement => document.querySelector<HTMLElement>('#panel-atlas .panel-body')!;
  return Object.assign(page, {
    opened, button, body,
    q: <E extends HTMLElement = HTMLButtonElement>(selector: string): E => body().querySelector<E>(selector)!,
    items: (): string[] => [...body().querySelectorAll<HTMLElement>('.atlas-item')].map((item) => item.dataset.id!),
    stored: async () => (await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state,
  });
}
const marks = (state: Parameters<typeof atlasRows>[0]) => atlasRows(state).map((row) => `${row.id}${row.fav ? '*' : ''}${row.home ? '^' : ''}`).sort();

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

describe('the Star Atlas', () => {
  it('is in the dock with its count; opening and closing it say atlas:open', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY]);
    expect([page.button.textContent, page.panels.openId(), document.querySelector('#panel-atlas .sheet-title')!.textContent]).toEqual(['Star Atlas3', 'atlas', 'Star Atlas']);
    expect(page.opened).toEqual([{ open: true }]);
    page.button.click();
    expect([page.panels.openId(), page.opened]).toEqual([null, [{ open: true }, { open: false }]]);
    // Only a press of the dock's button says it (LEGACY 14644-14649): the Atlas closed by its own close control,
    // by Escape, by another board or by travelling (`goTo` 15554) says nothing.
    page.opened.length = 0;
    page.button.click();
    document.querySelector<HTMLElement>('#panel-atlas [data-pnx]')!.click();
    page.button.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    page.button.click();
    document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!.click();
    page.button.click();
    page.q('[data-travel="p133"]').click();
    expect([page.panels.openId(), page.opened]).toEqual([null, Array(4).fill({ open: true })]);
  });

  it('the dock wears the count from the start, before the Atlas is ever opened', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { closed: true });
    expect([page.button.textContent, page.panels.openId(), page.opened]).toEqual(['Star Atlas3', null, []]);
    // A page that stores nothing has it too: the count does not wait for a save.
    expect((await withAtlas([EARTH, SUN], { closed: true, second: true })).button.textContent).toBe('Star Atlas2');
  });

  it('an empty Atlas says how to fill it', async () => {
    const page = await withAtlas([]);
    expect(page.button.textContent).toBe('Star Atlas0');
    expect(page.q<HTMLElement>('.atlas-empty').textContent)
      .toBe('Nothing saved yet.Open any survey and press + Add to Star Atlas.Star your favorites and set a home, then jump between them from here.');
    expect(page.body().querySelector('[data-view], [data-filter], .atlas-item')).toBeNull();
  });

  it('lists home first, then favourites, then the newest, each with its name, its line, its badge and its three marks', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: 'p133' });
    expect(page.items()).toEqual(['p133', `s${sol.seed}`, `g${gal.seed}`]);
    const earth = page.q<HTMLElement>('.atlas-item[data-id="p133"]');
    expect([earth.classList.contains('is-home'), earth.querySelector('.atlas-name')!.textContent, earth.querySelector('.atlas-sub')!.textContent, earth.querySelector('.atlas-badge')])
      .toEqual([true, '⌂Earth', 'About Earth', null]);
    expect(page.q('[data-travel="p133"]').getAttribute('aria-label')).toBe('Travel to Earth');
    const sun = page.q<HTMLElement>(`.atlas-item[data-id="s${sol.seed}"]`);
    expect([sun.querySelector('[data-fav]')!.textContent, sun.querySelector('[data-fav]')!.getAttribute('title'), sun.querySelector('[data-home]')!.getAttribute('title'), sun.querySelector('[data-del]')!.getAttribute('aria-label')])
      .toEqual(['★', 'Remove favorite', 'Set as home', 'Remove from Star Atlas']);
    expect(page.q('[data-fav="p133"]').getAttribute('title')).toBe('Favorite');
    expect(page.q('[data-home="p133"]').getAttribute('title')).toBe('Clear home');
    expect(page.q<HTMLElement>('.atlas-hint').textContent).toBe('tap an entry to travel · ☆ favorite · ⌂ home · × remove');
    expect([page.q('[data-view="list"]').getAttribute('aria-pressed'), page.q('[data-view="chart"]').textContent]).toEqual(['true', 'Chart']);
    expect(page.q('[data-atlas="go-home"]').textContent).toBe('⌂ Travel Home');
  });

  it('a row that is not home shows its badge; with no home there is no Travel Home', async () => {
    const page = await withAtlas([EARTH, SUN]);
    expect([page.q<HTMLElement>('.atlas-item[data-id="p133"] .atlas-badge').textContent, page.body().querySelector('[data-atlas="go-home"]')]).toEqual(['Home', null]);
  });

  it('each lens shows its rows and keeps the focus; an empty lens says so', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: `g${gal.seed}`, landed: [133] });
    expect([...page.body().querySelectorAll<HTMLElement>('[data-filter]')].map((one) => [one.dataset.filter, one.textContent, one.getAttribute('aria-pressed')]))
      .toEqual([['all', 'All', 'true'], ['fav', '★ 1', 'false'], ['visited', '', 'false'], ['won', '', 'false'], ['life', '❋', 'false']]);
    expect([page.q('[data-filter="visited"]').title, page.q('[data-filter="won"]').title, page.q('[data-filter="life"]').title])
      .toEqual(['Worlds you have stood on — planetfall charts them automatically', 'Worlds you have settled', 'Life, signals & civilizations']);
    page.q('[data-filter="fav"]').focus();
    page.q('[data-filter="fav"]').click();
    expect([page.items(), document.activeElement === page.q('[data-filter="fav"]'), page.q('[data-filter="fav"]').getAttribute('aria-pressed')]).toEqual([[`g${gal.seed}`, `s${sol.seed}`], true, 'true']);
    page.q('[data-filter="visited"]').click();
    expect(page.items()).toEqual(['p133']);
    page.q('[data-filter="life"]').click();
    expect(page.items()).toEqual(['p133']);
    page.q('[data-filter="won"]').click();
    expect([page.items(), page.q<HTMLElement>('.atlas-empty').textContent]).toEqual([[], 'No settled worlds bookmarked yet — conquer one and add it here.']);
    // The lens is the session's: it stands when the Atlas is opened again.
    page.button.click();
    page.button.click();
    expect(page.q('[data-filter="won"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('the lens of worlds stood on, with none, says its own line, in the page\'s language', async () => {
    const page = await withAtlas([SUN, MILKY]);
    page.q('[data-filter="visited"]').click();
    expect([page.items(), page.q<HTMLElement>('.atlas-empty').textContent]).toEqual([[], 'No worlds stood on yet — land on a world and it is listed here.']);
    const pseudo = await withAtlas([SUN, MILKY], { search: '?locale=qps-ploc' });
    pseudo.q('[data-filter="visited"]').click();
    expect(pseudo.q<HTMLElement>('.atlas-empty').textContent).toBe(pseudoLocalize('No worlds stood on yet — land on a world and it is listed here.'));
  });

  it('a press on a row travels there and closes the Atlas; Travel Home goes home', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: 'p133' });
    page.nav.ascend();
    page.nav.ascend();
    expect(page.nav.nav.mode).toBe('universe');
    page.q(`[data-travel="g${gal.seed}"]`).click();
    expect([page.nav.nav.mode, page.panels.openId()]).toEqual(['galaxy', null]);
    page.button.click();
    page.q('[data-atlas="go-home"]').click();
    // A world is reached through its system.
    expect(page.nav.nav).toMatchObject({ mode: 'system', star: { seed: sol.seed } });
    expect(page.panels.openId()).toBeNull();
  });

  it('a travel the ship\'s charter refuses says why and leaves the Atlas open (LEGACY 15608)', async () => {
    const far = { seed: 904783243, x: -884.7057853611186, y: -219.026545856148 };
    const page = await withAtlas([entry(`s${far.seed}`, 'A far star', { type: 'star', gal, star: far }, NOW + 5), EARTH]);
    const before = page.nav.nav;
    page.q(`[data-travel="s${far.seed}"]`).click();
    expect([page.nav.nav, page.panels.openId(), page.items().length]).toEqual([before, 'atlas', 2]);
    expect(page.chrome.toast.textContent).toBe(`Beyond Your Charter${ascHintFor(0)}`);
  });

  it('the star flips the favourite and the home mark sets home, each stored, with the focus kept and the home said', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY]);
    page.q('[data-fav="p133"]').focus();
    page.q('[data-fav="p133"]').click();
    await settled();
    expect([marks(await page.stored()), document.activeElement === page.q('[data-fav="p133"]'), page.q('[data-fav="p133"]').textContent]).toEqual([[`g${gal.seed}`, 'p133*', `s${sol.seed}*`], true, '★']);
    // The Atlas's own star earns Curator, as the card's does: a named improvement over the legacy game (14607).
    expect((await page.stored()).unlocked).toContain('curator');
    page.chrome.toast.replaceChildren();
    page.q('[data-home="p133"]').focus();
    page.q('[data-home="p133"]').click();
    await settled();
    expect([(await page.stored()).homeId, document.activeElement === page.q('[data-home="p133"]'), page.items()[0]]).toEqual(['p133', true, 'p133']);
    expect(page.chrome.toast.textContent).toBe('⌂ Home set“Earth” is now your home — jump to it anytime from the Star Atlas.');
    page.time.advance(5000);
    page.q('[data-home="p133"]').click();
    await settled();
    expect([(await page.stored()).homeId, page.chrome.toast.textContent]).toEqual([null, 'Home clearedYou can set a new home anytime from the Star Atlas.']);
  });

  it('the cross removes the row and its home mark, and offers its undo in the list for 8 seconds; the undo puts both back', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: 'p133' });
    page.q('[data-del="p133"]').focus();
    page.q('[data-del="p133"]').click();
    await settled();
    expect([marks(await page.stored()), page.items(), page.button.textContent]).toEqual([[`g${gal.seed}`, `s${sol.seed}*`], [`s${sol.seed}`, `g${gal.seed}`], 'Star Atlas2']);
    expect(page.chrome.toast.textContent).toBe('Removed from AtlasEarth un-charted. Tap to undo.');
    // The row took the focus with it: the first row has it next (LEGACY 14630), not the undo above the rows.
    expect(document.activeElement).toBe(page.q(`[data-travel="s${sol.seed}"]`));
    const undo = page.q('[data-atlas="undo"]');
    expect(undo.textContent).toBe('Earth removed — tap to undo');
    page.time.advance(5000);
    undo.click();
    await settled();
    expect([marks(await page.stored()), page.items()[0], page.body().querySelector('[data-atlas="undo"]')]).toEqual([[`g${gal.seed}`, 'p133^', `s${sol.seed}*`], 'p133', null]);
    expect(page.chrome.toast.textContent).toBe('Re-chartedEarth is back in your Star Atlas.');

    // After 8 seconds the undo is gone, and a press that comes late puts nothing back.
    page.q(`[data-del="s${sol.seed}"]`).click();
    await settled();
    const late = page.q('[data-atlas="undo"]');
    page.time.advance(8000);
    late.click();
    await settled();
    expect([marks(await page.stored()), page.body().querySelector('[data-atlas="undo"]')]).toEqual([[`g${gal.seed}`, 'p133^'], null]);
  });

  it('a press stored otherwise than it was staged stops the page: it writes no more, says so and reloads', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY]);
    answerAnotherWitness(page);
    page.q('[data-fav="p133"]').click();
    await settled();
    expect([page.loop.status, page.loop.mayWrite(), page.reloads]).toEqual(['reload-required', false, 1]);
    expect(page.chrome.toast.textContent).toBe('Reload requiredAnother save authority won. This page is now read-only so no progress can be overwritten.');
  });

  it('the removal\'s notice can itself be pressed to undo, within the same 8 seconds (LEGACY 14633-14634, 15841)', async () => {
    const page = await withAtlas([EARTH, SUN], { homeId: 'p133' });
    page.q('[data-del="p133"]').click();
    await settled();
    page.time.advance(3000);
    page.chrome.toast.click();
    await settled();
    expect([marks(await page.stored()), page.chrome.toast.textContent, page.body().querySelector('[data-atlas="undo"]')])
      .toEqual([['p133^', `s${sol.seed}*`], 'Re-chartedEarth is back in your Star Atlas.', null]);
    // Too late, the notice's press puts nothing back.
    page.q(`[data-del="s${sol.seed}"]`).click();
    await settled();
    page.time.advance(8000);
    page.chrome.toast.click();
    await settled();
    expect(marks(await page.stored())).toEqual(['p133^']);
    // The last row removed leaves no row to take the focus: the undo has it (the legacy game left it nowhere).
    page.time.advance(1);
    page.q('[data-del="p133"]').focus();
    page.q('[data-del="p133"]').click();
    await settled();
    expect([page.items(), document.activeElement === page.q('[data-atlas="undo"]')]).toEqual([[], true]);
  });

  it('the Atlas\'s notices are in its catalogue and another locale rewrites their words, not the place\'s name', async () => {
    const page = await withAtlas([EARTH, SUN], { search: '?locale=qps-ploc' });
    const said = (): string[] => [...page.chrome.toast.children].map((part) => part.textContent!);
    page.q('[data-home="p133"]').click();
    await settled();
    expect(said()).toEqual([pseudoLocalize('⌂ Home set'), `“Earth” ${pseudoLocalize('is now your home — jump to it anytime from the Star Atlas.')}`]);
    page.q('[data-home="p133"]').click();
    await settled();
    expect(said()).toEqual([pseudoLocalize('Home cleared'), pseudoLocalize('You can set a new home anytime from the Star Atlas.')]);
    page.q('[data-del="p133"]').click();
    await settled();
    expect(said()).toEqual([pseudoLocalize('Removed from Atlas'), `Earth ${pseudoLocalize('un-charted. Tap to undo.')}`]);
    page.q('[data-atlas="undo"]').click();
    await settled();
    expect(said()).toEqual([pseudoLocalize('Re-charted'), `Earth ${pseudoLocalize('is back in your Star Atlas.')}`]);
    expect(page.q('[data-travel="p133"]').getAttribute('aria-label')).toBe(`${pseudoLocalize('Travel to')} Earth`);
    for (const words of ['⌂ Home set', 'Home cleared', 'Removed from Atlas', 'Re-charted', 'Travel to', 'un-charted. Tap to undo.']) expect(ATLAS_CATALOG.strings, words).toContain(words);
  });

  it('the chart paints every place of the lens and a press on a light travels there', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: 'p133' });
    page.nav.ascend();
    page.nav.ascend();
    page.q('[data-view="chart"]').focus();
    page.q('[data-view="chart"]').click();
    expect([document.activeElement === page.q('[data-view="chart"]'), page.q('[data-view="chart"]').getAttribute('aria-pressed'), page.items()]).toEqual([true, 'true', []]);
    const canvas = page.q<HTMLCanvasElement>('canvas.atlas-chart');
    expect(canvas.getAttribute('aria-label')).toBe('Star chart of your charted places — use the List view for full keyboard access');
    expect(page.q<HTMLElement>('.atlas-hint').textContent).toBe('your reach across the universe · tap a light to travel · brighter = more charted there');
    const chart = atlasChart(atlasRows({ logMap: [EARTH, SUN, MILKY], homeId: 'p133' }).sort((a, b) => Number(b.home) - Number(a.home) || Number(b.fav) - Number(a.fav) || b.t - a.t), 400, null);
    expect([canvas.style.width, canvas.style.height, canvas.width]).toEqual([`${chart.w}px`, `${chart.h}px`, chart.w / 2]);
    const painted = new Set(paintedBy(canvas));
    for (const colour of [0x7fe6a0, 0xffd96a, 0xcdbcff]) expect(painted.has(colour), colour.toString(16)).toBe(true);
    expect([...painted].every((colour) => colour !== null && ATLAS_CHART_COLOURS.includes(colour))).toBe(true);
    // Opened on the chart, the Atlas is drawn before its panel has a width: the chart is fitted when it has one.
    page.button.click();
    pretendSize(0, 0);
    page.button.click();
    expect(page.q<HTMLCanvasElement>('canvas.atlas-chart').style.width).toBe('274px');
    pretendSize(400, 600);
    document.dispatchEvent(new Event('cf-panel-layout'));
    expect(page.q<HTMLCanvasElement>('canvas.atlas-chart').style.width).toBe(`${chart.w}px`);
    // The marks before a name are letters the stand-in font does not draw: Status counts them as missing.
    expect(interfaceGaps.glyphs).toEqual(expect.arrayContaining(['⌂'.codePointAt(0), '★'.codePointAt(0)]));
    // The three share the home galaxy: the first sits on the middle of the chart. A press there travels to it.
    const fitted = page.q<HTMLCanvasElement>('canvas.atlas-chart');
    fitted.getBoundingClientRect = () => ({ left: 10, top: 20, width: chart.w, height: chart.h, right: 0, bottom: 0, x: 10, y: 20, toJSON: () => ({}) });
    fitted.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 + chart.lights[0]!.x + 2, clientY: 20 + chart.lights[0]!.y - 3 }));
    expect([page.nav.nav.mode, page.panels.openId()]).toEqual(['system', null]);
  });

  it('every string the Atlas shows is in its catalogue, and another locale rewrites each', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { homeId: 'p133' });
    page.q('[data-del="p133"]').click();
    await settled();
    const shown = shownStrings(document.getElementById('panel-atlas')!);
    for (const view of ['chart', 'list'] as const) {
      page.q(`[data-view="${view}"]`).click();
      for (const text of shownStrings(page.body())) shown.add(text);
    }
    expect([...shown].filter((text) => !ATLAS_CATALOG.strings.includes(text))).toEqual([]);
    for (const text of ['Star Atlas', 'List', 'Chart', 'All', 'removed — tap to undo', 'Set as home', 'Remove from Star Atlas']) expect(shown, text).toContain(text);

    const other = await withAtlas([EARTH], { search: '?locale=qps-ploc' });
    expect(other.q('[data-view="list"]').textContent).toBe(pseudoLocalize('List'));
    expect(other.q('[data-del="p133"]').getAttribute('aria-label')).toBe(pseudoLocalize('Remove from Star Atlas'));
    expect(other.q<HTMLElement>('.atlas-name').textContent).toBe('Earth');
  });

  it('a page that cannot store the expedition refuses the star, the home mark and the cross in the read-only words, and still travels', async () => {
    const page = await withAtlas([EARTH, SUN, MILKY], { second: true });
    expect(page.runtime.diagnostics().leaseOwned).toBe(false);
    const rows = await dump(page.backend);
    for (const selector of ['[data-fav="p133"]', '[data-home="p133"]', '[data-del="p133"]']) {
      page.chrome.toast.replaceChildren();
      page.q(selector).click();
      await settled();
      expect(page.chrome.toast.textContent, selector).toBe(READ_ONLY);
    }
    expect([marks(page.live), page.items().length, page.body().querySelector('[data-atlas="undo"]')]).toEqual([[`g${gal.seed}`, 'p133', `s${sol.seed}*`], 3, null]);
    expect({ ...(await dump(page.backend)), meta: null }).toEqual({ ...rows, meta: null });
    page.nav.ascend();
    page.q('[data-travel="p133"]').click();
    expect(page.nav.nav.mode).toBe('system');
  });
});
