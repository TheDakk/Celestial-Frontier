import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { recordKit } from '../tools/record-planet-kit.mjs';
import { REPO_ROOT } from '../tools/tracked-files.mjs';

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const GAS = 'planet-gas-plans-v1.json';
const TERRAN = 'planet-terran-plans-v1.json';
const plans = (...seeds: number[]): string => `${JSON.stringify({ source: 'a test', plans: Object.fromEntries(seeds.map((seed) => [seed, { start: seed }])) })}\n`;
/** A fixtures folder holding what is given, and generators that plan what is given now. */
function setup(held: Record<string, string>, now: { gas: string; terran: string }): { fixtures: string; generated: { gas: () => string; terran: () => string }; read: () => Record<string, string> } {
  const fixtures = mkdtempSync(join(tmpdir(), 'record-planet-kit-'));
  made.push(fixtures);
  for (const [name, text] of Object.entries(held)) writeFileSync(join(fixtures, name), text);
  return {
    fixtures,
    generated: { gas: () => now.gas, terran: () => now.terran },
    read: () => Object.fromEntries(readdirSync(fixtures).sort().map((name) => [name, readFileSync(join(fixtures, name), 'utf8')])),
  };
}

describe('the recorder of the kits\' plans', () => {
  it('recording one kit writes that kit\'s fixture and leaves the other\'s bytes as they were, though the other kit\'s generator has moved', () => {
    for (const [kit, own, other] of [['terran', TERRAN, GAS], ['gas', GAS, TERRAN]] as const) {
      // Both generators plan something new; only the kit named is recorded.
      const at = setup({ [other]: plans(1, 2) }, { gas: plans(7, 8, 9), terran: plans(7, 8, 9) });
      expect(recordKit(kit, 'kits', at)).toBe(`recorded 3 ${kit} plans into fixtures/art/${own}`);
      expect(at.read()).toEqual({ [own]: plans(7, 8, 9), [other]: plans(1, 2) });
    }
  });
  it('refuses to overwrite a fixture that differs, writing nothing, unless told to record again; a fixture already as the generator plans is left alone', () => {
    const at = setup({ [GAS]: plans(1, 2), [TERRAN]: plans(1, 2) }, { gas: plans(1, 2, 3), terran: plans(1, 2, 3) });
    expect(() => recordKit('terran', 'kits', at)).toThrow(/planet-terran-plans-v1\.json exists and differs .* nothing written.* Dakk's word.* re-record/);
    expect(() => recordKit('terran', 'kits', { ...at, again: false })).toThrow(/exists and differs/);
    expect(at.read()).toEqual({ [GAS]: plans(1, 2), [TERRAN]: plans(1, 2) });
    expect(recordKit('terran', 'kits', { ...at, again: true })).toBe(`recorded 3 terran plans into fixtures/art/${TERRAN}`);
    expect(at.read()).toEqual({ [GAS]: plans(1, 2), [TERRAN]: plans(1, 2, 3) });
    // Now the terran fixture is as its generator plans: recording again, with the word or without, says so.
    expect(recordKit('terran', 'kits', at)).toMatch(/already holds the 3 terran plans .* nothing written/);
    expect(recordKit('terran', 'kits', { ...at, again: true })).toMatch(/nothing written/);
    expect(at.read()).toEqual({ [GAS]: plans(1, 2), [TERRAN]: plans(1, 2, 3) });
  });
  it('records no kit it does not know, and the tool run with no kit, an unknown kit, a folder that is no kits folder or a wrong third word prints its usage and writes nothing', () => {
    const at = setup({}, { gas: plans(1), terran: plans(1) });
    expect(() => recordKit('ice', 'kits', at)).toThrow(/gas or terran, not "ice"/);
    expect(() => recordKit('toString', 'kits', at)).toThrow(/gas or terran/);
    expect(at.read()).toEqual({});
    // A folder that holds each generator's file (empty: were one run, the tool would end 1, not 2), and one that holds neither.
    const kits = mkdtempSync(join(tmpdir(), 'record-planet-kit-kits-'));
    made.push(kits);
    for (const folder of [['gas', 'discovery', 'zonal.py'], ['terran', 'sixth', 'landscape.py']]) {
      mkdirSync(join(kits, ...folder.slice(0, 2)), { recursive: true });
      writeFileSync(join(kits, ...folder), '');
    }
    const before = [GAS, TERRAN].map((name) => readFileSync(join(REPO_ROOT, 'fixtures', 'art', name), 'utf8'));
    for (const args of [[], ['terran'], [kits], ['ice', kits], ['terran', at.fixtures], ['gas', at.fixtures, 're-record'], ['terran', kits, 'yes'], ['gas', kits, 'again'], ['terran', kits, 're-record', 'more']]) {
      const run = spawnSync(process.execPath, ['tools/record-planet-kit.mjs', ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
      expect([args, run.status, run.stdout, run.stderr.startsWith('usage: node tools/record-planet-kit.mjs <gas|terran> <planet-kits-folder> [re-record]')]).toEqual([args, 2, '', true]);
    }
    expect([GAS, TERRAN].map((name) => readFileSync(join(REPO_ROOT, 'fixtures', 'art', name), 'utf8'))).toEqual(before);
  });
});
