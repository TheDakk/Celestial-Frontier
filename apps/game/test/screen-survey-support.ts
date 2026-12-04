// What the tests of the survey card share: a page with a world's card open, and the card's controls.
import { expect } from 'vitest';
import { createMemoryBackend, initializeFreshV5 } from '@cf/persistence';
import type { GameEvents } from '../src/events';
import { REGISTRY, bootSave } from '../src/save/index';
import { NOW, SOL_ROUTE, namedState } from './save-support';
import { canvas, card, cardTitle, key, rest, type Page } from './screen-map-support';
import { bootPage, runFrames, settled } from './shell-support';

export const READ_ONLY = 'Read-only expeditionInspection remains available, but this action cannot change the expedition until save authority is restored.';
export const stored = async (page: Page) => (await bootSave({ backend: page.backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state;
export const control = (act: string): HTMLButtonElement => card().querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
export const foldHead = (id: string): HTMLButtonElement => card().querySelector<HTMLButtonElement>(`[data-fold="${id}"]`)!;
export const row = (name: string): string | null => card().querySelector<HTMLElement>(`.survey-row[data-row="${name}"]`)?.textContent ?? null;

/** A page in the Sol system with the card of the named world open, by the keyboard as a player may. */
export async function withCard(world: string, options: Parameters<typeof bootPage>[0] = {}) {
  const page = await bootPage({ width: 800, height: 600, ...options });
  rest(page);
  const events = { added: [] as Array<GameEvents['atlas:add']>, surveyed: [] as Array<GameEvents['survey:done']>, arrived: [] as Array<GameEvents['landing:arrived']> };
  page.env.bus.on('atlas:add', (event) => { events.added.push(event); });
  page.env.bus.on('survey:done', (event) => { events.surveyed.push(event); });
  page.env.bus.on('landing:arrived', (event) => { events.arrived.push(event); });
  canvas().focus();
  const held = (): string => document.querySelector('.map-focus span')?.textContent ?? '';
  for (let i = 0; i < 40 && held() !== world; i++) { key(canvas(), 'ArrowRight'); runFrames(page, 1); }
  key(canvas(), 'Enter');
  await settled();
  expect(cardTitle()).toBe(world);
  return Object.assign(page, events);
}

/** A stored expedition past its training, in the Sol system; `extensions` may seed its session, `change` its state. */
export async function pastTraining(extensions: Parameters<typeof initializeFreshV5>[1]['extensions'] = {}, change: (state: ReturnType<typeof namedState>) => void = () => {}) {
  const backend = createMemoryBackend();
  const past = namedState('Vega');
  past.tutDone = true;
  change(past);
  past.savedView = (await bootPage()).nav.solRoute();
  expect((await initializeFreshV5(backend, { state: past, extensions }, REGISTRY, NOW)).kind).toBe('initialized');
  return backend;
}
