// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import { createSessionRNG } from '@cf/domain-sessionrng';
import { prepareF4AuthorityUpdate } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { landingScene } from '../src/scenery';
import type { LandingScreen } from '../src/screens/landing';
import { LANDING_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { worldDescriptorAt } from '../src/world';
import { SOL, landingSession, solWorld } from './landing-support';
import { key } from './screen-map-support';
import { control, pastTraining, stored, withCard } from './screen-survey-support';
import { bootPage, pretendSize, runFrames, settled, type Page } from './shell-support';

pretendSize(800, 600);
const KITS = (['land', 'island', 'reef', 'abyss', 'deck'] as const).map((route) => testSceneKitText(route));
const PACKS = { parts: [testPartsText()], scenes: KITS };
const screen = (page: Page): LandingScreen => page.registry.screens().find((one) => one.id === 'landing') as LandingScreen;
const view = (): HTMLElement => document.querySelector<HTMLElement>('.landing')!;
const q = (selector: string): HTMLElement | null => view().querySelector<HTMLElement>(selector);
const seeded = (seed: number) => prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(seed).state()).extensions;
const EARTH_VIEW = { address: solWorld(SOL.earth), regionKey: 'temperate', route: 'land', salt: 132 } as const;
/** A page whose packs have been read. */
async function page(options: Parameters<typeof bootPage>[0] = {}): Promise<Page> {
  const booted = await bootPage({ ...PACKS, ...options });
  await settled();
  return booted;
}
/** Every string the element shows: its text, piece by piece, and its three localized attributes; what is marked as data left out. */
function shownStrings(root: Element): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(root, 4);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement!.closest('[data-l10n-skip]') && (node.nodeValue ?? '').trim() !== '') out.push(node.nodeValue!.trim());
  }
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.closest('[data-l10n-skip]')) continue;
    for (const name of ['title', 'aria-label', 'placeholder']) if (el.getAttribute(name)) out.push(el.getAttribute(name)!);
  }
  return out;
}

describe('a landing opens the view of its region', () => {
  it('Land on Earth shows the scene of the region the landing rolled, under its header and caption, and Earth asks no descent', async () => {
    const booted = await withCard('Earth', { ...PACKS, backend: await pastTraining(), width: 1280, height: 800 });
    const arrived: Array<GameEvents['landing:arrived']> = [];
    booted.env.bus.on('landing:arrived', (event) => { arrived.push(event); });
    expect(view().hidden).toBe(true);
    control('land').click();
    await settled();
    expect(arrived).toHaveLength(1);
    const shown = screen(booted).shown()!;
    expect([view().hidden, view().dataset.state, document.body.classList.contains('landing-open')]).toEqual([false, 'scene', true]);
    expect([shown.view.regionKey, shown.view.route, shown.view.salt]).toEqual([arrived[0]!.regionKey, arrived[0]!.route, arrived[0]!.salt]);
    // The header leads with the scene's word and names the world before its region; the caption is the model's.
    expect(q('.landing-title')!.textContent).toMatch(/^(Planetfall|The reef|The deep) — Earth · [a-z]/);
    expect(view().getAttribute('aria-labelledby')).toBe(q('.landing-title')!.id);
    expect(q('.landing-caption')!.textContent).toBe(shown.scene.caption.join(' · '));
    // A wide view shows the wide cut, and three of Earth's creatures of the scene's kind when it has three.
    const canvas = q('.landing-canvas')! as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([480, 270]);
    expect(shown.residents.residents.length).toBeGreaterThan(0);
    expect(shown.residents.residents.length).toBeLessThanOrEqual(3);
    expect(shown.painted.frames).toBe(1);
    // The close control has the focus, and takes the view away.
    expect(document.activeElement).toBe(q('[data-landing-close]'));
    q('[data-landing-close]')!.click();
    expect([view().hidden, document.body.classList.contains('landing-open'), screen(booted).shown()]).toEqual([true, false, null]);
  });

  it('a compact view shows the tall cut and one resident; a wide one three', async () => {
    const compact = await page({ width: 390, height: 844 });
    screen(compact).show(EARTH_VIEW);
    const canvas = q('.landing-canvas')! as HTMLCanvasElement;
    expect([canvas.width, canvas.height, screen(compact).shown()!.residents.residents.length]).toEqual([292, 400, 1]);
    const wide = await page({ width: 1280, height: 800 });
    screen(wide).show(EARTH_VIEW);
    expect([(q('.landing-canvas')! as HTMLCanvasElement).width, screen(wide).shown()!.residents.residents.length, screen(wide).shown()!.residents.flora.length]).toEqual([480, 3, 2]);
    expect(screen(wide).shown()!.gaps.filter((gap) => !gap.startsWith('pose:'))).toEqual([]);
  });

  it('the same world, region and active-play second give the same scene request before and after a reload', async () => {
    const backend = await pastTraining();
    const first = await page({ backend });
    first.time.advance(47_000);
    // A stored change keeps the seconds of active play.
    first.live.cardExpand ^= 1;
    await first.loop.request('settings');
    const played = first.runtime.activePlayMs();
    expect(played).toBeGreaterThan(40_000);
    screen(first).show(EARTH_VIEW);
    const before = screen(first).shown()!.scene;
    expect(before).toEqual(landingScene({ planet: { seed: 133, type: 'terran' }, band: 'temperate', regionKey: 'temperate', route: 'land', worldName: 'Earth', rows: EARTH_ROWS(), seconds: played / 1000, stage: 'tall' }));
    await first.loop.hide();
    await first.runtime.release();
    // The reload: another page on the same store, its device clock elsewhere.
    const second = await page({ backend });
    second.wallAhead = 86_400_000;
    expect(second.runtime.activePlayMs()).toBe(played);
    screen(second).show(EARTH_VIEW);
    expect(screen(second).shown()!.scene).toEqual(before);
    expect(screen(second).shown()!.scene.request).toEqual(before.request);
    // And it is the clock that decides: later in play the same page shows another sky.
    const lights = new Set<string>();
    for (let step = 0; step < 40; step++) { second.time.advance(9_000); runFrames(second, 1); lights.add(screen(second).shown()!.scene.light); }
    expect(lights.size).toBeGreaterThan(1);
  });

  it('the view follows the clock while it is open: the caption changes with the scene', async () => {
    const booted = await page({ backend: await pastTraining() });
    screen(booted).show(EARTH_VIEW);
    const captions = new Set<string>();
    for (let step = 0; step < 60; step++) {
      booted.time.advance(7_000);
      runFrames(booted, 1);
      expect(q('.landing-caption')!.textContent).toBe(screen(booted).shown()!.scene.caption.join(' · '));
      captions.add(q('.landing-caption')!.textContent!);
    }
    expect(captions.size).toBeGreaterThan(2);
  });
});

