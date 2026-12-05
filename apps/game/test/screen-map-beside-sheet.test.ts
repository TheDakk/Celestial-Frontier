// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOL as SOL_STAR } from './nav-support';
import { canvas, fire, key, keyboardFocus, rest, type Page } from './screen-map-support';
import { bootPage, pretendLayout, runFrames } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';
import { worldSweepBudget } from '../../../tests/support/budget';

/* The map beside an open sheet: what is in sight before the sheet opens is in sight beside it, and the player's zoom
   is theirs again when it closes. A named improvement over the legacy game, whose sheets lie over its map. */

// A world-sweep file: it draws the map screen frame by frame, 80 frames to each rest. Its tests take the world-sweep budget.
worldSweepBudget();

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

type Sight = Record<string, [x: number, y: number]>;
const openSheet = (): string | null => document.querySelector('.panel[aria-hidden="false"]')?.id.replace('panel-', '') ?? null;

/** A page at Sol on a view of `width` by `height`, laid out as the stylesheet lays it out: the map has the whole view,
 *  and beside each sheet of `beside` the width given there. Motion is reduced, so every world keeps its place. */
async function pageOf(width: number, height: number, beside: Record<string, number>): Promise<Page> {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('map-area') ? beside[openSheet() ?? ''] ?? width : width; } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  const page = await bootPage({ width, height });
  page.live.motionMode = 1;
  page.live.tutDone = true;
  rest(page);
  return page;
}
const press = (id: string): void => { document.querySelector<HTMLElement>(`.dock [data-screen="${id}"]`)!.click(); };

/** Every body the keyboard can step to, which are those in sight, and where the map marks each. */
async function inSight(page: Page): Promise<Sight> {
  rest(page);
  await keyboardFocus();
  runFrames(page);
  const mark = document.querySelector<HTMLElement>('.map-focus')!;
  const seen: Sight = {};
  for (let i = 0; i < 80; i++) {
    const name = mark.querySelector('span')!.textContent!;
    if (name in seen) break;
    seen[name] = [parseFloat(mark.style.left), parseFloat(mark.style.top)];
    key(canvas(), 'ArrowRight');
    runFrames(page);
  }
  return seen;
}
const names = (sight: Sight): string[] => Object.keys(sight).sort();
/** How far apart the map draws two bodies: it grows and shrinks with the zoom alone. */
const apart = (sight: Sight, a: string, b: string): number => Math.hypot(sight[a]![0] - sight[b]![0], sight[a]![1] - sight[b]![1]);
const WORLDS = ['Earth', 'Jupiter', 'Mars', 'Mercury', 'Neptune', 'Saturn', 'Uranus', 'Venus'];
const SUN = 'Sun (Sol)';
/** Every body of `sight` stands inside a map `width` wide, and its star in the middle of it. */
const within = (sight: Sight, width: number, height: number): boolean =>
  Object.values(sight).every(([x, y]) => x > 0 && x < width && y > 0 && y < height) && sight[SUN]![0] === width / 2 && sight[SUN]![1] === height / 2;
const wheel = (deltaY: number, x: number, y: number): void => { fire(canvas(), 'wheel', { deltaY, clientX: x, clientY: y }); };

