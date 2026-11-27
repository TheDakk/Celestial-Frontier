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
const planted = (from: string | RegExp, to: string): string => {
  const next = KIT.replace(from, to);
  expect(next).not.toBe(KIT);
  return next;
};

describe('checkSceneKit', () => {
  it('the placeholder kit checks OK', () => {
    const report = checkSceneKit(KIT);
    expect(report).toEqual({
      ok: true, parseError: null, problems: [],
      summary: { biome: 'temperate', height: 400, routes: ['land', 'island', 'reef', 'abyss', 'deck'], layers: 40, alternates: 105, ramps: 9, slots: 21 },
    });
    expect(formatSceneReport(report)).toBe('check-scene: OK\nsummary: kit temperate, canvas 640x400, routes land island reef abyss deck, 40 layers, 105 alternates, 9 ramps, 21 slots\n');
  });

  it('a kit that does not parse reports the parser\'s line and nothing else', () => {
    const report = checkSceneKit(planted('wide=80,130', 'wide=80,131'));
    expect(report).toEqual({ ok: false, parseError: 'line 44: cut wide 80,131 is outside the canvas 640x400', problems: [], summary: null });
    expect(formatSceneReport(report)).toBe('check-scene: FAILED\nerror: line 44: cut wide 80,131 is outside the canvas 640x400\n');
  });

  it.each([
    ['a biome the game does not have', planted('scene temperate', 'scene meadow'), ['kit meadow: not a biome of the game']],
    ['a ramp nothing draws in', planted('ramp mark day', 'ramp spare day 000000 111111 222222 333333\nramp spare dusk 000000 111111 222222 333333\nramp spare night 000000 111111 222222 333333\nramp spare storm 000000 111111 222222 333333\nramp mark day'), ['ramp spare: no layer and no water band draws in it']],
    ['a place no stage shows', planted('slot resident2 resident 500 345', 'slot resident2 resident 600 345'), ['route land: slot resident2 at 600,345 is in neither cut']],
    // Column 100 is in the wide cut alone (80 to 559), whose rows start at 130.
    ['a place above its cut', planted('slot resident2 resident 500 345', 'slot resident2 resident 100 100'), ['route land: slot resident2 at 100,100 is in neither cut']],
    ['an alternate that draws nothing', planted(/layer shafts line=290 repeat=0 ramps=cloud\nalt x=320\n(?:[1-9a-s.]+\n)+/, 'layer shafts line=290 repeat=0 ramps=cloud\nalt x=320\n....\n....\n'), ['route land: layer shafts alternate 1 draws nothing']],
  ])('reports %s', (_what, text, problems) => {
    const report = checkSceneKit(text);
    expect(report.parseError).toBeNull();
    expect(report.problems).toEqual(problems);
    expect(report.ok).toBe(false);
    expect(formatSceneReport(report).split('\n').slice(0, 2)).toEqual(['check-scene: FAILED', `error: ${problems[0]}`]);
  });

  it('a scene with a hole in it is reported: every pixel of both cuts is drawn, whichever alternates a world picks', () => {
    // The land route's sky no longer repeats: it is one strip 16 wide.
    const report = checkSceneKit(planted('layer sky line=399 repeat=1', 'layer sky line=399 repeat=0'));
    expect(report.parseError).toBeNull();
    expect(report.ok).toBe(false);
    expect(report.problems).toHaveLength(2);
    expect(report.problems[0]).toMatch(/^route land wide: \d+ empty pixels \(world seed 1\)$/);
    expect(report.problems[1]).toMatch(/^route land tall: \d+ empty pixels \(world seed 1\)$/);
  });

  it('a place only the wide cut shows is no fault', () => {
    // flora2 of the land route stands at 520: outside the tall cut (174 to 465) and inside the wide one (80 to 559).
    expect(checkSceneKit(KIT).problems).toEqual([]);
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
    expect(ok.stdout).toBe('check-scene: OK\nsummary: kit temperate, canvas 640x400, routes land island reef abyss deck, 40 layers, 105 alternates, 9 ramps, 21 slots\n');
    expect(ok.status).toBe(0);
    const dir = mkdtempSync(join(tmpdir(), 'cf-scene-'));
    try {
      const bad = join(dir, 'bad.txt');
      writeFileSync(bad, planted('scene temperate', 'scene meadow'));
      const failed = run(bad);
      expect(failed.stdout.split('\n').slice(0, 2)).toEqual(['check-scene: FAILED', 'error: kit meadow: not a biome of the game']);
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
