import { describe, expect, it } from 'vitest';
import { dice, floorDiv, nearestEven, wideDiv, wrapped } from '../src/planet-terran-whole';

describe('the terran kit\'s whole-number arithmetic and draws', () => {
  it('divides whole numbers under 2^52 either side of 0, rounding down, as exact division does', () => {
    const big = 2 ** 52 - 1;
    const values = [0, 1, 2, 3, 7, 255, 256, 65535, 65536, 98304, 2 ** 31 - 1, 2 ** 31, 2 ** 32 + 1, 3 ** 30, 2 ** 50 - 1, 2 ** 50, 2 ** 51 + 12345, big - 1, big];
    const divisors = [1, 2, 3, 7, 100, 384, 65536, 2 ** 31 - 1, 2 ** 31, 3 ** 20, 2 ** 40 + 1, 2 ** 51, big];
    // Exact division cuts toward 0: where the two differ in sign and something is left over, down is one less.
    const exact = (a: number, d: number): number => {
      const [n, by] = [BigInt(a), BigInt(d)];
      return Number(n % by !== 0n && (n < 0n) !== (by < 0n) ? n / by - 1n : n / by);
    };
    let made = 0;
    for (const a of values) {
      for (const d of divisors) {
        for (const [x, y] of [[a, d], [0 - a, d], [a, 0 - d], [0 - a, 0 - d]] as const) {
          expect(`${x} over ${y}: ${wideDiv(x, y)}`).toBe(`${x} over ${y}: ${exact(x, y)}`);
          made++;
        }
      }
    }
    expect(made).toBe(4 * values.length * divisors.length);
    expect([wideDiv(-1, 3), wideDiv(-3, 3), wideDiv(-4, 3), wideDiv(5, -3), wideDiv(6, -3), wideDiv(2 ** 50 - 1, 2 ** 25)]).toEqual([-1, -1, -2, -2, -2, 2 ** 25 - 1]);
    expect(() => wideDiv(5, 0)).toThrow(/not by 0/);
    expect([floorDiv(7, 2), floorDiv(-7, 2), floorDiv(-8, 2), floorDiv(0, 5), floorDiv(-(2 ** 31 - 9), 384)]).toEqual([3, -4, -4, 0, Math.floor(-(2 ** 31 - 9) / 384)]);
    expect([wrapped(-1, 384), wrapped(384, 384), wrapped(-385, 384), wrapped(5, 384)]).toEqual([383, 0, 383, 5]);
  });
  it('rounds to the nearest whole number, an exact half to the even one, under 0 as over it', () => {
    expect([nearestEven(5, 2), nearestEven(7, 2), nearestEven(9, 2), nearestEven(1, 2), nearestEven(3, 2)]).toEqual([2, 4, 4, 0, 2]);
    expect([nearestEven(-1, 2), nearestEven(-3, 2), nearestEven(-5, 2), nearestEven(-7, 2)]).toEqual([0, -2, -2, -4]);
    expect([nearestEven(149, 100), nearestEven(150, 100), nearestEven(151, 100), nearestEven(250, 100), nearestEven(-149, 100), nearestEven(-151, 100)]).toEqual([1, 2, 2, 2, -1, -2]);
    expect(nearestEven(3 * 2 ** 40, 2 ** 41)).toBe(2);
  });
  it('draws the published SplitMix64 sequence, a bounded draw being the high part of the draw times the bound', () => {
    // The sequence from a state of 0 opens e220a8397b1dcdaf, 6e789e6aa1b965f4, 06c45d188009454f.
    const rng = dice(0n);
    expect([rng.below(2 ** 32), rng.below(2 ** 32), rng.below(2 ** 16)]).toEqual([0xe220a839, 0x6e789e6a, 0x06c4]);
    const [a, b] = [dice(77n), dice(77n)];
    const drawn = Array.from({ length: 2000 }, () => a.between(-3, 3));
    expect(new Set(drawn)).toEqual(new Set([-3, -2, -1, 0, 1, 2, 3]));
    for (const value of drawn) expect(b.between(-3, 3)).toBe(value);
    // A shuffle keeps every value, takes one draw a place but the first, and the same state gives the same order.
    const order = a.shuffled([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...order].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(b.shuffled([1, 2, 3, 4, 5, 6, 7, 8])).toEqual(order);
    expect(a.pick(['x'])).toBe('x');
    expect(b.below(1)).toBe(0);
    expect(a.below(1000)).toBe(b.below(1000));
  });
});
