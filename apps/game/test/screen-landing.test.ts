// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { composeScene, parseSceneKit } from '@cf/art-scene';
import { testPartsText, testSceneKitText } from '@cf/art-testparts';
import { createSessionRNG } from '@cf/domain-sessionrng';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import { prepareF4AuthorityUpdate } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { descentPromptV1 } from '../src/landing';
import { buildCatalogue, createCreaturePictures } from '../src/creature';
import { landingScene, planResidents, residentBox, residentMedia, sceneLayers, sceneWater } from '../src/scenery';
import type { LandingScreen } from '../src/screens/landing';
import { LANDING_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { canonicalWorldRoster, worldDescriptorAt, worldRulesAt } from '../src/world';
import { SOL, landingSession, solWorld } from './landing-support';
import { key } from './screen-map-support';
import { control, pastTraining, stored, withCard } from './screen-survey-support';
import { card } from './screen-map-support';
import { bootPage, pretendSize, runFrames, settled, type Page } from './shell-support';

pretendSize(800, 600);
const KITS = (['land', 'island', 'reef', 'abyss', 'deck'] as const).map((route) => testSceneKitText(route));
const PACKS = { parts: [testPartsText()], scenes: KITS };
const screen = (page: Page): LandingScreen => page.registry.screens().find((one) => one.id === 'landing') as LandingScreen;
const view = (): HTMLElement => document.querySelector<HTMLElement>('.landing')!;
const q = (selector: string): HTMLElement | null => view().querySelector<HTMLElement>(selector);
const seeded = (seed: number) => prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(seed).state()).extensions;
const PROMPT = {
  title: 'Begin descent — Mars?', biomeName: 'Rust-Desert world', tierLabel: 'Hazardous descent', successPercent: 55,
  stormLine: 'storm in progress −5', eventLine: null, waveOffLine: 'a wave-off costs 6–14 HP — and teaches the approach (+20% next try)',
} as const;
/** Earth's roster as the game reads it, names and all. */
const canonicalRoster = (): ReadonlyArray<Readonly<Record<string, unknown>>> => { const named = canonicalWorldRoster(solWorld(SOL.earth), 0, worldRulesAt(solWorld(SOL.earth))); if (!named.ok) throw new Error('no roster'); return named.roster.view.all; };
const earthRoster = () => (rosters as unknown as { earth: Array<Array<Record<string, unknown>>> }).earth[0]!;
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
    expect([view().hidden, view().dataset.state]).toEqual([false, 'scene']);
    // The game stays behind the card, and cannot be pressed or reached while it is open.
    const behind = [document.querySelector<HTMLElement>('.dock')!, document.querySelector<HTMLElement>('.top-bar')!, document.querySelector<HTMLElement>('.map-area')!, card()];
    expect(behind.map((one) => [one.inert, one.hidden])).toEqual(behind.map(() => [true, false]));
    expect([shown.view.regionKey, shown.view.route, shown.view.salt]).toEqual([arrived[0]!.regionKey, arrived[0]!.route, arrived[0]!.salt]);
    // The header leads with the scene's word and names the world before its region; the caption is the model's.
    expect(q('.landing-title')!.textContent).toMatch(/^(Planetfall|The reef|The deep) — Earth · [a-z]/);
    // Two styles, as the legacy header: the scene's word with the world's name, then the region.
    expect([q('.landing-name')!.textContent, q('.landing-region')!.textContent]).toEqual([`${shown.scene.header.lead} — Earth`, shown.scene.header.region]);
    expect(view().getAttribute('aria-labelledby')).toBe(q('.landing-title')!.id);
    expect(q('.landing-caption')!.textContent).toBe(`${shown.scene.caption.join(' · ')} — tap to continue · tap to zoom`);
    // A wide view shows the wide cut, and three of Earth's creatures of the scene's kind when it has three.
    const canvas = q('.landing-canvas')! as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([480, 270]);
    expect(shown.residents.residents.length).toBeGreaterThan(0);
    expect(shown.residents.residents.length).toBeLessThanOrEqual(3);
    expect(shown.painted.frames).toBe(1);
    // The close control has the focus, and takes the view away.
    expect(document.activeElement).toBe(q('[data-landing-close]'));
    q('[data-landing-close]')!.click();
    expect([view().hidden, screen(booted).shown(), behind.map((one) => one.inert)]).toEqual([true, null, [false, false, false, false]]);
  });

  it('after a real press of Land the focus goes back to the card\'s Land control as it stands now: by Escape, and by the close button', async () => {
    await withCard('Earth', { ...PACKS, backend: await pastTraining(), width: 1280, height: 800 });
    for (const leave of [() => key(document, 'Escape'), () => q('[data-landing-close]')!.click()]) {
      const pressed = control('land');
      pressed.focus();
      pressed.click();
      await settled();
      expect([view().hidden, document.activeElement]).toEqual([false, q('[data-landing-close]')]);
      leave();
      // The card was drawn again by the landing: the control pressed is gone, and the one that stands there has the focus.
      expect(view().hidden).toBe(true);
      expect(document.activeElement).toBe(control('land'));
      expect(control('land').isConnected).toBe(true);
      expect(view().contains(document.activeElement)).toBe(false);
    }
  });

  it('the creatures stood are the ones the landing\'s own salt picks: another landing meets other locals', async () => {
    const booted = await page({ backend: await pastTraining(), width: 1280, height: 800 });
    /** Who stands on which place, by the place. */
    const stoodFor = (salt: number): string[] => {
      booted.env.bus.emit('landing:arrived', { address: solWorld(SOL.earth), regionKey: 'temperate', route: 'land', salt, firstLanding: false });
      return screen(booted).shown()!.residents.residents.map((one) => `${one.place.x},${one.place.ground}:${String(one.genome['seed'])}`).sort();
    };
    const scene = composeScene(parseSceneKit(testSceneKitText('land')), { worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', vegetation: true, water: 'liquid' });
    const places = scene.slots;
    // Each in its own setting, on the places the scene marks for it (placement by setting, the rule in force).
    const named = canonicalWorldRoster(solWorld(SOL.earth), 0, worldRulesAt(solWorld(SOL.earth)));
    if (!named.ok) throw new Error('no roster');
    // The names are the game's own roster's: an Earth animal's name says where it lives.
    expect(named.roster.view.all.map((genome) => genome['seed'])).toEqual(earthRoster().map((genome) => genome['seed']));
    // The planner is given what the screen gives it: the scene's size and water, and each species' drawn box.
    const pictures = createCreaturePictures(buildCatalogue([testPartsText()]).catalogue);
    const room = { scene: { w: 480, h: 270 }, band: sceneWater(sceneLayers(scene, { seed: 133, light: 'day', aurora: false, era: 'none', tint: null })), boxOf: (genome: Record<string, unknown>) => residentBox(genome, (g, pose) => pictures.picture(g, [], pose)) };
    const picked = (salt: number): string[] => planResidents({ roster: named.roster.view.all, planetSeed: 133, salt, route: 'land', regionKey: 'temperate', sizeClass: 'wide', places, vegetation: true, ...room })
      .residents.map((one) => `${one.place.x},${one.place.ground}:${String(one.genome['seed'])}`).sort();
    // Two salts whose picks differ, neither of them the pick of salt 0.
    const [a, b] = [1, 997];
    expect(picked(a)).not.toEqual(picked(b));
    expect(picked(a)).not.toEqual(picked(0));
    expect(picked(b)).not.toEqual(picked(0));
    expect(stoodFor(a)).toEqual(picked(a));
    expect(stoodFor(b)).toEqual(picked(b));
    // One landing held literally: three on ground places. It meets the Sea Urchin (2598368726) second; until the
    // swimmers' rule it stood on the water place 320,190. A swimmer is now IN the water, all but its back: drawn 18
    // rows tall it needs 16 rows of water under its place, and the placeholder kit's river has 9 there and 14 at
    // its other water place. So it is passed over (`room:water`) and the next the landing meets, the Oryx
    // (4076641958), takes the third ground place.
    expect(stoodFor(a)).toEqual(['180,215:1193089256', '320,215:4076641958', '420,215:2492583870']);
    expect(screen(booted).shown()!.gaps).toContain('room:water');
  });

  it('a compact view shows the tall cut and one resident; a wide one three', async () => {
    const compact = await page({ width: 390, height: 844 });
    screen(compact).show(EARTH_VIEW);
    const canvas = q('.landing-canvas')! as HTMLCanvasElement;
    expect([canvas.width, canvas.height, screen(compact).shown()!.residents.residents.length]).toEqual([292, 400, 1]);
    const wide = await page({ width: 1280, height: 800 });
    screen(wide).show(EARTH_VIEW);
    expect([(q('.landing-canvas')! as HTMLCanvasElement).width, screen(wide).shown()!.residents.residents.length, screen(wide).shown()!.residents.flora.length]).toEqual([480, 3, 2]);
    // The one gap: a swimmer the landing met has no water deep enough in the placeholder kit's river, and was passed over.
    expect(screen(wide).shown()!.gaps.filter((gap) => !gap.startsWith('pose:'))).toEqual(['room:water']);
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
    expect(before).toEqual(landingScene({ planet: { seed: 133, type: 'terran', earth: true }, band: 'temperate', regionKey: 'temperate', route: 'land', worldName: 'Earth', rows: EARTH_ROWS(), seconds: played / 1000, stage: 'tall' }));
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
      expect(q('.landing-caption')!.textContent).toBe(`${screen(booted).shown()!.scene.caption.join(' · ')} — tap to continue · tap to zoom`);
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
    const before = screen(booted).shown()!;
    expect(before.painted.falling).toBe('rain');
    // A frame a tenth of a second on, with no second of play gone: the same scene, the rain further down, painted again.
    booted.time.advance(100);
    const played = booted.runtime.activePlayMs();
    for (const run of booted.frames.splice(0)) run();
    const after = screen(booted).shown()!;
    expect(Math.floor(booted.runtime.activePlayMs() / 90_000)).toBe(Math.floor(played / 90_000));
    expect(after.scene).toEqual(before.scene);
    expect(after.painted.frames).toBe(before.painted.frames + 1);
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
    expect(q('.landing-name span')!.textContent).toBe(pseudoLocalize('Planetfall'));
    expect([q('.landing-name [data-l10n-skip]')!.textContent, q('.landing-region')!.textContent]).toEqual(['Earth', 'temperate world']);
    expect(shownStrings(view()).filter((words) => LANDING_CATALOG.strings.includes(words))).toEqual([]);
  });

  it('with no scenery kit loaded the view still opens, says so, and counts the gap', async () => {
    const booted = await bootPage({ backend: await pastTraining() });
    const gaps: string[] = [];
    booted.env.bus.on('scene:gap', ({ gap }) => { gaps.push(gap); });
    screen(booted).show(EARTH_VIEW);
    expect([view().hidden, q('.landing-title')!.textContent]).toEqual([false, 'Planetfall — Earth · temperate world']);
    expect(q('.landing-standin')!.textContent).toBe('The scenery of this world has not loaded.');
    expect(gaps).toEqual(['scene:no-kit']);
    expect(screen(booted).shown()!.residents.residents).toEqual([]);
  });

  it('a region with no kit of its own is shown with a stand-in, counted once however often the scene is composed again, and the view says so', async () => {
    const booted = await page({ backend: await pastTraining() });
    const gaps: string[] = [];
    booted.env.bus.on('scene:gap', ({ gap }) => { gaps.push(gap); });
    screen(booted).show({ ...EARTH_VIEW, regionKey: 'savanna' });
    // The scene is composed again as its light changes.
    const lights = new Set<string>();
    for (let step = 0; step < 60; step++) { booted.time.advance(9_000); runFrames(booted, 1); lights.add(screen(booted).shown()!.scene.light); }
    expect(lights.size).toBeGreaterThan(1);
    expect(gaps.filter((gap) => gap.startsWith('kit:'))).toEqual(['kit:savanna']);
    expect(q('.landing-standin')!.textContent).toBe('Stand-in scenery: this region’s own has not been drawn yet.');
    // A region whose kit exists says nothing of the kind.
    screen(booted).show(EARTH_VIEW);
    expect(q('.landing-standin')).toBeNull();
  });

  it('a press outside the card closes the scene, but not a press that began before the view opened; the prompt is not closed so', async () => {
    const booted = await page({ backend: await pastTraining() });
    screen(booted).show(EARTH_VIEW);
    // The press that opened the view ends on it: its click closes nothing.
    view().click();
    expect(view().hidden).toBe(false);
    booted.time.advance(50);
    view().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    q('.landing-card')!.click();
    expect(view().hidden).toBe(false);
    view().click();
    expect(view().hidden).toBe(true);
    screen(booted).promptDescent(PROMPT, () => undefined);
    view().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    view().click();
    expect([view().hidden, view().dataset.state]).toEqual([false, 'prompt']);
  });

  it('a second view opened over the first keeps the first one\'s opener, and a prompt over a full-size scene is not at full size', async () => {
    const booted = await page({ backend: await pastTraining() });
    const opener = document.querySelector<HTMLElement>('.dock [data-screen="settings"]')!;
    opener.focus();
    screen(booted).show(EARTH_VIEW);
    screen(booted).show({ ...EARTH_VIEW, salt: 263 });
    q('[data-act="zoom"]')!.click();
    expect(view().dataset.zoom).toBe('true');
    screen(booted).promptDescent(PROMPT, () => undefined);
    expect([view().dataset.zoom, q('[data-act="descend"]') !== null]).toEqual([undefined, true]);
    q('[data-act="stay"]')!.click();
    expect([view().hidden, document.activeElement]).toEqual([true, opener]);
  });
});

