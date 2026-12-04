// What the tests of the Missions screen share: the whole app on a stored expedition past its training, with
// companions held and worlds landed on, the Missions panel open, and a player's hands on it.
import { expect } from 'vitest';
import { SCENE_OWNERSHIP_ADDRESS_RESOLVER } from '@cf/domain-acquisition';
import { createSessionRNG } from '@cf/domain-sessionrng';
import {
  createMemoryBackend, encodeWorldIdentityExtensionWrites, prepareF4AuthorityUpdate, readArc4Ownership, readArc5MissionsV1, readWorldIdentity,
  recordCanonicalWorldLanding, setCanonicalWorldName,
  type CodexEntry, type SaveStateV2, type StorageBackend, type V5ExtensionWrite,
} from '@cf/persistence';
import type { CanonicalCF1WorldAddress } from '@cf/scene';
import { REGISTRY, bootSave } from '../src/save/index';
import { LOCALIZED_ATTRIBUTES } from '../src/ui';
import { EARTH } from './capture-support';
import { heldPage, plant } from './care-support';
import { NOW, SOL_ROUTE, seedCurrentSave } from './save-support';
import { bootPage, settled } from './shell-support';

export const MINUTE = 60_000;
export const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';

export interface MissionsPageOptions {
  readonly backend?: StorageBackend;
  /** The pages the expedition holds; the Platypus and the Civet unless told. */
  readonly held?: ReadonlyArray<[string, CodexEntry]>;
  /** The worlds landed on, each under the explorer's name for it (null: none); Earth, named Earth, unless told. */
  readonly landed?: ReadonlyArray<readonly [CanonicalCF1WorldAddress, string | null]>;
  readonly sessionSeed?: number;
  readonly change?: (state: SaveStateV2) => void;
  readonly search?: string;
  readonly width?: number;
  readonly height?: number;
  /** Leaves the panel closed. */
  readonly closed?: boolean;
}

