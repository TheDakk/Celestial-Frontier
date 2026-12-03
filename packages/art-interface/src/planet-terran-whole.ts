/* The terran kit's sequence of draws and its whole-number arithmetic, stated once for a living world's plan and its
   maps. Every number here is a whole number a double holds exactly; none is divided. */
import { quotient } from './planet-noise';

/** A turn of the globe, in pixels of the large chart. */
export const TURN = 384;

const MASK = (1n << 64n) - 1n;
/** The terran kits' sequence of draws (SplitMix64): `below(n)` is the next whole number from 0 to n - 1. */
export interface Dice { below(count: number): number; between(low: number, high: number): number; pick<T>(values: readonly T[]): T; shuffled<T>(values: readonly T[]): T[] }
export function dice(seed: bigint): Dice {
  let state = seed & MASK;
  const below = (count: number): number => {
    state = (state + 0x9e3779b97f4a7c15n) & MASK;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
    return Number(((z ^ (z >> 31n)) * BigInt(count)) >> 64n);
  };
  const between = (low: number, high: number): number => low + below(high - low + 1);
  return {
    below, between,
    pick: (values) => values[below(values.length)] as (typeof values)[number],
    shuffled: (values) => {
      const all = [...values];
      for (let i = all.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [all[i], all[j]] = [all[j] as (typeof all)[number], all[i] as (typeof all)[number]];
      }
      return all;
    },
  };
}

/** floor(a / d) for d of 1 or more and a under 2^31 either side of 0. */
export function floorDiv(a: number, d: number): number {
  return a >= 0 ? quotient(a, d) : 0 - quotient(d - 1 - a, d);
}

/** The powers of two a double holds as a count, and (while a division runs) the divisor times each. */
const POWERS = new Float64Array(53);
for (let i = 0, power = 1; i < 53; i++, power += power) POWERS[i] = power;
const STEPS = new Float64Array(53);
/** floor(a / d) by shift and subtract, for whole numbers a and d under 2^52 either side of 0, d not 0: doubled,
 *  subtracted and compared, never divided. */
export function wideDiv(a: number, d: number): number {
  if (d < 0) return wideDiv(0 - a, 0 - d);
  if (a < 0) return 0 - wideDiv(d - 1 - a, d);
  if (!(d >= 1)) throw new Error(`a whole number is divided by a whole number that is not 0, not by ${d}`);
  let top = 0;
  STEPS[0] = d;
  while (2 * (STEPS[top] ?? 0) <= a) { STEPS[top + 1] = 2 * (STEPS[top] ?? 0); top++; }
  let [rest, q] = [a, 0];
  for (let bit = top; bit >= 0; bit--) {
    const step = STEPS[bit] ?? 0;
    if (step > rest) continue;
    rest -= step;
    q += POWERS[bit] ?? 0;
  }
  return q;
}

/** a over d to the nearest whole number, an exact half going to the even one; d is 1 or more. */
export function nearestEven(a: number, d: number): number {
  const whole = wideDiv(a, d);
  const twice = 2 * (a - whole * d);
  return twice > d || (twice === d && (whole & 1) === 1) ? whole + 1 : whole;
}

export const wrapped = (a: number, n: number): number => ((a % n) + n) % n;
