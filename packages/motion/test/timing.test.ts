import { describe, expect, it } from 'vitest';
import {
  ACTION_PHASES, DAMAGE_NUMBER, FLASH, FRAME_RATE, HITSTOP, IDLE_PERIOD, MASS_BY_SIZE_INDEX, MASS_CLASS, SHAKE, TIMING_BAR,
  hitstopMs, idlePeriodMs, massOfSizeIndex, phaseDurations, scaleMs,
} from '../src/index';

/*
 * The painted game's timing table (its motion/timing.ts, the Motion Kit's section 5), copied here as it is written
 * there. Two of its values are not whole numbers: a mass class is a fraction and the smear is one frame of sixty
 * (1000 / 60 ms). This package holds a mass class in hundredths and the smear as its nearest whole millisecond, so no
 * fraction decides a frame; the two conversions are the two named lines below and nothing else differs.
 */
const SOURCE_MASS = { tiny: 0.70, small: 0.85, medium: 1.00, large: 1.20, huge: 1.40, titanic: 1.60 };
const SOURCE_SMEAR = 1000 / 60;
const SOURCE_PHASES: Record<string, [string, number][]> = {
  idle: [['period', 3000]],
  alert: [['lift', 220]],
  approach: [['stride', 420]],
  melee: [['anticipation', 140], ['strike', 90], ['smear', SOURCE_SMEAR], ['recovery', 260]],
  cast: [['rise', 180], ['hold', 120], ['release', 90], ['settle', 220]],
  hit: [['recoil', 110], ['stagger', 160], ['settle', 180]],
  dodge: [['out', 120], ['back', 160]],
  faint: [['fall', 520]],
  victory: [['rear', 210], ['toss', 150], ['settle', 240]],
  return: [['walk', 380]],
  tame: [['approach', 260], ['lower', 200], ['settle', 180]],
  feed: [['down', 160], ['chew', 120], ['chew2', 120], ['up', 180]],
  sway: [['period', 3000]],
  disturb: [['recoil', 120], ['settle', 260]],
  harvest: [['shake', 180], ['detach', 90], ['settle', 220]],
  grow: [['rise', 320], ['overshoot', 120], ['settle', 160]],
};

describe('the timing tables', () => {
  it('the timing tables equal SOURCE\'s, value for value', () => {
    expect(Object.keys(MASS_CLASS)).toEqual(Object.keys(SOURCE_MASS));
    for (const [name, fraction] of Object.entries(SOURCE_MASS)) expect(MASS_CLASS[name as keyof typeof MASS_CLASS]).toBe(Math.round(fraction * 100));
    expect(MASS_BY_SIZE_INDEX).toEqual(['tiny', 'small', 'medium', 'large', 'huge', 'titanic']);
    const whole = Object.fromEntries(Object.entries(SOURCE_PHASES).map(([action, phases]) => [action, phases.map(([name, ms]) => [name, Math.round(ms)])]));
    expect(ACTION_PHASES).toEqual(whole);
    expect(Object.keys(ACTION_PHASES)).toEqual(Object.keys(SOURCE_PHASES));
    expect(HITSTOP).toEqual({ baseMs: 70, capMs: 140 });
    expect(FLASH).toEqual({ whiteFrames: 2, fadeMs: 120 });
    expect(SHAKE).toEqual({ amplitudePx: 6, ms: 180 });
    expect(DAMAGE_NUMBER).toEqual({ popMs: 90, popEase: 'back-out', riseMs: 420, fadeMs: 160 });
    expect(TIMING_BAR).toEqual({ readyEasePercent: 10, ease: 'ease-out' });
    expect(IDLE_PERIOD).toEqual({ minMs: 2600, maxMs: 3400 });
    expect(FRAME_RATE).toEqual({ desktop: 60, phone: 30 });
  });

  it('every duration in the tables is a whole number', () => {
    for (const phases of Object.values(ACTION_PHASES)) for (const [, ms] of phases) expect(Number.isInteger(ms)).toBe(true);
    for (const percent of Object.values(MASS_CLASS)) expect(Number.isInteger(percent)).toBe(true);
  });

  it('the tables cannot be changed by a caller', () => {
    expect(Object.isFrozen(ACTION_PHASES)).toBe(true);
    expect(Object.isFrozen(ACTION_PHASES.melee)).toBe(true);
    expect(Object.isFrozen(ACTION_PHASES.melee?.[0])).toBe(true);
    expect(Object.isFrozen(MASS_CLASS)).toBe(true);
    expect(Object.isFrozen(HITSTOP)).toBe(true);
  });
});

