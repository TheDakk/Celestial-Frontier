/* Exact maths: sin, cos, exp, log, atan, atan2, hypot and pow written with + - * / and the square root, whole-number
   operations and reads and writes of a number's 64 bits ONLY. The language standard requires each of those to give
   the same bits on every device, so these functions give the same bits on every device. No library function of Math
   is called: the engine's own sin, cos, exp, log, atan2, pow and hypot differ in the last place between devices.

   sin, cos, exp, log, atan and atan2 are the public FreeBSD/Sun "fdlibm" routines, line for line. Their stated
   error is below 1 unit in the last place. hypot is the scaled, compensated sum most engines use. powCR is the
   power correctly rounded: the nearest number to the true value, which no other method can better.

   Limits (they throw rather than answer wrongly): sin and cos take |x| up to 2^20 * pi/2 (1,647,099);
   powCR takes x > 0 (or x = 0 with y > 0), |y| below 2^40, and a result that is a normal number. */

const buf = new ArrayBuffer(8);
const dv = new DataView(buf);
const hiWord = (x: number): number => { dv.setFloat64(0, x); return dv.getInt32(0); };
const loWord = (x: number): number => { dv.setFloat64(0, x); return dv.getUint32(4); };
const words = (h: number, l: number): number => { dv.setInt32(0, h | 0); dv.setUint32(4, l >>> 0); return dv.getFloat64(0); };
const setHigh = (x: number, h: number): number => { dv.setFloat64(0, x); dv.setInt32(0, h | 0); return dv.getFloat64(0); };
const K = words;
const fabs = (x: number): number => (x < 0 ? -x : (x === 0 ? 0 : x));

// ---- constants, by their bits ----
const invpio2 = K(0x3FE45F30, 0x6DC9C883), pio2_1 = K(0x3FF921FB, 0x54400000), pio2_1t = K(0x3DD0B461, 0x1A626331),
  pio2_2 = K(0x3DD0B461, 0x1A600000), pio2_2t = K(0x3BA3198A, 0x2E037073), pio2_3 = K(0x3BA3198A, 0x2E000000),
  pio2_3t = K(0x397B839A, 0x252049C1);
const npio2_hw = [
  0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A,
  0x402F6A7A, 0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
  0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C, 0x4043A28C, 0x40446B9C, 0x404534AC,
  0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB,
];
let y0 = 0, y1 = 0; // the two parts of the reduced argument

function remPio2(x: number): number {
  const hx = hiWord(x);
  const ix = hx & 0x7FFFFFFF;
  let z: number, w: number, t: number, r: number, fn: number, n: number;
  if (ix <= 0x3FE921FB) { y0 = x; y1 = 0; return 0; }
  if (ix < 0x4002D97C) {
    if (hx > 0) {
      z = x - pio2_1;
      if (ix !== 0x3FF921FB) { y0 = z - pio2_1t; y1 = (z - y0) - pio2_1t; }
      else { z -= pio2_2; y0 = z - pio2_2t; y1 = (z - y0) - pio2_2t; }
      return 1;
    }
    z = x + pio2_1;
    if (ix !== 0x3FF921FB) { y0 = z + pio2_1t; y1 = (z - y0) + pio2_1t; }
    else { z += pio2_2; y0 = z + pio2_2t; y1 = (z - y0) + pio2_2t; }
    return -1;
  }
  if (ix <= 0x413921FB) {
    t = fabs(x);
    n = (t * invpio2 + 0.5) | 0;
    fn = n;
    r = t - fn * pio2_1;
    w = fn * pio2_1t;
    if (n < 32 && ix !== npio2_hw[n - 1]!) {
      y0 = r - w;
    } else {
      const j = ix >> 20;
      y0 = r - w;
      let high = hiWord(y0) >>> 0;
      let i = j - ((high >>> 20) & 0x7FF);
      if (i > 16) {
        t = r; w = fn * pio2_2; r = t - w; w = fn * pio2_2t - ((t - r) - w);
        y0 = r - w;
        high = hiWord(y0) >>> 0;
        i = j - ((high >>> 20) & 0x7FF);
        if (i > 49) { t = r; w = fn * pio2_3; r = t - w; w = fn * pio2_3t - ((t - r) - w); y0 = r - w; }
      }
    }
    y1 = (r - y0) - w;
    if (hx < 0) { y0 = -y0; y1 = -y1; return -n; }
    return n;
  }
  throw new RangeError('exact sin/cos: the argument is beyond 2^20 * pi/2');
}

