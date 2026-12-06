/* What the universe generator DECIDES, over a long seeded run: which galaxies and stars exist, their addresses, their
   regions and grade caps, which nebulae and clusters exist, and every drawn place rounded to a hundredth as an address
   rounds. Nothing here is a raw fraction's last place: these are the outcomes that must be the same on every device.

   tools/record-worldgen-outcomes.mjs wrote fixtures/current/worldgen-outcomes.json from this file while the generator
   still called the engine's own sin, cos, exp, log, atan2, pow and hypot; tests/cross/worldgen-outcomes.test.ts holds
   the generator to it. Each part of each site is hashed in runs of `CHUNK` cases, so a difference names its place. */
import { HOME_GAL_SEED, HOME_POS, UCELL } from '@cf/domain-worldconfig';
import { fineStarsInCell, galaxiesInCell, galaxyProfile, galaxyWormhole, starsInCell, supernovaSites } from '@cf/domain-worldgen';
import type { GalaxyStar } from '@cf/domain-worldgen';
import { gradeCapAt, regionAt } from '@cf/domain-strays';
import { normalizeCF1Coordinate } from '@cf/scene';

export const CHUNK = 5000;
export interface OutcomeSizes {
  /** Universe cells are a square of this side about the origin. */
  readonly galaxySide: number;
  /** Galaxies whose star cells are read (the home galaxy first), and the side of the square of cells in each. */
  readonly starGalaxies: number;
  readonly starSide: number;
  readonly fineGalaxies: number;
  readonly fineSide: number;
  readonly wormholes: number;
  readonly supernovae: number;
}
/** The run the fixture holds: 2,129,584 cases. */
export const SIZES: OutcomeSizes = Object.freeze({ galaxySide: 600, starGalaxies: 20, starSide: 98, fineGalaxies: 6, fineSide: 172, wormholes: 1_000_000, supernovae: 400_000 });

const J = JSON.stringify;
const r100 = (v: number): number => Math.round(v * 100) / 100;
const flag = (v: unknown, bit: number): number => (v ? bit : 0);

/** The home galaxy's seed, then the first galaxies met ringing outward from home. */
export function galaxySeeds(want: number): number[] {
  const seeds = [HOME_GAL_SEED as number];
  const hx = Math.floor(HOME_POS.x / UCELL), hy = Math.floor(HOME_POS.y / UCELL);
  for (let ring = 0; seeds.length < want && ring < 200; ring++) {
    for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      for (const g of galaxiesInCell(hx + dx, hy + dy)) if (!seeds.includes(g.seed) && seeds.length < want) seeds.push(g.seed);
    }
  }
  return seeds;
}

interface Site { readonly name: string; readonly count: number; item(i: number): Record<string, string> }

