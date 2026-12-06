/* Earth is known by its whole place, never by a planet number alone.

   The legacy game (celestial-frontier.html 1.8.9) knows Earth as "the planet whose seed is 133", wherever it is, and
   gives a fixed answer to "the planet whose seed is 134" outside Sol. A generated planet's seed is
   hashInt(star seed, slot * 101 + 7, slot * 53 + 3) (LEGACY `_systemFor`), and hashInt is one-to-one in its seed:
   for each slot exactly one star seed gives the planet the number 133. So such worlds exist, and this file finds
   them with the game's own generator. The game departs from the legacy game here, by name: a world is Earth by its
   galaxy, its star and its number together. These tests hold three things:
   - the collision is real: generated worlds numbered 133 and 134, and stars with Sol's number, in a stated scan;
   - the lifted legacy modules, asked through the game's wrappers, give every world but the named numbers exactly
     the answer they give when asked directly, over a long run of plain consecutive seeds;
   - Earth itself gets from the wrappers exactly what the lifted modules give the number 133. */
import { describe, expect, it } from 'vitest';
import {
  moonDescriptor, moonDescriptorOf, planetDescriptor, planetDescriptorAtEcologyEpoch,
} from '@cf/domain-descriptors';
import { biosphere, biosphereOf, civilization, planetSpecies, planetSpeciesAtEcologyEpoch } from '@cf/domain-ecology';
import { biomeComposition, biomeForLanding, earthLandingComposition, worldEnvironmentOf } from '@cf/domain-landing';
import { planetParams } from '@cf/domain-planetgen';
import { hashInt, mulberry32, streamTwin } from '@cf/domain-rand';
import { biomeFor, biomeOf } from '@cf/domain-strays';
import { climateBand, climateBandOf } from '@cf/domain-surveyphrases';
import { EARTH_SEED, HOME_GAL_SEED, HOME_POS, SOL_POS, SOL_SEED, isEarthPlace, isSolPlace } from '@cf/domain-worldconfig';
import { galaxiesInCell, galaxyProfile, starsInCell, systemFor } from '@cf/domain-worldgen';
import { worldSweepBudget } from '../support/budget.js';

worldSweepBudget();

type Raw = Record<string, unknown>;
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value) ?? 'null');

/* hashInt undone: the one seed that hashInt takes to `out` at (x, y). Each step of hashInt is one-to-one on 32 bits. */
function unshift(h: number, by: number): number {
  let r = h >>> 0;
  for (let k = 0; k < 6; k++) r = ((h >>> 0) ^ (r >>> by)) >>> 0;
  return r | 0;
}
function inverseOf(odd: number): number {
  let x = odd;
  for (let k = 0; k < 6; k++) x = Math.imul(x, 2 - Math.imul(odd, x));
  return x | 0;
}
const UNDO = [inverseOf(374761393), inverseOf(668265263), inverseOf(2246822519 | 0)] as const;
function seedGiving(out: number, x: number, y: number): number {
  let h = unshift(out, 13);
  h = unshift(Math.imul(h, UNDO[2]), 15);
  h = Math.imul(h, UNDO[1]) ^ (y | 0);
  return (Math.imul(h, UNDO[0]) ^ (x | 0)) >>> 0;
}
const planetSeedAt = (star: number, slot: number): number => hashInt(star, slot * 101 + 7, slot * 53 + 3);

/** The stars whose generated system holds a planet of this number, by the slot it stands in. */
function starsHolding(planet: number): Map<number, number> {
  const found = new Map<number, number>();
  for (let slot = 0; slot < 7; slot++) {
    const star = seedGiving(planet, slot * 101 + 7, slot * 53 + 3);
    if ((systemFor(star).planets[slot]?.P as Raw | undefined)?.['seed'] === planet) found.set(star, slot);
  }
  return found;
}