describe('the descent prompt', () => {
  it('Land on a world never stood on rolls at once, as the legacy game: no prompt is asked', async () => {
    const booted = await withCard('Mars', { ...PACKS, backend: await pastTraining(seeded(landingSession())) });
    control('land').click();
    await settled();
    expect(booted.arrived.map((event) => event.address.planet.seed)).toEqual([134]);
    expect([view().hidden, view().dataset.state, q('.landing-name')!.textContent]).toEqual([false, 'scene', 'Planetfall — Mars']);
  });

  it('the prompt says the odds the roll would be made at and what a wave-off costs; there is none for home, in training or for a world stood on', async () => {
    const booted = await withCard('Mars', { ...PACKS, backend: await pastTraining(seeded(landingSession())) });
    const asked = (seed: number, state = booted.live) => descentPromptV1({
      address: solWorld(seed), worldName: seed === SOL.mars ? 'Mars' : 'Earth', rules: worldRulesAt, state, extensions: booted.runtime.extensions, activePlayMs: booted.runtime.activePlayMs(),
    });
    const prompt = asked(SOL.mars)!;
    expect(prompt.title).toBe('Begin descent — Mars?');
    expect(prompt.successPercent).toBeLessThan(100);
    expect(prompt.waveOffLine).toMatch(/^a wave-off costs \d+–\d+ HP — and teaches the approach \(\+20% next try\)$/);
    expect(asked(SOL.earth)).toBeNull();
    expect(asked(SOL.mars, { ...booted.live, tutDone: false })).toBeNull();
    // Shown through the screen's own door: its lines, its two buttons, the game still behind it.
    let begun = 0;
    screen(booted).promptDescent(prompt, () => { begun += 1; });
    expect([view().hidden, view().dataset.state, booted.arrived]).toEqual([false, 'prompt', []]);
    expect(q('.landing-title')!.textContent).toBe('Begin descent — Mars?');
    expect(q('.descent-risk')!.textContent).toBe(`${prompt.biomeName} — ${prompt.tierLabel} · ${prompt.successPercent}% success`);
    expect(q('.descent-cost')!.textContent).toBe(prompt.waveOffLine);
    expect([...view().querySelectorAll('.landing-actions button')].map((button) => button.textContent)).toEqual(['Begin descent', 'Stay in orbit']);
    expect(shownStrings(view()).filter((words) => !LANDING_CATALOG.strings.includes(words))).toEqual([]);
    q('[data-act="stay"]')!.click();
    await settled();
    expect([view().hidden, begun, (await stored(booted)).landed]).toEqual([true, 0, []]);
    screen(booted).promptDescent(prompt, () => { begun += 1; });
    q('[data-act="descend"]')!.click();
    expect([view().hidden, begun]).toEqual([true, 1]);
    // Once Mars is stood on, nothing is asked of it.
    control('land').click();
    await settled();
    expect(booted.arrived).toHaveLength(1);
    expect(asked(SOL.mars)).toBeNull();
  });
});

