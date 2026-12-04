// @vitest-environment jsdom
// The Missions screen at its edges: the focus across a redraw, every string in the catalogue, a page that may not
// write, a record that cannot be read, a press that arrives after the save has moved on, a companion gone, and an
// action stored otherwise than it was staged.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ARC5_MISSIONS_NAMESPACE_V1, arc5MissionsWriteV1, type V5ExtensionWrite } from '@cf/persistence';
import { MISSION_NEW_WORDS, settleMissionSendV1 } from '../src/care';
import { MISSIONS_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { EARTH } from './capture-support';
import { CIVILIZED, bondWith, earthId, heldPage, missionSession, plant, worldDeposits } from './care-support';
import { NOW, dump } from './save-support';
import { MINUTE, READ_ONLY, answerAnotherWitnessAlways, missionsPage, shownStrings, type MissionsPage } from './screen-missions-support';
import { pretendLayout, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const CIVET = earthId(12);
async function sendCivet(page: MissionsPage): Promise<void> {
  page.choose('companion', 'Civet');
  page.send().click();
  await settled();
}

describe('the Missions screen keeps the focus', () => {
  it('focus stays on the control pressed across the redraw', async () => {
    const page = await missionsPage();
    // A picker: the board is drawn again for the choice, and the picker still has the focus and the choice.
    for (const [name, label] of [['length', 'Standard'], ['mission', 'Survey'], ['companion', 'Platypus'], ['world', 'Earth']] as const) {
      const before = page.picker(name);
      before.focus();
      page.choose(name, label);
      expect([document.activeElement === page.picker(name), page.picker(name) === before, page.chosen(name)], name).toEqual([true, false, label]);
    }
    // Send: the companion is away, so Send can no longer be pressed; the first control that can be has the focus.
    page.send().focus();
    page.send().click();
    await settled();
    expect([page.send().disabled, document.activeElement === page.recall(), page.body().contains(document.activeElement)]).toEqual([true, true, true]);
    // Recall, first press: the same button, with its new words.
    page.recall().click();
    expect([document.activeElement === page.recall(), page.recall().textContent]).toEqual([true, 'Recall — it comes home with nothing']);
    // Second press: the row leaves, and the first control of the board has the focus.
    page.recall().click();
    await settled();
    expect([page.rows(), document.activeElement === page.picker('companion')]).toEqual([[], true]);
    // A redraw the player did not ask for (the save stored) leaves a focus outside the board where it is.
    page.dock().focus();
    await page.loop.request('lifecycle');
    expect(document.activeElement).toBe(page.dock());
  });

  it('Claim keeps the focus on the board when its row leaves', async () => {
    const page = await missionsPage({ held: [heldPage(11), heldPage(12)] });
    await sendCivet(page);
    page.choose('companion', 'Platypus');
    page.send().click();
    await settled();
    page.play(10 * MINUTE);
    page.reopen();
    page.claim(1).focus();
    page.claim(1).click();
    await settled();
    // One row is left: its Claim, the first control that can be pressed, has the focus.
    expect([page.rows().length, document.activeElement === page.claim(0), page.claim(0).disabled]).toEqual([1, true, false]);
  });
});

describe('the words of the Missions screen', () => {
  /** A board with a mission away, one ready and unclaimable, the status line of a return and a Chronicle of three kinds. */
  async function busyBoard(search: string) {
    const page = await missionsPage({
      search, held: [heldPage(11), heldPage(12, { bond: bondWith(8) }), heldPage(13)], landed: [[EARTH, 'Earth'], [CIVILIZED(), null]],
      // The first send is a Long Survey that comes home wounded.
      sessionSeed: missionSession((wound) => wound < 0.05),
    });
    const send = async (companion: number, mission: number, length: number, world: number): Promise<void> => {
      for (const [name, index] of [['companion', companion], ['mission', mission], ['length', length], ['world', world]] as const) {
        const select = page.picker(name);
        select.value = select.options[index]!.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      page.send().click();
      await settled();
    };
    const civet = [...page.picker('companion').options].findIndex((one) => one.textContent === 'Civet');
    await send(civet, 1, 2, 0);
    page.play(60 * MINUTE);
    page.reopen();
    page.claim().click();
    await settled();
    await send((civet + 1) % 3, 0, 0, 1);
    page.recall().click();
    page.recall().click();
    await settled();
    await send((civet + 1) % 3, 0, 1, 0);
    page.play(25 * MINUTE);
    page.reopen();
    page.claim().click();
    await settled();
    await send((civet + 2) % 3, 1, 0, 1);
    page.recall().click();
    return page;
  }

  it('every string shown is in the catalogue', async () => {
    const page = await busyBoard('');
    // The instrument: the board shows a row with its badge, an armed Recall, the status line and a Chronicle of three.
    expect([page.rows().length, page.recall().dataset['armed'], page.chronicle().length]).toEqual([1, 'true', 3]);
    expect(page.chronicle()[2]).toMatch(/^Civet returned from Earth \(Survey, Long\): 3 Stardust, \+8 XP\. It came back (Injured|Bruised)\. “.+” It kept a memento of the place\.$/);
    expect(page.chronicle()[1]).toBe(`${page.chronicle()[1]!.split(' was recalled')[0]} was recalled from ${page.options('world')[1]} (Prospect, Short) and came home with nothing.`);
    expect(page.options('world')[1]).not.toMatch(/^World \d+$/);
    expect(page.chronicle()[0]).toMatch(/ returned from Earth \(Prospect, Standard\): (\d+ \w+, )+\+4 XP\./);
    expect(page.message()).toMatch(/ set out\. It returns after 10 min of play\.$/);
    const panel = document.querySelector<HTMLElement>('#panel-missions')!;
    const shown = [...shownStrings(panel)];
    expect(shown.length).toBeGreaterThan(25);
    expect(shown.filter((text) => !MISSIONS_CATALOG.strings.includes(text))).toEqual([]);
    // What is marked as the expedition's own is a name, a world, a material or a number, and nothing of the interface's.
    const names = new Set([...page.options('companion'), ...page.options('world'), ...worldDeposits(EARTH), ...worldDeposits(CIVILIZED())]);
    const data = [...panel.querySelectorAll('[data-l10n-skip]')].map((one) => one.textContent ?? '');
    expect(data.length).toBeGreaterThan(15);
    expect(data.filter((text) => !names.has(text) && !/^\d+$/.test(text))).toEqual([]);
    // A reader hears Stardust where the eye sees its icon.
    expect(panel.querySelector('.mission-log [role="img"]')!.getAttribute('aria-label')).toBe('Stardust');
  });

  it('in the pseudo-locale every string of the interface is rewritten and every name is left as it is', async () => {
    const page = await busyBoard('?locale=qps-ploc');
    const panel = document.querySelector<HTMLElement>('#panel-missions')!;
    const rewritten = new Set(MISSIONS_CATALOG.strings.map(pseudoLocalize));
    // The board and its title are the screen's; the panel's own label and close control are the chrome's, which
    // rewrites no panel's.
    const shown = [...shownStrings(page.body()), ...shownStrings(panel.querySelector('.sheet-title')!)];
    expect(shown.length).toBeGreaterThan(25);
    expect(shown.filter((text) => !rewritten.has(text))).toEqual([]);
    expect([panel.getAttribute('aria-label'), panel.querySelector('[data-pnx]')!.getAttribute('aria-label')]).toEqual(['Missions', 'Close Missions']);
    expect(document.querySelector('#panel-missions .sheet-title')!.textContent).toBe(pseudoLocalize('Missions'));
    expect(page.body().querySelector('.mission-chronicle h3')!.textContent).toBe(pseudoLocalize('Mission Chronicle'));
    expect([...page.picker('companion').options].map((one) => one.textContent).sort()).toContain('Civet');
    expect(page.recall().textContent).toBe(pseudoLocalize('Recall — it comes home with nothing'));
  });
});

describe('the Missions screen refuses', () => {
  it('on a protected save every action is refused and says so', async () => {
    const first = await missionsPage({ held: [heldPage(11), heldPage(12)] });
    await sendCivet(first);
    first.play(10 * MINUTE);
    first.choose('companion', 'Platypus');
    first.choose('length', 'Standard');
    first.send().click();
    await settled();
    await first.loop.request('lifecycle');
    // A second page of the same expedition: it reads the board and may not write.
    const page = await missionsPage({ backend: first.backend });
    expect(page.runtime.diagnostics().leaseOwned).toBe(false);
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Ready', 'Platypus · Prospect (Standard) · Earth — Away — 25 min of play left']);
    const rows = await dump(page.backend);
    const refusedAs = async (press: () => void): Promise<void> => {
      page.chrome.toast.replaceChildren();
      press();
      await settled();
      expect(page.chrome.toast.textContent).toBe(READ_ONLY);
    };
    await refusedAs(() => page.claim(0).click());
    // The first press of Recall writes nothing and is allowed; the second is the one refused.
    page.recall(1).click();
    expect(page.recall(1).textContent).toBe('Recall — it comes home with nothing');
    await refusedAs(() => page.recall(1).click());
    // Both slots are in use, so the board itself offers no Send (the next test presses Send on such a page).
    expect(page.send().disabled).toBe(true);
    expect([page.rows().length, page.message()]).toEqual([2, null]);
    expect({ ...await dump(page.backend), meta: null }).toEqual({ ...rows, meta: null });
  });

  it('on a page that may not write, Send is refused in the read-only words and nothing is stored', async () => {
    const first = await missionsPage();
    const page = await missionsPage({ backend: first.backend });
    const rows = await dump(page.backend);
    expect([page.runtime.diagnostics().leaseOwned, page.send().disabled]).toEqual([false, false]);
    page.chrome.toast.replaceChildren();
    page.send().click();
    await settled();
    expect([page.chrome.toast.textContent, page.rows(), page.message()]).toEqual([READ_ONLY, [], null]);
    expect({ ...await dump(page.backend), meta: null }).toEqual({ ...rows, meta: null });
    // The first page gives the save up: on its next heartbeat this page holds it, and the same press sends.
    await first.runtime.release();
    await page.beat();
    page.send().click();
    await settled();
    expect(page.rows()).toEqual(['Civet · Prospect (Short) · Earth — Away — 10 min of play left']);
  });

  it('a mission record that cannot be read shows no board, says so, and is left as it is', async () => {
    const page = await missionsPage();
    const damaged: V5ExtensionWrite = { segment: 'player', namespace: ARC5_MISSIONS_NAMESPACE_V1, carrier: { version: 1, json: '{"active":"x","log":[],"schema":"cf-v2-arc5-missions/v1"}' } };
    await plant(page, [damaged]);
    expect(page.body().textContent).toBe('Missions are unavailable until the save is repaired.');
    expect(page.body().querySelector('button, select')).toBeNull();
    expect(page.runtime.extensions.player?.[ARC5_MISSIONS_NAMESPACE_V1]).toEqual(damaged.carrier);
  });

  it('a stale or repeated press refuses in the board\'s words, and commits nothing', async () => {
    const page = await missionsPage({ held: [heldPage(11), heldPage(12), heldPage(13)] });
    await sendCivet(page);
    page.play(10 * MINUTE);
    page.reopen();
    const sent = (await page.stored()).missions;
    const behindTheBoard = async (press: () => void): Promise<string | null> => {
      const before = await page.receipts();
      press();
      await settled();
      expect(await page.receipts()).toBe(before);
      return page.message();
    };
    // The save moves on behind the board (another press landed first): the mission is home already.
    const home = { ...sent.active[0]!, outcome: 'recalled' as const, materials: [], stardust: 0, xp: 0, hurt: 0, loreIndex: null, memento: null, atActivePlayMs: 10 * MINUTE };
    const { sealed: _sealed, dispatchedAtActivePlayMs: _sent, readyAtActivePlayMs: _ready, ...row } = home;
    await page.behind([arc5MissionsWriteV1({ active: [], log: [row] })]);
    expect([page.claim().disabled, page.rows().length]).toEqual([false, 1]);
    expect(await behindTheBoard(() => page.claim().click())).toBe('Already claimed. Nothing changed.');
    // The board has caught up: the row is gone.
    expect(page.rows()).toEqual([]);

    // A Recall of a mission that is home already.
    await page.behind([arc5MissionsWriteV1(sent)]);
    page.reopen();
    page.recall().click();
    await page.behind([arc5MissionsWriteV1({ active: [], log: [row] })]);
    expect(await behindTheBoard(() => page.recall().click())).toBe('Mission unavailable. Nothing changed.');

    // A Send when both slots were taken behind the board.
    page.choose('companion', 'Platypus');
    expect(page.send().disabled).toBe(false);
    const other = { ...sent.active[0]!, missionId: 'mission:9001', creatureId: 'creature:elsewhere' };
    await page.behind([arc5MissionsWriteV1({ active: [sent.active[0]!, other], log: [] })]);
    expect(await behindTheBoard(() => page.send().click())).toBe('Both field slots are in use. Claim or recall one first.');
    expect([page.slots(), page.send().disabled, page.sendWhy()]).toEqual(['Field slots: 2 of 2 in use', true, 'Both field slots are in use. Claim or recall one first.']);
    // No line a press was answered with holds a code.
    expect(page.body().textContent).not.toMatch(/refused:|mission-not-active|slots-full/);
  });

  it('a mission whose companion is gone can only be recalled, and says so; a claim pressed anyway says the same', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    page.play(10 * MINUTE);
    page.reopen();
    const sent = (await page.stored()).missions;
    expect(page.claim().disabled).toBe(false);
    // Behind the board the mission's companion leaves the Compendium (in play: a scout lost to a strike while away).
    await page.behind([arc5MissionsWriteV1({ active: [{ ...sent.active[0]!, creatureId: 'creature:gone' }], log: [] })]);
    const before = await page.receipts();
    page.claim().click();
    await settled();
    expect([page.message(), await page.receipts()]).toEqual([MISSION_NEW_WORDS.companionGone, before]);
    expect(page.message()).toBe('This companion is gone. Recall the mission to free its slot.');
    // The board, drawn again, offers Recall alone and says why under the row.
    expect(page.rows()).toEqual(['Companion · Prospect (Short) · Earth — Ready']);
    expect([page.claim().disabled, page.claimWhy(), page.q<HTMLElement>('[data-claim-why]').dataset['claimWhy'], page.recall().disabled])
      .toEqual([true, ['This companion is gone. Recall the mission to free its slot.'], 'creature-not-found', false]);
    page.recall().click();
    page.recall().click();
    await settled();
    expect([page.rows(), page.slots(), page.message()]).toEqual([[], 'Field slots: 0 of 2 in use', 'Companion was recalled from Earth (Prospect, Short) and came home with nothing.']);
    expect((await page.stored()).missions.active).toEqual([]);
  });

  it('the word for a companion that is gone is the interface\'s own: a locale rewrites it in the row, the line and the Chronicle', async () => {
    const page = await missionsPage({ search: '?locale=qps-ploc' });
    await sendCivet(page);
    const sent = (await page.stored()).missions;
    await page.behind([arc5MissionsWriteV1({ active: [{ ...sent.active[0]!, creatureId: 'creature:gone' }], log: [] })]);
    page.reopen();
    const word = pseudoLocalize('Companion');
    expect(page.rows()[0]!.startsWith(`${word} `)).toBe(true);
    page.recall().click();
    page.recall().click();
    await settled();
    expect([page.message()!.startsWith(`${word} `), page.chronicle()[0]!.startsWith(`${word} `)]).toEqual([true, true]);
    // A companion that is there keeps its own name in the same places.
    page.choose('companion', 'Platypus');
    page.send().click();
    await settled();
    expect([page.rows()[0]!.startsWith('Platypus '), page.message()!.startsWith('Platypus ')]).toEqual([true, true]);
  });

  it('an action stored otherwise than it was staged stops the page, as every screen\'s does: a send, a claim and a recall alike', async () => {
    const presses: Record<string, (page: MissionsPage) => void> = {
      send: (page) => { page.choose('companion', 'Platypus'); page.send().click(); },
      claim: (page) => { page.claim().click(); },
      recall: (page) => { page.recall().click(); page.recall().click(); },
    };
    for (const [name, press] of Object.entries(presses)) {
      const page = await missionsPage();
      await sendCivet(page);
      page.play(10 * MINUTE);
      page.reopen();
      // The instrument: before storage lies, the page is whole and the press is there to take.
      expect([page.loop.status === 'reload-required', page.reloads, page.claim().disabled], name).toEqual([false, 0, false]);
      const reloads: string[] = [];
      page.env.bus.on('save:reload-required', ({ reason }) => { reloads.push(reason); });
      answerAnotherWitnessAlways(page);
      press(page);
      await settled();
      expect([reloads.length, page.reloads, page.loop.status], name).toEqual([1, 1, 'reload-required']);
      expect(page.message(), name).toBeNull();
    }
  });

  it('a press that fails outright says that nothing changed', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    const before = await page.receipts();
    page.loop.settle = (() => Promise.reject(new Error('the door fell off'))) as typeof page.loop.settle;
    page.recall().click();
    page.recall().click();
    await settled();
    expect([page.message(), await page.receipts(), page.rows().length]).toEqual(['Mission unavailable. Nothing changed.', before, 1]);
    // The board takes a press again.
    page.recall().click();
    expect(page.recall().textContent).toBe('Recall — it comes home with nothing');
  });

  it('the last line is cleared when a press is taken, and a press that settles after the panel was closed and opened again still says its line', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    expect(page.message()).toBe('Civet set out. It returns after 10 min of play.');
    // A first press of Recall takes nothing: the line stands.
    page.recall().click();
    expect(page.message()).toBe('Civet set out. It returns after 10 min of play.');
    // The second is taken: the line goes at once, before the save has answered.
    page.recall().click();
    expect([page.message(), page.rows().length]).toEqual([null, 1]);
    // The panel is closed and opened while the press settles: the board now shown says the line.
    page.reopen();
    expect(page.message()).toBeNull();
    await settled();
    expect([page.message(), page.rows()]).toEqual(['Civet was recalled from Earth (Prospect, Short) and came home with nothing.', []]);
  });

  it('a stale page is told the save changed hands, in the painted port\'s words', async () => {
    const page = await missionsPage();
    // Another page of the expedition has written since this one last looked: the commit meets a revision that is not its own.
    await page.backend.apply([{ store: 'meta', key: 'f3:revision', value: '99' }]);
    const before = await page.receipts();
    page.send().click();
    await settled();
    expect([page.message(), await page.receipts(), page.loop.status]).toEqual(['Missions unavailable. Nothing changed.', before, 'reload-required']);
    expect(page.rows()).toEqual([]);
  });
});