describe('a generated world can be given Earth\'s number', () => {
  it('hashInt is undone exactly, so each planet slot has one star seed that gives a number', () => {
    for (let k = 0; k < 5000; k++) {
      const seed = hashInt(k, 77, 3), x = (k * 7919) | 0, y = -k * 31;
      expect(seedGiving(hashInt(seed, x, y), x, y)).toBe(seed);
    }
    for (const number of [133, 134]) for (let slot = 0; slot < 7; slot++) {
      expect(planetSeedAt(seedGiving(number, slot * 101 + 7, slot * 53 + 3), slot)).toBe(number);
    }
  });

  it('three star seeds have a generated planet numbered 133, and three one numbered 134: the same two worlds each time', () => {
    const earths = starsHolding(133), marses = starsHolding(134);
    expect([...earths]).toEqual([[1420541153, 0], [3271984417, 1], [712952041, 4]]);
    expect([...marses]).toEqual([[1691232223, 0], [3779507775, 1], [4143479551, 3]]);
    // The number fixes the world: a planet's own numbers are all drawn from its seed.
    for (const [star, slot] of earths) {
      expect(systemFor(star).sol).toBeUndefined();
      expect(systemFor(star).planets[slot]).toMatchObject({ name: 'Seisa', P: { seed: 133, type: 'desert', moons: 2 } });
    }
    for (const [star, slot] of marses) expect(systemFor(star).planets[slot]).toMatchObject({ name: 'Gnion', P: { seed: 134, type: 'ice' } });
    expect(planetParams(133).type).toBe('desert');
    expect(planetParams(134).type).toBe('ice');
  });

  it('the 1,401 by 1,401 universe cells around home hold one generated world numbered 133 and four numbered 134', () => {
    // For each such star and each place a galaxy can hold a star, the one galaxy seed that puts it there.
    const stars = new Map<number, number>();
    for (const number of [133, 134]) for (const star of starsHolding(number).keys()) stars.set(star, number);
    const galaxySeeds = new Map<number, readonly [number, number, number]>();
    for (const star of stars.keys()) for (let cx = -30; cx <= 29; cx++) for (let cy = -30; cy <= 29; cy++) for (let i = 0; i < 24; i++) {
      galaxySeeds.set((seedGiving(star, cx * 31 + i, cy * 17 + i * 3) ^ 0xabc) >>> 0, [star, cx, cy]);
    }
    const found: string[] = [];
    let galaxies = 0;
    for (let ux = -700; ux <= 700; ux++) for (let uy = -700; uy <= 700; uy++) {
      for (const galaxy of galaxiesInCell(ux, uy) as unknown as Array<{ seed: number }>) {
        galaxies++;
        const hit = galaxySeeds.get(galaxy.seed);
        if (hit === undefined) continue;
        const [star, cx, cy] = hit;
        // The game's own star generator decides: the cell must really hold the star.
        if ((starsInCell(galaxy.seed, galaxyProfile(galaxy.seed), cx, cy).stars as Array<{ seed: number }>).some((one) => one.seed === star)) {
          found.push(`${stars.get(star)} at cell ${ux},${uy} galaxy ${galaxy.seed} star ${star}`);
        }
      }
    }
    expect(galaxies).toBeGreaterThan(1_500_000);
    expect(found).toEqual([
      '133 at cell -678,-275 galaxy 3048077458 star 712952041',
      '134 at cell -97,181 galaxy 3282229753 star 3779507775',
      '134 at cell 97,-181 galaxy 3282229753 star 3779507775',
      '134 at cell 190,66 galaxy 817853784 star 1691232223',
      '134 at cell 267,-622 galaxy 1865406111 star 1691232223',
    ]);
  });

  it('a generated galaxy holds a star with Sol\'s number, which is not Sol', () => {
    const galaxy = (galaxiesInCell(1154, 1245) as unknown as Array<{ seed: number; x: number; y: number }>).find((one) => one.seed === 70721635)!;
    const star = (starsInCell(galaxy.seed, galaxyProfile(galaxy.seed), 23, -5).stars as Array<{ seed: number; x: number; y: number; sol?: boolean }>).find((one) => one.seed === SOL_SEED)!;
    expect(star.sol).toBeUndefined();
    expect(isSolPlace(galaxy, star)).toBe(false);
    expect(isEarthPlace(galaxy, star, 133)).toBe(false);
  });
});

describe('Earth is its whole place', () => {
  const home = { seed: HOME_GAL_SEED, ...HOME_POS }, sol = { seed: SOL_SEED, ...SOL_POS };
  it('only Sol\'s world of the number 133 is Earth; every other part must agree too', () => {
    expect(EARTH_SEED).toBe(133);
    expect(isEarthPlace(home, sol, 133)).toBe(true);
    expect(isEarthPlace(home, sol, 134)).toBe(false);
    expect(isEarthPlace(home, { ...sol, seed: 712952041 }, 133)).toBe(false);
    expect(isEarthPlace(home, { ...sol, x: 561 }, 133)).toBe(false);
    expect(isEarthPlace({ ...home, seed: 3048077458 }, sol, 133)).toBe(false);
    expect(isEarthPlace({ ...home, y: 60 }, sol, 133)).toBe(false);
    expect(isEarthPlace(null, sol, 133)).toBe(false);
    expect(isEarthPlace(home, null, 133)).toBe(false);
    expect(isSolPlace(home, sol)).toBe(true);
  });
});

