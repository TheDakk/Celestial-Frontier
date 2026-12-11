import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkSceneKit, formatSceneReport, isSceneKitText } from '../tools/check-scene.mjs';
import { checkPurity } from '../tools/purity-check.mjs';

const PACK_TOOL = fileURLToPath(new URL('../tools/check-pack.mjs', import.meta.url));
const kitPath = (route: string): string => fileURLToPath(new URL(`../packages/art-testparts/src/scene-test-${route}.txt`, import.meta.url));
const KIT_PATH = kitPath('land');
const PARTS_PATH = fileURLToPath(new URL('../packages/art-testparts/src/quadruped.txt', import.meta.url));
const KIT = readFileSync(KIT_PATH, 'utf8');
/** The placeholder kits of the other routes. */
const [ISLAND, ABYSS, DECK] = ['island', 'abyss', 'deck'].map((route) => readFileSync(kitPath(route), 'utf8')) as [string, string, string];
const REEF = readFileSync(kitPath('reef'), 'utf8');
const LAND = KIT;
const HOLE = 'no layer draws it in every alternate and at every drift';
const planted = (from: string | RegExp, to: string, text = KIT): string => {
  const next = text.replace(from, to);
  expect(next, `nothing to replace: ${String(from)}`).not.toBe(text);
  return next;
};
/** The text with one layer's alternates rewritten: `change` is given each alternate's rows and its number from 0. */
const alternatesOf = (text: string, head: string, change: (rows: string[], k: number) => string[]): string => {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.startsWith(head));
  expect(from, `no line starts ${head}`).toBeGreaterThanOrEqual(0);
  let to = lines.findIndex((l, i) => i > from && (l.startsWith('layer ') || l.startsWith('route ')));
  if (to === -1) to = lines.length;
  const blocks = lines.slice(from + 1, to).join('\n').split('\n\n');
  const out = blocks.map((block, k) => { const [alt, ...rows] = block.split('\n').filter((l) => l !== ''); return [alt!, ...change(rows, k)].join('\n'); });
  return [...lines.slice(0, from + 1), out.join('\n\n'), ...lines.slice(to)].join('\n');
};
/** The text without one layer. */
const withoutLayer = (text: string, head: string): string => {
  const lines = text.split('\n');
  const from = lines.findIndex((l) => l.startsWith(head));
  expect(from, `no line starts ${head}`).toBeGreaterThanOrEqual(0);
  const to = lines.findIndex((l, i) => i > from && (l.startsWith('layer ') || l.startsWith('route ')));
  lines.splice(from, (to === -1 ? lines.length : to) - from);
  return lines.join('\n');
};
const problemsOf = (text: string): string[] => {
  const report = checkSceneKit(text);
  expect(report.parseErrors, 'the kit is read').toEqual([]);
  return report.problems;
};
const SUMMARY = 'summary: kit temperate, canvas 640x400, routes land, 9 layers, 23 alternates, 11 ramps, 15 slots\n';

