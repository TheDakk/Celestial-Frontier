import { describe, expect, it } from 'vitest';
import { catalogueReader, colourTable, parseCatalogueText } from '@cf/art-format';
import type { Catalogue } from '@cf/art-format';

// The art numbers its colours freely: the highest number of the real packs is 5,750,079, for 8,447 colours. The
// palette holds a colour for each number defined and nothing for the numbers between.
const HIGH = 5_750_079;
const TWO = `palette\ncolour 0 0b1020\ncolour ${HIGH} c0ffee\nramp r 0 ${HIGH} ${HIGH} 0\noutline 0\neye ${HIGH}\neyeHighlight 0\nglow ${HIGH}\n`;
const RAMPS = { primary: 'r', accent: 'r', underside: 'r', iris: 'r' };
const MB = 1024 * 1024;

const read = (...texts: string[]): Catalogue => {
  const reader = catalogueReader();
  for (const text of texts) reader.add(text);
  return reader.catalogue();
};
const thrown = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    return (e as Error).message;
  }
  return 'did not throw';
};
/** The bytes of heap in use that `hold` adds while what it returns is kept. */
function heapHeldBy(hold: () => unknown): number {
  const before = process.memoryUsage().heapUsed;
  const kept = hold();
  const grown = process.memoryUsage().heapUsed - before;
  expect(kept).toBeDefined();
  return grown;
}
/** The number of entries put into any Map while `run` runs: a copy of a Map of n entries is n of them. */
function mapEntriesPutBy(run: () => void): number {
  const real = Map.prototype.set;
  let puts = 0;
  Map.prototype.set = function counted<K, V>(this: Map<K, V>, key: K, value: V): Map<K, V> {
    puts++;
    return real.call(this, key, value) as Map<K, V>;
  };
  try {
    run();
  } finally {
    Map.prototype.set = real;
  }
  return puts;
}

describe('the colours of a palette: as many as are defined, whatever their numbers', () => {
  it('a palette of colours 0 and 5,750,079 holds two colours', () => {
    for (const catalogue of [parseCatalogueText(TWO), read(TWO), read('palette\ncolour 0 0b1020\n', `palette\ncolour ${HIGH} c0ffee\nramp r 0 ${HIGH} ${HIGH} 0\neye ${HIGH}\nglow ${HIGH}\n`)]) {
      const { colours } = catalogue.palette;
      expect(colours.size).toBe(2);
      expect([...colours]).toEqual([[0, 0x0b1020], [HIGH, 0xc0ffee]]);
      expect([colours.get(0), colours.get(HIGH)]).toEqual([0x0b1020, 0xc0ffee]);
    }
  });

  it('and costs two colours of memory: sixteen such catalogues held are far under the 46 MB one list of 5,750,080 numbers is', () => {
    expect(heapHeldBy(() => Array.from({ length: 16 }, () => parseCatalogueText(TWO)))).toBeLessThan(16 * MB);
    expect(heapHeldBy(() => Array.from({ length: 16 }, () => read('palette\ncolour 0 0b1020\n', `palette\ncolour ${HIGH} c0ffee\n`)))).toBeLessThan(16 * MB);
  });

  it('a number never defined is no colour: not below the highest, not between two, not above', () => {
    for (const { palette } of [parseCatalogueText(TWO), read(TWO), read('palette\ncolour 0 0b1020\n', `palette\ncolour ${HIGH} c0ffee\n`)]) {
      for (const gap of [1, 2, 4095, HIGH - 1, HIGH + 1, 0xffffff]) {
        expect(palette.colours.get(gap), String(gap)).toBeUndefined();
        expect(palette.colours.has(gap), String(gap)).toBe(false);
      }
    }
  });

  it('a gap is refused wherever a colour is used: by a ramp, a setting and a species, in one text and across texts', () => {
    const defined = `palette\ncolour 0 0b1020\ncolour ${HIGH} c0ffee\n`;
    for (const gap of [1, 77, HIGH - 1, HIGH + 1]) {
      expect(thrown(() => parseCatalogueText(`${defined}ramp r 0 0 ${gap} 0\n`)), String(gap)).toBe(`palette: colour ${gap} used but not defined`);
      expect(thrown(() => parseCatalogueText(`${defined}glow ${gap}\n`)), String(gap)).toBe(`palette: colour ${gap} used but not defined`);
      expect(thrown(() => read(defined, `palette\nramp r 0 0 ${gap} 0\n`)), String(gap)).toBe(`palette: colour ${gap} used but not defined`);
      expect(thrown(() => read(defined, `palette\noutline ${gap}\n`)), String(gap)).toBe(`palette: colour ${gap} used but not defined`);
      expect(thrown(() => read('palette\ncolour 0 0b1020\n', `palette\ncolour ${HIGH} c0ffee\n`, `palette\neye ${gap}\n`)), String(gap)).toBe(`palette: colour ${gap} used but not defined`);
      expect(thrown(() => read(defined, `species otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=${gap}\n`)), String(gap))
        .toBe(`species otter line 1: eyeHighlight colour ${gap} is not defined`);
    }
    // The two defined colours are used freely, by the text that defines them and by a later one.
    expect(thrown(() => read(defined, `palette\nramp r ${HIGH} 0 ${HIGH} 0\nglow ${HIGH}\nspecies otter quadruped medium legs=4 eyes=2 iris=1 tail=1 eyeHighlight=${HIGH}\n`))).toBe('did not throw');
  });

  it('a colour defined twice is refused, low or high, in one text and across texts', () => {
    expect(thrown(() => parseCatalogueText(`${TWO}palette\ncolour ${HIGH} 000001\n`))).toBe(`line 10: duplicate colour ${HIGH}`);
    expect(thrown(() => read(TWO, `palette\ncolour ${HIGH} 000001\n`))).toBe(`line 2: duplicate colour ${HIGH}`);
    expect(thrown(() => read(TWO, 'palette\ncolour 7 070707\n', 'palette\ncolour 0 000001\n'))).toBe('line 2: duplicate colour 0');
    // Black is a colour like any other: defined once, it is defined.
    expect(thrown(() => read('palette\ncolour 3 000000\n', 'palette\ncolour 3 000000\n'))).toBe('line 2: duplicate colour 3');
    expect(read('palette\ncolour 3 000000\nglow 3\n').palette.colours.get(3)).toBe(0);
  });

  it('a colour table shows each number in its own colour, and a number the palette does not hold as 0', () => {
    const { palette } = read('palette\ncolour 0 0b1020\n', `palette\ncolour ${HIGH} c0ffee\ncolour 900000 123456\nramp r 0 ${HIGH} 900000 0\noutline 0\neye ${HIGH}\neyeHighlight 900000\nglow ${HIGH}\n`);
    const { table, unknown } = colourTable(palette, RAMPS);
    expect(unknown).toEqual([]);
    expect(table.slice(1, 5)).toEqual([0x0b1020, 0xc0ffee, 0x123456, 0x0b1020]);
    expect(table.slice(13, 17)).toEqual([0xc0ffee, 0x123456, 0xc0ffee, 0x0b1020]);
    // A species' own highlight: a number the palette holds, and one it does not.
    expect(colourTable(palette, { ...RAMPS, eyeHighlight: HIGH }).table[14]).toBe(0xc0ffee);
    expect(colourTable(palette, { ...RAMPS, eyeHighlight: HIGH - 1 }).table[14]).toBe(0);
    expect(colourTable(palette, { ...RAMPS, eyeHighlight: 5 }).table[14]).toBe(0);
  });
});

