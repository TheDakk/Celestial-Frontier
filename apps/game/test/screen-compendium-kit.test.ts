// @vitest-environment jsdom
// The Compendium's list and card built from the interface kit, and the old look gone.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testSceneKitText } from '@cf/art-testparts';
import { battleStats } from '@cf/domain-combatcore';
import { barBlocks } from '../src/screens/compendium-detail';
import { EARTH_PLACE, held, labelInks, nativeHash, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(390, 600);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const KITS = (['land', 'island', 'reef', 'abyss', 'deck'] as const).map((route) => testSceneKitText(route));
const civet = (creature: Record<string, unknown> = {}) => held('Civet', creature, { where: { ...EARTH_PLACE } });
const skinned = (part: Element | null, piece: string): boolean => part?.querySelector(`:scope > canvas.kit-skin[data-piece="${piece}"]`) != null;
const SRC = join(import.meta.dirname, '..', 'src') + '/';

describe('the list in the kit', () => {
  it('is sifted by the gallery\'s own two rows of tabs: one filter control in both views, and no chip', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')], gallery: true });
    const tabsOf = (): string[][] => [...page.body().querySelectorAll('.kit-tabs')].map((row) => [...row.querySelectorAll<HTMLElement>('button.kit-tab')].map((tab) => `${tab.dataset['ck'] ?? tab.dataset['cr']}${tab.getAttribute('aria-pressed') === 'true' ? '*' : ''}`));
    const rows = [['all*', 'Fauna', 'Flora', 'Fungi', 'Microbe'], ['0*', '3', '5', '6']];
    expect(tabsOf()).toEqual(rows);
    page.toList();
    expect([tabsOf(), page.q<HTMLElement>('.codex').dataset['pane'], page.body().querySelectorAll('.kit-tabs')[0]!.closest('.codex-list') !== null]).toEqual([rows, 'list', true]);
    expect(page.body().querySelectorAll('[class*="codex-chip"], [role="toolbar"]').length).toBe(0);
    // A tab pressed in the list is the tab chosen in the gallery, and keeps the focus.
    const fauna = page.q('[data-ck="Fauna"]');
    fauna.focus();
    fauna.click();
    expect([tabsOf()[0], document.activeElement === page.q('[data-ck="Fauna"]'), page.rows().sort()]).toEqual([['all', 'Fauna*', 'Flora', 'Fungi', 'Microbe'], true, ['Civet', 'Frog']]);
    document.querySelector<HTMLElement>('#panel-compendium [data-codex="gallery"]')!.click();
    expect(tabsOf()[0]).toEqual(['all', 'Fauna*', 'Flora', 'Fungi', 'Microbe']);
  });

  it('a species\' row and a shelf\'s header are kit rows, each one native button; the row\'s specimen is drawn by the specimen rule in a room of 96 by 64', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')] });
    const shelf = page.shelf('Cave Fauna');
    expect([shelf.tagName, shelf.type, shelf.classList.contains('kit-row'), skinned(shelf, 'list-row'), shelf.querySelector('.codex-shelf-name')!.classList.contains('kit-label')]).toEqual(['BUTTON', 'button', true, true, true]);
    shelf.click();
    const row = page.row('Civet');
    expect([row.tagName, row.type, row.classList.contains('kit-row'), skinned(row, 'list-row'), row.querySelector('.codex-row-name .kit-label')!.textContent]).toEqual(['BUTTON', 'button', true, true, 'Civet']);
    const thumb = row.querySelector<HTMLCanvasElement>('canvas.codex-thumb')!;
    expect([thumb.classList.contains('specimen-art'), thumb.width, thumb.height, thumb.style.width, thumb.style.height, Number.isInteger(Number(thumb.dataset['scale']))])
      .toEqual([true, 96, 64, 'calc(96 * var(--kit-px))', 'calc(64 * var(--kit-px))', true]);
  });
});