describe('mass sets timing', () => {
  it('a heavier creature\'s holds are longer by its mass factor: medium 1.00, large 1.20', () => {
    expect(phaseDurations('hit', 2)).toEqual([['recoil', 110], ['stagger', 160], ['settle', 180]]);
    expect(phaseDurations('hit', 3)).toEqual([['recoil', 132], ['stagger', 192], ['settle', 216]]);
    expect(phaseDurations('hit', 0)).toEqual([['recoil', 77], ['stagger', 112], ['settle', 126]]);
    expect(phaseDurations('hit', 5)).toEqual([['recoil', 176], ['stagger', 256], ['settle', 288]]);
  });

  it('a scaled duration is a whole number, a half rounded up', () => {
    expect(scaleMs(110, 85)).toBe(94); // 93.5
    expect(scaleMs(17, 70)).toBe(12); // 11.9
    expect(scaleMs(90, 85)).toBe(77); // 76.5
    expect(scaleMs(260, 100)).toBe(260);
    for (const phases of Object.values(ACTION_PHASES)) {
      for (const [, base] of phases) for (const percent of Object.values(MASS_CLASS)) expect(Number.isInteger(scaleMs(base, percent))).toBe(true);
    }
  });

  it('a mass class may be asked for by name, as a Guardian is: the same durations as the size of that class', () => {
    expect(massOfSizeIndex('titanic')).toBe(160);
    expect(massOfSizeIndex('tiny')).toBe(70);
    expect(phaseDurations('hit', 'large')).toEqual(phaseDurations('hit', 3));
    expect(idlePeriodMs(77, 'huge')).toBe(idlePeriodMs(77, 4));
    for (const bad of ['giant', 'constructor', '']) expect(() => massOfSizeIndex(bad as 'tiny')).toThrow(RangeError);
  });

  it('a size index is one of the six mass classes, and nothing else is', () => {
    expect([0, 1, 2, 3, 4, 5].map(massOfSizeIndex)).toEqual([70, 85, 100, 120, 140, 160]);
    for (const bad of [-1, 6, 1.5, Number.NaN]) expect(() => massOfSizeIndex(bad)).toThrow(RangeError);
  });

  it('an action with no row in the table is refused by name', () => {
    expect(() => phaseDurations('travel', 2)).toThrow('timing: no phases for travel');
  });
});

describe('hitstop', () => {
  it('hitstop is 70 ms and never above 140', () => {
    expect(hitstopMs(100)).toBe(70);
    expect([0, 1, 2, 3, 4, 5].map((size) => hitstopMs(massOfSizeIndex(size)))).toEqual([49, 60, 70, 84, 98, 112]);
    expect(hitstopMs(200)).toBe(140);
    expect(hitstopMs(201)).toBe(140);
    expect(hitstopMs(400)).toBe(140);
  });
});

describe('the idle period', () => {
  it('is seeded: the same seed gives the same whole period, inside the table\'s range scaled by mass', () => {
    const seeds = Array.from({ length: 500 }, (_, i) => i * 7919 + 1);
    const medium = seeds.map((seed) => idlePeriodMs(seed, 2));
    expect(medium).toEqual(seeds.map((seed) => idlePeriodMs(seed, 2)));
    for (const ms of medium) {
      expect(Number.isInteger(ms)).toBe(true);
      expect(ms).toBeGreaterThanOrEqual(2600);
      expect(ms).toBeLessThanOrEqual(3400);
    }
    expect(new Set(medium).size).toBeGreaterThan(300);
    expect(Math.min(...medium)).toBeLessThan(2610);
    expect(Math.max(...medium)).toBeGreaterThan(3390);
  });

  it('the whole seed is read: two seeds that differ only above their sixteenth bit breathe differently', () => {
    const low = Array.from({ length: 40 }, (_, i) => idlePeriodMs(i + 1, 2));
    const high = Array.from({ length: 40 }, (_, i) => idlePeriodMs(i + 1 + 0x10000 * (i + 3), 2));
    expect(high.filter((ms, i) => ms !== low[i]).length).toBeGreaterThan(35);
  });

  it('a heavier creature breathes slower: the same seed, the period scaled by its mass', () => {
    for (const seed of [1, 2, 99, 123456]) {
      expect(idlePeriodMs(seed, 3)).toBe(scaleMs(idlePeriodMs(seed, 2), 120));
      expect(idlePeriodMs(seed, 0)).toBe(scaleMs(idlePeriodMs(seed, 2), 70));
    }
  });
});
