/* Every place where the game's own code moved from the engine's library maths to the exact maths decides what it
   decided before. Each "before" is worked out here by an independent path that still calls Math.pow, Math.sin,
   Math.cos and Math.hypot, as the code did; only DISCRETE outcomes are compared (a region's place in the order, the
   region rolled, a season word, the time of day, inside or outside a radius, hit or miss, the percentage shown),
   because the engine's raw last place is the thing that differs between devices.
   Each comparison is also run against a faulty "before" and must then report differences: the check bites. */
import { describe, expect, it } from 'vitest';
import { worldSweepBudget } from '../support/budget.js';
import { loadRecorded } from '../support/v1-recorded.js';
import { TAME_ODDS_V1, captureChanceV1, captureHitV1, formatCaptureChancePercentV1 } from '@cf/domain-acquisition';
import { biomeComposition, biomeForLanding, effectiveWeather, hasSeasons, seasonAt, timeOfDayAt, worldEnvironment } from '@cf/domain-landing';
import type { LandingPlanet, WorldEnvironment } from '@cf/domain-landing';
import { planetParams } from '@cf/domain-planetgen';
import { TAU, hashInt, makeNoise, mulberry32 } from '@cf/domain-rand';
import { halfTo, powCR } from '@cf/domain-rand/exact-maths';
import { ASC_RING_R, BIOME_SETS, REGIONS } from '@cf/domain-strays';
import { HOME_GAL_SEED, HOME_POS, SOL_POS } from '@cf/domain-worldconfig';
import { fineStarsInCell, galaxiesInCell, galaxyProfile, starsInCell } from '@cf/domain-worldgen';
import { ascAllowsCanonicalStar, ascAllowsStar, withinReachOf } from '@cf/scene';

worldSweepBudget();

const BANDS = ['hot', 'temperate', 'cold', 'frozen'] as const;

describe('the noise (rand: halfTo for Math.pow(0.5, octaves))', () => {
  /** The noise as it was, with the engine's power function. */
  function noiseBefore(seed: number, pow: (x: number, y: number) => number): (x: number, y: number, oct?: number) => number {
    const r = mulberry32(seed);
    const perm = new Uint8Array(512);
    const p = [...Array(256).keys()];
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = p[i]!; p[i] = p[j]!; p[j] = t; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255]!;
    const fade = (t: number): number => t * t * (3 - 2 * t);
    function n2(x: number, y: number): number {
      const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
      x -= Math.floor(x); y -= Math.floor(y);
      const tl = perm[(perm[X]! + Y) & 511]! / 255, tr = perm[(perm[(X + 1) & 255]! + Y) & 511]! / 255;
      const bl = perm[(perm[X]! + Y + 1) & 511]! / 255, br = perm[(perm[(X + 1) & 255]! + Y + 1) & 511]! / 255;
      const u = fade(x), v = fade(y);
      return (tl * (1 - u) + tr * u) * (1 - v) + (bl * (1 - u) + br * u) * v;
    }
    return (x, y, oct) => {
      let a = 0, amp = 0.5, f = 1;
      for (let o = 0; o < (oct || 4); o++) { a += amp * n2(x * f, y * f); amp *= 0.5; f *= 2; }
      return a / (1 - pow(0.5, oct || 4));
    };
  }
  const differences = (pow: (x: number, y: number) => number): number => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const now = makeNoise(seed), before = noiseBefore(seed, pow), r = mulberry32(seed ^ 0xA11);
      for (let i = 0; i < 1500; i++) {
        const x = (r() - 0.5) * 400, y = (r() - 0.5) * 400, oct = [undefined, 0, 1, 2, 3, 4, 5, 6, 8, 12][i % 10];
        if (!Object.is(now(x, y, oct), before(x, y, oct))) n += 1;
      }
    }
    return n;
  };

  it('every value is the same number to the last bit, over 60,000 points and 0 to 12 octaves', () => {
    for (let n = 0; n <= 12; n++) expect(halfTo(n), String(n)).toBe(Math.pow(0.5, n));
    expect(differences(Math.pow)).toBe(0);
  });

  it('the check bites: a power one part in a million million off changes values', () => {
    expect(differences((x, y) => Math.pow(x, y) * (1 + 1e-12))).toBeGreaterThan(1000);
  });
});

