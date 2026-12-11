/* The join of the app: it boots the save, starts the systems and hands each the ports it needs from the
   others. Everything of the browser arrives through `ShellEnv`, so the whole app runs the same under a test. */
import type { SaveStateV2, StorageBackend } from '@cf/persistence';
import { settleAtlasChangeV1, type AtlasChange } from '../atlas';
import { PICTURE_BUDGET_BYTES, buildCatalogue, createCreaturePictures } from '../creature';
import { settleExplorerNameV1 } from '../explorer';
import type { Bus } from '../bus';
import type { GameEvents, InputMode, PersistState, SizeClass } from '../events';
import { mountInputMode } from '../input';
import { mountViewport, type ResizeObserverLike, type ViewportSource } from '../layout';
import { createNavController, type NavController } from '../nav';
import { createReloadCoordinator, reloadRefusalWords, type UpdateControl } from '../offline';
import type { Clocks } from '../platform/clock';
import { presentationRandom } from '../platform/entropy';
import type { DevicePreferences } from '../platform/preferences';
import { createPersistAsker, readPersistState, type StorageManagerLike } from '../protect';
import {
  HEARTBEAT_MS, LEASE_TTL_MS, REGISTRY, bootSave, createSaveLoop, createSaveRuntime, createWriteGate,
  replaceExpedition, resetExpedition, retryHeldRead, watchCarriers, type BootResult, type CarrierWatch, type SaveLoop, type SaveRuntime, type WriteGate,
} from '../save';
import { createWeatherClock, readSceneKits } from '../scenery';
import { GESTURE_EVENTS, countsAsGesture, createShellSound, readAudioAccessibilityPrefs, writeAudioAccessibilityPrefs, type ShellSound } from '../sound';
import {
  DISPLAY_HEADINGS, TooltipOwner, applyDisplayScale, applyMotion, applyTextPrefs, applyTokens, createPanelManager, installKit,
  createToast, displayText, interfaceGaps, localeFromSearch, motionReduced, sheetState, textSizeOf,
  type PanelManager, type Toast,
} from '../ui';
import { mountChrome, type Chrome } from './chrome';
import { compendiumScreen } from './compendium';
import { compendiumPictures, flashOnCatch } from './compendium-ports';
import { hudScreen } from './hud';
import { landingScreen } from './landing';
import { landingPorts } from './landing-ports';
import { mapScreen } from './map';
import { NOTICE_WORDS, mountNotices } from './notices';
import { READ_ONLY_WORDS } from './read-only';
import { createScreenRegistry, type ScreenContext, type ScreenRegistry } from './registry';
import { settingsScreen, type StatusFacts } from './settings';
import { atlasScreen } from './star-atlas';
import { surveyCardPorts } from './survey-ports';
import { missionsScreen, type MissionsScreen } from './missions';
import { missionsPorts } from './missions-ports';

/** The stable livery of the ship, as the game has always painted it: the reach gates read the ship through it. */
export const SHIP_LIVERY_SEED = 0x5111;
const LEASE_OWNER = 'celestial-frontier-game-tab';

/** Everything the app takes from the browser. */
export interface ShellEnv {
  bus: Bus<GameEvents>;
  doc: Document;
  /** The element the app is drawn in. */
  host: HTMLElement;
  backend: StorageBackend;
  clocks: Clocks;
  entropy: { uint32(): number; token(): string };
  preferences: DevicePreferences;
  /** `navigator.storage`, where the browser has it. */
  storage: StorageManagerLike | undefined;
  viewport: ViewportSource;
  panelObserver: (onWidth: (width: number) => void) => ResizeObserverLike;
  initialInput: InputMode;
  /** The device's own wish for reduced motion, and a call each time it changes. */
  reducedMotion: { matches(): boolean; onChange(listener: () => void): void };
  files: { saveTextFile(name: string, text: string): void; pickTextFile(maxBytes: number): Promise<string | null> };
  /** The next frame the browser draws, and how to give it up. */
  frames: { request(run: () => void): number; cancel(handle: number): void };
  /** Screen pixels per CSS pixel. */
  dpr(): number;
  /** Calls `run` every `ms`, for the life of the page. */
  every(ms: number, run: () => void): void;
  reload(): void;
  /** The page's address query: it may name a locale. */
  search: string;
  build: string;
  /** The verified text of each parts pack, once the packs have loaded: what creature pictures are drawn from. */
  partsTexts: Promise<readonly string[]>;
  /** The manifest's name of each of those texts, in the same order: what a text the catalogue leaves out is called.
   *  Left out by a page with no manifest: such a text is then called by its place, `pack <n> of <count>`. */
  partsNames?: Promise<readonly string[]>;
  /** How many packs the manifest lists: what Status counts the ready packs of, from the start. None without it. */
  packsListed?: number;
  /** The verified text of each scenery kit, once the packs have loaded: what a landing's scene is drawn from. */
  sceneTexts: Promise<readonly string[]>;
  /** The offline and update control, given the reload it asks for; null where the page has no offline shell. */
  update: ((reload: () => void) => UpdateControl) | null;
}

