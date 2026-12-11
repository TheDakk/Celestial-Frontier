// What the tests of the nameplate and of the objective chip share: a page on a stored expedition, and the strings a
// surface shows.
import { expect } from 'vitest';
import { createMemoryBackend, initializeFreshV5, type SaveStateV2 } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { LOCALIZED_ATTRIBUTES } from '../src/ui';
import { NOW, SOL_ROUTE, namedState } from './save-support';
import { bootPage } from './shell-support';

/** A page on a stored expedition, past its training unless `change` says otherwise. */
export async function withExpedition(change: (state: SaveStateV2) => void = () => {}, options: Parameters<typeof bootPage>[0] & { second?: boolean } = {}) {
  const backend = createMemoryBackend();
  const state = namedState('Vega');
  state.tutDone = true;
  change(state);
  state.savedView = (await bootPage()).nav.solRoute();
  expect((await initializeFreshV5(backend, { state, extensions: {} }, REGISTRY, NOW)).kind).toBe('initialized');
  if (options.second === true) await bootPage({ backend });
  const page = await bootPage({ ...options, backend });
  const pressed: Array<GameEvents['guidance:quest-log']> = [];
  page.env.bus.on('guidance:quest-log', (event) => { pressed.push(event); });
  return Object.assign(page, {
    pressed,
    plate: (): HTMLElement => document.querySelector<HTMLElement>('.hud .nameplate')!,
    chip: (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.hud [data-chip]'),
    set: <E extends HTMLElement = HTMLButtonElement>(key: string, value?: string): E =>
      page.panel().querySelector<E>(value === undefined ? `[data-set="${key}"]` : `[data-set="${key}"][data-value="${value}"]`)!,
    stored: async () => (await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state,
    /** Settings open, with its Nameplate rows unfolded. */
    customize(): void { page.openSettings(); page.control('nameplate').click(); },
  });
}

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
