import { describe, expect, it } from 'vitest';
import { resolveBody, seedShape } from '@cf/art-recipe';
import { _EARTH_NAMES } from '@cf/domain-descriptors';
import { makeGenome } from '@cf/domain-genome';
import { locoOf, habOf } from '@cf/domain-speciestraits';
import { earthFaunaMedia } from '@cf/species-data';
import { mediaOf, mediaSetting, residentMedia, residentSetting, type Genome } from '../src/scenery';
import { CHANGED_LINES, changeLine } from './scenery-setting-support';
import { worldSweepBudget } from '../../../tests/support/budget';

// These tests sweep worlds, seeds and landings: all work and no waiting (tests/support/budget.ts).
worldSweepBudget();

// The long proof of the setting rule (the plan's rule 1 and rule 2), and the Earth table read as a check on it.
const SEEDS = 20000;
const SETTINGS = ['land', 'shore', 'water', 'air'] as const;
type Count = Record<(typeof SETTINGS)[number], number>;
const none = (): Count => ({ land: 0, shore: 0, water: 0, air: 0 });
const told = (count: Count): string => SETTINGS.map((setting) => `${setting} ${count[setting]}`).join(', ');
/** A generated animal of a seed, as the game makes one; with the extremophile marker when asked. */
const generated = (seed: number, extremophile: boolean): Genome => ({ ...(makeGenome(seed, 'fauna', 1) as Genome), ...(extremophile ? { x: 1 } : {}) });

describe('the setting rule, over a long run of generated animals', () => {
  it(`${SEEDS} consecutive seeds, plain and extremophile: every animal has a setting, and the rows that changed are exactly the hand list`, () => {
    const changed = new Set<string>();
    for (const extremophile of [false, true]) {
      // The setting each stands in on a scene with a free shore place and on one with none; no flight pictures.
      const count = { before: { shore: none(), bare: none() }, after: { shore: none(), bare: none() } };
      let [moved, limbless, limbed] = [0, 0, 0];
      const families = new Set<string>();
      for (let seed = 1; seed <= SEEDS; seed++) {
        const genome = generated(seed, extremophile);
        const [was, now] = [residentMedia(genome, 'legacy'), [...mediaOf(genome)]];
        expect(now.length, `seed ${seed}`).toBeGreaterThan(0);
        expect(new Set(now).size).toBe(now.length);
        for (const medium of now) expect(['ground', 'water', 'air']).toContain(medium);
        for (const shore of [true, false]) {
          count.before[shore ? 'shore' : 'bare'][mediaSetting(was, shore, false)] += 1;
          count.after[shore ? 'shore' : 'bare'][residentSetting(genome, shore, false)] += 1;
        }
        // Where it stands follows the body it is drawn with: a limbless swimmer is never of the ground, a fish least
        // of all; and nothing drawn for the land is of the water.
        const drawn = resolveBody(genome, seedShape(genome));
        const stands = drawn.limbs > 0 || drawn.family === 'crustacean' || drawn.family === 'radial';
        if (drawn.aquatic && !stands) { expect(now, `seed ${seed}`).not.toContain('ground'); limbless += 1; }
        if (drawn.family === 'fish') expect(now[0], `seed ${seed}`).toBe('water');
        if (drawn.aquatic && stands) { expect(now.slice(0, 2), `seed ${seed}`).toEqual(['ground', 'water']); limbed += 1; families.add(drawn.family); }
        // A body of the water is never stood on dry ground: one that stands on a surface is of the shore (passed over where no shore place is free), any other of the water.
        if (drawn.aquatic) for (const shore of [true, false]) expect(residentSetting(genome, shore, false), `seed ${seed}`).toBe(stands ? 'shore' : 'water');
        if (!drawn.aquatic) for (const shore of [true, false]) expect(residentSetting(genome, shore, false)).toBe('land');
        if (!drawn.aquatic) expect(now, `seed ${seed}`).not.toContain('water');
        if (!drawn.aquatic && !drawn.airborne) expect(now).toEqual(['ground']);
        if (was.join('+') === now.join('+')) continue;
        moved += 1;
        changed.add(changeLine(extremophile, locoOf(genome as Record<string, unknown>), habOf(genome as Record<string, unknown>), stands ? 'limbed' : 'limbless', was.join('+'), now.join('+')));
      }
      const label = extremophile ? 'extremophile' : 'plain';
      console.log([
        `setting proof, ${SEEDS} ${label} seeds: ${moved} animals' media changed; drawn for the water and not standing on a surface ${limbless}, standing on one ${limbed} (${[...families].sort().join(', ')})`,
        `  with a shore place  before: ${told(count.before.shore)}`,
        `                      after:  ${told(count.after.shore)}`,
        `  with no shore place before: ${told(count.before.bare)}`,
        `                      after:  ${told(count.after.bare)}`,
      ].join('\n'));
      for (const side of [count.before, count.after]) for (const one of [side.shore, side.bare]) expect(Object.values(one).reduce((a, b) => a + b, 0)).toBe(SEEDS);
      // No generated animal is of the air alone: none takes an air place until it has a flight picture.
      expect(count.after.shore.air + count.after.bare.air).toBe(0);
      expect(moved).toBeGreaterThan(SEEDS / 10);
      expect(limbless).toBeGreaterThan(SEEDS / 10);
      expect(limbed).toBeGreaterThan(SEEDS / 100);
      expect([...families].sort()).toEqual(['crustacean', 'insect', 'radial']);
    }
    // Nothing changed but what the hand list says, and every changed pair of rows is met in the run on a limbless
    // body (a limbed one is three bodies in sixteen: not every pair meets it in the extremophile run).
    for (const line of changed) expect(CHANGED_LINES).toContain(line);
    expect([...changed].filter((line) => line.includes(', limbless: ')).sort()).toEqual(CHANGED_LINES.filter((line) => line.includes(', limbless: ')));
  });
});

