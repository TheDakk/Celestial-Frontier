// One meal's healing as a function a test can call: LEGACY celestial-frontier.html healExplorer, the one line 19348,
// `heal = Math.round(healBase * (1 + _equipBonus('heal')))`.
// fixtures/v1/recorded/care-meals.json holds the legacy game's own meals (tools/record-v1-fixtures.mjs,
// `care-meals`); its bare-handed meal of a tier is that tier's healing before gear.
import { describe, expect, it } from 'vitest';
import { mealHeal } from '../src/explorer-meal.js';
import { loadRecorded } from '../../../../tests/support/v1-recorded.js';

interface Meal { group: string; input: { tier: number | null; gear?: number }; output: { result: { heal: number } } }
const meals = (loadRecorded('care-meals').cases as Meal[]).filter((c) => c.group === 'meal');
/** The healing the legacy game gave a meal of this tier with no meal gear worn: its healing before gear. */
const bare = new Map(meals.filter(({ input }) => !input.gear).map(({ input, output }) => [input.tier ?? 0, output.result.heal]));

describe('one meal\'s healing', () => {
  it('a meal heals what the legacy game\'s meal healed, for every recorded meal with meal gear worn', () => {
    const geared = meals.filter(({ input }) => input.gear);
    expect(geared.length).toBe(24);
    expect(new Set(geared.map(({ input }) => `${input.tier}|${input.gear}`)).size).toBe(12);
    for (const { input, output } of geared) {
      expect(mealHeal(bare.get(input.tier ?? 0)!, input.gear!), `tier ${input.tier}, gear ${input.gear}`).toBe(output.result.heal);
    }
  });

  it('with no meal gear a meal heals its base, tier by tier', () => {
    expect([...bare].sort(([a], [b]) => a - b)).toEqual([[0, 14], [1, 26], [2, 37], [3, 48], [4, 59], [5, 70], [6, 81], [7, 92], [8, 102], [14, 156]]);
    for (const base of bare.values()) expect(mealHeal(base, 0)).toBe(base);
  });

  it('the bonus is a share of the base, rounded to a whole point of health', () => {
    expect(mealHeal(14, 0.32)).toBe(18);   // 18.48
    expect(mealHeal(70, 0.2)).toBe(84);
    expect(mealHeal(37, 0.2)).toBe(44);    // 44.4
    expect(mealHeal(37, 0.5)).toBe(56);    // 55.5 rounds up
  });
});
