/* The page of the layout check (`npm run layout`): the whole app on a save held in memory, brought to one state the
   address names, then measured. Address: ?fixture=<id>&save=ok|newer|unavailable&input=touch|mouse&text=|fs-lg|fs-xl
   &locale=en|qps-ploc&fault=<a planted fault>&kits=<address>,...&parts=<address>,... (the last two: scenery kits and
   parts packs fetched from this page's own server in place of the placeholder ones, for a still of real art)
   &sheet=<address> (an interface sheet fetched the same way and used in place of the placeholder one; without it the
   proof of the interface kit reads the placeholder pieces of the test parts) &pieces=placeholder (any state drawn with
   those placeholder pieces, for a still; the Compendium's states are drawn with them always)
   &packs=<address> (a list fetched from this page's own server, `{ "sheet": [...], "parts": [...], "kits": [...] }`,
   each an array of addresses: what &sheet=, &parts= and &kits= would name, for more packs than an address can hold;
   one of the three named in the address itself is taken before the list's)
   &motion=full (what moves is drawn moving, for a still of it; every check runs without it). Never part of the game's own page. */
import { V5_SCHEMA_KEY, createMemoryBackend, importSaveV2, initializeFreshV5, type StorageBackend } from '@cf/persistence';
import { createBus } from './bus';
import type { GameEvents, InputMode } from './events';
import {
  FAULTS, KIT_BARE_FIXTURE, KIT_PROOF_FIXTURE, KIT_STILL_FAULTS, checkKit, checkLayout, checkScrollCues, collectBoxes, collectScrollAreas, kitFocus, kitSamples, mountKitProof, plantFault,
  scrollableAreas, type Fault, type KitSample, type KitStillFault, type LayoutProblem,
} from './layoutcheck';
import { browserClocks } from './platform/clock';
import { devicePreferences } from './platform/preferences';
import { UPDATE_WORDS, type UpdateControl } from './offline';
import { REGISTRY } from './save';
import { parseInterfaceSheet } from '@cf/art-interface';
import { browserShellEnv, chromeArrangement, mapNames, startShell } from './screens';
import { localeFromSearch, useSheet } from './ui';
import placeholderSheetText from '../../../packages/art-testparts/src/interface.txt?raw';
import placeholderPieces from '../../../packages/art-testparts/src/interface-pieces.txt?raw';
import placeholderParts from '../../../packages/art-testparts/src/quadruped.txt?raw';
import kitAbyss from '../../../packages/art-testparts/src/scene-test-abyss.txt?raw';
import kitDeck from '../../../packages/art-testparts/src/scene-test-deck.txt?raw';
import kitIsland from '../../../packages/art-testparts/src/scene-test-island.txt?raw';
import kitLand from '../../../packages/art-testparts/src/scene-test-land.txt?raw';
import kitReef from '../../../packages/art-testparts/src/scene-test-reef.txt?raw';
import './shell.css';
import './landing.css';
import './kit.css';
import './compendium-kit.css';

declare global {
  interface Window {
    /** Resolves to the ids of every state the page can show, once the state the address names is drawn. */
    __cfLayoutReady?: Promise<readonly string[]>;
    /** What is wrong with the state drawn: as it opens, and again with each scroll area at its middle and at its foot. */
    __cfLayoutProblems?: () => Promise<LayoutProblem[]>;
    /** On the proof of the interface kit: the control that holds the focus and whether the eye can tell; and the bare
     *  pieces in the view with what the rule paints on each, for a still to be held to. */
    __cfKitFocus?: () => ReturnType<typeof kitFocus>;
    __cfKitSamples?: () => KitSample[];
  }
}

const params = new URLSearchParams(location.search);
const host = document.getElementById('app')!;
const input: InputMode = params.get('input') === 'touch' ? 'touch' : 'mouse';
/** The states of the map, which is always shown: as it boots, and with the survey card of a world open. */
const MAP_FIXTURES = ['map', 'map-card'] as const;

