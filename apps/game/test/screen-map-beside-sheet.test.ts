// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOL as SOL_STAR } from './nav-support';
import { canvas, fire, key, keyboardFocus, rest, type Page } from './screen-map-support';
import { bootPage, pretendLayout, runFrames } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';
import { worldSweepBudget } from '../../../tests/support/budget';

/* The map beside an open sheet: it keeps to the room the stylesheet leaves it, its zoom fitted by the room's shorter
   side, and the player's zoom is theirs again when the sheet closes. A named improvement over the legacy game, whose
   sheets lie over its map. */

// A world-sweep file: it draws the map screen frame by frame, 80 frames to each rest. Its tests take the world-sweep budget.
worldSweepBudget();

recordCanvasPainting();
pretendLayout();
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

type Sight = Record<string, [x: number, y: number]>;
const openSheet = (): string | null => document.querySelector('.panel[aria-hidden="false"]')?.id.replace('panel-', '') ?? null;

/* jsdom lays nothing out, so the map's box is worked out here from the stylesheet's own rules for it: each rule of
   shell.css that ends `.map-area` short of the right edge, with the state it is written for. The rule of the Missions
   board stands in a media query for views of 1280 px and more; no view here is a wide one under that. */
const STYLESHEET = readFileSync(join(import.meta.dirname, '..', 'src', 'shell.css'), 'utf8');
const MAP_RULES = [...STYLESHEET.matchAll(/\[data-size-class="(\w+)"\]([^{}]*)\.map-area\s*\{\s*right:\s*([^;]+);/g)].map(([, sizeClass, state, right]) => ({
  sizeClass: sizeClass!, sheet: /#panel-(\w+)/.exec(state!)?.[1] ?? null, anySheet: state!.includes('body.panel-open'), card: state!.includes('[data-card="open"]'), pair: state!.includes('[data-pair]'),
  right: (width: number): number => new Function(`return ${right!.replace('var(--safe-right)', '0').replaceAll('calc', '').replace(/(\d+)px/g, '$1').replace(/(\d+)%/g, `(${width} * $1 / 100)`).replaceAll('min(', 'Math.min(')}`)() as number,
}));
/** The width the stylesheet gives the map in the page's state now: the rule that wins is the one written for the most. */
function mapWidth(width: number): number {
  const stage = document.querySelector<HTMLElement>('.stage');
  const [sheet, card, pair] = [openSheet(), stage?.dataset.card === 'open', stage?.dataset.pair !== undefined];
  const rules = MAP_RULES.filter((rule) => rule.sizeClass === document.documentElement.dataset.sizeClass && (rule.sheet === null ? !rule.anySheet || sheet !== null : rule.sheet === sheet) && (!rule.card || card) && (!rule.pair || pair))
    .sort((a, b) => (b.sheet === null ? 0 : 8) + Number(b.pair) * 4 + Number(b.anySheet) * 2 + Number(b.card) - ((a.sheet === null ? 0 : 8) + Number(a.pair) * 4 + Number(a.anySheet) * 2 + Number(a.card)));
  return rules.length > 0 ? width - rules[0]!.right(width) : width;
}

/** A page at Sol on a view of `width` by `height`, the map as wide as the stylesheet makes it. Motion is reduced, so
 *  every world keeps its place. */
async function pageOf(width: number, height: number): Promise<Page> {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('map-area') ? mapWidth(width) : width; } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  const page = await bootPage({ width, height });
  page.live.motionMode = 1;
  page.live.tutDone = true;
  rest(page);
  return page;
}
const press = (id: string): void => { document.querySelector<HTMLElement>(`.dock [data-screen="${id}"]`)!.click(); };
const room = (): number => canvas().parentElement!.clientWidth;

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
/** How many steps of the wheel out, over the middle of the map, until the game leaves the system. */
function stepsOut(page: Page, height: number): number {
  for (let step = 1; step <= 20; step++) {
    wheel(120, room() / 2, height / 2);
    rest(page);
    if (page.nav.nav.mode !== 'system') return step;
  }
  return Infinity;
}
/** The four views, the room the stylesheet leaves the map beside the Compendium on each, and the shorter side's ratio. */
const VIEWS = [[1280, 800, 460, 460 / 800], [1920, 1080, 1100, 1], [844, 390, 444, 1], [768, 1024, 368, 368 / 768]] as const;

