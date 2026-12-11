// @vitest-environment jsdom
// The Compendium on the whole app: what enters it and when, its empty state, its shelves, its chips and its rows.
// LEGACY celestial-frontier.html, v1.8.9: `renderCodex` 15221-15306, `_codexTabs` 15436-15449, the presses 15325-15359,
// `discoverSpecies` 14924-14946, the Paragon's page 14904-14917.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureCardModel, captureGateV1, captureSnapshotV1, settleCaptureV1 } from '../src/capture';
import { bioscanFenceV1, settleBioscanV1 } from '../src/care';
import rosters from '../../../fixtures/current/rosters.json' with { type: 'json' };
import { CODEX_SHELF_ORDER_V1 } from '../src/compendium';
import type { GameEvents } from '../src/events';
import { stageStarterCharterEventV1 } from '../src/guidance';
import { SHORT_SHEET_REM, chipAlone, listArrangement, manyRows } from '../src/screens/compendium';
import { DOCK_FLASH_MS, flashOnCatch } from '../src/screens/compendium-ports';
import { describeSpecies, ecologyRole, realmBiome, realmModifiers, type Genome } from '@cf/domain-genome';
import { testPartsText, testSpeciesPackText } from '@cf/art-testparts';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { EARTH, captureSession, rosterFor } from './capture-support';
import { PARAGON_HOME, farPlant } from './care-support';
import { SOL, solWorld } from './landing-support';
import { NOW } from './save-support';
import { key } from './screen-map-support';
import { EARTH_PLACE, earthIndex, farBeast, held, paintedHash, shownStrings, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { CIVET_PACK } from './support/civet-pack';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(400, 4000);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); });

const EMPTY = 'Your Compendium is empty.Land on a living world and survey its biosphere — then Tame its beasts and Scavenge its growth. Every catch earns its page here; the rare ones will make you work for it.'
  + 'Your catches then interbreed and evolve on their own, so new hybrids keep appearing the more you explore.';
/** A session whose first Tame on Earth picks the Civet (of Earth's eight beasts, rows 11 to 18) and takes it. */
const civetSession = (): number => captureSession((success, pick) => success < 0.02 && 11 + ((pick * 8) | 0) === earthIndex('Civet'));
type Page = Awaited<ReturnType<typeof withCompendium>>;
/** One press of Tame on Earth's card as it is shown now. */
async function tame(page: Page) {
  const shot = captureSnapshotV1({ address: EARTH, epoch: page.live.EPOCH_BASE, activePlayMs: page.runtime.activePlayMs(), extensions: page.runtime.extensions, rosterFor });
  if (shot.kind !== 'ready') throw new Error(shot.reason);
  const shown = captureCardModel(shot.snapshot, captureGateV1(page.live, page.runtime.extensions, EARTH)).fence ?? 'no-card';
  return settleCaptureV1(page.loop, { address: EARTH, verb: 'tame', shown, codecNow: NOW, rosterFor });
}
const reveal = (): HTMLElement | null => document.getElementById('reveal');