const EARTH_ROWS = (): ReadonlyArray<readonly string[]> => worldDescriptorAt(solWorld(SOL.earth), [], 0)!.rows;

describe('motion', () => {
  /** A page on a second of play when rain falls on Earth by day. */
  async function raining(reducedMotion: boolean): Promise<Page> {
    const booted = await page({ backend: await pastTraining(), reducedMotion });
    screen(booted).show(EARTH_VIEW);
    for (let step = 0; step < 4000 && screen(booted).shown()!.scene.weather !== 'rain'; step++) { booted.time.advance(1_000); runFrames(booted, 1); }
    expect(screen(booted).shown()!.scene.weather).toBe('rain');
    return booted;
  }

  it('rain falls, and is painted again as it falls', async () => {
    const booted = await raining(false);
    const before = screen(booted).shown()!.painted;
    expect(before.falling).toBe('rain');
    // A tenth of a second later the rain has fallen further: another frame, the same scene.
    const scene = screen(booted).shown()!.scene;
    booted.time.advance(0);
    runFrames(booted, 1);
    if (JSON.stringify(screen(booted).shown()!.scene) === JSON.stringify(scene)) expect(screen(booted).shown()!.painted.frames).toBe(before.frames + 1);
  });

  it('reduced motion keeps the lighting and drops what moves: the same storm light, nothing falling, nothing painted again until the scene changes', async () => {
    const booted = await raining(true);
    const shown = screen(booted).shown()!;
    expect([shown.scene.weather, shown.scene.light === 'storm' || shown.scene.light === 'night' || shown.scene.light === 'dusk']).toEqual(['rain', true]);
    expect(shown.scene.caption).toContain('rain');
    expect(shown.painted.falling).toBeNull();
    expect(shown.painted.poses.every((pose) => pose === 'rest')).toBe(true);
    const frames = shown.painted.frames;
    const scene = JSON.stringify(shown.scene);
    // Frames pass with no second of play gone: nothing is painted again.
    for (let i = 0; i < 5; i++) for (const run of booted.frames.splice(0)) run();
    expect(JSON.stringify(screen(booted).shown()!.scene)).toBe(scene);
    expect(screen(booted).shown()!.painted.frames).toBe(frames);
    // No pose gap is counted for an alert that is never played.
    expect(shown.gaps.filter((gap) => gap.startsWith('pose:'))).toEqual([]);
  });
});