describe('the card in the kit', () => {
  it('its parts are the kit\'s: the specimen in the window of its home scene, the way back and the Missions way as buttons, the stats and the Field notes as rows', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')], scenes: KITS });
    await settled();
    page.q('[data-ck="Fauna"]').click();
    page.row('Civet').click();
    await settled();
    const card = page.card()!;
    const portrait = card.querySelector<HTMLElement>('.codex-portrait')!;
    expect([portrait.querySelector('.kit-window') !== null, skinned(portrait.querySelector('.kit-window'), 'viewing-window-frame'), portrait.querySelector<HTMLElement>('.codex-window-stage')!.dataset['scene'], portrait.querySelector('canvas.specimen-art') !== null])
      .toEqual([true, true, 'temperate', true]);
    const travel = card.querySelector<HTMLElement>('[data-codex="travel"]')!;
    expect([travel.classList.contains('kit-button'), skinned(travel, 'button-rest'), travel.textContent]).toEqual([true, true, 'Earth']);
    const stats = [...card.querySelectorAll<HTMLElement>('.codex-stat')];
    expect([stats.length, stats.every((stat) => stat.classList.contains('kit-row') && skinned(stat, 'list-row') && stat.querySelector('.codex-stat-name')!.classList.contains('kit-label') && stat.querySelector('.codex-stat-value')!.classList.contains('kit-label'))]).toEqual([6, true]);
    const notes = card.querySelector<HTMLElement>('[data-codex="notes"]')!;
    expect([notes.tagName, notes.classList.contains('kit-row'), skinned(notes, 'list-row'), notes.querySelector('.fold-key')!.textContent]).toEqual(['BUTTON', true, true, 'Field notes']);
    const missions = card.querySelector<HTMLElement>('[data-codex="missions"]');
    expect(missions === null || (missions.classList.contains('kit-button') && skinned(missions, 'button-rest'))).toBe(true);
    const back = page.q('[data-codex="back"]');
    expect([back.classList.contains('kit-button'), skinned(back, 'button-rest'), back.textContent]).toEqual([true, true, 'Compendium']);
  });

  it('the specimen in a row, in its tile, in the window and on the card is one picture, each at a whole scale', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')], gallery: true, scenes: KITS });
    page.tile('Civet').click();
    const inTile = nativeHash(page.tile('Civet').querySelector<HTMLCanvasElement>('canvas.specimen-art')!);
    const inWindow = nativeHash(page.q<HTMLElement>('[data-sel="codex-window"]').querySelector<HTMLCanvasElement>('canvas.specimen-art')!);
    const frogTile = nativeHash(page.tile('Frog').querySelector<HTMLCanvasElement>('canvas.specimen-art')!);
    // Each faces as its picture does (a picture at rest may face the other way: then each of them does): none is
    // turned about, stretched or turned round by a style of its own.
    const faced = (art: HTMLElement): string => [art.style.transform, art.style.scale, art.style.rotate].join('|');
    const way = faced(page.tile('Civet').querySelector<HTMLElement>('canvas.specimen-art')!);
    expect([way === '||' || way === 'scaleX(-1)||', faced(page.q<HTMLElement>('[data-sel="codex-window"]').querySelector<HTMLElement>('canvas.specimen-art')!)]).toEqual([true, way]);
    page.q('[data-gallery="card"]').click();
    expect(faced(page.card()!.querySelector<HTMLElement>('.codex-portrait canvas.specimen-art')!)).toBe(way);
    const onCard = nativeHash(page.card()!.querySelector<HTMLCanvasElement>('.codex-portrait canvas.specimen-art')!);
    page.q('[data-codex="back"]').click();
    page.toList();
    page.q('[data-ck="Fauna"]').click();
    const inRow = nativeHash(page.row('Civet').querySelector<HTMLCanvasElement>('canvas.codex-thumb')!);
    expect(faced(page.row('Civet').querySelector<HTMLElement>('canvas.codex-thumb')!)).toBe(way);
    expect([inWindow, onCard, inRow]).toEqual([inTile, inTile, inTile]);
    // The instrument tells two creatures apart.
    expect(frogTile).not.toBe(inTile);
  });
});