/** What an element says to the eye and to a reader: its words, with each icon as the word a reader hears. */
export function spoken(el: Element | null): string | null {
  if (el === null) return null;
  let out = '';
  const walk = (node: Node): void => {
    if (node.nodeType === 3) { out += node.nodeValue ?? ''; return; }
    if (node instanceof Element && node.getAttribute('role') === 'img') { out += node.getAttribute('aria-label') ?? ''; return; }
    node.childNodes.forEach(walk);
  };
  walk(el);
  return out;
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

let behind = 0;

/** From here on, storage answers each receipt with a witness that is not the action's own, on both paths of the
 *  save an action can take: what was stored is then not what the action staged. */
export function answerAnotherWitnessAlways(page: { loop: { settle: (...args: never[]) => unknown } }): void {
  const loop = page.loop as unknown as { settle: (kind: string, commit: (runtime: Record<string, unknown>, durable: unknown) => unknown) => unknown };
  const settle = loop.settle.bind(loop);
  const lying = (run: (input: unknown) => Promise<{ kind: string; receipt?: Record<string, unknown> }>) => async (input: unknown) => {
    const answer = await run(input);
    return answer.kind === 'committed' ? { ...answer, receipt: { ...answer.receipt, witness: 'another witness' } } : answer;
  };
  loop.settle = (kind, commit) => settle(kind, (runtime, durable) => commit(Object.create(runtime, {
    commitAction: { value: lying((runtime['commitAction'] as (input: unknown) => Promise<{ kind: string }>).bind(runtime)) },
    commitMultiOutcome: { value: lying((runtime['commitMultiOutcome'] as (input: unknown) => Promise<{ kind: string }>).bind(runtime)) },
  }) as Record<string, unknown>, durable));
}

/** A page on a stored expedition with companions and landed worlds, the Missions panel open. */
export async function missionsPage(options: MissionsPageOptions = {}) {
  const backend = options.backend ?? createMemoryBackend();
  if (options.backend === undefined) {
    const extensions = options.sessionSeed === undefined ? {} : prepareF4AuthorityUpdate({}, { activePlayMs: 0 }, createSessionRNG(options.sessionSeed).state()).extensions;
    await seedCurrentSave(backend, 'Vega', extensions, (state) => {
      state.tutDone = true;
      state.codex = [...(options.held ?? [heldPage(11), heldPage(12)])];
      options.change?.(state);
    });
  }
  const page = await bootPage({ backend, search: options.search ?? '', ...(options.width === undefined ? {} : { width: options.width, height: options.height ?? 800 }) });
  const landed = options.backend !== undefined ? [] : options.landed ?? [[EARTH, 'Earth'] as const];
  if (landed.length > 0) {
    const identity = readWorldIdentity(page.runtime.extensions);
    if (identity.kind !== 'loaded') throw new Error(`world identity was ${identity.kind}`);
    let worlds = identity.state;
    for (const [address, name] of landed) {
      if (name !== null) worlds = setCanonicalWorldName(worlds, address, name).state;
      worlds = recordCanonicalWorldLanding(worlds, address, page.runtime.extensions).state;
    }
    await plant(page, encodeWorldIdentityExtensionWrites(worlds));
  }
  const dock = (): HTMLElement => document.querySelector<HTMLElement>('.dock [data-screen="missions"]')!;
  if (options.closed !== true) dock().click();
  const body = (): HTMLElement => document.querySelector<HTMLElement>('#panel-missions .panel-body')!;
  const q = <E extends HTMLElement = HTMLButtonElement>(selector: string): E => body().querySelector<E>(selector)!;
  const picker = (name: string): HTMLSelectElement => q<HTMLSelectElement>(`select[data-pick="${name}"]`);
  const ownership = () => {
    const read = readArc4Ownership(page.runtime.extensions, SCENE_OWNERSHIP_ADDRESS_RESOLVER);
    if (read.kind !== 'loaded') throw new Error(`ownership was ${read.kind}`);
    return read.state;
  };
  return Object.assign(page, {
    dock, body, q, picker, ownership,
    /** The carrier's id of the creature whose Compendium page has this id. */
    creatureId: (speciesId: string): string => ownership().creatures.find((row) => `s${String(row.genome.seed)}` === speciesId)!.creatureId,
    /** Chooses the option of a picker that reads `label`, as a player does. */
    choose(name: string, label: string): void {
      const select = picker(name);
      const option = [...select.options].find((one) => one.textContent === label);
      if (option === undefined) throw new Error(`the ${name} picker has no ${label}`);
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
    options: (name: string): string[] => [...picker(name).options].map((one) => one.textContent ?? ''),
    chosen: (name: string): string => picker(name).selectedOptions[0]?.textContent ?? '',
    send: (): HTMLButtonElement => q('[data-send]'),
    claim: (index = 0): HTMLButtonElement => body().querySelectorAll<HTMLButtonElement>('[data-claim]')[index]!,
    recall: (index = 0): HTMLButtonElement => body().querySelectorAll<HTMLButtonElement>('[data-recall]')[index]!,
    slots: (): string | null => body().querySelector('.mission-slots')?.textContent ?? null,
    rows: (): string[] => [...body().querySelectorAll('.mission-line')].map((row) => row.textContent ?? ''),
    disclosure: (): string | null => body().querySelector('.mission-disclosure')?.textContent ?? null,
    sendWhy: (): string | null => body().querySelector('[data-send-why]')?.textContent ?? null,
    claimWhy: (): string[] => [...body().querySelectorAll('[data-claim-why]')].map((why) => why.textContent ?? ''),
    message: (): string | null => spoken(body().querySelector('[data-mission-message]')),
    chronicle: (): string[] => [...body().querySelectorAll('.mission-log')].map((row) => spoken(row)!),
    /** Closes the panel and opens it again: the board is drawn when it is shown. */
    reopen(): void { dock().click(); dock().click(); },
    /** Plays on for this long: the clock of active play moves, and nothing else. */
    play(ms: number): void { page.time.advance(ms); },
    /** The page's heartbeat, which stores a checkpoint when one is due. */
    async beat(): Promise<void> { page.timers[0]!.run(); await settled(); },
    /** What storage holds, read by a boot of its own. */
    async stored() {
      const boot = await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE });
      const missions = readArc5MissionsV1(boot.extensions);
      if (missions.kind !== 'loaded') throw new Error(`the stored mission record was ${missions.reason}`);
      return { state: boot.state, extensions: boot.extensions, missions: missions.state, hold: new Map(boot.state.cargo) };
    },
    receipts: async (): Promise<number> => (await backend.keys('receipts')).length,
    /** Stores carrier rows and a change behind the page's back: the save moves on and the board on screen does not. */
    async behind(writes: readonly V5ExtensionWrite[], change: (draft: SaveStateV2) => void = () => undefined): Promise<void> {
      const outcome = await page.runtime.commitAction({
        state: page.runtime.checkpointParent()!, operation: `test.behind:${behind++}`, receiptKind: 'test-behind-v1', codecNow: NOW,
        derive: ({ draft }) => { change(draft); return { state: draft, extensionWrites: writes, witness: 'test-behind' }; },
      });
      expect(outcome.kind).toBe('committed');
    },
  });
}
export type MissionsPage = Awaited<ReturnType<typeof missionsPage>>;
