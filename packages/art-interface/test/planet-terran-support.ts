/* A terran kit for the tests, made here in code: small, plainly ugly, test input and no artist's work. It carries
   the terran kit's own lists of names (numbers and names only: tools/planet-kit-pack.mjs) and a drawing of its own
   for every name, in both tiers, each made of 2 by 2 blocks. */
import { TERRAN_TABLES } from '../../../tools/planet-kit-pack.mjs';

const KEYS = '.abcdefghijklmnopqrstuvwxABCDEFGHIJKL';
const rows = (w: number, h: number, key: (cx: number, cy: number) => string): string[] => {
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) row += key(x >> 1, y >> 1);
    out.push(row);
  }
  return out;
};
const grid = (name: string, drawn: string[]): string => [`grid ${name} ${drawn[0]!.length} ${drawn.length}`, ...drawn].join('\n');
const salt = (name: string): number => [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);

/** A coast strip, six cells from far inland (north) to open water (south), the shore two and a half cells down:
 *  plain, a dry bank `k`, a beach `w` at the shore, shallows `e`, a shelf `f`, then open sea. Each kind of coast has
 *  its bank and its shelf a little different along the strip. Land pigments stay landward and water pigments seaward. */
function strip(cell: number, name: string): string[] {
  const s = salt(name);
  return rows(6 * cell, 6 * cell, (cx, cy) => {
    const shore = (5 * cell) >> 2;
    const wobble = (cx + s) % 5 === 0 ? 1 : 0;
    if (cy < shore - 3 - wobble) return 'j';
    if (cy < shore - 1) return 'k';
    if (cy < shore) return 'w';
    if (cy < shore + 1 + wobble) return 'e';
    if (cy < shore + 3) return 'f';
    return 'a';
  });
}
/** A stamp: an oval of pigment `a` with a west half-middle of pigment `b`, so it is not its own mirror image. */
function oval(w: number, h: number, a: string, b: string): string[] {
  const [mx, my] = [w >> 2, h >> 2];
  return rows(w, h, (cx, cy) => {
    const [dx, dy] = [2 * cx + 1 - 2 * mx, 2 * cy + 1 - 2 * my];
    const far = dx * dx * my * my + dy * dy * mx * mx;
    if (far > 4 * mx * mx * my * my) return '.';
    return dx < 0 && far <= 2 * mx * mx * my * my ? b : a;
  });
}

/** Which pigments each list's drawings are made of: sea-floor pieces of water, regions and relief of land, and so on. */
const INKS: Readonly<Record<string, readonly [string, string]>> = {
  'sea-floor': ['b', 'c'], offshore: ['g', 'h'], marine: ['h', 'g'], chain: ['q', 'r'], basin: ['g', 'h'],
  terrain: ['m', 'n'], ridges: ['s', 't'], plains: ['l', 'o'], rare: ['C', 'D'], storms: ['K', 'L'], fronts: ['I', 'J'], weather: ['J', 'K'],
};

/** The test kit's text: the terran lists, and both tiers' drawings (384 wide from 8-pixel cells, 192 from 4). */
export function testTerranKitText(): string {
  const lines = ['kit 1 terran', ...TERRAN_TABLES];
  const lists = new Map(TERRAN_TABLES.map((line) => { const words = line.split(' '); return [words[1]!, words.slice(2)] as const; }));
  for (const [width, cell] of [[384, 8], [192, 4]] as const) {
    lines.push(`tier ${width}`);
    const drawn = new Map<string, string[]>();
    for (const name of lists.get('coasts')!) drawn.set(name, strip(cell, name));
    for (const [list, [a, b]] of Object.entries(INKS)) {
      for (const name of lists.get(list)!) {
        if (drawn.has(name)) continue;
        const s = salt(name);
        drawn.set(name, oval(cell * (3 + (s % 3)), cell * (2 + (s % 2)), a, b));
      }
    }
    for (const biome of lists.get('biomes')!) {
      const name = lists.get(`region/${biome}`)![0]!;
      if (!drawn.has(name)) drawn.set(name, oval(cell * 4, cell * 3, 'u', 'p'));
    }
    // The poles' drawings are a whole turn wide: ice with a ragged southern (or northern) edge.
    lists.get('poles')!.forEach((name, south) => drawn.set(name, rows(width, 2 * cell, (cx, cy) => {
      const edge = (cell >> 1) - ((cx * 3) % 7 < 3 ? 1 : 0);
      const inside = south === 0 ? cy < edge + 1 : cy >= cell - edge - 1;
      return inside ? ((cx + cy) % 9 < 3 ? 'F' : 'G') : '.';
    })));
    for (const name of [...drawn.keys()].sort()) lines.push(grid(name, drawn.get(name)!));
  }
  for (const line of lines) if (line.startsWith('grid ') === false && /^[.a-zA-L]+$/.test(line) && [...line].some((c) => !KEYS.includes(c))) throw new Error(`a test drawing uses a key no terran kit has: ${line.slice(0, 20)}`);
  return lines.join('\n');
}