describe('the controls of the view', () => {
  it('Escape closes it and gives the focus back; a press of the picture shows it at full size and another steps back', async () => {
    const booted = await page({ backend: await pastTraining() });
    const opener = document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!;
    opener.focus();
    screen(booted).show(EARTH_VIEW);
    expect(q('[data-act="zoom"]')!.getAttribute('aria-pressed')).toBe('false');
    q('[data-act="zoom-picture"]')!.click();
    expect([view().dataset.zoom, q('[data-act="zoom"]')!.getAttribute('aria-pressed')]).toEqual(['true', 'true']);
    // Escape steps out of the full size first, then closes.
    key(document, 'Escape');
    expect([view().dataset.zoom, view().hidden]).toEqual([undefined, false]);
    q('[data-act="zoom"]')!.click();
    expect(view().dataset.zoom).toBe('true');
    q('[data-act="zoom-picture"]')!.click();
    expect(view().dataset.zoom).toBeUndefined();
    key(document, 'Escape');
    expect([view().hidden, document.activeElement]).toEqual([true, opener]);
  });

  it('in training the press of the picture continues: it closes the view, and no full-size control is offered', async () => {
    const booted = await page();
    expect(booted.live.tutDone).toBe(false);
    screen(booted).show(EARTH_VIEW);
    expect(q('[data-act="zoom"]')).toBeNull();
    q('[data-act="zoom-picture"]')!.click();
    expect(view().hidden).toBe(true);
  });

  it('every string it shows is in its catalogue, and another locale rewrites each', async () => {
    const booted = await page({ backend: await pastTraining() });
    const seen = new Set<string>();
    screen(booted).show(EARTH_VIEW);
    for (let step = 0; step < 120; step++) { booted.time.advance(5_000); runFrames(booted, 1); for (const words of shownStrings(view())) seen.add(words); }
    for (const [regionKey, route] of [['coral', 'reef'], ['opensea', 'island']] as const) {
      screen(booted).show({ ...EARTH_VIEW, regionKey, route });
      for (const words of shownStrings(view())) seen.add(words);
    }
    expect(seen.size).toBeGreaterThan(8);
    expect([...seen].filter((words) => !LANDING_CATALOG.strings.includes(words)).sort()).toEqual([]);
    const pseudo = await page({ backend: await pastTraining(), search: '?locale=qps-ploc' });
    screen(pseudo).show(EARTH_VIEW);
    expect(q('.landing-title span')!.textContent).toBe(pseudoLocalize('Planetfall'));
    expect(q('.landing-title [data-l10n-skip]')!.textContent).toBe('Earth · temperate world');
    expect(shownStrings(view()).filter((words) => LANDING_CATALOG.strings.includes(words))).toEqual([]);
  });

  it('with no scenery kit loaded the view still opens, says so, and counts the gap', async () => {
    const booted = await bootPage({ backend: await pastTraining() });
    const gaps: string[] = [];
    booted.env.bus.on('scene:gap', ({ gap }) => { gaps.push(gap); });
    screen(booted).show(EARTH_VIEW);
    expect([view().hidden, q('.landing-title')!.textContent]).toEqual([false, 'Planetfall — Earth · temperate world']);
    expect(q('.landing-caption')!.textContent).toContain('The scenery of this world has not loaded.');
    expect(gaps).toEqual(['scene:no-kit']);
    expect(screen(booted).shown()!.residents.residents).toEqual([]);
  });

  it('a region with no kit of its own is shown with a stand-in, counted once', async () => {
    const booted = await page({ backend: await pastTraining() });
    const gaps: string[] = [];
    booted.env.bus.on('scene:gap', ({ gap }) => { gaps.push(gap); });
    screen(booted).show({ ...EARTH_VIEW, regionKey: 'savanna' });
    runFrames(booted, 3);
    expect(gaps.filter((gap) => gap.startsWith('kit:'))).toEqual(['kit:savanna']);
  });
});