describe('catalogueReader: the cost of a text follows what the text holds', () => {
  const FIRST = 5_000_000;
  const one = (i: number): string => `palette\ncolour ${FIRST + i} ${(i + 1).toString(16).padStart(6, '0')}\n`;

  it('1,000 texts of one colour each, numbered from 5,000,000, are taken without copying the colours taken before', () => {
    const reader = catalogueReader();
    // Copied at each text, the colours before would be half a million entries put; a text of one colour puts a few.
    const puts = mapEntriesPutBy(() => { for (let i = 0; i < 1000; i++) reader.add(one(i)); });
    expect(puts).toBeLessThan(1000 * 10);
    const { colours } = reader.catalogue().palette;
    expect(colours.size).toBe(1000);
    expect([colours.get(FIRST), colours.get(FIRST + 999), colours.get(FIRST - 1), colours.get(FIRST + 1000), colours.get(0)]).toEqual([1, 1000, undefined, undefined, undefined]);
  });

  it('and hold a thousand colours of memory, not a list as long as their numbers', () => {
    expect(heapHeldBy(() => {
      const reader = catalogueReader();
      for (let i = 0; i < 1000; i++) reader.add(one(i));
      return reader;
    })).toBeLessThan(16 * MB);
  });

  it('a catalogue handed out keeps its own colours when later texts bring more', () => {
    const reader = catalogueReader();
    const handed: Catalogue[] = [];
    for (let i = 0; i < 50; i++) {
      reader.add(one(i));
      handed.push(reader.catalogue());
      // A text with no colour, and a refused text with one, between two that bring a colour.
      reader.add('palette\n');
      expect(() => { reader.add(`palette\ncolour ${FIRST - 1 - i} ffffff\npart nonsense\n`); }).toThrow(/^part nonsense: bad id$/);
    }
    handed.forEach(({ palette }, i) => {
      expect(palette.colours.size, String(i)).toBe(i + 1);
      expect([palette.colours.get(FIRST + i), palette.colours.get(FIRST + i + 1), palette.colours.get(FIRST - 1 - i)], String(i)).toEqual([i + 1, undefined, undefined]);
    });
    expect(reader.catalogue().palette.colours.size).toBe(50);
  });
});
