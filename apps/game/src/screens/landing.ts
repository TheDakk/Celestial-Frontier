/* The landing screen ("Planetside"): the world at ground level, drawn from its own survey. A landing that is stored
   opens it; it shows the scene of the region the landing touched down in, in the weather, the season and the time of
   day of the game's own clock, with the world's creatures and plants standing in it.

   LEGACY 1.8.9, main.js: the view is a card over the whole game, its close control on the frame (`_vistaMount`
   10272-10296, `_vistaExtras` 10229-10266); its header and its caption are `showVistaBox`'s (10521-10647, in
   `scenery/landing-model.ts`); a press of the picture shows it at full size and another steps back (10283-10290),
   and in training that press closes the view instead (10284); the close control and Escape close it (10179-10200).
   The descent prompt (`openDescentBox` 11154-11166, its two buttons 11177-11200) is drawn here too.

   A POP-UP CARD OVER THE GAME, as the legacy view (`#vistabox`, rgba(3,5,11,0.72); the prompt's `#descbox`,
   rgba(4,5,10,0.55) with its blur): the map, the bar, the dock and the standing notices stay in sight behind it,
   dimmed, and cannot be pressed or reached by the keyboard while it is open (they are inert); a standing notice is
   read through the dimming and stands clear again the moment the view closes. A press outside the card closes the
   scene, as a tap anywhere does in the legacy game (10188-10200); the prompt is answered by its two buttons alone.
   Three arrangements: on a compact view the tall cut of the scene (292 by 400) in a column; on a medium or a wide
   view the wide cut (480 by 270), its words under it, or beside it where the view is too short for both. The
   picture is shown at a whole number of screen pixels to each of its own, the largest that fits.

   The descent prompt is opened by `promptDescent`. Nothing in the game calls it yet: the legacy game asks it of a
   dive by zoom onto a world never stood on (main.js 3498-3501), and this game's map has no dive onto a world; a
   press of Land rolls at once, as in the legacy game. Until the dive exists the prompt is drawn by the layout
   check's state and held by its tests.

   A NAMED IMPROVEMENT: where the scene is a stand-in for a kit that has not been drawn, one plain line under the
   caption says so (the legacy game always had its own scene).

   The scene follows the clock while it is open: the light, the weather and the caption change as the seconds of
   active play do. Under reduced motion the lighting stays and nothing moves: no falling weather, every creature at
   rest.

   Not here, each with its own system: the arrival sound and the ambience (the sound engine), the rarity reveal of a
   first landing (the rarity presentation), the postcard (the share code), and the sun, moons, ring, herd, flyers over
   the land, titan, road and weather events of the scene (the scene's drawn elements). */
import type { Catalogue } from '@cf/art-format';
import { composeScene, type ComposedScene, type SceneKit, type SceneStage } from '@cf/art-scene';
import { biomeForLanding, landingSceneRoute, type SceneRoute } from '@cf/domain-landing';
import { isCanonicalEarthWorldAddress } from '@cf/domain-opportunity';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import type { SizeClass } from '../events';
import { DESCENT_PROMPT_BUTTONS, type DescentPrompt } from '../landing';
import { paintPixels } from '../platform/canvas';
import {
  LANDING_WORDS, landingScene, paintScene, planResidents, residentBox, residentPose, sceneLayers, sceneTint, sceneWater, stoodResident,
  type ColouredPicture, type Genome, type LandingScene, type ResidentPlan, type SceneKits, type SceneLayers, type Stood, type WeatherClock,
} from '../scenery';
import { icon, localizeElement, mountScrollCue, type LocaleId } from '../ui';
import { el } from './dom';
import type { ScreenContext, ScreenDef } from './registry';
import { LANDING_CATALOG } from './strings';

/** What the join knows of a world a landing stands on. */
export interface LandingWorld {
  readonly planet: { readonly seed: number; readonly type: string; readonly earth: boolean };
  readonly band: string;
  /** The world's name as its system names it. */
  readonly name: string | null;
  /** The rows of the world's card. */
  readonly rows: ReadonlyArray<readonly string[]>;
  /** Every species of the world, as the roster lists them. */
  readonly roster: readonly Genome[];
}
/** One landing view: the world, and the region, the route and the salt its landing rolled. */
export interface LandingView { readonly address: CanonicalCF1WorldAddress; readonly regionKey: string | null; readonly route: SceneRoute; readonly salt: number }

