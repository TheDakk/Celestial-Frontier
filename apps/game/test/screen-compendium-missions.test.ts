// @vitest-environment jsdom
// The way to the Missions screen from a companion's own page of the Compendium, on the whole app. The painted port
// drew its mission board on the page of every beast the expedition holds (its `main.ts`, 4195, 4239-4244, 9794-9801);
// here the board is a panel of its own (NI-1, Dakk, 2026-12-03) and the page has the button that opens it with that
// companion chosen, under the row of its own mission.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ARC5_MISSIONS_NAMESPACE_V1, type V5ExtensionWrite } from '@cf/persistence';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { farPlant, heldPage, plant } from './care-support';
import { MINUTE, missionsPage, shownStrings, type MissionsPage } from './screen-missions-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(400, 4000);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const codexDock = (): HTMLElement => document.querySelector<HTMLElement>('.dock [data-screen="compendium"]')!;
const codexPanel = (): HTMLElement => document.querySelector<HTMLElement>('#panel-compendium')!;
const missionsPanel = (): HTMLElement => document.querySelector<HTMLElement>('#panel-missions')!;
const open = (panel: HTMLElement): boolean => panel.getAttribute('aria-hidden') === 'false';
const card = (): HTMLElement | null => codexPanel().querySelector<HTMLElement>('.codex-card');
const way = (): HTMLButtonElement | null => codexPanel().querySelector<HTMLButtonElement>('[data-codex="missions"]');
const missionLine = (): string | null => codexPanel().querySelector('[data-sel="codex-mission"]')?.textContent ?? null;
/** Opens the Compendium, if it is shut, and the card of the page named, as a player does: every shelf opened, then the row. */
async function openCard(name: string): Promise<void> {
  if (!open(codexPanel())) codexDock().click();
  codexPanel().querySelector<HTMLElement>('[data-codex="back"]')?.click();
  for (const shelf of codexPanel().querySelectorAll<HTMLElement>('.codex-shelf[aria-expanded="false"]')) {
    codexPanel().querySelector<HTMLElement>(`.codex-shelf[data-shelf="${shelf.dataset.shelf!}"]`)!.click();
  }
  const row = [...codexPanel().querySelectorAll<HTMLButtonElement>('.codex-row')].find((one) => one.querySelector('.codex-row-name > [data-l10n-skip]')!.textContent === name);
  if (row === undefined) throw new Error(`the list shows no ${name}`);
  row.click();
  await settled();
}
/** Sends the companion named from the Missions panel, a Short Prospect to Earth, and closes the panel. */
async function send(page: MissionsPage, name: string): Promise<void> {
  if (!open(missionsPanel())) page.dock().click();
  page.choose('companion', name);
  page.send().click();
  await settled();
  page.dock().click();
}