describe('what enters the Compendium', () => {
  it('an empty expedition shows the empty state', async () => {
    const page = await withCompendium();
    expect([page.button.textContent, page.panels.openId(), document.querySelector('#panel-compendium .sheet-title')!.textContent]).toEqual(['Compendium0', 'compendium', 'Compendium']);
    expect(page.q<HTMLElement>('[data-sel="codex-empty"]').textContent!.replace(/\s+/g, ' ')).toBe(EMPTY);
    expect([page.body().querySelector('.kit-tabs'), page.rows(), page.shelves()]).toEqual([null, [], []]);
    // Only a press of the dock's button says the Compendium opened or closed (LEGACY 15354-15359).
    page.button.click();
    expect(page.opened).toEqual([{ open: true }, { open: false }]);
  });

  it('after a recorded tame of the Civet the Compendium holds one entry named Civet, and no card opens itself', async () => {
    // The plan's test, "…and the reveal shows once", as Dakk decided it (2026-12-04): a catch shows no reveal, as the
    // legacy game (`discoverSpecies` 14924-14946 calls no `showReveal`). Its page waits on its shelf with its dot.
    const page = await withCompendium({ sessionSeed: civetSession() });
    const outcome = await tame(page);
    expect(outcome.kind === 'committed' && [outcome.facts.hit, outcome.facts.name]).toEqual([true, 'Civet']);
    page.toList();
    expect([page.button.textContent, page.shelves(), page.rows(), reveal()]).toEqual(['Compendium1', ['Cave Fauna 1'], [], null]);
    page.shelf('Cave Fauna').click();
    expect([page.shelves(), page.rows(), page.row('Civet').querySelector('.codex-new') !== null]).toEqual([['Cave Fauna+ 1'], ['Civet'], true]);
    // The dock's button is lit for the catch, and for 450 ms (LEGACY `flashCodex` 15216-15220).
    expect([page.button.dataset.flash, DOCK_FLASH_MS]).toEqual(['true', 450]);
    await new Promise((resolve) => { setTimeout(resolve, DOCK_FLASH_MS + 30); });
    expect(page.button.dataset.flash).toBeUndefined();
    // And nothing stands over the page: no dialog of any kind was opened by the catch, the landing view included.
    expect(document.querySelector('[role="dialog"]:not([hidden]), dialog')).toBeNull();
    expect(document.querySelector('.landing:not([hidden])')).toBeNull();
  });

  it('the dock\'s light is for a catch that stored a page: a miss lights nothing, and a second catch keeps the light its own moment', async () => {
    const page = await withCompendium({ closed: true });
    const button = document.createElement('button');
    const waiting: Array<() => void> = [];
    const stop = flashOnCatch({ bus: page.env.bus, live: () => page.live, button: () => button, later: (run) => { waiting.push(run); } });
    const stored = (pages: number, kind: string): void => {
      page.live.codex = [held('Civet'), held('Frog'), held('Platypus')].slice(0, pages);
      page.env.bus.emit('save:committed', { revision: 20 + pages });
      page.env.bus.emit('outcome:committed', { kind, receiptOrdinal: pages });
    };
    // A press that missed stores no page; a page stored by anything but a catch is not lit.
    stored(0, 'capture.tame');
    stored(1, 'bioscan');
    expect([button.dataset.flash, waiting.length]).toEqual([undefined, 0]);
    stored(2, 'capture.tame');
    stored(3, 'capture.scavenge');
    expect([button.dataset.flash, waiting.length]).toEqual(['true', 2]);
    waiting[0]!();
    expect(button.dataset.flash).toBe('true');
    waiting[1]!();
    expect(button.dataset.flash).toBeUndefined();
    stop();
    stored(2, 'capture.tame');
    stored(3, 'capture.tame');
    expect(button.dataset.flash).toBeUndefined();
  });

  it('a survey alone adds nothing: a card opened, a landing made and a biosphere scanned leave the Compendium empty', async () => {
    const mars = solWorld(SOL.mars);
    const page = await withCompendium({ closed: true, change: (state) => { state.surveyedSet = []; state.landed = [SOL.mars]; } });
    page.env.bus.emit('landing:arrived', { address: mars, regionKey: null, route: 'land', salt: 0, firstLanding: true });
    await settled();
    const scan = await settleBioscanV1({ door: page.loop, charters: stageStarterCharterEventV1 }, { address: EARTH, shown: bioscanFenceV1(page.live, EARTH), codecNow: NOW });
    expect([scan.kind, (await page.stored()).surveyedSet.map(Number)]).toEqual(['committed', [SOL.earth]]);
    page.button.click();
    expect([(await page.stored()).codex, page.button.textContent, page.body().querySelector('[data-sel="codex-empty"]') !== null]).toEqual([[], 'Compendium0', true]);
  });

  it('a Paragon enters on the survey of its home world, with no capture (LEGACY 14904-14917)', async () => {
    const home = PARAGON_HOME();
    const page = await withCompendium({ closed: true, change: (state) => { state.surveyedSet = []; state.landed = [home.planet.seed]; } });
    const scan = await settleBioscanV1({ door: page.loop, charters: stageStarterCharterEventV1 }, { address: home, shown: bioscanFenceV1(page.live, home), codecNow: NOW });
    expect(scan.kind).toBe('committed');
    page.button.click();
    page.toList();
    const [entry] = (await page.stored()).codex.map(([, one]) => one);
    expect([page.button.textContent, entry!.from, entry!.kind]).toEqual(['Compendium1', 'Paragon site #1', 'Fauna']);
    // A Paragon's page is no catch: the dock's button is not lit for it (LEGACY 14904-14917 calls no `flashCodex`).
    expect(page.button.dataset.flash).toBeUndefined();
    page.q('.codex-shelf').click();
    expect(page.rows()).toEqual([entry!.name]);
  });
});

