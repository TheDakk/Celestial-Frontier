/* The companion mission numbers, as Dakk settled them on 2026-12-03: every value written out, so a change to any one
   of them is seen here before it is seen in play. */
import { describe, expect, it } from 'vitest';
import {
  COMPANION_MISSION_LENGTHS_V1, MISSION_RATES_V1, companionMissionHourlyCeilingV1, companionMissionWoundChanceV1,
} from '../src/companion-missions.js';

describe('the companion mission numbers', () => {
  it('every mission number is the one Dakk settled', () => {
    expect(MISSION_RATES_V1).toEqual({
      fieldSlots: 2,
      lengths: {
        short: { activeMinutes: 10, materials: 3, stardust: 0, xp: 2, woundChance: 0, woundHurt: [], minBondLevel: 0 },
        standard: { activeMinutes: 25, materials: 8, stardust: 1, xp: 4, woundChance: 0.1, woundHurt: [0.15], minBondLevel: 0 },
        long: { activeMinutes: 60, materials: 18, stardust: 3, xp: 8, woundChance: 0.2, woundHurt: [0.15, 0.35], minBondLevel: 2 },
      },
      devotedBondLevel: 3,
      devotedWoundFactor: 0.5,
      maxDispatchHurt: 0.3,
    });
    // The table says nothing but its numbers: no field marks them as waiting for anyone.
    expect(Object.keys(MISSION_RATES_V1).sort()).toEqual(['devotedBondLevel', 'devotedWoundFactor', 'fieldSlots', 'lengths', 'maxDispatchHurt']);
    expect(JSON.stringify(MISSION_RATES_V1)).not.toMatch(/placeholder/iu);
    expect(COMPANION_MISSION_LENGTHS_V1).toEqual(['short', 'standard', 'long']);
    // The chance shown before a send, and half of it at Devoted (15 bond memories).
    const devoted = { level: 3, preferredRole: null, worldsSurvived: 0, guardianVictories: 0, mementoIds: [],
      memories: Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, kind: 'x', worldKey: null, atActivePlayMs: 0 })) };
    expect(COMPANION_MISSION_LENGTHS_V1.map((length) => companionMissionWoundChanceV1(length, null))).toEqual([0, 0.1, 0.2]);
    expect(COMPANION_MISSION_LENGTHS_V1.map((length) => companionMissionWoundChanceV1(length, devoted))).toEqual([0, 0.05, 0.1]);
  });

  const perHour = (length: 'short' | 'standard' | 'long', what: 'materials' | 'stardust'): number => {
    const rate = MISSION_RATES_V1.lengths[length];
    return (rate[what] * 60 * MISSION_RATES_V1.fieldSlots) / rate.activeMinutes;
  };

  it('per hour of play, two slots pay at most 36 materials on Short and Long and 6 Stardust on Long', () => {
    expect(perHour('short', 'materials')).toBe(36);
    expect(perHour('long', 'materials')).toBe(36);
    expect(perHour('short', 'stardust')).toBe(0);
    expect(perHour('long', 'stardust')).toBe(6);
    // The limit the rules state is this one: both slots on Long.
    expect(companionMissionHourlyCeilingV1()).toEqual({ materials: 36, stardust: 6 });
  });

  it('Standard pays 38.4', () => {
    // As a rate, Standard is 2.4 materials an hour over the limit stated for Long. Known, and kept by Dakk's decision.
    expect(perHour('standard', 'materials')).toBe(38.4);
    expect(perHour('standard', 'stardust')).toBe(4.8);
  });
});
