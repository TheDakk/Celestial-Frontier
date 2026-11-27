import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkSceneKit, formatSceneReport, isSceneKitText } from '../tools/check-scene.mjs';
import { checkPurity } from '../tools/purity-check.mjs';

const PACK_TOOL = fileURLToPath(new URL('../tools/check-pack.mjs', import.meta.url));
const KIT_PATH = fileURLToPath(new URL('../packages/art-testparts/src/scene-test.txt', import.meta.url));
const PARTS_PATH = fileURLToPath(new URL('../packages/art-testparts/src/quadruped.txt', import.meta.url));
const KIT = readFileSync(KIT_PATH, 'utf8');
/** The placeholder kit with its land route alone. */
const LAND = KIT.slice(0, KIT.indexOf('\nroute island '));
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
const SUMMARY = 'summary: kit temperate, canvas 640x400, routes land island reef abyss deck, 47 layers, 122 alternates, 11 ramps, 40 slots\n';
const INFO = ['island', 'reef', 'abyss', 'deck'].map((route) => `route ${route}: the game never lands in temperate on this route (it lands on land): it is not shown`);

describe('checkSceneKit', () => {
  it('the placeholder kit checks OK', () => {
    const report = checkSceneKit(KIT);
    expect(report).toEqual({
      ok: true, parseErrors: [], problems: [], info: INFO,
      summary: { biome: 'temperate', height: 400, routes: ['land', 'island', 'reef', 'abyss', 'deck'], layers: 47, alternates: 122, ramps: 11, slots: 40 },
    });
    expect(formatSceneReport(report)).toBe(`check-scene: OK\n${INFO.map((line) => `info: ${line}\n`).join('')}${SUMMARY}`);
    expect(checkSceneKit(LAND).info).toEqual([]);
    expect(checkSceneKit(LAND).ok).toBe(true);
  });

  it('a kit that cannot be read reports every fault of the reading, and nothing else', () => {
    const text = planted('slot ground0 ground 260 345', 'slot ground0 ground 260 310', planted('wide=80,130', 'wide=80,131'));
    const report = checkSceneKit(text);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([]);
    expect(report.summary).toBeNull();
    expect(report.parseErrors).toHaveLength(1);
    expect(report.parseErrors[0]).toMatch(/^line \d+: cut wide 80,131 is outside the canvas 640x400 \(the cut is 480x270\)$/);
    const two = checkSceneKit(planted('slot ground0 ground 260 345', 'slot ground0 ground 260 310', planted('3c6eaa', 'zzzzzz')));
    expect(two.parseErrors.map((f) => f.replace(/^line \d+: /, ''))).toEqual([
      "'zzzzzz' is not a colour: write six hex digits, as in 3c6eaa",
      'ground slot ground0 stands on row 310, inside the water band (rows 301 to 329): only a water slot is in the water',
      'ramp sky has no day colours: every ramp is written for day, dusk, night, storm',
    ]);
    expect(formatSceneReport(two).split('\n')).toHaveLength(5);
    expect(formatSceneReport(two).startsWith('check-scene: FAILED\nerror: line ')).toBe(true);
  });

  it('the kit of a biome holds the route the game lands on there', () => {
    // The open sea is landed on by the island route; a gas world's banded deck by the deck route.
    expect(problemsOf(planted('scene temperate', 'scene opensea', LAND))).toEqual(['kit opensea: the game lands in opensea on the island route, and the kit has no island route (it has land)']);
    expect(problemsOf(planted('scene temperate', 'scene banded', LAND))).toEqual(['kit banded: the game lands in banded on the deck route, and the kit has no deck route (it has land)']);
    expect(problemsOf(planted('scene temperate', 'scene meadow', LAND))[0]).toMatch(/^kit meadow: not a biome of the game \(the 43 keys: temperate, savanna, /);
    // A route the game never asks for is said, and is no fault.
    expect(checkSceneKit(planted('scene temperate', 'scene coral')).info).toHaveLength(4);
    expect(checkSceneKit(planted('scene temperate', 'scene coral')).info[0]).toBe('route land: the game never lands in coral on this route (it lands on reef): it is not shown');
  });

  it.each([
    ['a ramp nothing draws in', planted('ramp mark day', `${['day', 'dusk', 'night', 'storm'].map((l) => `ramp spare ${l} 000000 111111 222222 333333`).join('\n')}\nramp mark day`), ['ramp spare: no layer and no water band draws in it']],
    ['a place no stage shows', planted('slot ground2 ground 500 345', 'slot ground2 ground 600 345\nslot ground3 ground 500 345'), ['route land: slot ground2 at 600,345 is in neither cut']],
    // Column 100 is in the wide cut alone (80 to 559), whose rows start at 130.
    ['a place above its cut', planted('slot air1 air 450 160', 'slot air1 air 100 100'), ['route land: slot air1 at 100,100 is in neither cut']],
    ['a plant\'s place in the sky', planted('slot flora0 flora 200 350', 'slot flora0 flora 200 10'), ['route land: flora slot flora0 at 200,10 is not on the ground layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of ground draws that pixel']],
    ['a titan\'s place above the far range', planted('slot titan0 titan 300 245', 'slot titan0 titan 300 200'), ['route land: titan slot titan0 at 300,200 is not on the far layer in alternate 1: nothing is drawn there, so what stands there would float; every alternate of far draws that pixel']],
    ['too few creatures\' places in the wide cut', planted('slot ground2 ground 500 345\n', ''), ['route land: 2 ground slots are in the wide cut and the game stands 3 there: add 1']],
    ['no creature\'s place in the tall cut', planted('slot ground0 ground 260 345', 'slot ground0 ground 100 345').replace('slot ground1 ground 400 345', 'slot ground1 ground 480 345'), ['route land: 0 ground slots are in the tall cut and the game stands 1 there: add 1']],
    ['no horizon', planted(' horizon=250', ''), ['route land: no horizon: write horizon=<row> on the route line, the row where the sky meets the land; the sun, the moons, a ring and an aurora are placed above it']],
    ['no growth where the biome has plants', withoutLayer(withoutLayer(KIT, 'layer far-growth '), 'layer ground-growth '), ['route land: no growth layer: temperate has plant life, and a world without any shows the place bare; draw the plants in far-growth, middle-growth, near-growth, ground-growth or frame-growth']],
    ['no snow on a world that has winters', withoutLayer(KIT, 'layer ground-snow '), ['route land: no ground-snow layer: snow lies on the ground of a terran or ocean world in winter']],
    ['no ice for a frozen world', withoutLayer(KIT, 'layer ice '), ['ramp ice: no layer and no water band draws in it', 'route land: no ice layer: the band is ice on a world whose water is frozen']],
    ['no dry bed for a world with no water', withoutLayer(KIT, 'layer dry '), ['route land: no dry layer: the band is a dry bed on a world with no water']],
    ['an alternate that draws nothing', alternatesOf(KIT, 'layer shafts ', (rows, k) => (k === 0 ? rows.map((r) => '.'.repeat(r.length)) : rows)), ['route land: layer shafts alternate 1 draws nothing']],
    ['three alternates that are one drawing', alternatesOf(KIT, 'layer middle ', (rows) => rows.map((r) => (r.includes('3') ? r : '6'.repeat(r.length)))), ['route land: layer middle alternates 1 and 2 are the same drawing: each alternate is a different view', 'route land: layer middle alternates 1 and 3 are the same drawing: each alternate is a different view']],
    ['a mesh of single pixels', alternatesOf(KIT, 'layer mist ', (rows) => rows.map((r, y) => Array.from(r, (_, x) => ((x + y) % 2 === 0 ? '3' : '.')).join(''))), ['route land: layer mist alternate 1: a mesh of single pixels at column 0, row 0 of the drawing: shade with solid stepped clusters, never dots or a checker']],
    ['an ice that does not cover the band', alternatesOf(KIT, 'layer ice ', (rows) => rows.map((r, y) => (y === 5 ? `....${r.slice(4)}` : r))), ['route land: layer ice alternate 1 leaves 60 pixels of the water band undrawn, the first at column 96, row 306 of the canvas: it covers the whole band the cuts show']],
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
    expect(strip[3]).toMatch(/^route land: wide cut: \d+ pixels that some world would show empty, the first at column 80, row 130 of the canvas: no layer draws it in every alternate and at every drift \(the sky usually fills the canvas\)$/);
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
      expect(problemsOf(sky(hole)), `the hole is in sky ${hole + 1}`).toEqual([
        'route land: wide cut: 480 pixels that some world would show empty, the first at column 80, row 200 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
        'route land: tall cut: 292 pixels that some world would show empty, the first at column 174, row 200 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
      ]);
    }
  });

  it('a hole that only a drift opens is found: an alternate is tried at every place it can drift to', () => {
    // Row 200 of the sky is empty. One strip of the far layer, 616 wide, covers it from column 0, and drifts up to 24:
    // drifted, it uncovers the columns to its left. Both cuts start at the canvas corner.
    const lights = ['day', 'dusk', 'night', 'storm'];
    const kit = (drift: string): string => [
      'scene temperate height=400', ...lights.map((l) => `ramp a ${l} 101010 202020 303030 404040`), ...lights.map((l) => `ambient ${l} 000000 0`),
      'route land wide=0,0 tall=0,0',
      'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, (_, y) => (y === 200 ? '.' : String(v))), '']),
      `layer far line=200 repeat=0 ramps=a${drift}`, ...[1, 2, 3].flatMap((v) => ['alt', String(v).repeat(616), '']),
      ...['middle', 'near', 'ground', 'frame'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, ...[1, 2, 3].flatMap((v) => ['alt', String(v), ''])]),
    ].join('\n');
    const holes = (text: string): string[] => problemsOf(text).filter((p) => p.includes('would show empty'));
    expect(holes(kit(''))).toEqual([]);
    expect(holes(kit(' drift=24'))).toEqual([
      'route land: wide cut: 24 pixels that some world would show empty, the first at column 0, row 200 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
      'route land: tall cut: 24 pixels that some world would show empty, the first at column 0, row 200 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
    ]);
  });

  it('the water band is filled by what it mirrors: a band no layer draws is no hole, unless what it mirrors is one', () => {
    const lights = ['day', 'dusk', 'night', 'storm'];
    // The sky is drawn on every row but those listed; the band is rows 200 to 209 and mirrors rows 190 to 199.
    const kit = (empty: readonly number[]): string => [
      'scene temperate height=400', ...lights.map((l) => `ramp a ${l} 101010 202020 303030 404040`), ...lights.map((l) => `ambient ${l} 000000 0`),
      'route land wide=0,0 tall=0,0', 'water 200 209 a',
      'layer sky line=399 repeat=1 ramps=a', ...[1, 2, 3].flatMap((v) => ['alt', ...Array.from({ length: 400 }, (_, y) => (empty.includes(y) ? '.' : String(v))), '']),
      ...['far', 'middle', 'near', 'ground', 'frame'].flatMap((name) => [`layer ${name} line=399 repeat=1 ramps=a`, ...[1, 2, 3].flatMap((v) => ['alt', String(v), ''])]),
    ].join('\n');
    const band = [200, 201, 202, 203, 204, 205, 206, 207, 208, 209];
    const holes = (text: string): string[] => problemsOf(text).filter((p) => p.includes('would show empty'));
    expect(holes(kit(band))).toEqual([]);
    // Row 195 is empty too: it is a hole, and so is row 204, which mirrors it.
    expect(holes(kit([...band, 195]))).toEqual([
      'route land: wide cut: 960 pixels that some world would show empty, the first at column 0, row 195 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
      'route land: tall cut: 584 pixels that some world would show empty, the first at column 0, row 195 of the canvas: no layer draws it in every alternate and at every drift (the sky usually fills the canvas)',
    ]);
  });

  it('a place only one of the two cuts shows is no fault, whichever cut it is', () => {
    // flora2 of the land route stands at column 520: outside the tall cut (174 to 465) and inside the wide one (80 to 559).
    expect(checkSceneKit(KIT).problems).toEqual([]);
    // Row 50 is above the wide cut (from 130) and inside the tall one (from 0).
    expect(problemsOf(planted('slot air1 air 450 160', 'slot air1 air 300 50\nslot air2 air 450 160'))).toEqual([]);
  });

  it('a region\'s air needs its layer: the game shows mist and drifting ash on a volcanic isle', () => {
    const problems = problemsOf(planted('scene temperate', 'scene volcisle'));
    expect(problems).toEqual(['route land: no drift layer: the game shows ash in volcisle', 'route island: no drift layer: the game shows ash in volcisle']);
    expect(problemsOf(planted('scene temperate', 'scene volcisle', withoutLayer(KIT, 'layer mist ')))).toContain('route land: no mist layer: the game shows mist in volcisle');
  });

  it('an island route with no water band is reported', () => {
    const lines = KIT.split('\n').filter((l) => l !== 'water 281 349 water' && !/^slot water\d water \d+ (300|320)$/.test(l));
    expect(problemsOf(lines.join('\n'))).toEqual(['route island: no water band: the island route is the shore and the sea', 'route island: 0 water slots are in the wide cut and the game stands 2 there: add 2']);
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
    expect(ok.stdout).toBe(`check-scene: OK\n${INFO.map((line) => `info: ${line}\n`).join('')}${SUMMARY}`);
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
