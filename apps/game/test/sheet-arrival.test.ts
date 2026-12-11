// @vitest-environment jsdom
// The interface sheet arriving after the game is on the screen (the interface pack is the last of the packs to load):
// what the chrome and the open panel drew from the placeholder sheet is drawn again from the new one, with the focus
// and the counts kept. (The Compendium's own proof is screen-compendium-sheet.test.ts.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iconOrStandIn, type InterfaceSheet } from '@cf/art-interface';
import type { Descriptor } from '@cf/domain-descriptors';
import { createMemoryBackend } from '@cf/persistence';
import { createSelectionCard, type CardPorts } from '../src/screens/selection-card';
import type { SurveyWorld } from '../src/world';
import { placeholderSheet, sheetColours, useSheet } from '../src/ui';
import { held, withCompendium } from './screen-compendium-support';
import { bootPage, pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });
afterEach(() => { useSheet(null); });

/** The sheet a pack brings: every colour another, and the icons the placeholder lacks drawn (as its gear). */
function packSheet(): { sheet: InterfaceSheet; old: Set<number>; fresh: Set<number> } {
  const from = placeholderSheet();
  const colours = from.palette.colours.map((colour) => colour ^ 0x030507);
  const [old, fresh] = [new Set(from.palette.colours), new Set(colours)];
  expect([...fresh].filter((colour) => old.has(colour))).toEqual([]);
  const icons = new Map([...from.icons, ...(['atlas', 'compendium', 'missions', 'rank'] as const).map((name) => [name, from.icons.get('settings')!] as const)]);
  return { sheet: { ...from, icons, palette: { ...from.palette, colours } }, old, fresh };
}
const app = (): HTMLElement => document.getElementById('app')!;
/** Every icon and every heading of the display face on the page still painted in a colour of the old sheet, named. */
function stale(old: Set<number>, fresh: Set<number>, least: number, within: Element = app()): string[] {
  const out: string[] = [];
  let seen = 0;
  for (const canvas of within.querySelectorAll<HTMLCanvasElement>('.icon > canvas, .sheet-title .display-text canvas')) {
    let painted: Array<number | null>;
    try { painted = paintedBy(canvas); } catch { continue; }
    const inks = painted.filter((colour): colour is number => colour !== null);
    if (inks.length === 0) continue;
    seen += 1;
    if (inks.some((colour) => old.has(colour)) || !inks.every((colour) => fresh.has(colour))) {
      const owner = canvas.closest('button, h2, .nameplate, .row, p') ?? canvas.parentElement!;
      out.push(`${(owner.getAttribute('data-screen') ?? owner.getAttribute('aria-label') ?? owner.textContent ?? '').trim().slice(0, 30)} in ${canvas.closest('.dock, .hud, .panel')?.className.split(' ')[0] ?? 'the page'}`);
    }
  }
  expect(seen).toBeGreaterThanOrEqual(least);
  return [...new Set(out)];
}
const dock = (id: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.dock [data-screen="${id}"]`)!;
const drawing = (canvas: HTMLCanvasElement): Array<number | null> => paintedBy(canvas);

describe('the interface sheet arrives after the game is on the screen', () => {
  it('the dock\'s icons and the nameplate\'s rank mark are the new sheet\'s own drawings, not the stand-in; each count and the focus stay', async () => {
    const page = await withCompendium({ codex: [held('Civet'), held('Frog')], closed: true });
    await settled();
    const { sheet, old, fresh } = packSheet();
    const standIn = (name: string, of: InterfaceSheet): Array<number | null> => Array.from(iconOrStandIn(of, name as never, { glyphs: [], icons: [], elements: [] }).pixels, (v) => (v === 0 ? null : sheetColours(of)[v]!));
    // Before: the placeholder has no atlas, compendium or missions icon, so the dock draws the stand-in for each.
    for (const id of ['atlas', 'compendium', 'missions']) expect([id, drawing(dock(id).querySelector('canvas')!)]).toEqual([id, standIn('missing', placeholderSheet())]);
    dock('compendium').focus();
    const buttons = ['atlas', 'compendium', 'settings', 'missions'].map(dock);
    useSheet(sheet);
    await settled();
    expect(stale(old, fresh, 5)).toEqual([]);
    for (const id of ['atlas', 'compendium', 'missions']) expect([id, drawing(dock(id).querySelector('canvas')!)]).toEqual([id, standIn(id, sheet)]);
    expect(drawing(document.querySelector<HTMLCanvasElement>('.hud .nameplate .icon canvas')!)).toEqual(standIn('rank', sheet));
    // The buttons are the ones they were (the focus with them), each with one icon and its count.
    expect([['atlas', 'compendium', 'settings', 'missions'].map(dock).every((button, i) => button === buttons[i]), document.activeElement === dock('compendium'), buttons.map((button) => button.querySelectorAll('.icon').length), dock('compendium').querySelector('.dock-count')!.textContent])
      .toEqual([true, true, [1, 1, 1, 1], '2']);
    expect(page.panels.openId()).toBeNull();
  });

  for (const id of ['settings', 'atlas', 'missions'] as const) {
    it(`${id} open: its title, its close control and every icon in it are drawn from the new sheet; the panel stays open and the focus where it was`, async () => {
      const page = await withCompendium({ codex: [held('Civet'), held('Frog')], closed: true });
      await settled();
      const { sheet, old, fresh } = packSheet();
      dock(id).click();
      await settled();
      // Settings with its Nameplate menu unfolded: the plate's mark and the locks of its colours are icons too.
      if (id === 'settings') { page.control('nameplate').click(); await settled(); }
      const close = document.querySelector<HTMLElement>(`#panel-${id} [data-pnx]`)!;
      close.focus();
      useSheet(sheet);
      await settled();
      expect(stale(old, fresh, 6)).toEqual([]);
      expect([page.panels.openId(), document.activeElement === close, close.querySelectorAll('.icon').length]).toEqual([id, true, 1]);
    });
  }

  it('the survey card open: its close mark, its folds\' arrows and its danger mark are drawn from the new sheet; the card stays open and the focus where it was', () => {
    document.body.innerHTML = '<div id="host"></div>';
    const host = document.getElementById('host')!;
    const world: SurveyWorld = { grounded: true, known: true, landed: false, biome: null, now: { weather: 'dust', season: null, time: 'day' }, life: { kind: 'undiscovered', total: 3 } };
    const ports: CardPorts = {
      facts: () => ({ atlas: null, world, discover: { label: 'Undiscovered', text: 'land to look', danger: 'hostile air', tip: '' }, rosterLine: null, cardExpand: 1 }),
      press: vi.fn(), fold: vi.fn(), locale: 'en',
    };
    const card = createSelectionCard(host, () => undefined, ports);
    const place: Descriptor = { title: 'Kepler-442 b', sub: 'Rocky world', planetSeed: 133, logId: 'w1', rows: [['Spectral class', 'Verdant', 'grade'], ['Gravity', '1.1 g', 'env'], ['Air', 'thin', 'env'], ['Mass', '2 Earths']] };
    card.show(place, null, null);
    const marks = (): string[] => [...card.el.querySelectorAll('.icon')].map((mark) => mark.closest('[data-survey-close]') !== null ? 'close' : mark.closest('.danger-words') !== null ? 'danger' : mark.closest('[data-fold]') !== null ? 'fold' : 'other');
    expect(new Set(marks())).toEqual(new Set(['close', 'danger', 'fold']));
    const before = marks();
    const close = card.el.querySelector<HTMLElement>('[data-survey-close]')!;
    close.focus();
    const { sheet, old, fresh } = packSheet();
    useSheet(sheet);
    expect(stale(old, fresh, before.length, host)).toEqual([]);
    expect([card.open, marks(), document.activeElement === card.el.querySelector('[data-survey-close]')]).toEqual([true, before, true]);
  });

  it('the notice of a held save: its warning mark is drawn from the new sheet; the notice is the one it was and the focus stays on its button', async () => {
    const inner = createMemoryBackend();
    const refuse = (): Promise<never> => Promise.reject(new Error('storage is unavailable'));
    await bootPage({ backend: { ...inner, get: refuse, keys: refuse } as typeof inner });
    await settled();
    const notice = document.querySelector<HTMLElement>('.notices .notice')!;
    const again = notice.querySelector<HTMLElement>('[data-notice-action="retry"]')!;
    again.focus();
    const { sheet, old, fresh } = packSheet();
    useSheet(sheet);
    await settled();
    expect(stale(old, fresh, 1, notice)).toEqual([]);
    expect([document.querySelector('.notices .notice') === notice, notice.querySelectorAll('.icon').length, document.activeElement === again]).toEqual([true, 1, true]);
  });
});