const C1 = K(0x3FA55555, 0x5555554C), C2 = K(0xBF56C16C, 0x16C15177), C3 = K(0x3EFA01A0, 0x19CB1590),
  C4 = K(0xBE927E4F, 0x809C52AD), C5 = K(0x3E21EE9E, 0xBDB4B1C4), C6 = K(0xBDA8FAE9, 0xBE8838D4);
function kCos(x: number, y: number): number {
  const ix = hiWord(x) & 0x7FFFFFFF;
  if (ix < 0x3E400000) { if ((x | 0) === 0) return 1; }
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3FD33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3FE90000 ? 0.28125 : words(ix - 0x00200000, 0);
  const iz = 0.5 * z - qx;
  const a = 1 - qx;
  return a - (iz - (z * r - x * y));
}
const S1 = K(0xBFC55555, 0x55555549), S2 = K(0x3F811111, 0x1110F8A6), S3 = K(0xBF2A01A0, 0x19C161D5),
  S4 = K(0x3EC71DE3, 0x57B1FE7D), S5 = K(0xBE5AE5E6, 0x8A2B9CEB), S6 = K(0x3DE5D93A, 0x5ACFD57C);
function kSin(x: number, y: number, iy: number): number {
  const ix = hiWord(x) & 0x7FFFFFFF;
  if (ix < 0x3E400000) { if ((x | 0) === 0) return x; }
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

/** The cosine of x (radians). */
export function cos(x: number): number {
  const ix = hiWord(x) & 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) return kCos(x, 0);
  if (ix >= 0x7FF00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0: return kCos(y0, y1);
    case 1: return -kSin(y0, y1, 1);
    case 2: return -kCos(y0, y1);
    default: return kSin(y0, y1, 1);
  }
}
/** The sine of x (radians). */
export function sin(x: number): number {
  const ix = hiWord(x) & 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) return kSin(x, 0, 0);
  if (ix >= 0x7FF00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0: return kSin(y0, y1, 1);
    case 1: return kCos(y0, y1);
    case 2: return -kSin(y0, y1, 1);
    default: return -kCos(y0, y1);
  }
}

// ---- atan, atan2 ----
const atanhi = [K(0x3FDDAC67, 0x0561BB4F), K(0x3FE921FB, 0x54442D18), K(0x3FEF730B, 0xD281F69B), K(0x3FF921FB, 0x54442D18)];
const atanlo = [K(0x3C7A2B7F, 0x222F65E2), K(0x3C81A626, 0x33145C07), K(0x3C700788, 0x7AF0CBBD), K(0x3C91A626, 0x33145C07)];
const aT = [K(0x3FD55555, 0x5555550D), K(0xBFC99999, 0x9998EBC4), K(0x3FC24924, 0x920083FF), K(0xBFBC71C6, 0xFE231671),
  K(0x3FB745CD, 0xC54C206E), K(0xBFB3B0F2, 0xAF749A6D), K(0x3FB10D66, 0xA0D03D51), K(0xBFADDE2D, 0x52DEFD9A),
  K(0x3FA97B4B, 0x24760DEB), K(0xBFA2B444, 0x2C6A6C2F), K(0x3F90AD3A, 0xE322DA11)];
/** The angle whose tangent is x. */
export function atan(x: number): number {
  const hx = hiWord(x);
  const ix = hx & 0x7FFFFFFF;
  let id: number;
  if (ix >= 0x44100000) {
    if (ix > 0x7FF00000 || (ix === 0x7FF00000 && loWord(x) !== 0)) return x + x;
    return hx > 0 ? atanhi[3]! + atanlo[3]! : -atanhi[3]! - atanlo[3]!;
  }
  if (ix < 0x3FDC0000) {
    if (ix < 0x3E400000) return x;
    id = -1;
  } else {
    x = fabs(x);
    if (ix < 0x3FF30000) {
      if (ix < 0x3FE60000) { id = 0; x = (2.0 * x - 1) / (2.0 + x); }
      else { id = 1; x = (x - 1) / (x + 1); }
    } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); }
    else { id = 3; x = -1.0 / x; }
  }
  let z = x * x;
  const w = z * z;
  const s1 = z * (aT[0]! + w * (aT[2]! + w * (aT[4]! + w * (aT[6]! + w * (aT[8]! + w * aT[10]!)))));
  const s2 = w * (aT[1]! + w * (aT[3]! + w * (aT[5]! + w * (aT[7]! + w * aT[9]!))));
  if (id < 0) return x - x * (s1 + s2);
  z = atanhi[id]! - ((x * (s1 + s2) - atanlo[id]!) - x);
  return hx < 0 ? -z : z;
}
const pi_o_4 = K(0x3FE921FB, 0x54442D18), pi_o_2 = K(0x3FF921FB, 0x54442D18), pi = K(0x400921FB, 0x54442D18),
  pi_lo = K(0x3CA1A626, 0x33145C07), tiny300 = 1.0e-300;
