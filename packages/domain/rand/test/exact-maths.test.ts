// The exact maths: known values, special values, the stated limits, closeness to the engine's own functions, and one
// pinned hash over 320,000 results, so that any change to a single bit of any function is caught.
// The values asserted to the last place are the true values correctly rounded (powCR) or the fdlibm routines' own
// answers (the rest); none is read from this machine's Math at test time.
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@cf/domain-rand';
import { atan, atan2, cos, exp, halfTo, hypot, insideRadius, log, powCR, sin } from '@cf/domain-rand/exact-maths';

const view = new DataView(new ArrayBuffer(8));
const bitsOf = (x: number): bigint => { view.setFloat64(0, x); return view.getBigInt64(0); };
/** How many representable numbers apart two finite numbers of the same sign are. */
const ulpsApart = (a: number, b: number): number => Number(bitsOf(a) > bitsOf(b) ? bitsOf(a) - bitsOf(b) : bitsOf(b) - bitsOf(a));
const PI = 3.141592653589793;
const TINY = 5e-324;

describe('powCR: the power, correctly rounded', () => {
  it('gives the nearest number where this machine\'s own power function does not', () => {
    // The true value is 8.1713501482208305488...: a near tie, and 8.171350148220831 is the nearer neighbour.
    expect(powCR(22.485241117911954, 0.6748246724600904)).toBe(8.171350148220831);
  });

  it('gives the capture odds of rings 4 and 5 as the nearest numbers', () => {
    expect(powCR(0.9, 4)).toBe(0.6561);
    expect(powCR(0.9, 5)).toBe(0.5904900000000001);
    expect([0, 1, 2, 3].map((ring) => powCR(0.9, ring))).toEqual([1, 0.9, 0.81, 0.7290000000000001]);
  });

  it('gives known values to the last place', () => {
    expect(powCR(2, 0.5)).toBe(1.4142135623730951);
    expect(powCR(2, 10)).toBe(1024);
    expect(powCR(10, -2)).toBe(0.01);
    expect(powCR(10, 0.5)).toBe(3.1622776601683795);
    expect(powCR(0.001, 1.8)).toBe(0.000003981071705534972);
    expect(powCR(7, 1 / 3)).toBe(1.912931182772389);
    expect(powCR(2, -1022)).toBe(2.2250738585072014e-308);
    expect(powCR(2, 1023)).toBe(8.98846567431158e307);
    expect(powCR(TINY, 0.5)).toBe(2.2227587494850775e-162);   // the root of the smallest number, 2^-537
  });

  it('answers the plain cases without work', () => {
    expect(powCR(5.5, 0)).toBe(1);
    expect(powCR(1, 123.456)).toBe(1);
    expect(powCR(5.5, 1)).toBe(5.5);
    expect(powCR(0, 2.5)).toBe(0);
    expect(powCR(Infinity, 0)).toBe(1);
  });

  it('throws outside its domain rather than answer wrongly', () => {
    for (const [x, y] of [[-2, 0.5], [0, -1], [NaN, 2], [2, NaN], [Infinity, 2], [2, Infinity], [2, -Infinity], [2, 2 ** 40], [-0, -1]] as const) {
      expect(() => powCR(x, y), `${x} ^ ${y}`).toThrow(RangeError);
    }
    expect(() => powCR(2, -1050), 'a result below the normal numbers').toThrow(RangeError);
    expect(() => powCR(2, 1024), 'a result past the largest number').toThrow(RangeError);
  });

  it('is the true value rounded once: equal to exact whole-number powers, exact ties included', () => {
    expect(powCR(1544, 7)).toBe(2.0918525652642155e22);            // 193^7 * 2^21: exactly halfway, so the even neighbour
    expect(powCR(134217727, 2)).toBe(18014398241046528);
    // m^k computed with whole numbers, then rounded once by the language's own number conversion.
    const r = mulberry32(77);
    for (let i = 0; i < 150; i++) {
      const m = 2 + Math.floor(r() * 5000), k = 2 + Math.floor(r() * 12);
      expect(powCR(m, k), `${m} ^ ${k}`).toBe(Number(BigInt(m) ** BigInt(k)));
    }
  });
});