describe('the map beside an open sheet', () => {
  it('at each view every world of Sol\'s opening view is in sight in the room beside a sheet, the Sun in its middle, the system as large as the room\'s shorter side makes it; closing gives the view back exactly', async () => {
    for (const [width, height, beside, ratio] of VIEWS) {
      const page = await pageOf(width, height);
      const before = await inSight(page);
      expect([room(), within(before, width, height)]).toEqual([width, true]);
      expect(names(before)).toEqual(expect.arrayContaining([...WORLDS, SUN]));
      for (const sheet of width < 1100 ? ['compendium', 'settings'] : ['compendium']) {
        press(sheet);
        expect([page.panels.openId(), room()]).toEqual([sheet, beside]);
        const fitted = await inSight(page);
        expect(names(fitted)).toEqual(names(before));
        expect(within(fitted, beside, height)).toBe(true);
        // By the shorter side's ratio and no more: where the sheet leaves the shorter side as it was, the system is the size it was.
        for (const world of ['Earth', 'Neptune']) expect(apart(fitted, world, SUN) / apart(before, world, SUN)).toBeCloseTo(ratio, 12);
        page.panels.close();
        expect([room(), await inSight(page)]).toEqual([width, before]);
      }
    }
  });

  it('beside a sheet the system is as many steps of the wheel from being left as without one: one step out leaves it at no view', async () => {
    for (const [width, height] of VIEWS) {
      const whole = stepsOut(await pageOf(width, height), height);
      const page = await pageOf(width, height);
      press('compendium');
      wheel(120, room() / 2, height / 2);
      rest(page);
      expect([width, page.nav.nav.mode]).toEqual([width, 'system']);
      expect([width, 1 + stepsOut(page, height)]).toEqual([width, whole]);
      expect(whole).toBeGreaterThan(1);
    }
  });

  it('on a wide view the map keeps to the room beside the Compendium and the Missions board; Settings and the Atlas leave it whole and change nothing; one sheet after another gives the view back all the same', async () => {
    const page = await pageOf(1280, 800);
    const before = await inSight(page);
    press('missions');
    const beside = await inSight(page);
    expect([room(), names(beside), within(beside, 520, 800)]).toEqual([520, names(before), true]);
    expect(apart(beside, 'Neptune', SUN) / apart(before, 'Neptune', SUN)).toBeCloseTo(520 / 800, 12);
    page.panels.close();
    expect(await inSight(page)).toEqual(before);
    // The stylesheet has no rule for the map beside the sheets of 440 px at the edge of a wide view.
    for (const sheet of ['settings', 'atlas']) {
      press(sheet);
      expect([page.panels.openId(), room(), await inSight(page)]).toEqual([sheet, 1280, before]);
    }
    // From one sheet straight to the next, and to a third: each is fitted from the player's own zoom, which comes back.
    press('compendium');
    const first = await inSight(page);
    press('missions');
    const second = await inSight(page);
    expect([within(first, 460, 800), within(second, 520, 800), names(second)]).toEqual([true, true, names(before)]);
    expect(apart(second, 'Neptune', SUN) / apart(first, 'Neptune', SUN)).toBeCloseTo(520 / 460, 12);
    press('compendium');
    expect(await inSight(page)).toEqual(first);
    page.panels.close();
    expect(await inSight(page)).toEqual(before);
  });

  it('on a wide view the Atlas opened beside a world\'s card narrows the map again: the system is fitted to that room, and the Atlas closing gives the view beside the card back', async () => {
    const page = await pageOf(1280, 800);
    await inSight(page);
    // The keyboard's mark is on Earth, the first of its stops: Enter opens the card, and the map keeps to the 900 px beside it.
    await keyboardFocus();
    runFrames(page);
    key(canvas(), 'Enter');
    const stage = document.querySelector<HTMLElement>('.stage')!;
    expect([stage.dataset.card, room()]).toEqual(['open', 900]);
    const carded = await inSight(page);
    expect(within(carded, 900, 800)).toBe(true);
    press('atlas');
    expect([page.panels.openId(), stage.dataset.card, stage.dataset.pair, room()]).toEqual(['atlas', 'open', 'atlas', 460]);
    const paired = await inSight(page);
    expect([names(paired), within(paired, 460, 800)]).toEqual([names(carded), true]);
    expect(apart(paired, 'Neptune', SUN) / apart(carded, 'Neptune', SUN)).toBeCloseTo(460 / 800, 12);
    page.panels.close();
    expect([stage.dataset.card, room(), await inSight(page)]).toEqual(['open', 900, carded]);
  });

  it('a zoom by hand while the sheet is open is the player\'s own: it is what remains when the sheet closes, and the sheet opened again is fitted from it', async () => {
    const page = await pageOf(768, 1024);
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
    // Seen on the whole map it is the whole map's zoom: the next sheet is fitted from it, and gives it back.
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

  it('a zoom by hand beside one sheet stands when the player goes straight to another: unchanged on the same room, fitted from its own room on another, and the hand\'s still when that one closes', async () => {
    const tablet = await pageOf(768, 1024);
    press('settings');
    wheel(-120, 184, 512);
    wheel(-120, 184, 512);
    const byHand = await inSight(tablet);
    for (const sheet of ['compendium', 'atlas', 'settings']) {
      press(sheet);
      expect([tablet.panels.openId(), room(), await inSight(tablet)]).toEqual([sheet, 368, byHand]);
    }
    tablet.panels.close();
    expect(apart(await inSight(tablet), 'Earth', SUN)).toBe(apart(byHand, 'Earth', SUN));

    // On a wide view the Missions board leaves a wider room than the Compendium: the hand's zoom grows with the room.
    const wide = await pageOf(1280, 800);
    press('compendium');
    wheel(-120, 230, 400);
    const narrow = await inSight(wide);
    press('missions');
    const broader = await inSight(wide);
    expect([room(), within(broader, 520, 800)]).toEqual([520, true]);
    expect(apart(broader, 'Earth', SUN) / apart(narrow, 'Earth', SUN)).toBeCloseTo(520 / 460, 12);
    wide.panels.close();
    expect(apart(await inSight(wide), 'Earth', SUN)).toBe(apart(broader, 'Earth', SUN));
  });

  it('a press on the map closes the sheet, which gives the zoom back: the drag that follows pans the view the player had', async () => {
    const page = await pageOf(768, 1024);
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

  it('a journey made while a sheet is open arrives fitted beside it, and at the zoom the whole view enters at once the sheet closes', async () => {
    const page = await pageOf(768, 1024);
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