describe('the rarity\'s colour in the pixel face', () => {
  const inks = labelInks;
  // The game's own rarity colours (LEGACY 4190-4193): Notable, Rare, Legendary, Mythic.
  const [NOTABLE, RARE, LEGENDARY, MYTHIC] = [0x35c9b5, 0x3d8bff, 0xf4a62a, 0xe54b8d];

  it('the three rarity tabs wear their rarities\' colours in both views, and All is in ink', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')], gallery: true });
    for (const view of ['gallery', 'list']) {
      expect([view, inks(page.q('[data-cr="3"]')), inks(page.q('[data-cr="5"]')), inks(page.q('[data-cr="6"]'))]).toEqual([view, [RARE], [LEGENDARY], [MYTHIC]]);
      expect([RARE, LEGENDARY, MYTHIC, NOTABLE].some((colour) => inks(page.q('[data-cr="0"]')).includes(colour) || inks(page.q('[data-ck="Fauna"]')).includes(colour))).toBe(false);
      // Chosen, a rarity tab keeps its colour: the kit's piece says it is chosen.
      page.q('[data-cr="3"]').click();
      expect([inks(page.q('[data-cr="3"]')), page.q('[data-cr="3"]').querySelector('canvas.kit-skin')!.getAttribute('data-piece')]).toEqual([[RARE], 'tab-chosen']);
      page.q('[data-cr="0"]').click();
      page.toList();
    }
  });

  it('a row\'s rarity word, the window\'s, the card\'s name on its nameplate, its rarity word and Power\'s word are lettered in the rarity\'s colour; a tile\'s name stays in ink', async () => {
    const page = await withCompendium({ codex: [civet(), held('Frog')], gallery: true, scenes: KITS });
    page.tile('Civet').click();
    const shown = page.q<HTMLElement>('[data-sel="codex-window"]');
    expect([inks(shown.querySelector('[data-sel="codex-window-origin"] .kit-label')), shown.querySelector('[data-sel="codex-window-origin"] .kit-label')!.textContent]).toEqual([[NOTABLE], 'Notable']);
    expect(inks(page.tile('Civet').querySelector('.kit-tile-name')).includes(NOTABLE)).toBe(false);
    page.q('[data-gallery="card"]').click();
    await settled();
    const card = page.card()!;
    const name = card.querySelector<HTMLElement>('[data-sel="codex-name"]')!;
    expect([name.textContent, name.closest('.kit-window-title') !== null, inks(name), card.getAttribute('aria-labelledby') === name.id, card.querySelectorAll('h3').length]).toEqual(['Civet', true, [NOTABLE], true, 0]);
    expect([inks(card.querySelector('[data-sel="codex-origin"] .codex-rarity')), card.querySelector('[data-sel="codex-origin"]')!.textContent]).toEqual([[NOTABLE], 'Notable · Subterranean Life · Earth']);
    expect([inks(card.querySelector('[data-stat="Power"] .codex-stat-name')), inks(card.querySelector('[data-stat="Vitality"] .codex-stat-name')).includes(NOTABLE)]).toEqual([[NOTABLE], false]);
    page.q('[data-codex="back"]').click();
    page.toList();
    page.q('[data-ck="Fauna"]').click();
    const rarity = page.row('Civet').querySelector('.codex-row-origin .codex-rarity')!;
    expect([inks(rarity), rarity.classList.contains('kit-label'), page.row('Civet').querySelector('.codex-row-origin')!.textContent]).toEqual([[NOTABLE], true, 'Notable · Fauna · Earth']);
  });

  it('a stat\'s bar is filled a whole number of kit pixels of its track of 100: the nearest to its share, at least 1 for any value, full only at the most', async () => {
    const page = await withCompendium({ codex: [civet()] });
    page.q('[data-ck="Fauna"]').click();
    page.row('Civet').click();
    await settled();
    const stats = battleStats({ ...civet()[1].g });
    const fills = [...page.card()!.querySelectorAll<HTMLElement>('.codex-stat .codex-bar i')].map((fill) => fill.style.width);
    const px = (value: number, full: number): string => `calc(${value >= full ? 100 : Math.max(value > 0 ? 1 : 0, Math.min(99, Math.round(value / full * 100)))} * var(--kit-px))`;
    expect(fills).toEqual([...[stats.vit, stats.fer, stats.res, stats.agi, stats.ins].map((value) => px(value, 110)), px(stats.total, 420)]);
    expect(fills.every((width) => /^calc\(\d+ \* var\(--kit-px\)\)$/.test(width))).toBe(true);
    expect(barBlocks({ value: 0, full: 110 })).toBe(0);
    expect([barBlocks({ value: 0.4, full: 110 }), barBlocks({ value: 109.9, full: 110 }), barBlocks({ value: 110, full: 110 }), barBlocks({ value: 400, full: 110 }), barBlocks({ value: 55, full: 110 })]).toEqual([1, 99, 100, 100, 50]);
  });
});

describe('the old look', () => {
  it('is gone: no chip, no thumbnail of 64 px, and no rule for a part that is no longer drawn', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(dir, one.name)) : [join(dir, one.name)]));
    const source = files(SRC).filter((path) => /\.(ts|css)$/.test(path)).map((path) => [path.slice(SRC.length), readFileSync(path, 'utf8')] as const);
    const holding = (pattern: RegExp): string[] => source.filter(([, text]) => pattern.test(text)).map(([path]) => path);
    expect(holding(/codex-chip|codexChipBarV1/)).toEqual([]);
    expect(holding(/\.codex-thumb\s*\{[^}]*64px/)).toEqual([]);
    const shell = readFileSync(join(SRC, 'shell.css'), 'utf8');
    for (const gone of ['.codex-portrait', '.codex-travel', '.codex-back', '.codex-bar', '.codex-shelf-count', '.codex-row-words']) expect(shell.includes(gone), gone).toBe(false);
  });
});
