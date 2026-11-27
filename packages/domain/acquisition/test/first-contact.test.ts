// The chance a wary world meets the explorer at the landing site: LEGACY celestial-frontier.html attemptContact, the
// one line 13178, `Math.random() < Math.min(0.98, 0.7 + _equipBonus('contact') / 100)`.
// fixtures/v1/recorded/first-contact.json was recorded from the legacy game (tools/record-v1-fixtures.mjs,
// `first-contact`): attemptContact (13172-13191) for worn contact points and one random value.
import { describe, expect, it } from 'vitest';
import { firstContactChance } from '../src/index.js';
import { loadRecorded } from '../../../../tests/support/v1-recorded.js';

interface Attempt { input: { points: number; roll: number }; output: { met: boolean; unread: number } }
const attempts = loadRecorded('first-contact').cases as Attempt[];

describe('the first-contact chance', () => {
  it('first contact is the legacy game\'s chance: every recorded attempt meets or is turned away as it did there', () => {
    expect(attempts.length).toBe(202);
    expect(attempts.filter(({ output }) => output.met).length).toBe(98);
    for (const { input, output } of attempts) {
      expect(output.unread, 'the attempt draws one value').toBe(0);
      expect(input.roll < firstContactChance(input.points), `${input.points} points, roll ${input.roll}`).toBe(output.met);
    }
  });

  it('it is 70% bare, 80% with the Comms Earpiece, and stops at 98% from 28 points up', () => {
    expect(firstContactChance(0)).toBe(0.7);
    expect(firstContactChance(10)).toBeCloseTo(0.8, 12);
    expect(firstContactChance(27)).toBeCloseTo(0.97, 12);
    for (const points of [28, 29, 30, 42, 100, 1000]) expect(firstContactChance(points), `${points} points`).toBe(0.98);
  });

  it('every point of contact below the limit adds one in a hundred', () => {
    for (let points = 0; points < 28; points++) expect(firstContactChance(points + 1) - firstContactChance(points)).toBeCloseTo(0.01, 12);
  });

  it('points that are no number of points are refused', () => {
    for (const points of [-1, Number.NaN, Number.POSITIVE_INFINITY, undefined as never, '10' as never]) {
      expect(() => firstContactChance(points), String(points)).toThrow(RangeError);
    }
  });
});