describe('a companion\'s page of the Compendium and the Missions screen', () => {
  it('the page of a companion away says so and offers Missions', async () => {
    const page = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12), farPlant(7)] });
    // At home: the button, and no row.
    await openCard('Civet');
    expect([way()!.textContent, way()!.disabled, missionLine(), card()!.lastElementChild === way()!.parentElement]).toEqual(['Missions', false, null, true]);
    await send(page, 'Civet');
    // Away: the row of its own mission, as the board writes it, over the button.
    await openCard('Civet');
    expect([missionLine(), way()!.textContent, way()!.disabled]).toEqual(['Civet · Prospect (Short) · Earth — Away — 10 min of play left', 'Missions', false]);
    // Another companion's page shows no mission of the Civet's; a plant's page has no way to the missions at all.
    await openCard('Platypus');
    expect([missionLine(), way()?.textContent]).toEqual([null, 'Missions']);
    await openCard(farPlant(7)[1].name);
    expect([card() !== null, way(), codexPanel().querySelector('[data-sel="codex-missions"]')]).toEqual([true, null, null]);
    // Play goes on: the open card says so at the next save, and Ready when it is.
    await openCard('Civet');
    page.play(4 * MINUTE);
    await page.loop.request('lifecycle');
    expect(missionLine()).toBe('Civet · Prospect (Short) · Earth — Away — 6 min of play left');
    page.play(6 * MINUTE);
    await page.loop.request('lifecycle');
    expect([missionLine(), codexPanel().querySelector('[data-sel="codex-mission"] .mission-badge')!.getAttribute('data-badge')]).toEqual(['Civet · Prospect (Short) · Earth — Ready', 'ready']);
  });

  it('Missions opened from a page has that companion chosen', async () => {
    const page = await missionsPage({ held: [heldPage(11), heldPage(12)] });
    // What is chosen on the board before: the first companion of the board, and a Standard Survey.
    page.choose('mission', 'Survey');
    page.choose('length', 'Standard');
    expect(page.chosen('companion')).toBe('Civet');
    page.dock().click();
    await openCard('Platypus');
    const before = await page.receipts();
    way()!.click();
    // The Compendium closes, Missions opens with the Platypus chosen, and the rest of the choice is as it was left.
    expect([open(codexPanel()), open(missionsPanel()), page.chosen('companion'), page.chosen('mission'), page.chosen('length'), await page.receipts() - before])
      .toEqual([false, true, 'Platypus', 'Survey', 'Standard', 0]);
    expect(page.disclosure()).toContain('Standard');
    // Send sends the companion of the page.
    page.send().click();
    await settled();
    expect([page.rows(), (await page.stored()).missions.active.map((mission) => mission.creatureId)]).toEqual([['Platypus · Survey (Standard) · Earth — Away — 25 min of play left'], [page.creatureId(heldPage(11)[0])]]);
    // Closed, Missions hands the focus to the Compendium's own button.
    missionsPanel().querySelector<HTMLElement>('[data-pnx]')!.click();
    expect([open(missionsPanel()), document.activeElement === codexDock()]).toEqual([false, true]);
    // Each page chooses its own companion, whichever was chosen last.
    await openCard('Civet');
    way()!.click();
    expect([open(missionsPanel()), page.chosen('companion'), page.send().disabled]).toEqual([true, 'Civet', false]);
    // From the page of the companion away, the board opens on it and says why it cannot be sent again.
    await openCard('Platypus');
    way()!.click();
    expect([page.chosen('companion'), page.send().disabled, page.sendWhy()]).toEqual(['Platypus', true, 'Busy — it can go once it is free.']);
  });

  it('a page that may not write still opens Missions from a companion\'s page, and stores nothing', async () => {
    const first = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12)] });
    await first.loop.request('lifecycle');
    const page = await missionsPage({ backend: first.backend, closed: true });
    expect(page.runtime.diagnostics().leaseOwned).toBe(false);
    await openCard('Civet');
    const before = await page.receipts();
    way()!.click();
    expect([open(missionsPanel()), page.chosen('companion'), await page.receipts() - before, page.chrome.toast.textContent]).toEqual([true, 'Civet', 0, '']);
  });

  it('while the mission record cannot be read a page has no way to the missions, as the painted port drew no board', async () => {
    const page = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12)] });
    await openCard('Civet');
    expect(way()).not.toBeNull();
    const damaged: V5ExtensionWrite = { segment: 'player', namespace: ARC5_MISSIONS_NAMESPACE_V1, carrier: { version: 1, json: '{"active":"x","log":[],"schema":"cf-v2-arc5-missions/v1"}' } };
    await plant(page, [damaged]);
    expect([card() !== null, way(), codexPanel().querySelector('[data-sel="codex-missions"]')]).toEqual([true, null, null]);
  });

  it('every string of the way to the missions is in the Compendium\'s catalogue, and another locale rewrites each; the names are data', async () => {
    const page = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12)] });
    await send(page, 'Civet');
    await openCard('Civet');
    const shown = [...shownStrings(codexPanel().querySelector('[data-sel="codex-missions"]')!)];
    expect(shown.sort()).toEqual(['Away —', 'Missions', 'min of play left', '· Prospect (Short) ·', '—']);
    expect(shown.filter((words) => !COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    for (const words of ['Ready', '· Survey (Long) ·']) expect(COMPENDIUM_CATALOG.strings, words).toContain(words);
    page.dock().click();
    page.dock().click();

    const pseudo = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12)], search: '?locale=qps-ploc' });
    if (!open(missionsPanel())) pseudo.dock().click();
    pseudo.picker('companion').value = pseudo.creatureId(heldPage(12)[0]);
    pseudo.picker('companion').dispatchEvent(new Event('change', { bubbles: true }));
    pseudo.send().click();
    await settled();
    pseudo.dock().click();
    await openCard('Civet');
    const section = codexPanel().querySelector('[data-sel="codex-missions"]')!;
    expect([...shownStrings(section)].filter((words) => COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    expect([way()!.textContent, [...section.querySelectorAll('[data-sel="codex-mission"] > [data-l10n-skip]')].map((name) => name.textContent)]).toEqual([pseudoLocalize('Missions'), ['Civet', 'Earth']]);
  });

  it('the focus stays on the Missions button across a redraw of the card', async () => {
    const page = await missionsPage({ closed: true, held: [heldPage(11), heldPage(12)] });
    await openCard('Civet');
    way()!.focus();
    const before = way();
    await page.loop.request('lifecycle');
    expect([way() === before, document.activeElement === way()]).toEqual([false, true]);
  });
});