describe('the Earth table as a check on the rule (logged, never failing)', () => {
  it('for every Earth animal with a profile: rule 1 on the genome that first takes its name, against its profile', () => {
    const names = _EARTH_NAMES.fauna.filter((name) => earthFaunaMedia(name) !== undefined);
    expect(names.length).toBeGreaterThan(100);
    const kinds = new Map<string, string[]>();
    let [agree, share, samples] = [0, 0, 0];
    for (const name of names) {
      const index = _EARTH_NAMES.fauna.indexOf(name);
      const profile = [...earthFaunaMedia(name)!].sort().join('+');
      // The name pass gives a name to the genome whose seed is its place in the list: that is its typical genome.
      const rule = [...mediaOf(generated(index, false))].sort().join('+');
      // Rule 2 holds whatever the genes.
      expect([...mediaOf({ ...generated(index, false), _earthName: name })]).toEqual([...earthFaunaMedia(name)!]);
      if (rule === profile) agree += 1;
      else kinds.set(`${profile} by profile, ${rule} by rule`, [...(kinds.get(`${profile} by profile, ${rule} by rule`) ?? []), name]);
      // And over sixteen genomes that would take the name, how often the genes agree with the animal.
      for (let k = 0; k < 16; k++) {
        samples += 1;
        if ([...mediaOf(generated(index + k * _EARTH_NAMES.fauna.length, false))].sort().join('+') === profile) share += 1;
      }
    }
    const lines = [...kinds.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).map(([kind, of]) => `  ${of.length} ${kind}: ${of.join(', ')}`);
    console.log([
      `Earth comparison: ${names.length} named animals with a profile; rule 1 on the typical genome agrees for ${agree}, disagrees for ${names.length - agree}`,
      `  over 16 genomes a name: ${share} of ${samples} agree`,
      ...lines,
    ].join('\n'));
    expect(agree + [...kinds.values()].reduce((sum, of) => sum + of.length, 0)).toBe(names.length);
  });
});
