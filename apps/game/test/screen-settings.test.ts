// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { testPartsText } from '@cf/art-testparts';
import { createMemoryBackend } from '@cf/persistence';
import { currentRegionOf } from '@cf/scene';
import { descentCamera, mapPicture, type MapFrame } from '../src/space';
import { REGISTRY, bootSave } from '../src/save/index';
import { SETTINGS_CATALOG } from '../src/screens/strings';
import { LOCALIZED_ATTRIBUTES, currentSheet, interfaceGaps, pseudoLocalize } from '../src/ui';
import { NOW, SOL_ROUTE, dump, seedCurrentSave } from './save-support';
import { bootPage, pretendLayout, pretendSize, runFrames, settled } from './shell-support';
import { paintedBy, recordCanvasPainting } from './support/fake-canvas';

recordCanvasPainting();
pretendLayout();

const stored = async (backend: Parameters<typeof dump>[0]) =>
  (await bootSave({ backend, registry: REGISTRY, wallNow: NOW, freshRoute: SOL_ROUTE })).state;

/** Every string a reader or the eye meets in an element: its text and the three localized attributes, leaving
 *  out the parts marked as data. */
function shownStrings(root: Element): Set<string> {
  const out = new Set<string>();
  const walker = document.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.nodeValue ?? '').trim();
    if (text && !n.parentElement!.closest('[data-l10n-skip]')) out.add(text);
  }
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('[data-l10n-skip]')) continue;
    for (const a of LOCALIZED_ATTRIBUTES) { const v = el.getAttribute(a); if (v) out.add(v); }
  }
  return out;
}