/** The angle of the point (x, y), from -pi to pi. */
export function atan2(y: number, x: number): number {
  if (x !== x || y !== y) return x + y;
  const hx = hiWord(x), lx = loWord(x), hy = hiWord(y), ly = loWord(y);
  const ix = hx & 0x7FFFFFFF, iy = hy & 0x7FFFFFFF;
  if ((((hx - 0x3FF00000) | 0) | lx) === 0) return atan(y);
  let m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) {
    switch (m) { case 0: case 1: return y; case 2: return pi + tiny300; default: return -pi - tiny300; }
  }
  if ((ix | lx) === 0) return hy < 0 ? -pi_o_2 - tiny300 : pi_o_2 + tiny300;
  if (ix === 0x7FF00000) {
    if (iy === 0x7FF00000) {
      switch (m) { case 0: return pi_o_4 + tiny300; case 1: return -pi_o_4 - tiny300; case 2: return 3.0 * pi_o_4 + tiny300; default: return -3.0 * pi_o_4 - tiny300; }
    } else {
      switch (m) { case 0: return 0; case 1: return -0; case 2: return pi + tiny300; default: return -pi - tiny300; }
    }
  }
  if (iy === 0x7FF00000) return hy < 0 ? -pi_o_2 - tiny300 : pi_o_2 + tiny300;
  const k = (iy - ix) >> 20;
  let z: number;
  if (k > 60) { z = pi_o_2 + 0.5 * pi_lo; m &= 1; }
  else if (hx < 0 && k < -60) z = 0.0;
  else z = atan(fabs(y / x));
  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return pi - (z - pi_lo);
    default: return (z - pi_lo) - pi;
  }
}

// ---- exp ----
const o_threshold = K(0x40862E42, 0xFEFA39EF), u_threshold = K(0xC0874910, 0xD52D3051),
  ln2HI = K(0x3FE62E42, 0xFEE00000), ln2LO = K(0x3DEA39EF, 0x35793C76), invln2 = K(0x3FF71547, 0x652B82FE),
  P1 = K(0x3FC55555, 0x5555553E), P2 = K(0xBF66C16C, 0x16BEBD93), P3 = K(0x3F11566A, 0xAF25DE2C),
  P4 = K(0xBEBBBD41, 0xC5D26BF1), P5 = K(0x3E663769, 0x72BEA4D0), E = K(0x4005BF0A, 0x8B145769),
  twom1000 = K(0x01700000, 0), two1023 = K(0x7FE00000, 0);
/** e to the power x. */
export function exp(x: number): number {
  let hx = hiWord(x) >>> 0;
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7FFFFFFF;
  let hi = 0, lo = 0, k = 0, t: number;
  if (hx >= 0x40862E42) {
    if (hx >= 0x7FF00000) {
      if (((hx & 0xFFFFF) | loWord(x)) !== 0) return x + x;
      return xsb === 0 ? x : 0.0;
    }
    if (x > o_threshold) return Infinity;
    if (x < u_threshold) return 0;
  }
  if (hx > 0x3FD62E42) {
    if (hx < 0x3FF0A2B2) {
      if (x === 1.0) return E;
      hi = x - (xsb ? -ln2HI : ln2HI);
      lo = xsb ? -ln2LO : ln2LO;
      k = 1 - xsb - xsb;
    } else {
      k = (invln2 * x + (xsb ? -0.5 : 0.5)) | 0;
      t = k;
      hi = x - t * ln2HI;
      lo = t * ln2LO;
    }
    x = hi - lo;
  } else if (hx < 0x3E300000) {
    return 1 + x;
  } else {
    k = 0;
  }
  t = x * x;
  const twopk = k >= -1021 ? words(0x3FF00000 + (k << 20), 0) : words(0x3FF00000 + ((k + 1000) << 20), 0);
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2.0) - x);
  const y = 1 - ((lo - (x * c) / (2.0 - c)) - hi);
  if (k >= -1021) {
    if (k === 1024) return y * 2.0 * two1023;
    return y * twopk;
  }
  return y * twopk * twom1000;
}