export interface LandingPorts {
  world(address: CanonicalCF1WorldAddress): LandingWorld | null;
  /** The scenery kits loaded, and the parts catalogue: both change when the packs arrive. */
  kits(): SceneKits;
  catalogue(): Catalogue;
  /** A creature's or a plant's picture in a pose. */
  picture(genome: Genome, pose: string): ColouredPicture;
  clock: WeatherClock;
  /** Milliseconds that only go forward: what moves in the scene moves by them. */
  now(): number;
  frames: { request(run: () => void): number; cancel(handle: number): void };
  dpr(): number;
  reducedMotion(): boolean;
  tutDone(): boolean;
  /** Whether the region's signature colour washes the scene. */
  tint: boolean;
  /** Told each gap a scene shows, each once for a view: `kit:<region>`, `route:<route>`, `places:<kind>`, `pose:<name>`, `scene:no-kit`. */
  gap(gap: string): void;
  /** A world of the home system by its seed: the layout check's worlds. */
  sol(seed: number): CanonicalCF1WorldAddress | null;
  locale: LocaleId;
}

export interface LandingScreen extends ScreenDef {
  /** Opens the view of a landing. `opener` takes the focus back when it closes. */
  show(view: LandingView, opener?: HTMLElement | null): void;
  /** Asks the descent: `go` is called when the player begins it. */
  promptDescent(prompt: DescentPrompt, go: () => void, opener?: HTMLElement | null): void;
  close(): void;
  /** What the open view shows now; null while it is closed or shows the prompt. `painted`: how many frames it has
   *  painted, and in the last of them the weather falling and each stood picture's pose, creatures first. */
  shown(): {
    readonly view: LandingView; readonly scene: LandingScene; readonly residents: ResidentPlan; readonly gaps: readonly string[];
    readonly painted: { readonly frames: number; readonly falling: string | null; readonly poses: readonly string[] };
  } | null;
}

const WORDS = LANDING_WORDS.view;
/** A repaint at most this often while something moves. */
const TICK_MS = 66;
const STAGE_OF: Readonly<Record<SizeClass, SceneStage>> = { compact: 'tall', medium: 'wide', wide: 'wide' };
/** The size of a stand-in scene, where no kit has loaded. */
const STAGE_SIZE: Readonly<Record<SceneStage, readonly [number, number]>> = { wide: [480, 270], tall: [292, 400] };

