// @vitest-environment jsdom
// The Compendium on the whole app: what enters it and when, its empty state, its shelves, its chips and its rows.
// LEGACY celestial-frontier.html, v1.8.9: `renderCodex` 15221-15306, `_codexTabs` 15436-15449, the presses 15325-15359,
// `discoverSpecies` 14924-14946, the Paragon's page 14904-14917.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureCardModel, captureGateV1, captureSnapshotV1, settleCaptureV1 } from '../src/capture';
import { bioscanFenceV1, settleBioscanV1 } from '../src/care';
import { CODEX_SHELF_ORDER_V1, CompendiumRevealQueueV1 } from '../src/compendium';
import { stageStarterCharterEventV1 } from '../src/guidance';
import { DOCK_FLASH_MS, REVEALS_A_NEW_PAGE, flashOnCatch, revealBlocked, watchNewPages } from '../src/screens/compendium-ports';
import { describeSpecies, ecologyRole, realmBiome, realmModifiers, type Genome } from '@cf/domain-genome';
import { testPartsText } from '@cf/art-testparts';
import { COMPENDIUM_CATALOG } from '../src/screens/strings';
import { pseudoLocalize } from '../src/ui';
import { EARTH, captureSession, rosterFor } from './capture-support';
import { PARAGON_HOME, farPlant } from './care-support';
import { SOL, solWorld } from './landing-support';
import { NOW } from './save-support';
import { key } from './screen-map-support';
import { EARTH_PLACE, earthIndex, farBeast, held, shownStrings, withCompendium } from './screen-compendium-support';
import { pretendLayout, pretendSize, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();
pretendSize(400, 4000);
beforeEach(() => { vi.restoreAllMocks(); recordCanvasPainting(); document.getElementById('reveal')?.remove(); });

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
    expect([page.body().querySelector('.codex-chips'), page.rows(), page.shelves()]).toEqual([null, [], []]);
    // Only a press of the dock's button says the Compendium opened or closed (LEGACY 15354-15359).
    page.button.click();
    expect(page.opened).toEqual([{ open: true }, { open: false }]);
  });

  it('after a recorded tame of the Civet the Compendium holds one entry named Civet and the reveal shows once', async () => {
    // As the legacy game has it: a catch is said by its notice and its page waits on its shelf; no card opens itself
    // (`discoverSpecies` 14924-14946 calls no `showReveal`).
    expect(REVEALS_A_NEW_PAGE).toBe(false);
    const page = await withCompendium({ sessionSeed: civetSession() });
    const outcome = await tame(page);
    expect(outcome.kind === 'committed' && [outcome.facts.hit, outcome.facts.name]).toEqual([true, 'Civet']);
    expect([page.button.textContent, page.shelves(), page.rows(), reveal()]).toEqual(['Compendium1', ['Cave Fauna 1'], [], null]);
    page.shelf('Cave Fauna').click();
    expect([page.shelves(), page.rows(), page.row('Civet').querySelector('.codex-new') !== null]).toEqual([['Cave Fauna+ 1'], ['Civet'], true]);
    // The dock's button is lit for the catch, and for 450 ms (LEGACY `flashCodex` 15216-15220).
    expect([page.button.dataset.flash, DOCK_FLASH_MS]).toEqual(['true', 450]);
    await new Promise((resolve) => { setTimeout(resolve, DOCK_FLASH_MS + 30); });
    expect(page.button.dataset.flash).toBeUndefined();

    // As the plan has it, behind its one switch: the new page is revealed once, after it is stored.
    const other = await withCompendium({ sessionSeed: civetSession(), closed: true });
    const queue = new CompendiumRevealQueueV1({ document, blocked: () => revealBlocked(document, other.live) });
    const stop = watchNewPages({ bus: other.env.bus, live: () => other.live, reveal: queue, enabled: true });
    expect((await tame(other)).kind).toBe('committed');
    expect([reveal()!.hidden, reveal()!.querySelector('[data-sel="reveal-name"]')!.textContent, reveal()!.querySelector('[data-sel="reveal-title"]')!.textContent, queue.state()])
      .toEqual([false, 'Civet', 'Compendium specimen', { showing: other.live.codex[0]![0], queued: [] }]);
    reveal()!.click();
    expect(reveal()!.hidden).toBe(true);
    // Stored again with nothing new, nothing is revealed again.
    other.live.sndOn = !other.live.sndOn;
    await other.loop.request('settings');
    expect([reveal()!.hidden, queue.state()]).toEqual([true, { showing: null, queued: [] }]);
    stop();
    queue.dispose();
  });

  it('a reveal never stands over training or another modal: it waits, and shows on the next input after', async () => {
    const page = await withCompendium({ closed: true });
    expect([revealBlocked(document, { tutDone: true }), revealBlocked(document, { tutDone: false })]).toEqual([false, true]);
    const modal = document.createElement('dialog');
    modal.setAttribute('open', '');
    document.body.append(modal);
    expect(revealBlocked(document, { tutDone: true })).toBe(true);
    const queue = new CompendiumRevealQueueV1({ document, blocked: () => revealBlocked(document, page.live) });
    const stop = watchNewPages({ bus: page.env.bus, live: () => page.live, reveal: queue, enabled: true });
    page.live.codex = [held('Civet')];
    page.env.bus.emit('save:committed', { revision: 9 });
    expect([reveal()?.hidden ?? true, queue.state().queued.length]).toEqual([true, 1]);
    // Training begun over the waiting page holds it too.
    modal.remove();
    page.live.tutDone = false;
    document.body.click();
    await settled();
    expect(reveal()?.hidden ?? true).toBe(true);
    page.live.tutDone = true;
    document.body.click();
    await settled();
    expect([reveal()!.hidden, reveal()!.querySelector('[data-sel="reveal-name"]')!.textContent]).toEqual([false, 'Civet']);
    stop();
    queue.dispose();
    // A bred page waiting its turn is revealed as the hybrid it is.
    const bred = new CompendiumRevealQueueV1({ document, blocked: () => false });
    const watch = watchNewPages({ bus: page.env.bus, live: () => page.live, reveal: bred, enabled: true });
    page.live.codex = [...page.live.codex, [`s9`, { ...held('Platypus')[1], id: 's9', hybrid: true, g: { ...held('Platypus')[1].g, gen: 3 } }]];
    page.env.bus.emit('save:committed', { revision: 11 });
    expect([reveal()!.querySelector('[data-sel="reveal-title"]')!.textContent, reveal()!.querySelector('.reveal-kind')!.textContent]).toEqual(['Hybrid specimen', 'Hybrid · generation 3']);
    watch();
    bred.dispose();
    document.getElementById('reveal')?.remove();
    // Switched off, as the game ships, a stored page reveals nothing.
    const quiet = new CompendiumRevealQueueV1({ document, blocked: () => false });
    const off = watchNewPages({ bus: page.env.bus, live: () => page.live, reveal: quiet, enabled: false });
    page.live.codex = [...page.live.codex, held('Frog')];
    page.env.bus.emit('save:committed', { revision: 10 });
    expect(quiet.state()).toEqual({ showing: null, queued: [] });
    off();
    quiet.dispose();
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
    page.env.bus.emit('landing:arrived', { address: mars, regionKey: null, route: 'land', firstLanding: true });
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
    expect(training.body().querySelector('.codex-chips')).toBeNull();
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
    const colours = (): number => new Set(paintedBy(page.row('Frog').querySelector<HTMLCanvasElement>('canvas')!)).size;
    // No pack yet: the marked tile, two colours and the clear.
    expect(colours()).toBe(3);
    arrive([testPartsText()]);
    await settled();
    expect(colours()).toBeGreaterThan(3);
  });

  it('follows what is stored: a species stored while the Compendium is open joins its shelf and the dock\'s count', async () => {
    const page = await withCompendium({ sessionSeed: civetSession() });
    expect((await tame(page)).kind).toBe('committed');
    expect([page.button.textContent, page.shelves(), page.body().querySelector('[data-sel="codex-empty"]')]).toEqual(['Compendium1', ['Cave Fauna 1'], null]);
  });

  it('every string the list shows is in its catalogue, and another locale rewrites each', async () => {
    const codex = [held('Civet', { hurt: 0.4 }), held('Frog'), held('Platypus', { parents: [1, 2], gen: 2 })];
    const seen = new Set<string>();
    const empty = await withCompendium();
    for (const words of shownStrings(document.querySelector('#panel-compendium .panel-body')!)) seen.add(words);
    const page = await withCompendium({ codex, change: (state) => { state.scoutId = codex[0]![0]; } });
    page.q('[data-ck="Fauna"]').click();
    for (const words of shownStrings(document.querySelector('#panel-compendium .panel-body')!)) seen.add(words);
    expect(empty.button.textContent).toBe('Compendium0');
    expect([...seen].filter((words) => !COMPENDIUM_CATALOG.strings.includes(words)).sort()).toEqual([]);
    const pseudo = await withCompendium({ codex, change: (state) => { state.scoutId = codex[0]![0]; }, search: '?locale=qps-ploc' });
    pseudo.q('[data-ck="Fauna"]').click();
    expect([...shownStrings(document.querySelector('#panel-compendium .panel-body')!)].filter((words) => COMPENDIUM_CATALOG.strings.includes(words))).toEqual([]);
    expect([document.querySelector('#panel-compendium .sheet-title')!.textContent, pseudo.q<HTMLElement>('.codex-rows').getAttribute('aria-label')]).toEqual([pseudoLocalize('Compendium'), pseudoLocalize('Compendium species')]);
    // A shelf's name and a row's kind are the game's fixed words: the same word reads one way on the chip, the shelf and the row.
    expect([pseudo.q<HTMLElement>('.codex-shelf-name').textContent !== null && [...pseudo.body().querySelectorAll('.codex-shelf-name')].map((name) => name.textContent).includes(pseudoLocalize('Cave Fauna')), pseudo.row('Civet').querySelector('.codex-kind')!.textContent]).toEqual([true, pseudoLocalize('Fauna')]);
    expect([pseudo.q('[data-cr="3"]').textContent, pseudo.row('Civet').querySelector('.codex-scout')!.textContent, pseudo.row('Civet').querySelector('.codex-wound')!.textContent, [...pseudo.rows()].sort()])
      .toEqual([pseudoLocalize('Rare+'), pseudoLocalize('SCOUT'), pseudoLocalize('Injured'), ['Civet', 'Frog', 'Platypus']]);
    key(document, 'Escape');
    expect(pseudo.panels.openId()).toBeNull();
  });

  it('the page offers three states to the layout check: empty, nineteen species with every shelf open, and the Civet\'s card', async () => {
    const page = await withCompendium({ closed: true });
    const screen = page.registry.screens().find((one) => one.id === 'compendium')!;
    expect(screen.fixtures.map((fixture) => fixture.id)).toEqual(['compendium-empty', 'compendium-nineteen', 'compendium-detail-civet']);
    const ctx = { bus: page.env.bus, sizeClass: () => 'compact' as const, inputMode: () => 'touch' as const };
    const show = (index: number): void => { if (page.panels.openId() !== null) page.button.click(); screen.fixtures[index]!.setup(ctx); page.button.click(); };
    show(0);
    expect([page.button.textContent, page.body().querySelector('[data-sel="codex-empty"]') !== null]).toEqual(['Compendium0', true]);
    show(1);
    expect([page.button.textContent, page.rows().length, page.rows().includes('Civet'), page.shelves().every((shelf) => shelf.includes('+')), page.card()]).toEqual(['Compendium19', 19, true, true, null]);
    show(2);
    expect([page.rows().length, page.card()!.querySelector('[data-sel="codex-name"]')!.textContent]).toEqual([19, 'Civet']);
    // Closed, the Compendium shows the expedition's own pages again.
    page.button.click();
    page.button.click();
    expect(page.button.textContent).toBe('Compendium0');
  });
});