describe('the mix of regions and the region rolled (landing/region: powCR for Math.pow)', () => {
  type Entry = { k: string; w: number; land?: number; bands?: readonly string[] };
  const SETS = BIOME_SETS as unknown as Readonly<Record<string, readonly Entry[]>>;
  /** The mix as it was (LEGACY 13294-13322), with the engine's power function. */
  function compositionBefore(planet: LandingPlanet, band: string, pow: (x: number, y: number) => number): Array<{ k: string; pct: number }> | null {
    const set = SETS[planet.type];
    if (!set) return null;
    const bd = band === 'frozen' ? 'cold' : band;
    const cands = set.filter((b) => !b.bands || b.bands.includes(bd));
    const pool = cands.length ? cands : set;
    const r = mulberry32(hashInt(planet.seed, 0xC0FF, 3) >>> 0);
    const wet = 0.5 + r() * 1.4, relief = 0.6 + r() * 0.8, gamma = 0.65 + r() * 1.15;
    const ice = planet.iceAmt != null ? planet.iceAmt : (bd === 'cold' ? 0.7 : 0.2);
    let total = 0;
    const weighted = pool.map((b) => {
      let w = b.w;
      const landF = b.land != null ? b.land / 100 : 0.9;
      w *= (1 + (1 - landF) * wet * 2.2);
      if (b.bands && b.bands.includes('cold')) w *= (0.5 + ice * 1.5);
      if (b.bands && b.bands.includes('hot')) w *= (1.3 - ice * 0.7);
      w *= (0.8 + relief * 0.4);
      w = pow(Math.max(w, 0.001), gamma);
      total += w;
      return { k: b.k, w };
    });
    return weighted.map((x) => ({ k: x.k, pct: x.w / total })).sort((a, b) => b.pct - a.pct);
  }
  const rollBefore = (planet: LandingPlanet, comp: ReadonlyArray<{ k: string; pct: number }>, salt: number): string => {
    let v = mulberry32(hashInt(planet.seed, 0x1A2D, (salt | 0) + 1) >>> 0)();
    for (const c of comp) { v -= c.pct; if (v <= 0) return c.k; }
    return comp[comp.length - 1]!.k;
  };
  /** The worlds of the run: generated worlds of 4,000 seeds and every world the recorded fixture names, in all four bands. */
  function* worlds(): Generator<readonly [LandingPlanet, string]> {
    for (let seed = 1; seed <= 4000; seed++) {
      if (seed === 133) continue;   // Earth rolls its own table, which takes no power
      const P = planetParams(seed) as unknown as LandingPlanet;
      for (const band of BANDS) yield [P, band];
    }
    for (const c of loadRecorded('landing-region').cases as Array<{ group: string; input: { seed: number; type: string; band: string; iceAmt?: number | null } }>) {
      if (c.group !== 'composition' || c.input.seed === 133) continue;
      yield [c.input.iceAmt == null ? { seed: c.input.seed, type: c.input.type } : { seed: c.input.seed, type: c.input.type, iceAmt: c.input.iceAmt }, c.input.band];
    }
  }
  function compare(pow: (x: number, y: number) => number): { worlds: number; order: number; rolled: number; shares: number } {
    const out = { worlds: 0, order: 0, rolled: 0, shares: 0 };
    for (const [planet, band] of worlds()) {
      const now = biomeComposition(planet, band), before = compositionBefore(planet, band, pow);
      out.worlds += 1;
      if (now === null || before === null) { if ((now === null) !== (before === null)) out.order += 1; continue; }
      if (now.map((s) => s.biome.k).join() !== before.map((s) => s.k).join()) out.order += 1;
      // The share itself moves in its last place, by design; a part in a million million is far above that.
      if (now.some((s, i) => Math.abs(s.pct - (before[i]?.pct ?? NaN)) > 1e-12)) out.shares += 1;
      for (let i = 0; i < 6; i++) if (biomeForLanding(planet, band, i * 132, false)?.k !== rollBefore(planet, before, i * 132)) out.rolled += 1;
    }
    return out;
  }

  it('the same regions in the same order, the same region rolled, and shares the same to a part in a million million', () => {
    const got = compare(Math.pow);
    expect(got.worlds).toBe(3999 * 4 + 1153);
    expect(got).toEqual({ worlds: got.worlds, order: 0, rolled: 0, shares: 0 });
  });

  it('the check bites: a power one part in a thousand off changes orders, rolls and shares', () => {
    const got = compare((x, y) => Math.pow(x, y) * (1 + 0.001 * (((x * 1e6) | 0) % 3 - 1)));
    expect(got.order).toBeGreaterThan(0);
    expect(got.rolled).toBeGreaterThan(0);
    expect(got.shares).toBeGreaterThan(1000);
  });

  it('the one power behind the 16 re-recorded shares is the nearest number, where this machine gave its neighbour', () => {
    expect(powCR(22.485241117911954, 0.6748246724600904)).toBe(8.171350148220831);
  });
});