/** A save a newer build wrote, or storage that cannot be read: the two boots that hold the save. */
async function backendFor(save: string | null): Promise<StorageBackend> {
  const backend = createMemoryBackend();
  if (save === 'newer') {
    const fresh = importSaveV2('{}', REGISTRY, browserClocks.wallNow());
    if (!fresh.ok) throw new Error('no fresh state');
    await initializeFreshV5(backend, { state: fresh.state, extensions: {} }, REGISTRY, browserClocks.wallNow());
    const row = JSON.parse((await backend.get('meta', V5_SCHEMA_KEY)) as string) as Record<string, unknown>;
    await backend.apply([{ store: 'meta', key: V5_SCHEMA_KEY, value: JSON.stringify({ ...row, schema: Number(row['schema']) + 1 }) }]);
  }
  if (save !== 'unavailable') return backend;
  const refuse = (): Promise<never> => Promise.reject(new Error('storage is unavailable'));
  return { ...backend, get: refuse, keys: refuse } as StorageBackend;
}

/** The offline and update control at its widest: its longest words and every control it can offer. */
const WIDEST_UPDATE: UpdateControl = {
  view: () => ({ state: 'error', message: UPDATE_WORDS.blocked, busy: false, check: true, activate: true, reload: true, rollback: true }),
  buildId: () => '0123456789abcdef'.repeat(4),
  onChange: () => () => undefined,
  ready: Promise.resolve(),
  check: () => Promise.resolve(),
  activate() {}, reload() {}, rollback() {}, dispose() {},
};

