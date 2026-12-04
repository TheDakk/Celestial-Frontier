// A change to the Star Atlas is one committed receipt with no random draw; a press that changes nothing writes nothing.
// LEGACY celestial-frontier.html, v1.8.9: `addToLog` 14405-14425; the card's presses 14345-14361; the Atlas's own
// presses 14606-14637; the undo 15827-15838; the writer's 120 rows 16543.
import { describe, expect, it } from 'vitest';
import {
  ATLAS_KEPT_ROWS, ATLAS_RECEIPT_KIND_V1, atlasEntryOf, atlasRows, commitAtlasChangeV1, settleAtlasChangeV1, stageAtlasChangeV1, type AtlasChange,
} from '../src/atlas';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { actionPage, type ActionPageOptions } from './action-support';
import { NOW, SOL_ROUTE, dump, namedState } from './save-support';

const HOME_GAL = { x: 90, y: -60, seed: 999, size: 30 };
const SOL = { x: 560, y: 170, seed: 424242 };
const card = (logId: string, title: string, where: unknown = { type: 'planet', gal: HOME_GAL, star: SOL, pseed: Number(logId.slice(1)) }) => ({ logId, title, sub: `About ${title}`, badge: '', where });
const EARTH = atlasEntryOf(card('p133', 'Earth'), null, NOW)!;
const MARS = atlasEntryOf(card('p134', 'Mars'), null, NOW + 1)!;
const SUN = atlasEntryOf(card('s424242', 'Sol', { type: 'star', gal: HOME_GAL, star: SOL }), null, NOW + 2)!;

async function atlasPage(options: ActionPageOptions = {}) {
  const page = await actionPage(options);
  const added: Array<GameEvents['atlas:add']> = [];
  page.bus.on('atlas:add', (event) => { added.push(event); });
  const deps = { door: page.loop, bus: page.bus, live: () => page.live, codecNow: () => NOW };
  return { ...page, added, press: (change: AtlasChange) => settleAtlasChangeV1(deps, change) };
}
const marks = (state: Parameters<typeof atlasRows>[0]) => atlasRows(state).map((row) => `${row.id}${row.fav ? '*' : ''}${row.home ? '^' : ''}`);