describe('the season and the time of day (landing/environment: exact sin and cos)', () => {
  const frac = (v: number): number => ((v % 1) + 1) % 1;
  const seasonBefore = (planet: { type: string }, env: WorldEnvironment, t: number, sin: (x: number) => number): number =>
    (hasSeasons(planet, env) ? sin(frac(t / env.yearLen + env.phase / TAU) * TAU) : 0);
  const word = (planet: { type: string }, env: WorldEnvironment, s: number, next: number): string | null =>
    (!hasSeasons(planet, env) ? null : s < -0.45 ? 'deep winter' : s > 0.45 ? 'high summer' : next >= s ? 'spring' : 'autumn');
  const timeBefore = (env: WorldEnvironment, t: number, cos: (x: number) => number): string => {
    const light = 0.5 + 0.5 * cos((frac(t / env.dayLen + env.phase / TAU) - 0.5) * TAU);
    return light > 0.72 ? 'day' : (light > 0.42 ? 'twilight' : 'night');
  };
  function compare(sin: (x: number) => number, cos: (x: number) => number): { moments: number; season: number; snow: number; time: number } {
    const out = { moments: 0, season: 0, snow: 0, time: 0 };
    for (let i = 0; i < 60_000; i++) {
      const seed = i + 1, P = planetParams(seed) as unknown as { seed: number; type: string };
      const env = worldEnvironment(P, BANDS[seed % 3]!);
      for (const t of [0, i % 1000, (i * 0.617) % 600, ((i * 7919) % 3_600_000) / 1000, (i % 5000) / 60, ((i * 104729) % 86_400_000) / 1000]) {
        out.moments += 1;
        const now = seasonAt(P, env, t), before = seasonBefore(P, env, t, sin);
        if (word(P, env, now, seasonAt(P, env, t + 1)) !== word(P, env, before, seasonBefore(P, env, t + 1, sin))) out.season += 1;
        if (effectiveWeather(env, now) !== effectiveWeather(env, before)) out.snow += 1;
        if (timeOfDayAt(env, t) !== timeBefore(env, t, cos)) out.time += 1;
      }
    }
    return out;
  }

  it('the same season word, the same rain or snow and the same time of day at 360,000 moments', () => {
    expect(compare(Math.sin, Math.cos)).toEqual({ moments: 360_000, season: 0, snow: 0, time: 0 });
  });

  it('the check bites: a sine and cosine one part in a thousand off change words, snow and times', () => {
    const got = compare((x) => Math.sin(x) + 1e-3, (x) => Math.cos(x) + 1e-3);
    expect(got.season).toBeGreaterThan(0);
    expect(got.snow).toBeGreaterThan(0);
    expect(got.time).toBeGreaterThan(0);
  });
});

describe('the capture odds (acquisition/capture-planner: a table of six for Math.pow(0.9, ring))', () => {
  const VERBS = ['tame', 'scavenge', 'sample'] as const;
  const chanceBefore = (verb: string, tier: number, ring: number, points: number, pow: (x: number, y: number) => number): number => {
    let base: number = TAME_ODDS_V1[tier]!;
    if (verb === 'scavenge') base = Math.min(0.95, base * 1.6);
    else if (verb === 'sample') base = Math.min(0.90, base * 1.5);
    base *= pow(0.9, ring);
    const v = base + Math.min(0.25, points * 0.015);
    return v < 0.02 ? 0.02 : (v > 0.95 ? 0.95 : v);
  };
  function compare(pow: (x: number, y: number) => number): { combinations: number; shown: number; hits: number; exact: number } {
    const out = { combinations: 0, shown: 0, hits: 0, exact: 0 };
    const r = mulberry32(0xCA97);
    for (const verb of VERBS) for (let tier = 0; tier <= 14; tier++) for (let ring = 0; ring <= 5; ring++) for (let points = 0; points <= 40; points++) {
      const now = captureChanceV1({ verb, tier: tier as 0, ring: ring as 0, contactCapturePoints: points });
      const before = chanceBefore(verb, tier, ring, points, pow);
      out.combinations += 1;
      if (now !== before) out.exact += 1;
      if (formatCaptureChancePercentV1(now) !== formatCaptureChancePercentV1(before)) out.shown += 1;
      // The rolls nearest the chance on the grid of the 32-bit draw, and 20 seeded rolls.
      const at = Math.floor(now * 4294967296);
      const draws = [-2, -1, 0, 1, 2].map((d) => (at + d) / 4294967296).filter((d) => d >= 0 && d < 1).concat(Array.from({ length: 20 }, () => r()));
      for (const draw of draws) if (captureHitV1(draw, now) !== captureHitV1(draw, before)) out.hits += 1;
    }
    return out;
  }

  it('the six odds are the nearest numbers to the true powers of 0.9', () => {
    const odds = [0, 1, 2, 3, 4, 5].map((ring) => captureChanceV1({ verb: 'tame', tier: 0, ring: ring as 0, contactCapturePoints: 0 }) / TAME_ODDS_V1[0]);
    expect([0, 1, 2, 3, 4, 5].map((ring) => powCR(0.9, ring))).toEqual([1, 0.9, 0.81, 0.7290000000000001, 0.6561, 0.5904900000000001]);
    odds.forEach((v, ring) => expect(Math.abs(v - powCR(0.9, ring)), String(ring)).toBeLessThan(1e-15));
    for (let ring = 0; ring <= 5; ring++) {
      // tier 0 tame is 0.6 * odds, unclamped: the table's own number is read back exactly through the product.
      expect(captureChanceV1({ verb: 'tame', tier: 0, ring: ring as 0, contactCapturePoints: 0 }), String(ring)).toBe(0.6 * powCR(0.9, ring));
    }
  });

  it('hit or miss and the percentage shown are the same in all 11,070 combinations', () => {
    const got = compare(Math.pow);
    expect({ combinations: got.combinations, shown: got.shown, hits: got.hits }).toEqual({ combinations: 11_070, shown: 0, hits: 0 });
  });

  it('the check bites: odds of 0.9001 a ring change percentages and hits', () => {
    const got = compare((x, y) => Math.pow(x + 0.0001, y));
    expect(got.shown).toBeGreaterThan(0);
    expect(got.hits).toBeGreaterThan(0);
  });
});

