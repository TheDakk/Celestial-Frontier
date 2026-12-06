/* The universe generator decides today what it decided before the exact maths: fixtures/current/worldgen-outcomes.json
   was recorded (tools/record-worldgen-outcomes.mjs) while it still called the engine's own sin, cos, exp, log, atan2,
   pow and hypot. 2,129,584 cases: universe cells, star cells, fine star cells, wormholes and supernovae. */
import { describe, expect, it } from 'vitest';
import { worldSweepBudget } from '../support/budget.js';
import { CHUNK, SIZES, worldgenOutcomes } from '../support/worldgen-outcomes.js';
import recorded from '../../fixtures/current/worldgen-outcomes.json' with { type: 'json' };

worldSweepBudget();

describe('what the universe generator decides', () => {
  it('the fixture is the run this test makes', () => {
    expect(recorded.sizes).toEqual(SIZES);
    expect(recorded.chunk).toBe(CHUNK);
    expect(recorded.cases).toBe(2_129_584);
    expect(Object.keys(recorded.parts).length).toBe(12);
  });

  it('every part of every site is as recorded: which galaxies and stars exist, addresses, regions, grade caps, scenery, places to a hundredth', () => {
    const got = worldgenOutcomes();
    expect(got.cases).toBe(recorded.cases);
    expect(Object.keys(got.parts)).toEqual(Object.keys(recorded.parts));
    const differing: string[] = [];
    for (const [part, hashes] of Object.entries(recorded.parts as Record<string, string>)) {
      const want = hashes.split(' '), have = got.parts[part]!;
      expect(have.length, part).toBe(want.length);
      want.forEach((h, i) => { if (h !== have[i]) differing.push(`${part}: cases ${i * CHUNK} to ${(i + 1) * CHUNK - 1}`); });
    }
    expect(differing).toEqual([]);
  });

  it('the hashes tell runs of cases apart: no part is one repeated hash', () => {
    for (const [part, hashes] of Object.entries(recorded.parts as Record<string, string>)) {
      expect(new Set(hashes.split(' ')).size, part).toBeGreaterThan(1);
    }
  });
});