export function landingScreen(ports: LandingPorts): LandingScreen {
  let show: LandingScreen['show'] = () => undefined;
  let promptDescent: LandingScreen['promptDescent'] = () => undefined;
  let close: () => void = () => undefined;
  let shown: LandingScreen['shown'] = () => null;
  /** The seconds a state of the layout check is drawn at; null for the clock's own. */
  let heldSeconds: number | null = null;
  /** A state of the layout check is drawn past training, so its full-size control is laid out. */
  let pastTraining = false;
  const trained = (): boolean => pastTraining || ports.tutDone();

  /** A state of the layout check: a world of home's system, its region, and the first second the scene is as asked. */
  const state = (id: string, seed: number, regionKey: string | null, is: (scene: LandingScene) => boolean): ScreenDef['fixtures'][number] => ({
    id,
    setup() {
      const address = ports.sol(seed);
      const world = address === null ? null : ports.world(address);
      if (address === null || world === null) throw new Error(`${id}: no such world`);
      const region = regionKey ?? biomeForLanding(world.planet, world.band, 0, isCanonicalEarthWorldAddress(address))?.k ?? null;
      const key = typeof region === 'string' ? region : null;
      const route = landingSceneRoute(world.planet.type, key);
      heldSeconds = 0;
      pastTraining = true;
      for (let s = 0; s < 50_000; s++) {
        if (!is(landingScene({ planet: world.planet, band: world.band, regionKey: key, route, worldName: world.name, rows: world.rows, seconds: s, stage: 'wide' }))) continue;
        heldSeconds = s;
        break;
      }
      show({ address, regionKey: key, route, salt: 1 });
    },
    arranged: (root, ctx) => arrangement(root, ctx.sizeClass()),
  });

  return {
    id: 'landing',
    fixtures: [
      state('landing-earth-temperate-day', 133, 'temperate', (scene) => scene.light === 'day' && scene.weather === null),
      state('landing-earth-opensea-rain', 133, 'opensea', (scene) => scene.light === 'storm' && scene.weather === 'rain' && scene.event !== null),
      state('landing-earth-coral', 133, 'coral', () => true),
      state('landing-earth-night-aurora', 133, 'temperate', (scene) => scene.aurora),
      state('landing-mars-dust', 134, null, (scene) => scene.weather === 'dust' && scene.time === 'day'),
      state('landing-jupiter-deck', 135, null, (scene) => scene.time === 'day'),
      // Earth's riverbank again in the three lights the first state does not show: dusk, a storm by day, and deep winter's lying snow.
      state('landing-earth-dusk', 133, 'temperate', (scene) => scene.light === 'dusk' && scene.weather === null),
      state('landing-earth-storm', 133, 'temperate', (scene) => scene.light === 'storm'),
      state('landing-earth-winter', 133, 'temperate', (scene) => scene.light === 'snow' && scene.weather === null),
      {
        id: 'landing-descent-mars',
        setup() {
          promptDescent({
            title: 'Begin descent — Mars?', biomeName: 'Rust-Desert world', tierLabel: 'Hazardous descent', successPercent: 55,
            stormLine: 'storm in progress −5', eventLine: 'a sand wall rolling in', waveOffLine: 'a wave-off costs 6–14 HP — and teaches the approach (+20% next try)',
          }, () => undefined);
        },
      },
    ],
    show: (view, opener) => show(view, opener),
    promptDescent: (prompt, go, opener) => promptDescent(prompt, go, opener),
    close: () => close(),
    shown: () => shown(),
    mount(root, ctx) { return mount(root, ctx); },
  };

  function mount(root: HTMLElement, ctx: ScreenContext): () => void {
    const doc = root.ownerDocument;
    const canvas = el('canvas', { class: 'landing-canvas' });
    const picture = el('button', { type: 'button', class: 'landing-picture', 'data-act': 'zoom-picture' }, canvas);
    const title = el('h2', { class: 'landing-title', id: 'landing-title' });
    const closer = el('button', { type: 'button', class: 'panel-close', 'data-landing-close': true, 'aria-label': WORDS.close }, icon('close', { decorative: true }));
    const caption = el('p', { class: 'landing-caption' });
    const actions = el('div', { class: 'landing-actions' });
    const body = el('div', { class: 'landing-body' });
    const card = el('section', { class: 'landing-card' }, el('header', { class: 'landing-head' }, title, closer), body);
    const view = el('aside', { class: 'landing', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'landing-title', 'aria-hidden': 'true', hidden: true }, card);
    root.append(view);
    const cue = mountScrollCue(card);

    let open: { view: LandingView; world: LandingWorld } | null = null;
    let opener: HTMLElement | null = null;
    let handle: number | null = null;
    let openedAt = 0;
    /** What was last drawn: the scene's own words, its planes, who stands in it, and the frame painted. */
    let drawn: { key: string; scene: LandingScene; kit: SceneKit | null; composed: ComposedScene | null; layers: SceneLayers | null; plan: ResidentPlan; gaps: string[] } | null = null;
    let painted = '';
    let last = { frames: 0, falling: null as string | null, poses: [] as string[] };
    const told = new Set<string>();
    const tell = (gap: string): void => { if (!told.has(gap)) { told.add(gap); ports.gap(gap); } };

    /** What lies behind the open view: everything of the app but the view and the toast. */
    const behind = (): HTMLElement[] => [...(root.parentElement?.children ?? []), ...root.children]
      .filter((other): other is HTMLElement => other instanceof doc.defaultView!.HTMLElement && other !== root && other !== view && !other.classList.contains('toast'));
    /** When the view was last shown, and when a press last began on it: a press that began before it opened closes nothing. */
    let shownAt = 0;
    let pressedAt = -1;
    const stage = (): SceneStage => STAGE_OF[ctx.sizeClass()];
    /** The picture at the largest whole number of screen pixels to each of its own that the view has room for. */
    const fit = (): void => {
      const [w, h] = [canvas.width, canvas.height];
      if (w === 0 || h === 0) return;
      const zoomed = view.dataset.zoom === 'true';
      const beside = !zoomed && doc.defaultView!.getComputedStyle(body).flexDirection === 'row';
      const words = (body.querySelector('.landing-words') ?? body).getBoundingClientRect();
      const head = card.querySelector('.landing-head')!.getBoundingClientRect();
      const edge = zoomed ? 0 : 52;
      const roomW = view.clientWidth - edge - (beside ? 236 : 0);
      const roomH = view.clientHeight - edge - head.height - (zoomed || beside ? 0 : words.height + 8);
      const dpr = Math.max(1, ports.dpr());
      const scale = Math.max(1, Math.floor(Math.min(roomW / w, roomH / h) * dpr)) / dpr;
      canvas.style.width = `${Math.round(w * scale)}px`;
      canvas.style.height = `${Math.round(h * scale)}px`;
    };

    const words = (scene: LandingScene, kit: SceneKit | null, gaps: readonly string[]): void => {
      // The legacy header's two styles: the scene's word and the world's name lead; the region follows, subordinate.
      const { lead, world, region } = scene.header;
      title.replaceChildren(
        el('span', { class: 'landing-name' }, el('span', {}, lead), ' — ', el('span', { 'data-l10n-skip': true }, world ?? region)),
        ...(world === null ? [] : [' · ', el('span', { class: 'landing-region', 'data-l10n-skip': true }, region)]));
      const training = !trained();
      caption.replaceChildren(...scene.caption.flatMap((part, i) => (i === 0 ? [el('span', {}, part)] : [' · ', el('span', {}, part)])),
        ' — ', el('span', {}, WORDS.tapContinue), ...(training ? [] : [' · ', el('span', {}, WORDS.tapZoom)]));
      const standIn = kit === null ? WORDS.noKit : gaps.some((gap) => gap.startsWith('kit:') || gap.startsWith('route:')) ? WORDS.standIn : null;
      const note = standIn === null ? null : el('p', { class: 'landing-standin' }, standIn);
      picture.setAttribute('aria-label', training ? WORDS.pictureTraining : WORDS.picture);
      // In training the press of the picture continues, so no control offers a full size that would do nothing.
      actions.replaceChildren(...(training ? [] : [el('button', { type: 'button', 'data-act': 'zoom', 'aria-pressed': String(view.dataset.zoom === 'true'), title: WORDS.zoomTip }, WORDS.zoom)]));
      body.replaceChildren(picture, el('div', { class: 'landing-words' }, el('div', { class: 'landing-lines' }, caption, note), actions));
      localizeElement(card, LANDING_CATALOG, ports.locale);
    };

    /** The scene at this second, and its planes when anything of it has changed. */
    const compose = (): NonNullable<typeof drawn> | null => {
      if (open === null) return null;
      const { world } = open;
      const scene = landingScene({
        planet: world.planet, band: world.band, regionKey: open.view.regionKey, route: open.view.route, worldName: world.name, rows: world.rows,
        seconds: heldSeconds ?? ports.clock.seconds(), stage: stage(),
      });
      const found = ports.kits().kitFor(scene.request.regionKey, scene.route);
      const key = JSON.stringify([scene, found?.kit.biome ?? null, ctx.sizeClass()]);
      if (drawn !== null && drawn.key === key && drawn.kit === (found?.kit ?? null)) return drawn;
      const gaps: string[] = found === null ? ['scene:no-kit'] : found.gap === null ? [] : [found.gap];
      const composed = found === null ? null : composeScene(found.kit, scene.request);
      if (composed !== null) gaps.push(...composed.gaps);
      const tint = ports.tint ? sceneTint(scene.request.regionKey) : null;
      const layers = composed === null ? null : sceneLayers(composed, { seed: world.planet.seed, light: scene.light, aurora: scene.aurora, era: scene.era, tint });
      const plan = composed === null ? { residents: [], flora: [], gaps: [] } : planResidents({
        roster: world.roster, planetSeed: world.planet.seed, salt: open.view.salt, route: scene.route, regionKey: open.view.regionKey,
        sizeClass: ctx.sizeClass(), places: composed.slots, vegetation: scene.request.vegetation, water: scene.request.water,
        scene: { w: layers!.w, h: layers!.h }, band: sceneWater(layers!), boxOf: (genome) => residentBox(genome, ports.picture),
      });
      gaps.push(...(layers?.gaps ?? []), ...plan.gaps);
      drawn = { key, scene, kit: found?.kit ?? null, composed, layers, plan, gaps };
      for (const gap of gaps) tell(gap);
      words(scene, drawn.kit, gaps);
      painted = '';
      return drawn;
    };

    const paint = (): void => {
      const now = compose();
      if (now === null) return;
      const reduced = ports.reducedMotion();
      const ms = reduced ? 0 : Math.max(0, ports.now() - openedAt);
      const falling = reduced ? null : now.scene.weather;
      const poses = [...now.plan.residents, ...now.plan.flora].map((one) => ({ one, pose: residentPose(one, ports.catalogue(), ms, reduced) }));
      for (const { pose } of poses) for (const gap of pose.gaps) tell(gap);
      // What is painted is the same until a pose changes or the weather has fallen a tick further.
      const key = `${now.key}|${poses.map(({ pose }) => `${pose.pose}${pose.mirrored ? '-' : '+'}`).join(',')}|${falling === null ? '' : Math.floor(ms / TICK_MS)}`;
      if (key === painted) return;
      painted = key;
      last = { frames: last.frames + 1, falling, poses: poses.map(({ pose }) => pose.pose) };
      if (now.layers === null) {
        // No kit: a plain field, so the view still opens and says what it lacks.
        const [w, h] = STAGE_SIZE[stage()];
        paintPixels(canvas, { w, h, pixels: new Uint8Array(w * h).fill(1) }, [0, 0x101828]);
      } else {
        const stood = poses.map(({ one, pose }): Stood => stoodResident(one, pose, ports.picture));
        const animals = stood.slice(0, now.plan.residents.length);
        const underGround = now.scene.route === 'reef' || now.scene.route === 'abyss';
        const frame = paintScene(now.layers, now.kit, now.scene.light, now.scene.route, {
          swimmers: underGround ? animals : [], stood: underGround ? stood.slice(animals.length) : stood, falling, seed: open!.world.planet.seed, ms,
        });
        for (const gap of frame.gaps) tell(gap);
        paintPixels(canvas, frame, frame.colours);
      }
      fit();
    };
    const loop = (): void => {
      handle = null;
      if (open === null) return;
      paint();
      handle = ports.frames.request(loop);
    };

    const unhide = (): void => {
      view.hidden = false;
      view.setAttribute('aria-hidden', 'false');
      for (const other of behind()) other.inert = true;
      shownAt = ports.now();
    };
    /** What has the focus as the view opens; while it is already open, what opened it first. */
    const openerNow = (): HTMLElement | null => {
      const active = doc.activeElement;
      if (!view.hidden) return opener;
      return active instanceof doc.defaultView!.HTMLElement && active !== doc.body ? active : null;
    };
    close = (): void => {
      if (view.hidden) return;
      if (handle !== null) ports.frames.cancel(handle);
      handle = null;
      open = null;
      drawn = null;
      heldSeconds = null;
      pastTraining = false;
      view.hidden = true;
      view.setAttribute('aria-hidden', 'true');
      delete view.dataset.zoom;
      for (const other of behind()) other.inert = false;
      const back = opener;
      opener = null;
      // The control that opened it, where it still stands; else the card's Land control as it is now, else the map.
      (back?.isConnected ? back : root.querySelector<HTMLElement>('.card:not([hidden]) [data-act="land"]') ?? root.querySelector<HTMLElement>('canvas.map'))?.focus();
    };
    show = (landing, from = null): void => {
      const world = ports.world(landing.address);
      if (world === null) return;
      if (handle !== null) ports.frames.cancel(handle);
      opener = from ?? openerNow();
      open = { view: landing, world };
      drawn = null;
      told.clear();
      last = { frames: 0, falling: null, poses: [] };
      openedAt = ports.now();
      view.dataset.state = 'scene';
      delete view.dataset.zoom;
      unhide();
      paint();
      closer.focus();
      handle = ports.frames.request(loop);
    };
    promptDescent = (prompt, go, from = null): void => {
      if (handle !== null) ports.frames.cancel(handle);
      handle = null;
      open = null;
      drawn = null;
      opener = from ?? openerNow();
      view.dataset.state = 'prompt';
      delete view.dataset.zoom;
      title.replaceChildren(el('span', { 'data-l10n-skip': true }, prompt.title));
      const line = (cls: string, ...parts: Array<Node | string>): HTMLElement => el('p', { class: cls }, ...parts);
      const begin = el('button', { type: 'button', class: 'primary', 'data-act': 'descend' }, DESCENT_PROMPT_BUTTONS.go);
      body.replaceChildren(el('div', { class: 'landing-words' },
        line('descent-risk', ...(prompt.biomeName === null ? [] : [el('span', { 'data-l10n-skip': true }, prompt.biomeName), ' — ']),
          el('b', {}, prompt.tierLabel), ' · ', el('span', { 'data-l10n-skip': true }, String(prompt.successPercent)), WORDS.success),
        ...(prompt.stormLine === null ? [] : [line('descent-storm', prompt.stormLine)]),
        ...(prompt.eventLine === null ? [] : [line('descent-storm', prompt.eventLine)]),
        ...(prompt.waveOffLine === null ? [] : [line('descent-cost', el('span', { 'data-l10n-skip': true }, prompt.waveOffLine))]),
        el('div', { class: 'landing-actions' }, begin, el('button', { type: 'button', 'data-act': 'stay' }, DESCENT_PROMPT_BUTTONS.stay))));
      localizeElement(card, LANDING_CATALOG, ports.locale);
      begin.addEventListener('click', () => { close(); go(); });
      unhide();
      begin.focus();
    };
    shown = () => (open === null || drawn === null ? null : { view: open.view, scene: drawn.scene, residents: drawn.plan, gaps: [...told], painted: last });

    view.addEventListener('pointerdown', () => { pressedAt = ports.now(); });
    view.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null) return;
      // A press outside the card closes the scene; never a press that began before the view opened (the press of Land itself).
      if (target === view) { if (view.dataset.state === 'scene' && pressedAt >= shownAt) close(); return; }
      if (target.closest('[data-landing-close]') || target.closest('[data-act="stay"]')) { close(); return; }
      if (target.closest('[data-act="zoom"]') || target.closest('[data-act="zoom-picture"]')) {
        // In training the press of the picture continues: it closes the view.
        if (!trained()) { close(); return; }
        if (view.dataset.zoom === 'true') delete view.dataset.zoom; else view.dataset.zoom = 'true';
        card.querySelector('[data-act="zoom"]')?.setAttribute('aria-pressed', String(view.dataset.zoom === 'true'));
        fit();
      }
    });
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || view.hidden || !view.isConnected) return;
      event.stopPropagation();
      if (view.dataset.zoom === 'true') { delete view.dataset.zoom; fit(); } else close();
    };
    doc.addEventListener('keydown', onKey, true);
    const stops = [
      ctx.bus.on('landing:arrived', ({ address, regionKey, route, salt }) => { show({ address, regionKey, route, salt }); }),
      ctx.bus.on('layout:size-class', () => { painted = ''; if (open !== null) paint(); }),
      ctx.bus.on('creature:catalogue', () => { painted = ''; }),
    ];
    const watch = typeof doc.defaultView!.ResizeObserver === 'undefined' ? null : new (doc.defaultView!.ResizeObserver)(fit);
    watch?.observe(view);
    return () => {
      close();
      for (const stop of stops) stop();
      watch?.disconnect();
      cue();
      doc.removeEventListener('keydown', onKey, true);
      view.remove();
      show = promptDescent = close = () => undefined;
      shown = () => null;
    };
  }
}