describe('the Neighborhood ring and the reach (scene/charter: squares compared for Math.hypot)', () => {
  const ring = ASC_RING_R as number;
  const radii = REGIONS as ReadonlyArray<{ sigs: number; r: number }>;
  function compare(hypot: (a: number, b: number) => number): { stars: number; inside: number; ring: number; galaxies: number; within: number; reach: number } {
    const out = { stars: 0, inside: 0, ring: 0, galaxies: 0, within: 0, reach: 0 };
    const seed = HOME_GAL_SEED as number, prof = galaxyProfile(seed), home = { seed, x: HOME_POS.x, y: HOME_POS.y };
    const star = (s: { x: number; y: number; seed: number }): void => {
      if (s.seed === undefined) return;
      const before = hypot(s.x - SOL_POS.x, s.y - SOL_POS.y) <= ring;
      out.stars += 1;
      if (before) out.inside += 1;
      // Sol itself is let through before the radius is asked; every other star is the radius alone.
      if (s.x === SOL_POS.x && s.y === SOL_POS.y) return;
      if (ascAllowsStar(1, seed, s) !== before) out.ring += 1;
      if (ascAllowsCanonicalStar(1, home, s) !== before) out.ring += 1;
    };
    for (let cx = -49; cx < 49; cx++) for (let cy = -49; cy < 49; cy++) for (const s of starsInCell(seed, prof, cx, cy).stars) star(s);
    for (let fx = -86; fx < 86; fx++) for (let fy = -86; fy < 86; fy++) for (const s of fineStarsInCell(seed, prof, fx, fy) as Array<{ x: number; y: number; seed: number }>) star(s);
    for (let cx = -160; cx < 160; cx++) for (let cy = -160; cy < 160; cy++) for (const g of galaxiesInCell(cx, cy)) {
      out.galaxies += 1;
      const d = hypot(g.x - HOME_POS.x, g.y - HOME_POS.y);
      for (const R of radii) {
        if (d <= R.r) out.within += 1;
        if (withinReachOf(R.sigs, g.x, g.y) !== (d <= R.r)) out.reach += 1;
      }
    }
    return out;
  }

  it('all 2,068 stars of the home galaxy and every galaxy of 102,400 universe cells is on the same side of every radius', () => {
    const got = compare(Math.hypot);
    expect(got.stars).toBe(2068);
    expect(got.inside).toBe(132);
    expect(got.inside).toBeLessThan(got.stars);
    expect(got.galaxies).toBeGreaterThan(50_000);
    expect(got.within).toBeGreaterThan(100);
    expect({ ring: got.ring, reach: got.reach }).toEqual({ ring: 0, reach: 0 });
  });

  it('the check bites: a length one part in twenty off moves stars and galaxies across a radius', () => {
    const got = compare((a, b) => Math.hypot(a, b) * 1.05);
    expect(got.ring).toBeGreaterThan(0);
    expect(got.reach).toBeGreaterThan(0);
  });
});