const frames = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i++) await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
};
const press = (target: EventTarget, key: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

/** The list &packs= names, fetched once: the addresses of a sheet, of parts packs and of kits; none without it. */
let listed: Promise<Readonly<Record<string, unknown>>> | undefined;
function packList(): Promise<Readonly<Record<string, unknown>>> {
  const address = params.get('packs');
  listed ??= address === null || address === '' ? Promise.resolve({}) : fetch(new URL(address, location.origin)).then(async (answer) => {
    if (!answer.ok) throw new Error(`packs: ${address} answered ${answer.status}`);
    return await answer.json() as Record<string, unknown>;
  });
  return listed;
}

/** The texts at these addresses of the page's own server, in order: those the address names, else those of the list
 *  &packs= names; the placeholder ones when neither names any. */
async function textsOf(name: 'sheet' | 'parts' | 'kits', placeholder: readonly string[]): Promise<readonly string[]> {
  const inAddress = (params.get(name) ?? '').split(',').filter((address) => address !== '');
  const inList = (await packList())[name];
  const named = inAddress.length > 0 ? inAddress : Array.isArray(inList) ? inList.filter((address): address is string => typeof address === 'string' && address !== '') : [];
  if (named.length === 0) return placeholder;
  return Promise.all(named.map(async (address) => {
    const answer = await fetch(new URL(address, location.origin));
    if (!answer.ok) throw new Error(`${name}: ${address} answered ${answer.status}`);
    return answer.text();
  }));
}

async function show(): Promise<readonly string[]> {
  const bus = createBus<GameEvents>();
  const rows = new Map<string, string>();
  const shell = await startShell({
    // Creatures are drawn from the placeholder parts pack, so a picture has its real size in every state.
    ...browserShellEnv(window, { bus, host, backend: await backendFor(params.get('save')), build: 'layout check',
      partsTexts: textsOf('parts', [placeholderParts]), partsNames: Promise.resolve([]), sceneTexts: textsOf('kits', [kitLand, kitIsland, kitReef, kitAbyss, kitDeck]) }),
    // The same on every run: nothing of the device, no motion, and no reload.
    preferences: devicePreferences({ getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => { rows.set(key, value); } }),
    storage: undefined,
    initialInput: input,
    reducedMotion: { matches: () => params.get('motion') !== 'full', onChange() {} },
    reload() {},
    update: () => WIDEST_UPDATE,
  });
  await shell.ready;
  // A sheet named by the address is the sheet in use from here on: what is drawn after this is drawn from it.
  const [sheetText] = await textsOf('sheet', []);
  const fixtureAsked = params.get('fixture');
  if (sheetText !== undefined) useSheet(parseInterfaceSheet(sheetText));
  else if (fixtureAsked === KIT_PROOF_FIXTURE || fixtureAsked?.startsWith('compendium-') === true || params.get('pieces') === 'placeholder') useSheet(parseInterfaceSheet(`${placeholderSheetText}\n${placeholderPieces}`));
  await frames(3);
  const docked = shell.registry.screens().filter((screen) => screen.dock !== undefined);
  const dockButton = (id: string): HTMLElement => host.querySelector<HTMLElement>(`.dock [data-screen="${id}"]`)!;

  const text = params.get('text') ?? '';
  if (text !== '') {
    dockButton('settings').click();
    host.querySelector<HTMLElement>(`[data-set="size"][data-value="${text}"]`)!.click();
    shell.panels.close();
    await frames(2);
  }

  const fixture = params.get('fixture') ?? 'map';
  // What the map names in sight before the state's sheet opens: beside the sheet it must name them still.
  namedBefore = mapNames(host);
  // A map that names nothing would have nothing to lose: the rule must never pass for want of names.
  if (namedBefore.length === 0) throw new Error('the map names nothing in sight before the state opens');
  const ctx = { bus, sizeClass: () => document.documentElement.dataset['sizeClass'] as 'compact' | 'medium' | 'wide', inputMode: () => input };
  const screen = docked.find((candidate) => candidate.fixtures.some((state) => state.id === fixture));
  /** A state of a screen drawn on the stage, which is mounted from the start: its setup brings it there. A state of
   *  the map shows a survey card; one of the nameplate and the chip shows the chip. */
  const stagedOn = shell.registry.screens().find((candidate) => candidate.dock === undefined && candidate.fixtures.some((state) => state.id === fixture && state.id !== 'map'));
  const staged = stagedOn?.fixtures.find((state) => state.id === fixture);
  const carded = stagedOn?.id === 'map';
  if (screen !== undefined) {
    const state = screen.fixtures.find((one) => one.id === fixture)!;
    state.setup(ctx);
    dockButton(screen.id).click();
    // The Compendium is built from the kit: its states are drawn with the placeholder pieces and held to the kit's rules.
    kitChecked = screen.id === 'compendium';
    arrangement = () => {
      const wrong = state.arranged?.(host.querySelector<HTMLElement>(`#panel-${screen.id} .panel-body`)!, ctx) ?? null;
      return wrong === null ? [] : [{ kind: 'arrangement', ids: [fixture], detail: wrong }];
    };
  } else if (staged !== undefined) {
    // The packs are read before a state that draws from them is set.
    await frames(2);
    staged.setup(ctx);
    arrangement = () => {
      const wrong = staged.arranged?.(host, ctx) ?? null;
      return wrong === null ? [] : [{ kind: 'arrangement', ids: [fixture], detail: wrong }];
    };
  } else if (fixture === KIT_PROOF_FIXTURE || fixture === KIT_BARE_FIXTURE) {
    mountKitProof(host, localeFromSearch(location.search));
    kitDrawn = true;
  } else if (fixture !== 'map' && fixture !== 'map-card') {
    throw new Error(`no such fixture: ${fixture}`);
  }
  /** The chip's state with a card over it: the chip is drawn, and then a world's card is opened. */
  const chipCarded = fixture === 'hud-charter-card';
  if (fixture === 'map-card' || chipCarded) {
    // By the keyboard, as a player may: the arrows walk the worlds to Earth, Enter opens its card.
    const map = host.querySelector<HTMLElement>('canvas.map')!;
    map.focus();
    const held = (): string => host.querySelector('.map-focus span')?.textContent ?? '';
    for (let i = 0; i < 40 && held() !== 'Earth'; i++) { press(map, 'ArrowRight'); await frames(1); }
    press(map, 'Enter');
  }

  // The state asked for is the state measured: an empty screen must never pass for a full one.
  await frames(2);
  const shown = (selector: string): boolean => host.querySelector<HTMLElement>(selector)?.checkVisibility() === true;
  if (chipCarded) {
    // Opening the card stores a survey, and the stored expedition is in training: the state is set again over it.
    for (let i = 0; i < 60 && !shown('.stage .card [data-sel="title"]'); i++) await frames(1);
    await frames(4);
    staged!.setup(ctx);
    await frames(2);
  }
  if (screen !== undefined && !shown(`#panel-${screen.id} .panel-body > *`)) throw new Error(`the panel of ${fixture} did not open`);
  // A state of the card with a board shows the card, or the board alone where the card yields to it.
  const yielded = carded && shell.panels.openId() !== null && !shown('.stage .card');
  if (yielded && !shown(`#panel-${shell.panels.openId()} .panel-body > *`)) throw new Error(`the board of ${fixture} did not open`);
  if ((fixture === 'map-card' || chipCarded || carded) && !yielded && !shown('.stage .card [data-sel="title"]')) throw new Error('no survey card opened');
  if (chipCarded && host.querySelector('.hud .hud-chip') === null) throw new Error(`the state of ${fixture} has no chip`);
  if (carded && !yielded && !shown('.stage .card [data-act="land"]')) throw new Error(`the card of ${fixture} is not a world's`);
  if (stagedOn?.id === 'landing' && !shown('.landing .landing-words')) throw new Error(`the landing view of ${fixture} did not open`);
  if (staged !== undefined && !carded && !shown('.hud .nameplate, .hud .hud-chip')) throw new Error(`the state of ${fixture} is not drawn`);
  // A plate squeezed to nothing is no box at all: it must never pass for a plate cut with an ellipsis.
  if (staged !== undefined && !carded && (host.querySelector('.hud .nameplate')?.getBoundingClientRect().width ?? 0) <= 1) throw new Error(`the plate of ${fixture} is cut to nothing`);
  if (kitDrawn && !shown('.kit-proof .kit-button')) throw new Error('the proof of the interface kit is not drawn');
  if (!shown('canvas.map') || !shown('.map-captions canvas')) throw new Error('the map and its words are not drawn');
  if ((params.get('save') ?? 'ok') !== 'ok' && !shown('.notices .notice')) throw new Error('the held save shows no notice');

  const fault = params.get('fault');
  if (fault !== null) {
    if (![...FAULTS, ...KIT_STILL_FAULTS].includes(fault as Fault)) throw new Error(`no such fault: ${fault}`);
    plantFault(fault as Fault | KitStillFault, host);
  }
  await frames(3);
  return [...new Set([...MAP_FIXTURES, KIT_PROOF_FIXTURE, KIT_BARE_FIXTURE, ...shell.registry.screens().flatMap((candidate) => candidate.fixtures.map((state) => state.id))])];
}

/** Whether the state drawn is the proof of the interface kit: then the kit's own faults are looked for too. */
let kitDrawn = false;
/** Whether the state drawn is a screen built from the kit, held to the kit's rules as the proof is. */
let kitChecked = false;
window.__cfKitFocus = () => kitFocus(document);
window.__cfKitSamples = () => kitSamples(host);
/** What the state drawn says of its own arrangement, when its screen has authored one for each view. */
let arrangement: () => LayoutProblem[] = () => [];
/** What the chrome about every state says of its own arrangement: the bar's, the dock's, and the map's beside a sheet. */
let namedBefore: readonly string[] = [];
const chrome = (): LayoutProblem[] => chromeArrangement(host, document.documentElement.dataset['sizeClass'] ?? '', namedBefore)
  .map(([part, wrong]) => ({ kind: 'arrangement' as const, ids: [part], detail: wrong }));
// A state's own rules are asked last: one of them presses a control, and what that draws is judged at the next pass.
const measured = (): LayoutProblem[] => [...chrome(), ...checkLayout(collectBoxes(host), { w: innerWidth, h: innerHeight }, input), ...checkScrollCues(collectScrollAreas(host)), ...(kitDrawn || kitChecked ? checkKit(host) : []), ...arrangement()];
window.__cfLayoutProblems = async () => {
  const problems = measured();
  const known = new Set(problems.map((problem) => `${problem.kind} ${problem.ids.join(' + ')}`));
  // A sheet is used scrolled: what is right at its head must be right at its middle and at its foot.
  for (const area of scrollableAreas(host)) {
    for (const [part, at] of [['middle', 0.5], ['foot', 1]] as const) {
      area.scrollTop = Math.round((area.scrollHeight - area.clientHeight) * at);
      await frames(2);
      for (const problem of measured()) {
        const key = `${problem.kind} ${problem.ids.join(' + ')}`;
        if (known.has(key)) continue;
        known.add(key);
        problems.push({ ...problem, detail: `${problem.detail} (scrolled to its ${part})` });
      }
    }
    area.scrollTop = 0;
    await frames(2);
  }
  return problems;
};
window.__cfLayoutReady = show();