describe('the lifted modules, asked without the number', () => {
  const TYPES = ['terran', 'ocean', 'desert', 'ice', 'rocky', 'venus', 'lava', 'gas'] as const;
  const BANDS = ['temperate', 'hot', 'cold', 'frozen'] as const;
  const stream = (seed: number): (() => number) => mulberry32((seed ^ 0x1234567) >>> 0);

  it('a stream twin seeds every stream as the seed does, and is not the seed', () => {
    for (const seed of [0, 1, 133, 134, 424242, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF]) {
      const twin = streamTwin(seed);
      expect(twin).not.toBe(seed);
      expect(twin | 0).toBe(seed | 0);
      expect(hashInt(twin, 3, 9)).toBe(hashInt(seed, 3, 9));
      expect(mulberry32(twin)()).toBe(mulberry32(seed)());
    }
    for (const bad of [-1, 1.5, 2 ** 32, Number.NaN]) expect(() => streamTwin(bad)).toThrow(RangeError);
  });

  it('20,000 consecutive seeds: band, life, biome, landing and magnetic field differ from the lifted answers at 133 and 134 alone', () => {
    const differing = { band: new Set<number>(), life: new Set<number>(), biome: new Set<number>(), landing: new Set<number>(), field: new Set<number>() };
    const system = { hz: [92, 140], kind: 'G' };
    let asked = 0;
    for (let seed = 1; seed <= 20_000; seed++) {
      const own = planetParams(seed) as unknown as Raw & { seed: number; type: string };
      // The world as generated, and the same number under every type: a legacy rule reads the type it is handed.
      for (const P of [own, ...TYPES.map((type) => ({ ...own, type }))]) for (const band of BANDS) {
        asked++;
        const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
        if (climateBandOf(P, system, 400, false) !== climateBand(P, system, 400)) differing.band.add(seed);
        const life = biosphereOf(P, null, band, stream(seed), false), lifted = biosphere(P, null, band, stream(seed));
        if (!same(life, lifted)) differing.life.add(seed);
        if (biomeOf(P, band, false) !== biomeFor(P, band)) differing.biome.add(seed);
        // The legacy landing: Earth's table for the number 133, else the world's own mix (LEGACY 13350).
        // Only the number 133 can differ: for every other seed the two calls are the same call, so it is not made twice.
        if (seed === 133 && biomeForLanding(P, band, seed % 7, false) !== biomeForLanding(P, band, seed % 7, true)) differing.landing.add(seed);
        if (!same(worldEnvironmentOf(P, band, false), worldEnvironmentOf(P, band, seed === 133))) differing.field.add(seed);
      }
    }
    expect(asked).toBe(20_000 * 9 * 4);
    expect([...differing.band]).toEqual([133]);
    expect([...differing.life]).toEqual([133, 134]);
    expect([...differing.biome]).toEqual([133]);
    expect([...differing.landing]).toEqual([133]);
    expect([...differing.field]).toEqual([133]);
  });

  it('3,000 consecutive seeds: rosters, survey cards and moons differ from the lifted answers at the catalog\'s numbers alone', () => {
    const differing = { roster: new Set<number>(), card: new Set<number>(), moon: new Set<number>() };
    const system = systemFor(1420541153) as unknown as Raw;
    const epochGlobal = globalThis as Raw;
    try {
      for (let seed = 1; seed <= 3000; seed++) {
        const P = planetParams(seed) as unknown as Raw & { seed: number };
        const placement = { name: 'World', orb: 120, P };
        for (const epoch of [0, 3]) {
          epochGlobal['COSMIC_EPOCH'] = epoch;
          for (const level of ['complex', 'sparse', 'aquatic']) {
            if (JSON.stringify(planetSpeciesAtEcologyEpoch(P, null, 'temperate', level, epoch, false)) !== JSON.stringify(planetSpecies(P, null, 'temperate', level))) differing.roster.add(seed);
          }
          const lifted = plain(planetDescriptor({ ...P }, system, placement));
          Reflect.deleteProperty(epochGlobal, 'COSMIC_EPOCH');
          if (JSON.stringify(plain(planetDescriptorAtEcologyEpoch({ ...P }, system, placement, epoch, false))) !== JSON.stringify(lifted)) differing.card.add(seed);
        }
        for (let moon = 0; moon < 2; moon++) {
          if (JSON.stringify(moonDescriptorOf(placement, moon as never, false)) !== JSON.stringify(moonDescriptor(placement, moon as never))) differing.moon.add(seed);
        }
      }
    } finally {
      Reflect.deleteProperty(epochGlobal, 'COSMIC_EPOCH');
    }
    expect([...differing.roster]).toEqual([133]);
    expect([...differing.card]).toEqual([133, 134]);
    // The moons the lifted table names by the planet's number: the Moon, Phobos and Deimos, Io and Europa, Titan, Triton.
    expect([...differing.moon]).toEqual([133, 134, 135, 136, 138]);
  });
});