describe('checkSceneKit', () => {
  it('the placeholder kits check OK, each the one route of its biome', () => {
    const report = checkSceneKit(KIT);
    expect(report).toEqual({
      ok: true, parseErrors: [], problems: [], info: [],
      summary: { biome: 'temperate', height: 400, routes: ['land'], layers: 9, alternates: 23, ramps: 11, slots: 15 },
    });
    expect(formatSceneReport(report)).toBe(`check-scene: OK\n${SUMMARY}`);
    for (const route of ['island', 'reef', 'abyss', 'deck']) {
      const other = checkSceneKit(readFileSync(kitPath(route), 'utf8'));
      expect([route, other.ok, other.problems, other.info, other.summary?.routes]).toEqual([route, true, [], [], [route]]);
    }
  });

  it('a kit that cannot be read reports every fault of the reading, and nothing else', () => {
    const text = planted('wide=80,130', 'wide=80,131');
    const report = checkSceneKit(text);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([]);
    expect(report.summary).toBeNull();
    expect(report.parseErrors).toHaveLength(1);
    expect(report.parseErrors[0]).toMatch(/^line \d+: cut wide 80,131 is outside the canvas 640x400 \(the cut is 480x270\)$/);
    const two = checkSceneKit(planted('slot ground0 ground 260 345', 'slot ground0 ground 260 310', planted('3c6eaa', 'zzzzzz')));
    expect(two.parseErrors.map((f) => f.replace(/^line \d+: /, ''))).toEqual([
      "'zzzzzz' is not a colour: write six hex digits, as in 3c6eaa",
      'ground slot ground0 stands on row 310, inside the water band (rows 301 to 329): only a water slot, a shore slot or an air slot low over the water is in the band',
    ]);
    expect(formatSceneReport(two).split('\n')).toHaveLength(4);
    expect(formatSceneReport(two).startsWith('check-scene: FAILED\nerror: line ')).toBe(true);
  });

  it('a kit holds the one route the game lands on in its biome, and no other', () => {
    const never = (biome: string, asked: string): string => `route land: the game never lands in ${biome} on this route (it lands on ${asked}): it would never be shown; a kit holds the one route of its biome`;
    // The open sea is landed on by the island route; a gas world's banded deck by the deck route.
    expect(problemsOf(planted('scene temperate', 'scene opensea', LAND))).toEqual(['kit opensea: the game lands in opensea on the island route, and the kit has no island route (it has land)', never('opensea', 'island')]);
    expect(problemsOf(planted('scene temperate', 'scene banded', LAND))).toEqual(['kit banded: the game lands in banded on the deck route, and the kit has no deck route (it has land)', never('banded', 'deck')]);
    expect(problemsOf(planted('scene temperate', 'scene meadow', LAND))[0]).toMatch(/^kit meadow: not a biome of the game \(the 43 keys: temperate, savanna, /);
    // A temperate kit is the land route only: an island route in it would never be shown.
    const both = `${LAND}\n${ISLAND.slice(ISLAND.indexOf('route island '))}`;
    expect(problemsOf(both)).toEqual(['route island: the game never lands in temperate on this route (it lands on land): it would never be shown; a kit holds the one route of its biome']);
  });

  it.each([
    ['a ramp nothing draws in', planted('ramp mark day', `${['day', 'dusk', 'night', 'storm', 'snow'].map((l) => `ramp spare ${l} 000000 111111 222222 333333`).join('\n')}\nramp mark day`), ['ramp spare: no layer and no water band draws in it']],
    ['a place no stage shows', planted('slot ground2 ground 500 345', 'slot ground2 ground 600 345\nslot ground3 ground 500 345'), ['route land: slot ground2 at 600,345 is in neither cut']],
    // Column 100 is in the wide cut alone (80 to 559), whose rows start at 130.
    ['a place above its cut', planted('slot air1 air 450 160', 'slot air1 air 100 100'), ['route land: slot air1 at 100,100 is in neither cut']],
    ['a plant\'s place in the sky', planted('slot flora0 flora 200 350', 'slot flora0 flora 200 10'), ['route land: flora slot flora0 at 200,10 is not on the ground layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of ground draws that pixel']],
    ['a herd animal\'s place above the middle range', planted('slot herd0 herd 150 275', 'slot herd0 herd 150 240'), ['route land: herd slot herd0 at 150,240 is not on the middle layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of middle draws that pixel']],
    ['a road\'s foot off the ground', planted('slot road0 road 240 398', 'slot road0 road 240 280'), ['route land: road slot road0 at 240,280 is not on the ground layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of ground draws that pixel']],
    ['too few creatures\' places in the wide cut', planted('slot ground2 ground 500 345\n', ''), ['route land: 2 ground slots are in the wide cut and the game stands 3 there: add 1']],
    ['no creature\'s place in the tall cut', planted('slot ground0 ground 260 345', 'slot ground0 ground 100 345').replace('slot ground1 ground 400 345', 'slot ground1 ground 480 345'), ['route land: 0 ground slots are in the tall cut and the game stands 1 there: add 1']],
    ['no horizon', planted(' horizon=250', ''), ['route land: no horizon: write horizon=<row> on the route line, the row where the sky meets the land; the sun, the moons, a ring and an aurora are placed above it']],
    ['nothing for a lifeless world where the biome has plants', withoutLayer(KIT, 'layer far-growth ').replace('bare grass soil\n', ''), ['ramp leaf: no layer and no water band draws in it', 'route land: nothing changes on a world with no plant life: temperate has plants, and a lifeless world shows the place bare; draw the plants in far-growth, middle-growth, near-growth or frame-growth, or give the ground\'s grass a bare line (bare <ramp> <ramp>)']],
    ['growth drawn in the rock\'s ramp', planted('repeat=1 ramps=leaf', 'repeat=1 ramps=hill'), ['ramp leaf: no layer and no water band draws in it', 'route land: layer far-growth draws in ramp hill, which layer far also draws in: growth has ramps of its own, so a world\'s leaf colour can be turned without touching the rest']],
    ['growth drawn in the water\'s ramp', planted('repeat=1 ramps=leaf', 'repeat=1 ramps=water'), ['ramp leaf: no layer and no water band draws in it', 'route land: layer far-growth draws in ramp water, which the water band also draws in: growth has ramps of its own, so a world\'s leaf colour can be turned without touching the rest']],
    ['the deep without its shafts', withoutLayer(ABYSS, 'layer shafts '), ['route abyss: no shafts layer: the deep always has its shafts of light']],
    // The sea floor's own life stands on the floor: a reef and the deep hold two creatures' places and a plant's.
    ['a deep with one place on its floor', planted('slot ground1 ground 380 345\n', '', ABYSS), ['route abyss: 1 ground slot is in the wide cut and the game stands 2 there: add 1']],
    ['a deep with no plant\'s place', planted('slot flora0 flora 230 340\n', '', ABYSS), ['route abyss: 0 flora slots are in the wide cut and the game stands 1 there: add 1']],
    ['a reef with one place on its floor', planted('slot ground1 ground 420 335\n', '', REEF), ['route reef: 1 ground slot is in the wide cut and the game stands 2 there: add 1']],
    ['a reef with no place on its floor', planted('slot ground1 ground 420 335\n', '', planted('slot ground0 ground 250 335\n', '', REEF)), ['route reef: 0 ground slots are in the wide cut and the game stands 2 there: add 2', 'route reef: 0 ground slots are in the tall cut and the game stands 1 there: add 1']],
    ['no ice for a frozen world', withoutLayer(KIT, 'layer ice '), ['ramp ice: no layer and no water band draws in it', 'route land: no ice layer: the band is ice on a world whose water is frozen']],
    ['no dry bed for a world with no water', withoutLayer(KIT, 'layer dry '), ['route land: no dry layer: the band is a dry bed on a world with no water']],
    ['an alternate that draws nothing', alternatesOf(KIT, 'layer far-growth ', (rows, k) => (k === 0 ? rows.map((r) => '.'.repeat(r.length)) : rows)), ['route land: layer far-growth alternate 1 draws nothing']],
    ['three alternates that are one drawing', alternatesOf(KIT, 'layer middle ', (rows) => rows.map((r) => (r.includes('3') ? r : '6'.repeat(r.length)))), ['route land: layer middle alternates 1 and 2 are the same drawing: each alternate is a different view', 'route land: layer middle alternates 1 and 3 are the same drawing: each alternate is a different view']],
    ['a mesh of single pixels', alternatesOf(KIT, 'layer dry ', (rows) => rows.map((r, y) => Array.from(r, (_, x) => ((x + y) % 2 === 0 ? '1' : '2')).join(''))), ['route land: layer dry alternate 1: a mesh of single pixels at column 0, row 0 of the drawing: shade with solid stepped clusters, never dots or a checker']],
    ['an ice that does not cover the band', alternatesOf(KIT, 'layer ice ', (rows) => rows.map((r, y) => (y === 5 ? `....${r.slice(4)}` : r))), ['route land: layer ice alternate 1 leaves 60 pixels of the water band undrawn, the first at column 96, row 306 of the canvas: it covers the whole band the cuts show']],
    ['a dry bed that does not cover the band', alternatesOf(KIT, 'layer dry ', (rows) => rows.map((r, y) => (y === 5 ? `....${r.slice(4)}` : r))), ['route land: layer dry alternate 1 leaves 60 pixels of the water band undrawn, the first at column 96, row 306 of the canvas: it covers the whole band the cuts show']],
  ])('reports %s', (_what, text, problems) => {
    const report = checkSceneKit(text);
    expect(report.parseErrors).toEqual([]);
    expect(report.problems).toEqual(problems);
    expect(report.ok).toBe(false);
    expect(formatSceneReport(report).split('\n').slice(0, 2)).toEqual(['check-scene: FAILED', `error: ${problems[0]}`]);
  });

  it('a route with no places at all is told each place it needs', () => {
    const none = LAND.split('\n').filter((l) => !l.startsWith('slot ')).join('\n');
    expect(problemsOf(none)).toEqual([
      'route land: 0 flora slots are in the wide cut and the game stands 2 there: add 2',
      'route land: 0 ground slots are in the wide cut and the game stands 3 there: add 3',
      'route land: 0 water slots are in the wide cut and the game stands 1 there: add 1',
      'route land: 0 air slots are in the wide cut and the game stands 1 there: add 1',
      'route land: 0 herd slots are in the wide cut and the game stands 2 there: add 2',
      'route land: 0 settlement slots are in the wide cut and the game stands 1 there: add 1',
      'route land: 0 titan slots are in the wide cut and the game stands 1 there: add 1',
      'route land: 0 road slots are in the wide cut and the game stands 1 there: add 1',
      'route land: 0 flora slots are in the tall cut and the game stands 1 there: add 1',
      'route land: 0 ground slots are in the tall cut and the game stands 1 there: add 1',
    ]);
  });

  it('an alternate that no cut shows is reported with where it is and where the cuts are', () => {
    // The frame's three alternates moved to column 10: left of the wide cut (from 80) and of the tall cut (from 174).
    const hidden = problemsOf(KIT.replace('alt x=280', 'alt x=10').replace('alt x=290', 'alt x=10').replace('alt x=296', 'alt x=10'));
    expect(hidden).toEqual([
      'route land: layer frame alternate 1 is outside both cuts (columns 10 to 69, rows 370 to 399): it is never seen; the wide cut is columns 80 to 559, rows 130 to 399',
      'route land: layer frame alternate 2 is outside both cuts (columns 10 to 49, rows 364 to 399): it is never seen; the wide cut is columns 80 to 559, rows 130 to 399',
      'route land: layer frame alternate 3 is outside both cuts (columns 10 to 29, rows 358 to 399): it is never seen; the wide cut is columns 80 to 559, rows 130 to 399',
    ]);
    // A landmark that drifts out of sight on some worlds is found at the drift that hides it.
    const drifting = problemsOf(KIT.replace('alt x=280', 'alt x=500').replace('line=399 repeat=0 ramps=stone,mark', 'line=399 repeat=0 ramps=stone,mark drift=70'));
    expect(drifting).toEqual(['route land: layer frame alternate 1 is outside both cuts when it drifts 60 (columns 560 to 619, rows 370 to 399): it is never seen; the wide cut is columns 80 to 559, rows 130 to 399']);
  });

  it('a water band wholly under the ground is reported', () => {
    // The band moved down into the ground's rows (330 to 399), with the places moved to suit.
    let text = LAND.replace('water 301 329 water', 'water 331 359 water');
    text = text.replace(/slot (water\d) water (\d+) \d+/g, 'slot $1 water $2 340').replace(/slot (ground\d) ground (\d+) \d+/g, 'slot $1 ground $2 375').replace(/slot (flora\d) flora (\d+) \d+/g, 'slot $1 flora $2 385');
    const problems = problemsOf(text);
    for (const k of [1, 2, 3]) expect(problems).toContain(`route land: the water band (rows 331 to 359) is wholly under the ground layer in alternate ${k}: nothing of it shows; leave the water see-through in the ground`);
    expect(problemsOf(LAND)).toEqual([]);
  });

  it('a scene with a hole in it is reported: every pixel of both cuts is drawn, whichever alternates a world picks', () => {
    // The land route's sky no longer repeats: it is one strip 8 wide at the canvas's left edge, which no cut shows.
    const strip = problemsOf(planted('layer sky line=399 repeat=1', 'layer sky line=399 repeat=0'));
    expect(strip).toHaveLength(5);
    expect(strip.slice(0, 3).every((p) => /^route land: layer sky alternate \d is outside both cuts \(columns 0 to 7, rows 0 to 399\)/.test(p))).toBe(true);
    expect(strip[3]).toMatch(/^route land: wide cut: \d+ pixels that some world would show empty, the first at column 80, row 130 of the canvas; sky alternate 1 leaves it open: no layer draws it in every alternate and at every drift$/);
    expect(strip[4]).toMatch(/^route land: tall cut: \d+ pixels that some world would show empty, the first at column 174, row 0 of the canvas/);
  });

  it('a hole in one alternate of many is found, whichever it is: no world is sampled', () => {
    // Twelve skies, each a different drawing; one row of one of them is left empty. Every one of the twelve is tried as the one.
    const sky = (hole: number): string => {
      const lines = LAND.split('\n');
      const from = lines.findIndex((l) => l.startsWith('layer sky '));
      const to = lines.findIndex((l, i) => i > from && l.startsWith('layer '));
      const alts = Array.from({ length: 12 }, (_, k) => ['alt', ...Array.from({ length: 400 }, (_, y) => (k === hole && y === 200 ? '........' : String(1 + ((y >> (3 + k % 5)) + k) % 4).repeat(8)))].join('\n'));
      return [...lines.slice(0, from + 1), alts.join('\n\n'), ...lines.slice(to)].join('\n');
    };
    expect(problemsOf(sky(-1))).toEqual([]);
    for (let hole = 0; hole < 12; hole++) {
      // The message names the sky that leaves the row open.
      expect(problemsOf(sky(hole)), `the hole is in sky ${hole + 1}`).toEqual([
        `route land: wide cut: 480 pixels that some world would show empty, the first at column 80, row 200 of the canvas; sky alternate ${hole + 1} leaves it open: ${HOLE}`,
        `route land: tall cut: 292 pixels that some world would show empty, the first at column 174, row 200 of the canvas; sky alternate ${hole + 1} leaves it open: ${HOLE}`,
      ]);
    }
  });

  it('a hole that only a drift opens is found: an alternate is tried at every place it can drift to', () => {
    // Row 200 of the sky is empty. One strip of the far layer, 616 wide, covers it from column 0, and drifts up to 24:
    // drifted, it uncovers the columns to its left. Both cuts start at the canvas corner.
    const lights = ['day', 'dusk', 'night', 'storm', 'snow'];
    const kit = (drift: string): string => [
      'scene temperate height=400', ...lights.map((l) => `ramp a ${l} 101010 202020 303030 404040`),
      'route land wide=0,0 tall=0,0',
      'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, (_, y) => (y === 200 ? '.' : String(v))), '']),
      `layer far line=200 repeat=0 ramps=a${drift}`, ...[1, 2, 3].flatMap((v) => ['alt', String(v).repeat(616), '']),
      ...['middle', 'near', 'ground', 'frame'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, ...[1, 2, 3].flatMap((v) => ['alt', String(v), ''])]),
    ].join('\n');
    const holes = (text: string): string[] => problemsOf(text).filter((p) => p.includes('would show empty'));
    expect(holes(kit(''))).toEqual([]);
    expect(holes(kit(' drift=24'))).toEqual([
      'route land: wide cut: 24 pixels that some world would show empty, the first at column 0, row 200 of the canvas; sky alternate 1 leaves it open: no layer draws it in every alternate and at every drift',
      'route land: tall cut: 24 pixels that some world would show empty, the first at column 0, row 200 of the canvas; sky alternate 1 leaves it open: no layer draws it in every alternate and at every drift',
    ]);
  });

  it('the water band is filled by what it mirrors: a band no layer draws is no hole, unless what it mirrors is one', () => {
    const lights = ['day', 'dusk', 'night', 'storm', 'snow'];
    // The sky is drawn on every row but those listed; the band is rows 200 to 209 and mirrors rows 190 to 199.
    const kit = (empty: readonly number[]): string => [
      'scene temperate height=400', ...lights.map((l) => `ramp a ${l} 101010 202020 303030 404040`),
      'route land wide=0,0 tall=0,0', 'water 200 209 a',
      'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, (_, y) => (empty.includes(y) ? '.' : String(v))), '']),
      ...['far', 'middle', 'near', 'ground', 'frame'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, ...[1, 2, 3].flatMap((v) => ['alt', String(v), ''])]),
    ].join('\n');
    const band = [200, 201, 202, 203, 204, 205, 206, 207, 208, 209];
    const holes = (text: string): string[] => problemsOf(text).filter((p) => p.includes('would show empty'));
    expect(holes(kit(band))).toEqual([]);
    // Row 195 is empty too: it is a hole, and so is row 204, which mirrors it.
    expect(holes(kit([...band, 195]))).toEqual([
      'route land: wide cut: 960 pixels that some world would show empty, the first at column 0, row 195 of the canvas; sky alternate 1 leaves it open: no layer draws it in every alternate and at every drift',
      'route land: tall cut: 584 pixels that some world would show empty, the first at column 0, row 195 of the canvas; sky alternate 1 leaves it open: no layer draws it in every alternate and at every drift',
    ]);
  });

  it('a place only one of the two cuts shows is no fault, whichever cut it is', () => {
    // flora2 of the land route stands at column 520: outside the tall cut (174 to 465) and inside the wide one (80 to 559).
    expect(checkSceneKit(KIT).problems).toEqual([]);
    // Row 50 is above the wide cut (from 130) and inside the tall one (from 0).
    expect(problemsOf(planted('slot air1 air 450 160', 'slot air1 air 300 50\nslot air2 air 450 160'))).toEqual([]);
  });

  it('a region\'s air needs its layer: the game shows mist and drifting ash on a volcanic isle', () => {
    expect(problemsOf(planted('scene opensea', 'scene volcisle', ISLAND))).toEqual(['route island: no mist layer: the game shows mist in volcisle', 'route island: no drift layer: the game shows ash in volcisle']);
  });

  it('growth may share a leaf ramp: one that has a bare line is the plants\' own already', () => {
    // The ground's grass has a bare line; the far range's growth may draw in it beside its own ramp.
    expect(problemsOf(planted('repeat=1 ramps=leaf', 'repeat=1 ramps=leaf,grass'))).toEqual([]);
  });

  it('growth alone answers for a lifeless world: a kit with a growth layer needs no bare line', () => {
    expect(problemsOf(planted('bare grass soil\n', ''))).toEqual([]);
  });

  it('a bare line answers for a lifeless world only when the ground is drawn in its ramp', () => {
    const nothing = 'route land: nothing changes on a world with no plant life: temperate has plants';
    const noGrowth = withoutLayer(KIT, 'layer far-growth ');
    expect(problemsOf(noGrowth).filter((p) => p.startsWith(nothing))).toEqual([]);
    // The clouds shown as sky: the ground never changes.
    expect(problemsOf(planted('bare grass soil', 'bare cloud sky', noGrowth)).filter((p) => p.startsWith(nothing))).toHaveLength(1);
  });

  it('a ramp is not shown bare in a ramp growth draws in: a lifeless world has no leaves', () => {
    expect(problemsOf(planted('bare grass soil', 'bare grass leaf'))).toEqual(['route land: bare grass leaf: layer far-growth draws in ramp leaf, and a world with no plant life has no growth: show grass as a ramp of the bare place']);
  });

  it('growth has no ramp of the air\'s either', () => {
    const vapour = ['day', 'dusk', 'night', 'storm', 'snow'].map((l) => `ramp vapour ${l} 000000 111111 222222 333333`).join('\n');
    const text = `${planted('ramp mark day', `${vapour}\nramp mark day`, planted('repeat=1 ramps=leaf', 'repeat=1 ramps=vapour'))}layer steam line=300 repeat=1 ramps=vapour\n${[1, 2].map((v) => `alt\n${String(v).repeat(8)}\n`).join('\n')}`;
    expect(problemsOf(text)).toEqual(['ramp leaf: no layer and no water band draws in it', 'route land: layer far-growth draws in ramp vapour, which layer steam also draws in: growth has ramps of its own, so a world\'s leaf colour can be turned without touching the rest']);
  });

  it('a titan stands on no layer: its place may be in the open sky', () => {
    // Row 150 is sky alone: the far range ends at row 250 and is 40 rows tall.
    expect(problemsOf(planted('slot titan0 titan 300 245', 'slot titan0 titan 300 150'))).toEqual([]);
    expect(problemsOf(planted('slot herd0 herd 150 275', 'slot herd0 herd 150 150'))).toHaveLength(1);
  });

  it('an air layer the game does not show in that biome is said: nothing draws it today', () => {
    const steam = checkSceneKit(`${KIT}layer steam line=300 repeat=1 ramps=cloud\n${[1, 2].map((v) => `alt\n${String(v).repeat(8)}\n`).join('\n')}`);
    expect([steam.ok, steam.problems]).toEqual([true, []]);
    expect(steam.info).toEqual(['route land: layer steam: the game does not show it in temperate on this route, so nothing draws this layer today']);
    expect(formatSceneReport(steam).split('\n')[1]).toBe(`info: ${steam.info[0]}`);
    // The deep's shafts are shown: no word.
    expect(checkSceneKit(ABYSS).info).toEqual([]);
  });

  it('what stands on a layer that drifts is on it wherever it drifts', () => {
    // One strip of the middle layer, 600 wide from column 0: it covers column 10 until it has drifted 11.
    const lights = ['day', 'dusk', 'night', 'storm', 'snow'];
    const kit = (drift: string): string => [
      'scene temperate height=400', ...lights.map((l) => `ramp a ${l} 101010 202020 303030 404040`),
      'route land wide=0,0 tall=0,0', 'slot h herd 10 200',
      'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, () => String(v)), '']),
      `layer middle line=200 repeat=0 ramps=a${drift}`, ...[1, 2, 3].flatMap((v) => ['alt', String(v).repeat(600), '']),
      ...['far', 'near', 'ground', 'frame'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, ...[1, 2, 3].flatMap((v) => ['alt', String(v), ''])]),
    ].join('\n');
    const floats = (text: string): string[] => problemsOf(text).filter((p) => p.includes('would float'));
    expect(floats(kit(''))).toEqual([]);
    expect(floats(kit(' drift=10'))).toEqual([]);
    expect(floats(kit(' drift=11'))).toEqual(['route land: herd slot h at 10,200 is not on the middle layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of middle draws that pixel']);
  });

  it('on a deck a plant floats: the floating garden\'s places are on no layer, and a deck holds three', () => {
    expect(checkSceneKit(DECK).problems).toEqual([]);
    expect(problemsOf(DECK.replace('slot flora2 flora 440 190\n', ''))).toEqual(['route deck: 2 flora slots are in the wide cut and the game stands 3 there: add 1']);
    expect(problemsOf(DECK.replace('slot titan0 titan 300 240\n', ''))).toEqual(['route deck: 0 titan slots are in the wide cut and the game stands 1 there: add 1']);
    expect(problemsOf(DECK.replace('slot spot0 spot 360 270\n', ''))).toEqual(['route deck: 0 spot slots are in the wide cut and the game stands 1 there: add 1']);
  });

  it('an island route with no water band is reported', () => {
    const lines = ISLAND.split('\n').filter((l) => l !== 'water 281 349 water' && !/^slot water\d water /.test(l));
    expect(problemsOf(lines.join('\n'))).toEqual(['ramp water: no layer and no water band draws in it', 'route island: no water band: the island route is the shore and the sea', 'route island: 0 water slots are in the wide cut and the game stands 2 there: add 2']);
  });

  it('tells a scenery kit from a part pack by its first directive', () => {
    expect(isSceneKitText(KIT)).toBe(true);
    expect(isSceneKitText('# a comment\n\n  scene temperate height=400\n')).toBe(true);
    expect(isSceneKitText(readFileSync(PARTS_PATH, 'utf8'))).toBe(false);
    expect(isSceneKitText('')).toBe(false);
    expect(isSceneKitText('scenery 1')).toBe(false);
  });
});

