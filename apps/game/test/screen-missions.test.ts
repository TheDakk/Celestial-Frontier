// @vitest-environment jsdom
// The Missions screen on the whole app: a send, the wait in active play, a claim and a recall, each from a press to
// the stored save. Companion missions are Dakk's decision D13 (2026-09-25); the legacy game has none. The words and
// the order are the painted port's board (`apps/game/src/mission-board.ts`, 66-143; its `main.ts`, 9895-9921).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arc5MissionsWriteV1 } from '@cf/persistence';
import { missionBoardV1, MISSION_FIRST_PICK } from '../src/care';
import { worldDescriptorAt } from '../src/world';
import { EARTH } from './capture-support';
import { bondWith, earthId, heldPage, worldDeposits } from './care-support';
import { SOL, solWorld } from './landing-support';
import { badgeAlone, missionsArrangement, tailSqueezed } from '../src/screens/missions-fixtures';
import { MINUTE, missionsPage, type MissionsPage } from './screen-missions-support';
import { pretendLayout, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const PLATYPUS = earthId(11);
const CIVET = earthId(12);
const SHORT_PROSPECT = 'Short · 10 min of play · 0% chance of a wound · brings materials from Earth’s deposits. Recall any time: it comes home with nothing.';
const assignmentOf = (state: { codex: ReadonlyArray<readonly [string, { g: Record<string, unknown> }]> }, speciesId: string): unknown =>
  state.codex.find(([id]) => id === speciesId)![1].g['assignment'] ?? null;
/** Whether what a Prospect brought is what the rule seals from this list: the larger share of one deposit and the
    rest of the NEXT in the list's own order (the list is the world's; two shares at most). */
function sealedFrom(materials: ReadonlyArray<readonly [string, number]>, list: readonly string[]): boolean {
  if (materials.length !== 2) return false;
  const [main, rest] = [...materials].sort((a, b) => b[1] - a[1]);
  const at = list.indexOf(main![0]);
  return at >= 0 && list[(at + 1) % list.length] === rest![0];
}
/** Sends the Civet on a Short Prospect to Earth, by the pickers and the button. */
async function sendCivet(page: MissionsPage): Promise<void> {
  page.choose('companion', 'Civet');
  page.send().click();
  await settled();
}

describe('a mission\'s badge and its row', () => {
  const rect = (left: number, top: number, width: number, height = 20) => ({ left, top, width, right: left + width, bottom: top + height });
  it('the layout check is told when a badge stands alone under its row, and not when the row\'s last name stands with it or one line cannot hold both', () => {
    const line = rect(16, 100, 356, 40);
    // The name and the badge on one line, the first of the row or the second.
    expect(badgeAlone(line, rect(200, 100, 50), rect(254, 100, 110))).toBeNull();
    expect(badgeAlone(line, rect(16, 120, 50), rect(70, 120, 180))).toBeNull();
    // As it was: the row ends on its dash and the badge is alone beneath, though the two would fit one line.
    expect(badgeAlone(line, rect(300, 100, 50), rect(16, 120, 180))).toBe('a mission\'s badge stands alone on the line under its row, 20 px below the row\'s last name');
    // A name and a badge too long for one line of the row together: they part, and that is no fault.
    expect(badgeAlone(line, rect(16, 120, 240), rect(16, 140, 180))).toBeNull();
    // The two kept on one line that cannot hold them, running out past the row's end.
    expect(badgeAlone(line, rect(16, 120, 240), rect(260, 120, 180))).toBe('a mission\'s last name and badge run 68 px past the end of their row');
    // A row without its badge beside a name is not a row.
    expect(badgeAlone(line, undefined, rect(16, 120, 180))).toBe('a mission\'s row has no badge beside its last name');
  });
  it('every state of the board hands its rows to that rule', async () => {
    const page = await missionsPage();
    page.choose('companion', 'Platypus');
    page.send().click();
    await settled();
    const row = page.body().querySelector('.mission-row')!;
    const box = (el: Element, at: ReturnType<typeof rect>): void => { Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => at }); };
    const panel = page.body().closest('.panel')!;
    box(panel, { left: 0, top: 200, width: 1024, right: 1024, bottom: 700 });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1024 });
    box(row.querySelector('.mission-line')!, rect(16, 100, 356, 40));
    box(row.querySelector('.mission-where')!, rect(300, 100, 50));
    box(row.querySelector('.mission-badge')!, rect(354, 100, 0));
    for (const picker of page.body().querySelectorAll('.mission-pickers select')) box(picker, rect(16, 300 + 50 * [...picker.parentElement!.children].indexOf(picker), 300));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBeNull();
    box(row.querySelector('.mission-badge')!, rect(16, 120, 180));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBe('a mission\'s badge stands alone on the line under its row, 20 px below the row\'s last name');
    // Every row is judged, not the first alone: the first row right and a second one's badge alone beneath it.
    box(row.querySelector('.mission-badge')!, rect(354, 100, 0));
    const second = row.cloneNode(true) as HTMLElement;
    row.after(second);
    box(second.querySelector('.mission-line')!, rect(16, 200, 356, 40));
    box(second.querySelector('.mission-where')!, rect(300, 200, 50));
    box(second.querySelector('.mission-badge')!, rect(354, 200, 0));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBeNull();
    box(second.querySelector('.mission-badge')!, rect(16, 230, 180));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBe('a mission\'s badge stands alone on the line under its row, 30 px below the row\'s last name');
    // The name and the badge kept side by side on a line too short for them, each broken into a column of its own.
    expect([tailSqueezed(true, 1, 1), tailSqueezed(false, 3, 2), tailSqueezed(true, 2, 1), tailSqueezed(true, 1, 2)])
      .toEqual([null, null, 'a mission\'s last name and its badge are squeezed side by side, on 2 and 1 lines', 'a mission\'s last name and its badge are squeezed side by side, on 1 and 2 lines']);
    box(second.querySelector('.mission-where')!, rect(16, 200, 80, 60));
    box(second.querySelector('.mission-badge')!, rect(100, 200, 180, 40));
    const words = (lines: number) => () => ({ selectNodeContents() {}, getClientRects: () => Array.from({ length: lines }, (_, i) => rect(16, 200 + 20 * i, 80)) }) as unknown as Range;
    vi.spyOn(document, 'createRange').mockImplementation(words(1));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBeNull();
    vi.spyOn(document, 'createRange').mockImplementation(words(3));
    expect(missionsArrangement(page.body() as HTMLElement, 'compact')).toBe('a mission\'s last name and its badge are squeezed side by side, on 3 and 3 lines');
  });
});