describe('the map beside an open sheet', () => {
  it('on a tablet every world in sight before a sheet opens is in sight beside it, the Sun in the middle of the room that is left; closing gives the view back exactly', async () => {
    for (const [width, height, room] of [[768, 1024, 368], [844, 390, 444]] as const) {
      const page = await pageOf(width, height, { settings: room, atlas: room, compendium: room, missions: room });
      const before = await inSight(page);
      expect(names(before)).toEqual(expect.arrayContaining([...WORLDS, SUN]));
      expect(within(before, width, height)).toBe(true);
      for (const sheet of ['settings', 'compendium']) {
        press(sheet);
        expect(page.panels.openId()).toBe(sheet);
        const beside = await inSight(page);
        expect(names(beside)).toEqual(names(before));
        expect(within(beside, room, height)).toBe(true);
        // Nothing is drawn larger beside the sheet than it was without it.
        expect(apart(beside, 'Neptune', SUN)).toBeLessThan(apart(before, 'Neptune', SUN));
        page.panels.close();
        expect(await inSight(page)).toEqual(before);
      }
      // Fitted to the narrower room and no further: where the view's shorter side is the width, by the widths' ratio.
      if (width < height) {
        press('settings');
        expect(apart(await inSight(page), 'Neptune', SUN)).toBeCloseTo(apart(before, 'Neptune', SUN) * room / width, 9);
        page.panels.close();
      }
    }
  });

  it('on a wide view the map keeps to the room beside a broad sheet and is fitted to it; a sheet that leaves the map whole changes nothing; one sheet after another gives the view back all the same', async () => {
    const page = await pageOf(1280, 800, { compendium: 460, missions: 520 });
    const before = await inSight(page);
    expect(within(before, 1280, 800)).toBe(true);
    for (const [sheet, room] of [['compendium', 460], ['missions', 520]] as const) {
      press(sheet);
      const beside = await inSight(page);
      expect(names(beside)).toEqual(names(before));
      expect(within(beside, room, 800)).toBe(true);
      page.panels.close();
      expect(await inSight(page)).toEqual(before);
    }
    // Settings and the Atlas are 440 px at the edge of a wide view: the map is not narrowed, so it is not fitted.
    press('settings');
    expect(await inSight(page)).toEqual(before);
    // From one sheet straight to the next, and to a third: each is fitted from the player's own zoom, which comes back.
    press('compendium');
    const first = await inSight(page);
    press('missions');
    const second = await inSight(page);
    expect([within(first, 460, 800), within(second, 520, 800), names(second)]).toEqual([true, true, names(before)]);
    expect(apart(second, 'Neptune', SUN)).toBeGreaterThan(apart(first, 'Neptune', SUN));
    press('compendium');
    expect(await inSight(page)).toEqual(first);
    page.panels.close();
    expect(await inSight(page)).toEqual(before);
  });

  it('a zoom by hand while the sheet is open is the player\'s own: it is what remains when the sheet closes', async () => {
    const page = await pageOf(768, 1024, { settings: 368 });
    const before = await inSight(page);
    press('settings');
    const fitted = await inSight(page);
    // Two steps of the wheel in, about the Sun: the sheet stays open, for the wheel is no press.
    wheel(-120, 184, 512);
    wheel(-120, 184, 512);
    expect(page.panels.openId()).toBe('settings');
    const byHand = await inSight(page);
    expect(apart(byHand, 'Earth', SUN)).toBeCloseTo(apart(fitted, 'Earth', SUN) * 1.14 * 1.14, 9);
    page.panels.close();
    const after = await inSight(page);
    // The zoom is the hand's, neither the fitted one nor the one from before the sheet; the Sun is in the middle of the whole view.
    expect(apart(after, 'Earth', SUN)).toBe(apart(byHand, 'Earth', SUN));
    expect(apart(after, 'Earth', SUN)).not.toBeCloseTo(apart(before, 'Earth', SUN), 3);
    expect(after[SUN]).toEqual([384, 512]);
    // The next sheet is fitted from that zoom, and gives that zoom back.
    press('settings');
    expect(apart(await inSight(page), 'Earth', SUN)).toBeCloseTo(apart(after, 'Earth', SUN) * 368 / 768, 9);
    page.panels.close();
    expect(await inSight(page)).toEqual(after);
    // The keyboard's zoom is a hand's too: plus, with the map's mark on a world, and the zoom stays when the sheet closes.
    press('settings');
    await inSight(page);
    key(canvas(), '+');
    const byKey = await inSight(page);
    expect(apart(byKey, 'Earth', SUN)).toBeGreaterThan(apart(after, 'Earth', SUN) * 368 / 768 * 1.05);
    page.panels.close();
    expect(apart(await inSight(page), 'Earth', SUN)).toBe(apart(byKey, 'Earth', SUN));
  });

  it('a press on the map closes the sheet, which gives the zoom back: the drag that follows pans the view the player had', async () => {
    const page = await pageOf(768, 1024, { settings: 368 });
    const before = await inSight(page);
    press('settings');
    fire(canvas(), 'pointerdown', { pointerId: 1, clientX: 100, clientY: 700, pointerType: 'mouse' });
    expect(page.panels.openId()).toBeNull();
    fire(document, 'pointermove', { pointerId: 1, clientX: 140, clientY: 730, pointerType: 'mouse' });
    fire(document, 'pointerup', { pointerId: 1, clientX: 140, clientY: 730, pointerType: 'mouse' });
    const after = await inSight(page);
    // Every world 40 px to the right and 30 px down of where it was before the sheet: the same zoom, panned.
    for (const name of WORLDS) expect([after[name]![0] - before[name]![0], after[name]![1] - before[name]![1]].map((d) => Math.round(d * 1e6) / 1e6)).toEqual([40, 30]);
  });

  it('the fitted zoom is never one that leaves the system: after a zoom out by hand a sheet opens, and a step of the wheel in stays in the system', async () => {
    const page = await pageOf(1280, 800, { compendium: 460 });
    for (let i = 0; i < 3; i++) wheel(120, 640, 400);
    const before = await inSight(page);
    expect(page.nav.nav.mode).toBe('system');
    press('compendium');
    const beside = await inSight(page);
    // As far as the map's own zoom allows: the worlds are drawn smaller, by less than the room is narrower.
    expect(apart(beside, 'Earth', SUN) / apart(before, 'Earth', SUN)).toBeGreaterThan(460 / 1280);
    expect(apart(beside, 'Earth', SUN)).toBeLessThan(apart(before, 'Earth', SUN));
    page.panels.close();
    expect(await inSight(page)).toEqual(before);
    press('compendium');
    wheel(-120, 230, 400);
    rest(page);
    expect(page.nav.nav.mode).toBe('system');
  });

  it('a journey made while a sheet is open arrives fitted beside it, and at the zoom the whole view enters at once the sheet closes', async () => {
    const page = await pageOf(768, 1024, { settings: 368 });
    const before = await inSight(page);
    press('settings');
    const fitted = await inSight(page);
    page.panels.close();
    // The player's own zoom, nearer than a system is entered at: it is not what a journey arrives at.
    wheel(-120, 384, 512);
    wheel(-120, 384, 512);
    expect(apart(await inSight(page), 'Earth', SUN)).toBeGreaterThan(apart(before, 'Earth', SUN) * 1.2);
    press('settings');
    // Out to the galaxy and into Sol again, as the Atlas travels: the sheet is open all the while.
    page.nav.ascend();
    expect(page.nav.enterSystem(SOL_STAR).ok).toBe(true);
    expect([page.nav.nav.mode, page.panels.openId()]).toEqual(['system', 'settings']);
    const arrived = await inSight(page);
    expect([names(arrived), within(arrived, 368, 1024)]).toEqual([names(before), true]);
    expect(apart(arrived, 'Neptune', SUN)).toBeCloseTo(apart(fitted, 'Neptune', SUN), 9);
    page.panels.close();
    // As a system is entered with no sheet open: the view the page booted into.
    const after = await inSight(page);
    expect(names(after)).toEqual(names(before));
    for (const name of names(before)) for (const axis of [0, 1] as const) expect(after[name]![axis]).toBeCloseTo(before[name]![axis], 9);
  });
});