export function outcomeSites(sizes: OutcomeSizes = SIZES): Site[] {
  const seeds = galaxySeeds(Math.max(sizes.starGalaxies, sizes.fineGalaxies));
  const profiles = new Map<number, Record<string, unknown>>();
  const profile = (seed: number): Record<string, unknown> => {
    let p = profiles.get(seed);
    if (p === undefined) { p = galaxyProfile(seed); profiles.set(seed, p); }
    return p;
  };
  const home = { seed: HOME_GAL_SEED as number, x: HOME_POS.x, y: HOME_POS.y };

  const galaxyCell: Site = {
    name: 'universe cells', count: sizes.galaxySide * sizes.galaxySide,
    item(i) {
      const cx = (i % sizes.galaxySide) - sizes.galaxySide / 2, cy = Math.floor(i / sizes.galaxySide) - sizes.galaxySide / 2;
      const exist: unknown[] = [], address: unknown[] = [], region: unknown[] = [];
      for (const g of galaxiesInCell(cx, cy)) {
        const bridge = g.bridge as { x2: number; y2: number } | undefined;
        exist.push([g.seed, g.sp, flag(g.home, 1) | flag(g.quasar, 2) | flag(g.dwarf, 4) | flag(g.merging, 8) | flag(g.radio, 16) | flag(g.blazar, 32)]);
        address.push([normalizeCF1Coordinate(g.x), normalizeCF1Coordinate(g.y), bridge ? normalizeCF1Coordinate(bridge.x2) : 0, bridge ? normalizeCF1Coordinate(bridge.y2) : 0,
          Math.floor(g.x / UCELL), Math.floor(g.y / UCELL)]);
        region.push([regionAt(g.x, g.y), gradeCapAt({ gal: g })]);
      }
      return { 'galaxies: which exist': J(exist), 'galaxies: address coordinates': J(address), 'galaxies: region and grade cap': J(region) };
    },
  };

  const starCells = (fine: boolean): Site => {
    const side = fine ? sizes.fineSide : sizes.starSide, per = side * side, n = fine ? sizes.fineGalaxies : sizes.starGalaxies;
    const tag = fine ? 'fine stars' : 'stars';
    return {
      name: fine ? 'fine star cells' : 'star cells', count: n * per,
      item(i) {
        const seed = seeds[Math.floor(i / per)]!, c = i % per, x = (c % side) - side / 2, y = Math.floor(c / side) - side / 2;
        const parts: Record<string, string> = {};
        const stars: GalaxyStar[] = fine ? fineStarsInCell(seed, profile(seed), x, y) as GalaxyStar[] : [];
        if (!fine) {
          const got = starsInCell(seed, profile(seed), x, y);
          stars.push(...got.stars);
          const deco = got.deco as Array<{ k: string; x: number; y: number; rr?: number; hue?: number; pts?: number[][] }>;
          parts['scenery: which nebulae and clusters exist'] = J(deco.map((d) => [d.k, d.x, d.y, d.rr ?? null, d.hue ?? null, d.pts ? d.pts.length : 0]));
          parts['scenery: cluster points to a hundredth'] = J(deco.map((d) => (d.pts ? d.pts.map((p) => [r100(p[0]!), r100(p[1]!), p[2]]) : 0)));
        }
        parts[`${tag}: which exist and where`] = J(stars.map((s) => [s.seed, s.x, s.y]));
        if (seed === home.seed) parts[`${tag}: grade cap in the home galaxy (the Neighborhood ring)`] = J(stars.map((s) => gradeCapAt({ gal: home, star: s })));
        return parts;
      },
    };
  };

  const wormSeed = (i: number): number => (i < sizes.wormholes * 0.75 ? i : Math.imul(i, 2654435761) >>> 0);
  const wormhole: Site = {
    name: 'wormholes', count: sizes.wormholes,
    item(i) {
      const w = galaxyWormhole(wormSeed(i)) as { x: number; y: number } | null;
      return { 'wormhole: place to a hundredth': w ? J([r100(w.x), r100(w.y)]) : '-' };
    },
  };

  const supernova: Site = {
    name: 'supernovae', count: sizes.supernovae,
    item(i) {
      const s = supernovaSites((i >>> 2) + 1, (i & 3) * 7);
      return {
        'supernova: sites, remnants and births': J(s.map((q) => [q.remnant, q.seed, q.births.map((b) => b.seed)])),
        'supernova: places to a hundredth': J(s.map((q) => [r100(q.x), r100(q.y), q.births.map((b) => [r100(b.x), r100(b.y)])])),
      };
    },
  };
  return [galaxyCell, starCells(false), starCells(true), wormhole, supernova];
}

/** For every part of every site, one hash per run of `CHUNK` cases, in case order. */
export function worldgenOutcomes(sizes: OutcomeSizes = SIZES): { cases: number; parts: Record<string, string[]> } {
  const parts: Record<string, string[]> = {};
  let cases = 0;
  for (const site of outcomeSites(sizes)) {
    const running = new Map<string, number>();
    const flush = (): void => {
      for (const [part, h] of running) (parts[`${site.name} / ${part}`] ??= []).push((h >>> 0).toString(16).padStart(8, '0'));
      running.clear();
    };
    for (let i = 0; i < site.count; i++) {
      for (const [part, text] of Object.entries(site.item(i))) {
        let h = running.get(part) ?? 0x811c9dc5;
        for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193);
        running.set(part, Math.imul(h ^ 0x2c, 0x01000193));
      }
      if ((i + 1) % CHUNK === 0) flush();
    }
    flush();
    cases += site.count;
  }
  return { cases, parts };
}