describe('the list', () => {
  // The Civet is of tier 2 and of the caves; the Frog of tier 0; the far beast of tier 3 (Rare), of the land; the far flora of tier 5.
  const rare = farBeast(11);
  const legend = farPlant(7);
  const some = () => [held('Civet', {}, { where: { ...EARTH_PLACE } }), held('Frog'), rare, legend];

  it('shelves stand closed with their counts until pressed, in shelf order; the heading counts every species (LEGACY 15288-15306, 15242)', async () => {
    const page = await withCompendium({ codex: some() });
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('4 species · 0 hybrids bred');
    // The shelves in the realm order of the genome package (LEGACY 15322), each shut.
    const inOrder = CODEX_SHELF_ORDER_V1.filter((shelf) => ['Flora', 'Land Fauna', 'Amphibious Fauna', 'Cave Fauna'].includes(shelf)).map((shelf) => `${shelf} 1`);
    expect([inOrder.length, page.shelves(), page.rows()]).toEqual([4, inOrder, []]);
    const cave = page.shelf('Cave Fauna');
    cave.focus();
    cave.click();
    // The shelf pressed is open, keeps the focus, and shows its rows.
    expect([page.shelf('Cave Fauna').getAttribute('aria-expanded'), document.activeElement === page.shelf('Cave Fauna'), page.rows()]).toEqual(['true', true, ['Civet']]);
    page.shelf('Cave Fauna').click();
    expect(page.rows()).toEqual([]);
    expect(page.q<HTMLElement>('.codex-note').textContent).toContain('Survey a world’s biosphere, then tame and scavenge its species');
    // The rarest find is named after the note (LEGACY 15234-15236): the far flora, of tier 5.
    expect(page.q<HTMLElement>('.codex-rarest').textContent).toBe(`Rarest: Legendary ${legend[1].name}`);
  });

  it('Rare+ hides a tier 2 entry', async () => {
    const page = await withCompendium({ codex: some() });
    expect((await page.stored()).codex.map(([, entry]) => entry.tier)).toEqual([2, 0, 3, 5]);
    const floor = page.q('[data-cr="3"]');
    expect([floor.textContent, floor.getAttribute('aria-pressed')]).toEqual(['Rare+', 'false']);
    floor.focus();
    floor.click();
    // The floor lays every shelf open (LEGACY 15297) and shows only what reaches it: never the Civet of tier 2.
    expect([[...page.rows()].sort(), page.q('[data-cr="3"]').getAttribute('aria-pressed'), document.activeElement === page.q('[data-cr="3"]')]).toEqual([[legend[1].name, rare[1].name].sort(), 'true', true]);
    expect([[...page.shelves()].sort(), page.q<HTMLElement>('[data-sel="codex-heading"]').textContent]).toEqual([['Flora+ 1', 'Land Fauna+ 1'], '2 species shown · 4 species in all']);
    page.q('[data-cr="5"]').click();
    expect(page.rows()).toEqual([legend[1].name]);
    page.q('[data-cr="6"]').click();
    expect([page.rows(), page.q<HTMLElement>('[data-sel="codex-none"]').textContent]).toEqual([[], 'No species at Mythic or above yet — the rarest finds live farthest out.']);
    page.q('[data-cr="0"]').click();
    page.q('[data-ck="Fauna"]').click();
    expect([...page.rows()].sort()).toEqual(['Civet', 'Frog', rare[1].name].sort());
    page.q('[data-ck="Fungi"]').click();
    expect(page.q<HTMLElement>('[data-sel="codex-none"]').textContent).toBe('Nothing on this shelf yet — every fungi you catalogue will land here.');
    // In training the chips are not offered at all (LEGACY 15438).
    const training = await withCompendium({ codex: some(), change: (state) => { state.tutDone = false; } });
    expect(training.body().querySelector('.kit-tabs')).toBeNull();
  });

  it('a row reads as the legacy row: the name, the unseen dot, the scout\'s tag, the wound, the notes, the rarity and where it came from (LEGACY 15250-15282)', async () => {
    const civet = held('Civet', { hurt: 0.4 }, { where: { ...EARTH_PLACE } });
    // A bred creature carries its parents and its generation.
    const hybrid = held('Platypus', { parents: [1, 2], gen: 2 });
    const page = await withCompendium({ codex: [civet, held('Frog'), hybrid], change: (state) => { state.scoutId = civet[0]; state.seenSp = [civet[0]]; } });
    expect((await page.stored()).codex.map(([, entry]) => entry.hybrid)).toEqual([false, false, true]);
    page.q('[data-ck="Fauna"]').click();
    const row = page.row('Civet');
    expect([row.querySelector('.codex-new'), row.querySelector('.codex-scout')!.textContent, row.querySelector('.codex-wound')!.textContent, row.querySelector('.codex-row-origin')!.textContent])
      .toEqual([null, 'SCOUT', 'Injured', 'Notable · Fauna · Earth']);
    expect([row.querySelector('.codex-row-line')!.textContent!.length > 10, row.querySelector('canvas.codex-thumb') !== null, row.type]).toEqual([true, true, 'button']);
    const frog = page.row('Frog');
    expect([frog.querySelector('.codex-new')!.getAttribute('aria-label'), frog.querySelector('.codex-scout'), frog.querySelector('.codex-wound')]).toEqual(['Not yet viewed', null, null]);
    // A bred creature is no cradle species: the save reads this one's tier as 1.
    expect(page.row('Platypus').querySelector('.codex-row-origin')!.textContent).toBe('Uncommon · Hybrid · gen 2');
    // A hybrid stands before its equals on a shelf (LEGACY 15232), and a shelf counts its hybrids (15300).
    expect(page.shelves().some((shelf) => shelf.endsWith('1 · 1 hybrid'))).toBe(true);
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('3 fauna shown · 3 species in all');
    page.q('[data-ck="all"]').click();
    expect(page.q<HTMLElement>('[data-sel="codex-heading"]').textContent).toBe('3 species · 1 hybrid bred');
  });

  it('a shelf reads rarest first, then by name, whatever order the pages were stored in (LEGACY 15232)', async () => {
    // Earth's six flora as the roster holds them: tiers 0, 0, 1, 2, 2, 0.
    const stored = ['Persimmon', 'Devil\'s Club', 'Cranberry', 'Rambutan', 'Wild Guava', 'Barrel Cactus Fruit'];
    const page = await withCompendium({ codex: stored.map((name) => held(name)) });
    expect((await page.stored()).codex.map(([, entry]) => [entry.name, entry.tier])).toEqual(stored.map((name, i) => [name, [0, 0, 1, 2, 2, 0][i]]));
    page.shelf('Flora').click();
    expect(page.rows()).toEqual(['Rambutan', 'Wild Guava', 'Cranberry', 'Barrel Cactus Fruit', 'Devil\'s Club', 'Persimmon']);
  });

  it('a row\'s lines are the species\' own: its line and diet, its biome and role, and the rarest find wears its rarity\'s colour', async () => {
    const civet = held('Civet', { hurt: 0.7 });
    const genome = civet[1].g as unknown as Genome;
    const said = describeSpecies(genome);
    const page = await withCompendium({ codex: [civet, held('Halophile')] });
    page.q('[data-ck="all"]').click();
    page.shelf('Cave Fauna').click();
    const row = page.row('Civet');
    expect([said.diet !== undefined && said.diet !== '', realmBiome(genome) !== '', ecologyRole(genome) !== '']).toEqual([true, true, true]);
    expect([row.querySelector('.codex-row-line')!.textContent, row.querySelector('.codex-row-sub')!.textContent]).toEqual([`${said.desc} · ${said.diet}`, `${realmBiome(genome)} · ${ecologyRole(genome)}`]);
    expect([...row.querySelectorAll('.codex-mods em')].map((mod) => mod.textContent)).toEqual(realmModifiers(genome).slice(0, 4));
    // A microbe has no diet: its line is the species' line alone.
    page.q('[data-ck="Microbe"]').click();
    const microbe = describeSpecies(held('Halophile')[1].g as unknown as Genome);
    expect([microbe.diet ?? null, page.row('Halophile').querySelector('.codex-row-line')!.textContent]).toEqual([null, microbe.desc]);
    // The wound's word and the rarest find's line wear their colours (LEGACY 18891, 15236): Critical red, Notable teal.
    page.q('[data-ck="Fauna"]').click();
    expect([page.row('Civet').querySelector<HTMLElement>('.codex-wound')!.style.color, page.q<HTMLElement>('.codex-rarest').style.color]).toEqual(['rgb(255, 90, 74)', 'rgb(53, 201, 181)']);
  });

  it('the pictures are drawn again when the parts packs arrive while the Compendium is open', async () => {
    let arrive: (texts: readonly string[]) => void = () => {};
    const page = await withCompendium({ codex: [held('Frog')], parts: new Promise((resolve) => { arrive = resolve; }) });
    page.q('[data-ck="Fauna"]').click();
    const colours = (): number => new Set(paintedBy(page.row('Frog').querySelector<HTMLCanvasElement>('canvas.codex-thumb')!)).size;
    // No pack yet: the marked tile, two colours and the clear.
    expect(colours()).toBe(3);
    arrive([testPartsText()]);
    await settled();
    expect(colours()).toBeGreaterThan(3);
  });

  it('a parts text the catalogue refuses is named in creature:catalogue and the other packs still draw', async () => {
    // The Civet as Earth's recorded roster has it: the small beast the test pack draws.
    const recorded = (rosters as unknown as { earth: Array<Array<Record<string, unknown>>> }).earth[0]!.find((g) => g.seed === 3212817920)!;
    /** A page holding the Civet whose packs arrive once it is listened to: what `creature:catalogue` carried, the gaps said, and the Civet's picture. */
    const loaded = async (texts: readonly string[], partsNames?: readonly string[] | Promise<readonly string[]>) => {
      let arrive: (texts: readonly string[]) => void = () => {};
      const page = await withCompendium({ codex: [held('Civet', recorded)], parts: new Promise((resolve) => { arrive = resolve; }), ...(partsNames === undefined ? {} : { partsNames }) });
      const told: Array<GameEvents['creature:catalogue']> = [];
      const gaps: string[] = [];
      page.env.bus.on('creature:catalogue', (event) => { told.push(event); });
      page.env.bus.on('creature:gap', ({ gap }) => { gaps.push(gap); });
      page.q('[data-ck="Fauna"]').click();
      // Before the packs every picture is the marked tile and says so: the gaps counted are those said after them.
      gaps.length = 0;
      arrive(texts);
      await settled();
      const canvas = page.row('Civet').querySelector<HTMLCanvasElement>('canvas.codex-thumb')!;
      return { told, gaps, picture: paintedHash(canvas), colours: new Set(paintedBy(canvas)).size };
    };
    const first = `${testPartsText()}\n${CIVET_PACK}`;
    // The second text gives the Civet's head again, a part of the first: the catalogue leaves that text out whole.
    const again = 'part quadruped/head/civet/small/v0\nframe rest anchor=0,0 attach=eye0:1,1,eye1:2,1\n222222\n222222\n222222\n';
    const alone = await loaded([first], ['parts-all']);
    const both = await loaded([first, again], ['parts-all', 'species-again']);
    // The text left out is called by its name in the manifest, with the parser's words and the line in that text.
    expect(both.told).toEqual([{ packs: 2, refused: ['species-again: line 1: duplicate id quadruped/head/civet/small/v0'] }]);
    // The Civet is drawn from the text that was taken, whole: no gap, more than the marked tile's three colours, and
    // the picture that text alone gives (its own head, not the refused one).
    expect([both.gaps, both.colours > 3, both.picture === alone.picture]).toEqual([[], true, true]);
    expect([alone.told, alone.gaps]).toEqual([[{ packs: 1, refused: [] }], []]);
    // The name is of the text's own place, whatever was refused before it; a page with no names, or with none for
    // that text, calls it by its place.
    const junk = 'part nonsense\n';
    expect((await loaded([first, junk, again], ['parts-all', 'species-junk', 'species-again'])).told[0]!.refused)
      .toEqual(['species-junk: part nonsense: bad id', 'species-again: line 1: duplicate id quadruped/head/civet/small/v0']);
    expect((await loaded([first, junk, again])).told[0]!.refused)
      .toEqual(['pack 2 of 3: part nonsense: bad id', 'pack 3 of 3: line 1: duplicate id quadruped/head/civet/small/v0']);
    expect((await loaded([first, junk, again], ['parts-all', 'species-junk'])).told[0]!.refused)
      .toEqual(['species-junk: part nonsense: bad id', 'pack 3 of 3: line 1: duplicate id quadruped/head/civet/small/v0']);
    // Names that never come, or that fail, do not hold the pictures: the catalogue arrives and calls the text by its place.
    const failing = Promise.reject<readonly string[]>(new Error('no names'));
    failing.catch(() => undefined);
    for (const names of [new Promise<readonly string[]>(() => {}), failing]) {
      const late = await loaded([first, again], names);
      expect([late.told, late.gaps, late.picture === alone.picture]).toEqual([[{ packs: 2, refused: ['pack 2 of 2: line 1: duplicate id quadruped/head/civet/small/v0'] }], [], true]);
    }
  });

  it('refused is empty when every text is taken', async () => {
    let arrive: (texts: readonly string[]) => void = () => {};
    const page = await withCompendium({ parts: new Promise((resolve) => { arrive = resolve; }) });
    const told: Array<GameEvents['creature:catalogue']> = [];
    page.env.bus.on('creature:catalogue', (event) => { told.push(event); });
    arrive([testPartsText(), testSpeciesPackText()]);
    await settled();
    expect(told).toEqual([{ packs: 2, refused: [] }]);
  });

  it('follows what is stored: a species stored while the Compendium is open joins its shelf and the dock\'s count', async () => {
    const page = await withCompendium({ sessionSeed: civetSession() });
    expect((await tame(page)).kind).toBe('committed');
    page.toList();
    expect([page.button.textContent, page.shelves(), page.body().querySelector('[data-sel="codex-empty"]')]).toEqual(['Compendium1', ['Cave Fauna 1'], null]);
  });

  it('a row shows the first four of a creature\'s modifiers, however many it has (LEGACY 15262)', async () => {
    // A bred beast that glows, lives where little can, takes the heat and has a wild parent: more than four.
    const beast = farBeast(11);
    Object.assign(beast[1].g, { lumin: 1, x: 1, heat: 2, wild: true, gen: 3, parents: [1, 2] });
    const page = await withCompendium({ codex: [beast] });
    page.q('[data-ck="Fauna"]').click();
    const all = realmModifiers(page.live.codex[0]![1].g as unknown as Genome);
    expect(all.length).toBeGreaterThan(4);
    expect([...page.row(page.live.codex[0]![1].name).querySelectorAll('.codex-mods em')].map((mod) => mod.textContent)).toEqual(all.slice(0, 4));
  });

  it('every string the list shows is in its catalogue, and another locale rewrites each', async () => {
    const codex = [held('Civet', { hurt: 0.4 }), held('Frog'), held('Platypus', { parents: [1, 2], gen: 2 }), held('Halophile')];
    const seen = new Set<string>();
    const empty = await withCompendium();
    for (const words of shownStrings(document.querySelector('#panel-compendium .panel-body')!)) seen.add(words);
    const page = await withCompendium({ codex, change: (state) => { state.scoutId = codex[0]![0]; } });
    // The beasts' rows, then the microbe's: each kind's own word is shown once at least.
    for (const kind of ['Fauna', 'Microbe']) {
      page.q(`[data-ck="${kind}"]`).click();
      for (const words of shownStrings(document.querySelector('#panel-compendium .panel-body')!)) seen.add(words);
    }
    expect([empty.button.textContent, seen.has('Microbe'), page.row('Halophile').querySelector('.codex-kind')!.textContent]).toEqual(['Compendium0', true, 'Microbe']);
    expect([...seen].filter((words) => !COMPENDIUM_CATALOG.strings.includes(words)).sort()).toEqual([]);
    const pseudo = await withCompendium({ codex, change: (state) => { state.scoutId = codex[0]![0]; }, search: '?locale=qps-ploc' });
    pseudo.q('[data-ck="Fauna"]').click();
    expect([...shownStrings(document.querySelector('#panel-compendium .panel-body')!)].filter((words) => COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    expect([document.querySelector('#panel-compendium .sheet-title')!.textContent, pseudo.q<HTMLElement>('.codex-rows').getAttribute('aria-label')]).toEqual([pseudoLocalize('Compendium'), pseudoLocalize('Compendium species')]);
    // A shelf's name and a row's kind are the game's fixed words: the same word reads one way on the chip, the shelf and the row.
    expect([pseudo.q<HTMLElement>('.codex-shelf-name').textContent !== null && [...pseudo.body().querySelectorAll('.codex-shelf-name')].map((name) => name.textContent).includes(pseudoLocalize('Cave Fauna')), pseudo.row('Civet').querySelector('.codex-kind')!.textContent]).toEqual([true, pseudoLocalize('Fauna')]);
    expect([pseudo.q('[data-cr="3"]').textContent, pseudo.row('Civet').querySelector('.codex-scout')!.textContent, pseudo.row('Civet').querySelector('.codex-wound')!.textContent, [...pseudo.rows()].sort()])
      .toEqual([pseudoLocalize('Rare+'), pseudoLocalize('SCOUT'), pseudoLocalize('Injured'), ['Civet', 'Frog', 'Platypus']]);
    pseudo.q('[data-ck="Microbe"]').click();
    expect(pseudo.row('Halophile').querySelector('.codex-kind')!.textContent).toBe(pseudoLocalize('Microbe'));
    key(document, 'Escape');
    expect(pseudo.panels.openId()).toBeNull();
  });

  it('the page offers nine states to the layout check: empty, the gallery of nineteen species and of 240, their list with every shelf open, the Civet\'s card, its card while it is away on a mission, and the longest names in the gallery\'s window and the card\'s', async () => {
    const page = await withCompendium({ closed: true });
    const screen = page.registry.screens().find((one) => one.id === 'compendium')!;
    expect(screen.fixtures.map((fixture) => fixture.id)).toEqual(['compendium-empty', 'compendium-gallery', 'compendium-many', 'compendium-nineteen', 'compendium-detail-civet', 'compendium-detail-away', 'compendium-named', 'compendium-named-card', 'compendium-long-card']);
    const ctx = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    const show = (index: number): void => { if (page.panels.openId() !== null) page.button.click(); screen.fixtures[index]!.setup(ctx); page.button.click(); };
    show(0);
    expect([page.button.textContent, page.body().querySelector('[data-sel="codex-empty"]') !== null]).toEqual(['Compendium0', true]);
    show(1);
    // The gallery: the nineteen as tiles (as many as its window holds), no row and no card.
    expect([page.button.textContent, page.q<HTMLElement>('.codex').dataset.pane, page.tiles().length > 0, page.rows(), page.card()]).toEqual(['Compendium19', 'gallery', true, [], null]);
    // 240 species by rule, each of its own id and name, some names long: still only the tiles its window holds.
    show(2);
    // (This page pretends a view 4,000 high: the windowing itself is proved in the gallery's own tests and in the browser.)
    expect([page.button.textContent, page.tiles().length > 0 && page.tiles().length < 240, new Set(manyRows(page.registry.screens().length > 0 ? [held('Civet'), held('Frog')] : []).map(([id]) => id)).size, page.rows()]).toEqual(['Compendium240', true, 240, []]);
    show(3);
    expect([page.button.textContent, page.rows().length, page.rows().includes('Civet'), page.shelves().every((shelf) => shelf.includes('+')), page.card(), page.tiles()]).toEqual(['Compendium19', 19, true, true, null, []]);
    show(4);
    expect([page.rows().length, page.card()!.querySelector('[data-sel="codex-name"]')!.textContent]).toEqual([19, 'Civet']);
    // The card of a companion at home has the way to the missions and no mission; the card of one away, its mission's row.
    const missions = (): Array<string | null> => [page.card()!.querySelector('[data-codex="missions"]')?.textContent ?? null, page.card()!.querySelector('[data-sel="codex-mission"]')?.textContent ?? null];
    expect(missions()).toEqual(['Missions', null]);
    show(5);
    expect([page.card()!.querySelector('[data-sel="codex-name"]')!.textContent, ...missions()]).toEqual(['Civet', 'Missions', 'Civet · Prospect (Standard) · Kepler-442 b Meridian — Away — 25 min of play left']);
    // The longest names, which leave a window's plate least room: the sample's own in the gallery's window and on a
    // card, and the longest of the 240 on a card; the gallery of the 240 opens with its longest chosen.
    const longest = (names: string[]): string => names.reduce((a, b) => (b.length > a.length ? b : a));
    show(3);
    const named = longest(page.rows());
    show(6);
    expect([page.q<HTMLElement>('.codex').dataset.pane, page.q('[data-sel="codex-window"] .kit-window-title').textContent, page.card()]).toEqual(['gallery', named, null]);
    const onCard = (index: number): string => { show(index); return page.card()!.querySelector('[data-sel="codex-name"]')!.textContent!; };
    const [sampleOne, longOne] = [onCard(7), onCard(8)];
    expect([sampleOne, longOne.length > named.length + 20, page.button.textContent]).toEqual([named, true, 'Compendium240']);
    show(2);
    expect(page.q('[data-sel="codex-window"] .kit-window-title').textContent).toBe(longOne);
    // Closed, the Compendium shows the expedition's own pages again.
    page.button.click();
    page.button.click();
    expect(page.button.textContent).toBe('Compendium0');
  });

  it('the layout check is told when a chip stands alone on a line of its row', () => {
    // One line; three and two; two and two.
    expect([chipAlone([100, 100, 100, 100, 100]), chipAlone([100, 100, 100, 148, 148]), chipAlone([100, 100, 148, 148]), chipAlone([])]).toEqual([null, null, null, null]);
    // As it was: "Microbes" alone under the other four, "Mythic+" alone under the other three.
    expect(chipAlone([100, 100, 100, 100, 148])).toBe('a chip stands alone on a line of its row: its 5 chips stand 4 and 1 to a line');
    expect(chipAlone([100, 100, 100, 161])).toBe('a chip stands alone on a line of its row: its 4 chips stand 3 and 1 to a line');
    expect(chipAlone([100, 148, 148, 148])).toBe('a chip stands alone on a line of its row: its 4 chips stand 1 and 3 to a line');
  });

  it('the layout check is told when a short sheet opens with its species pushed out of sight, and when the note is out of its place', () => {
    const box = (top: number, height: number) => ({ top, bottom: top + height });
    // A phone on its side: the sheet gives the list 273 px, 21 rem of the smallest text. The note after the rows, the first species' name in sight.
    const short = { sheet: box(117, 273), rem: 13 };
    expect(SHORT_SHEET_REM).toBe(30);
    expect(listArrangement({ ...short, note: box(520, 68), rows: box(248, 240), first: box(288, 20) })).toBeNull();
    // As it was: the note before the rows.
    expect(listArrangement({ ...short, note: box(225, 68), rows: box(323, 240), first: box(363, 20) })).toBe('on a short sheet the note stands before the rows, and pushes the species out of sight');
    // The note in its place and the first species still under the foot of the sheet, wholly or by a few pixels.
    expect(listArrangement({ ...short, note: box(700, 68), rows: box(380, 240), first: box(420, 20) })).toBe('no species is in sight as the Compendium opens: the first one\'s name ends at 440, the sheet at 390');
    expect(listArrangement({ ...short, note: box(700, 68), rows: box(332, 240), first: box(372, 20) })).toBe('no species is in sight as the Compendium opens: the first one\'s name ends at 392, the sheet at 390');
    expect(listArrangement({ ...short, note: box(700, 68), rows: box(330, 240), first: box(370, 20) })).toBeNull();
    expect(listArrangement({ ...short, note: box(520, 68), rows: box(248, 240), first: null })).toBe('the Compendium opens with no species drawn');
    // Scrolled, or at a larger text, where the first species is not asked for: the note's place is still judged.
    expect(listArrangement({ ...short, rem: 17, note: box(700, 68), rows: box(380, 240) })).toBeNull();
    // A sheet with room: the note stands before the rows, as the legacy list has it (15234-15241).
    const roomy = { sheet: box(117, 667), rem: 13 };
    expect(listArrangement({ ...roomy, note: box(225, 68), rows: box(323, 440), first: box(363, 20) })).toBeNull();
    expect(listArrangement({ ...roomy, note: box(780, 68), rows: box(248, 440), first: box(288, 20) })).toBe('the note does not stand before the rows');
    // Short is by the text: at the largest text (17 px) a sheet is short from 510 px down.
    expect(listArrangement({ sheet: box(117, 510), rem: 17, note: box(225, 68), rows: box(323, 240) })).toBe('on a short sheet the note stands before the rows, and pushes the species out of sight');
    expect(listArrangement({ sheet: box(117, 511), rem: 17, note: box(225, 68), rows: box(323, 240) })).toBeNull();
  });

  it('the filled states hand their chips, their note, their rows and their first species to those rules', async () => {
    const page = await withCompendium({ closed: true });
    const screen = page.registry.screens().find((one) => one.id === 'compendium')!;
    const ctx = { bus: page.env.bus, sizeClass: () => 'medium' as const, inputMode: () => 'touch' as const };
    const [empty, nineteen] = ['compendium-empty', 'compendium-nineteen'].map((id) => screen.fixtures.find((state) => state.id === id));
    const at = (el: Element, top: number, height: number): void => { Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ top, bottom: top + height, left: 0, right: 300, width: 300, height }) }); };
    empty!.setup(ctx);
    page.button.click();
    expect(empty!.arranged?.(page.body() as HTMLElement, ctx)).toBeNull();
    page.button.click();
    nineteen!.setup(ctx);
    page.button.click();
    const body = page.body() as HTMLElement;
    document.documentElement.style.fontSize = '13px';
    const lay = (noteTop: number, rowsTop: number): void => {
      at(body, 117, 273);
      at(body.querySelector('.codex-note')!, noteTop, 68);
      at(body.querySelector('.codex-rows')!, rowsTop, 240);
      for (const chip of body.querySelectorAll('.kit-tab')) at(chip, 125, 44);
      at(body.querySelector('.codex-row .codex-row-name')!, rowsTop + 40, 20);
    };
    lay(520, 248);
    expect(nineteen!.arranged?.(body, ctx)).toBeNull();
    lay(225, 323);
    expect(nineteen!.arranged?.(body, ctx)).toBe('on a short sheet the note stands before the rows, and pushes the species out of sight');
    // The first species under the foot as the Compendium opens; scrolled, it is no longer asked where it stands.
    lay(700, 380);
    expect(nineteen!.arranged?.(body, ctx)).toBe('no species is in sight as the Compendium opens: the first one\'s name ends at 440, the sheet at 390');
    body.querySelector('.codex-rows')!.scrollTop = 120;
    expect(nineteen!.arranged?.(body, ctx)).toBeNull();
    body.querySelector('.codex-rows')!.scrollTop = 0;
    // In English it is asked at every text size, the largest included (a sheet of 273 px is short there too).
    document.documentElement.style.fontSize = '17px';
    expect(nineteen!.arranged?.(body, ctx)).toBe('no species is in sight as the Compendium opens: the first one\'s name ends at 440, the sheet at 390');
    document.documentElement.style.fontSize = '13px';
    lay(520, 248);
    at(body.querySelector('.kit-tabs:last-child .kit-tab:last-child')!, 173, 44);
    expect(nineteen!.arranged?.(body, ctx)).toBe('a chip stands alone on a line of its row: its 4 chips stand 3 and 1 to a line');
    document.documentElement.style.fontSize = '';
    page.button.click();
    // The card of a companion away hands its mission's row to the Missions board's rule: the badge with the row's last name.
    const away = screen.fixtures.find((state) => state.id === 'compendium-detail-away')!;
    away.setup(ctx);
    page.button.click();
    const card = page.body() as HTMLElement;
    const line = card.querySelector('[data-sel="codex-mission"]')!;
    expect(line.textContent).toBe('Civet · Prospect (Standard) · Kepler-442 b Meridian — Away — 25 min of play left');
    const put = (el: Element, left: number, top: number, width: number): void => { Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ left, top, width, right: left + width, bottom: top + 20, height: 20 }) }); };
    at(card, 0, 0);
    put(line, 16, 100, 356);
    put(line.querySelector('.mission-where')!, 16, 120, 170);
    put(line.querySelector('.mission-badge')!, 190, 120, 170);
    expect(away.arranged?.(card, ctx)).toBeNull();
    put(line.querySelector('.mission-where')!, 190, 100, 170);
    put(line.querySelector('.mission-badge')!, 16, 120, 170);
    expect(away.arranged?.(card, ctx)).toBe('a mission\'s badge stands alone on the line under its row, 20 px below the row\'s last name');
    line.remove();
    expect(away.arranged?.(card, ctx)).toBe('the card of a companion away shows no row of its mission');
    page.button.click();
    // In the pseudo-locale it is asked at the smallest text and not at the largest (the one known case).
    const long = await withCompendium({ closed: true, search: '?locale=qps-ploc' });
    const filled = long.registry.screens().find((one) => one.id === 'compendium')!.fixtures.find((state) => state.id === 'compendium-nineteen')!;
    filled.setup(ctx);
    long.button.click();
    const sheet = long.body() as HTMLElement;
    const under = (size: string): string | null | undefined => {
      document.documentElement.style.fontSize = size;
      at(sheet, 117, 273);
      at(sheet.querySelector('.codex-note')!, 700, 68);
      at(sheet.querySelector('.codex-rows')!, 380, 240);
      for (const chip of sheet.querySelectorAll('.kit-tab')) at(chip, 125, 44);
      at(sheet.querySelector('.codex-row .codex-row-name')!, 420, 20);
      return filled.arranged?.(sheet, ctx);
    };
    expect([under('13px'), under('17px')]).toEqual(['no species is in sight as the Compendium opens: the first one\'s name ends at 440, the sheet at 390', null]);
    document.documentElement.style.fontSize = '';
  });
});