// ---- log ----
const ln2_hi = K(0x3FE62E42, 0xFEE00000), ln2_lo = K(0x3DEA39EF, 0x35793C76), two54 = K(0x43500000, 0),
  Lg1 = K(0x3FE55555, 0x55555593), Lg2 = K(0x3FD99999, 0x9997FA04), Lg3 = K(0x3FD24924, 0x94229359),
  Lg4 = K(0x3FCC71C5, 0x1D8E78AF), Lg5 = K(0x3FC74664, 0x96CB03DE), Lg6 = K(0x3FC39A09, 0xD078C69F),
  Lg7 = K(0x3FC2F112, 0xDF3E5244), third = 0.33333333333333333;
/** The natural logarithm. */
export function log(x: number): number {
  let hx = hiWord(x);
  const lx = loWord(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7FFFFFFF) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54; x *= two54; hx = hiWord(x);
  }
  if (hx >= 0x7FF00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000FFFFF;
  let i = (hx + 0x95F64) & 0x100000;
  x = setHigh(x, hx | (i ^ 0x3FF00000));
  k += (i >> 20);
  const f = x - 1.0;
  let R: number, dk: number;
  if ((0x000FFFFF & (2 + hx)) < 3) {
    if (f === 0) {
      if (k === 0) return 0;
      dk = k;
      return dk * ln2_hi + dk * ln2_lo;
    }
    R = f * f * (0.5 - third * f);
    if (k === 0) return f - R;
    dk = k;
    return dk * ln2_hi - ((R - dk * ln2_lo) - f);
  }
  const s = f / (2.0 + f);
  dk = k;
  const z = s * s;
  i = hx - 0x6147A;
  const w = z * z;
  const j = 0x6B851 - hx;
  const t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
  const t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
  i |= j;
  R = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + R));
    return dk * ln2_hi - ((hfsq - (s * (hfsq + R) + dk * ln2_lo)) - f);
  }
  if (k === 0) return f - s * (f - R);
  return dk * ln2_hi - ((s * (f - R) - dk * ln2_lo) - f);
}

// ---- hypot of two numbers: the largest magnitude scaled out, a compensated sum, one square root ----
/** The length of the vector (a, b). */
export function hypot(a: number, b: number): number {
  a = fabs(a); b = fabs(b);
  if (a === Infinity || b === Infinity) return Infinity;
  if (a !== a || b !== b) return NaN;
  const max = a > b ? a : b;
  if (max === 0) return 0;
  let sum = 0, compensation = 0;
  for (const v of [a, b]) {
    const n = v / max;
    const summand = n * n - compensation;
    const preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
  }
  return Math.sqrt(sum) * max;
}

/** Whether the vector (dx, dy) is no longer than r, r not negative: the squares are compared, so no root is taken. */
export function insideRadius(dx: number, dy: number, r: number): boolean { return dx * dx + dy * dy <= r * r; }

/** One half raised to the power n. For a whole n from 0 up it is repeated halving, each step exact (a power of two),
    so it is the true value; any other n goes to powCR. */
export function halfTo(n: number): number {
  if (!Number.isInteger(n) || n < 0) return powCR(0.5, n);
  let p = 1;
  for (let i = 0; i < n && p !== 0; i++) p *= 0.5;
  return p;
}