export interface Shell {
  readonly booted: BootResult;
  readonly live: SaveStateV2;
  readonly gate: WriteGate;
  readonly runtime: SaveRuntime;
  readonly loop: SaveLoop;
  /** Whether each product carrier of the save is ready: what an action asks before it acts. */
  readonly carriers: CarrierWatch;
  readonly nav: NavController;
  readonly panels: PanelManager;
  readonly registry: ScreenRegistry;
  readonly chrome: Chrome;
  readonly sound: ShellSound;
  readonly toast: Toast;
  /** Resolves when the first heartbeat is over: the page then holds the save, or knows it does not. */
  readonly ready: Promise<void>;
}

export async function startShell(env: ShellEnv): Promise<Shell> {
  const { bus, doc, clocks, backend } = env;
  const root = doc.documentElement;
  const view = doc.defaultView!;
  const visible = (): boolean => doc.visibilityState === 'visible';
  // Packs load beside the boot: what each came to is noted from the start.
  const packs = new Map<string, StatusFacts['packs'][number]>();
  bus.on('pack:status', (event) => { packs.set(event.name, { name: event.name, state: event.state }); });
  // The gaps creature pictures showed, by kind: the gap's words up to its first colon.
  const creatureGaps = new Map<string, Set<string>>();
  bus.on('creature:gap', ({ gap }) => {
    const kind = gap.split(':', 1)[0]!;
    creatureGaps.set(kind, (creatureGaps.get(kind) ?? new Set()).add(gap));
  });
  // The parts packs the catalogue refused and left out, each by its name and the parser's words: what Status lists.
  let partsRefused: readonly string[] = [];
  bus.on('creature:catalogue', (event) => { partsRefused = event.refused; });
  // Creature pictures: stand-ins until the parts packs have loaded, then drawn from them.
  const picturesOf = (texts: readonly string[]) => {
    const { catalogue, problems, refused } = buildCatalogue(texts);
    return { catalogue, problems, refused, pictures: createCreaturePictures(catalogue, PICTURE_BUDGET_BYTES, (event) => { bus.emit('creature:gap', event); }) };
  };
  let creatures = picturesOf([]);
  // The names never hold the pictures: names that fail, or are not there a moment after the texts, are none.
  const none: readonly string[] = [];
  const named = env.partsNames?.catch(() => none);
  const namesNow = (): Promise<readonly string[]> => (named === undefined ? Promise.resolve(none)
    : Promise.race([named, new Promise<readonly string[]>((resolve) => { view.setTimeout(() => { resolve(none); }, 0); })]));
  void env.partsTexts.then(async (texts) => {
    if (texts.length === 0) return;
    const names = await namesNow();
    creatures = picturesOf(texts);
    const { problems, refused } = creatures;
    bus.emit('creature:catalogue', {
      packs: texts.length,
      refused: refused.map((one, i) => (names[one.index] === undefined ? problems[i]! : `${names[one.index]}: ${one.words}`)),
    });
  });
  // Scenery kits: none until the packs have loaded; a landing before then says so.
  let kits = readSceneKits([]);
  void env.sceneTexts.then((texts) => { kits = readSceneKits(texts); bus.emit('scene:kits', { kits: texts.length }); }, () => undefined);
  let started = false;
  let routeSaveWanted = false;

  const nav = createNavController({
    authority: () => live,
    liverySeed: () => SHIP_LIVERY_SEED,
    bus,
    requestSave: () => { if (started) void loop.request('route'); else routeSaveWanted = true; },
  });
  const booted = await bootSave({ backend, registry: REGISTRY, wallNow: clocks.wallNow(), freshRoute: nav.solRoute() });
  const live = booted.state;
  const gate = createWriteGate(booted.hold);
  const runtime = createSaveRuntime({
    backend, registry: REGISTRY,
    initialRevision: booted.revision, initialExtensions: booted.extensions, initialState: booted.state,
    restoredAuthority: booted.restoredAuthority, freshSessionSeed: env.entropy.uint32(),
    ownerId: LEASE_OWNER, token: env.entropy.token(), leaseTtlMs: LEASE_TTL_MS, now: clocks.monotonicNow,
    visible: visible(), answerable: false,
  });
  const loop = createSaveLoop({ runtime, gate, bus, clocks, backend, live: () => live, route: () => nav.route() });
  nav.restore(live.savedView);

  // Look: tokens, the stored text settings, the display scale of the size class, motion.
  let sizeClass: SizeClass = 'compact';
  let inputMode: InputMode = env.initialInput;
  const applyPresentation = (): void => {
    applyTextPrefs(root, live);
    applyDisplayScale(root, textSizeOf(live.fsMode), sizeClass);
    applyMotion(root, motionReduced(live.motionMode, env.reducedMotion.matches()));
  };
  applyTokens(root);
  installKit(doc);
  bus.on('layout:size-class', (event) => { sizeClass = event.sizeClass; applyPresentation(); });
  bus.on('input:mode', (event) => { inputMode = event.mode; });
  mountViewport(root, bus, env.viewport);
  mountInputMode(root, bus, doc, env.initialInput);
  env.reducedMotion.onChange(applyPresentation);
  applyPresentation();

  const sound = createShellSound({ settings: () => live, random: presentationRandom(env.entropy.uint32()) });
  let listening = readAudioAccessibilityPrefs(env.preferences);
  const tooltips = new TooltipOwner({ document: doc, enabled: () => live.tipsOn, blocked: () => false, mode: () => inputMode });

  // Save protection: the browser is asked once, on the first gesture. Sound is readied by a gesture the browser counts.
  let persist: PersistState = 'unknown';
  bus.on('protect:persist', (event) => { persist = event.state; });
  const asker = createPersistAsker({ storage: env.storage, bus });
  void readPersistState(env.storage).then((state) => bus.emit('protect:persist', { state }));
  const onGesture = (): void => { asker.onFirstGesture(); };
  doc.addEventListener('pointerdown', onGesture, true);
  doc.addEventListener('keydown', onGesture, true);
  const onCounted = (event: Event): void => { if (countsAsGesture(event)) sound.unlock(); };
  for (const type of GESTURE_EVENTS) doc.addEventListener(type, onCounted, true);

  const status = (): StatusFacts => ({
    build: env.build,
    save: loop.status === 'reload-required' ? 'reload-required' : loop.mayWrite() ? 'ok' : 'held',
    revision: runtime.revision,
    packs: [...packs.values()],
    packsListed: Math.max(env.packsListed ?? 0, packs.size),
    partsRefused,
    sheet: sheetState(),
    gaps: { glyphs: new Set(interfaceGaps.glyphs).size, icons: new Set(interfaceGaps.icons).size, elements: new Set(interfaceGaps.elements).size },
    creatureGaps: [...creatureGaps].map(([kind, gaps]) => ({ kind, count: gaps.size })).sort((a, b) => (a.kind < b.kind ? -1 : 1)),
  });

  const ctx: ScreenContext = { bus, sizeClass: () => sizeClass, inputMode: () => inputMode };
  const registry = createScreenRegistry();
  const panels = createPanelManager(doc, { fallbackFocus: () => env.host.querySelector<HTMLElement>('.stage canvas') });
  // The toast and the notices are drawn in the chrome, which needs the screens, which need both.
  const toast: Toast = { show: (title, message, force, press) => shown.show(title, message, force, press) };
  const refreshNotices = (): void => notices.refresh();
  const replacement = { runtime, gate, settle: () => loop.flush(), reload: env.reload };
  let replacing = 0;
  const whileReplacing = <T>(run: Promise<T>): Promise<T> => {
    replacing += 1;
    return run.finally(() => { replacing -= 1; refreshNotices(); });
  };
  // A reload into another build of the app waits for the save, like every reload the page chooses.
  const reloadForUpdate = createReloadCoordinator({
    conflict() {
      if (replacing > 0) return 'replacement';
      const { leaseOwned, staleBlocked } = runtime.diagnostics();
      return loop.status === 'reload-required' || !gate.mayWrite() || !leaseOwned || staleBlocked ? 'save-authority' : null;
    },
    store: () => loop.request('lifecycle'),
    schedule() { void runtime.release().catch(() => undefined).then(env.reload); },
  });
  const update = env.update?.(() => {
    void reloadForUpdate().then((outcome) => {
      if (outcome.kind !== 'refused') return;
      const words = reloadRefusalWords(outcome);
      toast.show(words.title, words.text, words.force);
    });
  }) ?? null;

  const locale = localeFromSearch(env.search);
  const readOnly = (): boolean => !loop.mayWrite();
  /** Every action a screen settles passes its answer here: one stored otherwise than it was staged stops the page. */
  const settled = <O extends { readonly kind: string }>(action: string, outcome: O): O => {
    if (outcome.kind === 'committed-convergence') loop.diverged(action);
    return outcome;
  };
  const atlasChange = (change: AtlasChange) =>
    settleAtlasChangeV1({ door: loop, bus, live: () => live, codecNow: clocks.wallNow }, change).then((outcome) => settled('atlas', outcome));
  // The landing screen. No battle can open yet: when one can, it tells this clock to hold as it opens and to release as it closes.
  const landingJoin = landingPorts({
    live: () => live, epoch: () => loop.publishedEpoch(), pictures: () => creatures.pictures, catalogue: () => creatures.catalogue, kits: () => kits,
    clock: createWeatherClock(() => runtime.activePlayMs()),
    now: clocks.monotonicNow, frames: env.frames, dpr: env.dpr, reducedMotion: () => motionReduced(live.motionMode, env.reducedMotion.matches()), bus, locale,
  });
  const landing = landingScreen(landingJoin);
  registry.registerScreen(mapScreen({
    nav, sound, toast, panels,
    card: surveyCardPorts({
      live: () => live, extensions: () => runtime.extensions, activePlayMs: () => runtime.activePlayMs(), epoch: () => loop.publishedEpoch(),
      systemInView: () => (nav.nav.mode === 'system' ? nav.nav.star.seed : null),
      door: loop, readOnly, atlas: atlasChange, settled, bus, wallNow: clocks.wallNow, toast, locale,
      foldsChanged() { bus.emit('settings:changed', { field: 'cardExpand' }); void loop.request('settings'); },
    }),
    live: () => live,
    epoch: () => loop.publishedEpoch(),
    now: clocks.monotonicNow,
    dpr: env.dpr,
    frames: env.frames,
    reducedMotion: () => motionReduced(live.motionMode, env.reducedMotion.matches()),
    covers: () => [...env.host.querySelectorAll('.top-bar, .dock-button, .nameplate, .hud-chip')].map((cover) => cover.getBoundingClientRect()),
  }));
  registry.registerScreen(landing);
  // The nameplate and the objective chip. Presses are not counted toward a stall until the Charters board is wired.
  registry.registerScreen(hudScreen({ live: () => live, activePlayMs: () => runtime.activePlayMs(), stalled: () => false, locale }));
  registry.registerScreen(atlasScreen({
    live: () => live, readOnly, change: atlasChange, toast, locale,
    refuseReadOnly() { toast.show(READ_ONLY_WORDS.title, READ_ONLY_WORDS.text, true); },
    travel: (place) => nav.travelToPlace(place).ok,
    here: () => (nav.nav.mode === 'universe' ? null : { x: nav.nav.gal.x, y: nav.nav.gal.y }),
    now: clocks.monotonicNow,
    close() { panels.close(); },
  }));
  const compendium = compendiumPictures({
    pictures: () => creatures.pictures, catalogue: () => creatures.catalogue, reducedMotion: () => motionReduced(live.motionMode, env.reducedMotion.matches()),
    readOnly, live: () => live, door: loop, settled, wallNow: clocks.wallNow,
    // The scene of a species' home world is the landing's own, read by the landing's own ports.
    kits: () => kits, world: landingJoin.world,
  });
  registry.registerScreen(compendiumScreen({
    live: () => live, readOnly, toast, locale, picture: compendium.picture, scene: compendium.scene, seen: compendium.seen, sample: compendium.sample,
    refuseReadOnly() { toast.show(READ_ONLY_WORDS.title, READ_ONLY_WORDS.text, true); },
    foldsChanged() { bus.emit('settings:changed', { field: 'cardExpand' }); void loop.request('settings'); },
    travel(place) { nav.travelToPlace(place); },
    close() { panels.close(); },
    missions: (pageId) => missionsJoin.ofPage(pageId),
    // The Compendium closes as Missions opens; closed in its turn, Missions hands the focus to the Compendium's own button.
    openMissions(creatureId) { missions.choose(creatureId); panels.open('missions', env.host.querySelector<HTMLElement>('.dock [data-screen="compendium"]') ?? undefined); },
  }));
  // What a catch shows of the Compendium by itself: its dock button, lit for a moment.
  flashOnCatch({ bus, live: () => live, button: () => env.host.querySelector<HTMLElement>('.dock [data-screen="compendium"]'), later: (run, ms) => { view.setTimeout(run, ms); } });
  registry.registerScreen(settingsScreen({
    live: () => live,
    readOnly,
    changed(field) {
      if (field === 'sndOn' || field === 'sfxVol') sound.applyVolume();
      if (field === 'tipsOn' && !live.tipsOn) tooltips.hide();
      applyPresentation();
      bus.emit('settings:changed', { field });
      void loop.request('settings');
    },
    rename: (raw) => settleExplorerNameV1({ door: loop, live: () => live, codecNow: clocks.wallNow }, raw).then((outcome) => settled('explorer-name', outcome)),
    listening: {
      get: () => listening,
      set(modes) { listening = Object.freeze({ ...modes }); writeAudioAccessibilityPrefs(env.preferences, listening); },
    },
    locale,
    protect: {
      registry: REGISTRY, clocks, bus, runtime, gate, toast,
      store: (extensionWrites) => loop.request('lifecycle', extensionWrites),
      persistState: () => persist,
      askAgain: () => asker.askAgain(),
      canBackUp: () => booted.revision > 0 || booted.kind === 'recovered-protected',
      replaceExpedition: (operations) => whileReplacing(replaceExpedition(replacement, operations)),
      saveTextFile: env.files.saveTextFile,
      pickTextFile: env.files.pickTextFile,
    },
    mayReplace: () => gate.mayWrite(),
    reset: () => whileReplacing(resetExpedition({ ...replacement, registry: REGISTRY, clocks, solView: nav.solRoute() })),
    status,
    update,
    toast,
  }));
  const missionsJoin = missionsPorts({
    stored: () => runtime.checkpointParent() ?? live, extensions: () => runtime.extensions, activePlayMs: () => runtime.activePlayMs(),
    names: () => (runtime.checkpointParent() ?? live).customNames, epoch: () => loop.publishedEpoch(), door: loop, readOnly, settled, wallNow: clocks.wallNow, toast, locale,
  });
  const missions: MissionsScreen = missionsScreen(missionsJoin);
  registry.registerScreen(missions);

  const chrome = mountChrome(env.host, { screens: registry.screens(), ctx, panels, panelObserver: env.panelObserver });
  chrome.stage.before(displayText(DISPLAY_HEADINGS.title, { level: 1 }));
  const shown = createToast({ el: chrome.toast, now: clocks.monotonicNow, popUps: () => live.notifOn });
  const notices = mountNotices(chrome.notices, {
    boot: booted, gate, toast,
    retry: () => retryHeldRead({ backend, registry: REGISTRY, wallNow: clocks.wallNow(), gate }),
    reload: env.reload,
  });

  // The save: one heartbeat now and one every HEARTBEAT_MS while the page is seen; hidden pages give the save up.
  let reloading = false;
  bus.on('save:reload-required', () => {
    if (reloading) return;
    reloading = true;
    shown.show(NOTICE_WORDS.reload.title, NOTICE_WORDS.reload.text, true);
    // The reloaded page takes the lease at once only if this one has given it up.
    void runtime.release().catch(() => undefined).then(env.reload);
  });
  bus.on('save:held', refreshNotices);
  doc.addEventListener('visibilitychange', () => { void (visible() ? loop.show() : loop.hide()); });
  view.addEventListener('pagehide', () => { void loop.hide(); });
  view.addEventListener('pageshow', (event) => { if (event.persisted) void loop.show(); });
  // The product carriers: a save that has none gains them the first time this page may write, in the same
  // checkpoint that stores a new game's session seed.
  const carriers = watchCarriers({ runtime, loop, bus });
  env.every(HEARTBEAT_MS, () => { void loop.beat(); });
  const ready = (visible() ? loop.beat().then(carriers.ensure) : Promise.resolve()).then(() => {
    started = true;
    if (routeSaveWanted) void loop.request('route');
  });

  return { booted, live, gate, runtime, loop, carriers, nav, panels, registry, chrome, sound, toast, ready };
}