describe('the descent prompt', () => {
  it('Land on a world never stood on asks the descent first: its odds, and what a wave-off costs; Stay in orbit lands nothing', async () => {
    const booted = await withCard('Mars', { ...PACKS, backend: await pastTraining(seeded(landingSession())) });
    control('land').click();
    await settled();
    expect([view().hidden, view().dataset.state, booted.arrived]).toEqual([false, 'prompt', []]);
    expect(q('.landing-title')!.textContent).toBe('Begin descent — Mars?');
    expect(q('.descent-risk')!.textContent).toMatch(/ — (Calm approach|Steady approach|Rough descent|Hazardous descent|Extreme descent|Hostile descent) · \d+% success$/);
    expect(q('.descent-cost')!.textContent).toMatch(/^a wave-off costs \d+–\d+ HP — and teaches the approach \(\+20% next try\)$/);
    expect([...view().querySelectorAll('.landing-actions button')].map((button) => button.textContent)).toEqual(['Begin descent', 'Stay in orbit']);
    expect(shownStrings(view()).filter((words) => !LANDING_CATALOG.strings.includes(words))).toEqual([]);
    q('[data-act="stay"]')!.click();
    await settled();
    expect([view().hidden, booted.arrived, (await stored(booted)).landed]).toEqual([true, [], []]);
    // Begin descent makes the roll: on this session it lands, and the scene opens.
    control('land').click();
    await settled();
    q('[data-act="descend"]')!.click();
    await settled();
    expect(booted.arrived.map((event) => event.address.planet.seed)).toEqual([134]);
    expect([view().hidden, view().dataset.state, q('.landing-title')!.textContent!.startsWith('Planetfall — Mars · ')]).toEqual([false, 'scene', true]);
    // A revisit is not asked.
    q('[data-landing-close]')!.click();
    control('land').click();
    await settled();
    expect([view().dataset.state, booted.arrived.length]).toEqual(['scene', 2]);
  });

  it('training is not asked: Land lands at once', async () => {
    const booted = await withCard('Mars', { ...PACKS });
    expect(booted.live.tutDone).toBe(false);
    control('land').click();
    await settled();
    expect([view().dataset.state, booted.arrived.length]).toEqual(['scene', 1]);
  });
});

describe('the states the layout check draws', () => {
  it('each of the nine opens its scene, by its route, and the prompt its own', async () => {
    const booted = await page({ backend: await pastTraining(), width: 1280, height: 800 });
    const ctx = { bus: booted.env.bus, sizeClass: () => 'wide' as const, inputMode: () => 'mouse' as const };
    const fixtures = screen(booted).fixtures;
    expect(fixtures.map((one) => one.id)).toEqual([
      'landing-earth-temperate-day', 'landing-earth-opensea-rain', 'landing-earth-coral', 'landing-earth-night-aurora', 'landing-mars-dust', 'landing-jupiter-deck',
      'landing-earth-dusk', 'landing-earth-storm', 'landing-earth-winter', 'landing-descent-mars',
    ]);
    const seen: Record<string, unknown> = {};
    for (const fixture of fixtures.slice(0, 9)) {
      fixture.setup(ctx);
      const { scene, gaps } = screen(booted).shown()!;
      seen[fixture.id] = [scene.route, scene.light, scene.weather, scene.aurora];
      expect(gaps.filter((gap) => gap.startsWith('route:') || gap === 'scene:no-kit'), fixture.id).toEqual([]);
      // Held at its second: frames and play change nothing of it.
      booted.time.advance(60_000);
      runFrames(booted, 2);
      expect([screen(booted).shown()!.scene.light, screen(booted).shown()!.scene.weather], fixture.id).toEqual([scene.light, scene.weather]);
    }
    expect(seen).toEqual({
      'landing-earth-temperate-day': ['land', 'day', null, false],
      'landing-earth-opensea-rain': ['island', 'storm', 'rain', false],
      'landing-earth-coral': ['reef', 'day', null, false],
      'landing-earth-night-aurora': ['land', 'night', null, true],
      'landing-mars-dust': ['land', 'storm', 'dust', false],
      'landing-jupiter-deck': ['deck', 'day', null, false],
      'landing-earth-dusk': ['land', 'dusk', null, false],
      'landing-earth-storm': ['land', 'storm', 'rain', false],
      'landing-earth-winter': ['land', 'snow', null, false],
    });
    fixtures[9]!.setup(ctx);
    expect([view().dataset.state, q('.landing-title')!.textContent]).toEqual(['prompt', 'Begin descent — Mars?']);
  });
});