describe('who stands where the river is frozen', () => {
  it('a water animal is passed over on a frozen river, and on the placeholder kit\'s shallow river by day', async () => {
    const booted = await page({ backend: await pastTraining(), width: 1280, height: 800 });
    const ctx = { bus: booted.env.bus, sizeClass: () => 'wide' as const, inputMode: () => 'mouse' as const };
    const state = (id: string) => { screen(booted).fixtures.find((one) => one.id === id)!.setup(ctx); return screen(booted).shown()!; };
    const places = (water: 'liquid' | 'frozen') => composeScene(parseSceneKit(testSceneKitText('land')), { worldSeed: 133, regionKey: 'temperate', route: 'land', stage: 'wide', light: 'day', vegetation: true, water }).slots;
    const at = (slot: { x: number; ground: number }): string => `${slot.x},${slot.ground}`;
    // By day, the same world, region and salt: the river is liquid. The landing meets a water animal, and the
    // placeholder kit's river is too shallow to hold one (`room:water`): none stands ON the water, as one did before
    // the swimmers' rule. (That a swimmer with room stands in liquid water and not under ice: scenery-room.test.ts.)
    const day = state('landing-earth-temperate-day');
    expect(day.scene.request.water).toBe('liquid');
    expect(day.residents.residents.filter((one) => one.setting === 'water')).toEqual([]);
    expect(day.gaps).toContain('room:water');
    const swimmers = canonicalRoster().filter((genome) => genome['kingdom'] === 'fauna' && residentMedia(genome).join() === 'water');
    expect(swimmers.length).toBeGreaterThan(0);
    // Under lying snow the river is ice: nobody is in the water or at the shore, and the view still holds three, on the ground.
    const winter = state('landing-earth-winter');
    expect([winter.scene.light, winter.scene.request.water, winter.view.salt]).toEqual(['snow', 'frozen', day.view.salt]);
    expect(winter.residents.residents).toHaveLength(3);
    for (const one of winter.residents.residents) {
      expect(one.setting).toBe('land');
      expect(places('frozen').water.map(at)).not.toContain(at(one.place));
      expect(places('frozen').ground.map(at)).toContain(at(one.place));
    }
    for (const one of swimmers) expect(winter.residents.residents.map((r) => r.genome['seed'])).not.toContain(one['seed']);
    // Under ice it is the water that is not free, not the room: nothing is said of room.
    expect(winter.gaps).not.toContain('room:water');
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
      'landing-jupiter-deck': ['deck', 'day', null, true],
      'landing-earth-dusk': ['land', 'dusk', null, false],
      'landing-earth-storm': ['land', 'storm', 'rain', false],
      'landing-earth-winter': ['land', 'snow', null, false],
    });
    fixtures[9]!.setup(ctx);
    expect([view().dataset.state, q('.landing-title')!.textContent]).toEqual(['prompt', 'Begin descent — Mars?']);
  });
});
