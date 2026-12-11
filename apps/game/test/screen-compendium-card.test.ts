// @vitest-environment jsdom
// The specimen card of the Compendium on the whole app: opening it, what it shows, its fold, the way back to a
// species' world, and its picture. LEGACY celestial-frontier.html, v1.8.9: `showReveal` 15013-15166, the fold
// 15171-15179, the list's way back 15337-15347, `speciesDetails` 14947-14966, `creatureCondition` 18886-18892.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { battleStats } from '@cf/domain-combatcore';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { EARTH_PLACE, READ_ONLY, farBeast, held, labelInks, nativeHash, shownStrings, withCompendium } from './screen-compendium-support';
import { answerAnotherWitness, pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(400, 4000);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const civet = (creature: Record<string, unknown> = {}) => held('Civet', creature, { where: { ...EARTH_PLACE } });
/** The Compendium open on these pages, sifted to fauna so every row is shown, with the card of `name` opened. */
async function withCard(name: string, options: Parameters<typeof withCompendium>[0] = {}) {
  const page = await withCompendium(options);
  page.q('[data-ck="Fauna"]').click();
  page.row(name).focus();
  page.row(name).click();
  await settled();
  return page;
}
const key = (target: EventTarget, name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const text = (root: Element | null, selector: string): string => root!.querySelector(selector)!.textContent!.replace(/\s+/g, ' ').trim();

describe('the specimen card', () => {
  it('a row pressed opens its card, says so, and the page is seen from then on: stored through a receipt, once', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')] });
    page.q('[data-ck="Fauna"]').click();
    expect(page.row('Civet').querySelector('.codex-new')).not.toBeNull();
    const before = await page.receipts();
    page.row('Civet').click();
    await settled();
    const id = civet()[0];
    expect([page.card()!.dataset.id, text(page.card(), '[data-sel="codex-name"]'), page.specimens, page.q<HTMLElement>('.codex').dataset.view]).toEqual([id, 'Civet', [{ id }], 'detail']);
    expect([(await page.stored()).seenSp, await page.receipts() - before, page.committed.map((event) => event.kind)]).toEqual([[id], 1, ['compendium-seen']]);
    expect([page.row('Civet').querySelector('.codex-new'), page.row('Frog').querySelector('.codex-new') !== null, page.row('Civet').getAttribute('aria-current')]).toEqual([null, true, 'true']);
    // Opened again, nothing is written.
    page.q('[data-codex="back"]').click();
    page.row('Civet').click();
    await settled();
    expect([await page.receipts() - before, page.specimens.length]).toEqual([1, 2]);
  });

  it('shows the name in its rarity, the realm and the world, the five stats and Power, and what it stands with', async () => {
    const page = await withCard('Civet', { codex: [civet()] });
    const card = page.card()!;
    const stats = battleStats({ ...civet()[1].g });
    // The name, on the window's plate, is lettered in its rarity's colour: Notable teal, rgb(53, 201, 181).
    expect([text(card, '[data-sel="codex-origin"]'), labelInks(card.querySelector('[data-sel="codex-name"]'))]).toEqual(['Notable · Subterranean Life · Earth', [0x35c9b5]]);
    expect([...card.querySelectorAll<HTMLElement>('.codex-stat')].map((row) => [row.querySelector('.codex-stat-name')!.textContent, row.querySelector('.codex-stat-value')!.textContent]))
      .toEqual([['Vitality', String(stats.vit)], ['Ferocity', String(stats.fer)], ['Resilience', String(stats.res)], ['Agility', String(stats.agi)], ['Instinct', String(stats.ins)], ['Power', String(stats.total)]]);
    // A bar is the stat against 110, Power the total against 420 (LEGACY 15110-15115).
    // Its track is 100 art pixels: the bar fills a whole number of them (none of these is full or empty).
    expect([...card.querySelectorAll<HTMLElement>('.codex-stat .codex-bar i')].map((fill) => fill.style.width))
      .toEqual([...[stats.vit, stats.fer, stats.res, stats.agi, stats.ins].map((value) => `calc(${Math.round(value / 110 * 100)} * var(--kit-px))`), `calc(${Math.round(stats.total / 420 * 100)} * var(--kit-px))`]);
    expect(text(card, '[data-sel="codex-condition"]')).toBe(`${stats.vit * 3} HP in battle · Condition: Healthy — friendly duels are sport, but conquest leaves scars — a fallen wild champion is lost forever; a bred one crawls home Critical.`);
    // A beast of no experience is of level 0, with one innate art awake and the least of a bar (LEGACY 15126-15137).
    expect(text(card, '[data-sel="codex-level"] p')).toBe(`${stats.cls} · Level 0 — innate arts, always on (1 of 3 awake)`);
    expect([card.querySelector<HTMLElement>('.codex-xp i')!.style.width, text(card, '[data-sel="codex-level"] .sub')])
      .toEqual(['2%', 'XP 0 — care and challenge feed it: first tastes, unions and new lineages · duels +8 · conquests +20 · guardians +60']);
  });

  it('the card is titled as the legacy card: "Compendium specimen", or "Hybrid specimen" for a bred creature (LEGACY 15021); Power and the condition wear their colours', async () => {
    const hybrid = held('Platypus', { parents: [1, 2], gen: 2, hurt: 0.4 }, { where: { ...EARTH_PLACE } });
    const page = await withCard('Civet', { codex: [civet(), hybrid] });
    expect([text(page.card(), '[data-sel="codex-title"]'), page.card()!.firstElementChild!.getAttribute('data-sel')]).toEqual(['Compendium specimen', 'codex-title']);
    // Power's word in the rarity's colour (LEGACY 15114); Healthy green, Injured orange (18888-18890).
    expect([labelInks(page.card()!.querySelector('[data-stat="Power"] .codex-stat-name')), page.card()!.querySelector<HTMLElement>('[data-condition]')!.style.color]).toEqual([[0x35c9b5], 'rgb(127, 230, 160)']);
    page.q('[data-codex="back"]').click();
    page.row('Platypus').click();
    expect([text(page.card(), '[data-sel="codex-title"]'), text(page.card(), '[data-sel="codex-origin"]'), page.card()!.querySelector<HTMLElement>('[data-condition]')!.style.color]).toEqual(['Hybrid specimen', 'Uncommon · Hybrid · generation 2', 'rgb(255, 138, 114)']);
    // A hybrid has no way back, though its page holds a world (LEGACY 15255-15260).
    await settled();
    expect([(await page.stored()).codex[1]![1].where !== null, page.body().querySelector('[data-codex="travel"]')]).toEqual([true, null]);
  });

  it('an extremophile says so on a line that never folds, after the Field notes (LEGACY 15074-15077, 2436-2451)', async () => {
    const beast = farBeast(11);
    const page = await withCard(beast[1].name, { codex: [[beast[0], { ...beast[1], g: { ...beast[1].g, x: 1 } }], civet()] });
    const line = page.card()!.querySelector<HTMLElement>('[data-sel="codex-extremophile"]')!;
    expect([line.textContent, page.q<HTMLElement>('#codex-notes').hidden, line.previousElementSibling === page.q<HTMLElement>('#codex-notes')]).toEqual(['⟁ Extremophile — alive where nothing should survive', true, true]);
    page.q('[data-codex="back"]').click();
    page.row('Civet').click();
    expect(page.card()!.querySelector('[data-sel="codex-extremophile"]')).toBeNull();
  });

  it('where the card stands beside the list, on a wide view, Escape leaves the card where it is: from the list it goes to the gallery, and from the gallery it closes the Compendium at once', async () => {
    pretendSize(900, 4000);
    try {
      const page = await withCard('Civet', { codex: [civet(), held('Frog')], width: 1280 });
      expect(document.getElementById('panel-compendium')!.dataset.panelW).toBe('broad');
      // The card was opened from the list: the list gives way to the gallery it was opened from, the card stays.
      const first = key(page.q('[data-codex="notes"]'), 'Escape');
      expect([first.defaultPrevented, page.panels.openId(), page.q<HTMLElement>('.codex').dataset.pane, page.card() !== null]).toEqual([true, 'compendium', 'gallery', true]);
      const escape = key(page.q('[data-codex="notes"]'), 'Escape');
      expect([escape.defaultPrevented, page.panels.openId()]).toEqual([false, null]);
    } finally { pretendSize(400, 4000); }
  });

  it('back to the list from a card opened with no row in hand, the first of the list has the focus', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')] });
    page.q('[data-ck="Fauna"]').click();
    (document.activeElement as HTMLElement).blur();
    page.row('Civet').click();
    await settled();
    page.q('[data-codex="back"]').click();
    expect(document.activeElement).toBe(page.q('.codex-rows button'));
  });

  it('a wounded beast says how badly, and a levelled one its level: level and wounds are the creature\'s own', async () => {
    // 60 experience is level 3 (54 to 95): two arts awake, 6 of 42 through the level. 486 is the last level.
    const page = await withCard('Civet', { codex: [civet({ hurt: 0.23, xp: 60 }), held('Frog', { xp: 486, hurt: 0.7 })] });
    // The stats are the creature's as it stands now, its experience and its wound included.
    const stats = battleStats({ ...civet({ hurt: 0.23, xp: 60 })[1].g });
    expect(text(page.card(), '[data-sel="codex-condition"]')).toBe(`${stats.vit * 3} HP in battle · Condition: Bruised — wounded (23% hurt) and fighting below its strength. Feed it flora it loves to mend.`);
    expect([text(page.card(), '[data-sel="codex-level"] p').endsWith(' · Level 3 — innate arts, always on (2 of 3 awake)'), page.card()!.querySelector<HTMLElement>('.codex-xp i')!.style.width, text(page.card(), '[data-sel="codex-level"] .sub').startsWith('XP 60 — ')])
      .toEqual([true, '14%', true]);
    page.q('[data-codex="back"]').click();
    page.row('Frog').click();
    expect([text(page.card(), '[data-sel="codex-level"] p').endsWith(' · Level 9 · MAX — innate arts, always on (3 of 3 awake)'), page.card()!.querySelector<HTMLElement>('.codex-xp i')!.style.width, page.card()!.querySelector('[data-condition]')!.textContent])
      .toEqual([true, '100%', 'Critical']);
  });

  it('the Field notes fold shows a beast\'s nine rows and the Civet\'s glow, stays as it was left, and its bit is stored (LEGACY 14947-14966, 15171-15179)', async () => {
    const page = await withCard('Civet', { codex: [civet()] });
    const head = page.q('[data-codex="notes"]');
    expect([head.getAttribute('aria-expanded'), head.title, text(head, '.fold-key'), text(head, '.fold-digest').includes(' · '), page.q<HTMLElement>('#codex-notes').hidden])
      .toEqual(['false', 'The full field notes — anatomy, behavior, habitat and lineage', 'Field notes', true, true]);
    head.focus();
    head.click();
    expect([page.q('[data-codex="notes"]').getAttribute('aria-expanded'), document.activeElement === page.q('[data-codex="notes"]'), page.q<HTMLElement>('#codex-notes').hidden]).toEqual(['true', true, false]);
    expect([...page.body().querySelectorAll<HTMLElement>('#codex-notes [data-note]')].map((row) => row.dataset.note))
      .toEqual(['Size', 'Diet', 'Behavior', 'Habitat', 'Temperament', 'Senses', 'Reproduction', 'Lifespan', 'Metabolism', 'Glow']);
    expect(page.q<HTMLElement>('#codex-notes .codex-notes-text').textContent!.length).toBeGreaterThan(10);
    await page.loop.flush();
    expect([(await page.stored()).cardExpand & 4, page.live.cardExpand & 4]).toEqual([4, 4]);
    // The fold is the save's: another card opens with it as it was left.
    page.q('[data-codex="notes"]').click();
    await page.loop.flush();
    expect((await page.stored()).cardExpand & 4).toBe(0);
  });

  it('a page that cannot store the expedition still opens every card; it refuses the fold with the read-only words and marks nothing seen', async () => {
    const page = await withCard('Civet', { codex: [civet()], second: true });
    expect([page.card()!.dataset.id === civet()[0], page.chrome.toast.textContent, (await page.stored()).seenSp]).toEqual([true, '', []]);
    // A look is no press that was refused: nothing is asked of the save at all.
    expect(page.refused).toEqual([]);
    page.q('[data-codex="notes"]').click();
    await page.loop.flush();
    expect([page.chrome.toast.textContent, page.live.cardExpand, page.q('[data-codex="notes"]').getAttribute('aria-expanded')]).toEqual([READ_ONLY, 0, 'false']);
  });

  it('a seen mark stored otherwise than it was staged stops the page: it writes no more, says so and reloads', async () => {
    const page = await withCompendium({ codex: [civet()] });
    answerAnotherWitness(page);
    page.q('[data-ck="Fauna"]').click();
    page.row('Civet').click();
    await settled();
    expect([page.loop.status, page.loop.mayWrite(), page.reloads]).toEqual(['reload-required', false, 1]);
  });

  it('the world a species came from is the way back: the Compendium closes, the ship goes there, and the game says so (LEGACY 15337-15347)', async () => {
    const page = await withCard('Civet', { codex: [civet(), held('Frog')] });
    page.nav.ascend();
    expect(page.nav.nav.mode).toBe('galaxy');
    const travel = page.q('[data-codex="travel"]');
    expect([travel.textContent, travel.getAttribute('aria-label'), travel.title]).toEqual(['Earth', 'Travel to Earth', 'Travel to Earth']);
    travel.click();
    expect([page.panels.openId(), page.nav.nav.mode, page.chrome.toast.textContent]).toEqual([null, 'system', 'Course PlottedReturning to Earth — where you first catalogued Civet.']);
    // A species with no world to go back to offers none.
    const other = await withCard('Frog', { codex: [civet(), held('Frog')] });
    expect(other.body().querySelector('[data-codex="travel"]')).toBeNull();
  });

  it('where the card stands in place of the list, Escape and the way back return to the list and the row pressed; the next Escape closes the Compendium', async () => {
    const page = await withCard('Civet', { codex: [civet(), held('Frog')] });
    expect([document.activeElement === page.q('[data-codex="back"]'), text(page.body(), '[data-codex="back"]')]).toEqual([true, 'Compendium']);
    const escape = key(page.q('[data-codex="back"]'), 'Escape');
    expect([escape.defaultPrevented, page.panels.openId(), page.card(), page.q<HTMLElement>('.codex').dataset.view, document.activeElement === page.row('Civet')]).toEqual([true, 'compendium', null, 'list', true]);
    // The sifting is as it was left.
    expect(page.q('[data-ck="Fauna"]').getAttribute('aria-pressed')).toBe('true');
    key(document, 'Escape');
    expect(page.panels.openId()).toBeNull();
  });

  it('the same creature\'s picture in the list and the detail has the same hash', async () => {
    const page = await withCard('Civet', { codex: [civet(), held('Frog')] });
    // Each is drawn by the specimen rule in a room of its own, at its own whole scale: taken back to one pixel an art pixel, they are one picture.
    const inList = page.row('Civet').querySelector<HTMLCanvasElement>('canvas.codex-thumb')!;
    const onCard = page.card()!.querySelector<HTMLCanvasElement>('.codex-portrait canvas.specimen-art')!;
    expect(inList).not.toBe(onCard);
    expect([nativeHash(onCard), onCard.width > 0 && onCard.height > 0]).toEqual([nativeHash(inList), true]);
    // It is the creature drawn from the loaded parts pack, in more colours than the two of a marked tile.
    expect(new Set(paintedBy(onCard)).size).toBeGreaterThan(3);
    // The instrument tells two creatures apart: the Frog's picture is another.
    expect(nativeHash(page.row('Frog').querySelector<HTMLCanvasElement>('canvas.codex-thumb')!)).not.toBe(nativeHash(inList));
  });

  it('every string the card shows is in its catalogue, and another locale rewrites each; the species\' own words are data', async () => {
    const codex = [civet({ hurt: 0.23, xp: 486 }), held('Frog')];
    const seen = new Set<string>();
    for (const name of ['Civet', 'Frog']) {
      const page = await withCard(name, { codex, change: (state) => { state.cardExpand = 4; } });
      for (const words of shownStrings(page.body().querySelector('.codex-detail')!)) seen.add(words);
    }
    expect([...seen].filter((words) => !COMPENDIUM_CATALOG.strings.includes(words)).sort()).toEqual([]);
    for (const words of ['Course Plotted', 'Returning to', '— where you first catalogued', 'Travel to']) expect(COMPENDIUM_CATALOG.strings, words).toContain(words);
    const pseudo = await withCard('Civet', { codex, change: (state) => { state.cardExpand = 4; }, search: '?locale=qps-ploc' });
    expect([...shownStrings(pseudo.body().querySelector('.codex-detail')!)].filter((words) => COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    expect([text(pseudo.card(), '[data-sel="codex-name"]'), text(pseudo.card(), '.codex-stat-name'), pseudo.q('[data-codex="travel"]').getAttribute('aria-label'), text(pseudo.body(), '.fold-key')])
      .toEqual(['Civet', pseudoLocalize('Vitality'), `${pseudoLocalize('Travel to')} Earth`, pseudoLocalize('Field notes')]);
    pseudo.q('[data-codex="travel"]').click();
    expect(pseudo.chrome.toast.textContent).toBe(`${pseudoLocalize('Course Plotted')}${pseudoLocalize('Returning to')} Earth ${pseudoLocalize('— where you first catalogued')} Civet.`);
  });
});