describe('sin and cos', () => {
  it('known values', () => {
    expect(sin(1)).toBe(0.8414709848078965);
    expect(cos(1)).toBe(0.5403023058681398);
    expect(sin(PI / 2)).toBe(1);
    expect(cos(PI)).toBe(-1);
    expect(sin(PI)).toBe(1.2246467991473532e-16);
    expect(cos(PI / 2)).toBe(6.123233995736766e-17);
    expect(sin(2 * PI)).toBe(-2.4492935982947064e-16);
    expect(sin(-1)).toBe(-0.8414709848078965);
    expect(cos(-1)).toBe(0.5403023058681398);
    expect(sin(100)).toBe(-0.5063656411097588);
    expect(cos(100)).toBe(0.8623188722876839);
  });

  it('special values: zero keeps its sign, a subnormal is itself, infinities and NaN give NaN', () => {
    expect(Object.is(sin(0), 0)).toBe(true);
    expect(Object.is(sin(-0), -0)).toBe(true);
    expect(cos(0)).toBe(1);
    expect(cos(-0)).toBe(1);
    expect(sin(TINY)).toBe(TINY);
    expect(sin(-1e-310)).toBe(-1e-310);
    expect(cos(TINY)).toBe(1);
    for (const x of [NaN, Infinity, -Infinity]) { expect(sin(x)).toBeNaN(); expect(cos(x)).toBeNaN(); }
  });

  it('answers up to 2^20 quarter turns (1,647,099) and throws past it', () => {
    expect(ulpsApart(sin(1647099), Math.sin(1647099))).toBeLessThanOrEqual(2);
    expect(ulpsApart(cos(-1647099), Math.cos(-1647099))).toBeLessThanOrEqual(2);
    for (const x of [1647100, -1647100, 1e22, Number.MAX_VALUE]) {
      expect(() => sin(x), String(x)).toThrow(RangeError);
      expect(() => cos(x), String(x)).toThrow(RangeError);
    }
  });
});

describe('exp and log', () => {
  it('exp: known and special values', () => {
    expect(exp(0)).toBe(1);
    expect(exp(-0)).toBe(1);
    expect(exp(1)).toBe(2.718281828459045);
    expect(exp(-1)).toBe(0.36787944117144233);
    expect(exp(10)).toBe(22026.465794806718);
    expect(exp(Infinity)).toBe(Infinity);
    expect(exp(-Infinity)).toBe(0);
    expect(exp(NaN)).toBeNaN();
    expect(exp(710)).toBe(Infinity);
    expect(exp(709)).toBe(8.218407461554972e307);
    expect(exp(-746)).toBe(0);
    expect(exp(-745)).toBe(TINY);
    expect(exp(-740)).toBe(4.199955e-322);
    expect(exp(TINY)).toBe(1);
    expect(exp(1e-10)).toBe(1.0000000001);
  });

  it('log: known and special values', () => {
    expect(log(1)).toBe(0);
    expect(log(2)).toBe(0.6931471805599453);
    expect(log(2.718281828459045)).toBe(1);
    expect(log(10)).toBe(2.302585092994046);
    expect(log(0)).toBe(-Infinity);
    expect(log(-0)).toBe(-Infinity);
    expect(log(-1)).toBeNaN();
    expect(log(-Infinity)).toBeNaN();
    expect(log(Infinity)).toBe(Infinity);
    expect(log(NaN)).toBeNaN();
    expect(log(TINY)).toBe(-744.4400719213812);
    expect(log(Number.MAX_VALUE)).toBe(709.782712893384);
  });
});

describe('atan and atan2', () => {
  it('known values', () => {
    expect(atan(1)).toBe(PI / 4);
    expect(atan(Infinity)).toBe(PI / 2);
    expect(atan(-Infinity)).toBe(-PI / 2);
    expect(atan2(1, 1)).toBe(PI / 4);
    expect(atan2(1, 0)).toBe(PI / 2);
    expect(atan2(-1, 0)).toBe(-PI / 2);
    expect(atan2(1, -1)).toBe(2.356194490192345);
    expect(atan2(-3, 4)).toBe(-0.6435011087932844);
    expect(atan2(1e-300, 1e300)).toBe(0);
    expect(atan2(1e300, 1e-300)).toBe(PI / 2);
  });

  it('special values: the four zeros, infinities and NaN', () => {
    expect(Object.is(atan2(0, 0), 0)).toBe(true);
    expect(Object.is(atan2(-0, 0), -0)).toBe(true);
    expect(atan2(0, -0)).toBe(PI);
    expect(atan2(-0, -0)).toBe(-PI);
    expect(atan2(0, -5)).toBe(PI);
    expect(Object.is(atan2(0, 5), 0)).toBe(true);
    expect(atan2(Infinity, Infinity)).toBe(PI / 4);
    expect(atan2(Infinity, -Infinity)).toBe(3 * PI / 4);
    expect(atan2(5, -Infinity)).toBe(PI);
    expect(Object.is(atan2(-5, Infinity), -0)).toBe(true);
    expect(atan2(TINY, TINY)).toBe(PI / 4);
    expect(atan2(NaN, 1)).toBeNaN();
    expect(atan2(1, NaN)).toBeNaN();
    expect(atan(NaN)).toBeNaN();
    expect(Object.is(atan(-0), -0)).toBe(true);
  });
});