/** For the layout check: what is wrong with the arrangement of the open view on this size class, in words, or null.
 *  The picture is the cut of its view (tall on a compact view, wide otherwise), whole and unscaled but by a whole
 *  number, and its words stand under it or, on a view too short for both, beside it. */
export function arrangement(root: ParentNode, sizeClass: SizeClass): string | null {
  const canvas = root.querySelector<HTMLCanvasElement>('.landing:not([hidden]) .landing-canvas');
  const wordsBox = root.querySelector('.landing:not([hidden]) .landing-words')?.getBoundingClientRect();
  if (canvas === null || wordsBox === undefined) return 'the landing view shows no picture';
  const [w, h] = STAGE_SIZE[STAGE_OF[sizeClass]];
  if (canvas.width !== w || canvas.height !== h) return `the picture is ${canvas.width} by ${canvas.height}, not the ${STAGE_OF[sizeClass]} cut of ${w} by ${h}`;
  const box = canvas.getBoundingClientRect();
  const scale = box.width / w;
  if (Math.abs(scale - Math.round(scale)) > 0.01 || scale < 1 || Math.abs(box.height - h * scale) > 1) return `the picture is shown at ${box.width.toFixed(1)} by ${box.height.toFixed(1)} px: not a whole number of pixels to each of its own`;
  const under = wordsBox.top >= box.bottom - 1;
  const beside = wordsBox.left >= box.right - 1;
  return under || beside ? null : 'the words of the landing view lie over its picture';
}
