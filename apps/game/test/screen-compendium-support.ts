// What the tests of the Compendium screen share: a page on a stored expedition with pages held, the Compendium open.
import { expect } from 'vitest';
import { testPartsText } from '@cf/art-testparts';
import { hashBuffer } from '@cf/art-compose';
import { classifyRealm, describeSpecies, makeGenome } from '@cf/domain-genome';
import { createSessionRNG } from '@cf/domain-sessionrng';
import { createMemoryBackend, initializeFreshV5, prepareF4AuthorityUpdate, type CodexEntry, type SaveStateV2 } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { LOCALIZED_ATTRIBUTES } from '../src/ui';
import { earthRows } from './capture-support';
import { heldPage } from './care-support';
import { SOL } from './landing-support';
import { NOW, SOL_ROUTE, namedState } from './save-support';
import { bootPage } from './shell-support';
import { paintedBy } from './support/fake-canvas';

export const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';
/** The place of an Earth species in Earth's roster, by its Earth name. */
export const earthIndex = (name: string): number => {
  const index = earthRows().findIndex((row) => row._earthName === name);
  if (index < 0) throw new Error(`Earth has no ${name}`);
  return index;
};
/** An Earth species held as a page, with fields of its creature. A stored save reads a page's tier, realm and hybrid
 *  mark from its genome: the Civet is of tier 2 (Notable) and of the caves, the Frog and the Platypus of tier 0. */
export function held(name: string, creature: Record<string, unknown> = {}, more: Partial<CodexEntry> = {}): [string, CodexEntry] {
  const [id, entry] = heldPage(earthIndex(name), creature);
  return [id, { ...entry, ...more }];
}
/** A beast from far away, held: the genome the legacy game makes of this seed at full rarity. Seed 7 is of tier 3
 *  (Rare) and walks the land. `farPlant(7)` of the care tests is a flora of tier 5 (Legendary). */
export function farBeast(seed: number): [string, CodexEntry] {
  const genome = makeGenome(seed, 'fauna', 1);
  const said = describeSpecies(genome);
  const id = `s${seed}`;
  return [id, { id, name: said.name, kind: said.kind, tier: said.grade.tier, realm: classifyRealm(genome), sapient: 0, from: 'A far world', hybrid: false, g: genome as unknown as Record<string, unknown>, where: null }];
}
export const EARTH_PLACE = Object.freeze({ type: 'planet', gal: { x: 90, y: -60, seed: 999 }, star: { x: 560, y: 170, seed: 424242 }, pseed: 133 });

export interface CompendiumOptions {
  readonly codex?: ReadonlyArray<[string, CodexEntry]>;
  readonly change?: (state: SaveStateV2) => void;
  /** The seed of the session's random streams. */
  readonly sessionSeed?: number;
  readonly search?: string;
  /** Another page holds the save: this one cannot store. */
  readonly second?: boolean;
  /** Left shut: the test opens it. */
  readonly closed?: boolean;
  readonly width?: number;
  /** The parts packs the page loads; the placeholder pack when left out. */
  readonly parts?: Promise<readonly string[]>;
  readonly partsNames?: readonly string[] | Promise<readonly string[]>;
  /** The scenery kits the page loads: none when left out. */
  readonly scenes?: readonly string[] | Promise<readonly string[]>;
  /** Left in the gallery, the view the Compendium opens in: without this the list is opened, where one can be. */
  readonly gallery?: boolean;
}

/** A page on a stored expedition past its training, Earth's biosphere scanned, holding these pages, with the
 *  placeholder parts pack loaded and the Compendium open. */