describe('the Missions screen', () => {
  it('is in the dock under its own name and opens as the painted port\'s board, in its order', async () => {
    const page = await missionsPage({ closed: true });
    expect([page.dock().textContent, page.panels.openId()]).toEqual(['Missions', null]);
    page.dock().click();
    expect([page.panels.openId(), document.querySelector('#panel-missions .sheet-title')!.textContent]).toEqual(['missions', 'Missions']);
    expect(page.slots()).toBe('Field slots: 0 of 2 in use');
    expect(page.rows()).toEqual([]);
    // The companions stand in the carrier's order, as the painted port listed them; the first of each picker is chosen.
    expect(['companion', 'mission', 'length', 'world'].map((name) => [page.picker(name).getAttribute('aria-label'), page.options(name), page.chosen(name)])).toEqual([
      ['companion', ['Civet', 'Platypus'], 'Civet'], ['mission', ['Prospect', 'Survey'], 'Prospect'], ['length', ['Short', 'Standard', 'Long'], 'Short'], ['world', ['Earth'], 'Earth'],
    ]);
    expect(page.disclosure()).toBe(SHORT_PROSPECT);
    expect([page.send().textContent, page.send().disabled, page.sendWhy(), page.message(), page.chronicle()]).toEqual(['Send', false, null, null, []]);
    // The order: the slots, the missions away, the send's pickers, what is told before it, Send; then the Chronicle.
    expect([...page.body().querySelectorAll('.mission-slots, .mission-pickers, .mission-disclosure, [data-send]')].map((one) => one.className || 'send'))
      .toEqual(['mission-slots', 'mission-pickers', 'mission-disclosure', 'primary']);
    // A Survey says what it brings.
    page.choose('mission', 'Survey');
    expect(page.disclosure()).toBe('Short · 10 min of play · 0% chance of a wound · brings a little Stardust and a story. Recall any time: it comes home with nothing.');
  });

  it('a world is named as its survey card names it, wherever a mission names it; what the record stores is left as the send wrote it', async () => {
    // Earth, never named by the explorer: the painted port stored and showed "World 133". Here it is Earth.
    const page = await missionsPage({ landed: [[EARTH, null]] });
    expect(worldDescriptorAt(EARTH, [], 0)!.title).toBe('Earth');
    expect([page.options('world'), page.disclosure()]).toEqual([['Earth'], SHORT_PROSPECT]);
    await sendCivet(page);
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Away — 10 min of play left']);
    const away = (await page.stored()).missions.active[0]!;
    expect([away.worldKey, away.worldName]).toEqual([EARTH.key, 'World 133']);
    page.recall().click();
    page.recall().click();
    await settled();
    const line = 'Civet was recalled from Earth (Prospect, Short) and came home with nothing.';
    expect([page.message(), page.chronicle()]).toEqual([line, [line]]);
    expect((await page.stored()).missions.log.map((row) => row.worldName)).toEqual(['World 133']);
    // A claim's line and its Chronicle row name it the same way.
    await sendCivet(page);
    page.play(10 * MINUTE);
    page.reopen();
    page.claim().click();
    await settled();
    expect(page.message()).toMatch(/^Civet returned from Earth \(Prospect, Short\): /);
    expect(page.chronicle()[0]).toBe(page.message());
    expect((await page.stored()).missions.log.map((row) => row.worldName)).toEqual(['World 133', 'World 133']);

    // A world the explorer renames after a send shows its new name, as its card does, in every place; the record
    // still holds what the send wrote.
    const names: Array<[string, string]> = [['p133', 'Haven']];
    const renamed = await missionsPage({ landed: [[EARTH, null]] });
    await sendCivet(renamed);
    // The rename is in the stored save alone: the board reads its names where it reads everything else.
    await renamed.behind([], (draft) => { draft.customNames = names; });
    expect(renamed.live.customNames).toEqual([]);
    expect(worldDescriptorAt(EARTH, names, 0)!.title).toBe('Haven');
    renamed.reopen();
    expect([renamed.options('world'), renamed.disclosure()]).toEqual([['Haven'], SHORT_PROSPECT.replace('Earth', 'Haven')]);
    expect(renamed.rows()).toEqual(['Civet · Prospect (Short) · Haven — Away — 10 min of play left']);
    const sent = (await renamed.stored()).missions;
    expect(sent.active[0]!.worldName).toBe('World 133');

    // A mission whose key is of no world the save knows keeps the name it was stored with.
    await renamed.behind([arc5MissionsWriteV1({ active: [{ ...sent.active[0]!, worldKey: 'cf1:world:nowhere', worldName: 'An Old Name' }], log: [{
      missionId: 'mission:7', creatureId: sent.active[0]!.creatureId, type: 'survey', length: 'short', worldKey: 'cf1:world:gone', worldName: 'A Lost Name', outcome: 'recalled',
      materials: [], stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: 0,
    }] })]);
    renamed.reopen();
    expect(renamed.rows()).toEqual(['Civet · Prospect (Short) · An Old Name — Away — 10 min of play left']);
    expect(renamed.chronicle()).toEqual(['Civet was recalled from A Lost Name (Survey, Short) and came home with nothing.']);
    renamed.recall().click();
    renamed.recall().click();
    await settled();
    expect(renamed.message()).toBe('Civet was recalled from An Old Name (Prospect, Short) and came home with nothing.');
  });

  it('the parts of the board stand in the painted port\'s order: slots, missions away, the pickers, what is told, Send, the last line, the Chronicle', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    page.recall().click();
    page.recall().click();
    await settled();
    await sendCivet(page);
    const PARTS = ['mission-slots', 'mission-row', 'mission-pickers', 'mission-disclosure', 'primary', 'mission-message', 'mission-chronicle'];
    const found = [...page.body().querySelectorAll('.mission-slots, .mission-row, .mission-pickers, .mission-disclosure, [data-send], [data-mission-message], .mission-chronicle')];
    expect(found.map((one) => one.className)).toEqual(PARTS);
    // In the document's own order, each part comes after the one before it (what a reader and a phone's one column follow).
    for (let index = 1; index < found.length; index++) expect(found[index - 1]!.compareDocumentPosition(found[index]!) & Node.DOCUMENT_POSITION_FOLLOWING, PARTS[index]).toBeTruthy();
    // Within a row: its line with the badge, then Claim, then Recall; within the form: the four pickers in their order.
    expect([...page.body().querySelectorAll('.mission-row > *')].map((one) => one.className)).toEqual(['mission-line', 'mission-acts']);
    expect([...page.body().querySelectorAll('.mission-acts button')].map((one) => one.textContent)).toEqual(['Claim', 'Recall']);
    expect([...page.body().querySelectorAll<HTMLElement>('.mission-pickers select')].map((one) => one.dataset['pick'])).toEqual(['companion', 'mission', 'length', 'world']);
  });

  it('Send with a companion, Prospect, Short and Earth chosen shows the companion Away with 10 min of play left, and the stored save holds the mission', async () => {
    const page = await missionsPage();
    const before = await page.receipts();
    // The second companion of the list is chosen, so the one sent is the one chosen and not merely the first.
    page.choose('companion', 'Platypus');
    expect([page.chosen('companion'), page.chosen('mission'), page.chosen('length'), page.chosen('world')]).toEqual(['Platypus', 'Prospect', 'Short', 'Earth']);
    const platypus = page.picker('companion').value;
    expect(platypus).toBe(page.creatureId(PLATYPUS));
    page.send().click();
    await settled();
    expect(page.rows()).toEqual(['Platypus · Prospect (Short) · Earth — Away — 10 min of play left']);
    expect(page.body().querySelector('.mission-badge')!.textContent).toBe('Away — 10 min of play left');
    // The row's last name and its dash are one piece of the line with the badge: a row too long for its line breaks
    // before the name, and the badge does not stand alone under it.
    const line = page.body().querySelector('.mission-line')!;
    const tail = line.querySelector('.mission-tail')!;
    expect([...line.childNodes].map((node) => (node instanceof HTMLElement && node.className !== '' ? `<${node.className}>` : node.textContent))).toEqual(['Platypus', ' · Prospect (Short) · ', '<mission-tail>']);
    expect([...tail.children].map((part) => [part.className, part.textContent])).toEqual([['mission-where', 'Earth — '], ['mission-badge', 'Away — 10 min of play left']]);
    expect([page.slots(), page.message()]).toEqual(['Field slots: 1 of 2 in use', 'Platypus set out. It returns after 10 min of play.']);
    expect([page.claim().textContent, page.claim().disabled, page.claim().title, page.recall().textContent, page.recall().title, page.claimWhy()])
      .toEqual(['Claim', true, 'Still away.', 'Recall', 'Recall any time: it comes home unhurt, with nothing.', []]);
    // The companion chosen stays chosen and cannot go twice.
    expect([page.chosen('companion'), page.send().disabled, page.sendWhy()]).toEqual(['Platypus', true, 'Busy — it can go once it is free.']);
    // One receipt, and the stored save holds the mission of the companion that was chosen, held for it.
    const stored = await page.stored();
    expect(await page.receipts()).toBe(before + 1);
    expect(stored.missions.active.map((one) => [one.creatureId, one.type, one.length, one.worldKey, one.worldName, one.readyAtActivePlayMs - one.dispatchedAtActivePlayMs]))
      .toEqual([[platypus, 'prospect', 'short', EARTH.key, 'Earth', 10 * MINUTE]]);
    expect([assignmentOf(stored.state, PLATYPUS), assignmentOf(stored.state, CIVET)]).toEqual([{ kind: 'mission', missionId: stored.missions.active[0]!.missionId }, null]);
    // Each companion of the board is a page of its own, and the board's name for it is the one a send takes.
    const board = missionBoardV1({ extensions: page.runtime.extensions, state: stored.state, activePlayMs: page.runtime.activePlayMs(), depositsOf: worldDeposits, worldNameOf: () => null, pick: MISSION_FIRST_PICK })!;
    expect(new Set(board.companions.map((one) => one.speciesId)).size).toBe(board.companions.length);
    expect(board.companions.find((one) => one.speciesId === PLATYPUS)!.creatureId).toBe(platypus);
  });

  it('two presses of Send inside one frame send one mission', async () => {
    const page = await missionsPage();
    const before = await page.receipts();
    const refused: string[] = [];
    page.env.bus.on('outcome:refused', ({ kind, reason }) => { refused.push(`${kind} ${reason}`); });
    const send = page.send();
    send.click();
    send.click();
    page.send().click();
    await settled();
    expect([(await page.stored()).missions.active.length, await page.receipts(), page.rows().length, page.slots()]).toEqual([1, before + 1, 1, 'Field slots: 1 of 2 in use']);
    // The second and third press never reached the save: the board took one, and says what that one did.
    expect([refused, page.message()]).toEqual([[], 'Civet set out. It returns after 10 min of play.']);
  });

  it('after ten minutes of play the badge reads Ready and Claim is enabled; the device clock alone does not do it', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    // The device's clock a day on: nothing of a mission moves.
    const day = 24 * 60 * MINUTE;
    const wall = page.env.clocks.wallNow();
    page.wallAhead = day;
    const real = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => real + day);
    // The instrument: the page's own wall clock, as the shell was handed it, now reads a day on.
    expect(page.env.clocks.wallNow() - wall).toBe(day);
    page.reopen();
    await page.beat();
    expect([page.rows(), page.claim().disabled]).toEqual([['Civet · Prospect (Short) · Earth — Away — 10 min of play left'], true]);
    // One second short of ten minutes of play: still away, a minute left (rounded up).
    page.play(10 * MINUTE - 1000);
    page.reopen();
    expect([page.rows(), page.claim().disabled]).toEqual([['Civet · Prospect (Short) · Earth — Away — 1 min of play left'], true]);
    // At ten minutes: Ready, on the panel left open, as soon as the save is next stored.
    page.play(1000);
    await page.loop.request('lifecycle');
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Ready']);
    expect([page.body().querySelector('.mission-badge')!.getAttribute('data-badge'), page.claim().disabled, page.claim().title, page.claimWhy()]).toEqual(['ready', false, '', []]);
  });

  it('a panel left open follows the heartbeat\'s own checkpoint, and the screen starts no timer of its own', async () => {
    const intervals = vi.spyOn(window, 'setInterval');
    const page = await missionsPage();
    await sendCivet(page);
    page.play(10 * MINUTE);
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Away — 10 min of play left']);
    await page.beat();
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Ready']);
    expect([page.timers.length, intervals.mock.calls.length]).toEqual([1, 0]);
  });

  it('Claim shows the return line, adds the materials to the stored hold, and the row leaves the board; the Chronicle gains the line', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    const holdBefore = (await page.stored()).hold;
    const xpBefore = Number((await page.stored()).state.codex.find(([id]) => id === CIVET)![1].g['xp'] ?? 0);
    page.play(10 * MINUTE);
    page.reopen();
    const before = await page.receipts();
    page.claim().click();
    await settled();
    const stored = await page.stored();
    const row = stored.missions.log[0]!;
    // A Short Prospect is never wounded: three materials of Earth's own deposits, by the game's world rules.
    expect(row.materials.reduce((sum, [, count]) => sum + count, 0)).toBe(3);
    expect(sealedFrom(row.materials, worldDeposits(EARTH)), JSON.stringify(row.materials)).toBe(true);
    const line = `Civet returned from Earth (Prospect, Short): ${row.materials.map(([id, count]) => `${count} ${id}`).join(', ')}, +2 XP.`;
    expect([page.message(), page.chronicle(), page.rows(), page.slots()]).toEqual([line, [line], [], 'Field slots: 0 of 2 in use']);
    expect(page.body().querySelector('.mission-chronicle h3')!.textContent).toBe('Mission Chronicle');
    expect(page.body().querySelector('[data-mission-message]')!.getAttribute('role')).toBe('status');
    // Exactly what the line says is in the stored hold, once; the companion is home with its experience.
    for (const [id, count] of row.materials) expect(stored.hold.get(id), id).toBe((holdBefore.get(id) ?? 0) + count);
    expect([await page.receipts(), stored.missions.active, assignmentOf(stored.state, CIVET), Number(stored.state.codex.find(([id]) => id === CIVET)![1].g['xp'])])
      .toEqual([before + 1, [], null, xpBefore + 2]);
    // The companion can go again.
    expect([page.chosen('companion'), page.send().disabled]).toEqual(['Civet', false]);
  });

  it('two presses of Claim pay once', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    const holdBefore = (await page.stored()).hold;
    page.play(10 * MINUTE);
    page.reopen();
    const before = await page.receipts();
    const refused: string[] = [];
    page.env.bus.on('outcome:refused', ({ kind, reason }) => { refused.push(`${kind} ${reason}`); });
    const claim = page.claim();
    claim.click();
    claim.click();
    await settled();
    expect(refused).toEqual([]);
    const stored = await page.stored();
    const gained = [...stored.hold].reduce((sum, [id, count]) => sum + count - (holdBefore.get(id) ?? 0), 0);
    expect([gained, await page.receipts(), stored.missions.log.length]).toEqual([3, before + 1, 1]);
  });

  it('the first press of Recall changes only the button\'s words; the second brings the companion home and the hold is unchanged', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    const sent = await page.stored();
    const before = await page.receipts();
    page.recall().click();
    await settled();
    expect([page.recall().textContent, page.recall().dataset['armed'], page.rows().length, page.slots(), page.message()])
      .toEqual(['Recall — it comes home with nothing', 'true', 1, 'Field slots: 1 of 2 in use', 'Civet set out. It returns after 10 min of play.']);
    const armed = await page.stored();
    expect([await page.receipts(), armed.missions, armed.state.cargo]).toEqual([before, sent.missions, sent.state.cargo]);
    page.recall().click();
    await settled();
    const line = 'Civet was recalled from Earth (Prospect, Short) and came home with nothing.';
    expect([page.rows(), page.slots(), page.message(), page.chronicle()]).toEqual([[], 'Field slots: 0 of 2 in use', line, [line]]);
    const stored = await page.stored();
    expect([await page.receipts(), stored.missions.active, stored.missions.log.map((one) => one.outcome), stored.state.cargo, stored.state.essence, assignmentOf(stored.state, CIVET)])
      .toEqual([before + 1, [], ['recalled'], sent.state.cargo, sent.state.essence, null]);
  });

  it('a Recall pressed once is asked of that mission alone: a press on another asks again', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    page.choose('companion', 'Platypus');
    page.send().click();
    await settled();
    const before = await page.receipts();
    page.recall(0).click();
    page.recall(1).click();
    await settled();
    expect([page.recall(0).textContent, page.recall(1).textContent, await page.receipts(), page.rows().length]).toEqual(['Recall', 'Recall — it comes home with nothing', before, 2]);
    // Another press that settles puts the question away: after a claim, the mission left must be asked again.
    page.play(10 * MINUTE);
    page.reopen();
    expect(page.recall(1).textContent).toBe('Recall — it comes home with nothing');
    page.claim(0).click();
    await settled();
    expect([page.rows().length, page.recall(0).textContent, page.recall(0).dataset['armed']]).toEqual([1, 'Recall', 'false']);
  });

  it('with the hold full, Claim is disabled, the reason is shown, and the mission is still Ready after a reload', async () => {
    const full = worldDeposits(EARTH).map((id): [string, number] => [id, 1_000_000]);
    const page = await missionsPage({ change: (state) => { state.cargo = full; } });
    await sendCivet(page);
    page.play(10 * MINUTE);
    page.reopen();
    const shown = (at: MissionsPage) => [at.rows(), at.claim().disabled, at.claim().title, at.claimWhy(), at.recall().disabled];
    const FULL = [['Civet · Prospect (Short) · Earth — Ready'], true, 'The hold is full — make room, then claim. Nothing is lost.', ['The hold is full — make room, then claim. Nothing is lost.'], false];
    expect(shown(page)).toEqual(FULL);
    // A press on the disabled button does nothing.
    const before = await page.receipts();
    page.claim().click();
    await settled();
    expect(await page.receipts()).toBe(before);
    // The page is left and the game opened again: the mission is as it was, and nothing was lost.
    await page.loop.hide();
    const again = await missionsPage({ backend: page.backend });
    expect(shown(again)).toEqual(FULL);
    expect((await again.stored()).state.cargo).toEqual(full);
  });

  it('Long is refused below Trusted with its reason shown beside Send; a Trusted companion may go, and a Devoted one is told half the chance', async () => {
    const page = await missionsPage({ held: [heldPage(11), heldPage(12, { bond: bondWith(8) }), heldPage(13, { bond: bondWith(15) })] });
    const third = page.options('companion').find((name) => name !== 'Platypus' && name !== 'Civet')!;
    page.choose('companion', 'Platypus');
    page.choose('length', 'Long');
    const LONG = (percent: number): string => `Long · 60 min of play · ${percent}% chance of a wound · brings materials from Earth’s deposits. Recall any time: it comes home with nothing.`;
    expect([page.chosen('companion'), page.disclosure(), page.send().disabled, page.send().title, page.sendWhy(), page.q<HTMLElement>('[data-send-why]').dataset['sendWhy']])
      .toEqual(['Platypus', LONG(20), true, 'Long missions need a Trusted bond (level 2).', 'Long missions need a Trusted bond (level 2).', 'bond-too-low']);
    const before = await page.receipts();
    page.send().click();
    await settled();
    expect([await page.receipts(), page.rows()]).toEqual([before, []]);
    page.choose('companion', 'Civet');
    expect([page.disclosure(), page.send().disabled, page.sendWhy()]).toEqual([LONG(20), false, null]);
    page.choose('companion', third);
    expect([page.disclosure(), page.send().disabled]).toEqual([LONG(10), false]);
    page.send().click();
    await settled();
    expect(page.rows()).toEqual([`${third} · Prospect (Long) · Earth — Away — 60 min of play left`]);
  });

  it('both slots in use: Send is refused with its reason, for whoever is chosen', async () => {
    const page = await missionsPage({ held: [heldPage(11), heldPage(12), heldPage(13)] });
    await sendCivet(page);
    page.choose('companion', 'Platypus');
    page.choose('mission', 'Survey');
    page.send().click();
    await settled();
    expect([page.slots(), page.rows().length]).toEqual(['Field slots: 2 of 2 in use', 2]);
    page.choose('companion', page.options('companion').find((name) => name !== 'Platypus' && name !== 'Civet')!);
    expect([page.send().disabled, page.sendWhy()]).toEqual([true, 'Both field slots are in use. Claim or recall one first.']);
  });

  it('a Prospect brings the materials of the world chosen, by the game\'s own world rules', async () => {
    const MARS = solWorld(SOL.mars);
    const page = await missionsPage({ landed: [[EARTH, 'Earth'], [MARS, 'Mars']] });
    // The instrument: the two worlds have different lists, and Mars holds something Earth does not.
    const [earth, mars] = [worldDeposits(EARTH), worldDeposits(MARS)];
    expect(mars.some((id) => !earth.includes(id))).toBe(true);
    expect(page.options('world')).toEqual(['Earth', 'Mars']);
    page.choose('world', 'Mars');
    page.choose('length', 'Standard');
    expect(page.disclosure()).toBe('Standard · 25 min of play · 10% chance of a wound · brings materials from Mars’s deposits. Recall any time: it comes home with nothing.');
    page.send().click();
    await settled();
    expect(page.rows()).toEqual(['Civet · Prospect (Standard) · Mars — Away — 25 min of play left']);
    page.play(25 * MINUTE);
    page.reopen();
    page.claim().click();
    await settled();
    const row = (await page.stored()).missions.log[0]!;
    expect(row.worldName).toBe('Mars');
    // Two neighbours of Mars's own list, in Mars's order; and not what the same rule would seal from Earth's.
    expect([sealedFrom(row.materials, mars), sealedFrom(row.materials, earth)], JSON.stringify(row.materials)).toEqual([true, false]);
    expect(sealedFrom(row.materials, [...mars].reverse())).toBe(false);
    expect(page.chronicle()[0]).toContain('returned from Mars (Prospect, Standard): ');
  });

  it('a new expedition, with nobody to send and nowhere to go, says what Send needs', async () => {
    const page = await missionsPage({ held: [], landed: [] });
    expect([page.slots(), page.options('companion'), page.options('world'), page.options('mission'), page.options('length')])
      .toEqual(['Field slots: 0 of 2 in use', [], [], ['Prospect', 'Survey'], ['Short', 'Standard', 'Long']]);
    expect([page.disclosure(), page.send().disabled, page.sendWhy(), page.chronicle()]).toEqual([null, true, 'Choose a companion, a mission and a world.', []]);
    // A companion and no world landed on: Send says to land on one (a named improvement; the painted port said "Choose…").
    const held = await missionsPage({ landed: [] });
    expect([held.options('companion'), held.options('world'), held.send().disabled, held.sendWhy(), held.send().title])
      .toEqual([['Civet', 'Platypus'], [], true, 'Land on a world first — missions go only where you have been.', 'Land on a world first — missions go only where you have been.']);
    expect(held.disclosure()).toBe(SHORT_PROSPECT.replace('Earth’s', 'this world’s'));
    const before = await held.receipts();
    held.send().click();
    await settled();
    expect([await held.receipts(), held.rows()]).toEqual([before, []]);
    // Nobody to send and a world landed on: the painted port's line, as before.
    const nobody = await missionsPage({ held: [] });
    expect([nobody.options('world'), nobody.send().disabled, nobody.sendWhy()]).toEqual([['Earth'], true, 'Choose a companion, a mission and a world.']);
  });
});