describe('check-pack on a scenery kit', () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [PACK_TOOL, ...args], { encoding: 'utf8' });

  it('a scenery kit is recognised and checked', () => {
    const ok = run(KIT_PATH);
    expect(ok.stdout).toBe(`check-scene: OK\n${SUMMARY}`);
    expect(ok.status).toBe(0);
    const dir = mkdtempSync(join(tmpdir(), 'cf-scene-'));
    try {
      const bad = join(dir, 'bad.txt');
      writeFileSync(bad, planted('scene temperate', 'scene meadow'));
      const failed = run(bad);
      expect(failed.stdout.split('\n')[0]).toBe('check-scene: FAILED');
      expect(failed.stdout.split('\n')[1]).toMatch(/^error: kit meadow: not a biome of the game/);
      expect(failed.status).toBe(1);
      const broken = join(dir, 'broken.txt');
      writeFileSync(broken, planted('wide=80,130', 'wide=80,131'));
      expect(run(broken).status).toBe(1);
      // Two kits are checked one after the other; one bad kit fails the run.
      const both = run(KIT_PATH, bad);
      expect(both.stdout.startsWith('check-scene: OK\n')).toBe(true);
      expect(both.stdout).toContain('check-scene: FAILED');
      expect(both.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a scenery kit and a part pack are not checked as one', () => {
    const mixed = run(PARTS_PATH, KIT_PATH);
    expect(mixed.status).toBe(2);
    expect(mixed.stderr).toContain('a scenery kit is checked on its own');
  });
});

describe('the scenery package is a renderer package', () => {
  it('the purity check examines packages/art-scene/src', () => {
    const at = (text: string, path = 'packages/art-scene/src/planted.ts') => checkPurity([{ path, text }]);
    expect(at('export const half = 0.5;')).toEqual(['packages/art-scene/src/planted.ts: uses a floating-point literal']);
    expect(at('export const half = (a: number): number => a / 2;')).toEqual(['packages/art-scene/src/planted.ts: uses division']);
    expect(at("import { seasonAt } from '@cf/domain-landing';")).toEqual(['packages/art-scene/src/planted.ts: imports a gameplay package']);
    expect(at('export const one = 1;')).toEqual([]);
  });
});