// ---- powCR: x^y CORRECTLY ROUNDED (the double nearest the true value), by whole-number arithmetic alone ----
// Method: the true value is worked out as a big whole number scaled by 2^P (P = 128 bits, then 1,536 if a result
// is too close to the halfway point between two doubles to call), with an error far below the guard used,
// and rounded once to 53 bits, ties to even. Every step is integer add, multiply, divide and shift, so the result is
// the same on every device by construction; and because it is THE nearest double, it equals the result of any
// library whose pow is correctly rounded for that input.
// Domain (throws outside it): x > 0 finite (x = 0 with y > 0 gives 0), y finite with |y| < 2^40, result a normal double.
// A value within 2^-64 of halfway between two doubles (about one call in a thousand) is settled by the 1,536-bit
// pass; a true value exactly halfway rounds to the even neighbour.
const B52 = 1n << 52n, B53 = 1n << 53n, SQRT2_52 = 6369051672525773n; // floor(sqrt(2) * 2^52)
const ln2Cache = new Map<bigint, bigint>();
function atanhSeries(z: bigint, P: bigint): bigint { // z scaled by 2^P, |z| < 1/3
  const z2 = (z * z) >> P;
  let sum = 0n, term = z, k = 1n;
  while (term !== 0n) { sum += term / k; term = (term * z2) / (1n << P); k += 2n; }
  return sum;
}
function ln2Fixed(P: bigint): bigint { let v = ln2Cache.get(P); if (v === undefined) { v = 2n * atanhSeries((1n << P) / 3n, P); ln2Cache.set(P, v); } return v; }
function split(x: number): { neg: boolean; man: bigint; exp: number } { // finite non-zero x = sign * man * 2^exp, man a whole number
  dv.setFloat64(0, x);
  const bits = dv.getBigUint64(0);
  const e = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & (B52 - 1n);
  return e === 0 ? { neg: x < 0, man: frac, exp: -1074 } : { neg: x < 0, man: frac | B52, exp: e - 1075 };
}
function bitLength(v: bigint): number { return v.toString(2).length; }
function roundScaled(E: bigint, P: number, k: number): number { // nearest double to E * 2^(k - P), E > 0
  const shift = BigInt(bitLength(E) - 53);
  let q = E >> shift;
  const rem = E & ((1n << shift) - 1n), half = 1n << (shift - 1n);
  if (rem > half || (rem === half && (q & 1n) === 1n)) q += 1n;
  let e2 = Number(shift) - P + k;
  if (q === B53) { q = B52; e2 += 1; }
  if (e2 + 52 < -1022 || e2 + 52 > 1023) throw new RangeError('exact powCR: result outside the normal range');
  return Number(q) / 4503599627370496 * words((1023 + e2 + 52) << 20, 0); // both steps exact: no overflow on the way
}
/** x to the power y, correctly rounded. */
export function powCR(x: number, y: number): number {
  if (y === 0 || x === 1) return 1;
  if (y === 1) return x;
  if (x === 0 && y > 0) return 0;
  if (!(x > 0) || x === Infinity || y !== y || y === Infinity || y === -Infinity || fabs(y) >= 1099511627776) throw new RangeError('exact powCR: outside the supported domain');
  const sx = split(x), sy = split(y);
  for (let P = 128; ; P = 1536) {
    const Pn = BigInt(P), ONE = 1n << Pn;
    // ln x = ln(t) + e * ln 2, with t = man / 2^bits in [sqrt(1/2), sqrt(2))
    let man = sx.man, e = sx.exp;
    const up = 53 - bitLength(man);            // subnormal x: bring to 53 bits
    man <<= BigInt(up); e -= up;
    let den = B52; e += 52;
    if (man > SQRT2_52) { den = B53; e += 1; }
    const z = ((man - den) << Pn) / (man + den);
    const LN2 = ln2Fixed(Pn);
    const lnx = 2n * atanhSeries(z, Pn) + BigInt(e) * LN2;
    let Lg = lnx * sy.man;                     // y * ln x, scaled by 2^P
    Lg = sy.exp >= 0 ? Lg << BigInt(sy.exp) : Lg / (1n << BigInt(-sy.exp));
    if (sy.neg) Lg = -Lg;
    let k = (2n * Lg + LN2) / (2n * LN2);      // nearest whole number of ln 2 (any nearby one will do)
    if (2n * Lg + LN2 < 0n && (2n * Lg + LN2) % (2n * LN2) !== 0n) k -= 1n;
    const r = Lg - k * LN2;
    let sum = ONE, term = ONE, i = 1n;
    while (term !== 0n) { term = (term * r) / (ONE * i); sum += term; i += 1n; }
    const guard = 1n << BigInt(P - 64);
    const lo = roundScaled(sum - guard, P, Number(k)), hi = roundScaled(sum + guard, P, Number(k));
    if (lo === hi) return lo;
    if (P >= 1536) {
      // Not settled at 2^-64: settle it at 2^-1024. Still unsettled there means the true value IS the halfway point
      // (a whole power of a whole number, say), and it rounds to the even neighbour as the standard rounds.
      const fine = 1n << BigInt(P - 1024);
      const below = roundScaled(sum - fine, P, Number(k)), above = roundScaled(sum + fine, P, Number(k));
      return below === above || (loWord(below) & 1) === 0 ? below : above;
    }
  }
}