describe('Settings', () => {
  it('each Settings control changes its save field and the change is stored after the save loop runs', async () => {
    const page = await bootPage();
    page.openSettings();
    const before = { ...page.live };
    expect([before.sndOn, before.tipsOn, before.motionMode, before.fsMode, before.toneMode, before.fontMode]).toEqual([true, true, -1, '', '', '']);

    page.control('sound').click();
    page.control('tips').click();
    page.control('motion', '1').click();
    page.control('size', 'fs-xl').click();
    page.control('tone', 'tone-max').click();
    page.control('font', 'font-mono').click();
    const volume = page.panel().querySelector<HTMLInputElement>('[data-set="volume"]')!;
    volume.value = '35';
    volume.dispatchEvent(new Event('input', { bubbles: true }));
    await page.loop.flush();

    const after = await stored(page.backend);
    expect({ sndOn: after.sndOn, tipsOn: after.tipsOn, motionMode: after.motionMode, fsMode: after.fsMode, toneMode: after.toneMode, fontMode: after.fontMode, sfxVol: after.sfxVol })
      .toEqual({ sndOn: false, tipsOn: false, motionMode: 1, fsMode: 'fs-xl', toneMode: 'tone-max', fontMode: 'font-mono', sfxVol: 0.35 });
    // The panel shows the new values, and the page looks as they say.
    expect(page.control('sound').getAttribute('aria-pressed')).toBe('false');
    expect(page.control('size', 'fs-xl').getAttribute('aria-pressed')).toBe('true');
    expect(page.control('size', '').getAttribute('aria-pressed')).toBe('false');
    const root = document.documentElement;
    expect([root.style.fontSize, root.dataset.motion, root.style.getPropertyValue('--display-scale')]).toEqual(['17px', 'reduced', '3']);
    expect(root.style.getPropertyValue('--ui')).toContain('monospace');
    expect(root.style.getPropertyValue('--cf-space-2')).toBe('8px');
  });

  it('Star charts is off in a new game; a press turns it on, stores it, and the map then draws the orbit lines, the zone and the chart labels', async () => {
    pretendSize(800, 600);
    const page = await bootPage({ width: 800, height: 600 });
    page.live.motionMode = 1;
    runFrames(page, 80);
    const sheet = currentSheet();
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.map')!;
    const captions = (): string[] => [...document.querySelectorAll<HTMLElement>('.map-captions canvas')].map((c) => c.dataset.caption!);
    const picture = (charts: boolean): Array<number | null> => {
      const frame: MapFrame = {
        nav: page.nav.nav, cam: descentCamera('system', 600).to, view: { w: 800, h: 600 }, dpr: 1, time: 0, epoch: page.loop.publishedEpoch(),
        reach: currentRegionOf(0).r, charts, passes: { effects: page.live.fxOn, motion: false }, sized: true, solid: true, marks: true,
      };
      return Array.from(mapPicture(frame, sheet, { glyphs: [], icons: [], elements: [] }).pixels, (value) => (value === 0 ? null : sheet.palette.colours[value]!));
    };
    // The charts are the orbit lines and the zone: the two pictures differ, and each is the game's own.
    expect(picture(true)).not.toEqual(picture(false));
    const changes: string[] = [];
    page.env.bus.on('settings:changed', (event) => changes.push(event.field));

    page.openSettings();
    expect([page.live.chartsOn, page.control('charts').textContent, page.control('charts').getAttribute('aria-pressed')]).toEqual([false, 'Off', 'false']);
    expect(page.control('charts').title).toBe('Orbit paths, the habitable zone and chart labels in system view. Off keeps the sky looking like a universe.');
    // It stands after Motion, before the text controls.
    const order = [...page.panel().querySelectorAll('[data-set]')].map((control) => control.getAttribute('data-set'));
    expect(order.indexOf('charts')).toBe(order.lastIndexOf('motion') + 1);
    expect(paintedBy(canvas)).toEqual(picture(false));
    expect(captions()).not.toContain('habitable zone');

    page.control('charts').click();
    expect([page.live.chartsOn, page.control('charts').textContent, page.control('charts').getAttribute('aria-pressed')]).toEqual([true, 'On', 'true']);
    expect(changes).toEqual(['chartsOn']);
    runFrames(page, 2);
    expect(paintedBy(canvas)).toEqual(picture(true));
    expect(captions()).toEqual(expect.arrayContaining(['asteroid belt', 'habitable zone']));
    await page.loop.flush();
    expect((await stored(page.backend)).chartsOn).toBe(true);

    // Off again: the clean sky, stored as well.
    page.control('charts').click();
    runFrames(page, 2);
    expect([page.live.chartsOn, page.control('charts').textContent]).toEqual([false, 'Off']);
    expect(paintedBy(canvas)).toEqual(picture(false));
    expect(captions()).not.toContain('habitable zone');
    await page.loop.flush();
    expect((await stored(page.backend)).chartsOn).toBe(false);
  });

  it('a page opened on a save with Star charts on shows On and the charted map', async () => {
    pretendSize(800, 600);
    const first = await bootPage({ width: 800, height: 600 });
    first.openSettings();
    first.control('charts').click();
    await first.loop.flush();

    const page = await bootPage({ backend: first.backend, width: 800, height: 600 });
    runFrames(page, 80);
    expect(page.live.chartsOn).toBe(true);
    expect([...document.querySelectorAll<HTMLElement>('.map-captions canvas')].map((c) => c.dataset.caption)).toEqual(expect.arrayContaining(['asteroid belt', 'habitable zone']));
    page.openSettings();
    expect([page.control('charts').textContent, page.control('charts').getAttribute('aria-pressed')]).toEqual(['On', 'true']);
  });

  it('the two listening modes are kept on the device, not in the save, and the focus stays on the control pressed', async () => {
    const page = await bootPage();
    page.openSettings();
    const before = await dump(page.backend);
    page.control('mono').focus();
    page.control('mono').click();
    expect(document.activeElement).toBe(page.control('mono'));
    page.control('soft').click();
    expect([page.control('mono').getAttribute('aria-pressed'), page.control('soft').getAttribute('aria-pressed')]).toEqual(['true', 'true']);
    expect(JSON.parse(page.devicePreferenceRows.get('cf-v2-pixel/audio-accessibility/v1')!)).toEqual({ mono: true, reducedIntensity: true });
    await page.loop.flush();
    expect(await dump(page.backend)).toEqual(before);
  });

  it('Reset asks first; No changes nothing; Yes resets', async () => {
    const backend = createMemoryBackend();
    await seedCurrentSave(backend, 'Vega');
    const page = await bootPage({ backend });
    page.openSettings();
    const confirm = (): HTMLElement => document.getElementById('setresetconfirm')!;
    const before = await dump(backend);
    expect(confirm().hidden).toBe(true);

    page.control('reset').click();
    expect(confirm().hidden).toBe(false);
    expect(document.activeElement).toBe(page.control('reset-no'));
    page.control('reset-no').click();
    await settled();
    expect(confirm().hidden).toBe(true);
    expect(document.activeElement).toBe(page.control('reset'));
    expect([await dump(backend), page.reloads, (await stored(backend)).explorerName]).toEqual([before, 0, 'Vega']);

    page.control('reset').click();
    page.control('reset-yes').click();
    await settled();
    expect(page.reloads).toBe(1);
    const fresh = await stored(backend);
    expect(fresh.explorerName).not.toBe('Vega');
    expect(fresh.savedView).toEqual(page.nav.solRoute());
  });

  it('every Settings string exists in the catalogue; the pseudo-locale leaves none untranslated', async () => {
    const seen = new Set<string>();
    const states: Array<(page: Awaited<ReturnType<typeof bootPage>>) => Promise<void>> = [
      async () => undefined,
      async (page) => { for (const key of ['sound', 'mono', 'soft', 'charts', 'tips']) page.control(key).click(); page.control('reset').click(); },
      async (page) => { page.control('backup').click(); await settled(); },
      async (page) => { page.control('backup').click(); await settled(); page.chooser.answer = page.files[0]!.text; page.control('restore').click(); await settled(); },
      async (page) => { page.chooser.answer = '{broken'; page.control('restore').click(); await settled(); },
      async (page) => {
        page.control('backup').click();
        await settled();
        page.chooser.answer = JSON.stringify({ ...JSON.parse(page.files[0]!.text) as object, version: 2 });
        page.control('restore').click();
        await settled();
      },
      async (page) => { page.chooser.answer = 'x'.repeat(40_000_000); page.control('restore').click(); await settled(); },
      async (page) => { page.env.bus.emit('creature:gap', { key: 'k', gap: 'species:civet' }); },
      // The Nameplate rows unfolded, the name's editor open, and a name refused.
      async (page) => {
        page.control('nameplate').click();
        page.control('nameplate-rename').click();
        const name = page.panel().querySelector<HTMLInputElement>('[data-set="nameplate-name"]')!;
        name.value = '<>';
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await settled();
      },
      async (page) => { page.env.bus.emit('pack:status', { name: 'interface', state: 'standin', detail: 'absent' }); page.env.bus.emit('pack:status', { name: 'b', state: 'ready', detail: null }); page.env.bus.emit('pack:status', { name: 'c', state: 'refused', detail: 'wrong-hash' }); },
      // More packs not ready than Status names one by one.
      async (page) => { for (let i = 0; i < 10; i++) page.env.bus.emit('pack:status', { name: `species-${i}`, state: 'standin', detail: 'offline' }); },
      async (page) => { page.env.bus.emit('creature:catalogue', { packs: 2, refused: ['species-fish: line 1: bad name x'] }); },
    ];
    // What the browser answers about keeping the save changes one row's words and nothing else: every state is
    // reached once, and each of the other three answers is read on the panel as it opens.
    const visits: Array<[typeof states[number], 'kept' | 'not-kept' | 'unknown' | null]> = [
      ...states.map((reach): [typeof states[number], null] => [reach, null]),
      ...(['kept', 'not-kept', 'unknown'] as const).map((persisted): [typeof states[number], typeof persisted] => [states[0]!, persisted]),
    ];
    for (const [reach, persisted] of visits) {
      const page = await bootPage(persisted === null ? {} : { persist: { persisted, asked: persisted } });
      await settled();
      page.openSettings();
      await reach(page);
      for (const s of shownStrings(page.panel())) seen.add(s);
    }
    const held = createMemoryBackend();
    await seedCurrentSave(held);
    await held.apply([{ store: 'player', key: 'v5:player', value: '{broken' }]);
    const heldPage = await bootPage({ backend: held });
    heldPage.openSettings();
    for (const s of shownStrings(heldPage.panel())) seen.add(s);

    const known = new Set(SETTINGS_CATALOG.strings);
    // The close control is the panel manager's, and the title is drawn text: both are outside the catalogue's rows.
    expect([...seen].filter((s) => !known.has(s) && s !== 'Close Settings').sort()).toEqual([]);
    // Not reached by the states above: the drawn title, two that need a lost save or a loaded pack, and three that
    // screen-nameplate.test.ts holds: the two of the notice that welcomes a saved name (a notice is not in the
    // panel), and the words a locked colour adds to its rank's name (a line composed with the game's own word).
    const reached = new Set([...seen, 'Settings', 'Reload needed', 'From the art pack', 'Welcome,', 'The frontier is yours. Your name rides on everything you discover and share.', '— reach this rank to unlock']);
    expect(SETTINGS_CATALOG.strings.filter((s) => !reached.has(s))).toEqual([]);

    const page = await bootPage({ search: '?locale=qps-ploc' });
    page.openSettings();
    page.control('reset').click();
    const pseudo = shownStrings(page.panel());
    expect([...pseudo].filter((s) => known.has(s))).toEqual([]);
    expect(pseudo.has(pseudoLocalize('Reset expedition'))).toBe(true);
    expect(page.control('sound').getAttribute('aria-label')).toBe(pseudoLocalize('Sound'));
    // The title stands in the panel's header, in the page's language, and nowhere among the rows.
    expect([page.panel().querySelector('.sheet-head h2')!.textContent, page.panel().querySelector('.panel-body h2')]).toEqual([pseudoLocalize('Settings'), null]);
    // A localized control still does its job.
    page.control('sound').click();
    expect(page.live.sndOn).toBe(false);
  });

  it('Status shows the build, the save state, each pack and the missing art', async () => {
    // The count is the page's own, and earlier tests of this file drew pages of their own: it is counted from this boot.
    interfaceGaps.icons.length = 0;
    const page = await bootPage();
    page.openSettings();
    const facts = (): Record<string, string> => Object.fromEntries([...page.panel().querySelectorAll('[data-set="status"] .row')]
      .map((row) => [row.querySelector('.row-label')!.textContent!, [...row.querySelectorAll('.row-value')].map((v) => v.textContent).join(' ')]));
    expect(facts()).toMatchObject({ Build: 'test-build', Save: 'Stored on this device', 'Save revision': String(page.runtime.revision), 'Art packs': 'None listed', 'Interface art': 'Stand-in' });
    // The Star Atlas's, the Compendium's and the Missions' places in the dock, and the nameplate's mark, each ask for an icon the stand-in sheet does not draw yet: Status counts the four.
    expect([facts()['Missing icons'], [...new Set(interfaceGaps.icons)].sort()]).toEqual(['4', ['atlas', 'compendium', 'missions', 'rank']]);
    page.env.bus.emit('pack:status', { name: 'interface', state: 'refused', detail: 'wrong-hash' });
    expect([facts()['Art packs'], facts()['']]).toEqual(['0 of 1 ready', 'interface refused']);
    const revision = page.runtime.revision;
    page.control('sound').click();
    await page.loop.flush();
    expect(facts()['Save revision']).toBe(String(revision + 1));
  });

  it('Status counts the art packs in one row and names only those that are not ready: the refused first, eight at most, the rest counted', async () => {
    const page = await bootPage();
    page.openSettings();
    type Row = [string, string[]];
    const all = (): Row[] => [...page.panel().querySelectorAll('[data-set="status"] .row')]
      .map((row): Row => [row.querySelector('.row-label')!.textContent!, [...row.querySelectorAll('.row-value')].map((value) => value.textContent!)]);
    /** The rows of the art packs: from the one labelled so to the row before the interface art. */
    const packs = (): Row[] => all().slice(all().findIndex(([label]) => label === 'Art packs'), all().findIndex(([label]) => label === 'Interface art'));
    const told = (name: string, state: 'ready' | 'standin' | 'refused'): void => { page.env.bus.emit('pack:status', { name, state, detail: state === 'ready' ? null : 'absent' }); };
    expect(packs()).toEqual([['Art packs', ['None listed']]]);
    const before = all().length;
    // Several hundred packs, every one ready: one row, and Status no longer than it was.
    for (let i = 0; i < 300; i++) told(`species-quadruped-${i}`, 'ready');
    expect(packs()).toEqual([['Art packs', ['300 of 300 ready']]]);
    expect(all().length).toBe(before);
    // One absent and one refused: each named under the count with what it came to, the refused first.
    told('scene-temperate', 'standin');
    told('interface', 'refused');
    expect(packs()).toEqual([['Art packs', ['300 of 302 ready']], ['', ['interface', 'refused']], ['', ['scene-temperate', 'stand-in']]]);
    // Ten more absent, and a refused one told last: eight are named, the refused two first, and the rest are counted.
    for (let i = 0; i < 10; i++) told(`parts-growth-${i}`, 'standin');
    told('parts-shared', 'refused');
    expect(packs()).toEqual([
      ['Art packs', ['300 of 313 ready']],
      ['', ['interface', 'refused']], ['', ['parts-shared', 'refused']], ['', ['scene-temperate', 'stand-in']],
      ...[0, 1, 2, 3, 4].map((i): Row => ['', [`parts-growth-${i}`, 'stand-in']]),
      ['', ['5 more not ready']],
    ]);
    // A pack that comes to be ready leaves the names and joins the count.
    told('interface', 'ready');
    told('parts-growth-0', 'ready');
    expect(packs().slice(0, 3)).toEqual([['Art packs', ['302 of 313 ready']], ['', ['parts-shared', 'refused']], ['', ['scene-temperate', 'stand-in']]]);
    expect(packs().at(-1)).toEqual(['', ['3 more not ready']]);
    expect(packs().length).toBe(10);
    // The numbers and the names are data; the words between them are the page's language.
    const other = await bootPage({ search: '?locale=qps-ploc' });
    other.openSettings();
    for (let i = 0; i < 10; i++) other.env.bus.emit('pack:status', { name: `parts-growth-${i}`, state: i === 0 ? 'ready' : 'standin', detail: null });
    const shown = [...other.panel().querySelectorAll('[data-set="status"] .row')].map((row) => [...row.querySelectorAll('.row-value')].map((value) => value.textContent!));
    expect(shown).toContainEqual([`1 ${pseudoLocalize('of')} 10 ${pseudoLocalize('ready')}`]);
    expect(shown).toContainEqual(['parts-growth-1', pseudoLocalize('stand-in')]);
    expect(shown).toContainEqual([`1 ${pseudoLocalize('more not ready')}`]);
  });

  it('Status says how many packs the manifest lists from the start, before any is told and while they arrive', async () => {
    const page = await bootPage({ packsListed: 954 });
    page.openSettings();
    const row = (): string[] => [...page.panel().querySelectorAll('[data-set="status"] .row')].filter((one) => one.querySelector('.row-label')!.textContent === 'Art packs')
      .map((one) => [...one.querySelectorAll('.row-value')].map((value) => value.textContent!).join('|'));
    expect(row()).toEqual(['0 of 954 ready']);
    for (let i = 0; i < 149; i++) page.env.bus.emit('pack:status', { name: `species-quadruped-${i}`, state: 'ready', detail: null });
    expect(row()).toEqual(['149 of 954 ready']);
    page.env.bus.emit('pack:status', { name: 'interface', state: 'refused', detail: 'wrong-hash' });
    expect(row()).toEqual(['149 of 954 ready']);
    // More packs told than the page was said to list (a page not told the count): the count is at least those told.
    const bare = await bootPage({ packsListed: 2 });
    bare.openSettings();
    for (let i = 0; i < 3; i++) bare.env.bus.emit('pack:status', { name: `p${i}`, state: 'ready', detail: null });
    expect([...bare.panel().querySelectorAll('[data-set="status"] .row-value')].map((value) => value.textContent)).toContain('3 of 3 ready');
  });

  it('the page offers Status with many art packs, some of them not ready, to the layout check', async () => {
    const page = await bootPage();
    const fixture = page.registry.screens().find((screen) => screen.id === 'settings')!.fixtures.find((state) => state.id === 'settings-packs')!;
    fixture.setup({ bus: page.env.bus, sizeClass: () => 'compact', inputMode: () => 'touch' });
    page.openSettings();
    const rows = [...page.panel().querySelectorAll('[data-set="status"] .row')].map((row) => [...row.querySelectorAll('.row-value')].map((value) => value.textContent!));
    const at = rows.findIndex((row) => / ready$/.test(row[0] ?? ''));
    // The count, eight names (the longest name a pack has among them) and the row of the rest.
    expect(rows[at]).toEqual(['120 of 134 ready']);
    expect(rows.slice(at + 1, at + 9).map((row) => row[1])).toEqual(['refused', 'refused', ...Array.from({ length: 6 }, () => 'stand-in')]);
    expect(rows.slice(at + 1, at + 9).some((row) => row[0] === 'parts-quadruped-medium-nearLimbs-flipper-fourwinged')).toBe(true);
    expect(rows[at + 9]).toEqual(['6 more not ready']);
  });

  it('Status lists each parts pack the catalogue left out, under the art packs, by its name and in the parser\'s words', async () => {
    type Booted = Awaited<ReturnType<typeof bootPage>>;
    /** Every row of Status, top to bottom: its label and its values. */
    const rows = (page: Booted): Array<[string, string[]]> => [...page.panel().querySelectorAll('[data-set="status"] .row')]
      .map((row) => [row.querySelector('.row-label')!.textContent!, [...row.querySelectorAll('.row-value')].map((value) => value.textContent!)]);
    const labels = (page: Booted): string[] => rows(page).map(([label]) => label);
    const BEFORE = ['Build', 'Save', 'Save revision'];
    const AFTER = ['Interface art', 'Missing letters', 'Missing icons', 'Missing map art', 'Missing creature art'];
    // A page whose second parts text gives a part of the first again: the line is on Status as the panel opens,
    // once, between the art packs and the interface art.
    const texts = [testPartsText(), 'part quadruped/torso/sturdy/medium/v0\nframe rest anchor=0,0\n22\n'];
    const page = await bootPage({ parts: texts, partsNames: ['parts-quadruped-medium', 'species-fish'] });
    await settled();
    page.openSettings();
    const line = 'species-fish: line 1: duplicate id quadruped/torso/sturdy/medium/v0';
    expect(rows(page).slice(3, 5)).toEqual([['Art packs', ['None listed']], ['Art left out', [line]]]);
    expect(labels(page)).toEqual([...BEFORE, 'Art packs', 'Art left out', ...AFTER]);
    // What a pack came to, told later, leaves the line where it is.
    page.env.bus.emit('pack:status', { name: 'species-fish', state: 'ready', detail: null });
    expect(rows(page).slice(3, 5)).toEqual([['Art packs', ['1 of 1 ready']], ['Art left out', [line]]]);
    expect(labels(page)).toEqual([...BEFORE, 'Art packs', 'Art left out', ...AFTER]);

    // A page whose texts are all taken shows no such row.
    const clean = await bootPage({ parts: [testPartsText()], partsNames: ['parts-quadruped-medium'] });
    await settled();
    clean.openSettings();
    expect(labels(clean)).toEqual([...BEFORE, 'Art packs', ...AFTER]);
    // Drawn as the word arrives: every line whole and once, the label on the first alone. A line of any length is
    // shown to its end, and one with no words after its pack's name, or with none at all, still has its row.
    const long = `species-quadruped-2: line 4: bad name ${'x'.repeat(240)}`;
    const said = [long, 'species-fish: ', '', 'parts-growth: line 9: unknown directive \'leaf\''];
    clean.env.bus.emit('creature:catalogue', { packs: 5, refused: said });
    const shown = (): Array<[string, string[]]> => rows(clean).slice(4, -AFTER.length);
    expect(long.length).toBeGreaterThan(200);
    expect(shown()).toEqual([['Art left out', [long]], ['', ['species-fish: ']], ['', ['']], ['', [said[3]]]]);
    expect(labels(clean)).toEqual([...BEFORE, 'Art packs', 'Art left out', '', '', '', ...AFTER]);
    clean.env.bus.emit('pack:status', { name: 'parts-growth', state: 'refused', detail: 'wrong-hash' });
    clean.env.bus.emit('creature:gap', { key: 'k', gap: 'species:civet' });
    // The refused pack is named in a row of its own under the count, and the lines left out follow as they were.
    expect(rows(clean).slice(3, 5)).toEqual([['Art packs', ['0 of 1 ready']], ['', ['parts-growth', 'refused']]]);
    expect(rows(clean).slice(5, -AFTER.length)).toEqual([['Art left out', [long]], ['', ['species-fish: ']], ['', ['']], ['', [said[3]]]]);
    // A clean catalogue takes the rows away.
    clean.env.bus.emit('creature:catalogue', { packs: 5, refused: [] });
    expect(labels(clean)).toEqual([...BEFORE, 'Art packs', '', ...AFTER]);
    // The lines are data: the page's language leaves them as they are, and gives the label its own words.
    const other = await bootPage({ search: '?locale=qps-ploc', parts: texts, partsNames: ['parts-quadruped-medium', 'species-fish'] });
    await settled();
    other.openSettings();
    expect([...other.panel().querySelectorAll('[data-set="status"] .row')].map((row) => row.textContent).filter((text) => text!.includes('species-fish'))).toEqual([`${pseudoLocalize('Art left out')}${line}`]);
  });

  it('the page offers Status with ten kinds of missing creature art to the layout check', async () => {
    const page = await bootPage();
    const fixture = page.registry.screens().find((screen) => screen.id === 'settings')!.fixtures.find((state) => state.id === 'settings-gaps')!;
    fixture.setup({ bus: page.env.bus, sizeClass: () => 'compact', inputMode: () => 'touch' });
    page.openSettings();
    const kinds = [...page.panel().querySelectorAll<HTMLElement>('[data-gap-kind]')].map((row) => [row.dataset.gapKind, row.textContent]);
    expect([kinds.length, new Set(kinds.map(([kind]) => kind)).size, kinds.every(([, count]) => count === '1')]).toEqual([10, 10, true]);
    // And one parts pack left out, in the parser's own words at the length they reach: the layout check lays the row out.
    const leftOut = [...page.panel().querySelectorAll('[data-set="status"] .row')].filter((row) => row.querySelector('.row-label')!.textContent === 'Art left out').map((row) => row.querySelector('.row-value')!.textContent);
    expect(leftOut).toEqual(['species-quadruped-2: part quadruped/headFeature/hornlet-sturdy/medium/v0 frame walk-3 line 182440: layer accent has 3 rows, frame has 14']);
  });

  it('Status lists the gaps in creature pictures by kind, each with the number of different gaps of that kind', async () => {
    const page = await bootPage();
    page.openSettings();
    const rows = (): string[][] => [...page.panel().querySelectorAll('[data-set="status"] [data-gap-kind]')]
      .map((value) => [value.getAttribute('data-gap-kind')!, value.textContent!]);
    const label = (): string[] => [...page.panel().querySelectorAll('[data-set="status"] .row')]
      .filter((row) => row.querySelector('.row-label')!.textContent === 'Missing creature art')
      .map((row) => [...row.querySelectorAll('.row-value')].map((v) => v.textContent).join(' '));
    expect([rows(), label()]).toEqual([[], ['None']]);
    for (const gap of ['species:civet', 'fallback:flora/medium', 'species:frog', 'species:civet', 'attach:eye0']) page.env.bus.emit('creature:gap', { key: 'k', gap });
    // Drawn again as the gaps arrive, the kinds in the order of the alphabet.
    expect(rows()).toEqual([['attach', '1'], ['fallback', '1'], ['species', '2']]);
    expect(label()).toEqual(['attach 1']);
    // A kind and its number are data: the page's language leaves them as they are.
    const other = await bootPage({ search: '?locale=qps-ploc' });
    other.env.bus.emit('creature:gap', { key: 'k', gap: 'species:civet' });
    other.openSettings();
    expect([...other.panel().querySelectorAll('[data-set="status"] [data-gap-kind]')].map((v) => v.closest('.row')!.textContent)).toEqual([`${pseudoLocalize('Missing creature art')}species1`]);
  });
});