describe('what a press leaves in the Atlas', () => {
  const base = { ...namedState('Vega'), tutDone: true };
  const stage = (state: typeof base, change: AtlasChange) => {
    const staged = stageAtlasChangeV1(state, change);
    if (staged.kind !== 'ready') throw new Error(`staged ${staged.kind}`);
    return staged;
  };

  it('Add charts the card once; a second Add changes nothing', () => {
    const once = stage(base, { kind: 'add', entry: EARTH });
    expect([once.state.logMap, once.facts]).toEqual([[['p133', EARTH]], { kind: 'add', id: 'p133', charted: true, fav: false, homeId: null, removed: null, addedAchievementIds: [] }]);
    expect(stageAtlasChangeV1(once.state, { kind: 'add', entry: { ...EARTH, title: 'Another' } })).toEqual({ kind: 'current' });
    // The state handed in is never touched.
    expect(base.logMap).toEqual([]);
  });
  it('the card\'s star charts the place first, makes it a favourite and unlocks Curator; a second press clears the mark and keeps both', () => {
    const starred = stage(base, { kind: 'favorite', id: 'p133', entry: EARTH });
    expect([marks(starred.state), starred.facts.charted, starred.facts.fav, starred.facts.addedAchievementIds]).toEqual([['p133*'], true, true, ['curator']]);
    // Clearing the star earns nothing (LEGACY 14354: the achievement is for a star that is set).
    const unstarred = stage({ ...base, logMap: [['p133', { ...EARTH, fav: true }]] }, { kind: 'favorite', id: 'p133', entry: EARTH });
    expect([marks(unstarred.state), unstarred.state.unlocked, unstarred.facts.addedAchievementIds]).toEqual([['p133'], [], []]);
    const cleared = stage(starred.state, { kind: 'favorite', id: 'p133', entry: EARTH });
    expect([marks(cleared.state), cleared.facts.charted, cleared.facts.fav, cleared.state.unlocked.includes('curator'), cleared.facts.addedAchievementIds]).toEqual([['p133'], false, false, true, []]);
  });
  it('the Atlas\'s own star flips the favourite and earns Curator too: a named improvement (the legacy star of the Atlas, 14607, earned nothing)', () => {
    const charted = stage(base, { kind: 'add', entry: EARTH }).state;
    const starred = stage(charted, { kind: 'favorite', id: 'p133', entry: null });
    expect([marks(starred.state), starred.state.unlocked, starred.facts.addedAchievementIds, starred.facts.charted]).toEqual([['p133*'], ['curator'], ['curator'], false]);
    // Clearing a star in the Atlas earns nothing, held or not; and the deed is earned once.
    const cleared = stage({ ...charted, logMap: [['p133', { ...EARTH, fav: true }]] }, { kind: 'favorite', id: 'p133', entry: null });
    expect([marks(cleared.state), cleared.state.unlocked, cleared.facts.addedAchievementIds]).toEqual([['p133'], [], []]);
    const again = stage(stage(starred.state, { kind: 'favorite', id: 'p133', entry: null }).state, { kind: 'favorite', id: 'p133', entry: null });
    expect([again.state.unlocked, again.facts.addedAchievementIds]).toEqual([['curator'], []]);
    expect(marks(stage(starred.state, { kind: 'favorite', id: 'p133', entry: null }).state)).toEqual(['p133']);
  });
  it('the home mark charts the place first from a card, sets home, moves it, and a second press on home clears it', () => {
    const home = stage(base, { kind: 'home', id: 'p133', entry: EARTH });
    expect([marks(home.state), home.facts.charted, home.facts.homeId]).toEqual([['p133^'], true, 'p133']);
    const moved = stage(stage(home.state, { kind: 'add', entry: MARS }).state, { kind: 'home', id: 'p134', entry: null });
    expect(marks(moved.state)).toEqual(['p133', 'p134^']);
    expect(marks(stage(moved.state, { kind: 'home', id: 'p134', entry: null }).state)).toEqual(['p133', 'p134']);
  });
  it('removing a row takes its home mark with it and hands the row back whole; putting it back restores both', () => {
    let state = stage(base, { kind: 'home', id: 'p133', entry: EARTH }).state;
    state = stage(state, { kind: 'favorite', id: 'p133', entry: null }).state;
    state = stage(state, { kind: 'add', entry: MARS }).state;
    const gone = stage(state, { kind: 'remove', id: 'p133' });
    expect([marks(gone.state), gone.state.homeId, gone.facts.removed]).toEqual([['p134'], null, { entry: { ...EARTH, fav: true }, wasHome: true }]);
    const back = stage(gone.state, { kind: 'restore', ...gone.facts.removed! });
    expect([marks(back.state), back.facts.charted]).toEqual([['p134', 'p133*^'], false]);
    // A row that was not home does not come back as home (15832), and leaves the home there is alone.
    const plain = stage(stage(state, { kind: 'home', id: 'p134', entry: null }).state, { kind: 'remove', id: 'p133' });
    expect(plain.facts.removed!.wasHome).toBe(false);
    expect(marks(stage(plain.state, { kind: 'restore', ...plain.facts.removed! }).state)).toEqual(['p134^', 'p133*']);
    // An undo of a row the Atlas holds again changes nothing (15831); nor does removing a row that is gone.
    expect(stageAtlasChangeV1(back.state, { kind: 'restore', ...gone.facts.removed! })).toEqual({ kind: 'current' });
    expect(stageAtlasChangeV1(gone.state, { kind: 'remove', id: 'p133' })).toEqual({ kind: 'current' });
  });
  it('a press in the Atlas on a row that is gone is refused', () => {
    expect(stageAtlasChangeV1(base, { kind: 'favorite', id: 'p133', entry: null })).toEqual({ kind: 'refused', detail: 'row:gone' });
    expect(stageAtlasChangeV1(base, { kind: 'home', id: 'p133', entry: null })).toEqual({ kind: 'refused', detail: 'row:gone' });
  });
  it('the Atlas keeps its newest 120 rows: a 121st lets the oldest go, and its home mark with it', () => {
    const rows = Array.from({ length: ATLAS_KEPT_ROWS }, (_, i): [string, Record<string, unknown>] => [`s${i}`, { ...SUN, id: `s${i}`, t: 1000 + i }]);
    const full = { ...base, logMap: rows, homeId: 's0' };
    const added = stage(full, { kind: 'add', entry: { ...EARTH, t: 5000 } });
    expect([added.state.logMap.length, added.state.logMap[0]![0], added.state.logMap.at(-1)![0], added.state.homeId]).toEqual([120, 's1', 'p133', null]);
  });
});