export async function withCompendium(options: CompendiumOptions = {}) {
  const backend = createMemoryBackend();
  const state = namedState('Vega');
  state.tutDone = true;
  state.surveyedSet = [SOL.earth] as unknown as string[];
  state.codex = [...(options.codex ?? [])];
  options.change?.(state);
  state.savedView = (await bootPage()).nav.solRoute();
  const extensions = options.sessionSeed === undefined ? {} : prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(options.sessionSeed).state()).extensions;
  expect((await initializeFreshV5(backend, { state, extensions }, REGISTRY, NOW)).kind).toBe('initialized');
  if (options.second === true) await bootPage({ backend });
  const page = await bootPage({ backend, search: options.search ?? '', parts: options.parts ?? [testPartsText()], ...(options.scenes === undefined ? {} : { scenes: options.scenes }), ...(options.partsNames === undefined ? {} : { partsNames: options.partsNames }), width: options.width ?? 390 });
  const heard = { opened: [] as Array<GameEvents['compendium:open']>, specimens: [] as Array<GameEvents['compendium:specimen']>, committed: [] as Array<GameEvents['outcome:committed']>, refused: [] as Array<GameEvents['outcome:refused']> };
  page.env.bus.on('compendium:open', (event) => { heard.opened.push(event); });
  page.env.bus.on('compendium:specimen', (event) => { heard.specimens.push(event); });
  page.env.bus.on('outcome:committed', (event) => { heard.committed.push(event); });
  page.env.bus.on('outcome:refused', (event) => { heard.refused.push(event); });
  const button = document.querySelector<HTMLElement>('.dock [data-screen="compendium"]')!;
  if (options.closed !== true) button.click();
  const body = (): HTMLElement => document.querySelector<HTMLElement>('#panel-compendium .panel-body')!;
  const q = <E extends HTMLElement = HTMLButtonElement>(selector: string): E => body().querySelector<E>(selector)!;
  /** Presses the gallery's list key, where the gallery is shown and has one: the list of rows is then the view. */
  const toList = (): void => { body().querySelector<HTMLElement>('[data-gallery="list"]')?.click(); };
  if (options.closed !== true && options.gallery !== true) toList();
  const tiles = (): HTMLButtonElement[] => [...body().querySelectorAll<HTMLButtonElement>('.codex-tile')];
  return Object.assign(page, heard, {
    button, body, q, toList, tiles,
    /** The ids of the tiles in the document, in order, and the tile of a species by its name. */
    tileIds: (): string[] => tiles().map((tile) => tile.dataset['gt']!),
    tile: (name: string): HTMLButtonElement => {
      const found = tiles().find((tile) => tile.getAttribute('aria-label')!.startsWith(`${name} · `) || tile.getAttribute('aria-label') === name);
      if (found === undefined) throw new Error(`the gallery shows no ${name}`);
      return found;
    },
    /** The names of the rows shown, in order. */
    rows: (): string[] => [...body().querySelectorAll<HTMLElement>('.codex-row .codex-row-name > [data-l10n-skip]')].map((name) => name.textContent!),
    /** Each shelf shown: its name, whether it is open, and its count. */
    shelves: (): string[] => [...body().querySelectorAll<HTMLElement>('.codex-shelf')].map((shelf) =>
      `${shelf.querySelector('.codex-shelf-name')!.textContent}${shelf.getAttribute('aria-expanded') === 'true' ? '+' : ''} ${shelf.querySelector('.codex-shelf-count')!.textContent}`),
    row: (name: string): HTMLButtonElement => {
      const found = [...body().querySelectorAll<HTMLButtonElement>('.codex-row')].find((row) => row.querySelector('.codex-row-name > [data-l10n-skip]')!.textContent === name);
      if (found === undefined) throw new Error(`the list shows no ${name}`);
      return found;
    },
    shelf: (name: string): HTMLButtonElement => q(`.codex-shelf[data-shelf="${name}"]`),
    card: (): HTMLElement | null => body().querySelector<HTMLElement>('.codex-card'),
    stored: async () => (await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state,
    receipts: async (): Promise<number> => (await backend.keys('receipts')).length,
  });
}

/** The hash of what was painted on a canvas: its size and every pixel's colour, a transparent pixel as a number no colour is. */
export function paintedHash(canvas: HTMLCanvasElement): string {
  return hashBuffer({ w: canvas.width, h: canvas.height, pixels: paintedBy(canvas).map((colour) => colour ?? 0x1000000) });
}

/** A specimen as its picture drew it: the canvas cut to its drawn pixels and taken back to one pixel an art pixel.
 *  (A specimen its room cuts is another picture: it does not hash as the whole one.) */
export function nativeHash(canvas: HTMLCanvasElement): string {
  const scale = Number(canvas.dataset['scale']);
  const pixels = paintedBy(canvas);
  let [x0, y0, x1, y1] = [canvas.width, canvas.height, -1, -1];
  pixels.forEach((colour, i) => {
    if (colour === null) return;
    const [x, y] = [i % canvas.width, Math.floor(i / canvas.width)];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  });
  const [w, h] = [(x1 - x0 + 1) / scale, (y1 - y0 + 1) / scale];
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0) throw new Error('not a whole-scale specimen');
  return hashBuffer({ w, h, pixels: Array.from({ length: w * h }, (_, i) => pixels[(y0 + Math.floor(i / w) * scale) * canvas.width + x0 + (i % w) * scale] ?? 0x1000000) });
}

/** The colours a kit label's letters are painted in: of the label given, or of every label inside what is given. */
export function labelInks(said: Element | null): number[] {
  return [...new Set([...said!.querySelectorAll<HTMLCanvasElement>(said!.matches('.kit-label') ? 'canvas' : '.kit-label canvas')].flatMap((canvas) => paintedBy(canvas).filter((colour): colour is number => colour !== null)))];
}

/** Every string a reader or the eye meets in an element, leaving out the parts marked as data. */
export function shownStrings(root: Element): Set<string> {
  const out = new Set<string>();
  const walker = document.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.nodeValue ?? '').trim();
    if (text && !n.parentElement!.closest('[data-l10n-skip]')) out.add(text);
  }
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.closest('[data-l10n-skip]')) continue;
    for (const a of LOCALIZED_ATTRIBUTES) { const v = el.getAttribute(a); if (v) out.add(v); }
  }
  return out;
}
