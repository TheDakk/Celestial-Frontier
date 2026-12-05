// @vitest-environment jsdom
// One name for a world, wherever the game shows it: the caption of the map's keyboard ring, the survey card's title,
// the Star Atlas row charted from that card, the Star Atlas entry planetfall makes, and the Missions board all pass
// through the world system's `describePlace`. Held here on the whole app, for a world never renamed and for one the explorer renamed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EARTH } from './capture-support';
import { SOL, solWorld } from './landing-support';
import { canvas, cardTitle, key, rest } from './screen-map-support';
import { missionsPage } from './screen-missions-support';
import { control } from './screen-survey-support';
import { bootPage, pretendLayout, pretendSize, runFrames, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(800, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

/** What each place calls Earth on an expedition with these names: the card, the Atlas row charted from it, the board. */
async function namesOfEarth(names: Array<[string, string]>) {
  const sol = (await bootPage()).nav.solRoute();
  const page = await missionsPage({ closed: true, width: 800, height: 600, landed: [[EARTH, null]], change: (state) => { state.customNames = names; state.savedView = sol; } });
  rest(page);
  canvas().focus();
  const held = (): string => document.querySelector('.map-focus span')?.textContent ?? '';
  // The ring is stepped round the Sun's bodies until its caption is Earth's name on this expedition; with no such
  // caption anywhere it ends on another body, and every name below is then that body's.
  const wanted = names.find(([place]) => place === 'p133')?.[1] ?? 'Earth';
  for (let i = 0; i < 40 && held() !== wanted; i++) { key(canvas(), 'ArrowRight'); runFrames(page, 1); }
  const ring = held();
  key(canvas(), 'Enter');
  await settled();
  const card = cardTitle();
  control('add').click();
  await settled();
  document.querySelector<HTMLElement>('.dock [data-screen="atlas"]')!.click();
  const atlas = document.querySelector('#panel-atlas .atlas-name')?.textContent ?? null;
  page.dock().click();
  const stored = (await page.stored()).state.logMap.map(([, entry]) => entry['title']);
  return { page, ring, card, atlas, stored, picker: page.options('world'), disclosure: page.disclosure() };
}

describe('a world has one name', () => {
  it('Earth, never renamed, is Earth on its card, in the Star Atlas and on the Missions board', async () => {
    const shown = await namesOfEarth([]);
    expect([shown.ring, shown.card, shown.atlas, shown.stored, shown.picker]).toEqual(['Earth', 'Earth', 'Earth', ['Earth'], ['Earth']]);
    expect(shown.disclosure).toContain('brings materials from Earth’s deposits');
  });

  it('a world the explorer renamed has that name in all four, the map\'s ring included', async () => {
    const shown = await namesOfEarth([['p133', 'Haven']]);
    expect([shown.ring, shown.card, shown.atlas, shown.stored, shown.picker]).toEqual(['Haven', 'Haven', 'Haven', ['Haven'], ['Haven']]);
    expect(shown.disclosure).toContain('brings materials from Haven’s deposits');
  });

  it('planetfall charts a renamed world under the explorer\'s name, and the board calls it the same', async () => {
    const MARS = solWorld(SOL.mars);
    const page = await missionsPage({ closed: true, landed: [[MARS, null]], change: (state) => { state.customNames = [['p134', 'Rust']]; } });
    page.env.bus.emit('landing:arrived', { address: MARS, regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    expect((await page.stored()).state.logMap.map(([id, entry]) => [id, entry['title']])).toEqual([['p134', 'Rust']]);
    page.dock().click();
    expect(page.options('world')).toEqual(['Rust']);
  });
});