describe('a change to the Atlas is one committed receipt', () => {
  it('Add writes the row and its receipt in one revision, draws nothing, says atlas:add with the card\'s id, and is stored', async () => {
    const page = await atlasPage();
    const before = { revision: page.runtime.revision, ordinal: page.runtime.diagnostics().sessionOrdinal, state: page.durable() };
    const outcome = await page.press({ kind: 'add', entry: EARTH });
    expect(outcome.kind).toBe('committed');
    if (outcome.kind !== 'committed') return;
    expect(marks(outcome.state)).toEqual(['p133']);
    expect(outcome.state.logMap[0]![1]).toMatchObject({ id: 'p133', title: 'Earth', sub: 'About Earth', fav: false, t: NOW, where: { type: 'planet', pseed: 133 } });
    // Nothing else of the save moves.
    expect({ ...outcome.state, logMap: before.state.logMap }).toEqual(before.state);
    expect(page.runtime.revision).toBe(before.revision + 1);
    expect(outcome.transaction.receipt).toMatchObject({ kind: ATLAS_RECEIPT_KIND_V1, ordinal: before.ordinal });
    expect(await page.repository.readReceipt(before.ordinal)).toEqual(outcome.transaction.receipt);
    expect(page.runtime.diagnostics()).toMatchObject({ sessionOrdinal: before.ordinal + 1, sessionDraws: {} });
    expect((await page.stored()).state).toEqual(outcome.state);
    expect(marks(page.live)).toEqual(['p133']);
    expect(page.outcomes.committed).toEqual([{ kind: 'atlas', receiptOrdinal: before.ordinal }]);
    expect(page.added).toEqual([{ id: 'p133' }]);
    // A page opened on the same storage reads the row back.
    expect(marks((await bootSave({ backend: page.backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state)).toEqual(['p133']);
  });

  it('a second Add changes nothing: no receipt, no revision, no refusal and no second atlas:add', async () => {
    const page = await atlasPage();
    await page.press({ kind: 'add', entry: EARTH });
    const before = await dump(page.backend);
    expect(await page.press({ kind: 'add', entry: EARTH })).toEqual({ kind: 'current' });
    expect(await commitAtlasChangeV1({ runtime: page.runtime, state: page.durable(), change: { kind: 'add', entry: EARTH }, codecNow: NOW })).toEqual({ kind: 'current' });
    expect(await dump(page.backend)).toEqual(before);
    expect([page.added.length, page.outcomes.refused]).toEqual([1, []]);
  });

  it('each press of the card and of the Atlas is stored: star, home, remove and undo', async () => {
    const page = await atlasPage();
    // The save's writer keeps the rows newest first; the Atlas has its own order, so the marks are compared sorted.
    const stored = async () => marks((await page.stored()).state).sort();
    expect((await page.press({ kind: 'favorite', id: 'p133', entry: EARTH })).kind).toBe('committed');
    expect([await stored(), page.live.unlocked.includes('curator'), page.added]).toEqual([['p133*'], true, [{ id: 'p133' }]]);
    await page.press({ kind: 'home', id: 'p134', entry: MARS });
    expect(await stored()).toEqual(['p133*', 'p134^']);
    await page.press({ kind: 'home', id: 'p133', entry: null });
    await page.press({ kind: 'favorite', id: 'p134', entry: null });
    expect(await stored()).toEqual(['p133*^', 'p134*']);
    const removed = await page.press({ kind: 'remove', id: 'p133' });
    expect(await stored()).toEqual(['p134*']);
    expect(removed.kind === 'committed' && removed.facts.removed).toMatchObject({ wasHome: true, entry: { id: 'p133', fav: true } });
    if (removed.kind !== 'committed') return;
    await page.press({ kind: 'restore', ...removed.facts.removed! });
    expect(await stored()).toEqual(['p133*^', 'p134*']);
    // Charting says atlas:add; an undo does not.
    expect(page.added).toEqual([{ id: 'p133' }, { id: 'p134' }]);
    expect(await page.receipts()).toHaveLength(6);
  });

  it('a page under a write hold writes nothing and is refused', async () => {
    const page = await atlasPage();
    page.gate.holdTransient('storage failed a read');
    const before = await dump(page.backend);
    expect(await page.press({ kind: 'add', entry: EARTH })).toMatchObject({ kind: 'refused', detail: 'held' });
    expect(await dump(page.backend)).toEqual(before);
    expect([page.live.logMap, page.added, page.outcomes.refused]).toEqual([[], [], [{ kind: 'atlas', reason: 'held' }]]);
  });

  it('stored, a 121st row lets the oldest go, as the save\'s own writer does', async () => {
    const rows = Array.from({ length: ATLAS_KEPT_ROWS }, (_, i): [string, Record<string, unknown>] => [`s${i}`, { ...SUN, id: `s${i}`, t: 1000 + i }]);
    const page = await atlasPage({ change: (state) => { state.logMap = rows; state.homeId = 's0'; } });
    const outcome = await page.press({ kind: 'add', entry: EARTH });
    expect(outcome.kind).toBe('committed');
    const stored = (await page.stored()).state;
    expect([stored.logMap.length, stored.logMap.some(([id]) => id === 's0'), stored.logMap.some(([id]) => id === 'p133'), stored.homeId]).toEqual([120, false, true, null]);
  });
});