describe('Earth itself is unchanged', () => {
  const sol = systemFor(SOL_SEED) as unknown as Raw & { planets: Array<Raw & { P: Raw & { seed: number }; orb: number }> };
  const earth = sol.planets.find((one) => one.P.seed === 133)!;
  const epochGlobal = globalThis as Raw;

  it('told that it is Earth, every wrapper gives what the lifted module gives the number 133', () => {
    const band = climateBandOf(earth.P, sol, earth.orb, true);
    expect(band).toBe(climateBand(earth.P, sol, earth.orb));
    const draw = (): (() => number) => mulberry32((133 ^ 0x1234567) >>> 0);
    const life = biosphereOf(earth.P, sol as { sol?: boolean }, band, draw(), true);
    expect(life).toEqual(biosphere(earth.P, sol as { sol?: boolean }, band, draw()));
    expect(life.key).toBe('earth');
    expect(civilization(earth.P, sol, band, life, draw())).toMatchObject({ name: 'Humanity', year: 2026, yearLabel: 'Year 2026 CE' });
    expect(biomeOf(earth.P, band, true)).toBeNull();
    expect(worldEnvironmentOf({ seed: 133, type: 'terran' }, band, true).hasField).toBe(true);
    expect(biomeForLanding({ seed: 133, type: 'terran' }, band, 5, true)).toBe(earthLandingComposition().find((share) => share.biome === biomeForLanding({ seed: 133, type: 'terran' }, band, 5, true))!.biome);
    try {
      for (const epoch of [0, 1, 2, 3, 6, 17, 10_000]) {
        epochGlobal['COSMIC_EPOCH'] = epoch;
        const liftedRoster = plain(planetSpecies(earth.P, sol, band, 'complex'));
        const liftedCard = plain(planetDescriptor(earth.P, sol, earth));
        Reflect.deleteProperty(epochGlobal, 'COSMIC_EPOCH');
        expect(plain(planetSpeciesAtEcologyEpoch(earth.P, sol, band, 'complex', epoch, true)), `roster at ${epoch}`).toEqual(liftedRoster);
        expect(plain(planetDescriptorAtEcologyEpoch(earth.P, sol, earth, epoch, true)), `card at ${epoch}`).toEqual(liftedCard);
      }
    } finally {
      Reflect.deleteProperty(epochGlobal, 'COSMIC_EPOCH');
    }
    expect(moonDescriptorOf(earth, 0 as never, true)).toEqual(moonDescriptor(earth, 0 as never));
    expect(moonDescriptorOf(earth, 0 as never, true).title).toBe('The Moon');
  });

  it('Earth is temperate by its orbit in Sol as well as by its number', () => {
    expect(climateBandOf(earth.P, sol, earth.orb, false)).toBe('temperate');
  });

  it('a world with the number 133 that is not Earth is a world like any other of its type', () => {
    const P = planetParams(133) as unknown as Raw & { seed: number; type: string };
    const system = systemFor(712952041) as unknown as Raw;
    const placed = systemFor(712952041).planets[4]!;
    const band = climateBandOf(P, system, placed.orb, false);
    // Its own orbit and star make it cold; the lifted rule, reading the number, would call it temperate as Earth is.
    expect(band).toBe('cold');
    expect(climateBand(P, system, placed.orb)).toBe('temperate');
    const life = biosphereOf(P, system, band, mulberry32((133 ^ 0x1234567) >>> 0), false);
    expect(life.key).not.toBe('earth');
    expect(['sparse', 'xfauna', 'microbial']).toContain(life.key);
    const biome = biomeOf(P, band, false);
    expect(biome).not.toBeNull();
    expect((biomeComposition(P as never, band) ?? []).map((share) => share.biome)).toContain(biome);
    expect(worldEnvironmentOf(P, band, false).hasField).toBe(false);
    const regions = new Set(Array.from({ length: 400 }, (_, salt) => biomeForLanding(P as never, band, salt, false)!.k));
    const own = new Set((biomeComposition(P as never, band) ?? []).map((share) => share.biome.k));
    for (const key of regions) expect(own.has(key), key).toBe(true);
    expect(regions.has('opensea')).toBe(false);
    const card = planetDescriptorAtEcologyEpoch({ ...P }, system, placed as unknown as Raw, 3, false) as unknown as Raw & { rows: string[][] };
    expect(card).toMatchObject({ title: 'Seisa', planetSeed: 133, logId: 'p133', ptype: 'desert' });
    expect(card['badge']).not.toBe('Home');
    expect(JSON.stringify(card.rows)).not.toMatch(/Humanity|humans|home of humanity/);
    expect(moonDescriptorOf(placed as unknown as Raw, 0 as never, false).title).toBe('Seisa I');
  });
});