describe('hypot, the radius test and the halving', () => {
  it('hypot: known and special values', () => {
    expect(hypot(3, 4)).toBe(5);
    expect(hypot(-3, -4)).toBe(5);
    expect(Object.is(hypot(0, 0), 0)).toBe(true);
    expect(Object.is(hypot(-0, -0), 0)).toBe(true);
    expect(hypot(0, -7)).toBe(7);
    expect(hypot(Infinity, NaN)).toBe(Infinity);
    expect(hypot(NaN, -Infinity)).toBe(Infinity);
    expect(hypot(NaN, 1)).toBeNaN();
    expect(hypot(1e200, 1e200)).toBe(1.4142135623730951e200);
    expect(hypot(TINY, TINY)).toBe(TINY);   // the true length, 7e-324, rounds to the one number below it
    expect(hypot(1e-320, 0)).toBe(1e-320);
  });

  it('insideRadius compares squares: on the ring is inside, NaN is outside, an endless radius holds every finite place', () => {
    expect(insideRadius(3, 4, 5)).toBe(true);
    expect(insideRadius(3, 4.000001, 5)).toBe(false);
    expect(insideRadius(0, 0, 0)).toBe(true);
    expect(insideRadius(NaN, 0, 5)).toBe(false);
    expect(insideRadius(1, 1, NaN)).toBe(false);
    expect(insideRadius(Infinity, 0, 5)).toBe(false);
    expect(insideRadius(1e200, 1e200, 5)).toBe(false);
    expect(insideRadius(1e100, 1e100, Infinity)).toBe(true);
  });

  it('halfTo is the true power of one half for every whole power, and powCR otherwise', () => {
    let p = 1;
    for (let n = 0; n <= 1080; n++) { expect(halfTo(n), String(n)).toBe(p); p /= 2; }
    expect(halfTo(4)).toBe(0.0625);
    expect(halfTo(1074)).toBe(TINY);
    expect(halfTo(1075)).toBe(0);
    expect(halfTo(-2)).toBe(4);
    expect(halfTo(2.5)).toBe(0.1767766952966369);
    expect(() => halfTo(NaN)).toThrow(RangeError);
  });
});

describe('the whole module', () => {
  /** The arguments of the run: angles of a few turns, small and large exponents, positive magnitudes over many scales. */
  function* run(): Generator<readonly [string, number]> {
    const r = mulberry32(0xE8AC7);
    for (let i = 0; i < 50_000; i++) {
      const angle = (r() - 0.5) * 60, wide = (r() - 0.5) * 1400, pos = exp((r() - 0.5) * 80), a = (r() - 0.5) * 5000, b = (r() - 0.5) * 5000;
      yield ['sin', sin(i % 10 === 0 ? wide * 500 : angle)];
      yield ['cos', cos(i % 10 === 0 ? wide * 500 : angle)];
      yield ['exp', exp(i % 4 === 0 ? wide : angle)];
      yield ['log', log(pos)];
      yield ['atan2', atan2(a, i % 7 === 0 ? b * 1e-9 : b)];
      yield ['hypot', hypot(a, b)];
    }
    for (let i = 0; i < 20_000; i++) yield ['powCR', powCR(i % 3 === 0 ? r() : 0.001 + r() * 60, i % 5 === 0 ? (r() - 0.5) * 40 : 0.65 + r() * 1.15)];
  }

  it('gives these 320,000 results, bit for bit', () => {
    let h = 0x811c9dc5, count = 0;
    for (const [, value] of run()) {
      view.setFloat64(0, value);
      h = Math.imul(h ^ view.getUint32(0), 0x01000193);
      h = Math.imul(h ^ view.getUint32(4), 0x01000193);
      count += 1;
    }
    expect(count).toBe(320_000);
    expect((h >>> 0).toString(16)).toBe('286e2007');
  });

  it('is never more than 2 in the last place from the engine\'s own functions', () => {
    // The engine's functions are not exact, so this is a bound, not an equality: it catches a wrong constant or branch.
    const r = mulberry32(0xE8AC7);
    const near = (name: string, got: number, want: number): void => {
      const d = got === want ? 0 : ulpsApart(got, want);
      expect(d, `${name}: ${got} against ${want}`).toBeLessThanOrEqual(2);
    };
    for (let i = 0; i < 50_000; i++) {
      const angle = (r() - 0.5) * 60, wide = (r() - 0.5) * 1400, pos = Math.exp((r() - 0.5) * 80), a = (r() - 0.5) * 5000, b = (r() - 0.5) * 5000;
      near('sin', sin(angle), Math.sin(angle));
      near('cos', cos(angle), Math.cos(angle));
      near('exp', exp(wide), Math.exp(wide));
      near('log', log(pos), Math.log(pos));
      near('atan2', atan2(a, b), Math.atan2(a, b));
      near('hypot', hypot(a, b), Math.hypot(a, b));
      const y = 0.65 + r() * 1.15;
      if (i % 10 === 0) near('powCR', powCR(pos, y), Math.pow(pos, y));
    }
  });
});
