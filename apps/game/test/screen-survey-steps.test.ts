// @vitest-environment jsdom
// The survey card's steps beyond its own rows: planetfall and the Atlas, an action that diverged, and a board
// opening over the card. LEGACY celestial-frontier.html, v1.8.9, cited at each.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describePickWithState } from '@cf/domain-descriptors';
import { createSessionRNG } from '@cf/domain-sessionrng';
import { biomeFor } from '@cf/domain-strays';
import { systemFor } from '@cf/domain-worldgen';
import { prepareF4AuthorityUpdate } from '@cf/persistence';
import { resolveCF1WorldAddress } from '@cf/scene';
import type { GameEvents } from '../src/events';
import { surveyCardPorts } from '../src/screens/survey-ports';
import { pseudoLocalize } from '../src/ui';
import { SOL, landingSession, solWorld, worldFacts } from './landing-support';
import { NOW } from './save-support';
import { canvas, cardTitle, key, rest, type Page } from './screen-map-support';
import { READ_ONLY, control, pastTraining, stored, withCard } from './screen-survey-support';
import { answerAnotherWitness, bootPage, pretendLayout, pretendSize, runFrames, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(800, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

describe('planetfall and the Atlas', () => {
  const seeded = (seed: number) => prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(seed).state()).extensions;

  it('only the first landing on a world charts it: removed from the Atlas and landed on again, it stays removed (LEGACY 13193, 13201-13202)', async () => {
    const page = await withCard('Mars', { backend: await pastTraining(seeded(landingSession())) });
    control('land').click();
    await settled();
    expect([(await stored(page)).logMap.map(([id]) => id), page.added]).toEqual([['p134'], [{ id: 'p134' }]]);
    control('del').click();
    await settled();
    control('land').click();
    await settled();
    expect(page.arrived.map((event) => event.firstLanding)).toEqual([true, false]);
    expect([(await stored(page)).logMap, page.added.length, control('add').textContent]).toEqual([[], 1, '+ Add to Star Atlas']);
  });

  it('a first landing charts the world whatever road led to it: the landing\'s own word is what is heard', async () => {
    const page = await bootPage({ backend: await pastTraining(seeded(landingSession())), width: 800, height: 600 });
    const added: Array<GameEvents['atlas:add']> = [];
    page.env.bus.on('atlas:add', (event) => { added.push(event); });
    const mars = solWorld(SOL.mars);
    // Said by some other screen's landing, with no card open; then a later landing on the same world, and one in training.
    page.env.bus.emit('landing:arrived', { address: mars, regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    const row = (await stored(page)).logMap.map(([id, entry]) => [id, entry['title'], entry['sub'], (entry['where'] as { type: string; pseed: number }).pseed]);
    expect([row, added]).toEqual([[['p134', 'Mars', biomeFor(worldFacts(mars).planet, worldFacts(mars).band)!['n'], 134]], [{ id: 'p134' }]]);
    page.env.bus.emit('landing:arrived', { address: solWorld(SOL.venus), regionKey: null, route: 'land', salt: 0, firstLanding: false });
    page.env.bus.emit('landing:arrived', { address: solWorld(SOL.earth), regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    expect((await stored(page)).logMap.map(([id]) => id)).toEqual(['p134']);
    const training = await bootPage({ width: 800, height: 600 });
    training.env.bus.emit('landing:arrived', { address: mars, regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    expect((await stored(training)).logMap).toEqual([]);
  });

  // Universe cell -678,-275: the game's own generator gives the fifth world of this star the seed 133; cell 1154,1245:
  // a generated star with Sol's number, whose third world is numbered 133 (tests/cross/earth-identity.test.ts).
  const FOREIGN_133 = [
    { galaxy: { seed: 3048077458, x: -270834.47875548154, y: -109679.78646457195 }, star: { seed: 712952041, x: -386.5983004742302, y: 1058.3350334046409 } },
    { galaxy: { seed: 70721635, x: 461898.69409045205, y: 498180.30165405944 }, star: { seed: 424242, x: 1001.936125909444, y: -198.71980668464676 } },
  ];
  const foreign = (at: (typeof FOREIGN_133)[number]) => {
    const resolved = resolveCF1WorldAddress({ ...at, planet: { seed: 133 } });
    if (!resolved.ok) throw new Error(resolved.reason);
    return resolved.address;
  };

  it('a first landing on a generated world that was given Earth\'s number charts it, as on any world: home is Earth\'s whole address', async () => {
    // The legacy game, reading the number alone, would take either world for home and chart nothing (13201).
    for (const at of FOREIGN_133) {
      const page = await bootPage({ backend: await pastTraining(seeded(landingSession())), width: 800, height: 600 });
      page.env.bus.emit('landing:arrived', { address: solWorld(SOL.earth), regionKey: null, route: 'land', salt: 0, firstLanding: true });
      await settled();
      expect((await stored(page)).logMap).toEqual([]);
      page.env.bus.emit('landing:arrived', { address: foreign(at), regionKey: null, route: 'land', salt: 0, firstLanding: true });
      await settled();
      expect((await stored(page)).logMap.map(([, entry]) => (entry['where'] as { star: { seed: number } }).star.seed)).toEqual([at.star.seed]);
    }
  });

  it('KNOWN FAULT, awaiting Dakk\'s decision, not the wanted outcome: a generated world numbered 133 is charted under Earth\'s own Atlas id', async () => {
    // Saves are keyed by the planet seed alone: the Atlas id (`p133`) and the landed, surveyed and conquered sets.
    // So a generated world numbered 133 and Earth share that state. This test only records what happens today;
    // the cure is keys by address, which needs a plan and Dakk's word. When that lands, this test is to be replaced.
    const page = await bootPage({ backend: await pastTraining(seeded(landingSession())), width: 800, height: 600 });
    page.env.bus.emit('landing:arrived', { address: foreign(FOREIGN_133[0]!), regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    expect((await stored(page)).logMap.map(([id, entry]) => [id, entry['title']])).toEqual([['p133', 'Seisa']]);
  });

  it('a world the explorer renamed is charted under that name, as its card is titled (LEGACY 5525, 13771, 14418)', async () => {
    const renamed = await pastTraining(seeded(landingSession()), (state) => { state.customNames = [['p134', 'Rust']]; });
    const page = await bootPage({ backend: renamed, width: 800, height: 600 });
    page.env.bus.emit('landing:arrived', { address: solWorld(SOL.mars), regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    expect((await stored(page)).logMap.map(([id, entry]) => [id, entry['title']])).toEqual([['p134', 'Rust']]);
  });

  it('a rolled landing on a hostile world says Through the Fire (LEGACY 13443-13444)', async () => {
    const page = await withCard('Venus', { backend: await pastTraining(seeded(landingSession())) });
    control('land').click();
    await settled();
    expect(page.arrived.map((event) => event.address.planet.seed)).toEqual([132]);
    expect(page.chrome.toast.textContent).toBe('Through the FireVenus let you in — few explorers ever stand here.');
  });

  it('Land on a card whose world is not of the system in view lands nothing and says how to land (LEGACY 14333-14334)', async () => {
    const page = await withCard('Mars', { backend: await pastTraining() });
    const shown: string[][] = [];
    const ports = surveyCardPorts({
      live: () => page.live, extensions: () => page.runtime.extensions, activePlayMs: () => 0, epoch: () => 0, systemInView: () => null,
      door: page.loop, readOnly: () => false, atlas: () => Promise.resolve({ kind: 'current' }), settled: (_action, outcome) => outcome, foldsChanged() {},
      bus: page.env.bus, wallNow: () => NOW, toast: { show: (title, message) => { shown.push([title, message]); } }, locale: 'qps-ploc',
    });
    const system = systemFor(424242);
    const mars = system.planets.find((planet) => planet.P.seed === 134)!;
    await ports.press('land', describePickWithState({ kind: 'planet', data: { P: mars.P, sys: system, pl: mars } }, { gal: { seed: 999, x: 90, y: -60 }, star: { seed: 424242, x: 560, y: 170 } }, () => null, 0)!);
    await settled();
    expect(shown).toEqual([[pseudoLocalize('Landing'), pseudoLocalize('Dive toward this world and confirm the descent — planetfall turns your orbital survey into a ground survey.')]]);
    expect([page.arrived, page.live.landed]).toEqual([[], []]);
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

  it('the pair is judged again when the window changes: narrowed under 1280, or no longer a wide view, the card yields', async () => {
    pretendSize(1300, 800);
    try {
      const page = await withCard('Earth', { backend: await pastTraining(), width: 1300, height: 800 });
      open('atlas');
      expect([cardTitle(), stage().dataset.pair]).toEqual(['Earth', 'atlas']);
      // Resized, but still with room: the pair stands.
      pretendSize(1280, 800);
      window.dispatchEvent(new Event('resize'));
      expect([cardTitle(), stage().dataset.pair]).toEqual(['Earth', 'atlas']);
      pretendSize(1150, 800);
      window.dispatchEvent(new Event('resize'));
      expect([cardTitle(), page.panels.openId(), stage().dataset.pair]).toEqual([null, 'atlas', undefined]);
      // The same when the view stops being a wide one at a width that had room.
      pretendSize(1300, 800);
      const again = await withCard('Earth', { backend: await pastTraining(), width: 1300, height: 800 });
      open('atlas');
      expect(stage().dataset.pair).toBe('atlas');
      again.env.bus.emit('layout:size-class', { sizeClass: 'medium', width: 1300, height: 500 });
      expect([cardTitle(), again.panels.openId(), stage().dataset.pair]).toEqual([null, 'atlas', undefined]);
      // During training the card stays under a board (LEGACY 26469-26473) and is no pair at any width.
      const training = await withCard('Earth', { width: 1300, height: 800 });
      open('atlas');
      pretendSize(1150, 800);
      window.dispatchEvent(new Event('resize'));
      expect([cardTitle(), training.panels.openId(), stage().dataset.pair]).toEqual(['Earth', 'atlas', undefined]);
    } finally { pretendSize(800, 600); }
  });

  it('a card that stands alone stays through a resize: only a pair that lost its room yields', async () => {
    pretendSize(1300, 800);
    try {
      const page = await withCard('Earth', { backend: await pastTraining(), width: 1300, height: 800 });
      // A window narrowed, and a phone turned on its side, with no board open.
      pretendSize(700, 900);
      window.dispatchEvent(new Event('resize'));
      page.env.bus.emit('layout:size-class', { sizeClass: 'compact', width: 700, height: 390 });
      expect([cardTitle(), page.panels.openId(), stage().dataset.pair]).toEqual(['Earth', null, undefined]);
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