describe('the Missions screen follows the store', () => {
  it('the board is read from what is stored: a hold filled in storage refuses the claim the page\'s own state would offer', async () => {
    const page = await missionsPage();
    await sendCivet(page);
    page.play(10 * MINUTE);
    page.reopen();
    expect([page.claim().disabled, page.claimWhy()]).toEqual([false, []]);
    // Storage moves on without this page's own state following (what a claim is weighed against is the stored hold).
    await page.behind([], (draft) => { draft.cargo = worldDeposits(EARTH).map((id): [string, number] => [id, 1_000_000]); });
    expect(page.live.cargo).toEqual([]);
    page.reopen();
    expect([page.claim().disabled, page.claimWhy()]).toEqual([true, ['The hold is full — make room, then claim. Nothing is lost.']]);
  });


  it('a mission sent while the panel is open joins the board when it is stored', async () => {
    const page = await missionsPage();
    expect(page.rows()).toEqual([]);
    const outcome = await settleMissionSendV1({ door: page.loop, depositsOf: worldDeposits }, { speciesId: CIVET, type: 'survey', length: 'standard', worldKey: EARTH.key, codecNow: NOW });
    expect(outcome.kind).toBe('committed');
    expect([page.rows(), page.slots()]).toEqual([['Civet · Survey (Standard) · Earth — Away — 25 min of play left'], 'Field slots: 1 of 2 in use']);
  });

  it('what is chosen, the last line and an armed Recall are kept while the panel is closed', async () => {
    const page = await missionsPage();
    page.choose('mission', 'Survey');
    page.choose('length', 'Standard');
    page.send().click();
    await settled();
    page.recall().click();
    page.reopen();
    expect([page.chosen('mission'), page.chosen('length'), page.message(), page.recall().textContent])
      .toEqual(['Survey', 'Standard', 'Civet set out. It returns after 25 min of play.', 'Recall — it comes home with nothing']);
  });
});
